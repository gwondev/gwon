import pool from "../db.js";
import { getUserTrades } from "./binance-api.js";
import { syncIncomeLedger } from "./binance-income.js";

// 바이낸스 선물 개별 체결(userTrades)을 DB에 미러링한다. 주문 기능 없음, 읽기 전용.
// - userTrades는 symbol 필수 + 조회 구간 최대 7일 + 최근 약 6개월만 제공된다.
// - 대상 심볼은 income 원장에 등장한 심볼 + 현재 체결 원장에 있는 심볼.

const DAY = 24 * 60 * 60 * 1000;
const CHUNK_MS = 7 * DAY - 1000;
const MAX_LOOKBACK_MS = 180 * DAY;
const MIN_SYNC_INTERVAL_MS = 8 * 60 * 1000;
let lastSyncAt = 0;
let running = null;
let lastResult = null;

async function attribute(symbol, timeMs) {
  const [rows] = await pool.query(
    `SELECT id FROM binance_bot_positions
     WHERE symbol = ?
       AND UNIX_TIMESTAMP(opened_at) * 1000 - 300000 <= ?
       AND (closed_at IS NULL OR UNIX_TIMESTAMP(closed_at) * 1000 + 300000 >= ?)
     LIMIT 1`,
    [symbol, timeMs, timeMs]
  );
  return rows.length ? "BOT" : "MANUAL";
}

async function upsertTrades(trades) {
  for (const t of trades) {
    const time = Number(t.time);
    await pool.query(
      `INSERT INTO binance_trade_ledger
         (trade_id, order_id, symbol, side, position_side, price, qty, quote_qty,
          realized_pnl, commission, commission_asset, is_maker, attribution, trade_time, raw_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE realized_pnl = VALUES(realized_pnl), commission = VALUES(commission)`,
      [
        t.id,
        t.orderId,
        t.symbol,
        t.side,
        t.positionSide || null,
        t.price,
        t.qty,
        t.quoteQty,
        t.realizedPnl || 0,
        t.commission || 0,
        t.commissionAsset || null,
        t.maker ? 1 : 0,
        await attribute(t.symbol, time),
        time,
        JSON.stringify(t),
      ]
    );
  }
  return trades.length;
}

const REQUEST_GAP_MS = 1200; // userTrades weight 5 → 분당 약 250 weight, 봇 호출 여유 확보
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isRateLimitError(err) {
  return err?.status === 429 || err?.status === 418 || err?.code === -1003;
}

/**
 * 체결이 있었던 구간만 조회한다: 체결마다 COMMISSION income이 생기므로
 * 그 시각들을 7일 창으로 묶어 필요한 창만 요청 → 요청 수를 크게 줄인다.
 */
async function tradeWindows(symbol, fromMs, toMs) {
  const [rows] = await pool.query(
    `SELECT income_time AS t FROM binance_income_ledger
     WHERE symbol = ? AND income_type IN ('COMMISSION','REALIZED_PNL') AND income_time BETWEEN ? AND ?
     ORDER BY income_time ASC`,
    [symbol, fromMs, toMs]
  );
  const windows = [];
  let end = -1;
  for (const r of rows) {
    const t = Number(r.t);
    if (t <= end) continue;
    const start = Math.max(fromMs, t - 1000);
    end = Math.min(start + CHUNK_MS, toMs);
    windows.push([start, end]);
  }
  return windows;
}

async function syncSymbol(symbol, fromMs, toMs) {
  let total = 0;
  for (const [start, end] of await tradeWindows(symbol, fromMs, toMs)) {
    let cursor = start;
    for (let page = 0; page < 20; page++) {
      await sleep(REQUEST_GAP_MS);
      const batch = await getUserTrades(symbol, { limit: 1000, startTime: cursor, endTime: end });
      if (!Array.isArray(batch) || !batch.length) break;
      total += await upsertTrades(batch);
      if (batch.length < 1000) break;
      const lastTime = Number(batch[batch.length - 1].time) || 0;
      if (lastTime >= end) break;
      cursor = lastTime; // 같은 ms 체결 누락 방지: 중복은 UNIQUE 키로 흡수
    }
  }
  return total;
}

async function targetSymbols(sinceMs) {
  const [rows] = await pool.query(
    `SELECT symbol, MAX(t) AS last_t FROM (
       SELECT symbol, income_time AS t FROM binance_income_ledger WHERE symbol <> '' AND income_time >= ?
       UNION ALL
       SELECT symbol, trade_time AS t FROM binance_trade_ledger
     ) x GROUP BY symbol`,
    [sinceMs]
  );
  return rows.map((r) => r.symbol);
}

async function lastTradeTime(symbol) {
  const [rows] = await pool.query(
    "SELECT MAX(trade_time) AS t FROM binance_trade_ledger WHERE symbol = ?",
    [symbol]
  );
  return Number(rows[0]?.t) || 0;
}

