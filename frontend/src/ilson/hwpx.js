// HWPX 서식 엔진.
//
// 서식에서 "사람이 적는 자리"(빈칸·괄호·체크칸)만 찾아 번호를 붙이고, 그 자리에만 값을 넣는다.
// 인쇄된 글자는 자리에 들어 있지 않으므로 AI 가 무엇을 보내도 바뀌지 않는다.
// 값은 늘 원본 서식에 처음부터 다시 채운다. 몇 번을 고쳐도 서식이 조금씩 망가지지 않는다.
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const ENTITY = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
export const escapeXml = (s) =>
  // XML 1.0 에 쓸 수 없는 제어 문자는 버린다. 하나라도 섞이면 한글이 파일을 열지 못한다.
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ── XML: 원문 위치를 기억하는 작은 파서 ─────────────────────────────

function parseXml(src) {
  const root = { name: "#root", start: 0, open: 0, close: src.length, end: src.length, kids: [], parent: null, attrs: "" };
  let node = root;
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  for (let m; (m = re.exec(src)); ) {
    if (!m[2]) continue;
    const at = m.index;
    const end = re.lastIndex;
    if (m[1]) {
      if (node.name !== m[2]) throw new Error("서식 파일의 구조가 깨져 있어요.");
      node.close = at;
      node.end = end;
      node = node.parent;
    } else {
      const el = { name: m[2], attrs: m[3], start: at, open: end, close: end, end, kids: [], parent: node, empty: Boolean(m[4]) };
      node.kids.push(el);
      if (!m[4]) node = el;
    }
  }
  if (node !== root) throw new Error("서식 파일의 구조가 깨져 있어요.");
  return root;
}

