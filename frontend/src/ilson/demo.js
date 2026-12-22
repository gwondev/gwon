// 첫 화면의 예시. AI 없이, 실제로 쓰일 때와 같은 도구 호출을 정해진 순서로 돌린다.
import { fromCanvas } from "./photo.js";

const fill = (values) => ["fill", { doc: "서식1", values: Object.entries(values).map(([slot, value]) => ({ slot: Number(slot), value })) }];

/** 자연재난 피해신고서에 미리 적어 두는 내용. 사람과 주소는 지어낸 것이다. */
export const SAMPLE = {
  7: "경상남도 하동군 악양면 섬진강길 00", 8: "√", 12: "김말순", 15: "2", 23: "010", 24: "0000", 25: "0000", 27: "√", 30: "김말순",
  37: "경상남도 하동군 악양면 평사리 000", 38: "비닐하우스", 39: "딸기", 43: "990㎡", 44: "990㎡", 54: "약 60㎡",
  130: "√", 133: "√", 137: "√", 139: "√", 141: "√", 147: "√", 150: "√", 153: "√", 154: "√",
  156: "2026", 157: "12", 158: "22", 159: "김말순", 160: "√",
};

/** 찢어진 하우스를 그린 그림. 진짜 사진이 아니라는 글을 함께 넣는다. */
export async function drawSample(kind) {
  const c = document.createElement("canvas");
  c.width = 960;
  c.height = 640;
  const g = c.getContext("2d");
  const near = kind === "near";
  const sky = g.createLinearGradient(0, 0, 0, 400);
  sky.addColorStop(0, "#aebfca");
  sky.addColorStop(1, "#dfe6e6");
  g.fillStyle = sky;
  g.fillRect(0, 0, 960, 640);
  g.fillStyle = "#7f9a8a";
  g.beginPath();
  g.moveTo(0, 300);
  g.bezierCurveTo(200, 190, 330, 280, 520, 220);
  g.bezierCurveTo(700, 170, 820, 250, 960, 210);
  g.lineTo(960, 420);
  g.lineTo(0, 420);
  g.fill();
  g.fillStyle = "#8c7a5e";
  g.fillRect(0, 400, 960, 240);
  if (near) g.setTransform(1.9, 0, 0, 1.9, -560, -330);
  g.fillStyle = "#f3f7f6";
  g.strokeStyle = "#90a49d";
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(120, 500);
  g.lineTo(120, 330);
  g.quadraticCurveTo(130, 210, 280, 200);
  g.lineTo(720, 200);
  g.quadraticCurveTo(850, 210, 860, 330);
  g.lineTo(860, 500);
  g.closePath();
  g.fill();
  g.stroke();
  g.lineWidth = 3;
  g.strokeStyle = "#b9c8c2";
  for (let x = 220; x < 840; x += 80) {
    g.beginPath();
    g.moveTo(x, 204);
    g.lineTo(x, 500);
    g.stroke();
  }
  g.fillStyle = "#33463e";
  g.beginPath();
  [[330, 300], [390, 318], [430, 292], [520, 322], [600, 300], [668, 336], [600, 372], [540, 352], [470, 392], [410, 356], [350, 366]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
  g.fillStyle = "#e4ecea";
  g.beginPath();
  g.moveTo(410, 356);
  g.quadraticCurveTo(430, 450, 396, 470);
  g.quadraticCurveTo(450, 460, 470, 392);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = "#fff";
  g.strokeStyle = "#1b44c8";
  g.lineWidth = 3;
  g.fillRect(690, 380, 42, 59);
  g.strokeRect(690, 380, 42, 59);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = "rgba(20,32,27,.72)";
  g.fillRect(0, 596, 960, 44);
  g.fillStyle = "#fff";
  g.font = '600 24px "Pretendard Variable", Pretendard, "Noto Sans KR", sans-serif';
  g.fillText(near ? "예시 그림 2. 찢어진 곳을 가까이서" : "예시 그림 1. 하우스 전체를 멀리서", 24, 626);
  return fromCanvas(c, { note: "" });
}

const REPORT = [
  { type: "heading", text: "1. 피해 개요" },
  { type: "table", head: null, rows: [["일시", "2026년 12월 21일 밤 11시 무렵"], ["장소", "경상남도 하동군 악양면 평사리 000 딸기 하우스"], ["원인", "강풍"], ["피해", "비닐하우스 1동의 비닐이 찢어지고 딸기 모종 일부가 냉해를 입음"]] },
  { type: "heading", text: "2. 피해 사진" },
  { type: "photo", photo: "사진 1", caption: "바람에 비닐이 찢어진 하우스 (2026. 12. 22. 촬영)" },
  { type: "sign", date: "2026년 12월 22일", name: "김말순" },
];

/** 다 쓴 문서를 바로 펼친다. */
export async function openSample(ws) {
  ws.addPhoto(await drawSample("far"));
  ws.addPhoto(await drawSample("near"));
  await ws.run("open_form", { form_id: "disaster" });
  await ws.run(...fill(SAMPLE));
  await ws.run("write_attachment", { doc: "new", title: "피해 경위서", blocks: REPORT });
  ws.select("서식1");
}

/** 말 한마디에 바뀌는 모습. [들리는 말, 도구 호출들, 보여 줄 시간(ms)] */
export const SCENES = [
  ["재 보니까 비닐이 이만큼 찢어졌어요", [fill({ 53: "약 7.2㎡" })], 3600],
  ["이름은 이순자로 바꿔 줘", [fill({ 12: "이순자", 30: "이순자" })], 3800],
  ["사진은 이걸로 바꿔야겠는데?", [["change_photo", { from: "사진 1", to: "사진 2", caption: "찢어진 곳을 가까이서 찍은 사진 (2026. 12. 22. 촬영)" }]], 4200],
];
