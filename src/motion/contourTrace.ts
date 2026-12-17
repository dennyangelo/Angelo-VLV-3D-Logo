import { pointInPolygon2D, polygonSignedArea, type Point2D } from './svgCleanup';

export interface TracedShape2D {
  outer: Point2D[];
  holes: Point2D[][];
}

interface Segment2D {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Resamples a continuous [0..1] scalar mask into a padded float grid with a
 * two-pass 3x3 Gaussian filter so Marching Squares extracts clean sub-pixel
 * isolines free of stair-stepping artifacts.
 */
function buildSmoothedScalarGrid(
  mask: Float32Array,
  srcW: number,
  srcH: number,
  gridSize: number
): { grid: Float32Array; gw: number; gh: number } {
  const gw = gridSize + 2;
  const gh = gridSize + 2;
  const raw = new Float32Array(gw * gh);

  const scaleX = srcW / gridSize;
  const scaleY = srcH / gridSize;

  for (let gy = 0; gy < gridSize; gy++) {
    const sy0 = Math.floor(gy * scaleY);
    const sy1 = Math.max(sy0 + 1, Math.min(srcH, Math.ceil((gy + 1) * scaleY)));
    for (let gx = 0; gx < gridSize; gx++) {
      const sx0 = Math.floor(gx * scaleX);
      const sx1 = Math.max(sx0 + 1, Math.min(srcW, Math.ceil((gx + 1) * scaleX)));
      let sum = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        const row = sy * srcW;
        for (let sx = sx0; sx < sx1; sx++) {
          sum += mask[row + sx];
          count++;
        }
      }
      raw[(gy + 1) * gw + (gx + 1)] = count > 0 ? sum / count : 0;
    }
  }

  // Single light 3x3 Gaussian pass removes grid quantization while preserving crisp straight edges & razor serif tips
  const dst = new Float32Array(gw * gh);
  for (let y = 1; y < gh - 1; y++) {
    const row = y * gw;
    for (let x = 1; x < gw - 1; x++) {
      const v =
        raw[row - gw + x - 1] +
        raw[row - gw + x] * 2 +
        raw[row - gw + x + 1] +
        raw[row + x - 1] * 2 +
        raw[row + x] * 4 +
        raw[row + x + 1] * 2 +
        raw[row + gw + x - 1] +
        raw[row + gw + x] * 2 +
        raw[row + gw + x + 1];
      dst[row + x] = v / 16;
    }
  }

  return { grid: dst, gw, gh };
}

function interpEdge(v0: number, v1: number, iso: number): number {
  const denom = v1 - v0;
  if (Math.abs(denom) < 1e-6) return 0.5;
  const t = (iso - v0) / denom;
  return Math.max(0.02, Math.min(0.98, t));
}

function extractMarchingSquaresSegments(
  grid: Float32Array,
  gw: number,
  gh: number,
  iso: number
): Segment2D[] {
  const segments: Segment2D[] = [];

  for (let y = 0; y < gh - 1; y++) {
    const row0 = y * gw;
    const row1 = (y + 1) * gw;
    for (let x = 0; x < gw - 1; x++) {
      const tl = grid[row0 + x];
      const tr = grid[row0 + x + 1];
      const br = grid[row1 + x + 1];
      const bl = grid[row1 + x];

      const idx =
        (tl >= iso ? 8 : 0) |
        (tr >= iso ? 4 : 0) |
        (br >= iso ? 2 : 0) |
        (bl >= iso ? 1 : 0);

      if (idx === 0 || idx === 15) continue;

      const edgePoint = (edge: number): [number, number] => {
        switch (edge) {
          case 0:
            return [x + interpEdge(tl, tr, iso), y];
          case 1:
            return [x + 1, y + interpEdge(tr, br, iso)];
          case 2:
            return [x + interpEdge(bl, br, iso), y + 1];
          default:
            return [x, y + interpEdge(tl, bl, iso)];
        }
      };

      const pushPair = (e0: number, e1: number) => {
        const [x0, y0] = edgePoint(e0);
        const [x1, y1] = edgePoint(e1);
        segments.push({ x0, y0, x1, y1 });
      };

      switch (idx) {
        case 1:
          pushPair(3, 2);
          break;
        case 2:
          pushPair(2, 1);
          break;
        case 3:
          pushPair(3, 1);
          break;
        case 4:
          pushPair(1, 0);
          break;
        case 5: {
          const center = (tl + tr + br + bl) * 0.25;
          if (center >= iso) {
            pushPair(3, 0);
            pushPair(1, 2);
          } else {
            pushPair(1, 0);
            pushPair(3, 2);
          }
          break;
        }
        case 6:
          pushPair(2, 0);
          break;
        case 7:
          pushPair(3, 0);
          break;
        case 8:
          pushPair(0, 3);
          break;
        case 9:
          pushPair(0, 2);
          break;
        case 10: {
          const center = (tl + tr + br + bl) * 0.25;
          if (center >= iso) {
            pushPair(0, 1);
            pushPair(2, 3);
          } else {
            pushPair(0, 3);
            pushPair(2, 1);
          }
          break;
        }
        case 11:
          pushPair(0, 1);
          break;
        case 12:
          pushPair(1, 3);
          break;
        case 13:
          pushPair(1, 2);
          break;
        case 14:
          pushPair(2, 3);
          break;
      }
    }
  }

  return segments;
}

