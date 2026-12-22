import { useEffect, useState } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { useAuth } from "../context/AuthContext";
import Icon from "./Icon";
import PlanView from "./PlanView";
import Sheet from "./Sheet";
import { deleteCase, listCases } from "./client";

const day = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" });
const deadline = (iso) => day.format(new Date(`${iso}T00:00:00`));

export default function Vault({ onClose, onLogin }) {
  const { token, user, loginWithGoogle, logout, localMode } = useAuth();
  const [cases, setCases] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return undefined;
    let alive = true;
    listCases(token)
      .then((d) => alive && setCases(d.cases))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [token]);

  const remove = async (item) => {
    if (!window.confirm(`‘${item.title}’ 기록을 지울까요? 되돌릴 수 없어요.`)) return;
    try {
      await deleteCase(item.id, token);
      setCases((list) => list.filter((c) => c.id !== item.id));
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <Sheet title={open ? open.title : "보관함"} onClose={onClose}>
      <div className="hm-sheet__body">
        {error && <p className="hm-warn" role="alert">{error}</p>}
        {!token && (
          <div className="hm-login">
            <p>로그인하면 결과를 저장하고 다른 기기에서도 볼 수 있어요. 저장하기를 누른 것만 보관해요.</p>
            {localMode ? (
              <p className="hm-hint">미리보기 환경이라 구글 로그인이 꺼져 있어요.</p>
            ) : (
              <GoogleLogin
                onSuccess={(r) => loginWithGoogle(r.credential).then(() => onLogin?.()).catch((e) => setError(e.message))}
                onError={() => setError("구글 로그인을 마치지 못했어요. 다시 시도해 주세요.")}
                text="continue_with"
                shape="pill"
                locale="ko"
              />
            )}
          </div>
        )}

        {token && open && (
          <>
            <button type="button" className="hm-quiet" onClick={() => setOpen(null)}><Icon name="back" size={18} />목록으로</button>
            <PlanView plan={open.plan} />
          </>
        )}

        {token && !open && cases && (
          <>
            {cases.length === 0 && <p className="hm-empty">아직 저장한 결과가 없어요. 결과 아래의 ‘보관함에 저장하기’를 누르면 여기에 모여요.</p>}
            <ul className="hm-cases">
              {cases.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => setOpen(c)}>
                    <strong>{c.title}</strong>
                    <span>{day.format(new Date(c.createdAt))} 저장{c.plan.calc?.days_left != null && `, ${deadline(c.plan.calc.text)}까지`}</span>
                  </button>
                  <button type="button" className="hm-round" onClick={() => remove(c)} aria-label={`${c.title} 지우기`}><Icon name="trash" size={18} /></button>
                </li>
              ))}
            </ul>
            <p className="hm-hint">{user?.email}로 로그인했어요. <button type="button" className="hm-link" onClick={logout}>로그아웃</button></p>
          </>
        )}
        {token && !cases && !error && <p className="hm-empty">불러오고 있어요…</p>}
      </div>
    </Sheet>
  );
}
