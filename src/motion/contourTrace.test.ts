import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dilateEdgeColorsRgba,
  taubinSmoothClosed,
  traceSmoothShapesFromMask,
  traceSmoothShapesFromRgba,
} from './contourTrace';

test('traceSmoothShapesFromRgba extracts outer ring and inner transparent hole with silky radial smoothness', () => {
  const size = 160;
  const rgba = new Uint8ClampedArray(size * size * 4);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Draw a hollow donut (outer radius 56, inner hole radius 28)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x - cx, y - cy);
      if (r <= 56 && r >= 28) {
        const off = (y * size + x) * 4;
        rgba[off] = 240;
        rgba[off + 1] = 236;
        rgba[off + 2] = 228;
        rgba[off + 3] = 255;
      }
    }
  }

  const span = 2.8;
  const shapes = traceSmoothShapesFromRgba(rgba, size, size, span, 160);
  assert.equal(shapes.length, 1);
  assert.ok(shapes[0].outer.length >= 24);
  assert.equal(shapes[0].holes.length, 1);
  assert.ok(shapes[0].holes[0].length >= 16);

  // Verify zero shrinkage and ultra-smooth radial precision on the traced outer circle
  const expectedOuterR = (56 / size) * span;
  let maxErr = 0;
  for (const pt of shapes[0].outer) {
    const r = Math.hypot(pt.x, pt.y);
    maxErr = Math.max(maxErr, Math.abs(r - expectedOuterR));
  }
  assert.ok(
    maxErr < 0.04,
    `Expected ultra-smooth outer radius within 0.04, got ${maxErr.toFixed(4)}`
  );
});

test('taubinSmoothClosed eliminates grid jitter while locking sharp calligraphic tips', () => {
  // Build an equilateral triangle with noisy edge jitter along each straight side
  const corners = [
    { x: 0, y: 100 },
    { x: -86.6, y: -50 },
    { x: 86.6, y: -50 },
  ];
  const pts: Array<{ x: number; y: number }> = [];
  const perSide = 24;
  for (let s = 0; s < 3; s++) {
    const a = corners[s];
    const b = corners[(s + 1) % 3];
    const nx = -(b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y);
    const ny = (b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y);
    for (let k = 0; k < perSide; k++) {
      const t = k / perSide;
      const jitter = k === 0 ? 0 : (k % 2 === 0 ? 1.2 : -1.2);
      pts.push({
        x: a.x + (b.x - a.x) * t + nx * jitter,
        y: a.y + (b.y - a.y) * t + ny * jitter,
      });
    }
  }

  const smoothed = taubinSmoothClosed(pts, 18, 44, 3);
  // Sharp top apex (index 0) must stay crisp and locked (not rounded down)
  assert.ok(
    Math.hypot(smoothed[0].x - 0, smoothed[0].y - 100) < 0.5,
    'Sharp corner tip must remain locked'
  );
  // Mid-edge jitter must be dramatically attenuated
  const midIdx = Math.floor(perSide / 2);
  const a = corners[0];
  const b = corners[1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const perpErr =
    Math.abs((smoothed[midIdx].x - a.x) * dy - (smoothed[midIdx].y - a.y) * dx) /
    len;
  assert.ok(
    perpErr < 0.25,
    `Expected edge jitter to smooth below 0.25, got ${perpErr.toFixed(4)}`
  );
});

test('traceSmoothShapesFromMask supports continuous scalar masks for two-tone ivory/gold separation', () => {
  const size = 96;
  const mask = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - 48, y - 48);
      // Smooth anti-aliased edge around radius 28
      mask[y * size + x] = Math.max(0, Math.min(1, 29 - d));
    }
  }
  const shapes = traceSmoothShapesFromMask(mask, size, size, 2.8, 96);
  assert.equal(shapes.length, 1);
  assert.ok(shapes[0].outer.length >= 16);
});

test('dilateEdgeColorsRgba bleeds foreground ivory/gold into transparent neighbors to eliminate dark bevel fringes', () => {
  const w = 16;
  const h = 16;
  const data = new Uint8ClampedArray(w * h * 4);

  const centerOff = (8 * w + 8) * 4;
  data[centerOff] = 224;
  data[centerOff + 1] = 180;
  data[centerOff + 2] = 72;
  data[centerOff + 3] = 255;

  dilateEdgeColorsRgba(data, w, h, 3);

  const neighborOff = (8 * w + 9) * 4;
  assert.equal(data[neighborOff], 224);
  assert.equal(data[neighborOff + 1], 180);
  assert.equal(data[neighborOff + 2], 72);
  assert.equal(data[neighborOff + 3], 255);
});
