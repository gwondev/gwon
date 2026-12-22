// AI 일손과 주고받는 대화. 서버가 부탁한 도구를 작업대에서 실행하고 결과를 돌려보낸다.
import { josa } from "./josa.js";
import { forApi } from "./photo.js";
import { hasPrivate, maskPrivate } from "./privacy.js";

const MAX_HOPS = 30;
const DOING = {
  open_form: "서식을 펴고 있어요",
  search_forms: "맞는 서식을 찾고 있어요",
  fill: "칸을 채우고 있어요",
  write_attachment: "붙임 문서를 쓰고 있어요",
  change_photo: "사진을 바꾸고 있어요",
  check_document: "종이 모양을 살펴보고 있어요",
  web_search: "낼 곳을 찾고 있어요",
};
const THINKING = "생각하고 있어요";

/** post(path, body, { signal, on }) 는 SSE 를 끝까지 읽는다. */
export function createHelper({ ws, post, onFinish = () => {} }) {
  let state = { log: [], busy: "", ask: null, finish: null };
  let sessionId = null;
  let held = []; // 질문이나 마무리와 함께 끝난 도구 결과. 다음 말과 같이 보낸다.
  let failed = null; // { body, accepted } 다시 해 볼 요청
  let abort = null;
  let nextId = 1;
  const listeners = new Set();

  const set = (patch) => {
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  };
  const say = (kind, fields) => set({ log: [...state.log, { id: nextId++, kind, ...fields }] });

  function receipt(name, input, result) {
    if (result.is_error) return;
    const doc = ws.get().docs.find((d) => d.id === input.doc);
    if (name === "open_form") {
      const active = ws.get().docs.find((d) => d.id === ws.get().active);
      say("did", { text: `${active.title} 서식을 폈어요`, doc: active.id });
    } else if (name === "fill") {
      const slots = input.values.map((v) => v.slot);
      const one = input.values.length === 1 && doc.tpl.slots[slots[0] - 1];
      const text = one && one.kind !== "check" && doc.values[one.id] ? `${one.name}: ${doc.values[one.id]}` : `${doc.title}에 ${slots.length}칸을 적었어요`;
      say("did", { text, doc: doc.id, slots });
    } else if (name === "write_attachment") {
      const made = ws.get().docs.find((d) => d.id === ws.get().active);
      say("did", input.blocks.length ? { text: `${josa(made.title, "을")} 썼어요`, doc: made.id } : { text: "붙임 문서를 뺐어요" });
    } else if (name === "change_photo") {
      say("did", { text: `${josa(input.from, "을")} ${josa(input.to, "으로")} 바꿨어요`, doc: ws.get().active });
    }
  }

  /** 서버와 한 번 주고받는다. */
  async function hop(body, signal) {
    const out = { calls: [], ask: null, finish: null, accepted: false };
    const drawing = [];
    try {
      await post("/ilson/run", { ...body, sessionId }, {
        signal,
        on(event, data) {
          if (event === "session") {
            sessionId = data.id;
            out.accepted = true;
          } else if (event === "working") set({ busy: DOING[data.tool] || THINKING });
          else if (event === "note") say("note", { text: data.text });
          else if (event === "step") say("did", { text: data.text });
          else if (event === "filling") drawing.push(ws.preview(data).catch(() => {}));
          else if (event === "tools") out.calls = data.calls;
          else if (event === "ask") out.ask = data;
          else if (event === "finish") out.finish = data;
          else if (event === "say") say("say", { text: data.text });
        },
      });
    } catch (err) {
      throw Object.assign(err, { accepted: out.accepted });
    }
    await Promise.all(drawing);
    return out;
  }

  /** 대화가 사라졌으면(시간 초과, 서버 재시작) 지금 문서를 설명하고 새 대화로 잇는다. */
  function reviveBody(body) {
    sessionId = null;
    ws.takeNotes();
    const mine = state.log.filter((i) => i.kind === "me").slice(-6).map((i) => `- ${i.text || "(사진)"}`).join("\n");
    return { text: body.text || "이어서 해 주세요.", photos: body.photos, context: `${ws.summary()}\n사용자가 앞서 한 말:\n${mine}`.slice(0, 19_000) };
  }

  async function run(first) {
    const controller = new AbortController();
    const { signal } = controller;
    abort = controller;
    failed = null;
    set({ busy: THINKING, ask: null });
    let body = first;
    let revived = false;
    let waits = 0;
    try {
      for (let n = 0; n < MAX_HOPS; n += 1) {
        let out;
        try {
          out = await hop(body, signal);
        } catch (err) {
          if (err.status === 410 && !revived) {
            revived = true;
            body = reviveBody(body);
            continue;
          }
          if (err.status === 409 && waits < 5) {
            waits += 1;
            await new Promise((r) => setTimeout(r, 800));
            continue;
          }
          failed = { body, accepted: err.accepted };
          throw err;
        }
        const results = [];
        held = results;
        for (const call of out.calls) {
          if (signal.aborted) throw new DOMException("멈춤", "AbortError");
          set({ busy: DOING[call.name] || THINKING });
          const result = await ws.run(call.name, call.input);
          results.push({ id: call.id, ...result });
          receipt(call.name, call.input, result);
        }
        if (out.ask) set({ ask: out.ask });
        if (out.finish) {
          say("say", { text: out.finish.summary });
          set({ finish: out.finish });
          onFinish(out.finish);
        }
        if (out.ask || out.finish || !out.calls.length) return;
        body = { results };
        held = [];
        set({ busy: THINKING });
      }
    } catch (err) {
      if (abort !== controller) return; // 새로 시작을 눌렀다
      if (err.name === "AbortError") say("note", { text: "멈췄어요. 이어서 할 일을 말해 주세요." });
      else say("error", { text: err.message, again: Boolean(failed) });
    } finally {
      if (abort === controller) {
        abort = null;
        set({ busy: "" });
      }
    }
  }

  return {
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get: () => state,

    /** text 를 보낸다. photos 는 작업대에 넣은 사진들. */
    send(text, photos = []) {
      const said = maskPrivate(text.trim());
      if (state.busy || (!said && !photos.length)) return undefined;
      const cleanLog = state.log.filter((i) => i.kind !== "error");
      if (cleanLog.length !== state.log.length) set({ log: cleanLog });
      say("me", { text: said, photos: photos.map(({ id, url }) => ({ id, url })) });
      if (hasPrivate(text)) say("note", { text: "주민등록번호는 가리고 보냈어요. 문서의 빨간 칸에 직접 적어 주세요." });
      ws.startTurn();
      const context = sessionId ? ws.takeNotes() : (ws.takeNotes(), ws.summary());
      const body = { text: said, photos: photos.map(forApi), ...(context ? { context: context.slice(0, 19_000) } : {}), ...(held.length ? { results: held } : {}) };
      held = [];
      return run(body);
    },

    retry() {
      if (!failed || state.busy) return undefined;
      const { body, accepted } = failed;
      set({ log: state.log.filter((i) => i.kind !== "error") });
      return run(accepted ? { retry: true, text: body.text, photos: body.photos } : body);
    },

    stop: () => abort?.abort(),

    save: () => ({ log: state.log.filter((i) => i.kind !== "error").map((i) => ({ ...i, photos: i.photos?.map(({ id }) => ({ id })) })), finish: state.finish }),
    restore({ log, finish }) {
      nextId = Math.max(0, ...log.map((i) => i.id)) + 1;
      set({ log, finish });
    },

    reset() {
      const running = abort;
      abort = null;
      running?.abort();
      sessionId = null;
      held = [];
      failed = null;
      set({ log: [], busy: "", ask: null, finish: null });
    },
  };
}
