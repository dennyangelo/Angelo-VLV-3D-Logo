import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import {
  dilateEdgeColorsRgba,
  traceSmoothShapesFromMask,
  traceSmoothShapesFromRgba,
  type TracedShape2D,
} from '../motion/contourTrace';
import {
  classifySvgVectorShapes,
  extractSvgGradientColorMap,
  parseSvgViewBox,
  pointInPolygon2D,
  polygonSignedArea,
  removeSolidBackdropPixels,
  type HaloColorPalette,
  type Point2D,
  type SvgShapeDescriptor,
} from '../motion/svgCleanup';
import { parseCssColorToRgb } from '../motion/choreography';
import { applyCreasedSmoothNormals } from './geometrySmooth';

export const DEFAULT_VLV_LOGO_URL =
  '/assets/aistudio/VLV_Logo_512px_512px_d0853f11.png';

/**
 * Vibrant warm honey-gold palette sampled directly from the user's VLV logo close-up (image_4724cbe5.png):
 * luminous champagne specular ribbon (#fff7c8), rich golden body (#d4a428 / #c4941d), warm amber shadow (#94650a).
 */
export const NORMAL_LOGO_HALO_PALETTE: HaloColorPalette = {
  coreHex: '#d09f24',
  emissiveHex: '#94650a',
  innerGlowHex: '#fff7c8',
  outerGlowHex: '#e6be4c',
};

/**
 * Richer 18k champagne brushed gold palette (used when Kleur = "Goud").
 */
export const LUXURY_GOLD_HALO_PALETTE: HaloColorPalette = {
  coreHex: '#e2b230',
  emissiveHex: '#9e6b0a',
  innerGlowHex: '#fff8cf',
  outerGlowHex: '#f0ca5c',
};

export interface HaloPlacement {
  centerX: number;
  centerY: number;
  centerZ: number;
  /** True circular 3D ring radius in world units */
  radius: number;
  /** Forward perspective pitch in radians (+X tilts front arc down toward viewer) */
  tiltX: number;
  /** Subtle calligraphic Z roll in radians matching the VLV logo slant */
  rollZ?: number;
  tubeRadius: number;
}

export interface CustomLogoSource {
  kind: 'svg' | 'png';
  name: string;
  /** Raw SVG markup for kind='svg', or a data:image/png;base64,... URL for kind='png' */
  content: string;
}

export interface BuiltVlvLogo {
  group: THREE.Group;
  haloPlacement: HaloPlacement;
  haloPalette: HaloColorPalette;
  /** Soft Gaussian-blurred shadow CanvasTexture matching the exact silhouette of the logo body */
  shadowTexture: THREE.CanvasTexture | null;
  triangleCount: number;
  partCount: number;
  /** Smoothly fades the entire 3D emblem [0..1] during intro without popping or z-fighting */
  setRevealOpacity: (alpha: number) => void;
  /** Instantly switches metallic trim finish between understated original colors and rich 18k gold */
  setGoldMode: (goldMode: boolean) => void;
  dispose: () => void;
}

function createLogoRevealController(
  group: THREE.Group,
  materials: THREE.Material[],
  backMeshes: THREE.Object3D[] = []
): (alpha: number) => void {
  let lastTransparent = false;
  let lastOpacity = 1;
  return (rawAlpha: number) => {
    const a = rawAlpha <= 0 ? 0 : rawAlpha >= 1 ? 1 : rawAlpha;
    group.visible = a > 0.004;
    if (!group.visible) return;

    const needsTransparent = a < 0.996;
    const opacityChanged = Math.abs(a - lastOpacity) > 0.001;
    const modeChanged = needsTransparent !== lastTransparent;
    if (!opacityChanged && !modeChanged) return;

    for (const mat of materials) {
      if (modeChanged) {
        mat.transparent = needsTransparent;
        mat.needsUpdate = true;
      }
      mat.opacity = needsTransparent ? a : 1;
      mat.depthWrite = true;
    }
    for (const bm of backMeshes) {
      bm.visible = !needsTransparent;
    }
    lastTransparent = needsTransparent;
    lastOpacity = a;
  };
}

/**
 * Exact 3D elliptical-tube halo placement solved analytically from image_4724cbe5.png:
 * - Aspect W:H = 3.88:1, Inner hole W = 67.6% of outer W, Inner hole H = 33.7% of outer H
 * - Centerline radius 0.295, smooth elliptical cross-section (bandWidth 0.110, bandHeight 0.056)
 * - tiltX 0.320 (minus camera upward ray 0.103 = 0.217 rad net viewing angle) + rollZ 0.028
 */
export const VLV_DEFAULT_HALO_PLACEMENT: HaloPlacement = {
  centerX: 0.484,
  centerY: 0.944,
  centerZ: 0.0,
  radius: 0.302,
  tiltX: 0.34,
  rollZ: 0.028,
  tubeRadius: 0.051,
};

export function loadImageAsset(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Kon het logo bestand niet laden.'));
    img.src = url;
  });
}

function prepareCleanSvgForRasterization(svgText: string): string {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    const svgEl = doc.documentElement;
    if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') {
      return svgText;
    }

    if (!svgEl.getAttribute('xmlns')) {
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }

    const vb = parseSvgViewBox(svgText);
    const vbW = vb ? vb.maxX - vb.minX : 1024;
    const vbH = vb ? vb.maxY - vb.minY : 1024;

    const allDrawable = svgEl.querySelectorAll(
      'path, rect, circle, ellipse, polygon, polyline'
    );
    if (allDrawable.length > 1) {
      const rects = Array.from(svgEl.querySelectorAll('rect'));
      rects.forEach((rect) => {
        const hint = `${rect.getAttribute('id') || ''} ${
          rect.getAttribute('class') || ''
        } ${rect.getAttribute('data-name') || ''}`.toLowerCase();
        const rwAttr = (rect.getAttribute('width') || '').trim();
        const rhAttr = (rect.getAttribute('height') || '').trim();
        const isPercentFull = rwAttr === '100%' && rhAttr === '100%';
        const rw = Number.parseFloat(rwAttr);
        const rh = Number.parseFloat(rhAttr);
        const coversArtboard =
          Number.isFinite(rw) &&
          Number.isFinite(rh) &&
          rw >= vbW * 0.72 &&
          rh >= vbH * 0.72;
        const isNamedBg =
          /\b(bg|background|backdrop|artboard|canvas|achtergrond)\b/i.test(hint);
        if (isPercentFull || coversArtboard || isNamedBg) {
          rect.remove();
        }
      });
    }

    const maxDim = 1024;
    const scale = maxDim / Math.max(1, vbW, vbH);
    svgEl.setAttribute('width', String(Math.max(256, Math.round(vbW * scale))));
    svgEl.setAttribute('height', String(Math.max(256, Math.round(vbH * scale))));

    return new XMLSerializer().serializeToString(svgEl);
  } catch {
    return svgText;
  }
}

