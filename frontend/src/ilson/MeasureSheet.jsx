import { useEffect, useRef, useState } from "react";
import Icon from "../halmal/Icon";
import Sheet from "../halmal/Sheet";
import { postStream } from "../lib/post-stream";
import { josa } from "./josa";
import { farthest, isRough, measurePhoto, REFERENCES, sizeText } from "./measure";
import { fromCanvas, readPhoto, toBase64 } from "./photo";

const CORNERS = ["왼쪽 위", "오른쪽 위", "오른쪽 아래", "왼쪽 아래"];
const PEN = "#1b44c8";
const MARK = "#e8432a";
const LOUPE = 116;

const box = (w, h, x, y, bw, bh) => [[x, y], [x + bw, y], [x + bw, y + bh], [x, y + bh]].map(([a, b]) => ({ x: a * w, y: b * h }));

/** 잰 자리를 사진에 그려 넣는다. 담당자가 어떻게 쟀는지 볼 수 있는 증거가 된다. */
async function drawEvidence(photo, corners, points, shape, label, reference) {
  const image = await createImageBitmap(new Blob([photo.bytes], { type: "image/jpeg" }));
  const canvas = document.createElement("canvas");
  canvas.width = photo.width;
  canvas.height = photo.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const unit = Math.max(photo.width, photo.height) / 400;
  const trace = (pts, close, color) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (close) ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = unit * 3;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = unit * 1.6;
    ctx.stroke();
  };
  trace(corners, true, PEN);
  trace(points, shape === "area", MARK);
  const tag = (text, x, y, color) => {
    ctx.font = `700 ${unit * 11}px "Pretendard Variable", Pretendard, "Noto Sans KR", sans-serif`;
    const w = ctx.measureText(text).width + unit * 10;
    const h = unit * 17;
    const left = Math.min(Math.max(x - w / 2, unit * 2), photo.width - w - unit * 2);
    const top = Math.min(Math.max(y - h / 2, unit * 2), photo.height - h - unit * 2);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(left, top, w, h, unit * 4);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, left + unit * 5, top + h / 2 + unit * 0.5);
  };
  const mean = (pts, k) => pts.reduce((n, p) => n + p[k], 0) / pts.length;
  tag(REFERENCES[reference].name, mean(corners, "x"), Math.max(...corners.map((p) => p.y)) + unit * 11, PEN);
  tag(label, mean(points, "x"), shape === "area" ? mean(points, "y") : mean(points, "y") - unit * 14, MARK);
  return fromCanvas(canvas, { taken: photo.taken, place: photo.place });
}