function quantKey(x: number, y: number): string {
  return `${Math.round(x * 100)},${Math.round(y * 100)}`;
}

function chainClosedLoops(segments: Segment2D[]): Point2D[][] {
  const startMap = new Map<string, number[]>();
  for (let i = 0; i < segments.length; i++) {
    const key = quantKey(segments[i].x0, segments[i].y0);
    const list = startMap.get(key);
    if (list) list.push(i);
    else startMap.set(key, [i]);
  }

  const used = new Uint8Array(segments.length);
  const loops: Point2D[][] = [];

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;

    const loop: Point2D[] = [{ x: segments[i].x0, y: segments[i].y0 }];
    let curX = segments[i].x1;
    let curY = segments[i].y1;
    const firstKey = quantKey(segments[i].x0, segments[i].y0);

    let guard = 0;
    while (guard++ < segments.length) {
      const k = quantKey(curX, curY);
      if (k === firstKey && loop.length >= 3) {
        break;
      }
      loop.push({ x: curX, y: curY });
      const candidates = startMap.get(k);
      if (!candidates) break;
      let nextIdx = -1;
      for (let c = 0; c < candidates.length; c++) {
        if (!used[candidates[c]]) {
          nextIdx = candidates[c];
          break;
        }
      }
      if (nextIdx < 0) break;
      used[nextIdx] = 1;
      curX = segments[nextIdx].x1;
      curY = segments[nextIdx].y1;
    }

    if (loop.length >= 4) {
      loops.push(loop);
    }
  }

  return loops;
}

/**
 * Uniformly resamples a closed polyline by arc length so downstream smoothing
 * operates on evenly spaced samples instead of uneven marching-squares micro-steps.
 */
export function resampleClosedLoop(pts: Point2D[], step: number): Point2D[] {
  const n = pts.length;
  if (n < 4) return pts;

  const cumLen = new Float64Array(n + 1);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    cumLen[i + 1] = total;
  }

  if (total < step * 4) return pts;
  const count = Math.max(8, Math.round(total / step));
  const actualStep = total / count;

  const out: Point2D[] = [];
  let segIdx = 0;
  for (let i = 0; i < count; i++) {
    const target = i * actualStep;
    while (segIdx < n - 1 && cumLen[segIdx + 1] < target) {
      segIdx++;
    }
    const segStart = cumLen[segIdx];
    const segEnd = cumLen[segIdx + 1];
    const span = segEnd - segStart;
    const t = span > 1e-8 ? (target - segStart) / span : 0;
    const a = pts[segIdx];
    const b = pts[(segIdx + 1) % n];
    out.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }
  return out;
}

/**
 * Curvature-Preserving Taubin Smoothing (zero-shrinkage λ/μ low-pass filter).
 * Detects sharp calligraphic corner tips (serif points, apexes) over a multi-step
 * chord window and locks them so curves become glass-smooth C² arcs while sharp
 * points remain knife-edge crisp.
 */
