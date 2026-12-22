// 「할말」 에이전트가 쓸 수 있는 도구.
// 스키마는 strict 로 걸고, 실행 전에 서버에서 한 번 더 확인한다.
import {
  amountsIn, CalcInputError, defectStage, fitnessRefund, lodgingCancel, looseAmountsIn, onlineReturn, parcelClaim, won,
} from "./calc.js";
import { findRules, getRule, SITUATIONS } from "./rules.js";

const str = (description) => ({ type: "string", description });
const int = (description) => ({ type: "integer", description });
const pick = (values, description) => ({ type: "string", enum: values, description });
const orNull = (schema) => ({ anyOf: [schema, { type: "null" }] });
const list = (items, description) => ({ type: "array", items, ...(description ? { description } : {}) });
const obj = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const tool = (name, description, properties) => ({ name, description, strict: true, input_schema: obj(properties) });

const DATE = "YYYY-MM-DD";

export const TOOLS = [
  tool("search_rules", "상황에 맞는 법·기준을 규정집에서 가져온다. 판단이나 계산 전에 반드시 먼저 부른다. 여기서 받은 규정만 근거로 쓸 수 있다.", {
    situation: pick(Object.keys(SITUATIONS), Object.entries(SITUATIONS).map(([k, v]) => `${k}=${v}`).join(", ")),
  }),
  tool("calc_fitness_refund", "기간제 회원권(헬스·필라테스·요가 등)을 중도해지할 때 돌려받을 금액을 계산한다. 횟수제 이용권에는 쓰지 않는다.", {
    total_price: int("실제로 결제한 총액(원)"),
    start_date: str(`이용 시작일 ${DATE}`),
    months: int("계약 개월 수"),
    stop_date: str(`해지를 알리는 날 ${DATE}. 아직 안 알렸으면 오늘`),
    fault: pick(["consumer", "business"], "소비자 사정이면 consumer, 폐업·시설 폐쇄 등 업체 책임이면 business"),
  }),
  tool("calc_online_return", "온라인으로 산 물건의 반품 의사를 알려야 하는 마지막 날을 계산한다.", {
    received_date: str(`물건을 받은 날 ${DATE}`),
    reason: pick(["change_of_mind", "different"], "단순 변심이면 change_of_mind, 광고·계약과 다르거나 불량이면 different"),
    found_date: orNull(str(`다르다는 것을 안 날 ${DATE}. 모르면 null`)),
  }),
  tool("calc_parcel_claim", "택배 파손·분실을 알려야 하는 마지막 날과 요구할 수 있는 최대 금액을 계산한다.", {
    received_date: str(`받은 날 ${DATE}. 분실이면 도착 예정일`),
    item_value: int("물건값(원)"),
    declared_value: orNull(int("운송장에 적은 물건값(원). 안 적었거나 모르면 null")),
  }),
  tool("calc_lodging_cancel", "숙소 예약을 소비자가 취소할 때 돌려받을 금액을 계산한다. 업체가 취소한 경우에는 쓰지 않는다.", {
    total_price: int("결제한 총 숙박요금(원)"),
    checkin_date: str(`숙박 예정일 ${DATE}`),
    cancel_date: str(`취소를 알리는 날 ${DATE}`),
    season: pick(["peak", "off"], "성수기 peak, 비수기 off. 약관에 기간이 없으면 7/15~8/24, 12/20~2/20 이 성수기"),
    day_type: pick(["weekday", "weekend"], "금·토 숙박과 공휴일 전날 숙박이면 weekend"),
    waiver: pick(["none", "within_24h", "disaster"], "예약한 지 24시간이 안 됐고 아직 숙박일 0시 전이면 within_24h, 천재지변으로 이용할 수 없으면 disaster, 둘 다 아니면 none. 언제 예약했는지 모르면 먼저 묻는다"),
  }),
  tool("calc_defect_stage", "정상 사용 중 고장 난 물건에 대해 지금 요구할 수 있는 것(환급·교환·무상수리)을 판단한다.", {
    purchase_date: str(`산 날 ${DATE}`),
    warranty_months: orNull(int("품질보증 개월 수. 모르면 null(12개월로 봄)")),
    same_defect_repairs: int("같은 고장으로 이미 수리받은 횟수. 없으면 0"),
  }),
  tool("read_photo", "사용자가 올린 사진에서 읽은 내용을 화면에 보여 준다. 사진이 있을 때 사진 속 금액·날짜를 쓰려면 먼저 부른다.", {
    summary: str("사진이 무엇인지 한 문장"),
    facts: list(obj({ label: str("항목 이름. 예: 결제금액"), value: str("사진에 적힌 그대로의 값") })),
  }),
  tool("ask_user", "계산이나 판단에 꼭 필요한데 사용자가 말하지 않은 것을 하나만 묻는다. 이미 말한 것, 없어도 되는 것은 묻지 않는다.", {
    question: str("짧은 질문 한 문장"),
    reason: str("이 답이 왜 필요한지 한 문장"),
    kind: pick(["choice", "date", "money", "text"], "답을 받는 방식"),
    options: list(str("선택지"), "kind 가 choice 일 때만 2~4개. 아니면 빈 배열"),
  }),
  tool("submit_plan", "최종 결과를 사용자에게 보여 준다. 필요한 확인이 끝났을 때 한 번 부른다.", {
    title: str("보관함에 저장될 짧은 제목. 예: 헬스장 6개월권 환불"),
    headline: str("결론 한 문장. 무엇을 요구할 수 있는지"),
    verdict: pick(["strong", "partial", "weak"], "근거가 분명하면 strong, 일부만 되거나 다툼이 있으면 partial, 요구하기 어려우면 weak"),
    reason: str("왜 그런지 두세 문장. 쉬운 말로"),
    calc_id: orNull(str("화면에 보여 줄 계산 결과의 calc_id. 없으면 null")),
    rule_ids: list(str("규정 id"), "근거로 쓴 규정. search_rules 로 받은 것만"),
    message: str("상대에게 그대로 보낼 문자. 모르는 이름·번호는 [이름]처럼 대괄호로 비워 둔다"),
    key_phrases: list(str("구절"), "message 안에 그대로 들어 있는 핵심 구절 1~3개"),
    call_opening: str("전화를 걸었을 때 첫마디. 소리 내어 읽는 말투"),
    rebuttals: list(obj({ they_say: str("상대가 흔히 하는 말"), you_say: str("그때 할 말") }), "2~4개"),
    if_refused: list(str("단계"), "거절당했을 때 할 일을 순서대로 1~3개"),
    uncertain: list(str("확인할 점"), "계약서 등으로 직접 확인해야 하는 점. 없으면 빈 배열"),
  }),
];

