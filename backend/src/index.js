import express from "express";
import cors from "cors";
import { initDb, pingDb } from "./db.js";
import authRouter from "./routes/auth.js";
import adminRouter from "./routes/admin.js";
import chatRouter from "./routes/chat.js";
import calendarRouter from "./routes/calendar.js";
import todosRouter from "./routes/todos.js";
import techStackRouter from "./routes/tech-stack.js";
import portfolioRouter from "./routes/portfolio.js";
import binanceRouter from "./routes/binance.js";
import driveRouter from "./routes/drive.js";
import halmalRouter from "./routes/halmal.js";
import ilsonRouter from "./routes/ilson.js";
import { startNewsDigestScheduler } from "./lib/binance-news.js";
import { startBotEngine } from "./lib/binance-bot-engine.js";
import { startCalendarDigestScheduler } from "./lib/discord-calendar.js";

const app = express();
const PORT = Number(process.env.PORT || 8080);

app.set("trust proxy", 1);

app.use(cors());
// 사진·영상(base64)이 포함된 미디어 묶음을 받기 위해 넉넉히 설정
app.use(express.json({ limit: "40mb" }));

app.get("/api/health", async (_req, res) => {
  try {
    await pingDb();
    res.json({ ok: true, db: true });
  } catch {
    res.status(503).json({ ok: false, db: false });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/chat", chatRouter);
app.use("/api/calendar", calendarRouter);
app.use("/api/todos", todosRouter);
app.use("/api/tech-stack", techStackRouter);
app.use("/api/portfolio", portfolioRouter);
app.use("/api/binance", binanceRouter);
app.use("/api/drive", driveRouter);
app.use("/api/halmal", halmalRouter);
app.use("/api/ilson", ilsonRouter);

// 공통 에러 핸들러
app.use((err, _req, res, _next) => {
  console.error("[error]", err);
  res.status(500).json({ error: err.message || "서버 오류가 발생했습니다." });
});

initDb()
  .then(() => {
    app.listen(PORT, () => console.log(`[backend] listening on :${PORT}`));
    startNewsDigestScheduler();
    startBotEngine();
    startCalendarDigestScheduler();
  })
  .catch((err) => {
    console.error("[backend] DB 초기화 실패, 종료합니다.", err.message);
    process.exit(1);
  });
