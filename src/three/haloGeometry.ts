import * as THREE from 'three';

export interface SculptedHaloOptions {
  /** Centerline radius of the circular 3D halo ring */
  radius: number;
  /** Radial width of the sculpted beveled gold band (outward/inward thickness) */
  bandWidth: number;
  /** Vertical thickness of the sculpted beveled gold band */
  bandHeight: number;
  /** Number of segments around the 360° ring */
  tubularSegments?: number;
  /** Profile subdivision steps per quadrant (default 9 -> 40 smooth cross-section points) */
  profileSteps?: number;
  /** Superellipse exponent (>2 gives a sculptural jewelry cushion-bevel profile, 2 = pure ellipse) */
  squirclePower?: number;
  /** Starting phase angle in radians (default Math.PI = left side) */
  startPhase?: number;
}

export interface SculptedHaloGeometryResult {
  geometry: THREE.BufferGeometry;
  tubularSegments: number;
  profileSegments: number;
  /** Index count per single tubular segment (for exact zero-allocation setDrawRange) */
  indicesPerSegment: number;
}

/**
 * Generates a closed 2D sculpted luxury jewelry signet-band cross-section
 * matching the bold, beveled architectural gold crown of the VLV logo:
 * - Superellipse cushion profile (`p = 2.35`) with subtly broad crowned top & side bevels
 *   so studio reflections roll cleanly along the rim like machined 18k gold
 * - Exact analytical outward unit normals with zero low-poly faceting even at 450% macro zoom
 */
export function buildBeveledBandProfile(
  bandWidth: number,
  bandHeight: number,
  cornerSteps = 4,
  squirclePower = 2.35
): Array<{ r: number; y: number; nr: number; ny: number }> {
  const hw = Math.max(0.0005, bandWidth * 0.5);
  const hh = Math.max(0.0005, bandHeight * 0.5);
  const p = Math.max(2.0, squirclePower);
  const exp = 2 / p;
  const normalExp = exp * (p - 1);
  // Divisible by 4 (default 20 points when cornerSteps=4) so exact extrema land at 0, π/2, π, 3π/2
  const count = Math.max(8, cornerSteps * 4 + 4);

  const pts: Array<{ r: number; y: number; nr: number; ny: number }> = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const absCa = Math.abs(ca);
    const absSa = Math.abs(sa);
    const signCa = ca < 0 ? -1 : ca > 0 ? 1 : 0;
    const signSa = sa < 0 ? -1 : sa > 0 ? 1 : 0;

    const r = hw * signCa * Math.pow(absCa, exp);
    const y = hh * signSa * Math.pow(absSa, exp);

    // Exact analytical outward unit normal of (|r|/hw)^p + (|y|/hh)^p = 1
    const rawNr = (signCa * Math.pow(absCa, normalExp)) / hw;
    const rawNy = (signSa * Math.pow(absSa, normalExp)) / hh;
    const len = Math.hypot(rawNr, rawNy) || 1;
    pts.push({ r, y, nr: rawNr / len, ny: rawNy / len });
  }
  return pts;
}

/**
 * Builds a high-precision procedural 3D sculpted beveled-band ring BufferGeometry
 * whose index layout is strictly ordered segment-by-segment around the 360° circle
 * so `geometry.setDrawRange(startSeg * indicesPerSegment, spanSegs * indicesPerSegment)`
 * animates smoothly at 60 FPS with zero allocations.
 */
export function createSculptedHaloGeometry(
  options: SculptedHaloOptions
): SculptedHaloGeometryResult {
  const {
    radius,
    bandWidth,
    bandHeight,
    tubularSegments = 320,
    profileSteps = 9,
    squirclePower = 2.35,
    startPhase = Math.PI,
  } = options;

  const profile = buildBeveledBandProfile(
    bandWidth,
    bandHeight,
    profileSteps,
    squirclePower
  );
  const profileCount = profile.length;
  const ringVerts = profileCount + 1;
  const totalVerts = (tubularSegments + 1) * ringVerts;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    const theta = startPhase + u * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    for (let j = 0; j <= profileCount; j++) {
      const p = profile[j % profileCount];
      const v = j / profileCount;
      const idx = i * ringVerts + j;

      const rad = radius + p.r;
      positions[idx * 3] = cosT * rad;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = sinT * rad;

      const nx = cosT * p.nr;
      const ny = p.ny;
      const nz = sinT * p.nr;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals[idx * 3] = nx / nLen;
      normals[idx * 3 + 1] = ny / nLen;
      normals[idx * 3 + 2] = nz / nLen;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  const indicesPerSegment = profileCount * 6;
  const indices = new Uint32Array(tubularSegments * indicesPerSegment);
  let ptr = 0;
  for (let i = 0; i < tubularSegments; i++) {
    const row0 = i * ringVerts;
    const row1 = (i + 1) * ringVerts;
    for (let j = 0; j < profileCount; j++) {
      const a = row0 + j;
      const b = row1 + j;
      const c = row1 + j + 1;
      const d = row0 + j + 1;
      // Outward-facing CCW winding
      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = c;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();

  return {
    geometry,
    tubularSegments,
    profileSegments: profileCount,
    indicesPerSegment,
  };
}
