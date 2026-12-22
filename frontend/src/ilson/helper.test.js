import assert from "node:assert/strict";
import test from "node:test";
import { createHelper } from "./helper.js";

/** 서버 흉내: 요청마다 정해 둔 이벤트를 차례로 흘려보낸다. */
function setup(script, tools = {}) {
  const seen = [];
  const ran = [];
  const ws = {
    get: () => ({ active: "서식1", docs: [{ id: "서식1", title: "신고서", values: {}, tpl: { slots: [{ id: 1, kind: "end", name: "성명" }, { id: 2, kind: "end", name: "주소" }] } }] }),
    startTurn() {}, takeNotes: () => "", summary: () => "[지금 문서]",
    preview: async (p) => ran.push(["preview", p]),
    run: async (name, input) => (ran.push([name, input]), tools[name] || { text: "ok" }),
  };
  const post = async (_path, body, { on, signal }) => {
    seen.push(structuredClone(body));
    const step = script.shift();
    if (step instanceof Error) throw step;
    for (const [event, data] of step) {
      if (event === "wait") await new Promise((_r, no) => signal.addEventListener("abort", () => no(new DOMException("멈춤", "AbortError"))));
      else if (event === "error") throw Object.assign(new Error(data), { status: 502 });
      else on(event, data);
    }
  };
  const finished = [];
  return { helper: createHelper({ ws, post, onFinish: (f) => finished.push(f) }), seen, ran, finished };
}
const call = (id, name, input) => ({ id, name, input });
const fill = { doc: "서식1", values: [{ slot: 1, value: "김말순" }, { slot: 2, value: "하동" }] };

test("도구를 실행해 이어 보내고, 질문에 답할 때 남은 결과를 함께 보낸다", async () => {
  const { helper, seen, ran } = setup([
    [["session", { id: "s1" }], ["filling", { doc: "서식1", values: [] }], ["tools", { calls: [call("a", "fill", fill)] }]],
    [["session", { id: "s1" }], ["tools", { calls: [call("b", "open_form", {})] }], ["ask", { question: "언제였어요?", kind: "date" }]],
    [["session", { id: "s1" }], ["say", { text: "다 했어요." }]],
  ]);
  await helper.send("하우스가 찢어졌어요");
  assert.deepEqual(seen[0], { text: "하우스가 찢어졌어요", photos: [], context: "[지금 문서]", sessionId: null });
  assert.deepEqual(seen[1], { results: [{ id: "a", text: "ok" }], sessionId: "s1" });
  assert.deepEqual(ran.map(([n]) => n), ["preview", "fill", "open_form"]);
  assert.equal(helper.get().ask.question, "언제였어요?");
  assert.equal(helper.get().busy, "");
  await helper.send("어제");
  assert.deepEqual(seen[2], { text: "어제", photos: [], results: [{ id: "b", text: "ok" }], sessionId: "s1" });
  assert.equal(helper.get().ask, null);
  assert.deepEqual(helper.get().log.map((i) => i.kind), ["me", "did", "did", "me", "say"]);
});

test("대화가 만료되면 지금 문서를 설명하고 새 대화로 잇는다", async () => {
  const gone = Object.assign(new Error("만료"), { status: 410 });
  const { helper, seen } = setup([[["session", { id: "s1" }], ["say", { text: "네" }]], gone, [["session", { id: "s2" }], ["say", { text: "바꿨어요." }]]]);
  await helper.send("안녕하세요");
  await helper.send("이름을 바꿔 줘");
  assert.equal(seen[2].sessionId, null);
  assert.equal(seen[2].text, "이름을 바꿔 줘");
  assert.match(seen[2].context, /\[지금 문서\]\n사용자가 앞서 한 말:\n- 안녕하세요\n- 이름을 바꿔 줘/);
  assert.equal(helper.get().log.at(-1).text, "바꿨어요.");
});

test("실패하면 다시 해 볼 수 있다", async () => {
  const offline = Object.assign(new Error("인터넷 연결"), { status: 0 });
  const { helper, seen } = setup([offline, [["session", { id: "s1" }], ["error", "잠깐 문제"]], [["session", { id: "s1" }], ["say", { text: "됐어요." }]]]);
  await helper.send("시작");
  assert.equal(helper.get().log.at(-1).kind, "error");
  await helper.retry(); // 서버가 못 받았으니 같은 말을 다시 보낸다
  assert.equal(seen[1].text, "시작");
  assert.equal(seen[1].retry, undefined);
  await helper.retry(); // 서버가 받았으니 이어서 돌린다
  assert.equal(seen[2].retry, true);
  assert.deepEqual(helper.get().log.map((i) => i.kind), ["me", "say"]);
});

test("멈추기와 새로 시작", async () => {
  const { helper } = setup([[["session", { id: "s1" }], ["wait"]], [["session", { id: "s1" }], ["wait"]]]);
  const first = helper.send("시작");
  await Promise.resolve();
  helper.stop();
  await first;
  assert.match(helper.get().log.at(-1).text, /멈췄어요/);
  const second = helper.send("다시");
  await Promise.resolve();
  helper.reset();
  await second;
  assert.deepEqual(helper.get(), { log: [], busy: "", ask: null, finish: null });
});

test("주민등록번호는 기기 밖으로 나가지 않는다", async () => {
  const { helper, seen, finished } = setup([[["session", { id: "s1" }], ["finish", { summary: "끝", check: [], office: null }]]]);
  await helper.send("제 번호는 900101-2345678이에요");
  assert.ok(!JSON.stringify(seen).includes("2345678"));
  assert.ok(!JSON.stringify(helper.save()).includes("2345678"));
  assert.equal(finished.length, 1);
});
