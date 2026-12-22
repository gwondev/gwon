import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { animate, useReducedMotion } from "framer-motion";
import Icon from "../halmal/Icon";

// 종이. 문서를 쪽마다 캔버스에 그리고, 그 위에 누를 수 있는 칸을 얹는다.
// 내용이 바뀌면 카메라가 그 칸으로 가고, 펜이 지나간 자리에 새 글자가 나타난다.

const PAD = 28; // 종이 둘레 여백과 쪽 사이. 단위는 모두 종이 px(A4 폭 794)
const DRAW_SCALE = 2;
const HOLD_MS = 5000; // 사람이 손댄 뒤에는 이만큼 카메라가 끼어들지 않는다
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const pct = (v) => `${v * 100}%`;
const A4 = [{ width: 793.7, height: 1122.5 }];

const union = (list) => {
  const x = Math.min(...list.map((r) => r.x));
  const y = Math.min(...list.map((r) => r.y));
  return { x, y, w: Math.max(...list.map((r) => r.x + r.w)) - x, h: Math.max(...list.map((r) => r.y + r.h)) - y };
};
const moved = (a, b) => !a || !b || a.page !== b.page || Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5;

/** 바뀐 쪽만 다시 그리려고, 값이나 자리가 달라진 칸이 있는 쪽을 모은다. */
function dirtyPages(before, after) {
  const all = after.pages.map((_, i) => i);
  if (!before || after.doc.kind !== "form" || before.pages.length !== after.pages.length) return all;
  const pages = new Set();
  for (const [id, r] of after.rects) {
    const old = before.rects.get(id);
    if (before.doc.values[id] !== after.doc.values[id] || moved(old, r)) {
      pages.add(r.page);
      if (old) pages.add(old.page);
    }
  }
  return [...pages];
}

function put(parent, className, box, page) {
  const el = document.createElement("div");
  el.className = className;
  Object.assign(el.style, { left: pct(box.x / page.width), top: pct(box.y / page.height), width: pct(box.w / page.width), height: pct(box.h / page.height) });
  parent.append(el);
  return el;
}

/** 붙임 문서는 칸이 없어서, 앞뒤 그림을 작게 줄여 견줘 바뀐 줄을 찾는다. */
function changedRows(before, after, page) {
  const shrink = (c) => {
    const s = document.createElement("canvas");
    s.width = 80;
    s.height = 113;
    const ctx = s.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(c, 0, 0, 80, 113);
    return ctx.getImageData(0, 0, 80, 113).data;
  };
  const a = shrink(before);
  const b = shrink(after);
  const rows = [];
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) rows.push(Math.floor(i / 320));
  if (!rows.length) return null;
  const k = page.height / 113;
  return { x: 0, y: Math.max(0, rows[0] - 1) * k, w: page.width, h: Math.min(113, rows.at(-1) - rows[0] + 3) * k };
}

const copyOf = (canvas) => {
  const c = document.createElement("canvas");
  c.width = canvas.width;
  c.height = canvas.height;
  c.getContext("2d").drawImage(canvas, 0, 0);
  return c;
};

/** 옛 글자를 덮개로 남겨 두고, 펜이 지나가는 대로 걷어 낸다. */
function reveal(fx, canvas, page, box, { delay, down, blank }) {
  const cover = put(fx, `il-cover ${down ? "is-down" : ""}`, box, page);
  const old = document.createElement("canvas");
  const k = canvas.width / page.width;
  old.width = Math.max(1, Math.round(box.w * k));
  old.height = Math.max(1, Math.round(box.h * k));
  const ctx = old.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, old.width, old.height);
  if (!blank) ctx.drawImage(canvas, -box.x * k, -box.y * k);
  cover.append(old);
  const pen = put(fx, `il-pen ${down ? "is-down" : ""}`, box, page);
  for (const el of [cover, pen]) {
    el.style.animationDelay = `${delay}ms`;
    el.addEventListener("animationend", () => el.remove());
  }
}

function glow(fx, page, box, delay) {
  const el = put(fx, "il-glow", box, page);
  el.style.animationDelay = `${delay}ms`;
  el.addEventListener("animationend", () => el.remove());
}

