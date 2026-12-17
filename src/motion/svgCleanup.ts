import {
  isYellowAccentColor,
  parseCssColorToRgb,
  type ParsedRgb,
} from './choreography';

export interface Box2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface HaloColorPalette {
  coreHex: string;
  emissiveHex: string;
  innerGlowHex: string;
  outerGlowHex: string;
}

export const DEFAULT_VLV_HALO_PALETTE: HaloColorPalette = {
  coreHex: '#e4ae24',
  emissiveHex: '#9c6406',
  innerGlowHex: '#ffca42',
  outerGlowHex: '#e5940c',
};

/**
 * Extracts the SVG artboard bounds from viewBox (preferred) or width/height attributes.
 */
export function parseSvgViewBox(svgText: string): Box2D | null {
  const vbMatch = /viewBox\s*=\s*["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*["']/i.exec(
    svgText
  );
  if (vbMatch) {
    const x = Number.parseFloat(vbMatch[1]);
    const y = Number.parseFloat(vbMatch[2]);
    const w = Number.parseFloat(vbMatch[3]);
    const h = Number.parseFloat(vbMatch[4]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { minX: x, minY: y, maxX: x + w, maxY: y + h };
    }
  }

  const svgTagMatch = /<svg\b[^>]*>/i.exec(svgText);
  if (!svgTagMatch) return null;
  const tag = svgTagMatch[0];
  const wMatch = /\bwidth\s*=\s*["']\s*([\d.]+)/i.exec(tag);
  const hMatch = /\bheight\s*=\s*["']\s*([\d.]+)/i.exec(tag);
  if (wMatch && hMatch) {
    const w = Number.parseFloat(wMatch[1]);
    const h = Number.parseFloat(hMatch[1]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { minX: 0, minY: 0, maxX: w, maxY: h };
    }
  }
  return null;
}

export function colorsClose(a: ParsedRgb, b: ParsedRgb, tolerance = 0.14): boolean {
  return (
    Math.abs(a.r - b.r) <= tolerance &&
    Math.abs(a.g - b.g) <= tolerance &&
    Math.abs(a.b - b.b) <= tolerance
  );
}

/**
 * Detects full-canvas background rectangles / artboard backdrop layers inside an SVG
 * so imported vectors always render with a crisp transparent background.
 */
export function isBackgroundRectCandidate(
  box: Box2D,
  viewBox: Box2D | null,
  nodeHint: string,
  tagName: string,
  totalPathCount: number
): boolean {
  if (/\b(bg|background|backdrop|artboard|canvas|achtergrond)\b/i.test(nodeHint)) {
    return true;
  }
  if (totalPathCount <= 1) return false;

  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  if (w <= 0 || h <= 0) return false;

  if (viewBox) {
    const vbW = viewBox.maxX - viewBox.minX;
    const vbH = viewBox.maxY - viewBox.minY;
    if (vbW > 0 && vbH > 0) {
      const coverW = w / vbW;
      const coverH = h / vbH;
      if (coverW >= 0.78 && coverH >= 0.78) {
        return true;
      }
      if (tagName === 'rect' && coverW >= 0.5 && coverH >= 0.5) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Returns true when a dark/background-colored shape sits strictly inside a larger
 * foreground shape.
 */
export function isBackgroundCutoutShape(
  inner: Box2D,
  outer: Box2D,
  colorStr: string,
  detectedBgRgb: ParsedRgb | null
): boolean {
  const innerW = inner.maxX - inner.minX;
  const innerH = inner.maxY - inner.minY;
  const outerW = outer.maxX - outer.minX;
  const outerH = outer.maxY - outer.minY;
  if (innerW <= 0 || innerH <= 0 || outerW <= 0 || outerH <= 0) return false;

  const innerArea = innerW * innerH;
  const outerArea = outerW * outerH;
  if (innerArea >= outerArea * 0.82) return false;

  const pad = Math.max(outerW, outerH) * 0.02;
  const contained =
    inner.minX >= outer.minX - pad &&
    inner.maxX <= outer.maxX + pad &&
    inner.minY >= outer.minY - pad &&
    inner.maxY <= outer.maxY + pad;
  if (!contained) return false;

  const rgb = parseCssColorToRgb(colorStr);
  if (!rgb) return false;

  if (detectedBgRgb && colorsClose(rgb, detectedBgRgb, 0.14)) {
    return true;
  }

  const maxChannel = Math.max(rgb.r, rgb.g, rgb.b);
  const spread = maxChannel - Math.min(rgb.r, rgb.g, rgb.b);
  if (maxChannel <= 0.145 && spread <= 0.06) {
    return true;
  }

  return false;
}

export function pointInPolygon2D(px: number, py: number, polygon: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isHaloBandCandidate(
  box: Box2D,
  colorStr: string,
  nodeHint: string,
  isStroke: boolean,
  hasHoles: boolean
): boolean {
  if (/\b(halo|ring|crown|orbit|aura)\b/i.test(nodeHint)) {
    return true;
  }

  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  const cy = (box.minY + box.maxY) * 0.5;
  if (w <= 0 || h <= 0) return false;

  const isYellow = isYellowAccentColor(colorStr);
  const aspect = w / h;

  if (cy > 0.46 && aspect >= 1.5 && w < 1.55 && h < 0.55) {
    return isYellow || isStroke || hasHoles;
  }

  return false;
}

export function polygonSignedArea(points: Point2D[]): number {
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    area += points[j].x * points[i].y - points[i].x * points[j].y;
  }
  return area * 0.5;
}

function byteColorDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Detects BOTH full-canvas solid backgrounds AND embedded solid rectangular "blok achtergrond"
 * cards inside an RGBA pixel buffer (e.g. a square dark block inside a wider SVG/PNG canvas).
 * Returns the detected background RGB byte color or null if the logo is already cleanly transparent.
 */
export function detectSolidBackdropColor(
  data: Uint8ClampedArray,
  width: number,
  height: number
): { r: number; g: number; b: number } | null {
  // Compute tight non-transparent bounding box first
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOff + x * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX + 4 || maxY <= minY + 4) {
    return null;
  }

  // Inset by 2px inside the tight opaque bounding box to avoid anti-aliased outer edges
  const ix0 = Math.min(maxX, minX + 2);
  const iy0 = Math.min(maxY, minY + 2);
  const ix1 = Math.max(minX, maxX - 2);
  const iy1 = Math.max(minY, maxY - 2);

  const corners = [
    (iy0 * width + ix0) * 4,
    (iy0 * width + ix1) * 4,
    (iy1 * width + ix0) * 4,
    (iy1 * width + ix1) * 4,
  ];

  // If the tight box doesn't have opaque corners (like a calligraphic letter floating on alpha),
  // there is NO rectangular background block!
  if (!corners.every((off) => data[off + 3] > 210)) {
    return null;
  }

  const r0 = data[corners[0]];
  const g0 = data[corners[0] + 1];
  const b0 = data[corners[0] + 2];

  // Check if all 4 corners of the tight bounding box share the same background color
  const cornersMatch = corners.every(
    (off) => byteColorDist(r0, g0, b0, data[off], data[off + 1], data[off + 2]) <= 36
  );
  if (!cornersMatch) {
    return null;
  }

  // Verify perimeter continuity along all 4 edges of the tight box (>= 72% of border matches)
  const samples = 24;
  let matched = 0;
  let total = 0;
  for (let s = 0; s <= samples; s++) {
    const t = s / samples;
    const sx = Math.round(ix0 + (ix1 - ix0) * t);
    const sy = Math.round(iy0 + (iy1 - iy0) * t);
    const edgeOffsets = [
      (iy0 * width + sx) * 4,
      (iy1 * width + sx) * 4,
      (sy * width + ix0) * 4,
      (sy * width + ix1) * 4,
    ];
    for (const off of edgeOffsets) {
      total++;
      if (
        data[off + 3] > 200 &&
        byteColorDist(r0, g0, b0, data[off], data[off + 1], data[off + 2]) <= 40
      ) {
        matched++;
      }
    }
  }

  if (matched / Math.max(1, total) < 0.72) {
    return null;
  }

  // Average the 4 corner samples for an exact backdrop color reference
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (const off of corners) {
    sr += data[off];
    sg += data[off + 1];
    sb += data[off + 2];
  }
  return {
    r: Math.round(sr / 4),
    g: Math.round(sg / 4),
    b: Math.round(sb / 4),
  };
}

/**
 * Strips any detected solid background (full canvas OR embedded rectangular "blok achtergrond")
 * from an RGBA buffer in-place, turning BOTH the exterior slab and interior enclosed holes
 * (like the inside of the "A" and the hollow center of the halo) cleanly transparent with
 * smooth anti-aliased edge feathering, while preserving all ivory/white and yellow/gold outlines.
 */
export function removeSolidBackdropPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number
): boolean {
  const bg = detectSolidBackdropColor(data, width, height);
  if (!bg) return false;

  const hardDist = 28;
  const softDist = 58;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    const dist = byteColorDist(data[i], data[i + 1], data[i + 2], bg.r, bg.g, bg.b);
    if (dist <= hardDist) {
      data[i + 3] = 0;
    } else if (dist < softDist) {
      const t = (dist - hardDist) / (softDist - hardDist);
      data[i + 3] = Math.round(a * t * t);
    }
  }
  return true;
}

function rgbBytesToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    clamp(r).toString(16).padStart(2, '0') +
    clamp(g).toString(16).padStart(2, '0') +
    clamp(b).toString(16).padStart(2, '0')
  );
}