export function rasterizeSvgToImage(svgText: string): Promise<HTMLImageElement> {
  const cleaned = prepareCleanSvgForRasterization(svgText);
  const blob = new Blob([cleaned], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error('Kon de SVG niet renderen. Controleer of het bestand geldig is.')
      );
    };
    img.src = objectUrl;
  });
}

function toThreeShapes(traced: TracedShape2D[]): THREE.Shape[] {
  return traced.map((ts) => {
    const shape = new THREE.Shape(
      ts.outer.map((p) => new THREE.Vector2(p.x, p.y))
    );
    ts.holes.forEach((holePts) => {
      shape.holes.push(
        new THREE.Path(holePts.map((p) => new THREE.Vector2(p.x, p.y)))
      );
    });
    return shape;
  });
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function createLuxuryGoldMaterial(
  grainTexture: THREE.CanvasTexture,
  palette: HaloColorPalette
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#d4a62a'),
    emissive: new THREE.Color(palette.emissiveHex),
    emissiveIntensity: 0.04,
    bumpMap: grainTexture,
    bumpScale: 0.0006,
    metalness: 0.62,
    roughness: 0.25,
    clearcoat: 0.35,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.15,
  });
}

function applyGoldModeToMaterial(
  mat: THREE.MeshPhysicalMaterial,
  goldMode: boolean
): void {
  const p = goldMode ? LUXURY_GOLD_HALO_PALETTE : NORMAL_LOGO_HALO_PALETTE;
  mat.color.set(goldMode ? '#e5b93a' : '#d4a62a');
  mat.emissive.set(p.emissiveHex);
  mat.emissiveIntensity = goldMode ? 0.06 : 0.04;
  mat.metalness = goldMode ? 0.82 : 0.62;
  mat.roughness = goldMode ? 0.19 : 0.25;
  mat.clearcoat = goldMode ? 0.45 : 0.35;
  mat.clearcoatRoughness = goldMode ? 0.12 : 0.18;
  mat.envMapIntensity = goldMode ? 1.32 : 1.15;
}

function createLuxuryPorcelainMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f2efe9'),
    metalness: 0.03,
    roughness: 0.24,
    clearcoat: 0.52,
    clearcoatRoughness: 0.15,
    envMapIntensity: 0.98,
  });
}

/**
 * Renders a smooth Gaussian-blurred black silhouette shadow CanvasTexture directly from
 * a source logo canvas (or 2D shapes in world coordinates) so the cast shadow on the
 * medallion backdrop matches the EXACT calligraphic silhouette of the logo!
 */