const CALCS = {
  calc_fitness_refund: (i) => fitnessRefund(i),
  calc_online_return: (i, today) => onlineReturn(i, today),
  calc_parcel_claim: (i, today) => parcelClaim(i, today),
  calc_lodging_cancel: (i) => lodgingCancel(i),
  calc_defect_stage: (i, today) => defectStage(i, today),
};

const ok = (data) => ({ content: JSON.stringify(data) });
const fail = (message) => ({ content: message, is_error: true });

/** 스키마에서 요구하는 키와 기본 타입이 맞는지 확인한다. */
export function inputProblem(schema, value, path = "input") {
  if (schema.anyOf) {
    return schema.anyOf.some((s) => !inputProblem(s, value, path)) ? null : `${path} 형식이 맞지 않습니다.`;
  }
  const bad = `${path} 형식이 맞지 않습니다.`;
  if (schema.type === "null") return value === null ? null : bad;
  if (schema.type === "string") return typeof value === "string" && (!schema.enum || schema.enum.includes(value)) ? null : bad;
  if (schema.type === "integer") return Number.isInteger(value) ? null : bad;
  if (schema.type === "array") {
    if (!Array.isArray(value)) return bad;
    for (const [i, v] of value.entries()) {
      const p = inputProblem(schema.items, v, `${path}[${i}]`);
      if (p) return p;
    }
    return null;
  }
  if (!value || typeof value !== "object") return bad;
  for (const key of schema.required) {
    const p = inputProblem(schema.properties[key], value[key], `${path}.${key}`);
    if (p) return p;
  }
  return null;
}

const schemaOf = new Map(TOOLS.map((t) => [t.name, t.input_schema]));

/** 사용자가 직접 말한 금액을 허용 목록에 넣는다. */
export function noteUserText(session, text) {
  for (const n of looseAmountsIn(text)) session.amounts.add(n);
}

/**
 * 도구 하나를 실행한다.
 * 반환: { result: tool_result 내용, step?: 화면 기록, ask?, plan? }
 */
