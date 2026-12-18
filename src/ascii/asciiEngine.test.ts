import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASCII_COLS,
  ASCII_ROWS,
  VLV_ASCII_A_LINES,
  circleTangentChar,
  computeAsciiFrame,
  formatAsciiLoaderLine,
  sampleRgbaToAsciiTemplate,
} from './asciiEngine';
import {
  INTRO_DURATION_SECONDS,
  computeHaloDrawState,
  computeIntroState,
  computeLoopPose,
  computeMedallionLoopState,
} from '../motion/choreography';
import { buildWebEmbedSnippet } from '../utils/exportSnippet';

test('VLV ASCII calligraphic A template contains strictly printable 7-bit ASCII', () => {
  assert.equal(VLV_ASCII_A_LINES.length, 18);
  for (const line of VLV_ASCII_A_LINES) {
    assert.equal(line.length, 48);
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i);
      assert.ok(code >= 32 && code <= 126, `Non-ASCII char code ${code}`);
    }
  }
});

test('circleTangentChar aligns pure ASCII glyphs cleanly around 360 degrees', () => {
  // 12 o'clock (-PI/2) and 6 o'clock (PI/2) are horizontal tangents -> '-'
  assert.equal(circleTangentChar(-Math.PI / 2), '-');
  assert.equal(circleTangentChar(Math.PI / 2), '-');
  // 3 o'clock (0) and 9 o'clock (PI) are vertical tangents -> '|'
  assert.equal(circleTangentChar(0), '|');
  assert.equal(circleTangentChar(Math.PI), '|');
  // Diagonals
  assert.equal(circleTangentChar(-Math.PI / 4), '\\');
  assert.equal(circleTangentChar(Math.PI / 4), '/');
});

test('formatAsciiLoaderLine outputs deterministic real ASCII progress bar and spinner', () => {
  const start = formatAsciiLoaderLine(0, 0, 20);
  assert.equal(start.bar, '[....................]');
  assert.equal(start.percentText, '000%');
  assert.equal(start.spinner, '|');

  const mid = formatAsciiLoaderLine(50, 0.12, 20);
  assert.equal(mid.bar, '[==========>.........]');
  assert.equal(mid.percentText, '050%');
  assert.equal(mid.spinner, '/');

  const done = formatAsciiLoaderLine(100, 1.0, 20);
  assert.equal(done.bar, '[====================]');
  assert.equal(done.percentText, '100%');
  assert.equal(done.spinner, '*');
});

test('computeAsciiFrame renders clean circle, VLV A, and animated halo in pure 7-bit ASCII', () => {
  const settled = computeIntroState(INTRO_DURATION_SECONDS, true);
  const haloDraw = computeHaloDrawState(0, settled, false, 'ascii');
  const medallion = computeMedallionLoopState(0, settled, haloDraw, false);
  const pose = computeLoopPose(0, 'ascii', 0, 0, false);

  const circleFrame = computeAsciiFrame({
    intro: settled,
    haloDraw,
    medallion,
    pose,
    loopTime: 0,
    stageShape: 'circle',
    reducedMotion: false,
  });

  assert.equal(circleFrame.cols, ASCII_COLS);
  assert.equal(circleFrame.rows, ASCII_ROWS);
  assert.equal(circleFrame.lines.length, ASCII_ROWS);
  assert.ok(circleFrame.activeGlyphCount > 350);

  // Every rendered character must be strictly printable 7-bit ASCII
  for (const line of circleFrame.lines) {
    assert.equal(line.length, ASCII_COLS);
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i);
      assert.ok(code >= 32 && code <= 126, `Unexpected non-ASCII char ${code}`);
    }
  }

  // Verify all key roles appear in settled circle mode (ring + body + halo)
  const roles = new Set(
    circleFrame.styledRows.flatMap((row) => row.map((run) => run.role))
  );
  assert.ok(roles.has('ring'), 'Expected clean mathematical ASCII outer ring');
  assert.ok(roles.has('body'), 'Expected VLV calligraphic A body');
  assert.ok(roles.has('halo'), 'Expected animated ASCII golden halo');

  // Verify 'full' mode cleanly removes the outer ring while preserving body + halo
  const fullFrame = computeAsciiFrame({
    intro: settled,
    haloDraw,
    medallion,
    pose,
    loopTime: 0,
    stageShape: 'full',
    reducedMotion: false,
  });
  const fullRoles = new Set(
    fullFrame.styledRows.flatMap((row) => row.map((run) => run.role))
  );
  assert.equal(fullRoles.has('ring'), false);
  assert.equal(fullRoles.has('ring-highlight'), false);
  assert.ok(fullRoles.has('body'));
  assert.ok(fullRoles.has('halo'));
  assert.ok(fullFrame.activeGlyphCount < circleFrame.activeGlyphCount);
});

