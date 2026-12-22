import { useState } from "react";
import Icon from "../halmal/Icon";
import Sheet from "../halmal/Sheet";
import { GENERAL_KIT, KITS, OWN_KIT } from "./catalog";
import { josa } from "./josa";
import { bundle, download, hwpxBlob, pdfBlob, printViews, safeName } from "./output";

const DAY = 86_400_000;
const tel = (phone) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** 기준일을 고르면 언제까지 내야 하는지 센다. */
function Deadline({ deadline }) {
  const [from, setFrom] = useState("");
  if (!deadline.days) return <p>{deadline.text}에 내야 해요.</p>;
  const last = from && new Date(new Date(`${from}T00:00:00`).getTime() + deadline.days * DAY);
  const left = last && Math.round((last - new Date().setHours(0, 0, 0, 0)) / DAY);
  return (
    <>
      <p>{deadline.text}에 내야 해요.</p>
      <label className="il-field il-field--row">
        <span>{deadline.from}</span>
        <input type="date" value={from} max={new Date().toLocaleDateString("en-CA")} onChange={(e) => setFrom(e.target.value)} />
      </label>
      {last && (
        <p className={`il-due ${left < 0 ? "is-late" : ""}`} aria-live="polite">
          <strong>{last.getMonth() + 1}월 {last.getDate()}일까지</strong>
          {left > 0 ? `${left}일 남았어요` : left === 0 ? "오늘이 마지막 날이에요" : "기한이 지났어요. 낼 곳에 전화해서 사정을 먼저 말하세요"}
        </p>
      )}
    </>
  );
}