export function runTool(session, name, input) {
  const schema = schemaOf.get(name);
  if (!schema) return { result: fail(`없는 도구입니다: ${name}`) };
  const problem = inputProblem(schema, input);
  if (problem) return { result: fail(problem) };

  if (name === "search_rules") {
    const rules = findRules(input.situation);
    for (const r of rules) {
      session.rules.add(r.id);
      for (const n of amountsIn(r.body)) session.amounts.add(n);
    }
    return {
      result: ok(rules.map(({ id, title, body, source }) => ({ id, title, body, source }))),
      step: { kind: "rules", label: `${SITUATIONS[input.situation]} 규정 ${rules.length}건을 확인했어요`, items: rules.map((r) => r.title) },
    };
  }

  if (CALCS[name]) {
    try {
      const out = CALCS[name](input, session.today);
      const id = `calc${session.calcs.size + 1}`;
      session.calcs.set(id, out);
      for (const n of [out.amount, ...out.lines.map((l) => l.amount)]) {
        if (n) session.amounts.add(Math.abs(n));
      }
      for (const n of [input.total_price, input.item_value, input.declared_value]) if (n) session.amounts.add(n);
      const value = out.amount != null ? won(out.amount) : out.text;
      return {
        result: ok({ calc_id: id, ...out, lines: out.lines.map((l) => `${l.label}: ${won(l.amount)}`), amount_text: out.amount != null ? won(out.amount) : undefined }),
        step: { kind: "calc", label: `${out.amount_label || out.label}: ${value}`, items: out.lines.map((l) => `${l.label} ${won(l.amount)}`) },
      };
    } catch (err) {
      if (err instanceof CalcInputError) return { result: fail(err.message) };
      throw err;
    }
  }

  if (name === "read_photo") {
    if (!session.hasPhoto) return { result: fail("사용자가 올린 사진이 없습니다.") };
    for (const f of input.facts) noteUserText(session, f.value);
    return {
      result: ok({ shown: true }),
      step: { kind: "photo", label: input.summary, items: input.facts.map((f) => `${f.label}: ${f.value}`) },
    };
  }

  if (name === "ask_user") {
    const options = input.options.map((o) => o.trim()).filter(Boolean).slice(0, 4);
    const kind = input.kind === "choice" && options.length < 2 ? "text" : input.kind;
    return { ask: { question: input.question, reason: input.reason, kind, options: kind === "choice" ? options : [] } };
  }

  return submitPlan(session, input);
}

const MAX_PLAN_FIXES = 2;

function submitPlan(session, input) {
  const unknownRules = input.rule_ids.filter((id) => !session.rules.has(id));
  const problems = [];
  if (unknownRules.length) problems.push(`search_rules 로 받지 않은 규정입니다: ${unknownRules.join(", ")}`);
  if (!input.rule_ids.length) problems.push("근거 규정이 하나도 없습니다. search_rules 를 먼저 부르세요.");
  if (input.calc_id && !session.calcs.has(input.calc_id)) problems.push(`없는 계산 결과입니다: ${input.calc_id}`);

  const texts = [
    input.headline, input.reason, input.message, input.call_opening,
    ...input.rebuttals.flatMap((r) => [r.they_say, r.you_say]), ...input.if_refused, ...input.uncertain,
  ];
  const loose = [...new Set(texts.flatMap((t) => [...amountsIn(t)]))].filter((n) => !session.amounts.has(n));
  if (loose.length && session.planFixes < MAX_PLAN_FIXES) {
    problems.push(`계산 결과나 사용자의 말에 없는 금액이 들어 있습니다: ${loose.map(won).join(", ")}. 계산 도구의 값으로 고치거나 빼세요.`);
  }
  if (problems.length) {
    session.planFixes += 1;
    return {
      result: fail(problems.join("\n")),
      step: { kind: "check", label: "근거가 확인되지 않은 내용이 있어 다시 쓰고 있어요", items: [] },
    };
  }
  session.planFixes = 0;

  return {
    result: ok({ shown: true }),
    plan: {
      ...input,
      key_phrases: input.key_phrases.filter((p) => p && input.message.includes(p)),
      rules: input.rule_ids.map(getRule).map(({ id, title, body, source, url }) => ({ id, title, body, source, url })),
      calc: input.calc_id ? session.calcs.get(input.calc_id) : null,
      unverified_amounts: loose.map(won),
    },
  };
}
