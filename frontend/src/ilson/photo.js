// 사진: 줄이고, 찍은 때와 곳을 읽고, AI 와 문서에 넣을 모양으로 바꾼다.

const MAX_EDGE = 1568;

/** JPEG 의 EXIF 에서 찍은 때와 위치, 렌즈 화각(35mm 환산)을 읽는다. 없거나 읽을 수 없으면 빈 값. */
export function readExif(bytes) {
  const none = { taken: "", place: null, focal35: 0 };
  try {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (v.getUint16(0) !== 0xffd8) return none;
    let at = 2;
    while (at + 4 < v.byteLength) {
      const marker = v.getUint16(at);
      const size = v.getUint16(at + 2);
      if (marker === 0xffe1 && v.getUint32(at + 4) === 0x45786966) return readTiff(v, at + 10);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
      at += 2 + size;
    }
  } catch {
    // 깨진 EXIF 는 없는 것으로 본다.
  }
  return none;
}

function readTiff(v, base) {
  const le = v.getUint16(base) === 0x4949;
  const u16 = (o) => v.getUint16(base + o, le);
  const u32 = (o) => v.getUint32(base + o, le);
  const entries = (ifd) => {
    const map = new Map();
    for (let i = 0, n = u16(ifd); i < n; i += 1) map.set(u16(ifd + 2 + i * 12), ifd + 2 + i * 12);
    return map;
  };
  const ascii = (e) => {
    const n = u32(e + 4);
    const o = n > 4 ? u32(e + 8) : e + 8;
    return Array.from({ length: n - 1 }, (_, i) => String.fromCharCode(v.getUint8(base + o + i))).join("");
  };
  const degrees = (e) => {
    const o = u32(e + 8);
    const [d, m, s] = [0, 8, 16].map((k) => u32(o + k) / (u32(o + k + 4) || 1));
    return d + m / 60 + s / 3600;
  };
  const root = entries(u32(4));
  const exif = root.has(0x8769) ? entries(u32(root.get(0x8769) + 8)) : new Map();
  const when = exif.get(0x9003) || root.get(0x0132);
  const taken = when ? ascii(when).replace(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d).*/, "$1-$2-$3 $4") : "";
  let place = null;
  if (root.has(0x8825)) {
    const gps = entries(u32(root.get(0x8825) + 8));
    if (gps.has(2) && gps.has(4)) {
      const lat = degrees(gps.get(2)) * (gps.has(1) && ascii(gps.get(1)) === "S" ? -1 : 1);
      const lon = degrees(gps.get(4)) * (gps.has(3) && ascii(gps.get(3)) === "W" ? -1 : 1);
      if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) place = { lat, lon };
    }
  }
  const focal35 = exif.has(0xa405) ? u16(exif.get(0xa405) + 8) : 0;
  return { taken: /^\d{4}-/.test(taken) ? taken : "", place, focal35 };
}

const toJpeg = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("사진을 만들지 못했어요."))), "image/jpeg", 0.86));

/** 캔버스를 작업대에 넣을 사진으로 바꾼다. */
export async function fromCanvas(canvas, extra = {}) {
  const blob = await toJpeg(canvas);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height, note: "", ...extra };
}

/** 고른 파일을 줄여서 사진으로 만든다. 줄인 사진에는 위치 같은 메타데이터가 남지 않는다. */
export async function readPhoto(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("열 수 없는 사진이에요. JPG나 PNG로 올려 주세요.");
  }
  const { taken, place, focal35 } = readExif(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()));
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const note = [taken && `찍은 때 ${taken}`, place && `찍은 곳 위도 ${place.lat.toFixed(5)} 경도 ${place.lon.toFixed(5)}`].filter(Boolean).join(", ");
  return fromCanvas(canvas, { note, taken, place, focal35 });
}

export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** API 로 보낼 모양. */
export const forApi = (photo) => ({ id: photo.id, note: photo.note, media_type: "image/jpeg", data: toBase64(photo.bytes) });
