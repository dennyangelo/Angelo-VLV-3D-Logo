import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCreasedSmoothNormalsFromPositions } from './geometrySmooth';

test('computeCreasedSmoothNormalsFromPositions blends smooth curved wall faces below crease angle', () => {
  // Two triangles sharing an edge along X=0 (bent by 20 degrees around Y axis)
  const angle = (20 * Math.PI) / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Tri 1: in XY plane (normal = (0, 0, 1))
  // Tri 2: tilted by 20 deg around Y (normal = (sin20, 0, cos20))
  const positions = new Float32Array([
    // Tri 1
    -1, 0, 0,
    0, 0, 0,
    0, 1, 0,
    // Tri 2 (shares (0,0,0) and (0,1,0))
    0, 0, 0,
    c, 0, -s,
    0, 1, 0,
  ]);

  const normals = computeCreasedSmoothNormalsFromPositions(positions, 46);
  // Shared vertex at index 1 (tri 1) and index 3 (tri 2) should have identical smooth blended normals
  assert.ok(Math.abs(normals[1 * 3] - normals[3 * 3]) < 1e-5);
  assert.ok(Math.abs(normals[1 * 3 + 2] - normals[3 * 3 + 2]) < 1e-5);
  // Blended X normal should be strictly positive (halfway between 0 and sin(20°))
  assert.ok(normals[1 * 3] > 0.14 && normals[1 * 3] < 0.22);
});

test('computeCreasedSmoothNormalsFromPositions preserves sharp 90-degree cap-to-wall creases', () => {
  // Tri 1 on front cap (normal = (0,0,1)), Tri 2 on perpendicular side wall (normal = (1,0,0))
  const positions = new Float32Array([
    // Tri 1 (XY plane, +Z normal)
    -1, 0, 0,
    0, 0, 0,
    0, 1, 0,
    // Tri 2 (YZ plane, +X normal)
    0, 0, 0,
    0, 0, -1,
    0, 1, 0,
  ]);

  const normals = computeCreasedSmoothNormalsFromPositions(positions, 46);
  // Vertex 1 belongs to cap -> must remain pure (0, 0, 1)
  assert.ok(Math.abs(normals[1 * 3] - 0) < 1e-5);
  assert.ok(Math.abs(normals[1 * 3 + 2] - 1) < 1e-5);
  // Vertex 3 belongs to perpendicular wall -> must remain pure (1, 0, 0)
  assert.ok(Math.abs(normals[3 * 3] - 1) < 1e-5);
  assert.ok(Math.abs(normals[3 * 3 + 2] - 0) < 1e-5);
});
