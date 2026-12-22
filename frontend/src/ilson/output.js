// 완성한 문서를 파일로 내보내고 인쇄한다.
import { zipSync } from "fflate";

const text = (s) => new TextEncoder().encode(s);

/** 쪽 그림(JPEG)으로 PDF 를 만든다. 어느 기기에서 열어도 글꼴이 깨지지 않는다. */
export function buildPdf(images) {
  const parts = [];
  const offsets = [];
  let size = 0;
  const put = (chunk) => {
    const bytes = typeof chunk === "string" ? text(chunk) : chunk;
    parts.push(bytes);
    size += bytes.length;
  };
  const object = (id, body) => {
    offsets[id] = size;
    put(`${id} 0 obj\n`);
    body();
    put("\nendobj\n");
  };
  put("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
  object(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2, () => put(`<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`));
  images.forEach((img, i) => {
    const id = 3 + i * 3;
    const [w, h] = [img.paper.w, img.paper.h].map((px) => (px * 0.75).toFixed(2)); // 96dpi 화면 단위 → pt
    const draw = `q ${w} 0 0 ${h} 0 0 cm /P Do Q`;
    object(id, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /P ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`));
    object(id + 1, () => {
      put(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
      put(img.bytes);
      put("\nendstream");
    });
    object(id + 2, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });
  const xref = size;
  put(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

const PRINT_SCALE = 200 / 96; // 200dpi

export async function pageImages(view, { upright = false } = {}) {
  const out = [];
  for (let i = 0; i < view.pages.length; i += 1) {
    let canvas = document.createElement("canvas");
    view.draw(i, canvas, PRINT_SCALE);
    if (upright && canvas.width > canvas.height) canvas = turned(canvas);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.92));
    out.push({ bytes: new Uint8Array(await blob.arrayBuffer()), blob, width: canvas.width, height: canvas.height, paper: { w: canvas.width / PRINT_SCALE, h: canvas.height / PRINT_SCALE } });
  }
  return out;
}

/** 가로로 긴 쪽은 세워서 인쇄한다. */
function turned(canvas) {
  const out = document.createElement("canvas");
  out.width = canvas.height;
  out.height = canvas.width;
  const ctx = out.getContext("2d");
  ctx.translate(out.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(canvas, 0, 0);
  return out;
}

export const safeName = (s) => s.replace(/[\\/:*?"<>|\n]+/g, " ").trim().slice(0, 60) || "문서";

export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export const hwpxBlob = (view) => new Blob([view.bytes], { type: "application/hwp+zip" });
export const pdfBlob = async (views) => buildPdf((await Promise.all(views.map(pageImages))).flat());

/** 모든 문서를 HWPX 와 PDF 로 묶는다. */
export async function bundle(items) {
  const files = {};
  for (const { title, view } of items) {
    const name = safeName(title);
    files[`${name}.hwpx`] = [view.bytes, { level: 0 }];
    files[`${name}.pdf`] = [new Uint8Array(await (await pdfBlob([view])).arrayBuffer()), { level: 0 }];
  }
  return new Blob([zipSync(files)], { type: "application/zip" });
}

/** 이 화면 대신 쪽 그림만 종이에 찍히게 하고 인쇄 창을 연다. */
export async function printViews(views) {
  const images = (await Promise.all(views.map((v) => pageImages(v, { upright: true })))).flat();
  const sheet = document.createElement("div");
  sheet.className = "il-print";
  sheet.innerHTML = "<style>.il-print{display:none}@media print{@page{size:A4;margin:0}html,body{overflow:visible!important;height:auto!important;background:#fff!important}body>:not(.il-print){display:none!important}.il-print{display:block}.il-print img{display:block;width:210mm;height:296.9mm;object-fit:contain;break-after:page}.il-print img:last-child{break-after:auto}}</style>";
  const urls = images.map((i) => URL.createObjectURL(i.blob));
  await Promise.all(urls.map((url) => {
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    sheet.append(img);
    return img.decode();
  }));
  document.querySelector(".il-print")?.remove();
  document.body.append(sheet);
  // 휴대폰은 인쇄 창을 띄운 채 afterprint 를 먼저 보내기도 해서, 넉넉히 기다렸다 치운다.
  window.addEventListener("afterprint", () => setTimeout(() => {
    urls.forEach((u) => URL.revokeObjectURL(u));
    sheet.remove();
  }, 60_000), { once: true });
  window.print();
}
