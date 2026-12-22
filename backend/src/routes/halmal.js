// 「할말」 API.
import { Router } from "express";
import pool from "../db.js";
import { optionalAuth, requireAuth } from "../auth-middleware.js";
import { handle, readImages, readText, spendQuota, stream } from "../lib/ai-http.js";
import { withLock } from "../lib/ai-session.js";
import { AppError, isReady } from "../lib/claude.js";
import {
  addUserInput, canRetry, createSession, getSession, practiceFeedback, practiceTurn, runAgent, startPractice,
} from "../halmal/agent.js";

const router = Router();

const QUOTA = { guest: 40, user: 80, all: Number(process.env.HALMAL_DAILY_CAP) || 200 };
const MAX_TEXT = 2000;
const MAX_IMAGES = 2;
const MAX_CASES = 50;

const spend = (req) => spendQuota(req, "halmal", QUOTA);

// ── 상담 ────────────────────────────────────────────────────────────

router.get("/status", (_req, res) => res.json({ ready: isReady() }));

// POST /api/halmal/run  { sessionId?, text?, images?, retry? }
router.post("/run", optionalAuth, handle(async (req, res) => {
  if (!isReady()) throw new AppError("AI 연결을 준비하고 있어요. 잠시 뒤에 다시 와 주세요.", 503);
  const { sessionId, retry } = req.body || {};
  const text = readText(req.body?.text, MAX_TEXT);
  const images = readImages(req.body?.images, MAX_IMAGES);
  const existing = sessionId ? getSession(sessionId) : null;
  if (retry && !(existing && canRetry(existing))) {
    throw new AppError("이어서 할 수 없어요. 처음부터 다시 시작해 주세요.", 410);
  }
  if (!retry && !text && !images.length) throw new AppError("상황을 한 줄이라도 적어 주세요.");
  await spend(req);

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
  const text = readText(req.body?.text, MAX_TEXT).slice(0, 500);
  if (!text) throw new AppError("할 말을 적어 주세요.");
  await spend(req);
  await withLock(session, () => stream(res, (emit, signal) => practiceTurn(session, text, emit, signal)));
}));

router.post("/practice/feedback", optionalAuth, handle(async (req, res) => {
  const session = getSession(req.body?.sessionId);
  await spend(req);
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
  if (!plan) throw new AppError("저장할 결과가 아직 없어요.", 409);
  const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM halmal_cases WHERE owner_id = ?", [req.auth.uid]);
  if (n >= MAX_CASES) throw new AppError(`보관함은 ${MAX_CASES}개까지 담을 수 있어요. 지난 기록을 지워 주세요.`, 409);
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
