import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySvgVectorShapes,
  colorsClose,
  detectSolidBackdropColor,
  extractSvgGradientColorMap,
  isBackgroundCutoutShape,
  isBackgroundRectCandidate,
  isHaloBandCandidate,
  parseSvgViewBox,
  pointInPolygon2D,
  polygonSignedArea,
  removeSolidBackdropPixels,
  sampleHaloPaletteFromPixels,
  type SvgShapeDescriptor,
} from './svgCleanup';

test('parseSvgViewBox reads viewBox and falls back to width/height', () => {
  assert.deepEqual(
    parseSvgViewBox('<svg viewBox="0 0 1920 1080"><rect/></svg>'),
    { minX: 0, minY: 0, maxX: 1920, maxY: 1080 }
  );
  assert.deepEqual(
    parseSvgViewBox('<svg width="512px" height="512px"><path/></svg>'),
    { minX: 0, minY: 0, maxX: 512, maxY: 512 }
  );
  assert.equal(parseSvgViewBox('<svg></svg>'), null);
});

test('isBackgroundRectCandidate strips full-artboard dark backdrop rects but keeps logo paths', () => {
  const vb = { minX: 0, minY: 0, maxX: 1920, maxY: 1080 };
  assert.equal(
    isBackgroundRectCandidate(
      { minX: 0, minY: 0, maxX: 1920, maxY: 1080 },
      vb,
      '',
      'rect',
      4
    ),
    true
  );
  assert.equal(
    isBackgroundRectCandidate(
      { minX: 100, minY: 100, maxX: 500, maxY: 500 },
      vb,
      'layer-background',
      'path',
      4
    ),
    true
  );
  assert.equal(
    isBackgroundRectCandidate(
      { minX: 600, minY: 220, maxX: 1450, maxY: 960 },
      vb,
      'letter-a',
      'path',
      4
    ),
    false
  );
});

test('isBackgroundCutoutShape detects dark interior hole shapes inside larger foreground shapes', () => {
  const outer = { minX: 100, minY: 100, maxX: 500, maxY: 500 };
  const innerHole = { minX: 210, minY: 260, maxX: 340, maxY: 380 };
  const darkBg = { r: 20 / 255, g: 21 / 255, b: 23 / 255 };
  assert.equal(
    isBackgroundCutoutShape(innerHole, outer, '#141517', darkBg),
    true
  );
  assert.equal(
    isBackgroundCutoutShape(innerHole, outer, '#d8ae3b', darkBg),
    false
  );
  assert.equal(
    isBackgroundCutoutShape(innerHole, outer, '#111111', null),
    true
  );
});

test('pointInPolygon2D and polygonSignedArea identify contained holes accurately', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  assert.equal(pointInPolygon2D(5, 5, square), true);
  assert.equal(pointInPolygon2D(15, 5, square), false);
  assert.equal(Math.abs(polygonSignedArea(square)), 100);
  assert.equal(
    colorsClose({ r: 0.08, g: 0.09, b: 0.1 }, { r: 0.07, g: 0.08, b: 0.09 }),
    true
  );
});

test('isHaloBandCandidate identifies top oval golden halo and ignores letter body', () => {
  assert.equal(
    isHaloBandCandidate(
      { minX: 0.14, minY: 0.84, maxX: 0.84, maxY: 1.06 },
      '#e5b83b',
      '',
      false,
      true
    ),
    true
  );
  assert.equal(
    isHaloBandCandidate(
      { minX: -1.1, minY: -1.1, maxX: 1.05, maxY: 0.65 },
      '#f4f2ed',
      '',
      false,
      true
    ),
    false
  );
});

