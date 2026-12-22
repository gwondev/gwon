# gwon.run

개인 사이트 gwon.run과 그 안에서 돌아가는 서비스의 저장소입니다. React(Vite) 화면과 Express API로 되어 있습니다.

## 나랏일손

말하고 찍으면 피해 크기를 재고, 관공서가 받는 한글 서식까지 채워 주는 AI 에이전트입니다.

- 바로 써 보기: https://gwon.run/ilson (가입 없이 사용)
- 화면, 한글 문서 엔진, 재기 계산: [`frontend/src/ilson`](frontend/src/ilson)
- 에이전트와 도구, 서식 찾기: [`backend/src/ilson`](backend/src/ilson)
- API 경로와 Claude 호출: [`backend/src/routes/ilson.js`](backend/src/routes/ilson.js), [`backend/src/lib/claude.js`](backend/src/lib/claude.js)

| 파일 | 하는 일 |
| --- | --- |
| `backend/src/ilson/agent.js` | 에이전트 반복 실행, 대화 상태, 사진 속 점 짚기 |
| `backend/src/ilson/tools.js` | 도구 정의와 입력 확인 |
| `frontend/src/ilson/hwpx.js` | 서식의 칸을 알아보고 채우기 |
| `frontend/src/ilson/measure.js` | 사진과 GPS로 길이·넓이·오차 계산 |
| `frontend/src/ilson/workspace.js` | 열린 서류, 되돌리기, 바뀐 칸 |
| `frontend/src/ilson/privacy.js` | 주민등록번호와 계좌번호 가리기 |

시험은 이렇게 돌립니다.

```bash
npm install --prefix frontend && npm test --prefix frontend
```

```bash
npm install --prefix backend && npm test --prefix backend
```

서비스 속 AI는 Claude API, 개발에 쓴 AI는 Claude Code입니다. 한글 문서를 그리는 데 [rhwp](https://www.npmjs.com/package/@rhwp/core)(MIT)를 쓰고, 법정 서식은 법제처 국가법령정보센터 자료를 모은 [genonai/law](https://github.com/genonai/law)에서 받습니다.
