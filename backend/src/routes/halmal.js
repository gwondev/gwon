// 「할말」 API. 진행 상황은 SSE 로 흘려보낸다(Cloudflare 가 약 100초 무응답이면 끊기 때문).
import crypto from "node:crypto";
import { Router } from "express";
import pool from "../db.js";
import { optionalAuth, requireAuth } from "../auth-middleware.js";
import { getClientIp } from "../lib/chat-quota.js";
import { todayKST } from "../halmal/calc.js";
import {
  addUserInput, canRetry, createSession, getSession, HalmalError, isReady, practiceFeedback, practiceTurn, runAgent,
  startPractice, toHalmalError, withLock,
} from "../halmal/agent.js";

const router = Router();

const DAILY_GUEST = 40;
const DAILY_USER = 80;
const DAILY_ALL = Number(process.env.HALMAL_DAILY_CAP) || 200;
const MAX_TEXT = 2000;
const MAX_IMAGES = 2;
const MAX_IMAGE_CHARS = 2_800_000; // base64 기준 약 2MB
const MAX_CASES = 50;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

// ── 하루 사용량 (chat_daily_usage 테이블을 halmal: 접두사로 같이 쓴다) ──

async function bump(key) {
  const day = todayKST();
  await pool.query(
    `INSERT INTO chat_daily_usage (subject_key, usage_date, count) VALUES (?, ?, 1)
     ON DUPLICATE KEY UPDATE count = count + 1`,
    [key, day],
  );
  const [rows] = await pool.query("SELECT count FROM chat_daily_usage WHERE subject_key = ? AND usage_date = ?", [key, day]);
  return rows[0]?.count ?? 1;
}

async function spendQuota(req) {
  const uid = req.auth?.uid;
  const ip = crypto.createHash("sha256").update(`${getClientIp(req)}:${process.env.JWT_SECRET || "gwon"}`).digest("hex").slice(0, 32);
  if ((await bump(uid ? `halmal:user:${uid}` : `halmal:ip:${ip}`)) > (uid ? DAILY_USER : DAILY_GUEST)) {
    throw new HalmalError("오늘 쓸 수 있는 횟수를 모두 썼어요. 내일 다시 와 주세요.", 429);
  }
  if ((await bump("halmal:all")) > DAILY_ALL) {
    throw new HalmalError("오늘 준비한 이용량이 모두 찼어요. 내일 다시 와 주세요.", 429);
  }
}

// ── 공통 처리 ───────────────────────────────────────────────────────

const sendError = (res, err) => {
  const e = toHalmalError(err);
  res.status(e.status === 499 ? 400 : e.status).json({ error: e.message });
};

/** 비동기 오류가 프로세스까지 올라가지 않게 막는다(Express 4). */
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (!res.headersSent) sendError(res, err);
    else res.end();
  }
};

/** fn(emit, signal) 을 SSE 응답으로 돌린다. */
async function stream(res, fn) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  const abort = new AbortController();
  const emit = (event, data) => {
    if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  res.write(": open\n\n");
  const beat = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) res.write(": beat\n\n");
  }, 15_000);
  res.on("error", () => abort.abort());
  res.on("close", () => {
    clearInterval(beat);
    if (!res.writableFinished) abort.abort();
  });
  try {
    await fn(emit, abort.signal);
    emit("done", {});
  } catch (err) {
    const e = toHalmalError(err);
    if (!abort.signal.aborted) emit("error", { message: e.message, status: e.status });
  } finally {
    clearInterval(beat);
    res.end();
  }
}

function readText(value) {
  const text = String(value ?? "").trim();
  if (text.length > MAX_TEXT) throw new HalmalError(`${MAX_TEXT.toLocaleString()}자 안으로 줄여 주세요.`);
  return text;
}

function readImages(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_IMAGES) throw new HalmalError(`사진은 ${MAX_IMAGES}장까지 올릴 수 있어요.`);
  return value.map((img) => {
    const data = String(img?.data || "");
    if (!IMAGE_TYPES.has(img?.media_type) || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      throw new HalmalError("JPG, PNG, WEBP 사진만 올릴 수 있어요.");
    }
    if (data.length > MAX_IMAGE_CHARS) throw new HalmalError("사진이 너무 커요. 더 작은 사진으로 올려 주세요.");
    return { media_type: img.media_type, data };
  });
}

