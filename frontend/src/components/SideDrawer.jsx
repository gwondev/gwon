import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { IconUser } from "./ActionIcons";
import GoogleSignInButton from "./GoogleSignInButton";
import "./SideDrawer.css";

const panel = {
  hidden: { x: "100%" },
  show: { x: 0, transition: { type: "spring", stiffness: 280, damping: 32 } },
  exit: { x: "100%", transition: { duration: 0.3, ease: [0.16, 1, 0.3, 1] } },
};

const stagger = {
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.12 } },
};
const item = {
  hidden: { opacity: 0, x: 24 },
  show: { opacity: 1, x: 0, transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] } },
};

export default function SideDrawer({ open, onClose }) {
  const { user, isAuthed, localMode, logout } = useAuth();
  const navigate = useNavigate();

  const go = (path) => {
    onClose();
    navigate(path);
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="drawer__scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            onClick={onClose}
          />
          <motion.aside
            className="drawer"
            variants={panel}
            initial="hidden"
            animate="show"
            exit="exit"
            role="dialog"
            aria-label="메뉴"
          >
            <div className="drawer__head">
              <span className="eyebrow">MENU</span>
              <button className="drawer__close" onClick={onClose} aria-label="닫기">
                ✕
              </button>
            </div>

            <motion.div className="drawer__quick" variants={item} initial="hidden" animate="show">
              <button type="button" className="drawer__quick-btn" onClick={() => go("/mypage")}>
                <span className="drawer__quick-icon">
                  <IconUser width={16} height={16} />
                </span>
                <span className="drawer__quick-label">마이페이지</span>
              </button>
            </motion.div>

            <motion.div className="drawer__auth" variants={item} initial="hidden" animate="show">
              {isAuthed ? (
                <div className="drawer__profile">
                  <div className="drawer__profile-row">
                    <div className="drawer__avatar">
                      {user.picture ? <img src={user.picture} alt="" /> : (user.nickname || user.name || "?").slice(0, 1)}
                    </div>
                    <div className="drawer__profile-meta">
                      <strong>{user.nickname || user.name}</strong>
                      <span>{user.email}</span>
                      {user.role && (
                        <span className="drawer__profile-role">{user.role}</span>
                      )}
                    </div>
                  </div>
                  {localMode ? (
                    <div className="drawer__note drawer__note--inline">
                      <strong>로컬 미리보기</strong>
                      <span>SUPER ADMIN 권한으로 전체 UI를 확인하는 모드입니다.</span>
                    </div>
                  ) : (
                    <div className="drawer__profile-actions">
                      {!user.nickname && (
                        <button className="btn btn-ghost" onClick={() => go("/setup-nickname")}>
                          닉네임 설정
                        </button>
                      )}
                      {/* 로그아웃하면 이 메뉴가 그대로 로그인 버튼으로 바뀌어 다른 계정을 고를 수 있다 */}
                      <button className="btn btn-ghost" onClick={logout}>
                        다른 계정으로 로그인
                      </button>
                      <button className="btn btn-ghost" onClick={logout}>
                        로그아웃
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="drawer__login">
                  <p className="drawer__login-copy">Google 계정으로 시작하기</p>
                  <p className="drawer__login-hint">계정이 여러 개면 버튼 오른쪽 ▾ 에서 고를 수 있어요</p>
                  <div className="drawer__gbtn">
                    <GoogleSignInButton onDone={onClose} />
                  </div>
                </div>
              )}
            </motion.div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
