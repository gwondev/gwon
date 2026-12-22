import { useEffect, useRef, useState } from "react";
import Icon from "../halmal/Icon";
import Sheet from "../halmal/Sheet";
import { josa } from "./josa";
import { averageFix, fromPyeong, measureLand, toPlane, toPyeong } from "./measure";
import { fromCanvas } from "./photo";

const STAND_MS = 5000;
const n = (v) => Math.round(v).toLocaleString("ko-KR");

/** 모서리를 화면에 맞춰 옮긴다. 북쪽이 위. */
function layout(corners, size, margin) {
  const p = toPlane(corners);
  const xs = p.map((q) => q.x);
  const ys = p.map((q) => q.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = (size - margin * 2) / Math.max(x1 - x0, y1 - y0, 8);
  return { k, points: p.map((q) => ({ x: size / 2 + (q.x - (x0 + x1) / 2) * k, y: size / 2 - (q.y - (y0 + y1) / 2) * k })) };
}

/** 걸은 모양을 그림으로 남긴다. 사진대지에 넣을 수 있다. */
function drawMap(corners, land) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1000;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 1200, 1000);
  const { points, k } = layout(corners, 760, 90);
  const at = points.map((p) => ({ x: p.x + 220, y: p.y + 90 }));
  ctx.beginPath();
  at.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = "#e4eeea";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#1d4a3c";
  ctx.stroke();
  const font = (weight, px) => (ctx.font = `${weight} ${px}px "Pretendard Variable", Pretendard, "Noto Sans KR", sans-serif`);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  at.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 22, 0, 7);
    ctx.fillStyle = "#1d4a3c";
    ctx.fill();
    ctx.fillStyle = "#fff";
    font(700, 24);
    ctx.fillText(i + 1, p.x, p.y + 1);
  });
  ctx.fillStyle = "#14201b";
  font(700, 38);
  ctx.fillText(`약 ${n(land.value)}㎡ (약 ${n(toPyeong(land.value))}평), 오차 ±${n(land.error)}㎡`, 600, 46);
  const bar = [5, 10, 20, 50, 100, 200].findLast((m) => m * k < 260) || 5;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(60, 900);
  ctx.lineTo(60 + bar * k, 900);
  ctx.stroke();
  font(500, 26);
  ctx.textAlign = "left";
  ctx.fillText(`${bar}m`, 60, 870);
  ctx.fillText("북쪽 ↑", 1060, 870);
  font(400, 24);
  corners.forEach((c, i) => ctx.fillText(`${i + 1}. ${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}`, 60 + (i % 3) * 370, 940 + Math.floor(i / 3) * 32));
  return fromCanvas(canvas);
}

