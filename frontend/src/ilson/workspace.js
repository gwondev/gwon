// 작업대: 열어 둔 서식, 붙임 문서, 사진과 그것을 고치는 일을 모두 여기서 한다.
// AI 가 부른 도구도, 사람이 화면에서 직접 고친 것도 같은 길을 지난다.
import { buildAttachment } from "./attachment.js";
import { GENERAL_KIT, KITS } from "./catalog.js";
import { describe, fillTemplate, openTemplate, widthOf } from "./hwpx.js";

const CHECK_ON = /^(?:√|v|V|✓|✔|☑|■|o|O|예|네|체크|true|1)$/;
const MAX_UNDO = 30;
const fail = (text) => ({ text, is_error: true });

/** AI 에게 보여 줄 때 본인이 직접 적는 칸은 가린다. */
const hidePrivate = (doc) =>
  Object.fromEntries(Object.entries(doc.values).map(([id, v]) => [id, doc.tpl.slots[id - 1].private ? "●●●●" : v]));

const show = (v) => (v === undefined ? "(빈칸)" : v === true ? "√" : v);

/**
 * engine: { load(), glyphs(text), pages(bytes), convert(bytes), jpeg(view, page) }
 * fetchBytes(url): 서식 파일을 받는다.
 */
export function createWorkspace({ engine, fetchBytes }) {
  let state = { docs: [], photos: [], active: null, changed: null, canUndo: false };
  const views = new Map(); // 문서 번호 → 그려 둔 결과
  const past = [];
  const listeners = new Set();
  let notes = []; // 다음 말에 함께 전할, 사람이 직접 한 일
  let marked = false; // 이번 부탁에서 되돌릴 지점을 남겼는지
  let turn = 0; // 사용자가 말할 때마다 1씩 는다
  let queue = Promise.resolve();

  /** 고치는 일은 한 번에 하나씩 한다. 겹치면 앞의 것이 덮여 사라진다. */
  const inOrder = (fn) => {
    const job = queue.then(fn);
    queue = job.catch(() => {});
    return job;
  };

  const set = (patch) => {
    state = { ...state, ...patch, canUndo: past.length > 0 };
    listeners.forEach((fn) => fn());
  };
  const docOf = (id) => state.docs.find((d) => d.id === id);
  const nextId = (word) => {
    for (let n = 1; ; n += 1) if (!docOf(`${word}${n}`)) return `${word}${n}`;
  };

  // ── 그리기 ────────────────────────────────────────────────────────

  const photoMap = () => Object.fromEntries(state.photos.map((p) => [p.id, p]));

  function make(doc) {
    if (doc.kind === "attachment") {
      const bytes = buildAttachment(doc, photoMap());
      return { doc, bytes, ...engine.pages(bytes), rects: new Map() };
    }
    const { bytes, ranges } = fillTemplate(doc.tpl, doc.values);
    const opened = engine.pages(bytes);
    return { doc, bytes, ...opened, rects: opened.slotRects(doc.tpl, ranges) };
  }

  /** 문서를 화면에 그릴 수 있는 상태로 만든다. 내용이 그대로면 다시 만들지 않는다. */
  function view(id) {
    const doc = docOf(id);
    const old = views.get(id);
    if (!doc || old?.doc === doc) return old;
    const next = make(doc);
    old?.close();
    views.set(id, next);
    return next;
  }

  const textOf = (doc) => (doc.kind === "form" ? doc.tpl.paras.map((p) => p.text).join("") + Object.values(doc.values).join("") : JSON.stringify(doc.blocks) + doc.title);

  /** 문서를 바꾸고 다시 그린다. 실패하면 바꾸기 전으로 남는다. */
  async function commit(docs, { changed, active, undoable = true }) {
    await engine.load();
    await engine.glyphs(`${docs.map(textOf).join("")}√■0123456789`);
    const before = state;
    const mark = undoable && !marked;
    if (mark) {
      past.push({ docs: before.docs });
      if (past.length > MAX_UNDO) past.shift();
      marked = true;
    }
    state = { ...state, docs };
    try {
      for (const d of docs) if (views.get(d.id)?.doc !== d) view(d.id);
    } catch (err) {
      state = before;
      if (mark) {
        past.pop();
        marked = false;
      }
      for (const d of before.docs) views.delete(d.id);
      throw err;
    }
    for (const id of [...views.keys()]) {
      if (docs.some((d) => d.id === id)) continue;
      views.get(id).close();
      views.delete(id);
    }
    set({ changed: changed ? { ...changed, at: Date.now() } : null, active: active || (docOf(state.active) ? state.active : docs[0]?.id ?? null) });
  }

  // ── 서식 ──────────────────────────────────────────────────────────

  async function addForms(list, kitId, sameTurn = false) {
    const added = [];
    for (const f of list) {
      const source = await engine.convert(f.bytes || (await fetchBytes(f.url)));
      added.push({ kind: "form", formId: f.id, title: f.title, law: f.law || "", kit: kitId, source, tpl: openTemplate(source), values: {} });
    }
    // 아무것도 적지 않고 새 서식을 열면 앞의 빈 서식은 치운다. AI 가 한 번에 여러 서식을 열 때는 모두 둔다.
    const kept = state.docs.filter((d) => d.kind === "attachment" || Object.keys(d.values).length || (sameTurn && d.turn === turn));
    state = { ...state, docs: kept };
    const docs = [...kept];
    for (const d of added) {
      const n = docs.filter((x) => x.kind === "form").length;
      let id = n + 1;
      while (docs.some((x) => x.id === `서식${id}`)) id += 1;
      docs.push({ ...d, id: `서식${id}`, turn });
    }
    await commit(docs, { active: docs[kept.length].id, undoable: false });
    for (const d of docs) if (d.kind === "form" && !d.pageCount) d.pageCount = views.get(d.id).pages.length;
    return docs.slice(kept.length);
  }

  const formText = (doc) => `## ${doc.id}: ${doc.title}${doc.law ? ` (${doc.law})` : ""}\n${describe(doc.tpl, hidePrivate(doc))}`;

  function cleanValue(slot, value) {
    const v = String(value).replace(/\r/g, "").trim();
    if (!v) return undefined;
    if (slot.kind === "check") return CHECK_ON.test(v) ? true : null;
    if (slot.unit && v.length > slot.unit.length && v.endsWith(slot.unit)) return v.slice(0, -slot.unit.length).trim();
    return v;
  }

  /** 칸을 채운 문서를 만든다. 넣을 수 없는 칸은 이유와 함께 돌려준다. */
  function fillDoc(doc, values, { byHand = false } = {}) {
    const next = { ...doc.values };
    const changed = [];
    const problems = [];
    for (const { slot: id, value } of values) {
      const slot = doc.tpl.slots[id - 1];
      if (!slot) problems.push(`칸 ${id}: 없는 번호입니다.`);
      else if (slot.office) problems.push(`칸 ${id}: 담당자용이라 비워 둡니다.`);
      else if (slot.private && !byHand) problems.push(`칸 ${id}: 본인이 화면에서 직접 적는 칸이라 채우지 않았습니다.`);
      else {
        const v = cleanValue(slot, value);
        if (v === null) problems.push(`칸 ${id}: 체크 칸입니다. √ 또는 빈 문자열만 넣을 수 있습니다.`);
        else if (v !== next[id]) {
          if (v === undefined) delete next[id];
          else next[id] = v;
          changed.push(id);
        }
      }
    }
    return { next: changed.length ? { ...doc, values: next } : doc, changed, problems };
  }

  const replace = (next) => state.docs.map((d) => (d.id === next.id ? next : d));

  // ── AI 가 부르는 도구 ─────────────────────────────────────────────

  const tools = {
    async open_form({ form_id: id, form }) {
      const kit = KITS[id];
      const open = state.docs.filter((d) => d.kind === "form" && (kit ? d.kit === id : d.formId === id));
      const docs = open.length ? open : await addForms(kit ? kit.forms : [{ id, title: form.title, url: form.url, law: `${form.law} ${form.number}`.trim() }], kit ? id : null, true);
      set({ active: docs[0].id });
      return { text: `${docs.map(formText).join("\n\n")}\n\n## 작성 안내\n${(kit || GENERAL_KIT).guide}` };
    },

    async fill({ doc: id, values }) {
      const doc = docOf(id);
      if (doc?.kind !== "form") return fail(`${id} 은(는) 열려 있는 서식이 아닙니다. 지금 있는 문서: ${state.docs.map((d) => d.id).join(", ") || "없음"}`);
      const { next, changed, problems } = fillDoc(doc, values);
      if (changed.length) await commit(replace(next), { changed: { doc: id, slots: changed }, active: id });
      const now = views.get(id);
      const written = values.length - problems.length;
      for (const { slot: s, value } of values) {
        const { overflow, room } = now.rects.get(s) || {};
        const fits = Math.floor(widthOf(String(value)) * room) - 1; // 첫 줄에 들어가는 폭
        if (overflow) problems.push(`칸 ${s}: 글이 칸을 넘칩니다. 더 짧게 적으세요.`);
        // 넓은 칸의 긴 글은 여러 줄이 자연스럽다. 좁은 칸만 알린다.
        else if (room < 1 && fits < 20) problems.push(`칸 ${s}: 칸이 좁아 두 줄로 나뉘었습니다. 한글 ${Math.max(1, Math.floor(fits / 2))}자(숫자·영문은 ${Math.max(2, fits)}자) 안으로 적으면 한 줄에 들어갑니다.`);
      }
      if (now.pages.length > doc.pageCount) problems.push(`글이 길어 쪽수가 ${doc.pageCount}쪽에서 ${now.pages.length}쪽으로 늘었습니다. 줄이거나 붙임 문서로 옮기세요.`);
      return { text: [`${id}: ${written}칸을 적었습니다.`, ...problems].join("\n"), is_error: written === 0 };
    },

    async write_attachment({ doc: id, title, blocks }) {
      const old = docOf(id);
      if (id !== "new" && old?.kind !== "attachment") return fail(`${id} 은(는) 붙임 문서가 아닙니다. 새로 만들려면 new 를 쓰세요.`);
      if (!blocks.length) {
        if (!old) return fail("내용이 없습니다.");
        await commit(state.docs.filter((d) => d !== old), {});
        return { text: `${id} 을(를) 뺐습니다.` };
      }
      const missing = blocks.filter((b) => b.type === "photo" && !state.photos.some((p) => p.id === b.photo)).map((b) => b.photo);
      if (missing.length) return fail(`없는 사진입니다: ${missing.join(", ")}. 있는 사진: ${state.photos.map((p) => p.id).join(", ") || "없음"}`);
      const bad = blocks.find((b) => (b.type === "table" && !b.rows?.length) || ((b.type === "text" || b.type === "heading") && !b.text?.trim()));
      if (bad) return fail(`${bad.type} 블록의 내용이 비어 있습니다.`);
      const next = { id: old?.id || nextId("붙임"), kind: "attachment", title: title.trim() || "붙임", blocks };
      await commit(old ? replace(next) : [...state.docs, next], { changed: { doc: next.id, slots: [] }, active: next.id });
      return { text: `${next.id} “${next.title}”을(를) ${old ? "고쳤습니다" : "만들었습니다"}. ${views.get(next.id).pages.length}쪽입니다.` };
    },

    async change_photo({ from, to, caption }) {
      if (!state.photos.some((p) => p.id === to)) return fail(`${to} 이(가) 없습니다. 있는 사진: ${state.photos.map((p) => p.id).join(", ")}`);
      const used = [];
      const docs = state.docs.map((d) => {
        if (d.kind !== "attachment" || !d.blocks.some((b) => b.photo === from)) return d;
        used.push(d.id);
        return { ...d, blocks: d.blocks.map((b) => (b.photo === from ? { ...b, photo: to, caption: caption ?? b.caption } : b)) };
      });
      if (!used.length) return fail(`문서에 ${from} 이(가) 들어 있지 않습니다. write_attachment 로 넣으세요.`);
      await commit(docs, { changed: { doc: used[0], slots: [] }, active: used[0] });
      return { text: `${used.join(", ")}의 ${from} 을(를) ${to} (으)로 바꿨습니다.` };
    },

    async check_document({ doc: id }) {
      const doc = docOf(id);
      if (!doc) return fail(`${id} 이(가) 없습니다.`);
      const shown = doc.kind === "form" ? make({ ...doc, values: hidePrivate(doc) }) : view(id);
      try {
        const images = shown.pages.slice(0, 4).map((_, i) => engine.jpeg(shown, i));
        const blank = doc.kind === "form"
          ? doc.tpl.slots.filter((s) => !s.office && s.kind !== "check" && doc.values[s.id] === undefined).slice(0, 60).map((s) => `${s.id} ${s.label}${s.private ? "(본인이 직접)" : ""}`)
          : [];
        return { text: `${id} ${shown.pages.length}쪽입니다.${blank.length ? `\n비어 있는 칸: ${blank.join(", ")}` : ""}`, images };
      } finally {
        if (doc.kind === "form") shown.close();
      }
    },
  };

  return {
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get: () => state,
    view,

    /** 도구 하나를 실행한다. 어떤 오류가 나도 결과를 돌려준다. */
    async run(name, input) {
      try {
        return await (tools[name] ? inOrder(() => tools[name](input)) : fail(`없는 도구입니다: ${name}`));
      } catch (err) {
        console.error(`[ilson] ${name}`, err);
        return fail(`실행하지 못했습니다: ${err.message}`);
      }
    },

    /** 여기부터 다음 표시까지의 변경은 되돌리기 한 번에 함께 되돌아간다. */
    startTurn() {
      marked = false;
      turn += 1;
    },

    /** 입력이 만들어지는 동안 먼저 도착한 칸을 보여 준다. */
    preview: ({ doc: id, values }) => inOrder(async () => {
      const doc = docOf(id);
      if (doc?.kind !== "form") return;
      const { next, changed } = fillDoc(doc, values);
      if (changed.length) await commit(replace(next), { changed: { doc: id, slots: changed }, active: id });
    }),

    openForms: (list, kitId = null) => inOrder(async () => {
      const docs = await addForms(list, kitId);
      notes.push(`[사용자가 화면에서 연 서식]\n${docs.map(formText).join("\n\n")}\n\n## 작성 안내\n${(KITS[kitId] || GENERAL_KIT).guide}`);
      return docs;
    }),

    /** 사람이 문서에서 직접 고친 칸. AI 에게는 다음 말과 함께 전한다. */
    setSlot: (id, slotId, value) => inOrder(async () => {
      const doc = docOf(id);
      const { next, changed } = fillDoc(doc, [{ slot: slotId, value }], { byHand: true });
      if (!changed.length) return;
      marked = false;
      await commit(replace(next), { changed: { doc: id, slots: changed } });
      marked = false;
      const slot = doc.tpl.slots[slotId - 1];
      notes.push(`[사용자가 문서에서 직접 고침] ${id} 칸 ${slotId}(${slot.label}): ${slot.private ? "(본인이 적음)" : show(next.values[slotId])}`);
    }),

    undo: () => inOrder(async () => {
      const last = past.pop();
      if (!last) return;
      const diff = [];
      for (const d of state.docs) {
        const was = last.docs.find((x) => x.id === d.id);
        if (was === d) continue;
        if (!was) diff.push(`${d.id} 을(를) 없앰`);
        else if (d.kind === "form") {
          const ids = [...new Set([...Object.keys(d.values), ...Object.keys(was.values)])].filter((k) => d.values[k] !== was.values[k]);
          diff.push(...ids.map((k) => `${d.id} 칸 ${k}: ${d.tpl.slots[k - 1].private ? "(본인이 적음)" : show(was.values[k])}`));
        } else diff.push(`${d.id} 을(를) 고치기 전으로`);
      }
      const doc = state.docs.find((d) => last.docs.find((x) => x.id === d.id && x !== d));
      const slots = doc?.kind === "form" ? doc.tpl.slots.map((s) => s.id).filter((k) => doc.values[k] !== last.docs.find((x) => x.id === doc.id).values[k]) : [];
      await commit(last.docs, { changed: doc && { doc: doc.id, slots }, undoable: false });
      if (diff.length) notes.push(`[사용자가 되돌리기를 누름]\n${diff.join("\n")}`);
      marked = false;
    }),

    addPhoto(photo) {
      const n = Math.max(0, ...state.photos.map((p) => Number(p.id.slice(3)))) + 1;
      const added = { ...photo, id: `사진 ${n}` };
      set({ photos: [...state.photos, added] });
      return added;
    },

    select: (id) => set({ active: id, changed: null }),

    /** 사람이 직접 한 일을 꺼내 비운다. */
    takeNotes() {
      const out = notes.join("\n\n");
      notes = [];
      return out;
    },
    putNotes: (text) => text && (notes = [text, ...notes]),

    /** 대화가 끊긴 뒤 새 대화에 넘길 지금 상태. */
    summary() {
      if (!state.docs.length) return "";
      const parts = state.docs.map((d) => (d.kind === "form" ? formText(d) : `## ${d.id}: ${d.title}\n${JSON.stringify(d.blocks)}`));
      const kits = [...new Set(state.docs.map((d) => d.kit).filter(Boolean))].map((k) => `## 작성 안내\n${KITS[k].guide}`);
      return `[이어서 하는 작업입니다. 지금 화면에 있는 문서]\n${parts.join("\n\n")}\n${kits.join("\n")}\n올린 사진: ${state.photos.map((p) => `${p.id}(${p.note || "설명 없음"})`).join(", ") || "없음"}`;
    },

    /** 저장할 내용. 본인이 직접 적은 칸은 넣지 않는다. */
    save: () => ({
      docs: state.docs.map((d) => (d.kind === "form"
        ? { ...d, tpl: undefined, values: Object.fromEntries(Object.entries(d.values).filter(([id]) => !d.tpl.slots[id - 1].private)) }
        : d)),
      photos: state.photos.map((p) => ({ ...p, url: undefined })),
      active: state.active,
    }),

    restore: (saved) => inOrder(async () => {
      state = { ...state, photos: saved.photos };
      const docs = [];
      for (const d of saved.docs) docs.push(d.kind === "form" ? { ...d, tpl: openTemplate(d.source) } : d);
      await commit(docs, { active: saved.active, undoable: false });
    }),

    reset() {
      for (const v of views.values()) v.close();
      views.clear();
      past.length = 0;
      notes = [];
      set({ docs: [], photos: [], active: null, changed: null });
    },
  };
}
