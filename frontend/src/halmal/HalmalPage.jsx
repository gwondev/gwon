// 「할말」 (gwon.run/halmal): 말 꺼내기 어려운 환불·해지 상황에서 할 말을 만들어 주는 에이전트.
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useAuth } from "../context/AuthContext";
import Icon from "./Icon";
import PlanView from "./PlanView";
import Practice from "./Practice";
import Vault from "./Vault";
import { getStatus, postStream, saveCase, shrinkPhoto } from "./client";
import "./halmal.css";

const STORE_KEY = "halmal_thread";
const MAX_PHOTOS = 2;
const EXAMPLES = [
  ["헬스장 환불", "헬스장 6개월권을 60만 원에 끊고 한 달쯤 다녔는데 이사 때문에 그만두려고 해요. 환불은 안 된다고 하네요."],
  ["반품 거절", "온라인으로 산 옷이 사진이랑 색이 많이 달라요. 5일 전에 받았는데 교환·환불 불가라고 적혀 있어요."],
  ["택배 파손", "어제 받은 택배 안에 접시가 깨져 있었어요. 8만 원짜리인데 택배사는 판매자에게 물어보래요."],
  ["숙소 취소", "다음 주 토요일 펜션을 18만 원에 예약했는데 못 가게 됐어요. 얼마나 돌려받을 수 있을까요?"],
];
const FOLLOW_UPS = [
  ["더 부드럽게", "요구 내용은 그대로 두고 말투만 더 부드럽게 바꿔 주세요."],
  ["더 짧게", "문자를 더 짧게 줄여 주세요."],
];
// 답이 도착하면 화면낭독기에 한 번만 알린다.
const ANNOUNCE = {
  plan: (i) => `할 말이 준비됐어요. ${i.plan.headline}`,
  ask: (i) => `질문이 있어요. ${i.question}`,
  say: (i) => i.text,
};
const REPLY_PREFIX = "상대가 이렇게 답했어요: ";

let nextId = Date.now();
const make = (kind, data) => ({ id: (nextId += 1), kind, ...data });

/** 답을 만들다 끊긴 기록이면, 이어서 할 수 있게 마지막에 재시도 카드를 붙인다. */
function settle(items, message) {
  if (items.at(-1)?.kind !== "work") return items;
  return [...items.map((i) => (i.kind === "work" ? { ...i, live: false } : i)), make("error", { message, again: true })];
}

/** 문자 앱에 다녀오는 사이 탭이 새로 열려도 결과가 남아 있게 탭 안에만 보관한다. */
function restore() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE_KEY));
    if (!saved?.items?.length) return { sessionId: null, items: [] };
    return { sessionId: saved.sessionId, items: settle(saved.items, "화면을 벗어나서 멈췄어요.") };
  } catch {
    return { sessionId: null, items: [] };
  }
}

const readFile = (files) => [...files].filter((f) => f.type.startsWith("image/"));

// ── 입력창 ──────────────────────────────────────────────────────────