export default function SubmitSheet({ ws, state, finish, onFill, onToast, onClose }) {
  const [busy, setBusy] = useState("");
  const { docs } = state;
  const kits = [...new Set(docs.filter((d) => d.kind === "form").map((d) => KITS[d.kit] || (d.law ? GENERAL_KIT : OWN_KIT)))];
  const views = docs.map((d) => ws.view(d.id));
  const items = docs.map((d, i) => ({ title: d.title, view: views[i] }));
  const name = safeName(docs[0].title);
  const privates = docs.flatMap((d) => (d.kind === "form" ? d.tpl.slots.filter((s) => s.private && d.values[s.id] === undefined).map((s) => ({ d, s })) : []));

  const act = async (label, fn) => {
    setBusy(label);
    // 단추가 바뀐 것을 먼저 그리고 나서 무거운 일을 한다.
    await new Promise((r) => setTimeout(r, 30));
    try {
      await fn();
    } catch (err) {
      if (err.name !== "AbortError") onToast(`${josa(label, "을")} 하지 못했어요. 다시 해 주세요.`);
    } finally {
      setBusy("");
    }
  };
  const share = async () => {
    const files = [new File([await pdfBlob(views)], `${name}.pdf`, { type: "application/pdf" })];
    if (!navigator.canShare?.({ files })) return onToast("이 브라우저에서는 바로 보낼 수 없어요. PDF로 저장해서 보내 주세요.");
    return navigator.share({ files, title: docs[0].title });
  };
  const copy = async (text, what) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${josa(what, "을")} 복사했어요`);
    } catch {
      onToast("복사하지 못했어요. 글자를 길게 눌러 복사해 주세요.");
    }
  };

  const office = finish?.office;
  const phones = [...new Map(kits.flatMap((k) => k.submit.phones).map((p) => [p.phone, p])).values()];
  const online = kits.map((k) => k.submit.online).filter(Boolean);
  const written = docs.filter((d) => d.kind === "form").map((d) => ({
    d,
    rows: d.tpl.slots.filter((s) => !s.office && !s.private && d.values[s.id] !== undefined).map((s) => ({ s, text: s.kind === "check" ? "√" : `${d.values[s.id]}${/^[년월일]$/.test(s.unit) ? s.unit : ""}` })),
  }));

  return (
    <Sheet ns="il" title="저장하고 제출하기" onClose={onClose}>
      <div className="il-sheet__body il-submit">
        <section>
          <h3>1. 빠진 것 채우기</h3>
          <ul className="il-todo">
            {privates.length > 0 && (
              <li>
                <button type="button" onClick={() => onFill(privates[0].d, privates[0].s)}>
                  <span><strong>주민등록번호, 계좌번호 {privates.length}칸</strong>직접 적는 칸이에요. AI에게 보내지 않아요</span>
                  <Icon name="arrow" size={18} />
                </button>
              </li>
            )}
            {(finish?.check || []).map((c) => <li key={c}>{c}</li>)}
            <li>인쇄한 뒤 (서명 또는 인) 자리에 서명하세요</li>
          </ul>
        </section>

        <section>
          <h3>2. 파일로 받기</h3>
          <div className="il-files">
            <button type="button" className="il-btn il-btn--main" disabled={Boolean(busy)} onClick={() => act("인쇄", () => printViews(views))}><Icon name="print" />인쇄</button>
            <button type="button" className="il-btn" disabled={Boolean(busy)} onClick={() => act("PDF 저장", async () => download(await pdfBlob(views), `${name}.pdf`))}><Icon name="file" />PDF</button>
            {items.map(({ title, view }) => (
              <button key={title} type="button" className="il-btn" onClick={() => download(hwpxBlob(view), `${safeName(title)}.hwpx`)}><Icon name="file" />{items.length > 1 ? `${title} 한글 파일` : "한글 파일"}</button>
            ))}
            {items.length > 1 && <button type="button" className="il-btn" disabled={Boolean(busy)} onClick={() => act("묶어 받기", async () => download(await bundle(items), `${name}.zip`))}><Icon name="box" />모두 묶어서</button>}
            {navigator.share && <button type="button" className="il-btn" disabled={Boolean(busy)} onClick={() => act("보내기", share)}><Icon name="share" />문자·카톡으로 보내기</button>}
          </div>
          {busy && <p className="il-hint" role="status">{busy} 준비하고 있어요…</p>}
        </section>

        {kits.map((k) => (
          <section key={k.name}>
            <h3>3. {k.name} 내기</h3>
            {k.deadline && <Deadline deadline={k.deadline} />}
            <p><strong>{k.submit.where}</strong>에 내요. {k.submit.how}</p>
          </section>
        ))}

        <section>
          <h3>전화로 물어보기</h3>
          <ul className="il-phones">
            {office && (
              <li>
                <a className="il-call" href={tel(office.phone)}><Icon name="phone" /><span><strong>{office.name}</strong>{office.phone}</span></a>
                <a className="il-quiet" href={office.source_url} target="_blank" rel="noreferrer">번호 확인한 곳</a>
              </li>
            )}
            {phones.map((p) => (
              <li key={p.phone}>
                <a className="il-call" href={tel(p.phone)}><Icon name="phone" /><span><strong>{p.name} {p.phone}</strong>{p.note}</span></a>
                {p.chat && <a className="il-quiet" href={p.chat} target="_blank" rel="noreferrer">채팅 상담</a>}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3>온라인으로 내기</h3>
          <p>정부24와 국민안전24는 본인 인증을 한 사람만 신청할 수 있어서 대신 눌러 드리지는 못해요. 접수 화면을 열고, 여기 적힌 내용을 복사해 붙여 넣으세요.</p>
          {online.map((o) => (
            <p key={o.url} className="il-online">
              <a className="il-btn" href={o.url} target="_blank" rel="noreferrer"><Icon name="link" />{o.label}</a>
              <span>{o.tip}</span>
            </p>
          ))}
          {!online.length && <p className="il-online"><a className="il-btn" href="https://www.gov.kr" target="_blank" rel="noreferrer"><Icon name="link" />정부24 열기</a><span>이 서류를 온라인으로 받는지는 지역마다 달라요. 서식 이름으로 찾아보세요.</span></p>}
          {written.map(({ d, rows }) => rows.length > 0 && (
            <details key={d.id} className="il-copy">
              <summary>{d.title}에 적은 내용 복사하기<Icon name="chevron" size={18} /></summary>
              <ul>
                {rows.map(({ s, text }) => (
                  <li key={s.id}><span><small>{s.name}</small>{text}</span>{s.kind !== "check" && <button type="button" className="il-round" onClick={() => copy(text, `${s.name}`)} aria-label={`${s.name} 복사`}><Icon name="copy" size={18} /></button>}</li>
                ))}
              </ul>
              <button type="button" className="il-quiet" onClick={() => copy(rows.map(({ s, text }) => `${s.name}: ${text}`).join("\n"), "적은 내용")}>모두 복사하기</button>
            </details>
          ))}
        </section>

        <footer>
          <p>안내는 2026년 12월 22일에 확인했어요. 지역마다 다를 수 있으니 내기 전에 전화로 한 번 확인하세요.</p>
          <ul>
            {kits.flatMap((k) => k.sources).map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></li>)}
          </ul>
        </footer>
      </div>
    </Sheet>
  );
}
