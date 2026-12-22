import { useEffect, useRef, useState } from "react";
import Icon from "../halmal/Icon";
import { canListen, listen } from "../lib/speech";
import { readPhoto } from "./photo";

const MAX_PHOTOS = 4;
const dayBefore = (n) => {
  const d = new Date(Date.now() - n * 86_400_000);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
};
const spoken = (iso) => iso.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, "$1년 $2월 $3일");

// ── 대화 기록 ───────────────────────────────────────────────────────

export function Log({ log, busy, photos, onGo, onRetry }) {
  const box = useRef(null);
  const stick = useRef(true);
  const last = log.at(-1)?.id;
  useEffect(() => {
    const el = box.current;
    if (stick.current || log.at(-1)?.kind === "me") el.scrollTop = el.scrollHeight;
  }, [last, busy, log]);

  return (
    <ol className="il-log" ref={box} aria-live="polite" aria-label="대화" onScroll={(e) => (stick.current = e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight < 60)}>
      {log.map((i) => (
        <li key={i.id} className={`il-${i.kind}`}>
          {i.photos?.length > 0 && (
            <span className="il-shots">
              {i.photos.map((p) => {
                const url = photos.find((x) => x.id === p.id)?.url;
                return url && <figure key={p.id}><img src={url} alt="" /><figcaption>{p.id}</figcaption></figure>;
              })}
            </span>
          )}
          {i.kind === "did" ? (
            i.doc ? <button type="button" onClick={() => onGo(i.doc, i.slots)}><Icon name="check" size={18} />{i.text}</button> : <span><Icon name="check" size={18} />{i.text}</span>
          ) : (
            i.text && <p>{i.text}</p>
          )}
          {i.kind === "error" && i.again && <button type="button" className="il-btn" onClick={onRetry}>다시 해 보기</button>}
        </li>
      ))}
      {busy && <li className="il-busy"><i aria-hidden="true" />{busy}</li>}
    </ol>
  );
}

// ── 질문 ────────────────────────────────────────────────────────────

export function Ask({ ask, onAnswer, onPhoto, onMeasure }) {
  const [date, setDate] = useState("");
  const { kind } = ask;
  return (
    <section className="il-ask" aria-label="질문">
      <h2>{ask.question}</h2>
      {ask.reason && <p>{ask.reason}</p>}
      <div className="il-ask__ways">
        {kind === "choice" && ask.options.filter((o) => !/^잘? ?모르겠/.test(o)).map((o) => <button key={o} type="button" className="il-btn" onClick={() => onAnswer(o)}>{o}</button>)}
        {kind === "date" && (
          <>
            {["오늘", "어제", "그저께"].map((word, n) => <button key={word} type="button" className="il-btn" onClick={() => onAnswer(`${word}(${dayBefore(n)})`)}>{word}</button>)}
            <label className="il-date">
              <span className="il-sr">다른 날짜</span>
              <input type="date" value={date} max={new Date().toLocaleDateString("en-CA")} onChange={(e) => setDate(e.target.value)} />
            </label>
            {date && <button type="button" className="il-btn il-btn--main" onClick={() => onAnswer(spoken(date))}>이날이에요</button>}
          </>
        )}
        {kind === "photo" && <button type="button" className="il-btn il-btn--main" onClick={onPhoto}><Icon name="photo" />사진 올리기</button>}
        {kind === "measure_size" && <button type="button" className="il-btn il-btn--main" onClick={() => onMeasure("size", ask.target)}><Icon name="ruler" />사진으로 크기 재기</button>}
        {kind === "measure_land" && <button type="button" className="il-btn il-btn--main" onClick={() => onMeasure("land", ask.target)}><Icon name="land" />걸으며 넓이 재기</button>}
        <button type="button" className="il-quiet" onClick={() => onAnswer(kind === "photo" ? "지금은 사진이 없어요" : "잘 모르겠어요")}>{kind === "photo" ? "지금은 없어요" : "잘 모르겠어요"}</button>
      </div>
    </section>
  );
}

// ── 말하는 칸 ───────────────────────────────────────────────────────

export function Composer({ pickerRef, busy, disabled, placeholder, onSend, onStop, onMeasure, onError }) {
  const [text, setText] = useState("");
  const [shots, setShots] = useState([]);
  const [listening, setListening] = useState(false);
  const mic = useRef(null);
  const field = useRef(null);
  useEffect(() => () => mic.current?.abort(), []);

  const addFiles = async (files) => {
    const picked = [...files].filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name)).slice(0, MAX_PHOTOS - shots.length);
    if (files.length > picked.length) onError(`사진은 한 번에 ${MAX_PHOTOS}장까지 올릴 수 있어요.`);
    for (const f of picked) {
      try {
        const photo = await readPhoto(f);
        setShots((s) => [...s, { ...photo, key: crypto.randomUUID() }]);
      } catch (err) {
        onError(err.message);
      }
    }
  };

  const toggleMic = () => {
    if (listening) return mic.current.stop();
    const before = text.trim();
    setListening(true);
    mic.current = listen({
      onText: (t) => setText(before ? `${before} ${t}` : t),
      onError,
      onEnd: () => setListening(false),
    });
    return undefined;
  };

  const send = () => {
    if (busy || disabled || (!text.trim() && !shots.length)) return;
    mic.current?.abort();
    onSend(text, shots.map((s) => ({ ...s, key: undefined })));
    setText("");
    setShots([]);
  };

  return (
    <form
      className="il-composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        addFiles(e.dataTransfer.files);
      }}
    >
      {shots.length > 0 && (
        <ul className="il-picked">
          {shots.map((s, i) => (
            <li key={s.key}>
              <img src={s.url} alt={`올릴 사진 ${i + 1}`} />
              <button type="button" onClick={() => setShots((list) => list.filter((x) => x !== s))} aria-label={`사진 ${i + 1} 빼기`}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={field}
        rows={1}
        value={text}
        maxLength={2500}
        disabled={disabled}
        aria-label="하고 싶은 말"
        placeholder={listening ? "듣고 있어요…" : placeholder}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => e.clipboardData.files.length && (e.preventDefault(), addFiles(e.clipboardData.files))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(hover: hover)").matches) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="il-tools">
        <input ref={pickerRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        <button type="button" className="il-tool" disabled={disabled} onClick={() => pickerRef.current.click()}><Icon name="photo" />사진</button>
        <button type="button" className="il-tool" onClick={onMeasure}><Icon name="ruler" />재기</button>
        <span />
        {canListen && !disabled && <button type="button" className={`il-round ${listening ? "is-on" : ""}`} onClick={toggleMic} aria-pressed={listening} aria-label={listening ? "그만 듣기" : "말로 적기"}><Icon name="mic" /></button>}
        {busy ? (
          <button type="button" className="il-round il-round--main" onClick={onStop} aria-label="멈추기"><Icon name="stop" /></button>
        ) : (
          <button type="submit" className="il-round il-round--main" disabled={disabled || (!text.trim() && !shots.length)} aria-label="보내기"><Icon name="send" /></button>
        )}
      </div>
    </form>
  );
}
