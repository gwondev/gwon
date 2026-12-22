// 가짜 Claude 서버로 도구 루프를 끝까지 돌려 본다. 실제 API 는 부르지 않는다.
import assert from "node:assert/strict";
import http from "node:http";
import test, { after, before } from "node:test";

const seen = [];
let script = [];
let server;
let agent;

const block = {
  think: (thinking) => ({ type: "thinking", thinking, signature: "sig" }),
  tool: (id, name, input) => ({ type: "tool_use", id, name, input }),
  text: (text) => ({ type: "text", text }),
};

function reply(res, { content, stop_reason = "tool_use", status }) {
  if (status) {
    res.writeHead(status, { "content-type": "application/json" });
    return res.end(JSON.stringify({ type: "error", error: { type: "x", message: "fake" } }));
  }
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send("message_start", {
    message: { id: "msg", type: "message", role: "assistant", model: "fake", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
  });
  content.forEach((b, index) => {
    if (b.type === "tool_use") {
      send("content_block_start", { index, content_block: { ...b, input: {} } });
      send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
    } else if (b.type === "thinking") {
      send("content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } });
      send("content_block_delta", { index, delta: { type: "thinking_delta", thinking: b.thinking } });
      send("content_block_delta", { index, delta: { type: "signature_delta", signature: b.signature } });
    } else {
      send("content_block_start", { index, content_block: { type: "text", text: "" } });
      send("content_block_delta", { index, delta: { type: "text_delta", text: b.text } });
    }
    send("content_block_stop", { index });
  });
  send("message_delta", { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } });
  send("message_stop", {});
  res.end();
}

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push(JSON.parse(body));
      reply(res, script.shift());
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.CLAUDE_API_KEY = "test";
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  agent = await import("./agent.js");
});
after(() => server.close());

const planInput = (over = {}) => ({
  title: "헬스장 환불", headline: "돌려받을 수 있어요.", verdict: "strong", reason: "언제든 해지할 수 있어요.",
  calc_id: null, rule_ids: ["fitness-cancel"], message: "해지하고 환불을 요청드립니다.", key_phrases: ["환불을 요청", "없는 구절"],
  call_opening: "해지하려고 전화드렸어요.", rebuttals: [{ they_say: "안 돼요", you_say: "법에 있어요" }], if_refused: ["1372 상담"], uncertain: [], ...over,
});

async function run(session) {
  const events = [];
  await agent.runAgent(session, (event, data) => events.push({ event, data }));
  return events;
}

test("규정 → 질문 → 계산 → 근거 없는 금액 거절 → 결과 → 후속 요청", async () => {
  const s = agent.createSession();
  agent.addUserInput(s, { text: "헬스장 6개월 60만에 끊었는데 환불 안 된대요", images: [] });
  script = [
    { content: [block.think("규정부터 찾아볼게요."), block.tool("t1", "search_rules", { situation: "fitness" })] },
    { content: [block.tool("t2", "ask_user", { question: "언제 시작했어요?", reason: "이용일 계산", kind: "date", options: [] })] },
  ];
  let ev = await run(s);
  assert.deepEqual(ev.map((e) => e.event), ["note", "step", "ask"]);

  agent.addUserInput(s, { text: "2026-12-01", images: [] });
  script = [
    { content: [block.tool("t3", "calc_fitness_refund", { total_price: 600000, start_date: "2026-12-01", months: 6, stop_date: "2026-12-22", fault: "consumer" })] },
    { content: [block.tool("t4", "submit_plan", planInput({ calc_id: "calc1", message: "환불을 요청드립니다. 금액은 555,000원입니다." }))] },
    { content: [block.tool("t5", "submit_plan", planInput({ calc_id: "calc1" }))] },
  ];
  ev = await run(s);
  assert.deepEqual(ev.map((e) => e.event), ["step", "writing", "step", "writing", "plan"]);
  const plan = ev.at(-1).data;
  assert.equal(plan.calc.amount, 467_473);
  assert.deepEqual(plan.key_phrases, ["환불을 요청"]);
  assert.equal(plan.rules[0].id, "fitness-cancel");

  // 질문의 답은 tool_result 로 들어가고, 거절된 결과는 is_error 로 돌아간다.
  const last = seen.at(-1).messages;
  assert.equal(last[4].content[0].tool_use_id, "t2");
  assert.equal(last.at(-1).content[0].is_error, true);
  assert.match(last.at(-1).content[0].content, /555,000원/);
  // 생각 블록을 서명과 함께 그대로 되돌려 보낸다.
  assert.deepEqual(last[1].content[0], { type: "thinking", thinking: "규정부터 찾아볼게요.", signature: "sig" });

  agent.addUserInput(s, { text: "조금 더 부드럽게요", images: [] });
  const before = JSON.stringify(last);
  script = [{ content: [block.tool("t6", "submit_plan", planInput())] }];
  await run(s);
  const now = seen.at(-1).messages;
  assert.equal(JSON.stringify(now.slice(0, last.length)), before, "앞선 기록은 바뀌지 않는다");
  assert.deepEqual(now.at(-1).content.map((c) => c.type), ["tool_result", "text"]);
});

