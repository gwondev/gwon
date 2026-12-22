// 대화 세션 보관함. 대화는 서버 메모리에만 두고, 오래되면 지운다.
import crypto from "node:crypto";
import { AppError } from "./claude.js";

const TTL_MS = 2 * 60 * 60 * 1000;
const MAX_SESSIONS = 300;

export function createStore() {
  const sessions = new Map();

  function sweep() {
    const now = Date.now();
    for (const [id, s] of sessions) if (now - s.usedAt > TTL_MS && !s.busy) sessions.delete(id);
    // Map 은 넣은 순서를 지키므로 앞쪽이 가장 오래된 세션이다.
    for (const [id, s] of sessions) {
      if (sessions.size < MAX_SESSIONS) break;
      if (!s.busy) sessions.delete(id);
    }
  }

  return {
    create(fields) {
      sweep();
      const session = { id: crypto.randomUUID(), usedAt: Date.now(), busy: false, ...fields };
      sessions.set(session.id, session);
      return session;
    },
    get(id) {
      const s = sessions.get(String(id || ""));
      if (!s) throw new AppError("대화가 만료됐어요. 처음부터 다시 시작해 주세요.", 410);
      s.usedAt = Date.now();
      return s;
    },
  };
}

/** 같은 세션에서 요청이 겹치면 대화 기록이 꼬이므로 하나씩만 처리한다. */
export async function withLock(session, fn) {
  if (session.busy) throw new AppError("앞의 요청을 처리하고 있어요. 잠시만 기다려 주세요.", 409);
  session.busy = true;
  try {
    return await fn();
  } finally {
    session.busy = false;
    session.usedAt = Date.now();
  }
}