function createSilhouetteShadowFromCanvas(
  sourceCanvas: HTMLCanvasElement
): THREE.CanvasTexture | null {
  const size = 256;
  const sil = document.createElement('canvas');
  sil.width = size;
  sil.height = size;
  const sCtx = sil.getContext('2d');
  if (!sCtx) return null;

  sCtx.clearRect(0, 0, size, size);
  sCtx.drawImage(sourceCanvas, 0, 0, size, size);
  sCtx.globalCompositeOperation = 'source-in';
  sCtx.fillStyle = '#000000';
  sCtx.fillRect(0, 0, size, size);

  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const oCtx = out.getContext('2d');
  if (!oCtx) return null;

  oCtx.clearRect(0, 0, size, size);
  oCtx.filter = 'blur(11px)';
  oCtx.drawImage(sil, 0, 0);
  oCtx.filter = 'none';

  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSilhouetteShadowFromShapes(
  shapes: THREE.Shape[],
  planeSpan: number
): THREE.CanvasTexture | null {
  const size = 256;
  const sil = document.createElement('canvas');
  sil.width = size;
  sil.height = size;
  const sCtx = sil.getContext('2d');
  if (!sCtx) return null;

  const mapX = (wx: number) => ((wx / planeSpan) + 0.5) * size;
  const mapY = (wy: number) => (0.5 - (wy / planeSpan)) * size;

  sCtx.clearRect(0, 0, size, size);
  sCtx.fillStyle = '#000000';

  for (const sh of shapes) {
    const pts = sh.getPoints(36);
    if (pts.length < 3) continue;
    sCtx.beginPath();
    sCtx.moveTo(mapX(pts[0].x), mapY(pts[0].y));
    for (let i = 1; i < pts.length; i++) {
      sCtx.lineTo(mapX(pts[i].x), mapY(pts[i].y));
    }
    sCtx.closePath();
    for (const hole of sh.holes) {
      const hpts = hole.getPoints(24);
      if (hpts.length < 3) continue;
      sCtx.moveTo(mapX(hpts[0].x), mapY(hpts[0].y));
      for (let i = 1; i < hpts.length; i++) {
        sCtx.lineTo(mapX(hpts[i].x), mapY(hpts[i].y));
      }
      sCtx.closePath();
    }
    sCtx.fill('evenodd');
  }

  return createSilhouetteShadowFromCanvas(sil);
}

/**
 * Transforms a THREE.Shape from SVG coordinate space (Y-down) into centered Three.js
 * world space (Y-up) while preserving exact Bezier curves & holes at infinite precision!
 */
function transformSvgShapeToWorld(
  srcShape: THREE.Shape,
  centerX: number,
  centerY: number,
  scale: number
): THREE.Shape {
  const mapX = (x: number) => (x - centerX) * scale;
  const mapY = (y: number) => -(y - centerY) * scale;

  const transformPath = (src: THREE.Path, dst: THREE.Path) => {
    const curves = src.curves;
    if (!curves || curves.length === 0) return;

    const firstStart = curves[0].getPoint(0);
    dst.moveTo(mapX(firstStart.x), mapY(firstStart.y));

    for (const c of curves) {
      if (c instanceof THREE.LineCurve) {
        dst.lineTo(mapX(c.v2.x), mapY(c.v2.y));
      } else if (c instanceof THREE.QuadraticBezierCurve) {
        dst.quadraticCurveTo(
          mapX(c.v1.x),
          mapY(c.v1.y),
          mapX(c.v2.x),
          mapY(c.v2.y)
        );
      } else if (c instanceof THREE.CubicBezierCurve) {
        dst.bezierCurveTo(
          mapX(c.v1.x),
          mapY(c.v1.y),
          mapX(c.v2.x),
          mapY(c.v2.y),
          mapX(c.v3.x),
          mapY(c.v3.y)
        );
      } else {
        const pts = c.getPoints(16);
        for (let i = 1; i < pts.length; i++) {
          dst.lineTo(mapX(pts[i].x), mapY(pts[i].y));
        }
      }
    }
    dst.closePath();
  };

  const out = new THREE.Shape();
  transformPath(srcShape, out);

  for (const hole of srcShape.holes) {
    const h = new THREE.Path();
    transformPath(hole, h);
    if (h.curves.length > 0) {
      out.holes.push(h);
    }
  }
  return out;
}

/**
 * Parses an uploaded `.svg` file directly into NATIVE MATHEMATICAL BEZIER VECTOR SHAPES
 * using `THREE.SVGLoader` (`curveSegments: 48` — ZERO raster stair-stepping or wavy aliasing!),
 * while sampling the browser-rendered SVG canvas at each vector shape's interior to classify
 * ivory vs 18k brushed gold accurately (even with complex SVG gradients or CSS classes).
 * Falls back cleanly to `buildVlvLogoFromImage` if the SVG uses unsupported masks/images.
 */
export function buildVlvLogoFromSvgText(
  svgText: string,
  renderedImg: HTMLImageElement,
  grainTexture: THREE.CanvasTexture,
  maxAnisotropy: number
): BuiltVlvLogo {
  const cleanedSvg = prepareCleanSvgForRasterization(svgText);

  // If SVG uses raster masks/clipPaths/embedded images that SVGLoader ignores, use bitmap path
  if (/<(mask|clipPath|image|foreignObject)\b/i.test(cleanedSvg)) {
    return buildVlvLogoFromImage(renderedImg, grainTexture, maxAnisotropy, false);
  }

  let parsed: ReturnType<SVGLoader['parse']>;
  try {
    const loader = new SVGLoader();
    parsed = loader.parse(cleanedSvg);
  } catch {
    return buildVlvLogoFromImage(renderedImg, grainTexture, maxAnisotropy, false);
  }

  const vb = parseSvgViewBox(cleanedSvg);
  const vbMinX = vb ? vb.minX : 0;
  const vbMinY = vb ? vb.minY : 0;
  const vbW = vb ? Math.max(1, vb.maxX - vb.minX) : Math.max(1, renderedImg.naturalWidth || 1024);
  const vbH = vb ? Math.max(1, vb.maxY - vb.minY) : Math.max(1, renderedImg.naturalHeight || 1024);
  const vbArea = vbW * vbH;

  const gradientColors = extractSvgGradientColorMap(cleanedSvg);

  interface ExtractedSvgItem {
    id: number;
    shape: THREE.Shape;
    outerPts: Point2D[];
    holePolys: Point2D[][];
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    absArea: number;
    fillStyle: string;
    pathColorRgb: { r: number; g: number; b: number } | null;
    rgb: { r: number; g: number; b: number } | null;
    isDarkNeutral: boolean;
  }

  const items: ExtractedSvgItem[] = [];
  let nextId = 0;

  for (const path of parsed.paths) {
    const style = path.userData?.style as Record<string, string> | undefined;
    const fill = (style?.fill || '').trim();
    const fillLower = fill.toLowerCase();
    const fillOpacity =
      style?.fillOpacity !== undefined ? parseFloat(style.fillOpacity) : 1;
    const opacity = style?.opacity !== undefined ? parseFloat(style.opacity) : 1;
    if (fillLower === 'none' || fillOpacity <= 0.02 || opacity <= 0.02) continue;

    let shapes: THREE.Shape[];
    try {
      shapes = path.toShapes();
    } catch {
      continue;
    }

    const pathColorRgb =
      path.color && !fillLower.startsWith('url(') && fillLower.length > 0
        ? {
            r: Math.round(path.color.r * 255),
            g: Math.round(path.color.g * 255),
            b: Math.round(path.color.b * 255),
          }
        : null;

    for (const shape of shapes) {
      const extracted = shape.extractPoints(18);
      if (extracted.shape.length < 3) continue;
      const outerPts: Point2D[] = extracted.shape.map((v) => ({ x: v.x, y: v.y }));
      const holePolys: Point2D[][] = extracted.holes
        .filter((h) => h.length >= 3)
        .map((h) => h.map((v) => ({ x: v.x, y: v.y })));

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of outerPts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }

      const w = maxX - minX;
      const h = maxY - minY;
      const absArea = Math.abs(polygonSignedArea(outerPts));
      if (absArea < vbArea * 0.00004 || w < 1e-4 || h < 1e-4) continue;

      items.push({
        id: nextId++,
        shape,
        outerPts,
        holePolys,
        minX,
        maxX,
        minY,
        maxY,
        absArea,
        fillStyle: fill,
        pathColorRgb,
        rgb: null,
        isDarkNeutral: false,
      });
    }
  }

  if (items.length === 0) {
    return buildVlvLogoFromImage(renderedImg, grainTexture, maxAnisotropy, false);
  }

  // Render clean SVG image to a 512px reference canvas AND strip any solid backdrop pixels
  // so fallback interior color sampling works cleanly when CSS stylesheets define fills.
  const sampleSize = 512;
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sampleSize;
  sampleCanvas.height = sampleSize;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  let sampleRgba: Uint8ClampedArray | null = null;
  if (sampleCtx) {
    sampleCtx.clearRect(0, 0, sampleSize, sampleSize);
    sampleCtx.drawImage(renderedImg, 0, 0, sampleSize, sampleSize);
    const imgData = sampleCtx.getImageData(0, 0, sampleSize, sampleSize);
    removeSolidBackdropPixels(imgData.data, sampleSize, sampleSize);
    sampleRgba = imgData.data;
  }

  const applyResolvedRgb = (
    item: ExtractedSvgItem,
    r: number,
    g: number,
    b: number
  ) => {
    item.rgb = { r, g, b };
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
    if (maxC < 74 && sat < 0.25) {
      item.isDarkNeutral = true;
    }
  };

  // Determine exact RGB & dark-neutral status for every extracted vector shape
  for (const item of items) {
    // 1. Explicit CSS fill color (exact for solid fills like #121214 or #f4f0e8)
    const parsedCss = parseCssColorToRgb(item.fillStyle);
    if (parsedCss) {
      applyResolvedRgb(
        item,
        parsedCss.r * 255,
        parsedCss.g * 255,
        parsedCss.b * 255
      );
      continue;
    }

    // 2. Direct SVG <linearGradient> / <radialGradient> stop average (exact even on thin strokes!)
    const gradMatch = /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/i.exec(item.fillStyle);
    if (gradMatch) {
      const gradRgb = gradientColors[gradMatch[1]];
      if (gradRgb) {
        applyResolvedRgb(item, gradRgb.r, gradRgb.g, gradRgb.b);
        continue;
      }
    }

    // 3. SVGLoader resolved inherited/class color (when not a url() reference)
    if (item.pathColorRgb) {
      applyResolvedRgb(
        item,
        item.pathColorRgb.r,
        item.pathColorRgb.g,
        item.pathColorRgb.b
      );
      continue;
    }

    // 4. Fallback: dense interior pixel sampling on the rendered SVG canvas
    if (sampleRgba) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let hits = 0;
      let transparentHits = 0;

      const grid = 11;
      for (let gy = 1; gy <= grid; gy++) {
        const sy = item.minY + ((item.maxY - item.minY) * gy) / (grid + 1);
        for (let gx = 1; gx <= grid; gx++) {
          const sx = item.minX + ((item.maxX - item.minX) * gx) / (grid + 1);
          if (!pointInPolygon2D(sx, sy, item.outerPts)) continue;
          let inHole = false;
          for (const hp of item.holePolys) {
            if (pointInPolygon2D(sx, sy, hp)) {
              inHole = true;
              break;
            }
          }
          if (inHole) continue;

          const px = Math.max(
            0,
            Math.min(sampleSize - 1, Math.floor(((sx - vbMinX) / vbW) * sampleSize))
          );
          const py = Math.max(
            0,
            Math.min(sampleSize - 1, Math.floor(((sy - vbMinY) / vbH) * sampleSize))
          );
          const off = (py * sampleSize + px) * 4;
          if (sampleRgba[off + 3] >= 96) {
            sumR += sampleRgba[off];
            sumG += sampleRgba[off + 1];
            sumB += sampleRgba[off + 2];
            hits++;
          } else {
            transparentHits++;
          }
        }
      }

      if (hits > 0) {
        applyResolvedRgb(item, sumR / hits, sumG / hits, sumB / hits);
      } else if (transparentHits >= 6 && item.absArea > vbArea * 0.04) {
        // Large region stripped cleanly by removeSolidBackdropPixels -> dark/solid backdrop
        item.isDarkNeutral = true;
      }
    }
  }

  // Classify with our pure, unit-tested vector filter (strips ALL enclosing squares & dark backdrops!)
  const descriptors: SvgShapeDescriptor[] = items.map((it) => ({
    id: it.id,
    minX: it.minX,
    maxX: it.maxX,
    minY: it.minY,
    maxY: it.maxY,
    absArea: it.absArea,
    rgb: it.rgb,
    isDarkNeutral: it.isDarkNeutral,
  }));
  const classified = classifySvgVectorShapes(descriptors, vbW, vbH);

  const itemById = new Map<number, ExtractedSvgItem>(items.map((it) => [it.id, it]));

  // Attach any dark interior fake-hole cutouts as true THREE.Path holes on ALL enclosing foreground shapes
  for (const [cutoutIdStr, parentIds] of Object.entries(
    classified.cutoutParentsById
  )) {
    const cutout = itemById.get(Number(cutoutIdStr));
    if (!cutout || cutout.outerPts.length < 3) continue;
    const cutCx = (cutout.minX + cutout.maxX) * 0.5;
    const cutCy = (cutout.minY + cutout.maxY) * 0.5;

    for (const parentId of parentIds) {
      const parent = itemById.get(parentId);
      if (!parent) continue;
      const alreadyHasHole = parent.holePolys.some((hp) =>
        pointInPolygon2D(cutCx, cutCy, hp)
      );
      if (alreadyHasHole) continue;
      const holePath = new THREE.Path(
        cutout.outerPts.map((p) => new THREE.Vector2(p.x, p.y))
      );
      parent.shape.holes.push(holePath);
      parent.holePolys.push(cutout.outerPts);
    }
  }

  const haloItems = classified.haloIds
    .map((id) => itemById.get(id))
    .filter((x): x is ExtractedSvgItem => Boolean(x));
  const bodyIds = Object.keys(classified.bodyRoles).map(Number);
  const bodyItems = bodyIds
    .map((id) => itemById.get(id))
    .filter((x): x is ExtractedSvgItem => Boolean(x));

  if (bodyItems.length === 0) {
    return buildVlvLogoFromImage(renderedImg, grainTexture, maxAnisotropy, false);
  }

  // Compute clean foreground union bounds AFTER background plates have been stripped!
  const fgItems = [...haloItems, ...bodyItems];
  let fgMinX = Infinity;
  let fgMaxX = -Infinity;
  let fgMinY = Infinity;
  let fgMaxY = -Infinity;
  for (const it of fgItems) {
    if (it.minX < fgMinX) fgMinX = it.minX;
    if (it.maxX > fgMaxX) fgMaxX = it.maxX;
    if (it.minY < fgMinY) fgMinY = it.minY;
    if (it.maxY > fgMaxY) fgMaxY = it.maxY;
  }
  const fgW = Math.max(1e-4, fgMaxX - fgMinX);
  const fgH = Math.max(1e-4, fgMaxY - fgMinY);
  const fgSpan = Math.max(fgW, fgH);
  const fgCenterX = (fgMinX + fgMaxX) * 0.5;
  const fgCenterY = (fgMinY + fgMaxY) * 0.5;
  const planeSpan = 2.8;
  const worldScale = planeSpan / (fgSpan * 1.28);

  let haloPlacement: HaloPlacement = { ...VLV_DEFAULT_HALO_PLACEMENT };
  if (haloItems.length > 0) {
    let hMinX = Infinity;
    let hMaxX = -Infinity;
    let hMinY = Infinity;
    let hMaxY = -Infinity;
    for (const c of haloItems) {
      if (c.minX < hMinX) hMinX = c.minX;
      if (c.maxX > hMaxX) hMaxX = c.maxX;
      if (c.minY < hMinY) hMinY = c.minY;
      if (c.maxY > hMaxY) hMaxY = c.maxY;
    }
    const hCx = (hMinX + hMaxX) * 0.5;
    const hCy = (hMinY + hMaxY) * 0.5;
    const wWorld = (hMaxX - hMinX) * worldScale;
    const hWorld = (hMaxY - hMinY) * worldScale;
    haloPlacement = {
      centerX: (hCx - fgCenterX) * worldScale,
      centerY: -(hCy - fgCenterY) * worldScale,
      centerZ: 0.0,
      radius: Math.max(0.28, wWorld * 0.46),
      tiltX: 0.34,
      rollZ: 0.024,
      tubeRadius: Math.max(0.038, Math.min(0.054, hWorld * 0.24)),
    };
  }

  const haloPalette: HaloColorPalette = { ...NORMAL_LOGO_HALO_PALETTE };
  const goldMat = createLuxuryGoldMaterial(grainTexture, haloPalette);
  const group = new THREE.Group();
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [goldMat];
  const ownedTextures: THREE.Texture[] = [];
  const backMeshes: THREE.Object3D[] = [];
  let triangleCount = 0;
  let partCount = 2;

  const ivoryShapesWorld = bodyItems
    .filter((it) => classified.bodyRoles[it.id] === 'ivory')
    .map((it) => transformSvgShapeToWorld(it.shape, fgCenterX, fgCenterY, worldScale));
  // STRICTLY ONLY genuine gold shapes — NEVER dump dark or unknown 'other' shapes into gold!
  const goldShapesWorld = bodyItems
    .filter((it) => classified.bodyRoles[it.id] === 'gold')
    .map((it) => transformSvgShapeToWorld(it.shape, fgCenterX, fgCenterY, worldScale));
  const otherBodyCount = bodyItems.filter(
    (it) => classified.bodyRoles[it.id] === 'other'
  ).length;

  const isTwoTone = ivoryShapesWorld.length > 0 && otherBodyCount === 0;

  if (isTwoTone) {
    // === INFINITE-PRECISION NATIVE BEZIER 2-LAYER JEWELRY SCULPTURE ===
    // 1. Solid 18k Brushed Champagne-Gold Chassis (solid gold back + walls + undercut; tucked cleanly
    //    behind the porcelain outer bevel so gold/white NEVER double-edge fight along the front silhouette!)
    const chassisShapes = [...goldShapesWorld, ...ivoryShapesWorld];
    const goldDepth = 0.118;
    const goldGeo = new THREE.ExtrudeGeometry(chassisShapes, {
      depth: goldDepth,
      bevelEnabled: true,
      bevelThickness: 0.009,
      bevelSize: 0.0026,
      bevelOffset: -0.0028,
      bevelSegments: 10,
      curveSegments: 72,
    });
    goldGeo.translate(0, 0, -0.068);
    applyCreasedSmoothNormals(goldGeo, 58);
    ownedGeometries.push(goldGeo);

    const goldMesh = new THREE.Mesh(goldGeo, goldMat);
    goldMesh.renderOrder = 2;
    group.add(goldMesh);

    triangleCount += goldGeo.index
      ? Math.round(goldGeo.index.count / 3)
      : Math.round(goldGeo.attributes.position.count / 3);

    // 2. Raised Satin Pearl-Porcelain Ivory Front Inlay ONLY (solid 18k gold back -> ZERO white peeking from behind!)
    const porcelainMat = createLuxuryPorcelainMaterial();
    ownedMaterials.push(porcelainMat);

    const frontDepth = 0.02;
    const frontGeo = new THREE.ExtrudeGeometry(ivoryShapesWorld, {
      depth: frontDepth,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.0022,
      bevelOffset: 0,
      bevelSegments: 12,
      curveSegments: 72,
    });
    frontGeo.translate(0, 0, 0.048);
    applyCreasedSmoothNormals(frontGeo, 58);
    ownedGeometries.push(frontGeo);

    const frontMesh = new THREE.Mesh(frontGeo, porcelainMat);
    frontMesh.renderOrder = 1;
    group.add(frontMesh);

    triangleCount += frontGeo.index
      ? Math.round(frontGeo.index.count / 3)
      : Math.round(frontGeo.attributes.position.count / 3);
    partCount = 2;
  } else {
    // Multi-color arbitrary SVG: still extrude TRUE native Bezier shapes with 1024px UV cap!
    const allBodyWorld = bodyItems.map((it) =>
      transformSvgShapeToWorld(it.shape, fgCenterX, fgCenterY, worldScale)
    );

    const texSize = 1024;
    const capCanvas = document.createElement('canvas');
    capCanvas.width = texSize;
    capCanvas.height = texSize;
    const capCtx = capCanvas.getContext('2d', { willReadFrequently: true });
    if (capCtx) {
      capCtx.clearRect(0, 0, texSize, texSize);
      const scaleToCap = (texSize / planeSpan) * worldScale;
      const dx = texSize * 0.5 + (vbMinX - fgCenterX) * scaleToCap;
      const dy = texSize * 0.5 + (vbMinY - fgCenterY) * scaleToCap;
      capCtx.drawImage(renderedImg, dx, dy, vbW * scaleToCap, vbH * scaleToCap);
      const bleed = capCtx.getImageData(0, 0, texSize, texSize);
      dilateEdgeColorsRgba(bleed.data, texSize, texSize, 8);
      capCtx.putImageData(bleed, 0, 0);
    }

    const albedoTex = new THREE.CanvasTexture(capCanvas);
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
    albedoTex.minFilter = THREE.LinearMipmapLinearFilter;
    albedoTex.magFilter = THREE.LinearFilter;
    ownedTextures.push(albedoTex);

    const frontCapMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: albedoTex,
      metalness: 0.06,
      roughness: 0.25,
      clearcoat: 0.48,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.98,
    });
    ownedMaterials.push(frontCapMat);

    const extrudeDepth = 0.125;
    const extrudeGeo = new THREE.ExtrudeGeometry(allBodyWorld, {
      depth: extrudeDepth,
      bevelEnabled: true,
      bevelThickness: 0.009,
      bevelSize: 0.0024,
      bevelOffset: 0,
      bevelSegments: 10,
      curveSegments: 72,
    });
    extrudeGeo.translate(0, 0, -extrudeDepth * 0.5);

    const posAttr = extrudeGeo.attributes.position;
    const uvAttr = extrudeGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      uvAttr.setXY(
        i,
        posAttr.getX(i) / planeSpan + 0.5,
        posAttr.getY(i) / planeSpan + 0.5
      );
    }
    uvAttr.needsUpdate = true;
    applyCreasedSmoothNormals(extrudeGeo, 58);
    ownedGeometries.push(extrudeGeo);

    const emblemMesh = new THREE.Mesh(extrudeGeo, [frontCapMat, goldMat]);
    emblemMesh.renderOrder = 1;
    group.add(emblemMesh);

    triangleCount = extrudeGeo.index
      ? Math.round(extrudeGeo.index.count / 3)
      : Math.round(posAttr.count / 3);
  }

  const svgShadowShapes = isTwoTone
    ? [...goldShapesWorld, ...ivoryShapesWorld]
    : bodyItems.map((it) =>
        transformSvgShapeToWorld(it.shape, fgCenterX, fgCenterY, worldScale)
      );
  const shadowTexture = createSilhouetteShadowFromShapes(
    svgShadowShapes,
    planeSpan
  );
  if (shadowTexture) {
    ownedTextures.push(shadowTexture);
  }

  return {
    group,
    haloPlacement,
    haloPalette,
    shadowTexture,
    triangleCount,
    partCount,
    setRevealOpacity: createLogoRevealController(group, ownedMaterials, backMeshes),
    setGoldMode: (goldMode: boolean) => applyGoldModeToMaterial(goldMat, goldMode),
    dispose: () => {
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
      ownedTextures.forEach((t) => t.dispose());
    },
  };
}