// ── 상담 ────────────────────────────────────────────────────────────

router.get("/status", (_req, res) => res.json({ ready: isReady() }));

// POST /api/halmal/run  { sessionId?, text?, images?, retry? }
router.post("/run", optionalAuth, handle(async (req, res) => {
  if (!isReady()) throw new HalmalError("AI 연결을 준비하고 있어요. 잠시 뒤에 다시 와 주세요.", 503);
  const { sessionId, retry } = req.body || {};
  const text = readText(req.body?.text);
  const images = readImages(req.body?.images);
  const existing = sessionId ? getSession(sessionId) : null;
  if (retry && !(existing && canRetry(existing))) {
    throw new HalmalError("이어서 할 수 없어요. 처음부터 다시 시작해 주세요.", 410);
  }
  if (!retry && !text && !images.length) throw new HalmalError("상황을 한 줄이라도 적어 주세요.");
  await spendQuota(req);

  const session = existing || createSession();
  await withLock(session, async () => {
    if (!retry) addUserInput(session, { text, images });
    await stream(res, async (emit, signal) => {
      emit("session", { id: session.id });
      await runAgent(session, emit, signal);
    });
  });
}));

// ── 통화 연습 ───────────────────────────────────────────────────────

router.post("/practice/start", handle(async (req, res) => {
  const session = getSession(req.body?.sessionId);
  res.json({ greeting: await withLock(session, async () => startPractice(session, req.body?.level)) });
}));

router.post("/practice/say", optionalAuth, handle(async (req, res) => {
  const session = getSession(req.body?.sessionId);
  const text = readText(req.body?.text).slice(0, 500);
  if (!text) throw new HalmalError("할 말을 적어 주세요.");
  await spendQuota(req);
  await withLock(session, () => stream(res, (emit, signal) => practiceTurn(session, text, emit, signal)));
}));

router.post("/practice/feedback", optionalAuth, handle(async (req, res) => {
  const session = getSession(req.body?.sessionId);
  await spendQuota(req);
  await withLock(session, () =>
    stream(res, async (emit, signal) => emit("feedback", await practiceFeedback(session, signal))));
}));

// ── 보관함 (구글 로그인) ────────────────────────────────────────────

router.get("/cases", requireAuth, handle(async (req, res) => {
  const [rows] = await pool.query(
    "SELECT id, title, plan_json, created_at FROM halmal_cases WHERE owner_id = ? ORDER BY id DESC LIMIT ?",
    [req.auth.uid, MAX_CASES],
  );
  res.json({ cases: rows.map((r) => ({ id: r.id, title: r.title, createdAt: r.created_at, plan: JSON.parse(r.plan_json) })) });
}));

// 저장 내용은 클라이언트가 보낸 값이 아니라 서버 세션에 있는 결과를 쓴다.
router.post("/cases", requireAuth, handle(async (req, res) => {
  const { plan } = getSession(req.body?.sessionId);
  if (!plan) throw new HalmalError("저장할 결과가 아직 없어요.", 409);
  const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM halmal_cases WHERE owner_id = ?", [req.auth.uid]);
  if (n >= MAX_CASES) throw new HalmalError(`보관함은 ${MAX_CASES}개까지 담을 수 있어요. 지난 기록을 지워 주세요.`, 409);
  const [out] = await pool.query("INSERT INTO halmal_cases (owner_id, title, plan_json) VALUES (?, ?, ?)", [
    req.auth.uid, plan.title.slice(0, 200), JSON.stringify(plan),
  ]);
  res.status(201).json({ id: out.insertId });
}));

router.delete("/cases/:id", requireAuth, handle(async (req, res) => {
  await pool.query("DELETE FROM halmal_cases WHERE id = ? AND owner_id = ?", [Number(req.params.id) || 0, req.auth.uid]);
  res.status(204).end();
}));

export default router;
