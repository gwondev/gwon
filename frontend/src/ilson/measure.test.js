import assert from "node:assert/strict";
import test from "node:test";
import { averageFix, farthest, fromPyeong, isConvexQuad, measureLand, measurePhoto, sizeText, toPyeong } from "./measure.js";

// 실제 휴대폰 사진을 흉내 낸다: 기울어진 평면 위의 점(cm) → 사진(px)
const PHOTO = { width: 1568, height: 1176 };
const F = (26 / 43.27) * Math.hypot(PHOTO.width, PHOTO.height);
function shoot({ distance, pitch = 0, yaw = 0, noise = 0, seed = 1 }) {
  let s = seed;
  const jitter = () => ((s = (s * 48271) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
  const [cp, sp, cw, sw] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
  return ({ x, y }) => {
    const z = -sw * x + cw * sp * y + distance;
    return { x: 784 + (F * (cw * x + sw * sp * y)) / z + jitter(), y: 588 + (F * cp * y) / z + jitter() };
  };
}
const rect = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const measure = (cam, ref, target, over) => measurePhoto({ photo: PHOTO, corners: ref.map(cam), points: target.map(cam), reference: "a4", shape: "length", ...over });

test("정면에서 찍은 사진의 길이와 넓이를 잰다", () => {
  const cam = shoot({ distance: 200 });
  const line = measure(cam, rect(30, 20, 29.7, 21), [{ x: -80, y: -30 }, { x: 40, y: -30 }]);
  near(line.value, 120, 0.5);
  assert.ok(line.error > 0.5 && line.error < 20, `오차 ${line.error}`);
  const area = measure(cam, rect(30, 20, 29.7, 21), rect(-80, -60, 100, 80), { shape: "area" });
  near(area.value, 0.8, 0.01);
});

test("비스듬히 찍어도 기준 물건이 크면 맞는다", () => {
  const cam = shoot({ distance: 90, pitch: 0.5, yaw: -0.3 });
  const line = measure(cam, rect(-10, -5, 29.7, 21), [{ x: -30, y: -20 }, { x: 30, y: 25 }]);
  near(line.value, 75, 3);
  assert.ok(Math.abs(line.value - 75) < line.error);
});

test("세로로 놓은 종이도 알아본다", () => {
  near(measure(shoot({ distance: 150 }), rect(0, 0, 21, 29.7), [{ x: -60, y: 0 }, { x: -20, y: 0 }]).value, 40, 0.5);
});

test("종이가 작게 찍히고 손이 떨려도 참값은 오차 범위 안에 있다", () => {
  let inside = 0;
  let worst = 0;
  const all = 60;
  for (let i = 0; i < all; i += 1) {
    const cam = shoot({ distance: 450, pitch: ((i % 5) - 2) * 0.12, yaw: ((i % 7) - 3) * 0.09, noise: 2.5, seed: i + 7 });
    const got = measure(cam, rect(120, 40, 21, 29.7), [{ x: -150, y: -40 }, { x: 80, y: 20 }]);
    const truth = Math.hypot(230, 60);
    if (Math.abs(got.value - truth) <= got.error) inside += 1;
    worst = Math.max(worst, got.error / got.value);
  }
  assert.ok(inside >= all * 0.9, `${inside}/${all}`);
  assert.ok(worst < 0.33, `가장 큰 오차 ${worst}`);
});

test("기준 물건이 작을수록 오차가 커진다", () => {
  const cam = shoot({ distance: 200 });
  const target = [{ x: -80, y: -30 }, { x: 40, y: -30 }];
  assert.ok(measure(cam, rect(30, 20, 8.56, 5.398), target, { reference: "card" }).error > measure(cam, rect(30, 20, 29.7, 21), target).error);
});

test("잴 수 없는 점은 거절한다", () => {
  const good = rect(200, 200, 400, 280);
  const crossed = [good[0], good[2], good[1], good[3]];
  const base = { photo: PHOTO, reference: "a4" };
  assert.equal(isConvexQuad(crossed), false);
  assert.equal(measurePhoto({ ...base, corners: crossed, points: good, shape: "area" }), null);
  assert.equal(measurePhoto({ ...base, corners: good, points: [good[0]], shape: "length" }), null);
  assert.equal(measurePhoto({ ...base, corners: good, points: [good[0], good[0]], shape: "length" }), null);
});

test("둘레를 찍은 점에서 가장 긴 쪽을 잰다", () => {
  const tear = [[-80, 118], [-37, 122], [10, 127], [55, 122], [80, 110], [40, 94], [-18, 97], [-60, 105]].map(([x, y]) => ({ x: x + 30, y: y - 110 }));
  const cam = shoot({ distance: 260, yaw: 0.2 });
  const [left, right] = farthest(tear.map(cam));
  assert.deepEqual([left, right], [tear[0], tear[4]].map(cam));
  near(measure(cam, rect(95, -8, 21, 29.7), tear, { points: [left, right] }).value, 160.2, 3);
  assert.deepEqual(farthest([]), []);
});

test("걸으며 찍은 네 모서리로 밭 넓이를 구한다", () => {
  const lat = 35.15;
  const m = 1 / 111_195.08; // 위도 1m
  const k = m / Math.cos((lat * Math.PI) / 180);
  const corner = (x, y) => ({ lat: lat + y * m, lon: 127.7 + x * k, accuracy: 3 });
  const land = measureLand([corner(0, 0), corner(50, 0), corner(50, 20), corner(0, 20)]);
  near(land.value, 1000, 1);
  assert.ok(land.error > 50 && land.error < 250);
  assert.equal(measureLand([corner(0, 0), corner(1, 1)]), null);
});

test("정확한 위치에 무게를 둔다", () => {
  const fix = averageFix([{ lat: 35, lon: 127, accuracy: 4 }, { lat: 35.00001, lon: 127, accuracy: 4 }, { lat: 36, lon: 128, accuracy: 60 }]);
  near(fix.lat, 35.000005, 1e-9);
  assert.equal(fix.accuracy, 4);
});

test("오차에 맞게 자릿수를 줄여 보여 준다", () => {
  assert.deepEqual(sizeText({ value: 62.37, error: 1.8 }, "length"), { main: "약 62cm", range: "±2cm" });
  assert.deepEqual(sizeText({ value: 312.4, error: 6 }, "length"), { main: "약 3.12m", range: "±0.06m" });
  assert.deepEqual(sizeText({ value: 1.234, error: 0.2 }, "area"), { main: "약 1.2㎡", range: "±0.2㎡" });
  assert.equal(sizeText({ value: 1003.2, error: 113 }, "area").main, "약 1,003㎡");
  assert.equal(toPyeong(3305.8), 1000);
  assert.equal(fromPyeong(300), 992);
});
