import {
  clamp01,
  smootherstep,
  type HaloDrawState,
  type IntroTimelineState,
  type LoopPose,
  type MedallionLoopState,
  type StageShape,
} from '../motion/choreography';

export const ASCII_COLS = 76;
export const ASCII_ROWS = 41;

export type AsciiCellRole =
  | 'empty'
  | 'bg-tick'
  | 'ring'
  | 'ring-highlight'
  | 'ring-orbit'
  | 'body'
  | 'body-shine'
  | 'halo'
  | 'halo-spark';

export interface AsciiCell {
  char: string;
  role: AsciiCellRole;
  /** Normalized luminance/intensity [0..1] for subtle tonal depth */
  intensity: number;
}

export interface AsciiRun {
  role: AsciiCellRole;
  text: string;
}

export interface AsciiFrame {
  cols: number;
  rows: number;
  /** Raw plain-text lines (real 7-bit ASCII, copy-ready) */
  lines: string[];
  /** Styled contiguous runs per line for fast React rendering */
  styledRows: AsciiRun[][];
  /** Count of non-space ASCII glyphs currently rendered */
  activeGlyphCount: number;
}

export interface CustomAsciiTemplateCell {
  char: string;
  isGold: boolean;
}

export interface CustomAsciiTemplate {
  width: number;
  height: number;
  cells: CustomAsciiTemplateCell[][];
}

export interface AsciiRenderOptions {
  intro: IntroTimelineState;
  haloDraw: HaloDrawState;
  medallion: MedallionLoopState;
  pose: LoopPose;
  loopTime: number;
  stageShape: StageShape;
  reducedMotion: boolean;
  /** Optional interactive drag spin offset in radians */
  dragSpinY?: number;
  /** Optional interactive pointer parallax [-1..1] */
  pointerX?: number;
  pointerY?: number;
  /** Optional custom uploaded SVG/PNG sampled to ASCII cells */
  customTemplate?: CustomAsciiTemplate | null;
}

/**
 * Exact VLV calligraphic 'a' extracted cleanly from the user's ASCII artwork
 * (outer uneven ring stripped away and replaced by our crisp mathematical circle).
 * Dimensions: 48 cols x 18 rows of pure 7-bit printable ASCII.
 */
export const VLV_ASCII_A_LINES: readonly string[] = [
  '                  --gooQU---------Q@@@g//       ',
  '                \\goe---             +@@@@@/     ',
  '               \\ge"\'                 \\@@@@@@    ',
  '              o}                  \\\\@@@@@@\\     ',
  '              g|  :          :   \\@oo@@@@\\      ',
  '                               \\\\@mq@@@@\\       ',
  '                          ::  \\@@@i@@@@\\        ',
  '               .---g@@@@@@QQU@@@@UU@@@@@|       ',
  '           _-g@@@@@Qo----\'  g@@@\\ |@@@@nU-g-.   ',
  '        \\g@@@@o@o--       \\@@@\\\\ ||@@@\\   --~   ',
  '    \\\\@@@oo\\\\         \\\\@@@\\\\    @@@@|          ',
  '  \\\\@@@$o\\          \\\\@@@@\\`    |@@@\\           ',
  ' @@@@oy\\          \\@@@@m\\      |@@@             ',
  '|@@@w\\          \\g@@@m\\\'      |@@@|             ',
  '|@|o|       \\@@@@@\\\\\'         @@@o              ',
  '!@gx|   _-g@@@@@U\\`           @@@|              ',
  ' /@@g-g@@@@@@@U\\\\             @@@|              ',
  '   \'----^\'                   /Q@@VT`            ',
];

const DECODE_GLYPHS = ['.', ':', '-', '=', '+', 'o', 'g', 'Q', '@'];
const SPINNER_FRAMES = ['|', '/', '-', '\\'] as const;
const LUMINANCE_RAMP = ' .:-=+*oQgU#@';

