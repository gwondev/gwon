import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { josa } from "./josa.js";
import { maskPrivate } from "./privacy.js";
import { readExif } from "./photo.js";
import { createWorkspace } from "./workspace.js";

const fakeEngine = (over = {}) => ({
  load: async () => {},
  glyphs: async () => {},
  convert: async (b) => b,
  pages: () => ({ pages: [{ width: 794, height: 1123 }], draw() {}, close() {}, slotRects: (tpl) => new Map(tpl.slots.map((s) => [s.id, { page: 0, x: 0, y: 0, w: 1, h: 1, overflow: false }])) }),
  jpeg: () => ({ media_type: "image/jpeg", data: "AAAA" }),
  ...over,
});
const make = (over) => createWorkspace({ engine: fakeEngine(over), fetchBytes: async (url) => new Uint8Array(fs.readFileSync(new URL(`../../public${url}`, import.meta.url))) });
const find = (ws, id, label, nth = 0) => ws.get().docs.find((d) => d.id === id).tpl.slots.filter((s) => s.label.replace(/\s/g, "").includes(label))[nth].id;
const value = (ws, id, slot) => ws.get().docs.find((d) => d.id === id).values[slot];

test("좁은 칸에서 줄이 나뉘면 몇 자까지 들어가는지 알려 준다", async () => {
  const slotRects = (tpl) => new Map(tpl.slots.map((s) => [s.id, { page: 0, x: 0, y: 0, w: 1, h: 1, overflow: false, room: 0.8 }]));
  const ws = make({ pages: () => ({ pages: [{ width: 794, height: 1123 }], draw() {}, close() {}, slotRects }) });
  await ws.run("open_form", { form_id: "disaster" });
  const slot = find(ws, "서식1", "성명(대표자)");
  const narrow = await ws.run("fill", { doc: "서식1", values: [{ slot, value: "약 6m×1.2m" }] });
  assert.match(narrow.text, /1칸을 적었습니다[^]*두 줄로 나뉘었습니다/);
  assert.equal(narrow.is_error, false);
  const wide = await ws.run("fill", { doc: "서식1", values: [{ slot, value: "가나다라마바사아자차카타파하가나다라마바사아자차카타파하" }] });
  assert.doesNotMatch(wide.text, /나뉘었습니다/);
});

test("한 번에 여러 서식을 열면 모두 남고, 다음 차례에는 빈 서식을 치운다", async () => {
  const ws = make();
  const ids = () => ws.get().docs.map((d) => d.id);
  const form = (name) => ({ form_id: name, form: { id: name, title: name, url: `/ilson/forms/${name}.hwpx`, law: "", number: "" } });
  ws.startTurn();
  await ws.run("open_form", form("wildlife"));
  await ws.run("open_form", form("foreign"));
  assert.deepEqual(ids(), ["서식1", "서식2"]);
  ws.startTurn();
  await ws.run("open_form", form("baesang"));
  assert.deepEqual(ids(), ["서식1"]);
});

