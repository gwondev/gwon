import { api } from "../lib/api";

const BASE = import.meta.env.VITE_API_BASE || "/api";

export const getStatus = () => api("/halmal/status");
export const startPractice = (sessionId, level) => api("/halmal/practice/start", { method: "POST", body: { sessionId, level } });
export const listCases = (token) => api("/halmal/cases", { token });
export const saveCase = (sessionId, token) => api("/halmal/cases", { method: "POST", body: { sessionId }, token });
export const deleteCase = (id, token) => api(`/halmal/cases/${id}`, { method: "DELETE", token });

const problem = (message, status) => Object.assign(new Error(message), { status });

/** POST 로 보내고 SSE 응답을 on(event, data) 로 넘긴다. 끝까지 못 받으면 예외를 던진다. */
export async function postStream(path, body, { token, signal, on }) {
  let res;
  try {
    res = await fetch(`${BASE}/halmal${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw problem("인터넷 연결을 확인하고 다시 시도해 주세요.", 0);
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw problem(data.error || "서버에 연결할 수 없어요. 잠시 뒤에 다시 시도해 주세요.", res.status);
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let finished = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let end;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const chunk = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = /^event: (.+)$/m.exec(chunk)?.[1];
        const data = /^data: (.+)$/m.exec(chunk)?.[1];
        if (!event) continue; // 연결 유지용 주석
        const payload = JSON.parse(data);
        if (event === "error") throw problem(payload.message, payload.status);
        if (event === "done") finished = true;
        else on(event, payload);
      }
    }
  } catch (err) {
    if (err.name === "AbortError" || err.status) throw err;
    throw problem("연결이 끊겼어요. 다시 시도해 주세요.", 0);
  }
  if (!finished) throw problem("연결이 끊겼어요. 다시 시도해 주세요.", 0);
}

const MAX_EDGE = 1568;

/** 사진을 줄여 JPEG base64 로 바꾼다. 원본의 위치 정보 같은 메타데이터도 이때 사라진다. */
export async function shrinkPhoto(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw problem("열 수 없는 사진이에요. JPG나 PNG로 올려 주세요.");
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const url = canvas.toDataURL("image/jpeg", 0.85);
  return { url, media_type: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
}
