// 「할말」 계산기. 금액·기한은 모델이 아니라 이 파일이 정한다.
// 모든 함수는 순수 함수이고, 오늘 날짜는 서버가 넣어 준다.

const DAY = 86_400_000;

export class CalcInputError extends Error {}

export function todayKST(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
}

function parseDate(value, name) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== value) {
    throw new CalcInputError(`${name} 날짜가 올바르지 않습니다: ${value}`);
  }
  return t;
}

const fmt = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (t, n) => t + n * DAY;
const diffDays = (a, b) => Math.round((a - b) / DAY);
const won = (n) => `${n.toLocaleString("ko-KR")}원`;

function addMonths(t, months) {
  const d = new Date(t);
  const day = d.getUTCDate();
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1);
  const f = new Date(first);
  const last = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate();
  return Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), Math.min(day, last));
}

function money(value, name) {
  if (!Number.isInteger(value) || value <= 0 || value > 1_000_000_000) {
    throw new CalcInputError(`${name}은(는) 1원 이상의 정수여야 합니다.`);
  }
  return value;
}

/** 회원권 중도해지 환급액 */
export function fitnessRefund({ total_price, start_date, months, stop_date, fault }) {
  const total = money(total_price, "총 결제금액");
  if (!Number.isInteger(months) || months < 1 || months > 60) {
    throw new CalcInputError("계약 개월 수는 1~60 사이여야 합니다.");
  }
  const start = parseDate(start_date, "시작일");
  const stop = parseDate(stop_date, "해지일");
  const totalDays = diffDays(addMonths(start, months), start);
  const usedDays = Math.min(totalDays, Math.max(0, diffDays(stop, start) + 1));
  const used = Math.floor((total * usedDays) / totalDays);
  const tenth = Math.floor(total * 0.1);
  const byBusiness = fault === "business";
  const refund = Math.max(0, byBusiness ? total - used + tenth : total - used - tenth);

  return {
    rule_ids: ["fitness-refund"],
    label: "돌려받을 금액",
    amount: refund,
    lines: [
      { label: "낸 돈", amount: total },
      { label: `이용한 ${usedDays}일 (전체 ${totalDays}일)`, amount: -used },
      byBusiness
        ? { label: "사업자 책임 배상 10%", amount: tenth }
        : { label: "위약금 10%", amount: -tenth },
    ],
    note: "휴관·정지 기간이 있으면 이용일수가 줄어 금액이 늘어날 수 있어요.",
  };
}

/** 온라인 구매 반품 기한 */
export function onlineReturn({ received_date, reason, found_date }, today) {
  const received = parseDate(received_date, "받은 날");
  const now = parseDate(today, "오늘");
  let deadline;
  let rule;
  if (reason === "different") {
    const found = found_date ? parseDate(found_date, "알게 된 날") : now;
    deadline = Math.min(addMonths(received, 3), addDays(found, 30));
    rule = "online-different";
  } else {
    deadline = addDays(received, 7);
    rule = "online-7days";
  }
  return deadlineResult({
    rule,
    label: "반품 의사를 알려야 하는 마지막 날",
    deadline,
    now,
    extra: reason === "different" ? "반품 배송비는 판매자 부담이에요." : "반품 배송비는 구매자 부담이에요.",
  });
}

/** 택배 파손·분실 통지 기한과 배상 한도 */
export function parcelClaim({ received_date, item_value, declared_value }, today) {
  const received = parseDate(received_date, "받은 날");
  const now = parseDate(today, "오늘");
  const value = money(item_value, "물건값");
  const declared = declared_value == null ? null : money(declared_value, "운송장 기재 가액");
  const amount = Math.min(value, declared ?? 500_000);
  const base = deadlineResult({
    rule: "parcel-14days",
    label: "택배사에 알려야 하는 마지막 날",
    deadline: addDays(received, 14),
    now,
  });
  return {
    ...base,
    rule_ids: ["parcel-14days", "parcel-limit"],
    amount_label: "요구할 수 있는 최대 금액",
    amount,
    lines: [
      { label: "물건값", amount: value },
      declared == null
        ? { label: "운송장에 가액을 안 적은 경우 한도", amount: 500_000 }
        : { label: "운송장에 적은 가액", amount: declared },
    ],
  };
}

const LODGING = {
  peak: { weekday: [[10, 0], [7, 10], [5, 30], [3, 50], [0, 80]], weekend: [[10, 0], [7, 20], [5, 40], [3, 60], [0, 90]] },
  off: { weekday: [[2, 0], [1, 10], [0, 20]], weekend: [[2, 0], [1, 20], [0, 30]] },
};

