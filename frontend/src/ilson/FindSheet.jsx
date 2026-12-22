import { useEffect, useRef, useState } from "react";
import Icon from "../halmal/Icon";
import Sheet from "../halmal/Sheet";
import { api } from "../lib/api";

export default function FindSheet({ onOpen, onClose }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState(null);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState("");
  const file = useRef(null);

  useEffect(() => {
    const q = query.trim();
    let alive = true;
    const t = setTimeout(async () => {
      if (q.length < 2) return setFound(null);
      try {
        const { forms } = await api(`/ilson/forms?q=${encodeURIComponent(q)}`);
        if (alive) {
          setFound(forms);
          setError("");
        }
      } catch {
        if (alive) setError("서식을 찾지 못했어요. 인터넷 연결을 확인해 주세요.");
      }
      return undefined;
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query]);

  const open = async (label, make) => {
    setOpening(label);
    setError("");
    try {
      await onOpen(await make());
    } catch (err) {
      console.error("[ilson] 서식 열기", err);
      setError("이 서식은 열지 못했어요. 다른 서식을 골라 주세요.");
    } finally {
      setOpening("");
    }
  };
  const openFound = (f) => open(f.id, async () => {
    const form = await api(`/ilson/forms/${f.id}`);
    return { id: form.id, title: form.title, url: form.url, law: `${form.law} ${form.number}`.trim() };
  });
  const openFile = (picked) => picked && open("file", async () => ({ id: "mine", title: picked.name.replace(/\.hwpx?$/i, ""), bytes: new Uint8Array(await picked.arrayBuffer()) }));

  return (
    <Sheet ns="il" title="다른 서식 찾기" onClose={onClose}>
      <div className="il-sheet__body">
        <label className="il-search">
          <Icon name="search" />
          <span className="il-sr">서식 이름</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="예) 옥외광고물 허가, 사업장 변경" maxLength={60} />
        </label>
        {error && <p className="il-warn" role="alert">{error}</p>}
        {found && !found.length && <p>비슷한 이름의 서식이 없어요. 짧은 낱말로 다시 찾아보세요.</p>}
        {found?.length > 0 && (
          <ul className="il-found">
            {found.map((f) => (
              <li key={f.id}>
                <button type="button" disabled={Boolean(opening)} onClick={() => openFound(f)}>
                  <span><strong>{f.title}</strong>{f.law} {f.number}</span>
                  {opening === f.id ? <i className="il-spin" aria-label="여는 중" /> : <Icon name="arrow" size={18} />}
                </button>
              </li>
            ))}
          </ul>
        )}
        {!found && <p className="il-hint">법령에 딸린 신청서와 신고서 27,022종에서 찾아요.</p>}
        <input ref={file} type="file" accept=".hwp,.hwpx" hidden onChange={(e) => { openFile(e.target.files[0]); e.target.value = ""; }} />
        <button type="button" className="il-btn il-btn--wide" disabled={Boolean(opening)} onClick={() => file.current.click()}><Icon name="file" />{opening === "file" ? "여는 중…" : "가지고 있는 한글 파일 열기"}</button>
      </div>
    </Sheet>
  );
}
