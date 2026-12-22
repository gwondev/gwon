import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { buildAttachment } from "./attachment.js";
import { describe, fillTemplate, openTemplate, printedText } from "./hwpx.js";

const FORMS = ["disaster", "wildlife", "baesang", "baesang9", "foreign"];
const read = (name) => new Uint8Array(fs.readFileSync(new URL(`../../public/ilson/forms/${name}.hwpx`, import.meta.url)));
const section = (bytes) => strFromU8(unzipSync(bytes)["Contents/section0.xml"]);
const slot = (tpl, label, nth = 0) => tpl.slots.filter((s) => s.label.replace(/\s/g, "").includes(label))[nth];
const everything = (tpl) => Object.fromEntries(tpl.slots.filter((s) => !s.office).map((s) => [s.id, s.kind === "check" ? true : "가나"]));

for (const name of FORMS) {
  test(`${name}: 모든 칸을 채워도 인쇄된 글자는 그대로다`, () => {
    const tpl = openTemplate(read(name));
    assert.ok(tpl.slots.length > 20);
    const filled = openTemplate(fillTemplate(tpl, everything(tpl)).bytes);
    const strip = (t) => t.paras.map((p) => p.text).join("\n").replace(/가나|[√■□☐]|[ \t\u00a0\u3000]/g, "");
    assert.equal(strip(filled).replace(/\n+/g, "\n"), strip(tpl).replace(/\n+/g, "\n"));
    assert.equal(filled.paras.length, tpl.paras.length);
  });

  test(`${name}: 빈 값은 원본과 한 글자도 다르지 않다`, () => {
    const bytes = read(name);
    const tpl = openTemplate(bytes);
    assert.equal(section(fillTemplate(tpl, {}).bytes), section(bytes));
    assert.equal(section(fillTemplate(tpl, { 1: "", 2: null, 3: false }).bytes), section(bytes));
  });
}