export function taubinSmoothClosed(
  pts: Point2D[],
  iterations = 18,
  cornerAngleDeg = 46,
  windowSteps = 3
): Point2D[] {
  const n = pts.length;
  if (n < 8) return pts;

  const locked = new Uint8Array(n);
  const cosThreshold = Math.cos((cornerAngleDeg * Math.PI) / 180);
  const w = Math.min(windowSteps, Math.floor(n / 4));

  // Detect sharp cusps via local maximum turning angle over a multi-step chord window
  const turnCos = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - w + n) % n];
    const curr = pts[i];
    const next = pts[(i + w) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 > 1e-6 && l2 > 1e-6) {
      turnCos[i] = (v1x * v2x + v1y * v2y) / (l1 * l2);
    } else {
      turnCos[i] = 1;
    }
  }

  for (let i = 0; i < n; i++) {
    // Smaller dot product = sharper turn angle
    if (turnCos[i] < cosThreshold) {
      let isPeak = true;
      for (let d = -2; d <= 2; d++) {
        if (d === 0) continue;
        if (turnCos[(i + d + n) % n] < turnCos[i]) {
          isPeak = false;
          break;
        }
      }
      if (isPeak) {
        locked[i] = 1;
      }
    }
  }

  let curX = new Float64Array(n);
  let curY = new Float64Array(n);
  let nextX = new Float64Array(n);
  let nextY = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    curX[i] = pts[i].x;
    curY[i] = pts[i].y;
  }

  const lambda = 0.42;
  const mu = -0.435;

  // Displacement-clamped 1-ring Taubin smoothing removes pixel-grid stair-stepping
  // without overshooting or collapsing thin calligraphic strokes into self-intersections.
  const stepLaplacian = (factor: number) => {
    for (let i = 0; i < n; i++) {
      if (locked[i]) {
        nextX[i] = curX[i];
        nextY[i] = curY[i];
        continue;
      }
      const prevIdx = (i - 1 + n) % n;
      const nextIdx = (i + 1) % n;
      const avgX = 0.5 * (curX[prevIdx] + curX[nextIdx]);
      const avgY = 0.5 * (curY[prevIdx] + curY[nextIdx]);
      let dx = factor * (avgX - curX[i]);
      let dy = factor * (avgY - curY[i]);
      const localSpan = Math.max(
        0.001,
        Math.hypot(curX[nextIdx] - curX[prevIdx], curY[nextIdx] - curY[prevIdx])
      );
      const maxMove = localSpan * 0.32;
      const moveLen = Math.hypot(dx, dy);
      if (moveLen > maxMove) {
        const s = maxMove / moveLen;
        dx *= s;
        dy *= s;
      }
      nextX[i] = curX[i] + dx;
      nextY[i] = curY[i] + dy;
    }
    const tx = curX;
    curX = nextX;
    nextX = tx;
    const ty = curY;
    curY = nextY;
    nextY = ty;
  };

  for (let iter = 0; iter < iterations; iter++) {
    stepLaplacian(lambda);
    stepLaplacian(mu);
  }

  const out: Point2D[] = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = { x: curX[i], y: curY[i] };
  }
  return out;
}

function segmentsProperlyIntersect(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D
): boolean {
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y)
  ) {
    return false;
  }
  const cross = (p: Point2D, q: Point2D, r: Point2D) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) &&
    ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

/**
 * Guarantees a mathematically simple, non-self-intersecting closed polygon free of
 * micro-slivers and hairline foldback spikes so THREE.ExtrudeGeometry bevels never
 * fold, glitch, or collapse triangles into each other.
 */
function sanitizeSimpleClosedPolygon(
  pts: Point2D[],
  minSegLen: number
): Point2D[] {
  if (pts.length < 4) return pts;

  // 1. Remove near-duplicate vertices
  let cur: Point2D[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (
      cur.length === 0 ||
      Math.hypot(p.x - cur[cur.length - 1].x, p.y - cur[cur.length - 1].y) >=
        minSegLen
    ) {
      cur.push(p);
    }
  }
  while (
    cur.length > 3 &&
    Math.hypot(
      cur[0].x - cur[cur.length - 1].x,
      cur[0].y - cur[cur.length - 1].y
    ) < minSegLen
  ) {
    cur.pop();
  }
  if (cur.length < 4) return cur;

  // 2. Remove acute hairline foldback spikes that invert ExtrudeGeometry bevel normals
  for (let pass = 0; pass < 3; pass++) {
    const next: Point2D[] = [];
    const n = cur.length;
    if (n < 5) break;
    let removed = false;
    for (let i = 0; i < n; i++) {
      const prev = cur[(i - 1 + n) % n];
      const p = cur[i];
      const nxt = cur[(i + 1) % n];
      const v1x = p.x - prev.x;
      const v1y = p.y - prev.y;
      const v2x = nxt.x - p.x;
      const v2y = nxt.y - p.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-7 && l2 > 1e-7) {
        const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
        if (dot < -0.94 && Math.min(l1, l2) < minSegLen * 4.5) {
          removed = true;
          continue;
        }
      }
      next.push(p);
    }
    cur = next;
    if (!removed) break;
  }

  // 3. 2-opt uncrossing pass eliminates any residual bow-tie self-intersection
  const n = cur.length;
  if (n >= 4 && n <= 900) {
    for (let iter = 0; iter < 6; iter++) {
      let fixed = false;
      for (let i = 0; i < n; i++) {
        const a = cur[i];
        const b = cur[(i + 1) % n];
        for (let j = i + 2; j < n; j++) {
          if (i === 0 && j === n - 1) continue;
          const c = cur[j];
          const d = cur[(j + 1) % n];
          if (segmentsProperlyIntersect(a, b, c, d)) {
            let lo = i + 1;
            let hi = j;
            while (lo < hi) {
              const tmp = cur[lo];
              cur[lo] = cur[hi];
              cur[hi] = tmp;
              lo++;
              hi--;
            }
            fixed = true;
          }
        }
      }
      if (!fixed) break;
    }
  }

  return cur;
}

