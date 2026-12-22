// 한글 문서를 화면에 그리는 엔진(@rhwp/core, WASM)을 불러오고, 문서와 칸의 위치를 알아낸다.
import "@fontsource-variable/noto-sans-kr/index.css";
import init, { HwpDocument } from "@rhwp/core";

let loading = null;

/** 엔진을 한 번만 받는다. onProgress 는 0~1. */
export function loadEngine(onProgress = () => {}) {
  loading ??= start(onProgress).catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

async function start(onProgress) {
  const res = await fetch(__HWP_ENGINE_URL__);
  if (!res.ok || !res.body) throw new Error("문서 엔진을 내려받지 못했어요. 인터넷 연결을 확인해 주세요.");
  const total = Number(res.headers.get("content-length")) || 12_000_000;
  const [first, body] = await peek(res.body);
  let got = 0;
  let stream = body.pipeThrough(new TransformStream({
    transform(chunk, out) {
      got += chunk.length;
      onProgress(Math.min(0.98, got / total));
      out.enqueue(chunk);
    },
  }));
  // 중간 서버가 압축을 미리 풀어 주기도 하므로 gzip 표시를 보고 정한다.
  if (first[0] === 0x1f && first[1] === 0x8b) stream = stream.pipeThrough(new DecompressionStream("gzip"));

  const ruler = document.createElement("canvas").getContext("2d");
  globalThis.measureTextWidth = (font, text) => {
    if (ruler.font !== font) ruler.font = font;
    return ruler.measureText(text).width;
  };
  await init({ module_or_path: new Response(stream, { headers: { "Content-Type": "application/wasm" } }) });
  onProgress(1);
}

async function peek(stream) {
  const reader = stream.getReader();
  const { value: first = new Uint8Array() } = await reader.read();
  const rest = new ReadableStream({
    start: (c) => c.enqueue(first),
    async pull(c) {
      const { value, done } = await reader.read();
      if (done) c.close();
      else c.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return [first, rest];
}

const fontText = new Set();
/** 캔버스에 그리기 전에 그 글자가 든 글꼴 조각을 받아 둔다. */
export async function loadGlyphs(text) {
  const fresh = [...new Set(text)].filter((c) => !fontText.has(c)).join("");
  if (!fresh) return;
  await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 16px "Noto Sans KR"`, fresh))).catch(() => {});
  for (const c of fresh) fontText.add(c);
}

/** HWP 를 HWPX 로 바꾼다. 이미 HWPX 면 그대로 돌려준다. */
export async function toHwpx(bytes) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return bytes;
  await loadEngine();
  const doc = new HwpDocument(bytes);
  try {
    return doc.exportHwpx();
  } finally {
    doc.free();
  }
}

export function openPages(bytes) {
  const doc = new HwpDocument(bytes);
  const pages = Array.from({ length: doc.pageCount() }, (_, i) => {
    const { width, height } = JSON.parse(doc.getPageInfo(i));
    return { width, height };
  });
  let open = true;
  return {
    pages,
    draw: (page, canvas, scale) => open && doc.renderPageToCanvas(page, canvas, scale),
    slotRects: (tpl, ranges) => slotRects(doc, tpl, ranges),
    close() {
      if (open) doc.free();
      open = false;
    },
  };
}

const parse = (fn) => {
  try {
    return JSON.parse(fn());
  } catch {
    return null;
  }
};

/** 칸마다 { page, x, y, w, h, overflow, room } 을 구한다. 단위는 쪽 크기와 같은 px. room 은 줄이 나뉘었을 때 첫 줄에 들어가는 비율(0~1). */
function slotRects(doc, tpl, ranges) {
  const rects = new Map();
  for (const s of tpl.slots) {
    if (s.office) continue;
    const p = tpl.paras[s.para];
    const { from, to } = ranges.get(s.id);
    const inTable = p.path.length > 0;
    const path = JSON.stringify(p.path);
    const at = parse(() => (inTable ? doc.getCursorRectByPath(p.sec, p.para, path, from) : doc.getCursorRect(p.sec, p.para, from)));
    if (!at) continue;
    const lines = to > from && parse(() => {
      const last = p.path.at(-1)?.cellParaIndex;
      return inTable
        ? doc.getSelectionRectsInCellByPath(p.sec, p.para, path, last, from, last, to)
        : doc.getSelectionRects(p.sec, p.para, from, p.para, to);
    });
    const cell = at.cellBounds;
    let box = { x: at.x, y: at.y, w: 0, h: at.height };
    let room = 1;
    if (Array.isArray(lines) && lines.length) {
      const x = Math.min(...lines.map((r) => r.x));
      const y = Math.min(...lines.map((r) => r.y));
      const all = lines.reduce((n, r) => n + r.width, 0);
      if (cell && lines.length > 1 && all > 0) room = Math.min(1, (cell.x + cell.w - lines[0].x) / all);
      box = { x, y, w: Math.max(...lines.map((r) => r.x + r.width)) - x, h: Math.max(...lines.map((r) => r.y + r.height)) - y };
    }
    // 칸 끝까지 적을 수 있는 자리는 누르기 쉽게 칸 오른쪽 끝까지 넓힌다.
    if (cell && s.kind !== "gap" && s.kind !== "check" && s.kind !== "lead") {
      if (!p.text.trim()) box = { x: cell.x + 1, y: cell.y + 1, w: cell.w - 2, h: cell.h - 2 };
      else if (lines?.length > 1 || s.kind === "below") box = { x: cell.x + 1, y: box.y, w: cell.w - 2, h: Math.max(box.h, 14) };
      else box.w = Math.max(box.w, cell.x + cell.w - box.x - 1);
    }
    rects.set(s.id, { page: at.pageIndex, ...box, w: Math.max(box.w, 12), overflow: Boolean(at.cellOverflowed), room });
  }
  return rects;
}

/** 작업대가 쓰는 묶음. */
export const engine = {
  load: loadEngine,
  glyphs: loadGlyphs,
  pages: openPages,
  convert: toHwpx,
  /** AI 가 볼 쪽 그림. */
  jpeg(view, page) {
    const canvas = document.createElement("canvas");
    view.draw(page, canvas, 1.3);
    const url = canvas.toDataURL("image/jpeg", 0.82);
    return { media_type: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
  },
};