// 위약금 없이 취소할 수 있는 경우
const WAIVERS = {
  within_24h: { rule: "lodging-24h", line: "24시간 이내 취소라 위약금 없음", note: "예약 시각이 적힌 화면을 저장해 두세요." },
  disaster: { rule: "lodging-disaster", line: "천재지변이라 위약금 없음", note: "기상특보나 도로 통제 안내를 저장해 두세요." },
};

/** 숙소 취소 환급액 (소비자 사정) */
export function lodgingCancel({ total_price, checkin_date, cancel_date, season, day_type, waiver }) {
  const total = money(total_price, "총 요금");
  const daysLeft = diffDays(parseDate(checkin_date, "숙박일"), parseDate(cancel_date, "취소일"));
  if (daysLeft < 0) throw new CalcInputError("취소일이 숙박일보다 늦습니다.");
  const table = LODGING[season]?.[day_type];
  if (!table) throw new CalcInputError("성수기 여부 또는 요일 구분이 올바르지 않습니다.");
  if (waiver === "within_24h" && daysLeft === 0) {
    throw new CalcInputError("숙박일 당일에는 24시간 이내 무료 취소가 적용되지 않습니다. waiver 를 none 으로 다시 계산하세요.");
  }
  if (WAIVERS[waiver]) {
    const { rule, line, note } = WAIVERS[waiver];
    return { rule_ids: [rule], label: "돌려받을 금액", amount: total, lines: [{ label: "낸 돈", amount: total }, { label: line, amount: 0 }], note };
  }
  const rate = table.find(([min]) => daysLeft >= min)[1];
  const cut = Math.floor((total * rate) / 100);
  return {
    rule_ids: ["lodging-table"],
    label: "돌려받을 금액",
    amount: total - cut,
    lines: [
      { label: "낸 돈", amount: total },
      { label: `취소 공제 ${rate}% (${daysLeft === 0 ? "당일" : `${daysLeft}일 전`} 취소)`, amount: -cut },
    ],
    note: "예약할 때 동의한 취소 규정이 다르면 결과가 달라질 수 있어요.",
  };
}

/** 고장 난 물건: 지금 요구할 수 있는 것 */
export function defectStage({ purchase_date, warranty_months, same_defect_repairs }, today) {
  const bought = parseDate(purchase_date, "산 날");
  const now = parseDate(today, "오늘");
  const days = diffDays(now, bought);
  if (days < 0) throw new CalcInputError("산 날이 오늘보다 늦습니다.");
  const inWarranty = now <= addMonths(bought, warranty_months || 12);

  let demand;
  let rule = "defect-stages";
  if (inWarranty && same_defect_repairs >= 2) {
    demand = "교환 또는 구입가 환급";
    rule = "defect-repeat";
  } else if (days <= 10) demand = "교환 또는 구입가 환급";
  else if (now <= addMonths(bought, 1)) demand = "교환 또는 무상수리";
  else if (inWarranty) demand = "무상수리";
  else demand = "유상수리 (보증기간 지남)";

  return { rule_ids: [rule], label: "지금 요구할 수 있는 것", text: demand, lines: [], note: `산 지 ${days}일째예요.` };
}

function deadlineResult({ rule, label, deadline, now, extra }) {
  const left = diffDays(deadline, now);
  return {
    rule_ids: [rule],
    label,
    text: fmt(deadline),
    days_left: left,
    expired: left < 0,
    lines: [],
    note: [left < 0 ? `기한이 ${-left}일 지났어요.` : left === 0 ? "오늘이 마지막 날이에요." : `${left}일 남았어요.`, extra]
      .filter(Boolean)
      .join(" "),
  };
}

// ── 금액 검사 ───────────────────────────────────────────────────────
// 문장 속 금액을 숫자로 바꿔, 사용자가 말했거나 계산기가 낸 값인지 대조한다.
const num = (s) => (s ? Number(s.replace(/,/g, "")) : 0);
const AMOUNT = /(?:(\d[\d,]*)\s*만\s*)?(?:(\d[\d,]*)\s*천\s*)?(\d[\d,]*)?\s*원/g;
const LOOSE = /(?:(\d[\d,]*)\s*만\s*)?(?:(\d[\d,]*)\s*천\s*)?(\d[\d,]*)?/g;

function extract(text, re) {
  const out = new Set();
  for (const [, man, chun, rest] of String(text || "").matchAll(re)) {
    const n = num(man) * 10_000 + num(chun) * 1_000 + num(rest);
    if (n > 0) out.add(n);
  }
  return out;
}

export const amountsIn = (text) => extract(text, AMOUNT);
/** '60만에 샀어요'처럼 '원'을 뺀 표현까지 넉넉하게 잡는다(허용 목록용). */
export const looseAmountsIn = (text) => extract(text, LOOSE);

export { won };