/**
 * Samples the authentic golden/yellow color palette directly from the pixels of the
 * logo's halo band so the 3D live-drawing Golden Halo matches the user's exact logo hues.
 */
export function sampleHaloPaletteFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): HaloColorPalette {
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(width - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  let brightR = 0;
  let brightG = 0;
  let brightB = 0;
  let bestBrightScore = -1;

  for (let y = y0; y <= y1; y++) {
    const rowOff = y * width * 4;
    for (let x = x0; x <= x1; x++) {
      const off = rowOff + x * 4;
      const a = data[off + 3];
      if (a < 180) continue;
      const r = data[off];
      const g = data[off + 1];
      const b = data[off + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max > 0 ? (max - min) / max : 0;
      if (sat < 0.22 || max < 80) continue;

      sumR += r;
      sumG += g;
      sumB += b;
      count++;

      const score = sat * 0.65 + (max / 255) * 0.35;
      if (score > bestBrightScore) {
        bestBrightScore = score;
        brightR = r;
        brightG = g;
        brightB = b;
      }
    }
  }

  if (count < 12) {
    return { ...DEFAULT_VLV_HALO_PALETTE };
  }

  const avgR = sumR / count;
  const avgG = sumG / count;
  const avgB = sumB / count;

  return {
    coreHex: rgbBytesToHex(avgR, avgG, avgB),
    emissiveHex: rgbBytesToHex(avgR * 0.68, avgG * 0.56, avgB * 0.25),
    innerGlowHex: rgbBytesToHex(
      Math.min(255, brightR * 1.05),
      Math.min(255, brightG * 1.02),
      Math.min(255, brightB * 0.85)
    ),
    outerGlowHex: rgbBytesToHex(avgR * 0.96, avgG * 0.82, avgB * 0.35),
  };
}

export interface SvgShapeDescriptor {
  id: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Area of the shape's outer perimeter polygon (ignoring holes) */
  absArea: number;
  /** Parsed or canvas-sampled RGB [0..255], or null if unknown */
  rgb: { r: number; g: number; b: number } | null;
  /** True when the shape's fill/sampled color is a dark neutral backdrop */
  isDarkNeutral: boolean;
}

export interface ClassifiedSvgShapes {
  /** IDs of stripped background plates / dark backdrop shapes */
  strippedBgIds: number[];
  /** Primary enclosing parent ID for each dark interior cutout shape */
  cutoutParentById: Record<number, number>;
  /** All enclosing foreground parent IDs for each dark interior cutout shape (cuts cleanly through both ivory & gold layers) */
  cutoutParentsById: Record<number, number[]>;
  /** IDs of top static halo shapes separated for replacement by the 3D animated halo */
  haloIds: number[];
  /** Remaining foreground body shape IDs with their strict material role */
  bodyRoles: Record<number, 'ivory' | 'gold' | 'other'>;
}

/**
 * Parses `<linearGradient>` and `<radialGradient>` stop colors directly from raw SVG markup
 * (including `href` / `xlink:href` stop inheritance) and returns a map of gradient ID -> average RGB [0..255].
 * This guarantees exact color classification for thin gradient-filled calligraphic strokes where
 * sparse pixel grid sampling could otherwise miss the stroke.
 */
export function extractSvgGradientColorMap(
  svgText: string
): Record<string, { r: number; g: number; b: number }> {
  const result: Record<string, { r: number; g: number; b: number }> = {};
  const hrefParent: Record<string, string> = {};
  const gradRegex =
    /<(?:linearGradient|radialGradient)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:linearGradient|radialGradient)>)/gi;

  let match: RegExpExecArray | null;
  while ((match = gradRegex.exec(svgText)) !== null) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    const idMatch = /\bid\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!idMatch) continue;
    const id = idMatch[1].trim();
    if (!id) continue;

    const hrefMatch = /\b(?:xlink:)?href\s*=\s*["']#([^"']+)["']/i.exec(attrs);
    if (hrefMatch) {
      hrefParent[id] = hrefMatch[1].trim();
    }

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;

    const stopRegex = /<stop\b([^>]*)\/?>/gi;
    let stopMatch: RegExpExecArray | null;
    while ((stopMatch = stopRegex.exec(body)) !== null) {
      const sAttrs = stopMatch[1] || '';
      let colorStr: string | null = null;
      const directColor = /\bstop-color\s*=\s*["']([^"']+)["']/i.exec(sAttrs);
      if (directColor) {
        colorStr = directColor[1];
      } else {
        const styleAttr = /\bstyle\s*=\s*["']([^"']+)["']/i.exec(sAttrs);
        if (styleAttr) {
          const inStyle = /stop-color\s*:\s*([^;]+)/i.exec(styleAttr[1]);
          if (inStyle) colorStr = inStyle[1];
        }
      }
      if (!colorStr) continue;
      const parsed = parseCssColorToRgb(colorStr);
      if (parsed) {
        sumR += parsed.r * 255;
        sumG += parsed.g * 255;
        sumB += parsed.b * 255;
        count++;
      }
    }

    if (count > 0) {
      result[id] = {
        r: sumR / count,
        g: sumG / count,
        b: sumB / count,
      };
    }
  }

  // Resolve inherited gradients (e.g. Illustrator href="#parent_gradient")
  for (const [childId, parentId] of Object.entries(hrefParent)) {
    if (!result[childId]) {
      let cur: string | undefined = parentId;
      let hops = 0;
      while (cur && hops < 6) {
        if (result[cur]) {
          result[childId] = { ...result[cur] };
          break;
        }
        cur = hrefParent[cur];
        hops++;
      }
    }
  }

  return result;
}

