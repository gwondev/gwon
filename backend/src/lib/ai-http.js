// AI 라우터가 같이 쓰는 HTTP 처리: 오류 응답, SSE, 하루 사용량, 입력 확인.
import crypto from "node:crypto";
import pool from "../db.js";
import { getClientIp } from "./chat-quota.js";
import { AppError, toAppError } from "./claude.js";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_CHARS = 2_800_000; // base64 기준 약 2MB

const todayKST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());

/** 비동기 오류가 프로세스까지 올라가지 않게 막는다(Express 4). */
export const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (res.headersSent) return res.end();
    const e = toAppError(err);
    res.status(e.status === 499 ? 400 : e.status).json({ error: e.message });
  }
};

/** fn(emit, signal) 을 SSE 응답으로 돌린다. Cloudflare 가 약 100초 무응답이면 끊어서 15초마다 신호를 보낸다. */
export async function stream(res, fn) {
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
    const e = toAppError(err);
    if (!abort.signal.aborted) emit("error", { message: e.message, status: e.status });
  } finally {
    clearInterval(beat);
    res.end();
  }
}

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

/** 하루 사용량을 하나 쓴다. chat_daily_usage 테이블을 서비스 이름 접두사로 나눠 쓴다. */
export async function spendQuota(req, service, { guest, user, all }) {
  const uid = req.auth?.uid;
  const ip = crypto.createHash("sha256").update(`${getClientIp(req)}:${process.env.JWT_SECRET || "gwon"}`).digest("hex").slice(0, 32);
  if ((await bump(uid ? `${service}:user:${uid}` : `${service}:ip:${ip}`)) > (uid ? user : guest)) {
    throw new AppError("오늘 쓸 수 있는 횟수를 모두 썼어요. 내일 다시 와 주세요.", 429);
  }
  if ((await bump(`${service}:all`)) > all) {
    throw new AppError("오늘 준비한 이용량이 모두 찼어요. 내일 다시 와 주세요.", 429);
  }
}

export function readText(value, max) {
  const text = String(value ?? "").trim();
  if (text.length > max) throw new AppError(`${max.toLocaleString()}자 안으로 줄여 주세요.`);
  return text;
}

export function readImages(value, max) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) throw new AppError(`사진은 한 번에 ${max}장까지 올릴 수 있어요.`);
  return value.map((img) => {
    const data = String(img?.data || "");
    if (!IMAGE_TYPES.has(img?.media_type) || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      throw new AppError("JPG, PNG, WEBP 사진만 올릴 수 있어요.");
    }
    if (data.length > MAX_IMAGE_CHARS) throw new AppError("사진이 너무 커요. 더 작은 사진으로 올려 주세요.");
    return { type: "image", source: { type: "base64", media_type: img.media_type, data } };
  });
}