export default function LandSheet({ target, onDone, onClose }) {
  const [corners, setCorners] = useState([]);
  const [fix, setFix] = useState(null);
  const [error, setError] = useState("");
  const [standing, setStanding] = useState(0); // 서서 기다린 시간 0~1
  const [known, setKnown] = useState("");
  const [unit, setUnit] = useState("평");
  const fixes = useRef([]);
  const timer = useRef(null);
  const name = target || "논밭";

  useEffect(() => {
    if (!navigator.geolocation) {
      setError("이 기기에서는 위치를 쓸 수 없어요. 아는 넓이를 아래에 적어 주세요.");
      return undefined;
    }
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const f = { lat: coords.latitude, lon: coords.longitude, accuracy: Math.max(coords.accuracy, 1) };
        setError("");
        setFix(f);
        fixes.current.push({ ...f, at: Date.now() });
        if (fixes.current.length > 60) fixes.current.shift();
      },
      (e) => setError(e.code === 1 ? "위치를 허용해야 잴 수 있어요. 브라우저 설정에서 위치를 켜 주세요." : "위치를 찾지 못했어요. 하늘이 트인 곳에서 다시 해 주세요."),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    return () => {
      navigator.geolocation.clearWatch(id);
      clearInterval(timer.current);
    };
  }, []);

  const stand = () => {
    const from = Date.now();
    clearInterval(timer.current);
    setStanding(0.01);
    timer.current = setInterval(() => {
      const t = (Date.now() - from) / STAND_MS;
      if (t < 1) return setStanding(t);
      clearInterval(timer.current);
      setStanding(0);
      const here = fixes.current.filter((f) => f.at >= from); // 걸어오던 때의 위치는 섞지 않는다
      setCorners((list) => [...list, averageFix(here.length ? here : [fixes.current.at(-1)])]);
      navigator.vibrate?.(40);
      return undefined;
    }, 100);
  };

  const land = measureLand(corners);
  const rough = land && land.error > land.value / 2;
  const map = layout(corners.length ? corners : [{ lat: 0, lon: 0 }], 300, 40);

  const finish = async () => {
    const size = `약 ${n(land.value)}㎡(약 ${n(toPyeong(land.value))}평)`;
    const photo = await drawMap(corners, land);
    onDone(`${name} 넓이: ${size}, 오차 ±${n(land.error)}㎡. 모서리 ${corners.length}곳을 걸으며 휴대폰 위치(GPS)로 쟀어요.`, { ...photo, note: `${josa(name, "을")} 걸어서 잰 모양 그림, 넓이 ${size}, 모서리 1 위치 위도 ${corners[0].lat.toFixed(5)} 경도 ${corners[0].lon.toFixed(5)}` });
  };
  const sayKnown = () => {
    const v = Number(known);
    onDone(unit === "평" ? `${name} 넓이는 ${n(v)}평(약 ${n(fromPyeong(v))}㎡)이에요. 재지 않고 알고 있던 넓이예요.` : `${name} 넓이는 ${n(v)}㎡예요. 재지 않고 알고 있던 넓이예요.`);
  };

  return (
    <Sheet ns="il" title="걸으며 넓이 재기" onClose={onClose}>
      <div className="il-sheet__body">
        <h3>{corners.length ? `모서리 ${corners.length}곳을 찍었어요` : `${name} 모서리로 가서 서세요`}</h3>
        <p>{corners.length ? "둘레를 따라 다음 모서리로 걸어가서 또 눌러 주세요." : "모서리마다 멈춰 서서 단추를 누르면 5초 동안 위치를 모아요."}</p>
        <svg className="il-land" viewBox="0 0 300 300" role="img" aria-label={`찍은 모서리 ${corners.length}곳`}>
          {map.points.length > 1 && <polygon points={map.points.map((p) => `${p.x},${p.y}`).join(" ")} />}
          {corners.length > 0 && map.points.map((p, i) => <g key={i}><circle cx={p.x} cy={p.y} r="11" /><text x={p.x} y={p.y + 4}>{i + 1}</text></g>)}
        </svg>
        {land && <output className={`il-land__sum ${rough ? "is-rough" : ""}`}><strong>약 {n(land.value)}㎡</strong> 약 {n(toPyeong(land.value))}평, 오차 ±{n(land.error)}㎡</output>}
        {rough && <p className="il-warn">밭이 작거나 위치가 흔들려서 오차가 커요. 작은 곳은 사진으로 재는 편이 정확해요.</p>}
        {error ? <p className="il-warn" role="alert">{error}</p> : <p className="il-hint" aria-live="polite">{fix ? `지금 위치 오차는 약 ${n(fix.accuracy)}m예요.${fix.accuracy > 15 ? " 하늘이 트인 곳에서 조금 기다려 주세요." : ""}` : "위치를 찾고 있어요…"}</p>}
        <button type="button" className="il-btn il-btn--main il-btn--wide il-stand" disabled={!fix || standing > 0} onClick={stand} style={{ "--t": standing }}>
          <Icon name="land" />{standing > 0 ? "그대로 서 계세요…" : "여기가 모서리예요"}
        </button>
        <div className="il-row">
          <button type="button" className="il-quiet" disabled={!corners.length} onClick={() => setCorners(corners.slice(0, -1))}>마지막 모서리 지우기</button>
          <button type="button" className="il-btn" disabled={!land || rough} onClick={finish}>이 넓이로 적기</button>
        </div>
        <form className="il-known" onSubmit={(e) => { e.preventDefault(); sayKnown(); }}>
          <label className="il-field"><span>넓이를 이미 알고 있으면</span><input type="number" inputMode="decimal" min="1" value={known} onChange={(e) => setKnown(e.target.value)} placeholder="예) 300" /></label>
          <div className="il-seg" role="group" aria-label="단위">
            {["평", "㎡"].map((u) => <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)}>{u}</button>)}
          </div>
          <button type="submit" className="il-btn" disabled={!(Number(known) > 0)}>적기</button>
        </form>
      </div>
    </Sheet>
  );
}
