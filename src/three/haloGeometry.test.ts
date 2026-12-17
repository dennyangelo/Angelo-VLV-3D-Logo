import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBeveledBandProfile,
  createSculptedHaloGeometry,
} from './haloGeometry';

test('buildBeveledBandProfile creates symmetric chamfered luxury ring cross-section with unit normals', () => {
  const pts = buildBeveledBandProfile(0.056, 0.036, 4);
  assert.equal(pts.length, 20);

  let maxR = -Infinity;
  let minR = Infinity;
  let maxY = -Infinity;
  let minY = Infinity;
  for (const p of pts) {
    if (p.r > maxR) maxR = p.r;
    if (p.r < minR) minR = p.r;
    if (p.y > maxY) maxY = p.y;
    if (p.y < minY) minY = p.y;
    const nLen = Math.hypot(p.nr, p.ny);
    assert.ok(Math.abs(nLen - 1) < 1e-6);
  }
  assert.ok(Math.abs(maxR - 0.028) < 1e-6);
  assert.ok(Math.abs(minR + 0.028) < 1e-6);
  assert.ok(Math.abs(maxY - 0.018) < 1e-6);
  assert.ok(Math.abs(minY + 0.018) < 1e-6);
});

test('createSculptedHaloGeometry outputs finite outward-wound geometry with exact drawRange stride', () => {
  const res = createSculptedHaloGeometry({
    radius: 0.35,
    bandWidth: 0.058,
    bandHeight: 0.038,
    tubularSegments: 128,
  });

  const pos = res.geometry.attributes.position;
  const idx = res.geometry.index;
  assert.ok(idx);
  assert.equal(idx.count, res.tubularSegments * res.indicesPerSegment);
  assert.equal(res.indicesPerSegment, res.profileSegments * 6);

  // Verify every vertex is finite and lies cleanly within [radius - hw, radius + hw]
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    const radial = Math.hypot(x, z);
    assert.ok(radial >= 0.35 - 0.03 && radial <= 0.35 + 0.03);
    assert.ok(Math.abs(y) <= 0.02);
  }

  // Verify normals point outward on average from the ring centerline
  const norm = res.geometry.attributes.normal;
  let outwardScore = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const radial = Math.hypot(x, z) || 1;
    const cx = (x / radial) * 0.35;
    const cz = (z / radial) * 0.35;
    const dx = x - cx;
    const dy = y;
    const dz = z - cz;
    outwardScore +=
      dx * norm.getX(i) + dy * norm.getY(i) + dz * norm.getZ(i);
  }
  assert.ok(outwardScore > 0);
  res.geometry.dispose();
});