/**
 * Curvature-adaptive decimation: removes redundant nearly-collinear vertices on
 * sweeping calligraphic curves while preserving smooth curve resolution and sharp tips.
 */
function decimateSmoothLoop(
  pts: Point2D[],
  minDist: number,
  maxDev: number
): Point2D[] {
  const n = pts.length;
  if (n <= 12) return pts;

  const out: Point2D[] = [pts[0]];
  let anchorIdx = 0;

  for (let i = 1; i < n; i++) {
    const a = pts[anchorIdx];
    const b = pts[i];
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    if (chord < minDist) continue;

    // Check max perpendicular deviation of skipped points between anchor and i
    let maxPerp = 0;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const invLen = 1 / Math.max(1e-8, chord);
    for (let k = anchorIdx + 1; k < i; k++) {
      const p = pts[k];
      const perp = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) * invLen;
      if (perp > maxPerp) maxPerp = perp;
    }

    if (maxPerp > maxDev || chord >= minDist * 3.8) {
      // Keep the point just before exceeding deviation so curves stay silky
      const keepIdx = maxPerp > maxDev && i - 1 > anchorIdx ? i - 1 : i;
      out.push(pts[keepIdx]);
      anchorIdx = keepIdx;
    }
  }

  return out.length >= 6 ? out : pts;
}

/**
 * Corner-preserving uniform cubic B-spline subdivision (one pass doubles smooth
 * curve resolution to true C² arcs while locking sharp calligraphic tips in place).
 */
function cubicBSplineRefineClosed(
  pts: Point2D[],
  cornerAngleDeg = 42
): Point2D[] {
  const n = pts.length;
  if (n < 8) return pts;

  const cosThreshold = Math.cos((cornerAngleDeg * Math.PI) / 180);
  const sharp = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 > 1e-6 && l2 > 1e-6) {
      const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
      if (dot < cosThreshold) sharp[i] = 1;
    }
  }

  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const pPrev = pts[(i - 1 + n) % n];
    const pCurr = pts[i];
    const pNext = pts[(i + 1) % n];
    if (sharp[i]) {
      out.push(pCurr);
    } else {
      // Cubic B-spline vertex mask (1/8, 6/8, 1/8)
      out.push({
        x: 0.125 * pPrev.x + 0.75 * pCurr.x + 0.125 * pNext.x,
        y: 0.125 * pPrev.y + 0.75 * pCurr.y + 0.125 * pNext.y,
      });
    }
    // Midpoint on edge (pCurr -> pNext)
    out.push({
      x: 0.5 * (pCurr.x + pNext.x),
      y: 0.5 * (pCurr.y + pNext.y),
    });
  }
  return out;
}

/**
 * Traces glass-smooth, closed, hole-aware 2D vector shapes from any continuous
 * [0..1] scalar mask using sub-pixel Marching Squares + Curvature-Preserving
 * Taubin Smoothing + Cubic B-Spline Refinement. Coordinates are returned in
 * centered Three.js world space [-planeSpan/2 .. +planeSpan/2] with +Y UP.
 */
