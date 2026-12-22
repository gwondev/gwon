import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { block, startFakeClaude } from "../lib/fake-claude.js";
import { countForms, getForm, searchForms } from "./forms.js";

let fake;
let agent;

before(async () => {
  fake = await startFakeClaude();
  agent = await import("./agent.js");
});
after(() => fake.close());

async function run(session) {
  const events = [];
  await agent.runAgent(session, (event, data) => events.push({ event, data }));
  return events;
}
const names = (events) => events.map((e) => e.event).filter((e) => e !== "working");
const lastUser = () => fake.seen.at(-1).messages.at(-1);
const PNG = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };

test("서식 열기 → 칸 채우기 → 질문 → 답 → 끝", async () => {
  const s = agent.createSession();
  agent.addInput(s, { text: "태풍에 하우스 비닐이 찢어졌어요" });
  fake.script = [{ content: [block.think("피해신고서를 열게요."), block.tool("t1", "open_form", { form_id: "disaster" })] }];
  let ev = await run(s);
  assert.deepEqual(names(ev), ["note", "tools"]);
  assert.deepEqual(ev.at(-1).data.calls, [{ id: "t1", name: "open_form", input: { form_id: "disaster" } }]);
  assert.match(fake.seen[0].messages[0].content.at(-1).text, /^오늘: \d{4}년/);

  agent.addInput(s, { results: [{ id: "t1", text: "칸 목록", images: [] }] });
  const values = [{ slot: 7, value: "하동군" }, { slot: 12, value: "김말순" }, { slot: 38, value: "비닐하우스" }];
  fake.script = [{
    content: [
      block.tool("t2", "fill", { doc: "서식1", values }),
      block.tool("t3", "ask_user", { question: "며칠에 찢어졌어요?", reason: "기한을 봐요", kind: "date", options: [], target: null }),
      block.tool("t4", "ask_user", { question: "두 번째 질문", reason: "", kind: "text", options: [], target: null }),
    ],
  }];
  ev = await run(s);
  assert.deepEqual(names(ev), ["filling", "filling", "tools", "ask"]);
  // 만들어지는 동안 앞 칸부터 흘려보내고, 마지막 칸은 완성된 뒤에만 넘긴다.
  assert.deepEqual(ev.filter((e) => e.event === "filling").flatMap((e) => e.data.values), values.slice(0, 2));
  assert.equal(ev.at(-1).data.question, "며칠에 찢어졌어요?");

  agent.addInput(s, { text: "12월 3일", results: [{ id: "t2", text: "3칸을 채웠습니다.", images: [] }] });
  fake.script = [{ content: [block.text("다 됐어요.")], stop_reason: "end_turn" }];
  ev = await run(s);
  assert.deepEqual(ev.at(-1), { event: "say", data: { text: "다 됐어요." } });
  const results = lastUser().content;
  assert.deepEqual(new Set(results.map((r) => r.tool_use_id)), new Set(["t2", "t3", "t4"]));
  assert.equal(results.find((r) => r.tool_use_id === "t3").content, "12월 3일");
  assert.equal(results.find((r) => r.tool_use_id === "t4").is_error, true);
});

test("담아 두지 않은 서식은 찾아서 연다", async () => {
  const s = agent.createSession();
  agent.addInput(s, { text: "농지취득자격증명 신청하려고요" });
  const id = searchForms("농지취득자격증명 신청서")[0].id;
  fake.script = [
    { content: [block.tool("t1", "search_forms", { query: "농지취득자격증명 신청서" })] },
    { content: [block.tool("t2", "open_form", { form_id: "f999999" }), block.tool("t3", "open_form", { form_id: id })] },
  ];
  const ev = await run(s);
  assert.deepEqual(names(ev), ["step", "tools"]);
  const [call] = ev.at(-1).data.calls;
  assert.equal(call.input.form.title, "농지취득자격증명신청서");
  assert.match(call.input.form.url, /^https:\/\/raw\.githubusercontent\.com\/genonai\/law\/[0-9a-f]{40}\/.+\.hwp$/);
  agent.addInput(s, { results: [] }); // 브라우저가 실패해도 결과가 빠지지 않아야 한다
  assert.deepEqual(s.messages.at(-1).content.map((c) => [c.tool_use_id, c.is_error]), [["t2", true], ["t3", true]]);
});

test("전화번호는 검색으로 확인한 공식 누리집 것만 받는다", async () => {
  const s = agent.createSession();
  agent.addInput(s, { text: "마무리해 주세요" });
  const done = (office) => ({ summary: "끝", check: ["서명"], office });
  const office = { name: "악양면사무소", phone: "055-880-0000", source_url: "https://www.hadong.go.kr/akyang.web" };
  fake.script = [
    { content: [block.tool("a", "finish", done({ ...office, source_url: "https://blog.example.com/1" }))] },
    { content: [block.tool("b", "finish", done(office))] },
    {
      content: [
        { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "악양면사무소 전화" } },
        { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://www.hadong.go.kr/main", title: "하동군", encrypted_content: "x" }] },
        block.tool("c", "finish", done(office)),
      ],
    },
  ];
  const ev = await run(s);
  assert.deepEqual(names(ev), ["finish"]);
  assert.equal(ev.at(-1).data.office.phone, "055-880-0000");
  assert.equal(fake.seen.at(-1).messages.filter((m) => m.content[0]?.is_error).length, 2);

  agent.addInput(s, { text: "이름을 이순자로 바꿔 줘" });
  assert.deepEqual(s.messages.at(-1).content.map((c) => c.type), ["tool_result", "text"]);
});

test("잘못된 입력은 화면으로 넘기지 않고 고치게 한다", async () => {
  const s = agent.createSession();
  agent.addInput(s, { text: "채워 줘" });
  fake.script = [
    { content: [block.tool("a", "fill", { doc: "서식1", values: [{ slot: "7", value: "x" }] })] },
    { content: [block.text("다시 할게요.")], stop_reason: "end_turn" },
  ];
  const ev = await run(s);
  assert.deepEqual(names(ev), ["say"]);
  assert.equal(lastUser().content[0].is_error, true);
});

test("주민등록번호는 AI 로 보내지 않는다", () => {
  const s = agent.createSession();
  agent.addInput(s, { text: "번호는 900101-1234567 이고 전화는 010-1234-5678", photos: [{ id: "사진 1", note: "찍은 때 2026-12-03", image: PNG }] });
  const sent = JSON.stringify(s.messages);
  assert.ok(!sent.includes("1234567"));
  assert.ok(sent.includes("010-1234-5678") && sent.includes("사진 1 (찍은 때 2026-12-03)"));
  assert.equal(agent.maskPrivate("9001011234567 끝"), "[주민등록번호 가림] 끝");
  assert.equal(agent.maskPrivate("2026120312345678"), "2026120312345678");
});

test("서식 찾기", () => {
  assert.ok(countForms() > 27_000);
  assert.equal(searchForms("야생동물 피해보상 신청서").some((f) => f.number === "별지 제7호서식"), true);
  assert.match(searchForms("장애인 주차표지")[0].title, /주차표지 발급\(재발급\) 신청서/);
  assert.deepEqual(searchForms("가"), []);
  assert.equal(getForm("disaster"), null);
});
