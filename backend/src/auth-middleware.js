// 따로 실행할 때는 로그인이 없다. 배포본은 여기서 회원 토큰을 확인해 이용 횟수를 늘려 준다.
export const optionalAuth = (_req, _res, next) => next();