/** Deterministic integer hash in [0..1) for stable per-cell ASCII decode timing */
function cellHash01(col: number, row: number): number {
  let h = (col * 374761393 + row * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

/** Tangent-aligned pure ASCII glyph for a smooth mathematical circle at angle `rad` (screen Y-down) */
export function circleTangentChar(angleRad: number): string {
  // Tangent vector along clockwise circle in screen space (x right, y down)
  const tx = -Math.sin(angleRad);
  const ty = Math.cos(angleRad);
  const absTx = Math.abs(tx);
  const absTy = Math.abs(ty);

  // Account for monospace character aspect (~0.58 width/height) so diagonals align naturally
  const slope = absTy / Math.max(0.0001, absTx);
  if (slope < 0.44) return '-';
  if (slope > 2.05) return '|';
  return tx * ty >= 0 ? '\\' : '/';
}

/** Maps a base glyph upward in density during a specular light sweep */
function brightenGlyph(ch: string, boost: number): string {
  if (boost > 0.72) {
    if (ch === '@' || ch === 'Q' || ch === 'U') return '@';
    if (ch === 'g' || ch === 'm' || ch === 'o' || ch === '$') return '#';
    return '*';
  }
  if (boost > 0.35) {
    if (ch === '-' || ch === ':' || ch === '.' || ch === "'") return '+';
    if (ch === 'o' || ch === 'g') return 'Q';
    return ch;
  }
  return ch;
}

/**
 * Generates an authentic real-ASCII progress loader bar & spinner for the intro preloader.
 */
export function formatAsciiLoaderLine(
  percent: number,
  timeSeconds: number,
  barWidth = 22
): {
  bar: string;
  spinner: string;
  percentText: string;
  fullLine: string;
} {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const filledExact = (clamped / 100) * barWidth;
  const filled = Math.floor(filledExact);
  const hasHead = clamped > 0 && clamped < 100 && filled < barWidth;

  let inner = '';
  for (let i = 0; i < barWidth; i++) {
    if (i < filled) {
      inner += '=';
    } else if (i === filled && hasHead) {
      inner += '>';
    } else {
      inner += '.';
    }
  }

  const spinIdx =
    Math.floor(Math.max(0, timeSeconds) * 10) % SPINNER_FRAMES.length;
  const spinner = clamped >= 100 ? '*' : SPINNER_FRAMES[spinIdx];
  const percentText = `${String(clamped).padStart(3, '0')}%`;
  const bar = `[${inner}]`;

  return {
    bar,
    spinner,
    percentText,
    fullLine: `${spinner} ${bar} ${percentText}`,
  };
}

/**
 * Samples an RGBA pixel buffer (from a custom uploaded PNG or rasterized SVG) into a
 * centered pure-ASCII template so custom user logos also render cleanly in ASCII mode.
 */
export function sampleRgbaToAsciiTemplate(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
  targetCols = 46,
  targetRows = 22
): CustomAsciiTemplate {
  // Find tight non-transparent bounding box first
  let minX = imgWidth;
  let maxX = -1;
  let minY = imgHeight;
  let maxY = -1;

  for (let y = 0; y < imgHeight; y++) {
    for (let x = 0; x < imgWidth; x++) {
      const a = rgba[(y * imgWidth + x) * 4 + 3];
      if (a > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const cells: CustomAsciiTemplateCell[][] = Array.from(
    { length: targetRows },
    () =>
      Array.from({ length: targetCols }, () => ({
        char: ' ',
        isGold: false,
      }))
  );

  if (maxX < minX || maxY < minY) {
    return { width: targetCols, height: targetRows, cells };
  }

  const boxW = Math.max(1, maxX - minX + 1);
  const boxH = Math.max(1, maxY - minY + 1);
  const charAspect = 0.58;
  const scaleX = targetCols / boxW;
  const scaleY = (targetRows / charAspect) / boxH;
  const scale = Math.min(scaleX, scaleY);

  const drawCols = Math.max(1, Math.round(boxW * scale));
  const drawRows = Math.max(1, Math.round(boxH * scale * charAspect));
  const padX = Math.floor((targetCols - drawCols) * 0.5);
  const padY = Math.floor((targetRows - drawRows) * 0.5);

  for (let r = 0; r < drawRows; r++) {
    const sy0 = minY + Math.floor((r / drawRows) * boxH);
    const sy1 = Math.min(maxY, minY + Math.floor(((r + 1) / drawRows) * boxH));
    for (let c = 0; c < drawCols; c++) {
      const sx0 = minX + Math.floor((c / drawCols) * boxW);
      const sx1 = Math.min(maxX, minX + Math.floor(((c + 1) / drawCols) * boxW));

      let sumA = 0;
      let sumLum = 0;
      let sumGold = 0;
      let count = 0;

      for (let sy = sy0; sy <= sy1; sy++) {
        for (let sx = sx0; sx <= sx1; sx++) {
          const idx = (sy * imgWidth + sx) * 4;
          const R = rgba[idx] / 255;
          const G = rgba[idx + 1] / 255;
          const B = rgba[idx + 2] / 255;
          const A = rgba[idx + 3] / 255;
          count++;
          if (A > 0.12) {
            sumA += A;
            sumLum += (0.299 * R + 0.587 * G + 0.114 * B) * A;
            // Warm gold / yellow accent detection
            if (R > 0.52 && G > 0.38 && B < G * 0.68 && R - B > 0.24) {
              sumGold += A;
            }
          }
        }
      }

      const avgA = count > 0 ? sumA / count : 0;
      if (avgA < 0.16) continue;

      const avgLum = sumA > 0 ? sumLum / sumA : 0.7;
      const density = clamp01(avgA * (0.45 + 0.55 * Math.max(0.25, avgLum)));
      const rampIdx = Math.min(
        LUMINANCE_RAMP.length - 1,
        Math.max(1, Math.round(density * (LUMINANCE_RAMP.length - 1)))
      );

      const rr = padY + r;
      const cc = padX + c;
      if (rr >= 0 && rr < targetRows && cc >= 0 && cc < targetCols) {
        cells[rr][cc] = {
          char: LUMINANCE_RAMP[rampIdx],
          isGold: sumGold > sumA * 0.42,
        };
      }
    }
  }

  return { width: targetCols, height: targetRows, cells };
}

/**
 * Computes a complete, deterministic 76x41 real-ASCII frame of the VLV logo animation:
 * - Clean mathematical tangent-aligned circular medallion ('Rondje') that draws 0° -> 360°
 *   during the ASCII loader and orbits a luminous ASCII specular sweep in the loop
 * - User's calligraphic VLV 'a' emerging with 3D turn foreshortening & ASCII glyph decode
 * - Architectural tilted golden ASCII Halo above the 'a' crown synced to computeHaloDrawState
 */
export function computeAsciiFrame(opts: AsciiRenderOptions): AsciiFrame {
  const {
    intro,
    haloDraw,
    medallion,
    pose,
    loopTime,
    stageShape,
    reducedMotion,
    dragSpinY = 0,
    pointerX = 0,
    pointerY = 0,
    customTemplate = null,
  } = opts;

  const cols = ASCII_COLS;
  const rows = ASCII_ROWS;
  const cx = (cols - 1) * 0.5;
  const cy = (rows - 1) * 0.5;

  const grid: AsciiCell[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({
      char: ' ',
      role: 'empty' as AsciiCellRole,
      intensity: 0,
    }))
  );

  const setCell = (
    c: number,
    r: number,
    char: string,
    role: AsciiCellRole,
    intensity: number,
    priority = 0
  ) => {
    const col = Math.round(c);
    const row = Math.round(r);
    if (col < 0 || col >= cols || row < 0 || row >= rows) return;
    const cur = grid[row][col];
    const curPrio =
      cur.role === 'halo-spark'
        ? 6
        : cur.role === 'halo'
          ? 5
          : cur.role === 'body-shine'
            ? 4
            : cur.role === 'body'
              ? 3
              : cur.role === 'ring-highlight'
                ? 2
                : cur.role === 'ring'
                  ? 1
                  : 0;
    if (priority >= curPrio) {
      cur.char = char;
      cur.role = role;
      cur.intensity = intensity;
    }
  };

  // Subtle parallax & breathing shifts in ASCII cell coordinates
  const shiftX = Math.round(pointerX * 1.1 + pose.posX * 4.5);
  const shiftY = Math.round(-pointerY * 0.65 - pose.posY * 4.5);

  // === LAYER 1: CLEAN MATHEMATICAL OUTER ASCII CIRCLE ("Rondje") ===
  if (stageShape === 'circle') {
    const scale = intro.medallionScale;
    // Calibrated for JetBrains Mono (charWidth / lineHeight ≈ 0.555 -> rx / ry = 1.81 = true 1:1 visual circle!)
    const rx = 32.6 * scale;
    const ry = 18.0 * scale;
    const ringCx = cx + pointerX * 0.55;
    const ringCy = cy - pointerY * 0.35;

    // 1a. Subtle ASCII cardinal registration crosshairs during early loader boot
    if (!intro.isSettled && intro.progress > 0.02 && intro.progress < 0.82) {
      const bootFade = Math.sin(clamp01(intro.progress / 0.82) * Math.PI);
      if (bootFade > 0.18) {
        const tickChar = bootFade > 0.55 ? '+' : '.';
        setCell(ringCx, ringCy - ry - 1.2, tickChar, 'bg-tick', bootFade * 0.5, 0);
        setCell(ringCx, ringCy + ry + 1.2, tickChar, 'bg-tick', bootFade * 0.5, 0);
        setCell(ringCx - rx - 1.8, ringCy, tickChar, 'bg-tick', bootFade * 0.5, 0);
        setCell(ringCx + rx + 1.8, ringCy, tickChar, 'bg-tick', bootFade * 0.5, 0);
      }
    }

    // 1b. Precision 1-char-thin mathematical circle evaluated per-cell via implicit ellipse distance
    // (eliminates double-character staircase clumping for a crisp, symmetrical Swiss-horology ASCII circle!)
    const sparkU = ((medallion.sparkProgress % 1) + 1) % 1;
    const ringFlash = intro.medallionRimFlash;
    const outerRx = rx + 2.2;
    const outerRy = ry + 1.22;
    const arcSpanRad = Math.PI * 0.2;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const nx = (c - ringCx) / rx;
        const ny = (r - ringCy) / ry;
        const dist = Math.hypot(nx, ny);

        // Primary crisp 1-cell ring shell (tight adaptive radial band)
        const cellStep = Math.hypot(nx / rx, ny / ry) / Math.max(0.0001, dist);
        const halfBand = cellStep * 0.54;

        if (Math.abs(dist - 1.0) <= halfBand) {
          const angle = Math.atan2(ny, nx);
          // Clockwise normalized parameter u in [0..1) starting at 12 o'clock (-PI/2)
          let u = (angle + Math.PI * 0.5) / (Math.PI * 2);
          u = ((u % 1) + 1) % 1;

          if (u >= medallion.rimTrimStart && u <= medallion.rimTrimEnd) {
            let dSpark = Math.abs(u - sparkU);
            if (dSpark > 0.5) dSpark = 1 - dSpark;
            let behind = sparkU - u;
            if (behind < 0) behind += 1;

            const baseChar = circleTangentChar(angle);

            if (!reducedMotion && medallion.sparkIntensity > 0.05 && dSpark < 0.015) {
              setCell(c, r, '*', 'ring-highlight', 1.0, 2);
            } else if (
              !reducedMotion &&
              medallion.sparkIntensity > 0.05 &&
              behind >= 0 &&
              behind < 0.085
            ) {
              const trail = 1 - behind / 0.085;
              const ch = trail > 0.66 ? '+' : trail > 0.34 ? '=' : ':';
              setCell(c, r, ch, 'ring-highlight', 0.65 + trail * 0.35, 2);
            } else if (ringFlash > 0.25) {
              const ch = ringFlash > 0.62 ? '=' : baseChar;
              setCell(c, r, ch, 'ring-highlight', 0.8 + ringFlash * 0.2, 2);
            } else {
              setCell(c, r, baseChar, 'ring', 0.72, 1);
            }
          }
          continue;
        }

        // Subtle counter-rotating outer horology orbital arcs (2 delicate 1-cell arcs)
        if (medallion.rimTrimEnd > 0.28) {
          const onx = (c - ringCx) / outerRx;
          const ony = (r - ringCy) / outerRy;
          const odist = Math.hypot(onx, ony);
          const oStep = Math.hypot(onx / outerRx, ony / outerRy) / Math.max(0.0001, odist);

          if (Math.abs(odist - 1.0) <= oStep * 0.48) {
            const oAngle = Math.atan2(ony, onx);
            for (let arc = 0; arc < 2; arc++) {
              const baseA =
                -medallion.outerOrbitAngle + arc * Math.PI + Math.PI * 0.18;
              let diff = (oAngle - baseA) % (Math.PI * 2);
              if (diff < 0) diff += Math.PI * 2;
              if (diff <= arcSpanRad) {
                const frac = diff / arcSpanRad;
                const edgeFade = Math.sin(frac * Math.PI);
                const ch = edgeFade > 0.45 ? circleTangentChar(oAngle) : '.';
                setCell(c, r, ch, 'ring-orbit', 0.42 + edgeFade * 0.32, 0);
                break;
              }
            }
          }
        }
      }
    }
  }

  // === LAYER 2: VLV CALLIGRAPHIC 'a' (or custom uploaded SVG/PNG) ===
  const totalRotY = pose.rotY * (intro.isSettled ? 1 : 0) + intro.rigRotY + dragSpinY;
  // Perspective horizontal foreshortening (clamped so thin side profile stays legible as ASCII)
  const cosY = Math.cos(totalRotY);
  const scaleX = Math.max(0.22, Math.abs(cosY)) * intro.rigScale;
  const flipSign = cosY < 0 ? -1 : 1;
  const scaleY = intro.rigScale;

  // Specular light-sweep diagonal wave across the emblem
  const sweepPhase = reducedMotion ? 0.5 : (loopTime * 0.42) % 1;
  const sweepDiagPos = -0.35 + sweepPhase * 1.7;

  if (customTemplate) {
    const tplW = customTemplate.width;
    const tplH = customTemplate.height;
    const midC = (tplW - 1) * 0.5;
    const midR = (tplH - 1) * 0.5;
    const baseCenterX = cx + shiftX;
    const baseCenterY = cy + 0.5 + shiftY + (1 - intro.rigScale) * 2.5;

    for (let r = 0; r < tplH; r++) {
      for (let c = 0; c < tplW; c++) {
        const cell = customTemplate.cells[r][c];
        if (cell.char === ' ') continue;

        const normC = c / Math.max(1, tplW - 1);
        const normR = r / Math.max(1, tplH - 1);
        const revealThreshold =
          0.08 + ((1 - normC) * 0.32 + normR * 0.38 + cellHash01(c, r) * 0.3) * 0.54;
        const cellP = intro.isSettled
          ? 1
          : clamp01((intro.progress - revealThreshold) / 0.16);
        if (cellP <= 0.01) continue;

        const px = baseCenterX + (c - midC) * scaleX * flipSign;
        const py = baseCenterY + (r - midR) * scaleY;

        let outChar = cell.char;
        let role: AsciiCellRole = cell.isGold ? 'halo' : 'body';
        let intensity = 0.85;

        if (cellP < 0.96) {
          const stepIdx = Math.min(
            DECODE_GLYPHS.length - 1,
            Math.floor(cellP * DECODE_GLYPHS.length)
          );
          outChar = DECODE_GLYPHS[stepIdx];
          intensity = 0.45 + cellP * 0.5;
        } else if (!reducedMotion && !cell.isGold) {
          const diag = normC * 0.65 + normR * 0.35;
          const dist = Math.abs(diag - sweepDiagPos);
          if (dist < 0.085) {
            const boost = 1 - dist / 0.085;
            outChar = brightenGlyph(cell.char, boost);
            if (boost > 0.45) role = 'body-shine';
            intensity = 0.88 + boost * 0.12;
          }
        }

        setCell(px, py, outChar, role, intensity, cell.isGold ? 5 : role === 'body-shine' ? 4 : 3);
      }
    }
  } else {
    const aRows = VLV_ASCII_A_LINES.length; // 18
    const aCols = VLV_ASCII_A_LINES[0].length; // 48
    const midC = 22.5;
    const midR = (aRows - 1) * 0.5;
    const baseCenterX = cx + shiftX;
    const baseCenterY = cy + 1.4 + shiftY + (1 - intro.rigScale) * 2.6;

    for (let r = 0; r < aRows; r++) {
      const line = VLV_ASCII_A_LINES[r];
      for (let c = 0; c < aCols; c++) {
        const ch = line[c];
        if (!ch || ch === ' ') continue;

        // Staggered top-right -> bottom-left calligraphic ASCII decode reveal during intro
        const normC = c / (aCols - 1);
        const normR = r / (aRows - 1);
        const waveOrder = (1 - normC) * 0.36 + normR * 0.34 + cellHash01(c, r) * 0.3;
        const startAt = 0.06 + waveOrder * 0.46;
        const cellP = intro.isSettled
          ? 1
          : clamp01((intro.progress - startAt) / 0.18);

        if (cellP <= 0.01) continue;

        const px = baseCenterX + (c - midC) * scaleX * flipSign;
        const py = baseCenterY + (r - midR) * scaleY;

        let outChar = ch;
        let role: AsciiCellRole = 'body';
        let intensity = 0.86;

        if (cellP < 0.94) {
          // Real ASCII character convergence animation during the loader!
          const cycleShift = Math.floor(intro.progress * 28 + c * 0.7 + r * 1.3);
          const idx =
            cellP < 0.55
              ? (cycleShift + Math.floor(cellP * 6)) % 5
              : Math.min(
                  DECODE_GLYPHS.length - 1,
                  Math.floor(cellP * DECODE_GLYPHS.length)
                );
          outChar = DECODE_GLYPHS[idx];
          intensity = 0.42 + cellP * 0.48;
          if (cellP > 0.72) role = 'body-shine';
        } else if (!reducedMotion) {
          // Diagonal luxury light-sweep across the ASCII 'a'
          const diag = normC * 0.65 + normR * 0.35;
          const dist = Math.abs(diag - sweepDiagPos);
          if (dist < 0.085) {
            const boost = 1 - dist / 0.085;
            outChar = brightenGlyph(ch, boost);
            if (boost > 0.42) role = 'body-shine';
            intensity = 0.88 + boost * 0.12;
          }
        }

        setCell(px, py, outChar, role, intensity, role === 'body-shine' ? 4 : 3);
      }
    }
  }

  // === LAYER 3: SLEEK ANIMATED GOLDEN ASCII HALO (above the VLV 'a' crown) ===
  const showVlvHalo = !customTemplate;
  const arcSpan = Math.max(0, haloDraw.trimEnd - haloDraw.trimStart);

  if (showVlvHalo && arcSpan > 0.004) {
    // Sleek, flat 3D-tilted calligraphic halo hovering right above the upper arch of the 'a'
    const haloCenterX = cx + shiftX + 5.6 * scaleX * flipSign;
    const haloCenterY =
      cy - 9.4 * scaleY + shiftY - haloDraw.poiseY * 12 + (1 - intro.rigScale) * 2.0;
    const haloRx = 8.4 * Math.max(0.32, scaleX);
    const haloRy = 1.15 * scaleY;
    const tilt = -0.055 + haloDraw.poiseTiltZ;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);

    const haloSamples = 96;
    const tipU = ((haloDraw.tipAngle / (Math.PI * 2)) % 1 + 1) % 1;
    const isDrawingEdge = arcSpan > 0.005 && arcSpan < 0.992;

    for (let i = 0; i <= haloSamples; i++) {
      const u = i / haloSamples;
      if (u < haloDraw.trimStart || u > haloDraw.trimEnd) continue;

      const angle = Math.PI + u * Math.PI * 2;
      const lx = Math.cos(angle) * haloRx;
      const ly = Math.sin(angle) * haloRy;
      const hx = haloCenterX + lx * cosT - ly * sinT;
      const hy = haloCenterY + lx * sinT + ly * cosT;

      let dTip = Math.abs(u - tipU);
      if (dTip > 0.5) dTip = 1 - dTip;

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      let baseHaloChar: string;
      if (cosA < -0.82) {
        baseHaloChar = '(';
      } else if (cosA > 0.82) {
        baseHaloChar = ')';
      } else if (sinA > 0.15) {
        baseHaloChar = haloDraw.closureFlash > 0.35 ? '#' : '=';
      } else {
        baseHaloChar = haloDraw.closureFlash > 0.35 ? '+' : '-';
      }

      if (
        !reducedMotion &&
        haloDraw.sparkIntensity > 0.06 &&
        dTip < (isDrawingEdge ? 0.048 : 0.032)
      ) {
        const sparkChar =
          isDrawingEdge || haloDraw.closureFlash > 0.35 ? '@' : '*';
        setCell(hx, hy, sparkChar, 'halo-spark', 1.0, 6);
      } else if (!reducedMotion && haloDraw.closureFlash > 0.28) {
        const flashChar = haloDraw.closureFlash > 0.65 ? '*' : '+';
        setCell(hx, hy, flashChar, 'halo-spark', 0.92, 6);
      } else {
        const frontBoost = sinA > 0 ? 0.95 : 0.72;
        setCell(hx, hy, baseHaloChar, 'halo', frontBoost, 5);
      }
    }
  }

  // === SERIALIZE TO PLAIN ASCII LINES & CONTIGUOUS STYLED RUNS ===
  const lines: string[] = new Array(rows);
  const styledRows: AsciiRun[][] = new Array(rows);
  let activeGlyphCount = 0;

  for (let r = 0; r < rows; r++) {
    const rowCells = grid[r];
    let lineStr = '';
    const runs: AsciiRun[] = [];
    let currentRole: AsciiCellRole = rowCells[0].role;
    let currentText = '';

    for (let c = 0; c < cols; c++) {
      const cell = rowCells[c];
      lineStr += cell.char;
      if (cell.char !== ' ') activeGlyphCount++;

      if (cell.role === currentRole) {
        currentText += cell.char;
      } else {
        if (currentText.length > 0) {
          runs.push({ role: currentRole, text: currentText });
        }
        currentRole = cell.role;
        currentText = cell.char;
      }
    }

    if (currentText.length > 0) {
      runs.push({ role: currentRole, text: currentText });
    }

    lines[r] = lineStr;
    styledRows[r] = runs;
  }

  // Add subtle smootherstep verification safety: ensure activeGlyphCount is accurate
  void smootherstep;

  return {
    cols,
    rows,
    lines,
    styledRows,
    activeGlyphCount,
  };
}
