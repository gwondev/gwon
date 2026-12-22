import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import Sheet from "./Sheet";
import { postStream, startPractice } from "./client";

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const canSpeak = "speechSynthesis" in window;
const LEVELS = [
  ["normal", "보통 상담원", "처음엔 어렵다고 하지만, 분명히 말하면 들어줘요."],
  ["tough", "까다로운 상담원", "약관과 담당자를 핑계로 계속 미뤄요."],
];
const SCORES = [["demand", "요구를 분명히"], ["evidence", "근거를 대며"], ["calm", "차분하게"]];

function speak(text) {
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ko-KR";
  u.rate = 1.05;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").startsWith("ko"));
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

export default function Practice({ sessionId, plan, token, onClose }) {
  const [stage, setStage] = useState("level"); // level → call → feedback
  const [turns, setTurns] = useState([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sound, setSound] = useState(canSpeak);
  const [listening, setListening] = useState(false);
  const [left, setLeft] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const abort = useRef(null);
  const recognition = useRef(null);
  const soundRef = useRef(sound);
  const end = useRef(null);
  const said = turns.some((t) => t.who === "me");

  useEffect(() => {
    soundRef.current = sound;
    if (!sound && canSpeak) speechSynthesis.cancel();
  }, [sound]);

  useEffect(() => () => {
    abort.current?.abort();
    recognition.current?.abort();
    if (canSpeak) speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [turns, error, busy]);

  const begin = async (level) => {
    setBusy(true);
    setError("");
    try {
      const { greeting } = await startPractice(sessionId, level);
      setTurns([{ who: "staff", text: greeting }]);
      setLeft(null);
      setFeedback(null);
      setStage("call");
      if (soundRef.current) speak(greeting);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const stream = async (path, body, on) => {
    abort.current = new AbortController();
    setBusy(true);
    setError("");
    try {
      await postStream(path, { sessionId, ...body }, { token, signal: abort.current.signal, on });
      return true;
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const say = useCallback(async (raw) => {
    const text = raw.trim();
    if (!text || busy) return;
    recognition.current?.abort();
    if (canSpeak) speechSynthesis.cancel();
    setDraft("");
    setTurns((t) => [...t, { who: "me", text }, { who: "staff", text: "" }]);
    const setReply = (fn) => setTurns((t) => [...t.slice(0, -1), { who: "staff", text: fn(t.at(-1).text) }]);
    const ok = await stream("/practice/say", { text }, (event, data) => {
      if (event === "delta") setReply((prev) => prev + data.text);
      if (event === "turn") {
        setReply(() => data.text);
        setLeft(data.left);
        if (soundRef.current) speak(data.text);
      }
    });
    if (!ok) {
      // 서버도 실패한 말은 기록하지 않으므로, 입력칸으로 돌려놓고 다시 말할 수 있게 한다.
      setTurns((t) => t.slice(0, -2));
      setDraft(text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, sessionId, token]);

  const listen = () => {
    if (listening) return recognition.current?.stop();
    if (canSpeak) speechSynthesis.cancel();
    const r = new Recognition();
    recognition.current = r;
    r.lang = "ko-KR";
    r.interimResults = true;
    r.onresult = (e) => setDraft([...e.results].map((x) => x[0].transcript).join(""));
    r.onerror = (e) => {
      if (e.error === "not-allowed") setError("마이크를 쓸 수 없어요. 브라우저에서 마이크를 허용하거나 글로 적어 주세요.");
      else if (e.error !== "aborted" && e.error !== "no-speech") setError("목소리를 알아듣지 못했어요. 글로 적어 주세요.");
    };
    r.onend = () => setListening(false);
    setError("");
    setListening(true);
    r.start();
  };

  const finish = async () => {
    recognition.current?.abort();
    if (canSpeak) speechSynthesis.cancel();
    const ok = await stream("/practice/feedback", {}, (event, data) => event === "feedback" && setFeedback(data));
    if (ok) setStage("feedback");
  };

  return (
    <Sheet title="통화 연습" tone="call" onClose={onClose}>
      {stage === "level" && (
        <div className="hm-call__body">
          <p className="hm-call__lead">진짜 전화하기 전에 AI 상담원에게 먼저 말해 보세요.</p>
          <p className="hm-call__cue"><span>첫마디</span>{plan.call_opening}</p>
          <div className="hm-levels">
            {LEVELS.map(([key, name, about]) => (
              <button key={key} type="button" onClick={() => begin(key)} disabled={busy}>
                <strong>{name}</strong>
                <span>{about}</span>
              </button>
            ))}
          </div>
          {error && <p className="hm-call__error" role="alert">{error}</p>}
        </div>
      )}

      {stage === "call" && (
        <>
          <div className="hm-call__body" aria-live="polite" aria-busy={busy}>
            {turns.map((t, i) => (
              <p key={i} className={`hm-line hm-line--${t.who}`}>
                <span className="hm-sr">{t.who === "me" ? "나" : "AI 상담원"}</span>
                {t.text || <span className="hm-dots" aria-label="상담원이 답하고 있어요"><i /><i /><i /></span>}
              </p>
            ))}
            {error && <p className="hm-call__error" role="alert">{error}</p>}
            {left === 0 && <p className="hm-call__cue">연습을 충분히 했어요. 통화를 끊고 피드백을 받아 보세요.</p>}
            <div ref={end} />
          </div>
          <form
            className="hm-call__dock"
            onSubmit={(e) => {
              e.preventDefault();
              say(draft);
            }}
          >
            <div className="hm-call__row">
              {Recognition && (
                <button type="button" className={`hm-round hm-mic ${listening ? "is-on" : ""}`} onClick={listen} disabled={busy || left === 0} aria-label={listening ? "말하기 끝내기" : "목소리로 말하기"}>
                  <Icon name="mic" />
                </button>
              )}
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={listening ? "듣고 있어요…" : "할 말을 적어 보세요…"}
                name="line"
                autoComplete="off"
                aria-label="상담원에게 할 말"
                maxLength={500}
                enterKeyHint="send"
                disabled={left === 0}
              />
              <button type="submit" className="hm-round hm-round--send" disabled={busy || !draft.trim()} aria-label="말하기">
                <Icon name="send" />
              </button>
            </div>
            <div className="hm-call__row hm-call__row--foot">
              {canSpeak ? (
                <button type="button" className="hm-quiet" onClick={() => setSound((v) => !v)}>
                  <Icon name={sound ? "sound" : "mute"} size={18} />
                  {sound ? "상담원 목소리 켜짐" : "상담원 목소리 꺼짐"}
                </button>
              ) : <span />}
              <button type="button" className="hm-hangup" onClick={finish} disabled={busy || !said}>
                끊고 피드백 받기
              </button>
            </div>
          </form>
        </>
      )}

      {stage === "feedback" && feedback && (
        <div className="hm-call__body">
          <ul className="hm-scores">
            {SCORES.map(([key, label]) => (
              <li key={key}>
                <span>{label}</span>
                <span className="hm-meter" role="img" aria-label={`5점 중 ${feedback[key]}점`}>
                  {[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= feedback[key] ? "is-on" : ""} />)}
                </span>
              </li>
            ))}
          </ul>
          <h3>잘한 점</h3>
          <p>{feedback.good}</p>
          <h3>고칠 점</h3>
          <p>{feedback.fix}</p>
          <h3>이 말을 바꿔 보세요</h3>
          <p className="hm-before">{feedback.before}</p>
          <p className="hm-after"><mark>{feedback.after}</mark></p>
          <button type="button" className="hm-btn hm-btn--light hm-btn--wide" onClick={() => setStage("level")}>
            <Icon name="redo" size={18} />
            한 번 더 연습하기
          </button>
        </div>
      )}
    </Sheet>
  );
}