test('removeSolidBackdropPixels removes embedded dark square block while keeping ivory and yellow pixels intact', () => {
  const w = 64;
  const h = 64;
  const data = new Uint8ClampedArray(w * h * 4);

  for (let y = 8; y <= 55; y++) {
    for (let x = 8; x <= 55; x++) {
      const off = (y * w + x) * 4;
      data[off] = 20;
      data[off + 1] = 21;
      data[off + 2] = 23;
      data[off + 3] = 255;
    }
  }
  for (let y = 24; y <= 40; y++) {
    for (let x = 24; x <= 40; x++) {
      const off = (y * w + x) * 4;
      data[off] = 242;
      data[off + 1] = 238;
      data[off + 2] = 230;
      data[off + 3] = 255;
    }
  }
  for (let x = 24; x <= 40; x++) {
    const off = (41 * w + x) * 4;
    data[off] = 216;
    data[off + 1] = 174;
    data[off + 2] = 59;
    data[off + 3] = 255;
  }

  const detected = detectSolidBackdropColor(data, w, h);
  assert.ok(detected);
  assert.equal(detected.r, 20);

  const removed = removeSolidBackdropPixels(data, w, h);
  assert.equal(removed, true);

  assert.equal(data[(10 * w + 10) * 4 + 3], 0);
  assert.equal(data[(30 * w + 30) * 4 + 3], 255);
  assert.equal(data[(41 * w + 30) * 4 + 3], 255);
});

test('sampleHaloPaletteFromPixels extracts authentic golden palette from halo band pixels', () => {
  const w = 32;
  const h = 32;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 4; y <= 10; y++) {
    for (let x = 6; x <= 24; x++) {
      const off = (y * w + x) * 4;
      data[off] = 238;
      data[off + 1] = 192;
      data[off + 2] = 48;
      data[off + 3] = 255;
    }
  }
  const palette = sampleHaloPaletteFromPixels(data, w, h, 4, 26, 2, 12);
  assert.equal(palette.coreHex, '#eec030');
  assert.ok(palette.innerGlowHex.startsWith('#'));
  assert.ok(palette.emissiveHex.startsWith('#'));
});

test('classifySvgVectorShapes strips centered square backdrop plate, detects dark cutout hole, and separates top halo', () => {
  const shapes: SvgShapeDescriptor[] = [
    {
      id: 0,
      minX: 560,
      maxX: 1360,
      minY: 140,
      maxY: 940,
      absArea: 800 * 800,
      rgb: { r: 22, g: 22, b: 24 },
      isDarkNeutral: true,
    },
    {
      id: 1,
      minX: 980,
      maxX: 1180,
      minY: 200,
      maxY: 245,
      absArea: 4200,
      rgb: { r: 226, g: 184, b: 74 },
      isDarkNeutral: false,
    },
    {
      id: 2,
      minX: 660,
      maxX: 1260,
      minY: 295,
      maxY: 880,
      absArea: 68000,
      rgb: { r: 214, g: 168, b: 56 },
      isDarkNeutral: false,
    },
    {
      id: 3,
      minX: 650,
      maxX: 1250,
      minY: 290,
      maxY: 870,
      absArea: 62000,
      rgb: { r: 242, g: 238, b: 228 },
      isDarkNeutral: false,
    },
    {
      id: 4,
      minX: 820,
      maxX: 980,
      minY: 520,
      maxY: 660,
      absArea: 9000,
      rgb: { r: 20, g: 20, b: 22 },
      isDarkNeutral: true,
    },
  ];

  const classified = classifySvgVectorShapes(shapes, 1920, 1080);

  assert.deepEqual(classified.strippedBgIds, [0]);
  assert.equal(classified.cutoutParentById[4], 3);
  assert.deepEqual(classified.cutoutParentsById[4], [3, 2]);
  assert.deepEqual(classified.haloIds, [1]);
  assert.deepEqual(classified.bodyRoles, { 2: 'gold', 3: 'ivory' });
});

test('extractSvgGradientColorMap resolves linear/radial stop colors and href inheritance', () => {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="goldBase">
          <stop offset="0%" stop-color="#f0c850" />
          <stop offset="100%" style="stop-color:#b88018;stop-opacity:1" />
        </linearGradient>
        <linearGradient id="goldChild" xlink:href="#goldBase" />
        <radialGradient id="ivoryGrad">
          <stop offset="0%" stop-color="#ffffff" />
          <stop offset="100%" stop-color="#e8e2d6" />
        </radialGradient>
      </defs>
    </svg>
  `;
  const map = extractSvgGradientColorMap(svg);
  assert.ok(map.goldBase);
  assert.ok(map.goldBase.r > map.goldBase.g && map.goldBase.g > map.goldBase.b);
  assert.deepEqual(map.goldChild, map.goldBase);
  assert.ok(map.ivoryGrad);
  assert.ok(map.ivoryGrad.r > 235 && map.ivoryGrad.b > 225);
});