test('ASCII loader intro monotonically grows active ASCII glyphs from 0% to 100%', () => {
  const sampleAt = (pct: number) => {
    const intro = computeIntroState((pct / 100) * INTRO_DURATION_SECONDS, pct >= 100);
    const haloDraw = computeHaloDrawState(0, intro, false, 'ascii');
    const medallion = computeMedallionLoopState(0, intro, haloDraw, false);
    const pose = computeLoopPose(0, 'ascii', 0, 0, false);
    return computeAsciiFrame({
      intro,
      haloDraw,
      medallion,
      pose,
      loopTime: 0,
      stageShape: 'circle',
      reducedMotion: false,
    });
  };

  const f0 = sampleAt(0);
  const f25 = sampleAt(25);
  const f60 = sampleAt(60);
  const f100 = sampleAt(100);

  assert.ok(f0.activeGlyphCount < f25.activeGlyphCount);
  assert.ok(f25.activeGlyphCount < f60.activeGlyphCount);
  assert.ok(f60.activeGlyphCount < f100.activeGlyphCount);

  // At 25% intro, halo has not started yet; at 100%, halo is fully drawn
  const roles25 = new Set(f25.styledRows.flatMap((r) => r.map((x) => x.role)));
  const roles100 = new Set(f100.styledRows.flatMap((r) => r.map((x) => x.role)));
  assert.equal(roles25.has('halo'), false);
  assert.equal(roles100.has('halo'), true);
});

test('sampleRgbaToAsciiTemplate converts custom RGBA graphics with gold detection', () => {
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 2; y < 14; y++) {
    for (let x = 2; x < 14; x++) {
      const idx = (y * w + x) * 4;
      const isTopGold = y < 5;
      rgba[idx] = isTopGold ? 235 : 240;
      rgba[idx + 1] = isTopGold ? 185 : 240;
      rgba[idx + 2] = isTopGold ? 55 : 240;
      rgba[idx + 3] = 255;
    }
  }
  const tpl = sampleRgbaToAsciiTemplate(rgba, w, h, 16, 10);
  let nonSpace = 0;
  let goldCount = 0;
  for (const row of tpl.cells) {
    for (const c of row) {
      if (c.char !== ' ') nonSpace++;
      if (c.isGold) goldCount++;
    }
  }
  assert.ok(nonSpace > 20);
  assert.ok(goldCount > 0);
});

test('buildWebEmbedSnippet generates standalone React ASCII loader code for ascii preset', () => {
  const code = buildWebEmbedSnippet({
    logoName: 'VLV Logo',
    loopPreset: 'ascii',
    stageShape: 'circle',
    backdrop: 'obsidian',
    goldMode: false,
    glowFx: true,
    speed: 1.0,
  });
  assert.ok(code.includes('export function VlvAsciiLoader'));
  assert.ok(code.includes('const VLV_A ='));
  assert.ok(!code.includes("from 'three'"), 'ASCII export should not depend on Three.js');
});
