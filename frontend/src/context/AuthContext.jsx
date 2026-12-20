import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { googleLogout } from "@react-oauth/google";
import { api } from "../lib/api";

const AuthContext = createContext(null);
const TOKEN_KEY = "gwon_token";

// 구글 클라이언트 ID 가 주입되지 않은 환경 = 로컬 미리보기 모.
// 실제 로그인 없이 "로컬 사용자" 로 전체 UI(관리자 화면 포함)를 확인할 수 있다.
const LOCAL_MODE = !import.meta.env.VITE_GOOGLE_CLIENT_ID;
const LOCAL_AVATAR_KEY = "gwon_local_avatar";
const LOCAL_USER = {
  id: 0,
  email: "local@preview",
  name: "이성권",
  nickname: "이성권",
  picture: typeof localStorage !== "undefined" ? localStorage.getItem(LOCAL_AVATAR_KEY) : null,
  role: "SUPER_ADMIN",
  calendarThemeColor: "red",
  local: true,
};

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || null);
  const [user, setUser] = useState(LOCAL_MODE ? LOCAL_USER : null);
  const [loading, setLoading] = useState(!LOCAL_MODE && Boolean(localStorage.getItem(TOKEN_KEY)));

  useEffect(() => {
    if (LOCAL_MODE) return;
    let alive = true;
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    api("/auth/me", { token })
      .then((data) => {
        if (alive) setUser(data.user);
      })
      .catch(() => {
        if (alive) {
          localStorage.removeItem(TOKEN_KEY);
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [token]);

  // 구글 ID 토큰(credential) 을 우리 세션으로 교환
  const loginWithGoogle = useCallback(async (credential) => {
    const data = await api("/auth/google", {
      method: "POST",
      body: { credential },
    });
    localStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const updateNickname = useCallback(
    async (nickname) => {
      if (LOCAL_MODE) {
        setUser((u) => ({ ...u, nickname }));
        return { ...LOCAL_USER, nickname };
      }
      const data = await api("/auth/nickname", {
        method: "PUT",
        body: { nickname },
        token,
      });
      setUser(data.user);
      return data.user;
    },
    [token]
  );

  const updateAvatar = useCallback(
    async (avatar) => {
      if (LOCAL_MODE) {
        if (avatar) localStorage.setItem(LOCAL_AVATAR_KEY, avatar);
        else localStorage.removeItem(LOCAL_AVATAR_KEY);
        setUser((u) => ({ ...(u || LOCAL_USER), picture: avatar || null }));
        return;
      }
      const data = await api("/auth/avatar", { method: "PUT", body: { avatar }, token });
      setUser(data.user);
      return data.user;
    },
    [token]
  );

  const logout = useCallback(() => {
    if (LOCAL_MODE) return;
    // 구글 자동 선택을 꺼서 다음 로그인 때 계정을 다시 고를 수 있게 한다.
    // (한 크롬에 구글 계정이 여러 개 로그인돼 있으면 마지막 계정으로 자동 진입하던 문제)
    try {
      googleLogout();
    } catch {
      /* 구글 스크립트가 아직 안 떴으면 무시 */
    }
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const value = {
    token,
    user,
    loading,
    localMode: LOCAL_MODE,
    isAuthed: LOCAL_MODE || Boolean(user),
    // 로컬 미리보기 = SUPER ADMIN 으로 전체 UI(관리·일정·CRUD) 확인
    isSuperAdmin: LOCAL_MODE || user?.role === "SUPER_ADMIN",
    isCalendarAdmin:
      LOCAL_MODE || user?.role === "ADMIN" || user?.role === "SUPER_ADMIN",
    isAdmin: LOCAL_MODE || user?.role === "SUPER_ADMIN",
    loginWithGoogle,
    updateNickname,
    updateAvatar,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
