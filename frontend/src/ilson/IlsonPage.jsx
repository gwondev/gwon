import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useAuth } from "../context/AuthContext";
import Icon from "../halmal/Icon";
import Sheet from "../halmal/Sheet";
import { api } from "../lib/api";
import { postStream } from "../lib/post-stream";
import { canSpeak, hush, speak } from "../lib/speech";
import { KITS } from "./catalog";
import { openSample, SCENES } from "./demo";
import { engine, loadEngine } from "./engine";
import FindSheet from "./FindSheet";
import { createHelper } from "./helper";
import LandSheet from "./LandSheet";
import MeasureSheet from "./MeasureSheet";
import Paper from "./Paper";
import { clearWork, loadWork, saveWork } from "./store";
import SubmitSheet from "./SubmitSheet";
import { Ask, Composer, Log } from "./Talk";
import { createWorkspace } from "./workspace";
import "./ilson.css";

const POSTER = "/ilson/example.webp";

async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("서식을 내려받지 못했어요.");
  return new Uint8Array(await res.arrayBuffer());
}
const useStore = (store) => useSyncExternalStore(store.subscribe, store.get);

// ── 첫 화면 ─────────────────────────────────────────────────────────

function Example({ ready }) {
  const [ws] = useState(() => createWorkspace({ engine, fetchBytes }));
  const state = useStore(ws);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [scene, setScene] = useState(0);
  const paper = useRef(null);

  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    openSample(ws).then(() => alive && setOpen(true)).catch((err) => console.error("[ilson] 예시", err));
    return () => {
      alive = false;
      ws.reset();
      setOpen(false);
    };
  }, [ready, ws]);

  // 장면마다: 말풍선이 먼저 뜨고, 문서가 바뀌고, 잠깐 읽을 시간을 준다.
  useEffect(() => {
    if (!open || !playing) return undefined;
    const timers = [];
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    if (scene === SCENES.length) {
      ws.select("서식1");
      setPlaying(false);
      return undefined;
    }
    const [, calls, ms] = SCENES[scene];
    later(scene ? 900 : 1500, async () => {
      for (const [name, input] of calls) await ws.run(name, input);
    });
    later(ms, () => setScene(scene + 1));
    return () => timers.forEach(clearTimeout);
  }, [open, playing, scene, ws]);

  const toggle = async () => {
    if (scene < SCENES.length) return setPlaying(!playing);
    ws.reset();
    await openSample(ws);
    setScene(0);
    setPlaying(true);
    return undefined;
  };

  return (
    <Paper ref={paper} ws={ws} state={state} ready={open} poster={POSTER} readOnly inset={76}>
      <div className="il-example">
        <AnimatePresence mode="popLayout" initial={false}>
          {open && playing && SCENES[scene] && (
            <motion.p key={scene} className="il-saying" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.15 } }} transition={{ type: "spring", bounce: 0, duration: 0.4 }}>
              {SCENES[scene][0]}
            </motion.p>
          )}
        </AnimatePresence>
        <div className="il-example__bar">
          <span>예시 서류예요</span>
          {open && <button type="button" onClick={toggle}><Icon name={playing ? "pause" : "play"} size={16} />{playing ? "멈추기" : scene === SCENES.length ? "다시 보기" : "이어 보기"}</button>}
        </div>
      </div>
    </Paper>
  );
}

