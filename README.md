# 나랏일손

말하고 찍으면 피해 크기를 재고, 관공서가 받는 한글 서식까지 채워 주는 AI 에이전트입니다.

- 실행 주소: https://gwon.run/ilson (가입 없이 바로 사용)
- 전체 저장소: https://github.com/gwondev/gwon
- 개발 유형: A유형(프로그래밍 기반)

## 바로 써 보기

1. https://gwon.run/ilson 을 휴대전화나 컴퓨터에서 엽니다.
2. "하우스 비닐이 찢어졌어요"를 누르거나, 있었던 일을 말하거나 적습니다.
3. `재기`를 눌러 A4 종이를 옆에 둔 사진을 고르고 `이 크기로 적기`를 누릅니다.
4. 질문에 답합니다. 모르면 "제가 직접 적을게요"라고 합니다.
5. "이름은 이순자로 바꿔줘"처럼 말로 고칩니다.
6. `저장·제출`에서 한글 파일, PDF, 인쇄, 낼 곳, 담당 전화를 확인합니다.

`다른 서식 찾기, 내 한글 파일 열기`에서 법정 서식 27,022종을 찾거나 가지고 있는 .hwp, .hwpx 파일을 열 수 있습니다.

## 내 컴퓨터에서 실행하기

Node.js 22 이상과 Claude API 키가 필요합니다. 키는 이 묶음에 들어 있지 않습니다.

```bash
npm run setup
```

```bash
CLAUDE_API_KEY=발급받은_키 npm start
```

http://localhost:8080 을 엽니다. 키가 없어도 예시 서류, 재기 계산, 서식 찾기와 직접 채우기는 됩니다. AI와 나누는 대화만 꺼집니다.

시험은 이렇게 돌립니다.

```bash
npm test
```

| 환경 변수 | 뜻 | 기본값 |
| --- | --- | --- |
| `CLAUDE_API_KEY` | Claude API 키(서버에서만 사용) | 없음 |
| `CLAUDE_WORKSPACE_ID` | 워크스페이스에 묶이지 않은 키를 쓸 때 필요 | 없음 |
| `HALMAL_MODEL` | 사용할 Claude 모델 | `claude-opus-5-6` |
| `PORT` | 서버 포트 | `8080` |

## 어떻게 움직이나

```
말·글·사진 ─▶ 브라우저 ─▶ 서버(Express) ─▶ Claude 에이전트
                 ▲                              │
                 │   도구 실행 결과              │ 도구 호출
                 └── 서식 열기·칸 채우기·붙임 작성·사진 바꾸기·쪽 그림 확인 ◀┘
```

- **에이전트가 순서를 정합니다.** 도구 9개 가운데 필요한 것을 골라 쓰고, 결과를 보고 다음 일을 정합니다. 서식 원본은 브라우저 안에 있고, AI가 부른 도구도 브라우저에서 실행됩니다.
- **크기는 AI가 어림하지 않습니다.** Claude는 사진 속 기준 물건의 네 모서리와 피해 둘레의 점만 짚습니다. 카메라 거리와 기울기, 길이와 넓이, 오차는 `measure.js`가 계산합니다.
- **완성한 쪽을 다시 봅니다.** 채운 서류를 그림으로 그려 Claude가 잘린 글자나 빈 쪽이 있는지 확인하고 고칩니다.
- **서식의 인쇄된 글자는 바꾸지 않습니다.** HWPX 안의 적는 자리만 바꿔 씁니다.
- **개인정보를 가립니다.** 주민등록번호와 계좌번호 칸은 본인만 적을 수 있고, 값은 AI에게 보내지 않습니다.

| 파일 | 하는 일 |
| --- | --- |
| `backend/src/ilson/agent.js` | 에이전트 반복 실행, 대화 상태, 점 짚기 |
| `backend/src/ilson/tools.js` | 도구 정의와 입력 확인 |
| `backend/src/ilson/forms.js` | 법정 서식 27,022종 찾기 |
| `backend/src/lib/claude.js` | Claude API 호출과 오류 처리 |
| `frontend/src/ilson/hwpx.js` | 서식의 칸을 알아보고 채우기 |
| `frontend/src/ilson/measure.js` | 사진과 GPS로 길이·넓이·오차 계산 |
| `frontend/src/ilson/attachment.js` | 경위서·명세서·사진대지 만들기 |
| `frontend/src/ilson/workspace.js` | 열린 서류, 되돌리기, 바뀐 칸 |
| `frontend/src/ilson/helper.js` | AI가 부른 도구를 브라우저에서 실행 |
| `frontend/src/ilson/privacy.js` | 주민등록번호와 계좌번호 가리기 |

## 배포본과 다른 점

배포본은 gwon.run 서버 안에서 돌아갑니다. 이 묶음은 혼자 실행되도록 아래 파일만 짧게 바꿨고, `ilson` 폴더의 코드는 배포본과 같습니다.

- `backend/src/index.js`, `db.js`, `auth-middleware.js`, `lib/chat-quota.js`: 데이터베이스와 로그인 없이 이용 횟수만 메모리에 셉니다.
- `frontend/index.html`, `src/main.jsx`, `src/base.css`, `src/context/AuthContext.jsx`: 이 서비스 화면만 띄웁니다.

## 한계

- 정부 누리집의 본인 인증과 신청 단추는 대신 누르지 않습니다. 접수 화면을 열고 적은 내용을 복사하게 돕습니다.
- 잰 크기는 어림값입니다. 확정은 담당 공무원의 현장 조사로 정해집니다.
- 정확도는 3D 장면과 모의실험으로 확인했습니다. 실제 밭과 도로에서의 시험은 다음 단계입니다.

## 사용한 AI와 오픈소스

- 서비스 속 AI: Claude API(Anthropic)
- 개발에 쓴 AI: Claude Code(Anthropic)
- 오픈소스: [rhwp](https://www.npmjs.com/package/@rhwp/core)(MIT), React, Vite, Express, fflate, framer-motion, Noto Sans KR, Pretendard
- 시연 영상의 배경음악과 효과음은 직접 만들었습니다. 음악은 FluidSynth와 FluidR3 음원(MIT)으로 연주했습니다.
- 법정 서식: 법제처 국가법령정보센터. 목록과 원본 파일은 공개 저장소 [genonai/law](https://github.com/genonai/law)에 정리된 것을 씁니다.
