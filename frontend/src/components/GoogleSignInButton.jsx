import { GoogleLogin } from "@react-oauth/google";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

/**
 * 구글 로그인 버튼 공용 컴포넌트.
 * 한 크롬에 구글 계정이 여러 개면, 버튼 오른쪽 ▾ 또는 버튼을 눌렀을 때 뜨는 창에서 계정을 고른다.
 * 로그인 후 닉네임이 없으면 닉네임 설정으로 보낸다.
 */
export default function GoogleSignInButton({ onDone, onError, width = "280" }) {
  const { loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  return (
    <GoogleLogin
      onSuccess={async (cred) => {
        try {
          const u = await loginWithGoogle(cred.credential);
          onDone?.(u);
          if (!u?.nickname) navigate("/setup-nickname");
        } catch (e) {
          (onError || alert)(`로그인에 실패했습니다: ${e.message}`);
        }
      }}
      onError={() => (onError || alert)("Google 로그인을 완료하지 못했습니다.")}
      theme="filled_black"
      shape="pill"
      text="signin_with"
      width={width}
    />
  );
}
