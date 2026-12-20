import PageTransition from "../components/PageTransition";
import ScheduleTab from "../components/ScheduleTab";
import GoogleSignInButton from "../components/GoogleSignInButton";
import { useAuth } from "../context/AuthContext";
import { motion } from "framer-motion";
import "./SchedulePage.css";

export default function SchedulePage() {
  const { user, isAuthed, isCalendarAdmin, loading, logout } = useAuth();

  if (loading) return null;

  if (!isCalendarAdmin) {
    return (
      <PageTransition className="page schedule-page schedule-page--denied">
        <motion.div
          className="schedule-page__denied"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        >
          <p className="schedule-page__denied-title">
            {isAuthed ? "접근 권한이 없습니다" : "로그인이 필요합니다"}
          </p>
          <p className="schedule-page__denied-desc">
            일정 관리는 관리자(ADMIN) 이상 권한이 있는 회원만 이용할 수 있습니다.
          </p>

          {isAuthed ? (
            <>
              {/* 어떤 계정으로 들어와 있는지 보여 줘야 '다른 계정으로 로그인돼 있음'을 바로 알 수 있다 */}
              <div className="schedule-page__account">
                <span className="schedule-page__account-label">지금 로그인한 계정</span>
                <strong className="schedule-page__account-email">{user?.email}</strong>
                <span className="schedule-page__account-role">권한: {user?.role || "USER"}</span>
              </div>
              <div className="schedule-page__denied-actions">
                <button type="button" className="btn btn-accent" onClick={logout}>
                  다른 계정으로 로그인
                </button>
                <button type="button" className="btn btn-ghost" onClick={logout}>
                  로그아웃
                </button>
              </div>
            </>
          ) : (
            <div className="schedule-page__denied-login">
              <GoogleSignInButton />
              <p className="schedule-page__denied-hint">
                구글 계정이 여러 개면 버튼을 눌렀을 때 뜨는 창(또는 버튼 오른쪽 ▾)에서 관리자 계정을 고르세요.
              </p>
            </div>
          )}
        </motion.div>
      </PageTransition>
    );
  }

  return (
    <main className="page schedule-page">
      <div className="schedule-page__body">
        <ScheduleTab />
      </div>
    </main>
  );
}
