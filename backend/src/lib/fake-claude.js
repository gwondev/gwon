// 테스트용 가짜 Claude. 정해 둔 답을 순서대로 SSE 로 돌려준다. 실제 API 는 부르지 않는다.
import http from "node:http";

export const block = {
  think: (thinking) => ({ type: "thinking", thinking, signature: "sig" }),
  tool: (id, name, input) => ({ type: "tool_use", id, name, input }),
  text: (text) => ({ type: "text", text }),
};

function reply(res, { content, stop_reason = "tool_use", status, delay = 0 }) {
  if (status) {
    res.writeHead(status, { "content-type": "application/json" });
    return res.end(JSON.stringify({ type: "error", error: { type: "x", message: "fake" } }));
  }
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const steps = [() => send("message_start", {
    message: { id: "msg", type: "message", role: "assistant", model: "fake", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
  })];
  content.forEach((b, index) => {
    const start = (content_block) => steps.push(() => send("content_block_start", { index, content_block }));
    const delta = (d) => steps.push(() => send("content_block_delta", { index, delta: d }));
    if (b.type === "tool_use") {
      start({ ...b, input: {} });
      for (const part of JSON.stringify(b.input).match(/[\s\S]{1,60}/g)) delta({ type: "input_json_delta", partial_json: part });
    } else if (b.type === "thinking") {
      start({ type: "thinking", thinking: "", signature: "" });
      delta({ type: "thinking_delta", thinking: b.thinking });
      delta({ type: "signature_delta", signature: b.signature });
    } else if (b.type === "text") {
      start({ type: "text", text: "" });
      delta({ type: "text_delta", text: b.text });
    } else {
      start(b);
    }
    steps.push(() => send("content_block_stop", { index }));
  });
  steps.push(() => {
    send("message_delta", { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } });
    send("message_stop", {});
    res.end();
  });
  if (!delay) return steps.forEach((s) => s());
  const next = () => {
    steps.shift()();
    if (steps.length) setTimeout(next, delay);
  };
  next();
}

/** fake.script 에 답을 넣어 두면 부를 때마다 하나씩 쓴다. 받은 요청은 fake.seen 에 쌓인다. */
export async function startFakeClaude() {
  const fake = { script: [], seen: [] };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const request = JSON.parse(body);
      fake.seen.push(request);
      const next = typeof fake.script === "function" ? fake.script(request) : fake.script.shift();
      reply(res, next);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.CLAUDE_API_KEY = "test";
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  fake.close = () => server.close();
  return fake;
}