async function doSync({ full = false } = {}) {
  const now = Date.now();
  const floor = now - MAX_LOOKBACK_MS;
  // 심볼 목록을 위해 income 원장을 6개월치 먼저 채운다.
  await syncIncomeLedger(MAX_LOOKBACK_MS);
  const symbols = await targetSymbols(floor);
  let total = 0;
  const errors = [];
  for (const symbol of symbols) {
    try {
      const last = full ? 0 : await lastTradeTime(symbol);
      const from = Math.max(floor, last ? last - 60 * 1000 : floor);
      total += await syncSymbol(symbol, from, now);
    } catch (err) {
      errors.push({ symbol, error: err.message });
      console.warn(`[binance-trades] ${symbol}:`, err.message);
      // 레이트리밋/IP 차단이면 즉시 중단 (봇 매매까지 막히지 않도록)
      if (isRateLimitError(err)) {
        errors.push({ error: "레이트리밋으로 동기화 중단" });
        break;
      }
    }
  }
  lastSyncAt = Date.now();
  if (total) console.log(`[binance-trades] ${total}건 동기화 (${symbols.length}개 심볼)`);
  lastResult = { symbols: symbols.length, fetched: total, errors: errors.slice(0, 20) };
  return lastResult;
}

/** 중복 실행을 막고, 최근 동기화 직후면 건너뛴다(force 시 무시). */
export async function syncTradeLedger({ force = false, full = false } = {}) {
  if (running) return running;
  if (!force && Date.now() - lastSyncAt < MIN_SYNC_INTERVAL_MS) {
    return { skipped: true, lastSyncAt };
  }
  running = doSync({ full }).catch((err) => {
    lastResult = { error: err.message };
    throw err;
  }).finally(() => {
    running = null;
  });
  return running;
}

function toNum(row, keys) {
  for (const k of keys) if (row[k] != null) row[k] = Number(row[k]);
  return row;
}

/** 저장된 체결 원본 조회 */
export async function listTrades({ symbol, from, to, attribution, limit = 1000, offset = 0 } = {}) {
  const where = [];
  const args = [];
  if (symbol) { where.push("symbol = ?"); args.push(symbol); }
  if (from) { where.push("trade_time >= ?"); args.push(Number(from)); }
  if (to) { where.push("trade_time <= ?"); args.push(Number(to)); }
  if (attribution) { where.push("attribution = ?"); args.push(attribution); }
  const lim = Math.min(Math.max(Number(limit) || 1000, 1), 5000);
  const off = Math.max(Number(offset) || 0, 0);
  const sqlWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows] = await pool.query(
    `SELECT trade_id, order_id, symbol, side, position_side, price, qty, quote_qty,
            realized_pnl, commission, commission_asset, is_maker, attribution, trade_time
     FROM binance_trade_ledger ${sqlWhere}
     ORDER BY trade_time ASC, trade_id ASC LIMIT ? OFFSET ?`,
    [...args, lim, off]
  );
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM binance_trade_ledger ${sqlWhere}`,
    args
  );
  return {
    total: Number(total),
    limit: lim,
    offset: off,
    trades: rows.map((r) =>
      toNum(r, ["trade_id", "order_id", "price", "qty", "quote_qty", "realized_pnl", "commission", "is_maker", "trade_time"])
    ),
  };
}

/** 저장된 income(실현손익/수수료/펀딩비) 원본 조회 */
export async function listIncome({ symbol, from, to, type, limit = 1000, offset = 0 } = {}) {
  const where = [];
  const args = [];
  if (symbol) { where.push("symbol = ?"); args.push(symbol); }
  if (from) { where.push("income_time >= ?"); args.push(Number(from)); }
  if (to) { where.push("income_time <= ?"); args.push(Number(to)); }
  if (type) { where.push("income_type = ?"); args.push(type); }
  const lim = Math.min(Math.max(Number(limit) || 1000, 1), 5000);
  const off = Math.max(Number(offset) || 0, 0);
  const sqlWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows] = await pool.query(
    `SELECT binance_tran_id, symbol, income_type, income, attribution, income_time
     FROM binance_income_ledger ${sqlWhere}
     ORDER BY income_time ASC, id ASC LIMIT ? OFFSET ?`,
    [...args, lim, off]
  );
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM binance_income_ledger ${sqlWhere}`,
    args
  );
  return {
    total: Number(total),
    limit: lim,
    offset: off,
    income: rows.map((r) => toNum(r, ["binance_tran_id", "income", "income_time"])),
  };
}

/** 원장 현황 (건수, 기간, 마지막 동기화) */
export async function getLedgerStatus() {
  const [[t]] = await pool.query(
    "SELECT COUNT(*) AS n, COUNT(DISTINCT symbol) AS symbols, MIN(trade_time) AS min_t, MAX(trade_time) AS max_t FROM binance_trade_ledger"
  );
  const [[i]] = await pool.query(
    "SELECT COUNT(*) AS n, MIN(income_time) AS min_t, MAX(income_time) AS max_t FROM binance_income_ledger"
  );
  return {
    trades: { count: Number(t.n), symbols: Number(t.symbols), from: Number(t.min_t) || null, to: Number(t.max_t) || null },
    income: { count: Number(i.n), from: Number(i.min_t) || null, to: Number(i.max_t) || null },
    lastTradeSyncAt: lastSyncAt || null,
    syncing: Boolean(running),
    lastResult,
  };
}
