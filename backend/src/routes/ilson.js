// 「나랏일손」 API.
import { Router } from "express";
import { optionalAuth } from "../auth-middleware.js";
import { handle, readImages, readText, spendQuota, stream } from "../lib/ai-http.js";
import { withLock } from "../lib/ai-session.js";
import { AppError, isReady } from "../lib/claude.js";
import { addInput, canRetry, createSession, getSession, isWaitingForTools, locate, runAgent } from "../ilson/agent.js";
import { countForms, getForm, searchForms } from "../ilson/forms.js";

const router = Router();

const QUOTA = { guest: 60, user: 120, all: 300 };
const MAX_TEXT = 3000;
const MAX_CONTEXT = 20_000;
const MAX_RESULT = 40_000;
const MAX_PHOTOS = 4;
const PHOTO_NAME = /^사진 \d{1,3}$/;

const spend = (req) => spendQuota(req, "ilson", QUOTA);
const requireReady = () => {
  if (!isReady()) throw new AppError("AI 연결을 준비하고 있어요. 잠시 뒤에 다시 와 주세요.", 503);
};

function readPhotos(value) {
  const images = readImages(value, MAX_PHOTOS);
  return images.map((image, i) => {
    const id = String(value[i].id || "");
    if (!PHOTO_NAME.test(id)) throw new AppError("사진을 다시 올려 주세요.");
    return { id, note: readText(value[i].note, 200), image };
  });
}

function readResults(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 40) throw new AppError("요청을 이해하지 못했어요.");
  return value.map((r) => ({
    id: String(r?.id || ""),
    text: String(r?.text ?? "").slice(0, MAX_RESULT),
    is_error: Boolean(r?.is_error),
    images: readImages(r?.images, 4),
  }));
}

router.get("/status", (_req, res) => res.json({ ready: isReady(), forms: countForms() }));

router.get("/forms", handle(async (req, res) => {
  const query = readText(req.query.q, 60);
  res.json({ forms: query ? searchForms(query, 20) : [] });
}));

router.get("/forms/:id", handle(async (req, res) => {
  const form = getForm(req.params.id);
  if (!form) throw new AppError("없는 서식이에요.", 404);
  res.json(form);
}));

// POST /api/ilson/run  { sessionId?, text?, context?, photos?, results?, retry? }
// context 는 대화가 끊긴 뒤 이어 갈 때 브라우저가 보내는 문서 상태다.
router.post("/run", optionalAuth, handle(async (req, res) => {
  requireReady();
  const body = req.body || {};
  const text = readText(body.text, MAX_TEXT);
  const context = String(body.context ?? "").slice(0, MAX_CONTEXT);
  const photos = readPhotos(body.photos);
  const results = readResults(body.results);
  const existing = body.sessionId ? getSession(body.sessionId) : null;
  const continuing = existing && isWaitingForTools(existing) && results.length > 0;
  if (body.retry && !(existing && canRetry(existing))) {
    throw new AppError("이어서 할 수 없어요. 다시 말해 주세요.", 410);
  }
  if (!body.retry && !continuing && !text && !photos.length) throw new AppError("하고 싶은 말을 적어 주세요.");
  // 도구 결과를 이어 보내는 것은 같은 부탁의 연속이라 횟수에 넣지 않는다.
  if (!continuing || text || photos.length) await spend(req);

  const session = existing || createSession();
  await withLock(session, async () => {
    if (!body.retry) addInput(session, { text: context ? `${context}\n\n${text}` : text, photos, results });
    await stream(res, async (emit, signal) => {
      emit("session", { id: session.id });
      await runAgent(session, emit, signal);
    });
  });
}));

// POST /api/ilson/locate  { image, reference, target }
router.post("/locate", optionalAuth, handle(async (req, res) => {
  requireReady();
  const [image] = readImages([req.body?.image], 1);
  const reference = readText(req.body?.reference, 60);
  const target = readText(req.body?.target, 60);
  if (!reference || !target) throw new AppError("무엇을 잴지 알려 주세요.");
  await spend(req);
  await stream(res, async (emit, signal) => emit("points", await locate({ image, reference, target }, signal)));
}));

export default router;
