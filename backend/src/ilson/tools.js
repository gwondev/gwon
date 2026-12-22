// 「나랏일손」 에이전트의 도구. 서식을 여닫고 칸을 채우는 일은 사용자의 브라우저가 한다.
// 서버는 입력 모양을 확인하고, 서버가 할 수 있는 도구(서식 찾기)만 직접 돌린다.
import { inputProblem, int, list, obj, orNull, pick, str } from "../lib/claude.js";
import { getForm, searchForms } from "./forms.js";

/** 바로 열 수 있게 미리 담아 둔 서식. 안내문과 파일은 화면(frontend/src/ilson/catalog.js)에 있다. */
export const KITS = {
  disaster: "자연재난 피해신고서. 태풍·호우·강풍·우박·대설·한파·가뭄·지진 등으로 농작물, 비닐하우스, 가축, 주택, 가게가 피해를 봤을 때",
  wildlife: "야생동물 피해보상 신청서. 멧돼지·고라니·까치 등이 농작물, 임산물, 수산물을 망쳤을 때",
  road: "배상신청서와 재산피해내역서(국가배상). 포트홀·맨홀·부서진 시설물처럼 국가나 지자체가 관리하는 도로와 시설 때문에 차가 부서지거나 다쳤을 때",
};

const strict = (name, description, properties) => ({ name, description, strict: true, input_schema: obj(properties) });
/** 긴 입력을 만드는 동안 화면에 하나씩 보여 주려고 조각 단위로 받는다. 대신 모양은 우리가 확인한다. */
const streamed = (name, description, input_schema) => ({ name, description, eager_input_streaming: true, input_schema });

const block = {
  type: "object",
  properties: {
    type: pick(["heading", "text", "table", "photo", "sign"], "heading 소제목, text 문단, table 표, photo 사진, sign 날짜와 작성인"),
    text: str("heading, text 의 글"),
    head: list(str("칸 이름"), "table 의 머리줄. 왼쪽 칸이 이름인 두 칸짜리 표면 생략"),
    rows: list(list(str("값")), "table 의 줄"),
    photo: str("photo 의 사진 이름. 예: 사진 1"),
    caption: str("photo 아래 설명. 무엇을, 어디서, 언제 찍었는지와 잰 크기"),
    date: str("sign 의 날짜. 예: 2026년 12월 22일"),
    name: str("sign 의 작성인 이름. 모르면 빈 문자열"),
  },
  required: ["type"],
  additionalProperties: false,
};