/**
 * Builds a PRECISION-SCULPTED, RAZOR-SHARP LUXURY 3D EMBLEM (`THREE.ExtrudeGeometry`)
 * from PNG / bitmap assets via 440px Marching Squares + Multi-Scale Curvature-Preserving
 * Taubin Smoothing + Dual Cubic B-Spline Refinement + Creased Vertex Normals.
 */
export function buildVlvLogoFromImage(
  img: HTMLImageElement,
  grainTexture: THREE.CanvasTexture,
  maxAnisotropy: number,
  isDefaultVlv = true
): BuiltVlvLogo {
  const workSize = 1024;

  const rawCanvas = document.createElement('canvas');
  rawCanvas.width = workSize;
  rawCanvas.height = workSize;
  const rawCtx = rawCanvas.getContext('2d', { willReadFrequently: true });

  const srcW = Math.max(1, img.naturalWidth || workSize);
  const srcH = Math.max(1, img.naturalHeight || workSize);
  const fitScale = Math.min(workSize / srcW, workSize / srcH);
  const drawW = Math.round(srcW * fitScale);
  const drawH = Math.round(srcH * fitScale);
  const drawX = Math.floor((workSize - drawW) * 0.5);
  const drawY = Math.floor((workSize - drawH) * 0.5);

  if (rawCtx) {
    rawCtx.clearRect(0, 0, workSize, workSize);
    rawCtx.drawImage(img, drawX, drawY, drawW, drawH);
  }

  let haloPlacement: HaloPlacement = { ...VLV_DEFAULT_HALO_PLACEMENT };
  const haloPalette: HaloColorPalette = { ...LUXURY_GOLD_HALO_PALETTE };

  const bodyCanvas = document.createElement('canvas');
  bodyCanvas.width = workSize;
  bodyCanvas.height = workSize;
  const ctx = bodyCanvas.getContext('2d', { willReadFrequently: true });

  const planeSpan = 2.8;

  if (rawCtx && ctx) {
    if (isDefaultVlv) {
      ctx.clearRect(0, 0, workSize, workSize);
      ctx.drawImage(rawCanvas, 0, 0);
      // Cleanly remove Band 1 (halo lives in y=68..100 on 512px, gap is y=101..122)
      const maskY = Math.round((114 / 512) * workSize);
      ctx.clearRect(0, 0, workSize, maskY);
    } else {
      const rawImgData = rawCtx.getImageData(0, 0, workSize, workSize);
      removeSolidBackdropPixels(rawImgData.data, workSize, workSize);
      rawCtx.putImageData(rawImgData, 0, 0);

      const d = rawImgData.data;
      let minX = workSize;
      let minY = workSize;
      let maxX = 0;
      let maxY = 0;
      for (let y = 0; y < workSize; y++) {
        const rowOff = y * workSize * 4;
        for (let x = 0; x < workSize; x++) {
          if (d[rowOff + x * 4 + 3] > 28) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (maxX > minX && maxY > minY) {
        const fgW = maxX - minX + 1;
        const fgH = maxY - minY + 1;
        const pad = Math.round(Math.max(fgW, fgH) * 0.14);
        const cropSpan = Math.max(fgW, fgH) + pad * 2;
        const targetScale = workSize / cropSpan;
        const dstW = fgW * targetScale;
        const dstH = fgH * targetScale;
        const dstX = (workSize - dstW) * 0.5;
        const dstY = (workSize - dstH) * 0.5;

        ctx.clearRect(0, 0, workSize, workSize);
        ctx.drawImage(rawCanvas, minX, minY, fgW, fgH, dstX, dstY, dstW, dstH);

        const cropped = ctx.getImageData(0, 0, workSize, workSize);
        const cd = cropped.data;
        const rowCounts = new Int32Array(workSize);
        for (let y = 0; y < workSize; y++) {
          const rowOff = y * workSize * 4;
          let count = 0;
          for (let x = 0; x < workSize; x++) {
            if (cd[rowOff + x * 4 + 3] > 32) count++;
          }
          rowCounts[y] = count;
        }

        let firstBandStart = -1;
        let firstBandEnd = -1;
        let gapStart = -1;
        let gapEnd = -1;
        const topSearchLimit = Math.floor(workSize * 0.44);
        for (let y = 0; y < topSearchLimit; y++) {
          if (firstBandStart < 0 && rowCounts[y] > 4) {
            firstBandStart = y;
          } else if (firstBandStart >= 0 && gapStart < 0 && rowCounts[y] <= 2) {
            firstBandEnd = y - 1;
            gapStart = y;
          } else if (gapStart >= 0 && rowCounts[y] > 8) {
            gapEnd = y - 1;
            break;
          }
        }

        if (
          firstBandStart >= 0 &&
          firstBandEnd > firstBandStart &&
          gapEnd > gapStart &&
          gapEnd - gapStart >= Math.max(4, Math.floor(workSize * 0.01))
        ) {
          let hMinX = workSize;
          let hMaxX = 0;
          for (let y = firstBandStart; y <= firstBandEnd; y++) {
            const rowOff = y * workSize * 4;
            for (let x = 0; x < workSize; x++) {
              if (cd[rowOff + x * 4 + 3] > 32) {
                if (x < hMinX) hMinX = x;
                if (x > hMaxX) hMaxX = x;
              }
            }
          }
          const hW = hMaxX - hMinX;
          const hH = firstBandEnd - firstBandStart;
          if (hW > hH * 1.4 && hW < workSize * 0.6) {
            const cutY = Math.floor((firstBandEnd + gapEnd) * 0.5);
            ctx.clearRect(0, 0, workSize, cutY);

            const cxNorm = ((hMinX + hMaxX) * 0.5) / workSize - 0.5;
            const cyNorm =
              0.5 - ((firstBandStart + firstBandEnd) * 0.5) / workSize;
            const wWorld = (hW / workSize) * planeSpan;
            const hWorld = (hH / workSize) * planeSpan;

            const ratio = Math.max(
              0.16,
              Math.min(0.42, hWorld / Math.max(0.01, wWorld))
            );
            haloPlacement = {
              centerX: cxNorm * planeSpan,
              centerY: cyNorm * planeSpan,
              centerZ: 0.0,
              radius: Math.max(0.24, wWorld * 0.44),
              tiltX: Math.max(0.32, Math.min(0.44, Math.asin(ratio) + 0.14)),
              rollZ: 0.02,
              tubeRadius: Math.max(0.036, Math.min(0.052, hWorld * 0.25)),
            };
          }
        }
      } else {
        ctx.clearRect(0, 0, workSize, workSize);
        ctx.drawImage(rawCanvas, 0, 0);
      }
    }
  }

  const goldMat = createLuxuryGoldMaterial(grainTexture, haloPalette);

  const group = new THREE.Group();
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [goldMat];
  const ownedTextures: THREE.Texture[] = [];
  const backMeshes: THREE.Object3D[] = [];
  let triangleCount = 0;
  let partCount = 2;

  const bodyRgba = ctx
    ? ctx.getImageData(0, 0, workSize, workSize).data
    : null;

  if (bodyRgba) {
    const analysis = extractTwoTonePorcelainGoldMasks(
      bodyRgba,
      workSize,
      workSize
    );

    if (isDefaultVlv || analysis.isTwoTonePorcelainGold) {
      const fullTraced = traceSmoothShapesFromMask(
        analysis.alphaMask,
        workSize,
        workSize,
        planeSpan,
        512,
        0.48
      );
      const ivoryTraced = traceSmoothShapesFromMask(
        analysis.ivoryMask,
        workSize,
        workSize,
        planeSpan,
        512,
        0.48
      );

      if (fullTraced.length > 0) {
        const goldShapes = toThreeShapes(fullTraced);
        const goldDepth = 0.114;
        const goldGeo = new THREE.ExtrudeGeometry(goldShapes, {
          depth: goldDepth,
          bevelEnabled: true,
          bevelThickness: 0.006,
          bevelSize: 0.0014,
          bevelOffset: 0,
          bevelSegments: 8,
          curveSegments: 24,
        });
        goldGeo.translate(0, 0, -0.068);
        applyCreasedSmoothNormals(goldGeo, 58);
        ownedGeometries.push(goldGeo);

        const goldMesh = new THREE.Mesh(goldGeo, goldMat);
        goldMesh.renderOrder = 1;
        group.add(goldMesh);

        triangleCount += goldGeo.index
          ? Math.round(goldGeo.index.count / 3)
          : Math.round(goldGeo.attributes.position.count / 3);
      }

      if (ivoryTraced.length > 0) {
        const porcelainMat = createLuxuryPorcelainMaterial();
        ownedMaterials.push(porcelainMat);

        const ivoryShapes = toThreeShapes(ivoryTraced);
        const frontDepth = 0.016;
        const frontGeo = new THREE.ExtrudeGeometry(ivoryShapes, {
          depth: frontDepth,
          bevelEnabled: true,
          bevelThickness: 0.004,
          bevelSize: 0.0011,
          bevelOffset: 0,
          bevelSegments: 8,
          curveSegments: 24,
        });
        // Sit flush in front of goldGeo's flat front cap (+0.052) with ZERO Z-fighting or bevel overlap!
        frontGeo.translate(0, 0, 0.0525);
        applyCreasedSmoothNormals(frontGeo, 58);
        ownedGeometries.push(frontGeo);

        const frontMesh = new THREE.Mesh(frontGeo, porcelainMat);
        frontMesh.renderOrder = 1;
        group.add(frontMesh);

        triangleCount += frontGeo.index
          ? Math.round(frontGeo.index.count / 3)
          : Math.round(frontGeo.attributes.position.count / 3);
        partCount = 2;
      }
    } else if (ctx) {
      const tracedShapes = traceSmoothShapesFromRgba(
        bodyRgba,
        workSize,
        workSize,
        planeSpan,
        512
      );

      const bleedData = ctx.getImageData(0, 0, workSize, workSize);
      dilateEdgeColorsRgba(bleedData.data, workSize, workSize, 8);
      ctx.putImageData(bleedData, 0, 0);

      const aniso = Math.min(8, Math.max(1, maxAnisotropy));
      const albedoTex = new THREE.CanvasTexture(bodyCanvas);
      albedoTex.colorSpace = THREE.SRGBColorSpace;
      albedoTex.anisotropy = aniso;
      albedoTex.minFilter = THREE.LinearMipmapLinearFilter;
      albedoTex.magFilter = THREE.LinearFilter;
      ownedTextures.push(albedoTex);

      const frontCapMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: albedoTex,
        metalness: 0.06,
        roughness: 0.26,
        clearcoat: 0.48,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.98,
      });
      ownedMaterials.push(frontCapMat);

      if (tracedShapes.length > 0) {
        const threeShapes = toThreeShapes(tracedShapes);
        const extrudeDepth = 0.125;
        const extrudeGeo = new THREE.ExtrudeGeometry(threeShapes, {
          depth: extrudeDepth,
          bevelEnabled: true,
          bevelThickness: 0.009,
          bevelSize: 0.0028,
          bevelOffset: 0,
          bevelSegments: 10,
          curveSegments: 24,
        });
        extrudeGeo.translate(0, 0, -extrudeDepth * 0.5);

        const posAttr = extrudeGeo.attributes.position;
        const uvAttr = extrudeGeo.attributes.uv;
        for (let i = 0; i < posAttr.count; i++) {
          const x = posAttr.getX(i);
          const y = posAttr.getY(i);
          uvAttr.setXY(i, x / planeSpan + 0.5, y / planeSpan + 0.5);
        }
        uvAttr.needsUpdate = true;
        applyCreasedSmoothNormals(extrudeGeo, 58);
        ownedGeometries.push(extrudeGeo);

        const emblemMesh = new THREE.Mesh(extrudeGeo, [frontCapMat, goldMat]);
        emblemMesh.renderOrder = 1;
        group.add(emblemMesh);

        triangleCount = extrudeGeo.index
          ? Math.round(extrudeGeo.index.count / 3)
          : Math.round(posAttr.count / 3);
      } else {
        const fallbackGeo = new THREE.PlaneGeometry(planeSpan, planeSpan);
        ownedGeometries.push(fallbackGeo);
        group.add(new THREE.Mesh(fallbackGeo, frontCapMat));
        triangleCount = 2;
      }
    }
  }

  const shadowTexture = createSilhouetteShadowFromCanvas(bodyCanvas);
  if (shadowTexture) {
    ownedTextures.push(shadowTexture);
  }

  const dispose = () => {
    ownedGeometries.forEach((g) => g.dispose());
    ownedMaterials.forEach((m) => m.dispose());
    ownedTextures.forEach((t) => t.dispose());
  };

  return {
    group,
    haloPlacement,
    haloPalette,
    shadowTexture,
    triangleCount,
    partCount,
    setRevealOpacity: createLogoRevealController(group, ownedMaterials, backMeshes),
    setGoldMode: (goldMode: boolean) => applyGoldModeToMaterial(goldMat, goldMode),
    dispose,
  };
}