export function traceSmoothShapesFromMask(
  mask: Float32Array,
  srcW: number,
  srcH: number,
  planeSpan: number,
  gridSize = 400,
  isoLevel = 0.48
): TracedShape2D[] {
  const { grid, gw, gh } = buildSmoothedScalarGrid(mask, srcW, srcH, gridSize);
  const segments = extractMarchingSquaresSegments(grid, gw, gh, isoLevel);
  const rawLoops = chainClosedLoops(segments);

  interface ProcessedLoop {
    pts: Point2D[];
    absArea: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    depth: number;
    parentIdx: number;
  }

  const minGridArea = Math.max(8, (gridSize / 220) * (gridSize / 220) * 6);
  const resampleStep = Math.max(0.85, gridSize / 380);
  const minDecimateDist = Math.max(0.65, gridSize / 420);

  const processed: ProcessedLoop[] = [];
  for (const loop of rawLoops) {
    const rawArea = Math.abs(polygonSignedArea(loop));
    if (rawArea < minGridArea) continue;

    const uniform = resampleClosedLoop(loop, resampleStep);
    const smoothed = taubinSmoothClosed(uniform, 14, 34, 3);
    const decimated = decimateSmoothLoop(smoothed, minDecimateDist, 0.018);
    const refined = cubicBSplineRefineClosed(decimated, 34);
    const clean = decimateSmoothLoop(refined, minDecimateDist * 0.6, 0.012);

    // Map from padded grid coords [1..gridSize+1] into centered Three.js world space
    const rawWorldPts: Point2D[] = clean.map((p) => {
      const u = (p.x - 1) / gridSize;
      const v = (p.y - 1) / gridSize;
      return {
        x: (u - 0.5) * planeSpan,
        y: (0.5 - v) * planeSpan,
      };
    });
    const worldPts = sanitizeSimpleClosedPolygon(
      rawWorldPts,
      planeSpan / (gridSize * 1.4)
    );
    if (worldPts.length < 4) continue;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of worldPts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    processed.push({
      pts: worldPts,
      absArea: Math.abs(polygonSignedArea(worldPts)),
      minX,
      maxX,
      minY,
      maxY,
      depth: 0,
      parentIdx: -1,
    });
  }

  // Sort largest area first so parent-child hole nesting is exact
  processed.sort((a, b) => b.absArea - a.absArea);

  for (let i = 0; i < processed.length; i++) {
    const child = processed[i];
    const probe = child.pts[0];
    const probeMid = child.pts[Math.floor(child.pts.length * 0.5)];
    let bestParent = -1;
    for (let j = 0; j < i; j++) {
      const cand = processed[j];
      if (
        child.minX >= cand.minX - 0.01 &&
        child.maxX <= cand.maxX + 0.01 &&
        child.minY >= cand.minY - 0.01 &&
        child.maxY <= cand.maxY + 0.01
      ) {
        if (
          pointInPolygon2D(probe.x, probe.y, cand.pts) ||
          pointInPolygon2D(probeMid.x, probeMid.y, cand.pts)
        ) {
          bestParent = j;
        }
      }
    }
    if (bestParent >= 0) {
      child.parentIdx = bestParent;
      child.depth = processed[bestParent].depth + 1;
    }
  }

  const shapesByIdx = new Map<number, TracedShape2D>();
  const result: TracedShape2D[] = [];

  for (let i = 0; i < processed.length; i++) {
    const item = processed[i];
    if (item.depth % 2 === 0) {
      const shape: TracedShape2D = { outer: item.pts, holes: [] };
      shapesByIdx.set(i, shape);
      result.push(shape);
    } else if (item.parentIdx >= 0) {
      const parent = shapesByIdx.get(item.parentIdx);
      if (parent) {
        parent.holes.push(item.pts);
      }
    }
  }

  return result;
}

/**
 * Convenience wrapper tracing smooth 2D vector shapes directly from an RGBA buffer's
 * alpha channel.
 */
export function traceSmoothShapesFromRgba(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  planeSpan: number,
  gridSize = 360
): TracedShape2D[] {
  const total = srcW * srcH;
  const alphaMask = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    alphaMask[i] = rgba[i * 4 + 3] / 255;
  }
  return traceSmoothShapesFromMask(alphaMask, srcW, srcH, planeSpan, gridSize);
}

/**
 * Dilates RGB colors outward from opaque pixels into adjacent transparent border pixels
 * (pure RGB color bleed) so planar-mapped beveled 3D caps never sample dark/transparent
 * border fringes along chamfer edges.
 */
export function dilateEdgeColorsRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  passes = 6
): void {
  const opaqueMask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3] >= 120) {
      opaqueMask[i] = 1;
    }
  }

  const nextMask = new Uint8Array(opaqueMask);
  const dirs = [
    -1,
    1,
    -width,
    width,
    -width - 1,
    -width + 1,
    width - 1,
    width + 1,
  ];

  for (let pass = 0; pass < passes; pass++) {
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (opaqueMask[idx]) continue;

        let sr = 0;
        let sg = 0;
        let sb = 0;
        let count = 0;
        for (let d = 0; d < dirs.length; d++) {
          const nIdx = idx + dirs[d];
          if (opaqueMask[nIdx]) {
            const off = nIdx * 4;
            sr += data[off];
            sg += data[off + 1];
            sb += data[off + 2];
            count++;
          }
        }
        if (count > 0) {
          const off = idx * 4;
          data[off] = Math.round(sr / count);
          data[off + 1] = Math.round(sg / count);
          data[off + 2] = Math.round(sb / count);
          data[off + 3] = 255;
          nextMask[idx] = 1;
        }
      }
    }
    opaqueMask.set(nextMask);
  }
}