function Composer({ value, onChange, photos, onPhotos, onSend, onStop, running, disabled, placeholder, big, inputRef }) {
  const file = useRef(null);
  const [error, setError] = useState("");
  const canSend = !disabled && !running && (value.trim() || photos.length > 0);

  const addPhotos = async (files) => {
    setError("");
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) setError(`사진은 ${MAX_PHOTOS}장까지 올릴 수 있어요.`);
    try {
      const next = await Promise.all(files.slice(0, room).map(shrinkPhoto));
      onPhotos((prev) => [...prev, ...next].slice(0, MAX_PHOTOS));
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <form
      className={`hm-composer ${big ? "hm-composer--big" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSend();
      }}
    >
      {photos.length > 0 && (
        <ul className="hm-photos">
          {photos.map((p, i) => (
            <li key={p.url.slice(-40) + i}>
              <img src={p.url} width="64" height="64" alt={`올린 사진 ${i + 1}`} />
              <button type="button" onClick={() => onPhotos((prev) => prev.filter((x) => x !== p))} aria-label={`사진 ${i + 1} 빼기`}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={inputRef}
        rows={big ? 4 : 1}
        value={value}
        name="story"
        autoComplete="off"
        maxLength={2000}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
            e.preventDefault();
            if (canSend) onSend();
          }
        }}
        onPaste={(e) => {
          const files = readFile(e.clipboardData.files);
          if (files.length) {
            e.preventDefault();
            addPhotos(files);
          }
        }}
        placeholder={placeholder}
        aria-label={big ? "내 상황" : "이어서 말하기"}
      />
      <div className="hm-composer__row">
        <button type="button" className="hm-quiet" onClick={() => file.current.click()} disabled={photos.length >= MAX_PHOTOS} aria-label="사진 올리기">
          <Icon name="photo" />
          {big && "계약서나 대화 사진"}
        </button>
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => {
          addPhotos(readFile(e.target.files));
          e.target.value = "";
        }} />
        {running ? (
          <button type="button" className="hm-round hm-round--send" onClick={onStop} aria-label="멈추기"><Icon name="stop" /></button>
        ) : big ? (
          <button type="submit" className="hm-btn hm-btn--main" disabled={!canSend}>할 말 만들기</button>
        ) : (
          <button type="submit" className="hm-round hm-round--send" disabled={!canSend} aria-label="보내기"><Icon name="send" /></button>
        )}
      </div>
      {error && <p className="hm-warn" role="alert">{error}</p>}
    </form>
  );
}

// ── 첫 화면 ─────────────────────────────────────────────────────────

function Intro({ children }) {
  return (
    <div className="hm-intro">
      <div className="hm-intro__words">
        <h1>말 꺼내기 어려운 환불,<br />할 말을 만들어 드려요</h1>
        <p>상황만 적으면 AI가 규정을 찾고 금액을 계산해서, 보낼 문자와 통화 대본을 써 줘요.</p>
      </div>
      <figure className="hm-demo" aria-label="예시: 머뭇거리던 문자가 근거 있는 문자로 바뀐 모습">
        <p className="hm-demo__before">저기 혹시… 환불 되나요? 안 되면 괜찮아요ㅠㅠ</p>
        <p className="hm-demo__after">
          중도해지 의사를 밝힙니다. 이용한 30일치와 위약금 10%를 뺀 <mark>440,553원을 환불</mark>해 주세요.
        </p>
        <figcaption>60만 원짜리 6개월 회원권을 30일 쓰고 해지할 때</figcaption>
      </figure>
      {children}
    </div>
  );
}

// ── 대화 조각 ───────────────────────────────────────────────────────

const STEP_ICON = { rules: "book", calc: "sum", photo: "photo", check: "redo" };

function Work({ item }) {
  const { entries, live, writing } = item;
  const list = (
    <ul className="hm-work__list">
      {entries.map((e, i) =>
        e.note ? (
          <li key={i} className="hm-work__note">{e.note}</li>
        ) : (
          <li key={i}>
            <Icon name={STEP_ICON[e.kind]} size={18} />
            <div>
              {e.label}
              {e.items.length > 0 && <ul>{e.items.map((t) => <li key={t}>{t}</li>)}</ul>}
            </div>
          </li>
        ),
      )}
    </ul>
  );
  if (live) {
    const now = writing ? "보낼 문자와 대본을 쓰고 있어요" : entries.length ? "다음에 확인할 것을 정하고 있어요" : "상황을 읽고 있어요";
    return (
      <div className="hm-work is-live">
        {list}
        <p className="hm-work__now" role="status">{now}</p>
      </div>
    );
  }
  if (!entries.some((e) => !e.note)) return null;
  return (
    <details className="hm-work">
      <summary>확인한 과정 보기<Icon name="chevron" size={18} /></summary>
      {list}
    </details>
  );
}

function Ask({ item, onAnswer, active }) {
  const [value, setValue] = useState("");
  const isMoney = item.ask === "money";
  const digits = value.replace(/\D/g, "").slice(0, 10);
  const answer = isMoney ? digits && `${Number(digits).toLocaleString("ko-KR")}원` : value.trim();

  return (
    <section className="hm-ask">
      <h2>{item.question}</h2>
      {item.reason && <p>{item.reason}</p>}
      {active && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (answer) onAnswer(answer);
          }}
        >
          {item.options.length > 0 ? (
            <div className="hm-options">
              {item.options.map((o) => <button key={o} type="button" className="hm-btn" onClick={() => onAnswer(o)}>{o}</button>)}
            </div>
          ) : (
            <div className="hm-ask__row">
              <input
                type={item.ask === "date" ? "date" : "text"}
                inputMode={isMoney ? "numeric" : undefined}
                value={isMoney ? (digits ? Number(digits).toLocaleString("ko-KR") : "") : value}
                onChange={(e) => setValue(e.target.value)}
                aria-label={item.question}
                name="answer"
                autoComplete="off"
                enterKeyHint="send"
              />
              {isMoney && <span aria-hidden="true">원</span>}
              <button type="submit" className="hm-btn hm-btn--main" disabled={!answer}>답하기</button>
            </div>
          )}
          <button type="button" className="hm-link" onClick={() => onAnswer("잘 모르겠어요")}>잘 모르겠어요</button>
        </form>
      )}
    </section>
  );
}

// ── 페이지 ──────────────────────────────────────────────────────────

export default function HalmalPage() {
  const { token } = useAuth();
  const [first] = useState(restore);
  const [items, setItems] = useState(first.items);
  const [sessionId, setSessionId] = useState(first.sessionId);
  const [draft, setDraft] = useState("");
  const [photos, setPhotos] = useState([]);
  const [running, setRunning] = useState(false);
  const [ready, setReady] = useState(true);
  const [sheet, setSheet] = useState(null); // "practice" | "vault"
  const [saves, setSaves] = useState({}); // plan 항목 id → 저장 상태
  const [toast, setToast] = useState(null); // { text, undo? }
  const abort = useRef(null);
  const input = useRef(null);
  const last = useRef(null);
  const toastHidden = { opacity: 0, y: useReducedMotion() ? 0 : 16 };
  const started = items.length > 0;
  const lastPlan = items.findLast((i) => i.kind === "plan");
  const tail = items.at(-1);

  // 이 페이지만 밝은 화면으로 바꾸고, 나갈 때 되돌린다.
  useEffect(() => {
    const root = document.documentElement;
    const theme = document.querySelector('meta[name="theme-color"]');
    const before = { title: document.title, theme: theme?.content };
    root.classList.add("hm-on");
    document.title = "할말 | 환불·해지, 할 말을 만들어 드려요";
    theme?.setAttribute("content", "#ffffff");
    getStatus().then((s) => setReady(s.ready)).catch(() => setReady(false));
    return () => {
      root.classList.remove("hm-on");
      document.title = before.title;
      if (before.theme) theme.setAttribute("content", before.theme);
      abort.current?.abort();
    };
  }, []);

  useEffect(() => {
    try {
      if (items.length) sessionStorage.setItem(STORE_KEY, JSON.stringify({ sessionId, items }));
      else sessionStorage.removeItem(STORE_KEY);
    } catch {
      /* 저장 공간이 없으면 새로고침 복원만 안 된다 */
    }
  }, [items, sessionId]);

  const tailId = tail?.id;
  useEffect(() => {
    if (!tailId) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    last.current?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
  }, [tailId]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), toast.undo ? 7000 : 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const run = async (body, echo) => {
    const work = make("work", { entries: [], live: true, writing: false });
    const patch = (fn) => setItems((list) => list.map((i) => (i.id === work.id ? fn(i) : i)));
    const addEntry = (entry) => patch((i) => ({ ...i, entries: [...i.entries, entry] }));
    setItems((list) => [...list.filter((i) => i.kind !== "error"), ...(echo ? [echo] : []), work]);
    setRunning(true);
    const controller = new AbortController();
    abort.current = controller;

    const after = [];
    try {
      await postStream("/run", body, {
        token,
        signal: controller.signal,
        on: (event, data) => {
          if (event === "session") setSessionId(data.id);
          else if (event === "note") addEntry({ note: data.text });
          else if (event === "step") addEntry(data);
          else if (event === "writing") patch((i) => ({ ...i, writing: true }));
          else if (event === "plan") after.push(make("plan", { plan: data }));
          else if (event === "ask") after.push(make("ask", { ...data, ask: data.kind, kind: "ask" }));
          else if (event === "say") after.push(make("say", { text: data.text }));
        },
      });
    } catch (err) {
      const stopped = err.name === "AbortError";
      // 409: 앞 요청이 서버에서 아직 정리 중, 410: 세션 만료
      after.push(make("error", { message: stopped ? "멈췄어요." : err.message, again: err.status !== 410, status: err.status }));
    }
    // 그 사이 '새로 시작'을 눌렀으면 새 화면에 아무것도 남기지 않는다.
    setItems((list) =>
      list.some((i) => i.id === work.id) ? [...list.map((i) => (i.id === work.id ? { ...i, live: false } : i)), ...after] : list,
    );
    if (abort.current === controller) setRunning(false);
  };

  const send = (text = draft, pics = photos) => {
    if (running) return;
    const clean = text.trim();
    setDraft("");
    setPhotos([]);
    run(
      { sessionId, text: clean, images: pics.map(({ media_type, data }) => ({ media_type, data })) },
      make("me", { text: clean, photos: pics.length }),
    );
  };

  const reset = () => {
    abort.current?.abort();
    abort.current = null;
    setRunning(false);
    setItems([]);
    setSessionId(null);
    setDraft("");
    setPhotos([]);
    window.scrollTo(0, 0);
    if (items.some((i) => i.kind === "plan" || i.kind === "ask")) {
      setToast({
        text: "새로 시작했어요.",
        undo: () => {
          abort.current?.abort();
          abort.current = null;
          setRunning(false);
          setItems(settle(items, "새로 시작하느라 멈췄어요."));
          setSessionId(sessionId);
          setToast(null);
        },
      });
    }
  };

  // 서버가 말을 받기 전에 실패했으면(세션 없음, 한도 초과 등) 같은 말을 다시 보내고, 받은 뒤면 이어서 돌린다.
  const retry = (item) => {
    const mine = items.findLast((i) => i.kind === "me");
    if (sessionId && ![400, 409, 429, 503].includes(item.status)) return run({ sessionId, retry: true });
    setItems((list) => list.filter((i) => i.id !== mine?.id && i.id !== item.id));
    setDraft(mine?.text || "");
    input.current?.focus();
    return undefined;
  };

  const save = async (item) => {
    if (!token) return setSheet("vault");
    setSaves((s) => ({ ...s, [item.id]: "saving" }));
    try {
      await saveCase(sessionId, token);
      setSaves((s) => ({ ...s, [item.id]: "saved" }));
    } catch (e) {
      setSaves((s) => ({ ...s, [item.id]: "idle" }));
      setToast({ text: e.message });
    }
    return undefined;
  };

  const composer = (
    <Composer
      big={!started}
      inputRef={input}
      value={draft}
      onChange={setDraft}
      photos={photos}
      onPhotos={setPhotos}
      onSend={() => send()}
      onStop={() => abort.current?.abort()}
      running={running}
      disabled={!ready}
      placeholder={!started ? "예) 헬스장 6개월권을 끊었는데 환불이 안 된대요…" : tail?.kind === "ask" ? "직접 답해도 돼요…" : "상대의 답장이나 고치고 싶은 점…"}
    />
  );

  return (
    <div className="hm">
      <header className="hm-top">
        <div>
          <button type="button" className="hm-logo" onClick={reset} aria-label="할말 처음으로"><mark translate="no">할말</mark></button>
          <nav>
            {started && <button type="button" className="hm-quiet" onClick={reset}>새로 시작</button>}
            <button type="button" className="hm-quiet" onClick={() => setSheet("vault")}><Icon name="box" size={18} />보관함</button>
          </nav>
        </div>
      </header>

      <p className="hm-sr" role="status">{!running && ANNOUNCE[tail?.kind]?.(tail)}</p>

      <main className={started ? "hm-thread" : ""}>
        {started && <h1 className="hm-sr">할말</h1>}
        {!ready && <p className="hm-warn hm-notready" role="status">지금은 AI 연결을 준비하고 있어요. 잠시 뒤에 다시 와 주세요.</p>}

        {!started && (
          <Intro>
            {composer}
            <div className="hm-examples">
              <p>이런 상황이면 눌러서 시작하세요</p>
              <div>
                {EXAMPLES.map(([label, text]) => (
                  <button key={label} type="button" className="hm-chip" onClick={() => {
                    setDraft(text);
                    input.current?.focus();
                  }}>{label}</button>
                ))}
              </div>
            </div>
          </Intro>
        )}

        {items.map((item) => (
          <div key={item.id} ref={item.id === tailId ? last : null} className={`hm-item hm-item--${item.kind}`}>
            {item.kind === "me" && (
              <p className="hm-me">
                {item.text}
                {item.photos > 0 && <span><Icon name="photo" size={16} />사진 {item.photos}장</span>}
              </p>
            )}
            {item.kind === "work" && <Work item={item} />}
            {item.kind === "ask" && <Ask item={item} active={item.id === tailId && !running} onAnswer={(a) => send(a, [])} />}
            {item.kind === "say" && <p className="hm-plain">{item.text}</p>}
            {item.kind === "plan" && (
              <PlanView
                plan={item.plan}
                onPractice={item === lastPlan ? () => setSheet("practice") : undefined}
                onSave={item === lastPlan ? () => save(item) : undefined}
                saveState={saves[item.id] || "idle"}
              />
            )}
            {item.kind === "error" && (
              <div className="hm-error" role="alert">
                <p>{item.message}</p>
                {item.again ? (
                  <button type="button" className="hm-btn" onClick={() => retry(item)}><Icon name="redo" size={18} />다시 시도</button>
                ) : (
                  <button type="button" className="hm-btn" onClick={reset}>처음부터 시작</button>
                )}
              </div>
            )}
          </div>
        ))}

        {tail?.kind === "plan" && !running && (
          <div className="hm-examples">
            <p>이어서 부탁할 수 있어요</p>
            <div>
              <button type="button" className="hm-chip" onClick={() => {
                setDraft(REPLY_PREFIX);
                input.current?.focus();
              }}>상대가 답장했어요</button>
              {FOLLOW_UPS.map(([label, text]) => <button key={label} type="button" className="hm-chip" onClick={() => send(text, [])}>{label}</button>)}
            </div>
          </div>
        )}
      </main>

      {started ? (
        <div className="hm-dock">{composer}</div>
      ) : (
        <footer className="hm-foot">
          <p>AI가 만든 초안이에요. 법률 자문이 아니니, 보내기 전에 계약서와 근거를 한 번 확인해 주세요.</p>
          <p>적은 내용과 사진은 답을 만들려고 Anthropic의 Claude로 보내요. 이 서버에는 보관함에 저장한 것만 남아요. 이름, 전화번호, 계좌번호는 적지 마세요.</p>
        </footer>
      )}

      <AnimatePresence>
        {sheet === "practice" && lastPlan && (
          <Practice key="practice" sessionId={sessionId} plan={lastPlan.plan} token={token} onClose={() => setSheet(null)} />
        )}
        {sheet === "vault" && <Vault key="vault" onClose={() => setSheet(null)} />}
        {toast && (
          <motion.div key="toast" className={`hm-toast ${started ? "" : "hm-toast--low"}`} role="status" initial={toastHidden} animate={{ opacity: 1, y: 0 }} exit={toastHidden} transition={{ type: "spring", bounce: 0, duration: 0.35 }}>
            {toast.text}
            {toast.undo && <button type="button" onClick={toast.undo}>되돌리기</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
