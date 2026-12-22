import test from "node:test";
import assert from "node:assert/strict";
import {
  amountsIn, CalcInputError, defectStage, fitnessRefund, lodgingCancel, looseAmountsIn, onlineReturn, parcelClaim, todayKST,
} from "./calc.js";
import { findRules, getRule, RULES, SITUATIONS } from "./rules.js";

test("회원권: 소비자24 조정사례(27만원·이용 31,153원·위약금 27,000원)와 같은 산식", () => {
  // 6개월(182일) 중 21일 이용: 2025-08-31 시작이면 181~184일이라 182일이 되는 시작일을 쓴다
  const r = fitnessRefund({ total_price: 270_000, start_date: "2023-09-01", months: 6, stop_date: "2023-09-21", fault: "consumer" });
  assert.equal(r.lines[1].label, "이용한 21일 (전체 182일)");
  assert.equal(r.lines[1].amount, -31_153);
  assert.equal(r.lines[2].amount, -27_000);
  assert.equal(r.amount, 211_847);
});

test("회원권: 시작 전에는 10%만 뺀다, 다 쓰면 0원", () => {
  assert.equal(fitnessRefund({ total_price: 600_000, start_date: "2027-01-10", months: 6, stop_date: "2026-12-22", fault: "consumer" }).amount, 540_000);
  assert.equal(fitnessRefund({ total_price: 600_000, start_date: "2026-01-01", months: 3, stop_date: "2026-12-22", fault: "consumer" }).amount, 0);
});

test("회원권: 사업자 책임이면 10%를 더 받는다", () => {
  const r = fitnessRefund({ total_price: 600_000, start_date: "2027-01-10", months: 6, stop_date: "2026-12-22", fault: "business" });
  assert.equal(r.amount, 660_000);
});

test("온라인 반품: 7일, 다르면 3개월과 30일 중 빠른 날", () => {
  const a = onlineReturn({ received_date: "2026-12-15", reason: "change_of_mind" }, "2026-12-22");
  assert.equal(a.text, "2026-12-22");
  assert.equal(a.days_left, 0);
  assert.equal(a.expired, false);
  assert.equal(onlineReturn({ received_date: "2026-12-14", reason: "change_of_mind" }, "2026-12-22").expired, true);
  assert.equal(onlineReturn({ received_date: "2026-10-01", reason: "different", found_date: "2026-12-20" }, "2026-12-22").text, "2027-01-01");
  assert.equal(onlineReturn({ received_date: "2026-12-01", reason: "different", found_date: "2026-12-05" }, "2026-12-22").text, "2027-01-04");
});

test("택배: 가액을 안 적으면 50만원 한도", () => {
  const r = parcelClaim({ received_date: "2026-12-20", item_value: 800_000, declared_value: null }, "2026-12-22");
  assert.equal(r.amount, 500_000);
  assert.equal(r.text, "2027-01-03");
  assert.equal(parcelClaim({ received_date: "2026-12-20", item_value: 120_000, declared_value: null }, "2026-12-22").amount, 120_000);
  assert.equal(parcelClaim({ received_date: "2026-12-20", item_value: 800_000, declared_value: 800_000 }, "2026-12-22").amount, 800_000);
});

test("숙소: 경계 날짜", () => {
  const base = { total_price: 200_000, checkin_date: "2026-12-31", season: "peak", day_type: "weekday" };
  const at = (cancel_date, o = {}) => lodgingCancel({ ...base, cancel_date, ...o }).amount;
  assert.equal(at("2026-12-21"), 200_000); // 10일 전
  assert.equal(at("2026-12-22"), 180_000); // 9일 전 → 7일 전 구간
  assert.equal(at("2026-12-26"), 140_000); // 5일 전
  assert.equal(at("2026-12-28"), 100_000); // 3일 전
  assert.equal(at("2026-12-29"), 40_000); // 2일 전 → 80%
  assert.equal(at("2026-12-31", { day_type: "weekend" }), 20_000);
  assert.equal(at("2026-12-29", { season: "off" }), 200_000);
  assert.equal(at("2026-12-30", { season: "off", day_type: "weekend" }), 160_000);
  assert.throws(() => at("2027-01-01"), CalcInputError);
});

test("고장: 기간별 요구", () => {
  const at = (purchase_date, same_defect_repairs = 0, warranty_months = 12) =>
    defectStage({ purchase_date, warranty_months, same_defect_repairs }, "2026-12-22").text;
  assert.equal(at("2026-12-12"), "교환 또는 구입가 환급");
  assert.equal(at("2026-12-11"), "교환 또는 무상수리");
  assert.equal(at("2026-11-01"), "무상수리");
  assert.equal(at("2026-06-01", 2), "교환 또는 구입가 환급");
  assert.equal(at("2025-06-01", 2), "유상수리 (보증기간 지남)");
});

test("금액 추출", () => {
  assert.deepEqual([...amountsIn("41만 2천원과 1,200,000원, 60만 원, 3천원")], [412_000, 1_200_000, 600_000, 3_000]);
  assert.deepEqual([...amountsIn("7일 안에 환불해 주세요")], []);
  assert.ok(looseAmountsIn("60만에 끊었어요").has(600_000));
});

test("잘못된 날짜·금액은 거절", () => {
  assert.throws(() => onlineReturn({ received_date: "2026-02-30", reason: "change_of_mind" }, "2026-12-22"), CalcInputError);
  assert.throws(() => fitnessRefund({ total_price: 0, start_date: "2026-01-01", months: 3, stop_date: "2026-01-02" }), CalcInputError);
  assert.match(todayKST(new Date("2026-12-21T15:30:00Z")), /^2026-12-22$/);
});

test("규정집: id 중복이 없고 상황마다 근거가 있다", () => {
  assert.equal(new Set(RULES.map((r) => r.id)).size, RULES.length);
  for (const s of Object.keys(SITUATIONS)) assert.ok(findRules(s).length > 0, s);
  for (const r of RULES) assert.ok(r.source && r.url.startsWith("https://") && getRule(r.id));
});

test("숙소: 위약금 없이 취소하는 경우", () => {
  const base = { total_price: 180_000, checkin_date: "2026-12-26", cancel_date: "2026-12-25", season: "peak", day_type: "weekend" };
  assert.equal(lodgingCancel({ ...base, waiver: "none" }).amount, 18_000);
  assert.equal(lodgingCancel({ ...base, waiver: "within_24h" }).amount, 180_000);
  assert.deepEqual(lodgingCancel({ ...base, waiver: "within_24h" }).rule_ids, ["lodging-24h"]);
  // 숙박일 당일에는 24시간이 안 됐어도 무료가 아니다. 천재지변은 당일도 된다.
  assert.throws(() => lodgingCancel({ ...base, cancel_date: "2026-12-26", waiver: "within_24h" }), CalcInputError);
  assert.equal(lodgingCancel({ ...base, cancel_date: "2026-12-26", waiver: "disaster" }).amount, 180_000);
});
