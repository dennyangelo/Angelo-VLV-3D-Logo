import * as THREE from 'three';

/**
 * Pure, dependency-free Blender "Auto-Smooth" (crease-angle smooth normal) kernel.
 * Works directly on raw non-indexed triangle position buffers (such as THREE.ExtrudeGeometry),
 * smoothing normals seamlessly across curved side walls & rounded bevels (angle <= creaseAngleDeg)
 * while preserving crisp knife-edge creases on flat caps and sharp serif corners.
 */
export function computeCreasedSmoothNormalsFromPositions(
  positions: ArrayLike<number>,
  creaseAngleDeg = 46
): Float32Array {
  const vertCount = Math.floor(positions.length / 3);
  const triCount = Math.floor(vertCount / 3);
  const normals = new Float32Array(vertCount * 3);
  if (triCount === 0) return normals;

  const cosThreshold = Math.cos((creaseAngleDeg * Math.PI) / 180);

  // 1. Compute unit face normal AND area-weighted face normal per triangle
  const faceNx = new Float32Array(triCount);
  const faceNy = new Float32Array(triCount);
  const faceNz = new Float32Array(triCount);
  const areaNx = new Float32Array(triCount);
  const areaNy = new Float32Array(triCount);
  const areaNz = new Float32Array(triCount);

  // 2. Bucket vertex indices by quantized spatial coordinate
  const buckets = new Map<string, number[]>();
  const quant = 10000;

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;

    const ax = positions[i0 * 3];
    const ay = positions[i0 * 3 + 1];
    const az = positions[i0 * 3 + 2];
    const bx = positions[i1 * 3];
    const by = positions[i1 * 3 + 1];
    const bz = positions[i1 * 3 + 2];
    const cx = positions[i2 * 3];
    const cy = positions[i2 * 3 + 1];
    const cz = positions[i2 * 3 + 2];

    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;

    // Cross product magnitude = 2 * triangle area (natural area weighting)
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const len = Math.hypot(nx, ny, nz);

    areaNx[t] = nx;
    areaNy[t] = ny;
    areaNz[t] = nz;

    if (len > 1e-12) {
      faceNx[t] = nx / len;
      faceNy[t] = ny / len;
      faceNz[t] = nz / len;
    } else {
      faceNz[t] = 1;
    }

    for (let k = 0; k < 3; k++) {
      const vi = i0 + k;
      const key = `${Math.round(positions[vi * 3] * quant)},${Math.round(
        positions[vi * 3 + 1] * quant
      )},${Math.round(positions[vi * 3 + 2] * quant)}`;
      const list = buckets.get(key);
      if (list) list.push(vi);
      else buckets.set(key, [vi]);
    }
  }

  // 3. For each vertex, average area-weighted normals of co-located triangles within creaseAngleDeg
  buckets.forEach((indices) => {
    const m = indices.length;
    for (let a = 0; a < m; a++) {
      const vi = indices[a];
      const ti = Math.floor(vi / 3);
      const refX = faceNx[ti];
      const refY = faceNy[ti];
      const refZ = faceNz[ti];

      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let b = 0; b < m; b++) {
        const tj = Math.floor(indices[b] / 3);
        const dot = refX * faceNx[tj] + refY * faceNy[tj] + refZ * faceNz[tj];
        if (dot >= cosThreshold) {
          sx += areaNx[tj];
          sy += areaNy[tj];
          sz += areaNz[tj];
        }
      }

      const len = Math.hypot(sx, sy, sz);
      const off = vi * 3;
      if (len > 1e-12) {
        normals[off] = sx / len;
        normals[off + 1] = sy / len;
        normals[off + 2] = sz / len;
      } else {
        normals[off] = refX;
        normals[off + 1] = refY;
        normals[off + 2] = refZ;
      }
    }
  });

  return normals;
}

/**
 * Applies crease-angle smooth vertex normals to any Three.js BufferGeometry
 * (eliminates flat polygon facet banding on curved ExtrudeGeometry metallic walls
 * while preserving crisp 90° edges on flat caps and sharp corners).
 */
export function applyCreasedSmoothNormals(
  geometry: THREE.BufferGeometry,
  creaseAngleDeg = 46
): void {
  const srcGeo = geometry.index ? geometry.toNonIndexed() : geometry;
  const posAttr = srcGeo.attributes.position;
  const smoothNormals = computeCreasedSmoothNormalsFromPositions(
    posAttr.array as Float32Array,
    creaseAngleDeg
  );

  if (srcGeo !== geometry) {
    // Copy non-indexed buffers back only if caller passed an indexed geometry
    geometry.setIndex(null);
    geometry.setAttribute('position', posAttr);
    if (srcGeo.attributes.uv) {
      geometry.setAttribute('uv', srcGeo.attributes.uv);
    }
    srcGeo.dispose();
  }

  geometry.setAttribute('normal', new THREE.BufferAttribute(smoothNormals, 3));
  geometry.attributes.normal.needsUpdate = true;
}