export const TOOLS = [
  strict("open_form", "법정 서식을 화면에 열고 칸 목록을 받는다. 미리 담아 둔 서식은 disaster, wildlife, road 이고, 나머지는 search_forms 로 찾은 id 를 쓴다.", {
    form_id: str("서식 id"),
  }),
  strict("search_forms", "대한민국 법령에 딸린 신청서·신고서 서식을 이름으로 찾는다. 미리 담아 둔 서식으로 안 될 때만 쓴다.", {
    query: str("서식 이름이나 하려는 일. 예: 옥외광고물 표시 허가 신청서"),
  }),
  streamed("fill", "서식의 칸을 채우거나 고친다. 채울 수 있는 칸은 한 번에 모아서 보낸다. 고칠 때는 바뀌는 칸만 보낸다.", obj({
    doc: str("문서 번호. 예: 서식1"),
    values: list(obj({
      slot: int("⟦ ⟧ 안의 칸 번호"),
      value: str("칸에 적을 글. 체크 칸은 √ 로 켜고, 빈 문자열이면 지운다. 칸 뒤에 인쇄된 단위(년, 원, 명)는 적지 않는다"),
    })),
  })),
  streamed("write_attachment", "서식에 붙일 문서(피해 경위서, 피해 명세서, 사진대지 등)를 만들거나 통째로 새로 쓴다. blocks 를 비우면 그 문서를 뺀다.", obj({
    doc: str("새 문서면 new, 고치면 문서 번호. 예: 붙임1"),
    title: str("문서 제목. 예: 피해 발생 경위서"),
    blocks: list(block),
  })),
  strict("change_photo", "붙임 문서에 들어간 사진을 다른 사진으로 바꾼다.", {
    from: str("지금 들어가 있는 사진 이름. 예: 사진 1"),
    to: str("새로 넣을 사진 이름. 예: 사진 3"),
    caption: orNull(str("새 설명. 그대로 두려면 null")),
  }),
  strict("check_document", "완성한 문서를 실제 종이 모양 그림으로 받아 본다. 끝내기 전에 문서마다 한 번 확인한다.", {
    doc: str("문서 번호"),
  }),
  strict("ask_user", "꼭 필요한데 사용자가 말하지 않은 것을 하나만 묻는다. 크기나 넓이가 필요하면 화면의 재기 도구를 열어 준다.", {
    question: str("짧은 질문 한 문장"),
    reason: str("왜 필요한지, 어떻게 하면 되는지 한 문장"),
    kind: pick(["text", "choice", "date", "photo", "measure_size", "measure_land"],
      "text 말로 답하기, choice 고르기, date 날짜, photo 사진 찍기, measure_size 사진 속 물건과 견줘 크기 재기(찢어진 비닐, 포트홀 등), measure_land 밭을 걸으며 넓이 재기"),
    options: list(str("선택지"), "choice 일 때만 2~5개. '잘 모르겠어요'는 화면에 늘 있으니 넣지 않는다. 아니면 빈 배열"),
    target: orNull(str("measure 일 때 잴 대상. 예: 찢어진 비닐. 아니면 null")),
  }),
  strict("finish", "서류가 다 됐을 때 한 번 부른다. 화면에 제출 안내가 열린다.", {
    summary: str("무엇을 만들었는지 한두 문장"),
    check: list(str("확인할 것"), "사용자가 내기 전에 직접 확인하거나 챙길 것. 비워 둔 칸, 서명, 따로 떼야 하는 서류. 최대 5개"),
    office: orNull(obj({
      name: str("낼 곳의 부서 이름. 예: 하동군 악양면사무소 산업경제팀"),
      phone: str("전화번호"),
      source_url: str("전화번호를 확인한 공식 누리집 주소(go.kr)"),
    })),
  }),
  // 결과를 우리가 확인할 수 있도록 검색 결과를 곧바로 돌려받는다.
  { type: "web_search_20260318", name: "web_search", max_uses: 3, allowed_callers: ["direct"] },
];

const schemas = new Map(TOOLS.filter((t) => t.input_schema).map((t) => [t.name, t.input_schema]));
const fail = (content) => ({ result: { content, is_error: true } });

const PHONE = /^\+?[\d][\d\s-]{1,17}$/;

function officeProblem(office, sources) {
  if (!office) return null;
  let host = "";
  try {
    host = new URL(office.source_url).hostname;
  } catch {
    return "source_url 이 주소 형식이 아닙니다.";
  }
  if (!/\.go\.kr$/.test(host)) return "전화번호는 공식 누리집(go.kr)에서 확인한 것만 쓸 수 있습니다. 없으면 office 를 null 로 보내세요.";
  if (!sources.has(host)) return "이 대화의 검색 결과에 나온 누리집이 아닙니다. web_search 로 확인하거나 office 를 null 로 보내세요.";
  if (!PHONE.test(office.phone)) return "전화번호 형식이 아닙니다.";
  return null;
}

/**
 * 도구 호출 하나를 나눈다.
 * { result, step? } 서버에서 끝남 · { client } 브라우저가 실행 · { ask } · { finish }
 */
export function routeTool(session, name, input) {
  const schema = schemas.get(name);
  if (!schema) return fail(`없는 도구입니다: ${name}`);
  const problem = inputProblem(schema, input);
  if (problem) return fail(problem);

  if (name === "search_forms") {
    const found = searchForms(input.query);
    return {
      step: `서식 찾기: ${input.query}`,
      result: { content: found.length ? found.map((f) => `${f.id} | ${f.title} | ${f.law} ${f.number}`).join("\n") : "비슷한 이름의 서식이 없습니다. 다른 이름으로 찾아 보세요." },
    };
  }
  if (name === "open_form") {
    if (KITS[input.form_id]) return { client: { form_id: input.form_id } };
    const form = getForm(input.form_id);
    return form ? { client: { form_id: form.id, form } } : fail("없는 서식 id 입니다. search_forms 로 찾은 id 를 쓰세요.");
  }
  if (name === "ask_user") {
    if (input.kind === "choice" && input.options.length < 2) return fail("choice 는 선택지가 2개 이상 있어야 합니다.");
    return { ask: input };
  }
  if (name === "finish") {
    const wrong = officeProblem(input.office, session.sources);
    return wrong ? fail(wrong) : { finish: input };
  }
  return { client: input };
}
