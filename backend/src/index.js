// 출품작만 따로 실행하는 서버. 배포본에서는 gwon.run 전체 서버가 같은 라우터(routes/ilson.js)를 쓴다.
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import ilson from "./routes/ilson.js";

const app = express();
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../frontend/dist");

app.use(express.json({ limit: "40mb" }));
app.use("/api/ilson", ilson);
app.use(express.static(dist));
app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));

const port = Number(process.env.PORT) || 8080;
app.listen(port, () => console.log(`나랏일손: http://localhost:${port}`));