function Home({ onKit, onFind, opening }) {
  return (
    <div className="il-home">
      <h1>입증하기 어려운 피해, 재는 것부터 신고서까지</h1>
      <p>찢어진 비닐, 멧돼지가 헤집은 밭, 도로 구멍. 휴대폰으로 크기를 재고 말로 설명하면 관공서가 받는 한글 서식에 바로 적어 드려요.</p>
      <ul className="il-kits">
        {Object.entries(KITS).map(([id, k]) => (
          <li key={id}>
            <button type="button" onClick={() => onKit(id)} disabled={Boolean(opening)}>
              <span><strong>{k.situation}</strong>{k.name}, {k.deadline.days ? `${k.deadline.days}일 안에 내야 해요` : "3년 안에 내야 해요"}</span>
              {opening === id ? <i className="il-spin" aria-label="여는 중" /> : <Icon name="arrow" size={18} />}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="il-quiet" onClick={onFind}><Icon name="search" size={18} />다른 서식 찾기, 내 한글 파일 열기</button>
      <footer>
        <p>서식 출처는 법제처 국가법령정보센터예요. 나랏일손은 개인이 만든 서비스이고 정부 누리집이 아니에요.</p>
        <p>적은 말과 사진은 서류를 쓰는 데만 쓰고 AI(Anthropic Claude)로 보내요. 완성한 서류는 이 기기에만 저장돼요.</p>
      </footer>
    </div>
  );
}

// ── 칸 하나 고치기 ──────────────────────────────────────────────────

function SlotEditor({ doc, slot, onSave, onClose }) {
  const [text, setText] = useState(String(doc.values[slot.id] ?? ""));
  const field = useRef(null);
  useEffect(() => {
    field.current.focus({ preventScroll: true });
    field.current.select();
  }, []);
  return (
    <form
      className={`il-editor ${slot.private ? "is-private" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(text);
      }}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <label>
        <span>{slot.name}</span>
        <input ref={field} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" enterKeyHint="done" inputMode={slot.private ? "numeric" : undefined} />
      </label>
      {slot.unit && <em>{slot.unit}</em>}
      <button type="submit" className="il-btn il-btn--main">적기</button>
      <button type="button" className="il-round" onClick={onClose} aria-label="닫기"><Icon name="close" size={18} /></button>
      {slot.private && <p>AI에게 보내지 않고 이 기기에도 저장하지 않아요. 파일을 받기 직전에 적으세요.</p>}
    </form>
  );
}

// ── 페이지 ──────────────────────────────────────────────────────────

export default function IlsonPage() {
  const { token } = useAuth();
  const tokenRef = useRef(token);
  const [ai, setAi] = useState(null); // null 확인 중, true, false
  const [progress, setProgress] = useState(0);
  const [engineState, setEngineState] = useState("loading"); // loading | ready | failed
  const [sheet, setSheet] = useState(null); // { name, target? }
  const [editing, setEditing] = useState(null); // { doc, slot }
  const [opening, setOpening] = useState("");
  const [sound, setSound] = useState(false);
  const [toast, setToast] = useState("");
  const paper = useRef(null);
  const picker = useRef(null);
  const [ws] = useState(() => createWorkspace({ engine, fetchBytes }));
  const [helper] = useState(() => createHelper({
    ws,
    post: (path, body, options) => postStream(path, body, { ...options, token: tokenRef.current }),
    onFinish: () => setSheet({ name: "submit" }),
  }));
  const state = useStore(ws);
  const talk = useStore(helper);
  const started = state.docs.length > 0 || talk.log.length > 0;
  const reduce = useReducedMotion();
  const engineReady = engineState === "ready";

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const load = useCallback(() => {
    setEngineState("loading");
    return loadEngine(setProgress).then(() => setEngineState("ready"), (err) => {
      setEngineState("failed");
      throw err;
    });
  }, []);

  // 이 페이지만 다른 옷을 입히고, 나갈 때 되돌린다.
  useEffect(() => {
    const root = document.documentElement;
    const theme = document.querySelector('meta[name="theme-color"]');
    const viewport = document.querySelector('meta[name="viewport"]');
    const before = { title: document.title, theme: theme.content, viewport: viewport.content };
    root.classList.add("il-on");
    document.title = "나랏일손 | 재고, 찍고, 말하면 피해 신고서가 돼요";
    theme.content = "#1d4a3c";
    viewport.content = `${before.viewport}, interactive-widget=resizes-content`;
    const fitHeight = () => root.style.setProperty("--il-height", `${window.visualViewport?.height ?? window.innerHeight}px`);
    fitHeight();
    window.visualViewport?.addEventListener("resize", fitHeight);
    api("/ilson/status").then((s) => setAi(s.ready)).catch(() => setAi(false));
    return () => {
      root.classList.remove("il-on");
      root.style.removeProperty("--il-height");
      window.visualViewport?.removeEventListener("resize", fitHeight);
      document.title = before.title;
      theme.content = before.theme;
      viewport.content = before.viewport;
      hush();
    };
  }, []);

  // 엔진을 받고, 하던 일이 있으면 이어서 연다.
  useEffect(() => {
    let alive = true;
    load().then(loadWork).then(async (work) => {
      if (!alive || !work?.docs.docs.length || ws.get().docs.length) return;
      work.docs.photos = work.docs.photos.map((p) => ({ ...p, url: URL.createObjectURL(new Blob([p.bytes], { type: "image/jpeg" })) }));
      await ws.restore(work.docs);
      helper.restore(work.talk);
    }).catch((err) => console.error("[ilson] 준비", err));
    return () => {
      alive = false;
    };
  }, [helper, load, ws]);

  useEffect(() => {
    if (!state.docs.length) return undefined;
    const t = setTimeout(() => saveWork({ docs: ws.save(), talk: helper.save() }), 800);
    return () => clearTimeout(t);
  }, [state, talk.log, talk.finish, ws, helper]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const spokenId = useRef(0);
  const tail = talk.log.at(-1);
  useEffect(() => {
    if (!sound || talk.busy) return;
    const text = [tail?.kind === "say" && tail.id !== spokenId.current && tail.text, talk.ask?.question].filter(Boolean).join(" ");
    spokenId.current = tail?.id;
    if (text) speak(text);
  }, [sound, talk.busy, talk.ask, tail]);

  const send = (text, photos = []) => {
    hush();
    setEditing(null);
    helper.send(text, photos.map((p) => ws.addPhoto(p)));
  };

  const startKit = async (id) => {
    setOpening(id);
    try {
      if (!engineReady) await load();
      await ws.openForms(KITS[id].forms, id);
      if (ai) helper.send(KITS[id].situation);
    } catch {
      setToast("서식을 열지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.");
    } finally {
      setOpening("");
    }
  };

  const openFound = async (form) => {
    if (!engineReady) await load();
    await ws.openForms([form]);
    setSheet(null);
  };

  const measured = async (text, photo) => {
    setSheet(null);
    if (ai) return send(text, photo ? [photo] : []);
    // AI 가 없어도 잰 결과는 사진대지로 남긴다.
    if (!photo) return setToast(text);
    if (!engineReady) await load();
    const { id } = ws.addPhoto(photo);
    const old = ws.get().docs.find((d) => d.title === "피해 사진대지");
    await ws.run("write_attachment", { doc: old?.id || "new", title: "피해 사진대지", blocks: [...(old?.blocks || []), { type: "photo", photo: id, caption: text }] });
    return undefined;
  };

  const touchSlot = (doc, slot) => {
    if (slot.kind === "check") {
      setEditing(null);
      ws.setSlot(doc.id, slot.id, doc.values[slot.id] ? "" : "√");
    } else setEditing({ doc: doc.id, id: slot.id, slot });
  };

  const goTo = (docId, slots) => {
    if (!state.docs.some((d) => d.id === docId)) return;
    if (state.active !== docId) ws.select(docId);
    requestAnimationFrame(() => (slots?.length ? paper.current?.goTo(slots) : paper.current?.showAll()));
  };

  const reset = () => {
    setSheet(null);
    setEditing(null);
    hush();
    helper.reset();
    ws.reset();
    clearWork();
  };

  const composer = (
    <Composer
      pickerRef={picker}
      busy={Boolean(talk.busy)}
      disabled={ai === false}
      placeholder={ai === false ? "AI 연결을 준비하고 있어요" : talk.ask ? "답을 말하거나 적어 주세요" : started ? "예) 이름은 이순자로 바꿔 줘" : "무슨 일이 있었는지 말해 주세요"}
      onSend={send}
      onStop={helper.stop}
      onMeasure={() => setSheet({ name: "pick" })}
      onError={setToast}
    />
  );

  return (
    <div className={`il ${started ? "is-working" : ""}`}>
      <header className="il-top">
        <button type="button" className="il-logo" onClick={() => started && setSheet({ name: "reset" })} aria-label="나랏일손 처음으로"><b aria-hidden="true">손</b>나랏일손</button>
        <nav>
          {canSpeak && ai && <button type="button" className="il-round" onClick={() => { hush(); setSound(!sound); }} aria-pressed={sound} aria-label="소리 내어 읽기" title="소리 내어 읽기"><Icon name={sound ? "sound" : "mute"} /></button>}
          {started && <button type="button" className="il-quiet" onClick={() => setSheet({ name: "reset" })}>새로 시작</button>}
          {state.docs.length > 0 && <button type="button" className="il-btn il-btn--main" onClick={() => setSheet({ name: "submit" })}>저장·제출</button>}
        </nav>
      </header>

      <main className="il-main">
        {started && <h1 className="il-sr">피해 서류 쓰기</h1>}
        <section className="il-desk" aria-label="서류">
          {!started ? (
            <Example ready={engineReady} />
          ) : (
            <Paper ref={paper} ws={ws} state={state} ready={engineReady} editing={editing} onSlot={touchSlot} inset={-44}>
              {state.docs.length > 0 && (
                <div className="il-docs">
                  <div role="group" aria-label="서류 고르기">
                    {state.docs.map((d) => <button key={d.id} type="button" aria-pressed={d.id === state.active} onClick={() => { setEditing(null); ws.select(d.id); }}>{d.title}</button>)}
                  </div>
                  <button type="button" className="il-undo" disabled={!state.canUndo || Boolean(talk.busy)} onClick={() => ws.undo()}><Icon name="undo" size={18} />되돌리기</button>
                </div>
              )}
              {!state.docs.length && <p className="il-blank">{engineReady ? "맞는 서식을 찾으면 여기에 펼쳐요" : "종이를 준비하고 있어요"}</p>}
            </Paper>
          )}
          {started && engineState === "loading" && <div className="il-load" role="progressbar" aria-label="문서 엔진 받는 중" aria-valuenow={Math.round(progress * 100)}><i style={{ scale: `${progress} 1` }} /></div>}
          {engineState === "failed" && <p className="il-fail" role="alert">문서 엔진을 받지 못했어요. <button type="button" onClick={() => load().catch(() => {})}>다시 받기</button></p>}
        </section>

        <section className={`il-talk ${editing ? "is-editing" : ""}`} aria-label="일손과 이야기하기">
          {editing ? (
            <SlotEditor
              key={`${editing.doc}-${editing.id}`}
              doc={state.docs.find((d) => d.id === editing.doc)}
              slot={editing.slot}
              onClose={() => setEditing(null)}
              onSave={(v) => { ws.setSlot(editing.doc, editing.id, v); setEditing(null); }}
            />
          ) : null}
          {!started ? (
            <Home onKit={startKit} onFind={() => setSheet({ name: "find" })} opening={opening} />
          ) : (
            <>
              <Log log={talk.log} busy={talk.busy} photos={state.photos} onGo={goTo} onRetry={helper.retry} />
              {!talk.log.length && <p className="il-tip">{ai === false ? "AI 연결을 준비하고 있어요. 그동안 종이의 파란 칸을 눌러 직접 적거나, 아래 ‘재기’로 크기를 잴 수 있어요." : "무엇을 적을지 말해 주세요. 종이의 파란 칸을 눌러 직접 적어도 돼요."}</p>}
              {talk.ask && !talk.busy && <Ask key={talk.ask.question} ask={talk.ask} onAnswer={(t) => send(t)} onPhoto={() => picker.current.click()} onMeasure={(name, target) => setSheet({ name, target })} />}
            </>
          )}
          {composer}
        </section>
      </main>

      <AnimatePresence>
        {sheet?.name === "pick" && (
          <Sheet key="pick" ns="il" tone="low" title="무엇을 잴까요?" onClose={() => setSheet(null)}>
            <ul className="il-sheet__body il-kits">
              <li><button type="button" onClick={() => setSheet({ name: "size" })}><Icon name="ruler" /><span><strong>찢어진 곳, 구멍, 발자국</strong>A4 종이를 옆에 두고 사진으로 재요</span></button></li>
              <li><button type="button" onClick={() => setSheet({ name: "land" })}><Icon name="land" /><span><strong>밭, 논, 과수원</strong>모서리를 걸으며 위치로 재요</span></button></li>
            </ul>
          </Sheet>
        )}
        {sheet?.name === "size" && <MeasureSheet key="size" target={sheet.target} ready={ai} token={token} onDone={measured} onClose={() => setSheet(null)} />}
        {sheet?.name === "land" && <LandSheet key="land" target={sheet.target} onDone={measured} onClose={() => setSheet(null)} />}
        {sheet?.name === "find" && <FindSheet key="find" onOpen={openFound} onClose={() => setSheet(null)} />}
        {sheet?.name === "submit" && engineReady && state.docs.length > 0 && (
          <SubmitSheet key="submit" ws={ws} state={state} finish={talk.finish} onToast={setToast} onClose={() => setSheet(null)} onFill={(d, s) => { setSheet(null); if (state.active !== d.id) ws.select(d.id); setEditing({ doc: d.id, id: s.id, slot: s }); }} />
        )}
        {sheet?.name === "reset" && (
          <Sheet key="reset" ns="il" tone="low" title="새로 시작할까요?" onClose={() => setSheet(null)}>
            <div className="il-sheet__body">
              <p>지금 서류와 대화가 이 기기에서 지워져요. 필요하면 먼저 파일로 받아 두세요.</p>
              <div className="il-row">
                <button type="button" className="il-btn il-btn--stamp" onClick={reset}>지우고 새로 시작</button>
                <button type="button" className="il-btn" onClick={() => setSheet(null)}>계속 쓰기</button>
              </div>
            </div>
          </Sheet>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {toast && <motion.p key={toast} className="il-toast" role="status" initial={{ opacity: 0, y: reduce ? 0 : 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ type: "spring", bounce: 0, duration: 0.35 }}>{toast}</motion.p>}
      </AnimatePresence>
    </div>
  );
}
