import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPinchGesture,
  clampMapTransform,
  computeMapViewBox,
  MAP_MAX_SCALE,
  MAP_MIN_SCALE,
  panMapBy,
  zoomMapAtPoint,
} from './mapViewport';

test('clampMapTransform enforces scale limits and keeps map inside viewport bounds', () => {
  const clamped = clampMapTransform({ scale: 0.5, tx: 100, ty: -50 }, 400, 300);
  assert.deepEqual(clamped, { scale: MAP_MIN_SCALE, tx: 0, ty: 0 });

  const zoomed = clampMapTransform({ scale: 10, tx: -5000, ty: 50 }, 400, 300);
  assert.equal(zoomed.scale, MAP_MAX_SCALE);
  assert.equal(zoomed.tx, 400 - 400 * MAP_MAX_SCALE);
  assert.equal(zoomed.ty, 0);
});

test('zoomMapAtPoint preserves the focal point under the cursor or tap', () => {
  const start = { scale: 1, tx: 0, ty: 0 };
  const next = zoomMapAtPoint(start, 2, 200, 150, 400, 300);
  assert.deepEqual(next, { scale: 2, tx: -200, ty: -150 });

  // Zooming back out to 1x resets translation cleanly to (0, 0)
  const reset = zoomMapAtPoint(next, 1, 200, 150, 400, 300);
  assert.deepEqual(reset, { scale: 1, tx: 0, ty: 0 });
});

test('panMapBy moves smoothly within zoomed boundaries', () => {
  const zoomed = { scale: 2, tx: -100, ty: -80 };
  const panned = panMapBy(zoomed, 40, -50, 400, 300);
  assert.deepEqual(panned, { scale: 2, tx: -60, ty: -130 });

  const clamped = panMapBy(zoomed, 500, 500, 400, 300);
  assert.deepEqual(clamped, { scale: 2, tx: 0, ty: 0 });
});

test('applyPinchGesture doubles scale when finger distance doubles around center', () => {
  const start = { scale: 1, tx: 0, ty: 0 };
  const result = applyPinchGesture(
    start,
    { x: 150, y: 150 },
    { x: 250, y: 150 },
    { x: 100, y: 150 },
    { x: 300, y: 150 },
    400,
    300
  );
  assert.equal(result.scale, 2);
  assert.equal(result.tx, -200);
  assert.equal(result.ty, -150);
});

test('computeMapViewBox maps viewport transform to exact native SVG viewBox', () => {
  assert.deepEqual(computeMapViewBox({ scale: 1, tx: 0, ty: 0 }, 400, 300), {
    x: 0,
    y: 0,
    width: 720,
    height: 550,
  });

  // At 2x zoom centered in a 400x300 viewport (tx=-200, ty=-150), viewBox is centered 360x275
  assert.deepEqual(computeMapViewBox({ scale: 2, tx: -200, ty: -150 }, 400, 300), {
    x: 180,
    y: 137.5,
    width: 360,
    height: 275,
  });
});