const attr = (el, name) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`).exec(el?.attrs || "")?.[1] ?? "";
const kid = (el, name) => el.kids.find((k) => k.name === name);
const kidsOf = (el, name) => el.kids.filter((k) => k.name === name);
const walk = (el, fn) => el.kids.forEach((k) => (fn(k), walk(k, fn)));

// ── 문단 글자: 글자마다 원문 어디에 있는지 적어 둔다 ────────────────

const INLINE = { "hp:lineBreak": "\n", "hp:tab": "\t", "hp:nbSpace": "\u00a0", "hp:fwSpace": "\u3000", "hp:hyphen": "-" };

function readChars(src, t) {
  const chars = [];
  const raw = (from, to) => {
    const re = /&(#x[\da-f]+|#\d+|\w+);|[\s\S]/giu;
    re.lastIndex = from;
    for (let m; re.lastIndex < to && (m = re.exec(src)); ) {
      const name = m[1];
      const ch = !name ? m[0] : name[0] === "#" ? String.fromCodePoint(name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : (ENTITY[name] ?? m[0]);
      for (let i = 0; i < ch.length; i += 1) chars.push({ ch: ch[i], from: m.index, to: re.lastIndex });
    }
  };
  let at = t.open;
  for (const k of t.kids) {
    raw(at, k.start);
    if (INLINE[k.name]) chars.push({ ch: INLINE[k.name], from: k.start, to: k.end });
    at = k.end;
  }
  raw(at, t.close);
  return chars;
}

const isControl = (el) => el.name !== "hp:t" && el.name !== "hp:markpenBegin" && el.name !== "hp:markpenEnd";

function readParagraph(src, p, address) {
  const chars = [];
  const texts = [];
  const controls = [];
  for (const run of kidsOf(p, "hp:run")) {
    for (const el of run.kids) {
      if (el.name === "hp:t") {
        texts.push(el);
        chars.push(...readChars(src, el));
      } else if (isControl(el)) {
        controls.push({ el, at: chars.length });
      }
    }
  }
  return { p, chars, texts, controls, text: chars.map((c) => c.ch).join(""), ...address };
}

// ── 적는 자리 찾기 ──────────────────────────────────────────────────

const SPACE = "[ \\t\\u00a0\\u3000]";
const MARK_RE = new RegExp(`\\[${SPACE}*\\]|［${SPACE}*］|□|☐`, "g");
const GAP_RE = new RegExp(`${SPACE}{2,}|_{2,}|\\(${SPACE}\\)`, "g");
const NUMBER_ONLY = /^[①-⑳㉑-㉟⓪]$/;
const PRIVATE_RE = /주민\s*(?:등록)?\s*번호|외국인\s*등록\s*번호|여권\s*번호|계좌\s*(?:번호)?|카드\s*번호|운전\s*면허\s*번호|비밀\s*번호/;

/** 화면에 보이는 너비(반각 1, 전각 2). */
export const widthOf = (s) => [...s].reduce((n, c) => n + (/[\u1100-\u11ff\u2e80-\ua4cf\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6√■①-⑳㎡℃]/.test(c) ? 2 : 1), 0);

const UNIT_RE = /^(?:명|년|월|일|시|군|구|면|읍|동|리|번지|원|만원|㎡|평|개|대|건|호|세|부|회|차|에게|[-~.)]|\()/;
/** "  원인"처럼 들여 쓴 낱말은 단위가 아니다. */
const UNIT_ALONE = /^(?:[^가-힣]|(?:번지|만원|에게|[가-힣])(?:간|도|분|정|이|에|에게|부터|까지)?(?![가-힣]))/;
const LABEL_AHEAD = /^[가-힣A-Za-z()ㆍ· \u3000]{1,16}[:：]/;
/** 줄 끝에 홀로 있는 이름표. 앞의 빈칸은 줄을 맞춘 것이고, 적는 자리는 이 뒤다. */
const LAST_LABEL = /(?:^|\s)(?:주\s*소|성\s*명|이\s*름|전화(?:\s*번호)?|연락처|생년월일)$/;
/** "①성명(명칭)"처럼 번호가 붙은 짧은 이름표. 문장이나 "신청서 1부" 같은 목록은 아니다. */
const NUMBERED = /^[①-⑳]\s*(?!.*(?:\d|부$|서류$|경우$|증명$|정보$|사유$|신청$|다$|[.,]))[가-힣()ㆍ·/ ]{2,18}$/;
/** 칸이 높고 가운데 맞춤이라도 이름표 옆에 적는 것이 분명한 말. */
const BESIDE = /^(?:[①-⑳]\s*)?(?:성\s*명|주\s*소|이\s*름|상\s*호|명\s*칭|직\s*업|소재지|생년월일|전화|휴대|연락처|(?:주민|사업자|법인)\s*등록\s*번호)/;
const LONE = /(?:^|[\s\u3000)])([가-힣])$/;

/** 글자 사이를 벌리려고 넣은 빈칸(성  명), 들여쓰기, 기호 앞 여백은 적는 자리가 아니다. */
function isDecorative(text, from, to) {
  const before = text.slice(0, from);
  const after = text.slice(to).trimStart();
  const prev = before.trimEnd().slice(-1);
  if (/^\d{1,2}$/.test(before.trim()) && /^[가-힣]{2}/.test(after)) return true; // "01  참가자 정보" 같은 제목 번호
  if (/^[·ㆍ|]/.test(after) || /[·ㆍ|]/.test(prev)) return true; // 가운뎃점을 띄운 빈칸
  if (/^(?:귀하|귀중|※|\*|▶|→|➔|\[\s*\]|□)/.test(after)) return true;
  if (LAST_LABEL.test(after.trimEnd()) && !/\s/.test(after.trimEnd())) return true;
  if (!before.trim() && /^(?:\([^)]*(?:다|요|시오|작성)\.?\)|-\s*[가-힣]|[가-힣]\.\s)/.test(after)) return true; // 들여 쓴 안내문
  if (!before.trim()) return !(UNIT_RE.test(after) && UNIT_ALONE.test(after)) || /^\(\s*\)/.test(after);
  if (/※[^:：]*$/.test(before)) return true; // 안내문 줄을 맞춘 빈칸
  if (/^\([\s\u3000]+\)/.test(after)) return true; // 바로 뒤 괄호가 적는 자리다
  const lone = LONE.exec(before);
  if (lone && /^[가-힣](?:[\s\u3000:：)]|$)/.test(after) && !(/[년월]/.test(lone[1]) && /^[월일]/.test(after))) return true;
  if (!/[:：(\-~]/.test(prev) && LABEL_AHEAD.test(after)) return true;
  return false;
}

function findSlots(para, cell) {
  const { text } = para;
  const slots = [];
  const used = new Array(text.length).fill(false);
  const add = (kind, from, to) => {
    for (let i = from; i < to; i += 1) used[i] = true;
    slots.push({ kind, from, to });
  };
  for (const m of text.matchAll(MARK_RE)) {
    const to = m.index + m[0].length;
    if (/^\s*(?:에는|에\s|안에|란에|표시)/.test(text.slice(to))) for (let i = m.index; i < to; i += 1) used[i] = true;
    else add("check", m.index, to);
  }
  const tail = text.trimEnd();
  for (const m of text.matchAll(GAP_RE)) {
    let from = m.index;
    let to = m.index + m[0].length;
    const line = m[0][0] === "_"; // 밑줄은 어디에 있든 적는 자리다
    if (used[from] || (!line && (to === text.length || text[from - 1] === "_"))) continue;
    if (m[0][0] === "(") (from += 1), (to -= 1);
    else if (!line && isDecorative(text, from, to)) continue;
    add("gap", from, to);
  }
  const inCell = Boolean(cell);
  // "년  월  일", "(서명 또는 인)" 앞에 빈칸이 없으면 맨 앞에 끼워 넣을 자리를 만든다.
  if (/^(?:년\s|\s?\((?:서명|인\)))/.test(text)) slots.push({ kind: "lead", from: 0, to: 0 });
  if (!tail) {
    if (inCell && cell.writable) add("end", 0, text.length);
  } else if (inCell && para.isLast && !slots.length && (/\n\s*$/.test(text) || /^\(?예\s*[:：)]/.test(text))) {
    add("below", tail.length, text.length); // 안내 문구 아래에 비워 둔 줄, "예: …"만 적힌 칸
  } else if (/[:：]$/.test(tail) || /\S\s{2,}\S+$/.test(tail) && LAST_LABEL.test(tail) || (inCell && /(?:^|\s)[-~]$/.test(tail)) || (inCell && para.isLast && NUMBER_ONLY.test(tail))) {
    add("end", tail.length, text.length);
  } else if (inCell && cell.after && para.isLast && !slots.length && tail.length <= 40 && /[가-힣A-Za-z①-⑳]/.test(tail) && !/[다요음임]\.?$|[\]>]$|쪽\)$|귀[하중]$|^[(※*]|^\d+\./.test(tail.trim()) && (!/^[①-⑳]/.test(tail.trim()) || NUMBERED.test(tail.trim()))) {
    slots.push({ kind: cell.after, from: text.length, to: text.length });
  }
  return slots.sort((x, y) => x.from - y.from);
}

// ── 서식 읽기 ───────────────────────────────────────────────────────

/** 바탕이 어두운 칸은 "담당 공무원이 적는 칸"이고, 테두리가 없는 빈칸은 간격을 맞추려는 칸이다. */
function readFills(header) {
  const dark = new Set();
  const borderless = new Set();
  const tinted = new Set(); // 바탕에 색이 있는 칸은 이름표다
  const centered = new Set(); // 가운데로 맞춘 문단은 대개 칸 이름이다
  walk(parseXml(header), (el) => {
    if (el.name === "hh:paraPr" && attr(kid(el, "hh:align"), "horizontal") === "CENTER") centered.add(attr(el, "id"));
    if (el.name !== "hh:borderFill") return;
    const id = attr(el, "id");
    const sides = el.kids.filter((k) => /^hh:(?:left|right|top|bottom)Border$/.test(k.name));
    if (sides.filter((k) => attr(k, "type") !== "NONE").length < 1) borderless.add(id);
    walk(el, (k) => {
      const color = k.name === "hc:winBrush" && /^#([\da-f]{6})$/i.exec(attr(k, "faceColor"))?.[1];
      if (!color) return;
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16));
      if (r === g && g === b && r < 225 && r > 60) dark.add(id);
      if (Math.max(r, g, b) - Math.min(r, g, b) > 4) tinted.add(id);
    });
  });
  return { dark, borderless, centered, tinted };
}

const OFFICE_LABEL = /^(?:접수\s*번호|접수\s*일자?|접수\s*일시|처리\s*기간|담당\s*공무원)/;

const MAX_BYTES = 40 * 1024 * 1024;

export function openTemplate(bytes) {
  let total = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      total += f.originalSize;
      if (total > MAX_BYTES) throw new Error("파일이 너무 커요.");
      return true;
    },
  });
  const names = Object.keys(files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
  if (!names.length || !files["Contents/header.xml"]) throw new Error("한글 문서가 아니에요.");
  const { dark, borderless, centered, tinted } = readFills(strFromU8(files["Contents/header.xml"]));

  const paras = [];
  const slots = [];
  const outline = []; // AI 에게 보여 줄 줄 목록

  const addPara = (src, p, address, cell) => {
    const para = readParagraph(src, p, address);
    para.index = paras.length;
    paras.push(para);
    para.slots = findSlots(para, cell).map((s) => ({ ...s, para: para.index }));
    return para;
  };

  /** "신청인 | (서명 또는 인)" 처럼 도장 칸이 좁게 따로 있으면 이름은 앞 칸에 적는다. */
  const moveSignature = (rows) => {
    for (const { cells } of rows) {
      cells.forEach((cell, i) => {
        const seal = cell.lines[0]?.para;
        const name = cells[i - 1]?.lines[0]?.para;
        if (!name?.text.trim() || name.slots.length || seal?.slots[0]?.kind !== "lead" || !/^\s?\(서명/.test(seal.text)) return;
        seal.slots.shift();
        name.slots = [{ kind: "after", from: name.text.trimEnd().length, to: name.text.length, para: name.index, office: false }];
      });
    }
  };
  const rowText = (item) => item.cells.flatMap((c) => c.lines.map((l) => l.para.text.replace(/\s+/g, ""))).filter(Boolean);
  const clearRow = (item) => item.cells.forEach((c) => c.lines.forEach((l) => (l.para.slots = [])));
  /** 처리 절차 그림과 간격용 줄에는 적을 자리가 없다. */
  const dropFlowSlots = (rows) => {
    const words = rows.flatMap(rowText);
    const isFlow = words.some((w) => /^(?:신청서|신고서|청구서)(?:작성|제출)$/.test(w)) && words.some((w) => /^접수/.test(w));
    const from = isFlow && words.length < 30 && !words.some((w) => /^처리절차$/.test(w)) ? 0 : rows.findIndex((item) => rowText(item).some((w) => /^처리절차$/.test(w)));
    if (from >= 0) rows.slice(from).forEach(clearRow);
    for (const item of rows) {
      const texts = rowText(item);
      if (item.cells.length === 1 && !texts.length && !item.above.length) clearRow(item);
      if (texts.length === 1 && /^\d{1,2}\./.test(texts[0]) && item.cells.length === 2) clearRow(item);
      if (item.above.some((l) => /^\*/.test(l))) item.cells.forEach((c) => c.lines.forEach((l) => l.para.slots.forEach((s) => (s.office = true))));
    }
  };

  names.forEach((name, sec) => {
    const src = strFromU8(files[name]);
    const root = parseXml(src);
    const body = kid(root, "hs:sec");

    const readTable = (tbl, owner, controlIndex, depth) => {
      const rows = new Map();
      const mine = [];
      const spans = []; // 아래 줄까지 걸친 이름표
      const heads = []; // 위에서부터 만난 글자 있는 칸
      const cells = kidsOf(tbl, "hp:tr").flatMap((tr) => kidsOf(tr, "hp:tc"));
      cells.forEach((tc, cellIndex) => {
        const row = Number(attr(kid(tc, "hp:cellAddr"), "rowAddr"));
        const col = Number(attr(kid(tc, "hp:cellAddr"), "colAddr"));
        const rowSpan = Number(attr(kid(tc, "hp:cellSpan"), "rowSpan")) || 1;
        const sub = kid(tc, "hp:subList");
        const list = kidsOf(sub, "hp:p");
        const height = Number(attr(kid(tc, "hp:cellSz"), "height")) || 0;
        const lines = [];
        const texts = list.map((p, cellParaIndex) => {
          const parsed = addPara(src, p, { sec, para: owner.para, path: [...owner.path, { controlIndex, cellIndex, cellParaIndex }] }, null);
          parsed.isLast = cellParaIndex === list.length - 1;
          return parsed;
        });
        const fill = attr(tc, "borderFillIDRef");
        const written = texts.filter((t) => t.text.trim());
        // 이름표만 있는 칸: 두 줄이 들어가면 아랫줄에, 한 줄뿐이면 이름표 옆에 적는다.
        const width = Number(attr(kid(tc, "hp:cellSz"), "width")) || 0;
        const labelOnly = texts.length <= 2 && !tinted.has(fill) && !centered.has(attr(list[0], "paraPrIDRef"));
        const wide = width > 9000 && widthOf(texts[0].text) * 600 < width * 0.7 && "after";
        const top = attr(sub, "vertAlign") === "TOP";
        const after = !labelOnly ? null : height < 2400 ? wide : top ? "below" : BESIDE.test(texts[0].text.trim()) && wide;
        // "②주민등록번호 / (외국인등록번호)": 둘째 줄이 풀이면 첫 줄 옆에 적는다.
        if (after === "after" && texts.length === 2 && BESIDE.test(texts[0].text.trim()) && /^\((?!.*(?:서명|\s{2})).*\)$/.test(texts[1].text.trim())) texts[0].isLast = true;
        const office = dark.has(fill) || (written.length > 0 && OFFICE_LABEL.test(written[0].text.trim()));
        for (const para of texts) {
          // 빈 문단은 칸 전체가 비었으면 첫 줄만, 이름표 한 줄 아래면 그 줄을 적는 자리로 본다.
          const writable = !borderless.has(fill) && height >= 1000 && (written.length ? written.length === 1 && texts.length === 2 && para === texts[1] && /[:：]?$/.test(written[0].text) && !/[다요]\.$/.test(written[0].text.trim()) : para === texts[0]);
          para.slots = findSlots(para, { after, writable }).map((s) => ({ ...s, para: para.index, office }));
          // 이미 적을 자리가 있는 칸에서 도장 자리나 다음 이름표 앞의 여백은 뺀다.
          if (lines.some((l) => l.para.slots.length)) {
            para.slots = para.slots.filter((s) => para.text.slice(0, s.from).trim() || !/^\s*\((?:인\)|서명|[가-힣 ]+[:：])/.test(para.text.slice(s.to)));
          }
          lines.push({ para });
          para.controls.forEach((c, i) => {
            if (c.el.name === "hp:tbl") readTable(c.el, para, i, depth + 1);
          });
        }
        if (!rows.has(row)) rows.set(row, []);
        rows.get(row).push({ col, lines, office });
        const label = texts.map((t) => t.text.trim()).join(" ").replace(/\s+/g, " ").trim();
        // 이름표가 옆에 없는 칸은 바로 위 머리글을 이름으로 쓴다.
        const colSpan = Number(attr(kid(tc, "hp:cellSpan"), "colSpan")) || 1;
        if (!label) texts.forEach((t) => (t.heading = heads.findLast((h) => h.col < col + colSpan && h.to > col)?.label || ""));
        else if (label.length < 24) heads.push({ col, to: col + colSpan, label });
        if (rowSpan > 1 && label && label.length < 30) spans.push({ row, to: row + rowSpan - 1, label });
      });
      for (const [row, list] of [...rows].sort((a, b) => a[0] - b[0])) {
        const above = spans.filter((s) => s.row < row && s.to >= row).map((s) => s.label);
        const item = { kind: "row", above, cells: list.sort((a, b) => a.col - b.col) };
        mine.push(item);
        outline.push(item);
      }
      moveSignature(mine);
      dropFlowSlots(mine);
    };

    kidsOf(body, "hp:p").forEach((p, paraIndex) => {
      const para = addPara(src, p, { sec, para: paraIndex, path: [] }, null);
      para.isLast = true;
      if (para.text.trim()) outline.push({ kind: "line", para });
      else para.slots = [];
      para.controls.forEach((c, i) => {
        if (c.el.name === "hp:tbl") readTable(c.el, para, i, 0);
      });
    });
    files[name].src = src;
  });

  /** 사람에게 보여 줄 칸 이름. 예: "피해시설명 ①", "가입자 정보, 생년월일" */
  const nameOf = (label, group, unit) => {
    const tidy = (t) => t.replace(/\s+/g, " ").replace(/^[(\s]*(?:인\)\s*)?/, "").replace(/ ?[(※].{8,}$/, "").replace(/^((?:[가-힣] )+[가-힣])$/, (m) => m.replaceAll(" ", ""));
    const own = tidy(label);
    const row = tidy(group);
    if (/^[년월일]$/.test(unit)) return `날짜 ${unit}`;
    if (/^(시|군|구|읍|면|동|리|번지)$/.test(unit)) return `${row} ${unit}`.trim();
    if (!row || own.includes(row)) return own || "빈칸";
    if (row.endsWith(own) || !/[가-힣①-⑳A-Z]/i.test(own)) return row;
    return /^[①-⑳]$/.test(own) ? `${row} ${own}` : `${row}, ${own}`;
  };

  // 번호는 화면에 보이는 순서(줄 목록 순서)로 붙인다.
  const number = (para, rowLabel, group = rowLabel, column = "") => {
    let at = 0;
    let last = null;
    const boxes = para.slots.filter((s) => s.kind === "check");
    const lead = boxes.length ? para.text.slice(0, boxes[0].from).trim() : "";
    // "[ ]농업인 [ ]농업법인"은 이름이 뒤에, "예[ ], 아니오[ ]"는 앞에 있다. 마지막 칸 뒤에 낱말이 있으면 뒤쪽이다.
    const boxFirst = !lead || /[:：]$/.test(lead) || (boxes.length > 1 && !/^\s*[,)]/.test(para.text.slice(boxes[0].to)) && /^\s*[가-힣①-⑳A-Z]/.test(para.text.slice(boxes.at(-1).to)));
    for (const s of para.slots) {
      s.id = slots.length + 1;
      const own = para.text.slice(at, s.from).replace(/\s+/g, " ").replace(/^[\s,)]+/, "").trim();
      const linked = last && last.kind === "gap" && /^[-~.]$/.test(own); // "번호: ___ - ___" 는 한 이름표의 칸들이다
      const after = para.text.slice(s.to).trim().split(/\s{2,}|\[/)[0];
      const beside = s.kind === "check" && boxFirst ? para.text.slice(s.to, para.slots.find((x) => x.from >= s.to && x !== s)?.from).trim().split(/\s{2,}|\n/)[0].replace(/^([^()]*)\).*$/, "$1").replace(/[\s,:：(]+$/, "").slice(0, 40) : "";
      s.label = (beside ? beside : linked ? last.label : own.replace(/[:：(]+$/, "").trim() || column || rowLabel || after).replace(/\s+/g, " ").slice(-40);
      s.unit = s.kind !== "check" && /^[가-힣㎡]/.test(after) && UNIT_RE.test(after) ? after.split(/[\s(,]/)[0].slice(0, 4) : "";
      s.private = s.kind !== "check" && (linked ? last.private : PRIVATE_RE.test(own || column || rowLabel));
      s.name = nameOf(s.label || para.heading || "", group || rowLabel, s.unit);
      slots.push(s);
      last = s;
      at = s.to;
    }
  };
  for (const item of outline) {
    if (item.kind === "line") number(item.para, "");
    else {
      const labels = [...item.above];
      let group = labels.at(-1) || ""; // 나란히 붙은 이름표는 묶어 부른다: "피해물량 신고"
      let beside = Boolean(group);
      for (const cell of item.cells) {
        const text = cell.lines.map((l) => l.para.text.trim()).filter(Boolean).join(" ");
        const open = cell.lines.some((l) => l.para.slots.length);
        for (const l of cell.lines) {
          const row = open && text && !l.para.text.trim() ? text : labels.at(-1) || "";
          number(l.para, row, group, labels.length === item.above.length ? l.para.heading : ""); // 줄 이름이 없는 표는 열 이름을 붙인다
        }
        if (!open && text) {
          group = beside && group.length + text.length < 24 ? `${group} ${text}` : text;
          labels.push(text);
        }
        beside = !open && Boolean(text);
      }
    }
  }

  return { files, names, paras, slots, outline };
}

// ── 채우기 ──────────────────────────────────────────────────────────

const pad = (n) => " ".repeat(Math.max(0, n));

/** 자리 하나에 들어갈 글자. 뒤에 인쇄된 글자가 밀리지 않게 빈칸 너비를 맞춘다. */
function slotText(para, slot, value) {
  const { text } = para;
  const original = text.slice(slot.from, slot.to);
  if (slot.kind === "check") {
    if (value !== true) return original;
    return original.length === 1 ? "■" : `${original[0]}√${original.at(-1)}`;
  }
  const v = String(value).trim();
  if (!v) return original;
  if (slot.kind === "below") return `\n${v}`;
  if (slot.kind === "after") return `  ${v}`;
  if (slot.kind === "lead") return /^년/.test(text) ? v : `${v} `;
  if (slot.kind === "end") {
    const before = text.slice(0, slot.from);
    return before.trim() ? ` ${v}` : v;
  }
  const room = widthOf(original);
  const prev = text[slot.from - 1] || "";
  if (original[0] === "_") return v + pad(room - widthOf(v));
  if (prev === "(" && text[slot.to] === ")") {
    const rest = room - widthOf(v);
    return pad(Math.floor(rest / 2)) + v + pad(Math.ceil(rest / 2));
  }
  // "2026년 12월 22일": 날짜는 단위에 바로 붙인다.
  if (/^[년월일]/.test(text.slice(slot.to))) return pad(Math.max(1, room - widthOf(v))) + v;
  const rest = Math.max(1, room - widthOf(v) - 1);
  // 이름표 뒤면 왼쪽에 붙이고, "시(군)"·"년"처럼 단위가 뒤에 오면 오른쪽에 붙인다.
  return !prev || !/[:：(]/.test(prev) ? `${pad(rest)}${v} ` : ` ${v}${pad(rest)}`;
}

/** 글이 원래 폭을 넘으면 줄이 바뀌므로, 칸 안쪽의 빈칸부터 줄인다. 원래 폭 안에 들어가면 true. */
function tighten(para, edits) {
  let over = edits.reduce((n, e) => n + widthOf(e.text) - widthOf(para.text.slice(e.slot.from, e.slot.to)), 0);
  // 이름표 바로 뒤에 끼워 넣은 글은 뒤가 비어 있으니 띄어쓰기를 남긴다.
  const loose = edits.filter((e) => !["check", "after", "end"].includes(e.slot.kind) && !e.text.includes("\n"));
  const left = (e) => e.text.length - e.text.trimStart().length;
  const right = (e) => e.text.length - e.text.trimEnd().length;
  // 넓은 빈칸부터 한 칸씩 줄여 간격을 고르게 한다. 띄어쓰기 한 칸은 끝까지 아낀다.
  for (const keep of [1, 0]) {
    while (over > 0) {
      const e = loose.reduce((a, x) => (a && Math.max(left(a), right(a)) >= Math.max(left(x), right(x)) ? a : x), null);
      if (!e || Math.max(left(e), right(e)) <= keep) break;
      e.text = left(e) >= right(e) ? e.text.slice(1) : e.text.slice(0, -1);
      over -= 1;
    }
  }
  return over <= 0 && !edits.some((e) => e.text.includes("\n"));
}

const toXmlText = (s) => s.split("\n").map(escapeXml).join("<hp:lineBreak/>");

/** values: { [자리 번호]: 문자열 | true }. 새 파일 바이트와 자리별 글자 범위를 돌려준다. */
export function fillTemplate(tpl, values) {
  const byPara = new Map();
  for (const s of tpl.slots) {
    const v = values[s.id];
    if (v === undefined || v === "" || v === false || v === null) continue;
    if (!byPara.has(s.para)) byPara.set(s.para, []);
    byPara.get(s.para).push({ slot: s, text: slotText(tpl.paras[s.para], s, v) });
  }

  const cuts = tpl.names.map(() => []);
  const ranges = new Map();
  for (const para of tpl.paras) {
    const edits = (byPara.get(para.index) || []).sort((a, b) => a.slot.from - b.slot.from);
    const fits = tighten(para, edits);
    let shift = 0;
    for (const s of para.slots) {
      const e = edits.find((x) => x.slot === s);
      const from = s.from + shift;
      if (e) shift += e.text.length - (s.to - s.from);
      ranges.set(s.id, { from, to: s.to + shift });
    }
    if (!edits.length) continue;
    const cut = cuts[para.sec];
    for (const { slot, text } of edits) {
      const xml = toXmlText(text);
      const first = para.chars[slot.from];
      if (slot.to > slot.from) {
        cut.push([first.from, first.to, xml]);
        for (let i = slot.from + 1; i < slot.to; i += 1) if (para.chars[i].from !== para.chars[i - 1].from) cut.push([para.chars[i].from, para.chars[i].to, ""]);
      } else if (slot.from > 0) {
        const prev = para.chars[slot.from - 1];
        cut.push([prev.to, prev.to, xml]);
      } else {
        cut.push(insertIntoEmpty(para, xml));
      }
    }
    // 줄 배치 기록을 지워야 바뀐 문단의 줄을 다시 짠다. 한 줄이었고 폭도 그대로면 남겨서 줄이 밀리지 않게 한다.
    const seg = kid(para.p, "hp:linesegarray");
    if (seg && !(fits && kidsOf(seg, "hp:lineseg").length === 1)) cut.push([seg.start, seg.end, ""]);
  }

  const files = {};
  // mimetype 은 맨 앞에, 압축하지 않고 넣어야 한다(OCF 규칙).
  files.mimetype = [tpl.files.mimetype || strToU8("application/hwp+zip"), { level: 0 }];
  for (const [name, data] of Object.entries(tpl.files)) {
    if (name === "mimetype" || name.endsWith("/") || /^Preview\//.test(name)) continue;
    const i = tpl.names.indexOf(name);
    files[name] = i < 0 ? data : strToU8(splice(data.src, cuts[i]));
  }
  return { bytes: zipSync(files, { level: 6 }), ranges };
}

function insertIntoEmpty(para, xml) {
  const t = para.texts[0];
  if (t && !t.empty) return [t.open, t.open, xml];
  if (t) return [t.start, t.end, `<hp:t>${xml}</hp:t>`];
  const run = kidsOf(para.p, "hp:run").at(-1);
  if (run && !run.empty) return [run.close, run.close, `<hp:t>${xml}</hp:t>`];
  if (run) return [run.start, run.end, `<hp:run${run.attrs}><hp:t>${xml}</hp:t></hp:run>`];
  return [para.p.open, para.p.open, `<hp:run charPrIDRef="0"><hp:t>${xml}</hp:t></hp:run>`];
}

function splice(src, cuts) {
  cuts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let out = "";
  let at = 0;
  for (const [from, to, text] of cuts) {
    out += src.slice(at, from) + text;
    at = Math.max(at, to);
  }
  return out + src.slice(at);
}

// ── AI 에게 보여 줄 서식 ────────────────────────────────────────────

/** 빈칸 번호를 끼운 서식 글. 개인정보 칸은 값 대신 상태만 보인다. */
export function describe(tpl, values, { onlySlots } = {}) {
  const show = (para) => {
    let out = "";
    let at = 0;
    for (const s of para.slots) {
      out += para.text.slice(at, s.from).replace(/\s+/g, " ");
      const v = values[s.id];
      if (s.office) out += "⟦담당자용⟧";
      else if (s.private) out += `⟦${s.id} 본인이 직접${v ? ":적음" : ""}⟧`;
      else if (s.kind === "check") out += `⟦${s.id} 체크${v ? "=√" : ""}⟧`;
      else out += `⟦${s.id}${v ? `=${String(v).replace(/\n/g, " / ")}` : ""}⟧`;
      at = s.to;
    }
    return (out + para.text.slice(at).replace(/\s+/g, " ")).trim();
  };
  const has = (paras) => !onlySlots || paras.some((p) => p.slots.some((s) => onlySlots.has(s.id)));
  const lines = [];
  for (const item of tpl.outline) {
    if (item.kind === "line") {
      if (has([item.para])) lines.push(show(item.para));
      continue;
    }
    const paras = item.cells.flatMap((c) => c.lines.map((l) => l.para));
    if (!has(paras)) continue;
    const cells = item.cells.map((c) => c.lines.map((l) => show(l.para)).filter(Boolean).join(" / ")).filter(Boolean);
    if (cells.length) lines.push(`${item.above.length ? `(${item.above.join(" > ")}) ` : ""}${cells.join(" | ")}`);
  }
  return lines.join("\n");
}

/** 서식에 인쇄된 글자(빈칸·괄호 표시 제외)를 이어 붙인 것. 원본과 견줘 서식이 그대로인지 본다. */
export function printedText(tpl) {
  return tpl.paras.map((p) => {
    let out = "";
    let at = 0;
    for (const s of p.slots) {
      out += p.text.slice(at, s.from);
      at = s.to;
    }
    return (out + p.text.slice(at)).replace(/\s+/g, "");
  }).join("\n");
}