/**
 * Analyzes an RGBA image buffer to detect clean two-tone pearl-ivory + metallic-gold
 * luxury emblems (such as the VLV logo PNG) and produces smooth continuous [0..1]
 * scalar masks for BOTH the full gold chassis silhouette and the raised porcelain face.
 */
function extractTwoTonePorcelainGoldMasks(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): {
  isTwoTonePorcelainGold: boolean;
  alphaMask: Float32Array;
  ivoryMask: Float32Array;
} {
  const total = width * height;
  const alphaMask = new Float32Array(total);
  const ivoryMask = new Float32Array(total);

  let opaqueCount = 0;
  let ivoryCount = 0;
  let goldCount = 0;

  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const a = rgba[off + 3] / 255;
    alphaMask[i] = a;
    if (a < 0.08) continue;

    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

    const satWeight = clamp01((0.28 - sat) / 0.1);
    ivoryMask[i] = a * satWeight;

    if (a >= 0.5) {
      opaqueCount++;
      if (sat < 0.23 && maxC > 165) {
        ivoryCount++;
      } else if (r >= g && g > b && sat >= 0.23) {
        goldCount++;
      }
    }
  }

  const twoToneRatio =
    opaqueCount > 0 ? (ivoryCount + goldCount) / opaqueCount : 0;
  const isTwoTonePorcelainGold =
    twoToneRatio >= 0.86 &&
    ivoryCount >= Math.max(400, opaqueCount * 0.45) &&
    goldCount >= Math.max(120, opaqueCount * 0.04);

  return { isTwoTonePorcelainGold, alphaMask, ivoryMask };
}