test("자연재난 신고서의 칸을 알아본다", () => {
  const tpl = openTemplate(read("disaster"));
  assert.equal(slot(tpl, "주소(사업장)").kind, "end");
  assert.deepEqual(tpl.slots.filter((s) => s.private).map((s) => s.label.replace(/[(:]/g, "")), ["주민등록번호", "주민등록번호", "계좌번호"]);
  assert.equal(slot(tpl, "가족수").unit, "명");
  // 회색 칸(접수번호, 확정, 피해 구분, 피해 원인)은 담당자용이다.
  const office = tpl.slots.filter((s) => s.office);
  assert.equal(office.filter((s) => /^[①-⑩]$/.test(s.label)).length, 30);
  assert.ok(["접수번호", "접수일", "처리기간"].every((name) => office.some((s) => s.label === name)));
  assert.match(describe(tpl, {}), /피해시설명 \| ①⟦\d+⟧ \| ②⟦\d+⟧/);
  assert.match(describe(tpl, {}), /1\. \[ \]에는 해당 사항에 √ 표를/);
});

test("값은 이름표와 단위 사이 제자리에 들어간다", () => {
  const tpl = openTemplate(read("wildlife"));
  const text = (values) => printedText(openTemplate(fillTemplate(tpl, values).bytes));
  const area = tpl.slots.find((s) => s.kind === "gap" && s.unit === "시");
  assert.match(text({ [area.id]: "하동", [area.id + 1]: "악양" }), /하동시\(군\)악양면동\(리\)번지/);
  const year = tpl.slots.find((s) => s.kind === "lead");
  assert.match(text({ [year.id]: "2026", [year.id + 1]: "12", [year.id + 2]: "5" }), /2026년12월5일/);
  const animal = slot(tpl, "가해야생동물");
  assert.match(text({ [animal.id]: "멧돼지" }), /가해야생동물\s*멧돼지/);
});

test("날짜는 단위에 붙이고 사이를 띄운다", () => {
  for (const name of ["wildlife", "disaster", "foreign", "baesang9"]) {
    const tpl = openTemplate(read(name));
    const year = tpl.slots.filter((s) => /^년/.test(tpl.paras[s.para].text)).findLast((s) => s.kind === "lead");
    const again = openTemplate(fillTemplate(tpl, { [year.id]: "2026", [year.id + 1]: "12", [year.id + 2]: "22" }).bytes);
    assert.match(again.paras[year.para].text, /^2026년 +12월 +22일/, name);
  }
});

test("체크 칸은 옆에 인쇄된 낱말로 부른다", () => {
  const names = (tpl) => tpl.slots.filter((s) => s.kind === "check").map((s) => s.label);
  const disaster = names(openTemplate(read("disaster")));
  for (const name of ["KT", "SKT", "LGU+", "기타", "예", "아니오", "소유자(실거주)"]) assert.ok(disaster.includes(name), name);
  assert.deepEqual(disaster.filter((x) => /^통신사명/.test(x)), []);
});

test("줄 끝의 이름표는 그 뒤에 적는다", () => {
  const tpl = openTemplate(read("baesang9"));
  const line = tpl.slots.find((s) => /청구인\(소유자\) +주소$/.test(tpl.paras[s.para].text));
  const again = openTemplate(fillTemplate(tpl, { [line.id]: "순천시 서면" }).bytes);
  assert.match(again.paras[line.para].text, /청구인\(소유자\) +주소 순천시 서면$/);
});

test("다시 채우면 앞의 값은 흔적 없이 바뀐다", () => {
  const tpl = openTemplate(read("disaster"));
  const id = slot(tpl, "성명(대표자)").id;
  const once = fillTemplate(tpl, { [id]: "김말순" });
  const twice = fillTemplate(tpl, { [id]: "이순자" });
  assert.ok(section(once.bytes).includes("김말순"));
  assert.ok(section(twice.bytes).includes("이순자") && !section(twice.bytes).includes("김말순"));
});

test("특수 문자와 제어 문자가 들어가도 파일이 깨지지 않는다", () => {
  const tpl = openTemplate(read("wildlife"));
  const id = slot(tpl, "주소").id;
  const out = section(fillTemplate(tpl, { [id]: `<b>&"'\u0001\n둘째 줄` }).bytes);
  assert.ok(out.includes("&lt;b&gt;&amp;&quot;'<hp:lineBreak/>둘째 줄"));
  openTemplate(fillTemplate(tpl, { [id]: `<b>&"'\u0001` }).bytes);
});

test("mimetype 은 압축하지 않은 첫 파일이다", () => {
  const { bytes } = fillTemplate(openTemplate(read("wildlife")), {});
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  assert.equal(view.getUint16(8, true), 0);
  assert.equal(strFromU8(bytes.subarray(30, 38)), "mimetype");
  assert.equal(strFromU8(bytes.subarray(38, 57)), "application/hwp+zip");
});

test("한글 문서가 아니면 알아들을 수 있는 오류를 낸다", () => {
  assert.throws(() => openTemplate(new Uint8Array([1, 2, 3])));
});

test("붙임 문서에 표와 사진을 넣는다", () => {
  const photo = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 800, height: 600 };
  const bytes = buildAttachment({
    title: "경위서 <1>",
    blocks: [
      { type: "heading", text: "1. 개요" }, { type: "text", text: "첫 문단\n\n둘째 문단" },
      { type: "table", head: ["품목", "수량"], rows: [["비닐", "3㎡"], ["모종"]] },
      { type: "photo", photo: "사진 1", caption: "찢어진 곳" }, { type: "photo", photo: "없는 사진", caption: "" },
      { type: "sign", date: "2026년 12월 22일", name: "" },
    ],
  }, { "사진 1": photo });
  const files = unzipSync(bytes);
  const xml = strFromU8(files["Contents/section0.xml"]);
  assert.deepEqual([...files["BinData/image1.jpg"]], [...photo.bytes]);
  assert.ok(!files["BinData/image2.jpg"]);
  assert.equal(xml.match(/<hp:pic /g).length, 1);
  assert.equal(xml.match(/rowCnt="3" colCnt="2"/g).length, 1);
  assert.ok(xml.includes("경위서 &lt;1&gt;"));
  openTemplate(bytes);
});