const Paper = forwardRef(function Paper({ ws, state, ready, poster, readOnly = false, editing = null, onSlot, inset = 0, children }, ref) {
  const doc = ready ? state.docs.find((d) => d.id === state.active) : null;
  const view = doc ? ws.view(doc.id) : null;
  const pages = view?.pages || A4;
  const reduce = useReducedMotion();
  const scroller = useRef(null);
  const board = useRef(null);
  const canvases = useRef([]);
  const fxs = useRef([]);
  const drawn = useRef({ id: null, view: null });
  const cam = useRef({ z: 0, x: 0, y: 0, fit: true });
  const motion = useRef(null);
  const heldAt = useRef(0);
  const [zoomed, setZoomed] = useState(false);

  const size = useMemo(() => {
    const tops = pages.map((_, i) => PAD + pages.slice(0, i).reduce((sum, p) => sum + p.height + PAD, 0));
    return { w: Math.max(...pages.map((p) => p.width)) + PAD * 2, h: tops.at(-1) + pages.at(-1).height + PAD, tops };
  }, [pages]);
  const sizeRef = useRef(size);
  useLayoutEffect(() => {
    sizeRef.current = size;
  }, [size]);

  // ── 카메라 ────────────────────────────────────────────────────────
  // x, y 는 화면 가운데에 놓인 종이 위의 점, z 는 배율.

  const fitZoom = useCallback(() => Math.min(scroller.current.clientWidth / sizeRef.current.w, 1.15), []);
  const place = useCallback((next) => {
    const el = scroller.current;
    const { w, h } = sizeRef.current;
    const z = clamp(next.z, fitZoom(), 3);
    const halfW = el.clientWidth / 2 / z;
    const halfH = el.clientHeight / 2 / z;
    cam.current = { ...next, z, x: halfW * 2 >= w ? w / 2 : clamp(next.x, halfW, w - halfW), y: halfH * 2 >= h ? h / 2 : clamp(next.y, halfH, h - halfH) };
    board.current.style.setProperty("--z", z);
    el.scrollLeft = cam.current.x * z - el.clientWidth / 2;
    el.scrollTop = cam.current.y * z - el.clientHeight / 2;
  }, [fitZoom]);

  const sync = useCallback(() => {
    const el = scroller.current;
    const { z } = cam.current;
    cam.current.x = (el.scrollLeft + el.clientWidth / 2) / z;
    cam.current.y = (el.scrollTop + el.clientHeight / 2) / z;
  }, []);

  const flyTo = useCallback((to) => {
    motion.current?.stop();
    sync();
    const from = { ...cam.current };
    const z = clamp(to.z, fitZoom(), 3);
    setZoomed(z > fitZoom() * 1.02);
    if (reduce) return place({ ...to, z });
    motion.current = animate(0, 1, {
      type: "spring",
      bounce: 0,
      duration: 0.6,
      onUpdate: (t) => place({ z: from.z * (z / from.z) ** t, x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, fit: to.fit }),
    });
    return undefined;
  }, [fitZoom, place, reduce, sync]);

  const showAll = useCallback((page = 0) => {
    const z = fitZoom();
    flyTo({ z, x: sizeRef.current.w / 2, y: sizeRef.current.tops[Math.min(page, sizeRef.current.tops.length - 1)] - PAD + scroller.current.clientHeight / 2 / z, fit: true });
  }, [fitZoom, flyTo]);

  /** 쪽 위의 상자가 읽기 좋은 크기로 가운데 오게 한다. */
  const lookAt = useCallback((page, box) => {
    const el = scroller.current;
    const wide = el.clientWidth > 700;
    const z = Math.min(wide ? 1.3 : 1.15, el.clientWidth / (box.w + 60), (el.clientHeight - Math.abs(inset)) / (box.h + 40));
    flyTo({ z, x: PAD + box.x + box.w / 2, y: sizeRef.current.tops[page] + box.y + box.h / 2 + inset / 2 / z, fit: false });
  }, [flyTo, inset]);

  const zoomBy = (k) => {
    sync();
    flyTo({ ...cam.current, z: cam.current.z * k, fit: false });
  };

  // 화면 크기가 바뀌면 보던 곳을 지킨다.
  useLayoutEffect(() => {
    place({ z: fitZoom(), x: 0, y: 0, fit: true });
    const watch = new ResizeObserver(() => {
      const c = cam.current;
      place(c.fit ? { ...c, z: fitZoom() } : c);
    });
    watch.observe(scroller.current);
    return () => watch.disconnect();
  }, [fitZoom, place]);

  // 손을 대면 카메라는 바로 멈추고 물러난다. 두 손가락과 Ctrl+휠로 확대한다.
  useEffect(() => {
    const el = scroller.current;
    let pinch = null;
    const hold = () => {
      heldAt.current = Date.now();
      motion.current?.stop();
    };
    const zoomAt = (z, clientX, clientY, anchor) => {
      const r = el.getBoundingClientRect();
      const next = clamp(z, fitZoom(), 3);
      place({ z: next, x: anchor.x - (clientX - r.left - r.width / 2) / next, y: anchor.y - (clientY - r.top - r.height / 2) / next, fit: next <= fitZoom() * 1.01 });
      setZoomed(next > fitZoom() * 1.02);
    };
    const pointAt = (clientX, clientY) => {
      const r = el.getBoundingClientRect();
      sync();
      return { x: cam.current.x + (clientX - r.left - r.width / 2) / cam.current.z, y: cam.current.y + (clientY - r.top - r.height / 2) / cam.current.z };
    };
    const middle = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)];
    const onWheel = (e) => {
      hold();
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomAt(cam.current.z * Math.exp(-e.deltaY / 200), e.clientX, e.clientY, pointAt(e.clientX, e.clientY));
    };
    const onStart = (e) => {
      hold();
      if (e.touches.length !== 2) return;
      const [x, y, d] = middle(e.touches);
      pinch = { d, z: cam.current.z, anchor: pointAt(x, y) };
    };
    const onMove = (e) => {
      heldAt.current = Date.now();
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const [x, y, d] = middle(e.touches);
      zoomAt((pinch.z * d) / pinch.d, x, y, pinch.anchor);
    };
    const onEnd = () => (pinch = null);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", hold);
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    return () => {
      motion.current?.stop();
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", hold);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
    };
  }, [fitZoom, place, sync]);

  useImperativeHandle(ref, () => ({
    showAll,
    goTo: (slots) => {
      const rects = slots.map((id) => view?.rects.get(id)).filter(Boolean);
      if (rects.length) lookAt(rects[0].page, union(rects.filter((r) => r.page === rects[0].page)));
    },
  }), [lookAt, showAll, view]);

  // ── 그리기 ────────────────────────────────────────────────────────

  useLayoutEffect(() => {
    if (!view) {
      drawn.current = { id: null, view: null };
      return undefined;
    }
    const before = drawn.current;
    if (before.view === view) return undefined;
    const same = before.id === doc.id;
    drawn.current = { id: doc.id, view };
    const changed = state.changed?.doc === doc.id ? state.changed : null;
    const auto = Date.now() - heldAt.current > HOLD_MS;
    const hot = (changed?.slots || []).map((id) => ({ id, r: view.rects.get(id) })).filter((s) => s.r).sort((a, b) => a.r.page - b.r.page || a.r.y - b.r.y || a.r.x - b.r.x);
    const step = Math.min(110, 900 / (hot.length || 1));
    hot.forEach(({ id, r }, i) => {
      const old = same && before.view?.rects.get(id);
      const box = old && old.page === r.page ? union([old, r]) : r;
      if (!reduce) reveal(fxs.current[r.page], canvases.current[r.page], view.pages[r.page], box, { delay: i * step, blank: !same });
      glow(fxs.current[r.page], view.pages[r.page], r, i * step);
    });
    const whole = changed && doc.kind === "attachment";
    const olds = whole && same ? canvases.current.slice(0, view.pages.length).map((c) => c && copyOf(c)) : [];

    const draw = (i) => {
      const c = canvases.current[i];
      if (!c) return;
      view.draw(i, c, DRAW_SCALE);
    };
    // 보고 있는 쪽을 먼저 그리고 나머지는 잠깐씩 틈을 두고 그린다.
    const first = hot[0]?.r.page ?? 0;
    const dirty = dirtyPages(same ? before.view : null, view).sort((a, b) => Math.abs(a - first) - Math.abs(b - first));
    const urgent = new Set([first, ...hot.map((s) => s.r.page)]);
    dirty.filter((i) => urgent.has(i)).forEach(draw);
    const rest = dirty.filter((i) => !urgent.has(i));
    let timer;
    const next = () => {
      if (!rest.length) return;
      draw(rest.shift());
      timer = setTimeout(next, 16);
    };
    timer = setTimeout(next, 60);

    // 새 붙임 문서는 인쇄되듯 위에서부터, 고친 문서는 바뀐 줄만 다시 나타난다.
    let edited = null;
    if (whole) {
      view.pages.forEach((p, i) => {
        if (rest.includes(i)) draw(rest.splice(rest.indexOf(i), 1)[0]);
        const box = olds[i] ? changedRows(olds[i], canvases.current[i], p) : { x: 0, y: 0, w: p.width, h: p.height };
        if (!box) return;
        if (olds[i]) edited ??= { page: i, box };
        if (!reduce) reveal(fxs.current[i], olds[i] || canvases.current[i], p, box, { delay: i * 200, down: true, blank: !olds[i] });
      });
    }

    if (edited && auto) lookAt(edited.page, edited.box);
    else if (hot.length && auto) {
      const page = hot.at(-1).r.page;
      const here = hot.filter((s) => s.r.page === page).map((s) => s.r);
      const all = union(here);
      lookAt(page, all.h > 420 ? here.at(-1) : all);
    } else if (!same || (changed && auto)) {
      showAll(0);
    }
    // 아직 안 그린 쪽이 있는데 새 내용이 오면 그 쪽은 다음 차례에 통째로 그려야 한다.
    return () => {
      clearTimeout(timer);
      if (rest.length) drawn.current = { id: drawn.current.id, view: null };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    const r = editing && view?.rects.get(editing.id);
    if (r) lookAt(r.page, r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id, editing?.doc]);

  const slots = view && doc.kind === "form" && !readOnly ? doc.tpl.slots.filter((s) => view.rects.has(s.id)) : [];

  return (
    <div className="il-paper">
      <div className="il-scroll" ref={scroller} tabIndex={0} role="group" aria-label="서류 화면">
        <div className="il-board" ref={board} style={{ "--w": size.w, "--h": size.h }}>
          {pages.map((p, i) => (
            <div key={`${doc?.id || "poster"}-${i}`} className="il-page" style={{ left: pct((size.w - p.width) / 2 / size.w), top: pct(size.tops[i] / size.h), width: pct(p.width / size.w), height: pct(p.height / size.h) }}>
              {view ? (
                <canvas ref={(el) => (canvases.current[i] = el)} role="img" aria-label={`${doc.title} ${i + 1}쪽`} />
              ) : (
                poster && <img src={poster} alt="다 쓴 자연재난 피해신고서 예시" />
              )}
              <div className="il-fx" ref={(el) => (fxs.current[i] = el)} aria-hidden="true" />
              {slots.filter((s) => view.rects.get(s.id).page === i).map((s) => {
                const r = view.rects.get(s.id);
                const v = doc.values[s.id];
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`il-slot ${s.private ? "is-private" : ""} ${v === undefined ? "is-empty" : ""} ${editing?.id === s.id ? "is-editing" : ""}`}
                    style={{ left: pct(r.x / p.width), top: pct(r.y / p.height), width: pct(r.w / p.width), height: pct(r.h / p.height) }}
                    aria-label={s.kind === "check" ? s.name : `${s.name}, ${v === undefined ? "빈칸" : s.private ? "적음" : v}`}
                    aria-pressed={s.kind === "check" ? v === true : undefined}
                    onClick={() => onSlot(doc, s)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {!readOnly && view && (
        <div className="il-zoom">
          <button type="button" onClick={() => zoomBy(1.35)} aria-label="크게 보기"><Icon name="plus" /></button>
          <button type="button" onClick={() => zoomBy(1 / 1.35)} disabled={!zoomed} aria-label="작게 보기"><Icon name="minus" /></button>
        </div>
      )}
      {children}
    </div>
  );
});

export default Paper;