function Marker({ photo, corners, points, shape, onChange }) {
  const svg = useRef(null);
  const grab = useRef(null);
  const [near, setNear] = useState(null); // 잡은 점
  const [scale, setScale] = useState(1); // 화면 px 하나가 사진 px 몇 개인지

  useEffect(() => {
    const watch = new ResizeObserver(([e]) => e.contentRect.width && setScale(photo.width / e.contentRect.width));
    watch.observe(svg.current);
    return () => watch.disconnect();
  }, [photo.width]);

  const all = [...corners.map((p, i) => ({ ...p, set: "corners", i })), ...points.map((p, i) => ({ ...p, set: "points", i }))];
  const inside = (p) => ({ x: Math.min(photo.width, Math.max(0, p.x)), y: Math.min(photo.height, Math.max(0, p.y)) });
  const write = (set, i, p) => onChange(set, (set === "corners" ? corners : points).map((old, k) => (k === i ? { ...inside(p), placed: true } : old)));
  const toPhoto = (e) => {
    const r = svg.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) * scale, y: (e.clientY - r.top) * scale };
  };

  const down = (e) => {
    const at = toPhoto(e);
    const close = all.map((p) => ({ p, d: Math.hypot(p.x - at.x, p.y - at.y) })).sort((a, b) => a.d - b.d)[0];
    svg.current.setPointerCapture(e.pointerId);
    if (close && close.d < 34 * scale) {
      // 손끝이 점을 가리지 않게, 잡은 자리와 점 사이의 거리를 지킨다.
      grab.current = { set: close.p.set, i: close.p.i, dx: close.p.x - at.x, dy: close.p.y - at.y };
    } else if (shape === "area" || points.length < 2) {
      onChange("points", [...points, { ...inside(at), placed: true }]);
      grab.current = { set: "points", i: points.length, dx: 0, dy: 0 };
    } else return;
    setNear({ set: grab.current.set, i: grab.current.i });
  };
  const move = (e) => {
    const g = grab.current;
    if (!g) return;
    const at = toPhoto(e);
    write(g.set, g.i, { x: at.x + g.dx, y: at.y + g.dy });
  };
  const up = () => {
    grab.current = null;
    setNear(null);
  };
  const nudge = (e, p) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const k = e.shiftKey ? 10 : 1;
    write(p.set, p.i, { x: p.x + step[0] * k, y: p.y + step[1] * k });
  };

  const held = near && (near.set === "corners" ? corners : points)[near.i];
  const line = (pts) => pts.map((p) => `${p.x},${p.y}`).join(" ");
  const loupe = LOUPE * scale;
  const left = held && held.x > photo.width / 2;
  return (
    <div className="il-marker" style={{ aspectRatio: `${photo.width} / ${photo.height}`, "--ratio": photo.width / photo.height }}>
      <img src={photo.url} alt="잴 사진" draggable="false" />
      <svg ref={svg} viewBox={`0 0 ${photo.width} ${photo.height}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          <polygon points={line(corners)} stroke="#fff" strokeWidth={4 * scale} />
          <polygon points={line(corners)} stroke={PEN} strokeWidth={2 * scale} fill={`${PEN}22`} />
          {shape === "area" ? (
            <polygon points={line(points)} stroke={MARK} strokeWidth={2.5 * scale} fill={`${MARK}2e`} />
          ) : (
            <>
              <polyline points={line(points)} stroke="#fff" strokeWidth={5 * scale} />
              <polyline points={line(points)} stroke={MARK} strokeWidth={3 * scale} />
            </>
          )}
        </g>
        {all.map((p) => (
          <circle
            key={`${p.set}${p.i}`}
            cx={p.x}
            cy={p.y}
            r={7 * scale}
            fill={p.set === "corners" ? PEN : MARK}
            stroke="#fff"
            strokeWidth={2 * scale}
            tabIndex={0}
            role="button"
            aria-label={`${p.set === "corners" ? `기준 물건 ${CORNERS[p.i]}` : `잴 곳 ${p.i + 1}번`} 점. 화살표 키로 옮겨요`}
            onKeyDown={(e) => nudge(e, p)}
          />
        ))}
        {held && (
          <g transform={`translate(${left ? 8 * scale : photo.width - loupe - 8 * scale} ${8 * scale})`} pointerEvents="none">
            <clipPath id="il-loupe"><circle cx={loupe / 2} cy={loupe / 2} r={loupe / 2} /></clipPath>
            <g clipPath="url(#il-loupe)">
              <rect width={loupe} height={loupe} fill="#111" />
              <image href={photo.url} width={photo.width} height={photo.height} transform={`translate(${loupe / 2} ${loupe / 2}) scale(3) translate(${-held.x} ${-held.y})`} />
            </g>
            <circle cx={loupe / 2} cy={loupe / 2} r={loupe / 2} fill="none" stroke="#fff" strokeWidth={3 * scale} />
            <path d={`M${loupe / 2 - 14 * scale} ${loupe / 2}h${28 * scale}M${loupe / 2} ${loupe / 2 - 14 * scale}v${28 * scale}`} stroke={near.set === "corners" ? PEN : MARK} strokeWidth={1.5 * scale} />
          </g>
        )}
      </svg>
    </div>
  );
}

export default function MeasureSheet({ target, ready, token, onDone, onClose }) {
  const [what, setWhat] = useState(target || "");
  const [reference, setReference] = useState("a4");
  const [photo, setPhoto] = useState(null);
  const [corners, setCorners] = useState([]);
  const [points, setPoints] = useState([]);
  const [shape, setShape] = useState("length");
  const [outline, setOutline] = useState([]); // 길이로 바꿨다가 넓이로 돌아올 때 되살릴 둘레
  const [note, setNote] = useState("");
  const [finding, setFinding] = useState(false);
  const picker = useRef(null);
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);

  const find = async (p, ref) => {
    setFinding(true);
    setNote("");
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    try {
      await postStream("/ilson/locate", { image: { media_type: "image/jpeg", data: toBase64(p.bytes) }, reference: REFERENCES[ref].name, target: what || "피해 부분" }, {
        token,
        signal: controller.signal,
        on(event, data) {
          if (event !== "points") return;
          const real = (q) => ({ x: (q.x / 1000) * p.width, y: (q.y / 1000) * p.height, placed: true });
          if (data.reference.length === 4) setCorners(data.reference.map(real));
          if (data.target.length >= (data.shape === "area" ? 3 : 2)) {
            setShape(data.shape);
            setPoints(data.shape === "area" ? data.target.map(real) : farthest(data.target.map(real)));
          }
          setNote(data.advice || (data.found_reference ? "" : `${josa(REFERENCES[ref].name, "을")} 찾지 못했어요.`));
        },
      });
    } catch (err) {
      if (err.name !== "AbortError") setNote("자동으로 찾지 못했어요.");
    } finally {
      if (abort.current === controller) setFinding(false);
    }
  };

  const choose = async (file) => {
    if (!file) return;
    try {
      const p = await readPhoto(file);
      const [long, short] = REFERENCES[reference].size;
      const h = ((0.24 * p.width) / p.height) * (short / long);
      setPhoto(p);
      setShape("length");
      setOutline([]);
      setCorners(box(p.width, p.height, 0.1, 0.72 - h / 2, 0.24, h));
      setPoints([{ x: p.width * 0.3, y: p.height * 0.4 }, { x: p.width * 0.75, y: p.height * 0.4 }]);
      setNote("");
      if (ready) find(p, reference);
    } catch (err) {
      setNote(err.message);
    }
  };

  const turnTo = (next) => {
    if (next === shape) return;
    setShape(next);
    if (next === "length") {
      setOutline(points);
      if (points.length > 2) setPoints(farthest(points));
    } else if (outline.length > 2) setPoints(outline);
  };

  const change = (set, list) => {
    abort.current?.abort(); // 사람이 손대면 AI 가 짚은 점으로 덮지 않는다
    setFinding(false);
    (set === "corners" ? setCorners : setPoints)(list);
  };

  // 처음 놓인 점은 임시 자리다. AI 가 짚거나 사람이 옮긴 점만으로 잰다.
  const cornersLeft = corners.filter((p) => !p.placed).length;
  const pointsLeft = points.filter((p) => !p.placed).length;
  const placed = !cornersLeft && !pointsLeft;
  const result = photo && placed && measurePhoto({ photo, corners, points, reference, shape });
  const shown = result && sizeText(result, shape);
  const rough = result && isRough(result);
  // 넓이를 잴 때도 서류에는 가장 긴 쪽 길이를 함께 적는 일이 많다.
  const long = result && shape === "area" && measurePhoto({ photo, corners, points: farthest(points), reference, shape: "length" });
  const longest = long && !isRough(long) && sizeText(long, "length");

  let guide = note;
  if (rough) guide = "오차가 너무 커요. 기준 물건을 더 가까이 두거나 더 큰 것으로 다시 찍어 주세요.";
  else if (cornersLeft) guide = `${note} 파란 점을 ${REFERENCES[reference].name} 네 모서리로 옮겨 주세요. ${cornersLeft}개 남았어요.`;
  else if (shape === "area" && points.length < 3) guide = "가장자리를 따라 눌러 점을 더 찍어 주세요.";
  else if (pointsLeft) guide = shape === "area" ? "빨간 점을 피해 가장자리로 옮겨 주세요." : "빨간 점을 잴 곳의 양 끝으로 옮겨 주세요.";
  else guide = note || "점이 조금 어긋났으면 끌어서 맞춰 주세요.";

  const finish = async () => {
    const name = what.trim() || "피해 부분";
    const word = shape === "area" ? "넓이" : "길이";
    const text = `${name} ${word}: ${shown.main} (오차 ${shown.range})${longest ? `, 가장 긴 쪽 ${longest.main} (오차 ${longest.range})` : ""}. 옆에 둔 ${josa(REFERENCES[reference].name, "과")} 견줘 사진으로 쟀어요.`;
    const marked = await drawEvidence(photo, corners, points, shape, shown.main, reference);
    onDone(text, { ...marked, note: [`${name} ${word} ${shown.main}, ${josa(REFERENCES[reference].name, "과")} 견줘 잰 표시가 있는 사진`, photo.note].filter(Boolean).join(", ") });
  };

  return (
    <Sheet ns="il" title="사진으로 크기 재기" onClose={onClose}>
      <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { choose(e.target.files[0]); e.target.value = ""; }} />
      {!photo ? (
        <div className="il-sheet__body">
          <svg className="il-how" viewBox="0 0 320 150" role="img" aria-label="찢어진 곳 바로 옆에 A4 종이를 붙이고 찍는 그림">
            <rect x="1" y="1" width="318" height="148" rx="16" fill="#e7efec" />
            <path d="M24 128V74c0-34 26-54 62-54h148c36 0 62 20 62 54v54" fill="#fff" stroke="#9db4aa" strokeWidth="3" />
            <path d="M86 20v108M136 20v108M186 20v108M236 20v108" stroke="#c4d3cc" strokeWidth="2" />
            <path d="M100 58l20 6 14-9 24 12 20-7 26 12-24 9-22-5-18 10-20-12-22 2z" fill="#40584e" />
            <path d="M100 48h104M100 43v10M204 43v10" stroke={MARK} strokeWidth="3" strokeLinecap="round" />
            <path d="M212 88h30v42h-30z" fill="#fff" stroke={PEN} strokeWidth="3" />
            <text x="227" y="114" textAnchor="middle" fontSize="13" fontWeight="700" fill={PEN}>A4</text>
          </svg>
          <h3>기준 물건을 피해 옆에 붙이고 정면에서 찍으세요</h3>
          <p>크기를 아는 물건과 견줘서 재요. 피해와 같은 면에 딱 붙이고, 둘 다 다 보이게 찍어 주세요.</p>
          <label className="il-field">
            <span>무엇을 잴까요?</span>
            <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="예) 찢어진 비닐, 포트홀" maxLength={40} />
          </label>
          <fieldset className="il-choice">
            <legend>기준 물건</legend>
            {Object.entries(REFERENCES).map(([id, r]) => (
              <label key={id}><input type="radio" name="reference" checked={reference === id} onChange={() => setReference(id)} />{r.name}</label>
            ))}
          </fieldset>
          <p className="il-hint">30cm가 넘는 곳은 A4 종이로 재야 덜 틀려요.</p>
          {note && <p className="il-warn" role="alert">{note}</p>}
          <button type="button" className="il-btn il-btn--main il-btn--wide" onClick={() => picker.current.click()}><Icon name="photo" />사진 찍기</button>
        </div>
      ) : (
        <>
          <div className="il-sheet__body il-sheet__body--photo">
            <Marker photo={photo} corners={corners} points={points} shape={shape} onChange={change} />
          </div>
          <footer className="il-measure">
            <div className="il-measure__row">
              <output className={rough ? "is-rough" : ""}>
                {finding ? "재 볼 곳을 찾고 있어요…" : shown ? <><strong>{shown.main}</strong> 오차 {shown.range}{longest && <small>가장 긴 쪽 {longest.main}</small>}</> : placed && (shape === "length" || points.length > 2) ? "점이 겹쳤어요. 모서리에 하나씩 놓아 주세요." : "점을 맞추면 크기가 나와요"}
              </output>
              <div className="il-seg" role="group" aria-label="무엇을 잴지">
                <button type="button" aria-pressed={shape === "length"} onClick={() => turnTo("length")}>길이</button>
                <button type="button" aria-pressed={shape === "area"} onClick={() => turnTo("area")}>넓이</button>
              </div>
            </div>
            <p aria-live="polite">{finding ? "" : guide.trim()}</p>
            <div className="il-measure__row">
              <button type="button" className="il-quiet" onClick={() => picker.current.click()}>다시 찍기</button>
              {shape === "area" && <button type="button" className="il-quiet" disabled={points.length < 1} onClick={() => change("points", points.slice(0, -1))}>점 지우기</button>}
              <button type="button" className="il-btn il-btn--main" disabled={!shown || rough || finding} onClick={finish}>이 크기로 적기</button>
            </div>
          </footer>
        </>
      )}
    </Sheet>
  );
}
