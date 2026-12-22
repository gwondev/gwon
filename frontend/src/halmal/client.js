import { api } from "../lib/api";
import { postStream as post, problem } from "../lib/post-stream";

export const getStatus = () => api("/halmal/status");
export const startPractice = (sessionId, level) => api("/halmal/practice/start", { method: "POST", body: { sessionId, level } });
export const listCases = (token) => api("/halmal/cases", { token });
export const saveCase = (sessionId, token) => api("/halmal/cases", { method: "POST", body: { sessionId }, token });
export const deleteCase = (id, token) => api(`/halmal/cases/${id}`, { method: "DELETE", token });

export const postStream = (path, body, options) => post(`/halmal${path}`, body, options);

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
