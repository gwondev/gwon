import { useId, useRef, useState } from "react";
import Icon from "./Icon";

const won = (n) => `${Math.abs(n).toLocaleString("ko-KR")}원`;
const VERDICT = { strong: "요구할 근거가 분명해요", partial: "일부만 되거나 다툼이 있을 수 있어요", weak: "요구하기는 어려워요" };
const TABS = [
  ["message", "문자"],
  ["call", "전화"],
  ["refused", "거절당하면"],
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 핵심 구절에는 형광펜, [이름] 같은 빈칸에는 밑줄을 친다. */
export function Marked({ text, phrases = [] }) {
  const parts = text.split(new RegExp(`(${[...phrases.map(escapeRe), "\\[[^\\]\\n]{1,20}\\]"].join("|")})`));
  return parts.map((part, i) => {
    if (phrases.includes(part)) return <mark key={i}>{part}</mark>;
    if (/^\[[^\]]+\]$/.test(part)) return <span key={i} className="hm-hole">{part}</span>;
    return part;
  });
}

function calendarUrl(plan) {
  const day = plan.calc.text.replaceAll("-", "");
  const next = new Date(`${plan.calc.text}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: `[할말] ${plan.title} 마지막 날`,
    dates: `${day}/${next.toISOString().slice(0, 10).replaceAll("-", "")}`,
    details: plan.headline,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

const readableDate = (iso) =>
  new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

function Calc({ plan }) {
  const { calc } = plan;
  const hasDeadline = calc.days_left != null;
  return (
    <section className="hm-calc" aria-label="계산 결과">
      {calc.amount != null && (
        <dl>
          {calc.lines.map((l) => (
            <div key={l.label}>
              <dt>{l.label}</dt>
              <dd>{l.amount < 0 ? "−" : ""}{won(l.amount)}</dd>
            </div>
          ))}
          <div className="hm-calc__total">
            <dt>{calc.amount_label || calc.label}</dt>
            <dd>{won(calc.amount)}</dd>
          </div>
        </dl>
      )}
      {calc.text && (
        <p className="hm-calc__due">
          <span>{calc.label}</span>
          <strong className={calc.expired ? "is-late" : ""}>{hasDeadline ? readableDate(calc.text) : calc.text}</strong>
        </p>
      )}
      {calc.note && <p className="hm-calc__note">{calc.note}</p>}
      {hasDeadline && !calc.expired && (
        <a className="hm-link" href={calendarUrl(plan)} target="_blank" rel="noreferrer">구글 캘린더에 마지막 날 넣기</a>
      )}
    </section>
  );
}

function MessageTab({ plan }) {
  const [text, setText] = useState(plan.message);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  const holes = text.match(/\[[^\]\n]{1,20}\]/g);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setEditing(true); // 복사가 막힌 브라우저에서는 직접 선택할 수 있게 연다
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      {editing ? (
        <textarea className="hm-bubble hm-bubble--edit" value={text} onChange={(e) => setText(e.target.value)} aria-label="보낼 문자 고치기" name="message" autoComplete="off" autoFocus />
      ) : (
        <p className="hm-bubble"><Marked text={text} phrases={plan.key_phrases} /></p>
      )}
      {holes && <p className="hm-hint">{[...new Set(holes)].join(", ")} 부분은 보내기 전에 채워 주세요.</p>}
      <div className="hm-actions">
        <button type="button" className="hm-btn hm-btn--main" onClick={copy}>
          <Icon name={copied ? "check" : "copy"} size={18} />
          {copied ? "복사했어요" : "문자 복사하기"}
        </button>
        <button type="button" className="hm-btn" onClick={() => setEditing((v) => !v)}>
          <Icon name={editing ? "check" : "pen"} size={18} />
          {editing ? "다 고쳤어요" : "직접 고치기"}
        </button>
        <a className="hm-btn hm-only-touch" href={`sms:?&body=${encodeURIComponent(text)}`}>
          <Icon name="chat" size={18} />
          문자 앱 열기
        </a>
      </div>
    </>
  );
}

function CallTab({ plan, onPractice }) {
  return (
    <>
      <p className="hm-sub">이렇게 시작하세요</p>
      <p className="hm-say">{plan.call_opening}</p>
      <ul className="hm-rebuttals">
        {plan.rebuttals.map((r) => (
          <li key={r.they_say}>
            <p className="hm-they">“{r.they_say}”</p>
            <p className="hm-you">{r.you_say}</p>
          </li>
        ))}
      </ul>
      {onPractice && (
        <div className="hm-actions">
          <button type="button" className="hm-btn hm-btn--main" onClick={onPractice}>
            <Icon name="phone" size={18} />
            통화 연습하기
          </button>
        </div>
      )}
    </>
  );
}

export default function PlanView({ plan, onPractice, onSave, saveState }) {
  const [tab, setTab] = useState("message");
  const id = useId();

  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = TABS.findIndex(([k]) => k === tab);
    const next = TABS[(i + step + TABS.length) % TABS.length][0];
    setTab(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };

  return (
    <article className="hm-plan">
      <h2 className="hm-plan__head">{plan.headline}</h2>
      <p className="hm-plan__why">
        <strong className={`hm-verdict hm-verdict--${plan.verdict}`}>{VERDICT[plan.verdict]}.</strong> {plan.reason}
      </p>

      {plan.calc && <Calc plan={plan} />}
      {plan.unverified_amounts?.length > 0 && (
        <p className="hm-warn">{plan.unverified_amounts.join(", ")}은 계산으로 확인하지 못한 금액이에요. 보내기 전에 직접 확인해 주세요.</p>
      )}

      <div className="hm-tabs" role="tablist" aria-label="할 말" onKeyDown={onKeyDown}>
        <span className="hm-tabs__on" style={{ transform: `translateX(${TABS.findIndex(([k]) => k === tab) * 100}%)` }} />
        {TABS.map(([key, label]) => (
          <button
            key={key}
            id={`${id}-${key}`}
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-controls={`${id}-panel`}
            tabIndex={tab === key ? 0 : -1}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} className="hm-panel">
        {/* 고친 문자가 탭을 옮겨도 남아 있게 숨기기만 한다 */}
        <div hidden={tab !== "message"}><MessageTab plan={plan} /></div>
        {tab === "call" && <CallTab plan={plan} onPractice={onPractice} />}
        {tab === "refused" && (
          <ol className="hm-steps">
            {plan.if_refused.map((s) => <li key={s}>{s}</li>)}
          </ol>
        )}
      </div>

      {plan.uncertain.length > 0 && (
        <section className="hm-check">
          <h3>보내기 전에 확인하세요</h3>
          <ul>{plan.uncertain.map((u) => <li key={u}>{u}</li>)}</ul>
        </section>
      )}

      <details className="hm-rules">
        <summary>근거 {plan.rules.length}건 보기<Icon name="chevron" size={18} /></summary>
        <ul>
          {plan.rules.map((r) => (
            <li key={r.id}>
              <strong>{r.title}</strong>
              <p>{r.body}</p>
              <a className="hm-link" href={r.url} target="_blank" rel="noreferrer">{r.source}</a>
            </li>
          ))}
        </ul>
      </details>

      {onSave && (
        <button type="button" className="hm-btn hm-btn--wide" onClick={onSave} disabled={saveState !== "idle"}>
          <Icon name={saveState === "saved" ? "check" : "box"} size={18} />
          {{ idle: "보관함에 저장하기", saving: "저장하고 있어요", saved: "보관함에 저장했어요" }[saveState]}
        </button>
      )}
    </article>
  );
}
