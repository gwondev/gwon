// 법정 서식 찾기. 목록은 법제처 국가법령정보센터 자료를 모은 공개 저장소(genonai/law)에서 만들었고,
// 파일은 사용자의 브라우저가 같은 시점의 원본을 직접 내려받는다.
import fs from "node:fs";
import zlib from "node:zlib";

const RAW = "https://raw.githubusercontent.com/genonai/law";

let index = null;
function load() {
  if (index) return index;
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL("./forms-index.json.gz", import.meta.url))));
  const forms = [];
  for (const [law, kind, files] of data.laws) {
    for (const file of files) {
      const [, no, title] = /^서식([^_]*)_(.*)$/.exec(file) || [null, "", file];
      forms.push({ law, dir: data.kinds[kind], file, no, title, key: squash(title), lawKey: squash(law) });
    }
  }
  index = { commit: data.commit, forms };
  return index;
}

const squash = (s) => s.replace(/[\sㆍ·‧_(),.「」-]/g, "").toLowerCase();
const pairs = (s) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));

const APPLY = /(신청서|신고서|청구서|신청|신고)$/;
const INTERNAL = /(대장|통지서|결정서|조서|증명서|명령서|처리부|기록부|증표|수첩|별지)$/;

function view(i) {
  const { commit, forms } = load();
  const f = forms[i];
  if (!f) return null;
  const law = f.dir === "법률" ? f.law : `${f.law} ${f.dir}`;
  return {
    id: `f${i}`,
    title: f.title,
    law,
    number: f.no ? `별지 제${f.no.replace(/^(\d+)(의.+)?$/, "$1호$2")}서식` : "",
    url: `${RAW}/${commit}/${[f.law, f.dir, "서식", `${f.file}.hwp`].map(encodeURIComponent).join("/")}`,
  };
}

/** 이름이 비슷한 서식을 가까운 순서로 돌려준다. */
export function searchForms(query, limit = 8) {
  const words = String(query).split(/\s+/).map(squash).filter((w) => w.length > 1);
  const grams = pairs(squash(query));
  if (!words.length || !grams.size) return [];
  const wantsInternal = INTERNAL.test(String(query).trim());
  const scored = [];
  load().forms.forEach((f, i) => {
    let score = 0;
    for (const w of words) {
      if (f.key.includes(w)) score += w.length * 3;
      if (f.lawKey.includes(w)) score += w.length * 1.5;
    }
    const mine = pairs(f.key);
    let same = 0;
    for (const g of grams) if (mine.has(g)) same += 1;
    score += (same * 6) / (grams.size + mine.size) + same;
    if (same < 2 && score < 6) return;
    if (APPLY.test(f.title)) score += 2;
    if (!wantsInternal && INTERNAL.test(f.title)) score -= 6;
    scored.push([score, i]);
  });
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, i]) => view(i));
}

export const getForm = (id) => view(Number(/^f(\d+)$/.exec(String(id))?.[1] ?? -1));
export const countForms = () => load().forms.length;