test("받지 않은 규정은 근거로 못 쓴다, 질문은 한 번에 하나만", async () => {
  const s = agent.createSession();
  agent.addUserInput(s, { text: "도와줘요", images: [] });
  script = [
    { content: [block.tool("a", "submit_plan", planInput())] },
    {
      content: [
        block.tool("b", "ask_user", { question: "1?", reason: "", kind: "choice", options: ["가", "나"] }),
        block.tool("c", "ask_user", { question: "2?", reason: "", kind: "text", options: [] }),
      ],
    },
  ];
  const ev = await run(s);
  assert.deepEqual(ev.map((e) => e.event), ["writing", "step", "ask"]);
  assert.equal(ev.at(-1).data.question, "1?");
  agent.addUserInput(s, { text: "가", images: [] });
  assert.deepEqual(s.messages.at(-1).content.map((c) => c.tool_use_id), ["c", "b"]);
});

test("거절·잘림·키 오류는 도구를 돌리지 않고 다시 시도할 수 있게 남긴다", async () => {
  for (const [step, status] of [
    [{ content: [], stop_reason: "refusal" }, 422],
    [{ content: [block.tool("z", "search_rules", { situation: "fitness" })], stop_reason: "max_tokens" }, 502],
    [{ content: [], stop_reason: "schema_enforcement_failed" }, 502],
    [{ status: 401 }, 503],
  ]) {
    const s = agent.createSession();
    agent.addUserInput(s, { text: "환불", images: [] });
    script = [step];
    await assert.rejects(run(s), (err) => agent.toHalmalError(err).status === status);
    assert.equal(s.rules.size, 0);
    assert.equal(agent.canRetry(s), true);
  }
});

test("통화 연습과 피드백", async () => {
  const s = agent.createSession();
  s.plan = planInput();
  agent.startPractice(s, "tough");
  script = [{ content: [block.text("규정상 어렵습니다.")], stop_reason: "end_turn" }];
  const events = [];
  await agent.practiceTurn(s, "해지할게요", (event, data) => events.push({ event, data }));
  assert.equal(events.at(-1).data.text, "규정상 어렵습니다.");

  script = [{ status: 400 }];
  await assert.rejects(agent.practiceTurn(s, "근거를 알려 주세요", () => {}));
  assert.equal(s.practice.turns, 1, "실패한 턴은 기록하지 않는다");

  const feedback = { demand: 3, evidence: 1, calm: 4, good: "좋아요", fix: "근거를 대요", before: "해지할게요", after: "해지하고 환불받겠습니다" };
  script = [{ content: [block.text(JSON.stringify(feedback))], stop_reason: "end_turn" }];
  assert.deepEqual(await agent.practiceFeedback(s), feedback);
  assert.match(seen.at(-1).messages[0].content, /고객: 해지할게요\n상담원: 규정상 어렵습니다\./);
});

test("같은 세션의 요청은 겹치지 않는다", async () => {
  const s = agent.createSession();
  let release;
  const first = agent.withLock(s, () => new Promise((r) => (release = r)));
  await assert.rejects(agent.withLock(s, async () => {}), { status: 409 });
  release();
  await first;
});