test("번호가 붙은 이름표 옆도 적는 자리로 본다", () => {
  const tpl = openTemplate(buildAttachment({ title: "신청서", blocks: [{ type: "table", rows: [["신청인", "①성명(명칭)"], ["", "②주민등록번호"], ["첨부", "① 신청서 1부"], ["안내", "② 사업장 변경신청 사유"]] }] }, {}));
  const at = (text) => tpl.paras.find((p) => p.text === text).slots;
  assert.equal(at("①성명(명칭)")[0].kind, "after");
  assert.equal(at("②주민등록번호")[0].private, true);
  assert.equal(at("① 신청서 1부").length, 0);
  assert.equal(at("② 사업장 변경신청 사유").length, 0);
});

test("붙임 문서는 사진 뒤에 빈 줄을 남기지 않는다", () => {
  const photo = { bytes: new Uint8Array([1]), width: 800, height: 600 };
  const xml = section(buildAttachment({ title: "사진대지", blocks: [{ type: "photo", photo: "1", caption: "앞" }, { type: "photo", photo: "1", caption: "뒤" }] }, { 1: photo }));
  assert.match(xml, /<\/hp:tbl><hp:t><\/hp:t><\/hp:run><\/hp:p><\/hs:sec>$/);
});

test("표의 빈칸은 열 이름으로 부르고, 주민등록번호 열은 본인만 적는다", () => {
  const tpl = openTemplate(buildAttachment({ title: "신청서", blocks: [{ type: "table", head: ["성명", "주민등록번호", "관계"], rows: [["", "", ""], ["", "", ""]] }] }, {}));
  assert.deepEqual(tpl.slots.map((s) => s.label), ["성명", "주민등록번호", "관계", "성명", "주민등록번호", "관계"]);
  assert.deepEqual(tpl.slots.map((s) => s.private), [false, true, false, false, true, false]);
});

test("밑줄은 줄 끝에 있어도 적는 자리이고, 제목 번호와 가운뎃점 사이는 아니다", () => {
  const tpl = openTemplate(buildAttachment({ title: "신청서", blocks: [{ type: "text", text: "휴대전화: __________  이메일: __________" }, { type: "text", text: "01  참가자 정보" }, { type: "text", text: "세종대학교  ·  컴퓨터과" }] }, {}));
  assert.deepEqual(tpl.slots.map((s) => s.label), ["휴대전화", "이메일"]);
  const filled = openTemplate(fillTemplate(tpl, { 1: "010", 2: "a@b.c" }).bytes);
  assert.ok(filled.paras.some((p) => /^휴대전화: 010 {8,}이메일: a@b\.c/.test(p.text)));
});

test("동의 칸은 바로 뒤의 낱말로 부른다", () => {
  const names = (text) => openTemplate(buildAttachment({ title: "동의서", blocks: [{ type: "text", text }] }, {})).slots.map((s) => s.label);
  assert.deepEqual(names("수집·이용에 □ 동의합니다. □ 동의하지 않습니다."), ["동의합니다.", "동의하지 않습니다."]);
  assert.deepEqual(names("위와 같이 동의하십니까? [ ] 동의함 [ ] 동의안함"), ["동의함", "동의안함"]);
  assert.deepEqual(names("예[ ], 아니오[ ]"), ["예", "아니오"]);
});

test("안내 문구 아래에 비워 둔 줄도 적는 자리로 본다", () => {
  const bytes = buildAttachment({ title: "소개서", blocks: [{ type: "table", rows: [["개발 목적", "어떤 문제를 해결하나요?"]] }] }, {});
  const files = unzipSync(bytes);
  files["Contents/section0.xml"] = strToU8(strFromU8(files["Contents/section0.xml"]).replace("해결하나요?", "해결하나요?<hp:lineBreak/><hp:lineBreak/>"));
  const tpl = openTemplate(zipSync(files));
  assert.equal(tpl.slots.length, 1);
  const filled = openTemplate(fillTemplate(tpl, { 1: "신고를 돕습니다." }).bytes);
  assert.ok(filled.paras.some((p) => p.text === "어떤 문제를 해결하나요?\n신고를 돕습니다."));
  const hint = openTemplate(buildAttachment({ title: "신청서", blocks: [{ type: "table", rows: [["도구", "예: Claude, Python 등"]] }] }, {}));
  assert.deepEqual(hint.slots.map((s) => s.kind), ["below"]);
});