/**
 * Bulletproof filter & classifier for SVG vector shapes extracted via SVGLoader:
 * 1. Strips ANY rectangular/rounded-rect plate (`outerArea / (w*h) >= 0.80`) that encloses
 *    at least one smaller foreground shape OR covers >= 65% of the viewBox — regardless of
 *    viewBox aspect ratio, fill color, gradient, or whether it is a `<rect>` or `<path>`!
 * 2. Strips dark neutral backdrop shapes (`maxC < 74 && sat < 0.25`), and if a dark shape sits
 *    strictly inside larger foreground shape(s), registers it as an interior hole cutout!
 * 3. Separates a top horizontal static halo band above a clean vertical gap AFTER background stripping.
 * 4. Classifies remaining body shapes strictly into 'ivory', 'gold', or 'other'.
 */
export function classifySvgVectorShapes(
  shapes: SvgShapeDescriptor[],
  vbW: number,
  vbH: number
): ClassifiedSvgShapes {
  const strippedBgIds: number[] = [];
  const cutoutParentById: Record<number, number> = {};
  const cutoutParentsById: Record<number, number[]> = {};
  const haloIds: number[] = [];
  const bodyRoles: Record<number, 'ivory' | 'gold' | 'other'> = {};

  if (shapes.length === 0) {
    return { strippedBgIds, cutoutParentById, cutoutParentsById, haloIds, bodyRoles };
  }

  const strippedSet = new Set<number>();

  // Pass 1: Strip enclosing rectangular / rounded-square backdrop plates
  if (shapes.length > 1) {
    for (const s of shapes) {
      const w = Math.max(1e-6, s.maxX - s.minX);
      const h = Math.max(1e-6, s.maxY - s.minY);
      const rectFillRatio = s.absArea / (w * h);
      if (rectFillRatio < 0.8) continue;

      const coversViewBox = w >= vbW * 0.65 && h >= vbH * 0.65;

      let enclosesOther = false;
      for (const other of shapes) {
        if (other.id === s.id) continue;
        if (other.absArea >= s.absArea * 0.92) continue;
        const padX = w * 0.12;
        const padY = h * 0.12;
        const insideBounds =
          other.minX >= s.minX - padX &&
          other.maxX <= s.maxX + padX &&
          other.minY >= s.minY - padY &&
          other.maxY <= s.maxY + padY;
        const otherCx = (other.minX + other.maxX) * 0.5;
        const otherCy = (other.minY + other.maxY) * 0.5;
        const centerInside =
          otherCx >= s.minX &&
          otherCx <= s.maxX &&
          otherCy >= s.minY &&
          otherCy <= s.maxY &&
          s.absArea > other.absArea * 1.15;
        if (insideBounds || centerInside) {
          enclosesOther = true;
          break;
        }
      }

      if (coversViewBox || enclosesOther) {
        strippedSet.add(s.id);
        strippedBgIds.push(s.id);
      }
    }
  }

  // Pass 2: Handle remaining dark neutral shapes (background plates vs interior hole cutouts)
  const nonRectShapes = shapes.filter((s) => !strippedSet.has(s.id));
  const darkSet = new Set<number>();
  for (const s of nonRectShapes) {
    if (!s.isDarkNeutral) continue;

    const enclosingParents: SvgShapeDescriptor[] = [];
    for (const parent of nonRectShapes) {
      if (parent.id === s.id || parent.isDarkNeutral) continue;
      if (parent.absArea <= s.absArea * 1.15) continue;
      if (
        s.minX >= parent.minX - 1 &&
        s.maxX <= parent.maxX + 1 &&
        s.minY >= parent.minY - 1 &&
        s.maxY <= parent.maxY + 1
      ) {
        enclosingParents.push(parent);
      }
    }

    darkSet.add(s.id);
    if (enclosingParents.length > 0) {
      enclosingParents.sort((a, b) => a.absArea - b.absArea);
      cutoutParentById[s.id] = enclosingParents[0].id;
      cutoutParentsById[s.id] = enclosingParents.map((p) => p.id);
    } else {
      strippedSet.add(s.id);
      strippedBgIds.push(s.id);
    }
  }

  // Pass 3: Compute clean foreground union bounds AFTER all background plates & dark cutouts are removed
  const foreground = nonRectShapes.filter((s) => !darkSet.has(s.id));
  if (foreground.length === 0) {
    return { strippedBgIds, cutoutParentById, cutoutParentsById, haloIds, bodyRoles };
  }

  let fgMinX = Infinity;
  let fgMaxX = -Infinity;
  let fgMinY = Infinity;
  let fgMaxY = -Infinity;
  for (const s of foreground) {
    if (s.minX < fgMinX) fgMinX = s.minX;
    if (s.maxX > fgMaxX) fgMaxX = s.maxX;
    if (s.minY < fgMinY) fgMinY = s.minY;
    if (s.maxY > fgMaxY) fgMaxY = s.maxY;
  }
  const fgW = Math.max(1e-4, fgMaxX - fgMinX);
  const fgH = Math.max(1e-4, fgMaxY - fgMinY);

  // Pass 4: Detect & separate top horizontal static halo shapes above a clean vertical gap
  const topCandidates = foreground.filter((s) => {
    const w = s.maxX - s.minX;
    const h = s.maxY - s.minY;
    const relTop = (s.minY - fgMinY) / fgH;
    const relBot = (s.maxY - fgMinY) / fgH;
    return relTop < 0.16 && relBot < 0.26 && w > h * 1.35 && w < fgW * 0.68;
  });

  const haloSet = new Set<number>();
  if (topCandidates.length > 0 && topCandidates.length < foreground.length) {
    let hMaxY = -Infinity;
    for (const c of topCandidates) {
      if (c.maxY > hMaxY) hMaxY = c.maxY;
    }
    const bodyRest = foreground.filter((s) => !topCandidates.includes(s));
    let bodyMinY = Infinity;
    for (const b of bodyRest) {
      if (b.minY < bodyMinY) bodyMinY = b.minY;
    }
    if (bodyMinY - hMaxY >= fgH * 0.012) {
      for (const c of topCandidates) {
        haloSet.add(c.id);
        haloIds.push(c.id);
      }
    }
  }

  // Pass 5: Strict color role classification for remaining foreground body shapes
  for (const s of foreground) {
    if (haloSet.has(s.id)) continue;
    if (!s.rgb) {
      bodyRoles[s.id] = 'other';
      continue;
    }
    const { r, g, b } = s.rgb;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

    if (sat < 0.25 && maxC >= 155) {
      bodyRoles[s.id] = 'ivory';
    } else if (r >= g && g > b && sat >= 0.22 && maxC >= 95) {
      bodyRoles[s.id] = 'gold';
    } else {
      bodyRoles[s.id] = 'other';
    }
  }

  return { strippedBgIds, cutoutParentById, cutoutParentsById, haloIds, bodyRoles };
}