test("서식을 열고, 채우고, 고치고, 되돌린다", async () => {
  const ws = make();
  const opened = await ws.run("open_form", { form_id: "disaster" });
  assert.match(opened.text, /## 서식1: 자연재난 피해신고서/);
  assert.match(opened.text, /## 작성 안내\n- 기한: 재난이 끝난 날부터 10일/);
  const name = find(ws, "서식1", "성명(대표자)");
  const family = find(ws, "서식1", "가족수");
  const check = ws.get().docs[0].tpl.slots.find((s) => s.kind === "check").id;

  ws.startTurn();
  await ws.preview({ doc: "서식1", values: [{ slot: name, value: "김말순" }] });
  let out = await ws.run("fill", { doc: "서식1", values: [{ slot: name, value: "김말순" }, { slot: family, value: "3명" }, { slot: check, value: "√" }] });
  assert.match(out.text, /3칸을 적었습니다/);
  assert.deepEqual([value(ws, "서식1", name), value(ws, "서식1", family), value(ws, "서식1", check)], ["김말순", "3", true]);

  ws.startTurn();
  await ws.run("fill", { doc: "서식1", values: [{ slot: name, value: "이순자" }] });
  assert.equal(value(ws, "서식1", name), "이순자");
  await ws.undo();
  assert.equal(value(ws, "서식1", name), "김말순");
  assert.match(ws.takeNotes(), /되돌리기를 누름\]\n서식1 칸 \d+: 김말순/);
  // 미리 보여 준 칸과 완성된 칸은 한 번에 되돌아간다.
  await ws.undo();
  assert.deepEqual(ws.get().docs[0].values, {});
  assert.equal(ws.get().canUndo, false);
});

test("넣으면 안 되는 칸은 막고 이유를 알린다", async () => {
  const ws = make();
  await ws.run("open_form", { form_id: "disaster" });
  const { tpl } = ws.get().docs[0];
  const secret = tpl.slots.find((s) => s.private).id;
  const office = tpl.slots.find((s) => s.office).id;
  const check = tpl.slots.find((s) => s.kind === "check").id;
  const out = await ws.run("fill", { doc: "서식1", values: [{ slot: secret, value: "900101" }, { slot: office, value: "1" }, { slot: check, value: "김" }, { slot: 9999, value: "x" }] });
  assert.equal(out.is_error, true);
  assert.equal(out.text.match(/^칸 /gm).length, 4);
  assert.deepEqual(ws.get().docs[0].values, {});
  assert.equal((await ws.run("fill", { doc: "서식7", values: [] })).is_error, true);
});

test("본인이 적은 칸은 AI 에게도 저장에도 나가지 않는다", async () => {
  const drawn = [];
  const ws = make({ jpeg: (view) => (drawn.push(view.doc.values), { media_type: "image/jpeg", data: "AAAA" }) });
  await ws.run("open_form", { form_id: "disaster" });
  const secret = ws.get().docs[0].tpl.slots.find((s) => s.private).id;
  await ws.setSlot("서식1", secret, "900101");
  assert.equal(value(ws, "서식1", secret), "900101");
  const seen = [ws.takeNotes(), ws.summary(), (await ws.run("check_document", { doc: "서식1" })).text, (await ws.run("open_form", { form_id: "disaster" })).text, JSON.stringify(ws.save().docs.map((d) => d.values)), JSON.stringify(drawn)].join("\n");
  assert.ok(!seen.includes("900101"));
  assert.match(seen, /본인이 적음/);
  assert.equal(maskPrivate("900101-2345678 010-1234-5678"), "[주민등록번호 가림] 010-1234-5678");
});

test("붙임 문서를 쓰고 사진을 바꾼다", async () => {
  const ws = make();
  const photo = { bytes: new Uint8Array([1]), width: 4, height: 3, note: "", url: "" };
  ws.addPhoto(photo);
  ws.addPhoto(photo);
  assert.equal((await ws.run("write_attachment", { doc: "new", title: "사진대지", blocks: [{ type: "photo", photo: "사진 9", caption: "" }] })).is_error, true);
  await ws.run("write_attachment", { doc: "new", title: "사진대지", blocks: [{ type: "photo", photo: "사진 1", caption: "찢어진 곳" }] });
  assert.match((await ws.run("change_photo", { from: "사진 1", to: "사진 2", caption: null })).text, /붙임1의 사진 1/);
  assert.deepEqual(ws.get().docs[0].blocks[0], { type: "photo", photo: "사진 2", caption: "찢어진 곳" });
  assert.equal((await ws.run("change_photo", { from: "사진 1", to: "사진 2", caption: null })).is_error, true);
  await ws.run("write_attachment", { doc: "붙임1", title: "", blocks: [] });
  assert.equal(ws.get().docs.length, 0);
});

test("서식이 둘인 서류, 저장과 이어 하기", async () => {
  const ws = make();
  await ws.run("open_form", { form_id: "road" });
  assert.deepEqual(ws.get().docs.map((d) => [d.id, d.title]), [["서식1", "배상신청서"], ["서식2", "재산피해내역서"]]);
  const place = find(ws, "서식1", "발생장소");
  await ws.run("fill", { doc: "서식1", values: [{ slot: place, value: "하동읍 중앙로" }] });
  const other = make();
  await other.restore(structuredClone(ws.save()));
  assert.equal(value(other, "서식1", place), "하동읍 중앙로");
  assert.match(other.summary(), /발생장소 :⟦\d+=하동읍 중앙로⟧/);
  // 빈 서식을 두고 다른 서식을 열면 빈 것은 사라진다.
  other.startTurn();
  await other.run("open_form", { form_id: "wildlife" });
  assert.deepEqual(other.get().docs.map((d) => d.title), ["배상신청서", "야생동물 피해보상 신청서"]);
});

test("그리다 실패하면 바꾸기 전으로 남는다", async () => {
  let broken = false;
  const engine = fakeEngine();
  const ws = make({ pages: (b) => { if (broken) throw new Error("그리기 실패"); return engine.pages(b); } });
  await ws.run("open_form", { form_id: "wildlife" });
  broken = true;
  const out = await ws.run("fill", { doc: "서식1", values: [{ slot: find(ws, "서식1", "주소"), value: "하동" }] });
  assert.equal(out.is_error, true);
  assert.deepEqual(ws.get().docs[0].values, {});
  assert.equal(ws.get().canUndo, false);
});

test("조사를 받침에 맞춘다", () => {
  assert.deepEqual([josa("경위서", "을"), josa("신청", "을"), josa("사진 1", "으로"), josa("사진 2", "을"), josa("사진 3", "으로"), josa("A4 종이", "과")], ["경위서를", "신청을", "사진 1로", "사진 2를", "사진 3으로", "A4 종이와"]);
});

test("사진의 찍은 때와 곳을 읽는다", () => {
  const b = new Uint8Array(400);
  const v = new DataView(b.buffer);
  v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1); v.setUint16(4, 380); v.setUint32(6, 0x45786966);
  const t = 12;
  const u16 = (o, n) => v.setUint16(t + o, n, true);
  const u32 = (o, n) => v.setUint32(t + o, n, true);
  const entry = (o, tag, type, count, val) => { u16(o, tag); u16(o + 2, type); u32(o + 4, count); u32(o + 8, val); };
  u16(0, 0x4949); u16(2, 42); u32(4, 8);
  u16(8, 2); entry(10, 0x8769, 4, 1, 40); entry(22, 0x8825, 4, 1, 80);
  u16(40, 1); entry(42, 0x9003, 2, 20, 200);
  [..."2026:12:03 06:41:22"].forEach((c, i) => v.setUint8(t + 200 + i, c.charCodeAt(0)));
  u16(80, 4); entry(82, 1, 2, 2, 0x4e); entry(94, 2, 5, 3, 230); entry(106, 3, 2, 2, 0x45); entry(118, 4, 5, 3, 260);
  [[35, 1], [9, 1], [0, 1]].forEach(([n, d], i) => { u32(230 + i * 8, n); u32(234 + i * 8, d); });
  [[127, 1], [41, 1], [30, 1]].forEach(([n, d], i) => { u32(260 + i * 8, n); u32(264 + i * 8, d); });
  const out = readExif(b);
  assert.equal(out.taken, "2026-12-03 06:41");
  assert.ok(Math.abs(out.place.lat - 35.15) < 1e-9 && Math.abs(out.place.lon - 127.69166666) < 1e-6);
  assert.deepEqual(readExif(new Uint8Array([1, 2, 3])), { taken: "", place: null, focal35: 0 });
});
