export type LoopPreset =
  | 'halo-draw'
  | 'subtle-3d'
  | 'orbit'
  | 'light-sweep'
  | 'pendulum'
  | 'levitation'
  | 'ascii';
export type StageShape = 'circle' | 'full';
export type StageBackdrop = 'obsidian' | 'warm-dark' | 'gallery';
export type LogoPartRole = 'body' | 'halo' | 'yellow-accent';

export interface IntroTimelineState {
  /** Normalized overall intro progress [0..1] */
  progress: number;
  /** Displayed percentage 0..100 (exact 1:1 sync with manual load progress) */
  loaderPercent: number;
  /** Non-blocking bottom progress accent opacity [1 -> 0] */
  veilOpacity: number;
  /** Preloader Y shift in percent */
  veilTranslateY: number;
  /** Studio UI chrome opacity [0 -> 1] */
  chromeOpacity: number;
  /** Circular medallion reveal scale [0.88 -> 1] */
  medallionScale: number;
  /** Circular medallion interior disc opacity [0 -> 1] */
  medallionDiscOpacity: number;
  /** Circular medallion outer gold rim draw-on [0 -> 1] */
  medallionRimDraw: number;
  /** Circular medallion rim closure shimmer flash [0 -> 1] */
  medallionRimFlash: number;
  /** Smooth C2 logo emblem opacity fade-in [0 -> 1] so logo emerges cleanly instead of popping */
  logoOpacity: number;
  /** Global logo rig reveal scale [0.84 -> 1] */
  rigScale: number;
  /** Global logo rig reveal rotation offset in radians */
  rigRotY: number;
  /** Global logo rig reveal tilt offset in radians */
  rigRotX: number;
  /** Global logo rig reveal vertical lift */
  rigOffsetY: number;
  /** Global logo rig reveal depth emergence along Z */
  rigOffsetZ: number;
  /** Dramatic studio key-light emergence multiplier [0.22 -> 1] */
  lightReveal: number;
  /** Intro halo draw-on progress [0 -> 1] during the initial reveal */
  introHaloDraw: number;
  /** Intro halo closure flash [0 -> 1] peaking cleanly right before 100% and settling to 0 at 100% */
  introHaloFlash: number;
  /** Whether the intro has fully settled into the seamless loop */
  isSettled: boolean;
}

export interface HaloDrawState {
  /** Start of visible tube arc [0..1] */
  trimStart: number;
  /** End of visible tube arc [0..1] */
  trimEnd: number;
  /** Active drawing/wiping/glint tip angle along circle [0..2*PI) */
  tipAngle: number;
  /** Intensity of the incandescent drawing spark / orbiting glint [0..1] */
  sparkIntensity: number;
  /** Closure flash pulse [0..1] right when the halo completes 360° */
  closureFlash: number;
  /** Overall golden glow FX multiplier [0..1] */
  glowStrength: number;
  /** Tight, realistic physical micro-settle Y offset */
  poiseY: number;
  /** Tight micro-tilt for physical authenticity */
  poiseTiltZ: number;
}

export interface MedallionLoopState {
  /** Visible portion of primary circular gold rim [0..1] */
  rimTrimStart: number;
  rimTrimEnd: number;
  /** Travelling specular highlight arc along the circular rim [0..1] */
  sweepArcStart: number;
  sweepArcEnd: number;
  /** Travelling golden spark position along the perimeter [0..1] */
  sparkProgress: number;
  sparkIntensity: number;
  /** Counter-rotating outer hairline horology orbital ring angle (radians) */
  outerOrbitAngle: number;
  /** Emissive gold shimmer pulse synced to intro seal & halo closure */
  rimGlowPulse: number;
  /** Interior dark studio disc opacity [0..1] */
  discOpacity: number;
}

export interface LoopPose {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  /** Travelling golden specular sweep azimuth in radians */
  lightSweepAngle: number;
  /** Extra dynamic key-light orbit amplitude (0 = subtle studio drift, 1 = full 360° light sweep) */
  lightOrbitStrength: number;
}

export interface NormalizedBounds {
  scale: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
}

export interface ParsedRgb {
  r: number;
  g: number;
  b: number;
}

export const INTRO_DURATION_SECONDS = 2.8;
export const LOOP_PERIOD_SECONDS = 6.4;
/**
 * Phase offset in the halo-draw cycle where Phase 1 (Velvet Crown Breath) begins.
 * Starting the settled loop at u0 = 0.0 guarantees 0.000 discontinuity between
 * intro(100%) and loop(0s): both show a 100% solid sculpted 3D golden halo!
 */
export const HALO_DRAW_HANDOFF_PHASE = 0.0;

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function easeOutExpo(t: number): number {
  const x = clamp01(t);
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easeOutQuint(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 5);
}

export function easeInOutQuart(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

/** C²-continuous quintic smootherstep: zero velocity & zero acceleration at both ends */
export function smootherstep(t: number): number {
  const x = clamp01(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Exact 1D Cubic Bezier easing curve matching cinema / Swiss-horology motion curves
 * (Newton-Raphson with bisection fallback, zero allocations, < 1e-6 error).
 */
export function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  t: number
): number {
  const x = clamp01(t);
  if (x === 0) return 0;
  if (x === 1) return 1;

  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  let u = x;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(u) - x;
    if (Math.abs(err) < 1e-6) break;
    const dx = sampleDX(u);
    if (Math.abs(dx) < 1e-6) break;
    u -= err / dx;
  }

  if (u < 0 || u > 1 || Math.abs(sampleX(u) - x) > 1e-5) {
    let lo = 0;
    let hi = 1;
    u = x;
    for (let i = 0; i < 12; i++) {
      const val = sampleX(u);
      if (Math.abs(val - x) < 1e-6) break;
      if (val < x) lo = u;
      else hi = u;
      u = (lo + hi) * 0.5;
    }
  }

  return clamp01(sampleY(u));
}

export function springOvershoot(t: number, overshoot = 0.05): number {
  const x = clamp01(t);
  if (x === 0) return 0;
  if (x === 1) return 1;
  const decay = Math.exp(-7.2 * x);
  const wave = Math.cos(x * Math.PI * 2.1);
  const base = 1 - decay * (wave + (1 - wave) * (1 - overshoot * 4));
  const tail = clamp01((x - 0.84) / 0.16);
  return base * (1 - tail) + 1 * tail;
}

export function parseCssColorToRgb(
  raw: string | undefined | null
): ParsedRgb | null {
  if (!raw) return null;
  const str = raw.trim().toLowerCase();
  if (!str || str === 'none' || str === 'transparent') return null;

  const named: Record<string, [number, number, number]> = {
    yellow: [1, 1, 0],
    gold: [1, 0.843, 0],
    amber: [1, 0.749, 0],
    orange: [1, 0.647, 0],
    white: [1, 1, 1],
    black: [0, 0, 0],
  };
  if (named[str]) {
    const [r, g, b] = named[str];
    return { r, g, b };
  }

  const hex3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(str);
  if (hex3) {
    return {
      r: parseInt(hex3[1] + hex3[1], 16) / 255,
      g: parseInt(hex3[2] + hex3[2], 16) / 255,
      b: parseInt(hex3[3] + hex3[3], 16) / 255,
    };
  }

  const hex6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(
    str
  );
  if (hex6) {
    return {
      r: parseInt(hex6[1], 16) / 255,
      g: parseInt(hex6[2], 16) / 255,
      b: parseInt(hex6[3], 16) / 255,
    };
  }

  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(
    str
  );
  if (rgbMatch) {
    return {
      r: clamp01(parseFloat(rgbMatch[1]) / 255),
      g: clamp01(parseFloat(rgbMatch[2]) / 255),
      b: clamp01(parseFloat(rgbMatch[3]) / 255),
    };
  }

  return null;
}

export function isYellowAccentColor(raw: string | undefined | null): boolean {
  const rgb = parseCssColorToRgb(raw);
  if (!rgb) return false;
  const { r, g, b } = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta < 0.14 || max < 0.42) return false;

  const lightness = (max + min) * 0.5;
  const saturation =
    delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  if (saturation < 0.3) return false;

  let hue = 0;
  if (max === r) {
    hue = 60 * (((g - b) / delta) % 6);
  } else if (max === g) {
    hue = 60 * ((b - r) / delta + 2);
  } else {
    hue = 60 * ((r - g) / delta + 4);
  }
  if (hue < 0) hue += 360;

  return hue >= 28 && hue <= 76 && lightness >= 0.24;
}

/**
 * Cinema-grade motion-artist intro ("opkomst") calibrated across 0%..100% progress
 * using C²-continuous quintic easing (`smootherstep`) so BOTH automatic playback AND
 * slow manual percentage scrubbing (0% -> 100%) feel silky and fluid at every percent:
 * - Act I  (0%  -> 44%): Circular gold medallion rim draws 0° -> 360° with spark + studio disc bloom.
 * - Act II (10% -> 78%): Sculpted 3D VLV A glides forward out of obsidian shadow from 3/4 side depth.
 * - Act III (40% -> 94%): True circular 3D Golden Halo ignites and draws 0° -> 360° above the crown.
 * - Act IV (88% -> 100%): Champagne closure seal settles into EXACT zero-jump handoff with loop(0s).
 */
export function computeIntroState(
  elapsedSeconds: number,
  skipIntro = false
): IntroTimelineState {
  if (skipIntro || elapsedSeconds >= INTRO_DURATION_SECONDS) {
    return {
      progress: 1,
      loaderPercent: 100,
      veilOpacity: 0,
      veilTranslateY: 0,
      chromeOpacity: 1,
      medallionScale: 1,
      medallionDiscOpacity: 1,
      medallionRimDraw: 1,
      medallionRimFlash: 0,
      logoOpacity: 1,
      rigScale: 1,
      rigRotY: 0,
      rigRotX: 0,
      rigOffsetY: 0,
      rigOffsetZ: 0,
      lightReveal: 1,
      introHaloDraw: 1,
      introHaloFlash: 0,
      isSettled: true,
    };
  }

  const elapsed = Math.max(0, elapsedSeconds);
  const p = clamp01(elapsed / INTRO_DURATION_SECONDS);
  const loaderPercent = Math.round(p * 100);

  // Non-blocking bottom hairline whisper fades out smoothly as we reach 100%
  const veilFadeT = clamp01((p - 0.78) / 0.22);
  const veilOpacity = 1 - smootherstep(veilFadeT);
  const veilTranslateY = smootherstep(veilFadeT) * 14;

  // Act I (0% -> 44%): Circular medallion rim draws 0° -> 360° cleanly
  const rimT = clamp01(p / 0.44);
  const medallionRimDraw = smootherstep(rimT);
  const rimFlashT = clamp01((p - 0.39) / 0.14);
  const medallionRimFlash =
    p >= 0.39 && p <= 0.53 ? Math.sin(rimFlashT * Math.PI) : 0;
  const medallionScale = 0.92 + 0.08 * smootherstep(clamp01(p / 0.48));
  const medallionDiscOpacity = smootherstep(clamp01((p - 0.02) / 0.34));

  // Act II (6% -> 76%): True 3D Sculptural Emergence — solid gold side-profile (-76°) turns smoothly into front porcelain poise!
  const logoOpacity = smootherstep(clamp01((p - 0.06) / 0.22));
  const rigT = clamp01((p - 0.06) / 0.7);
  const rigEase = smootherstep(rigT);
  const rigScale = 0.68 + 0.32 * rigEase;
  const rigRotY = (1 - rigEase) * -1.32;
  const rigRotX = (1 - rigEase) * 0.26;
  const rigOffsetY = (1 - rigEase) * -0.24;
  const rigOffsetZ = (1 - rigEase) * -1.65;

  // Dramatic studio key-light sweeps across the 3D beveled gold walls as the emblem turns into view
  const lightReveal = 0.24 + 0.76 * smootherstep(clamp01((p - 0.05) / 0.64));

  // Act III (42% -> 94%): Sculpted beveled 3D VLV Golden Halo draws 0° -> 360° with luxury cubic-bezier deceleration
  const haloT = clamp01((p - 0.42) / 0.52);
  const introHaloDraw = cubicBezier(0.62, 0.0, 0.22, 1.0, haloT);

  // Act IV (88% -> 100%): Refined champagne closure sheen peaking at 94% and settling to 0.000 at 100%
  const haloFlashT = clamp01((p - 0.88) / 0.12);
  const introHaloFlash =
    p >= 0.88 && p < 1 ? Math.pow(Math.sin(haloFlashT * Math.PI), 1.6) : 0;

  // Quiet studio UI chrome fades in cleanly near the end of auto-intro
  const chromeT = clamp01((p - 0.76) / 0.24);
  const chromeOpacity = smootherstep(chromeT);

  return {
    progress: p,
    loaderPercent,
    veilOpacity,
    veilTranslateY,
    chromeOpacity,
    medallionScale,
    medallionDiscOpacity,
    medallionRimDraw,
    medallionRimFlash,
    logoOpacity,
    rigScale,
    rigRotY,
    rigRotX,
    rigOffsetY,
    rigOffsetZ,
    lightReveal,
    introHaloDraw,
    introHaloFlash,
    isSettled: false,
  };
}

/**
 * Computes the 3D Golden Halo state with 100% SEAMLESS handoff from intro(100%) -> loop(0s):
 * - In 'halo-draw': starts at phase offset HALO_DRAW_HANDOFF_PHASE (0.44 = Full Solid Gleam Hold),
 *   so intro(100%) and loop(0s) match to 0.000 difference, then sleekly wipes out, redraws 0° -> 360°,
 *   flashes on closure, and holds gleaming!
 * - In 'subtle-3d' | 'orbit' | 'light-sweep' | 'pendulum' | 'levitation': stays a 100% SOLID,
 *   continuous 3D gold ring (never awkwardly vanishes mid-Orbit!) with a subtle orbiting golden glint.
 */
export function computeHaloDrawState(
  loopTimeSeconds: number,
  introState: IntroTimelineState,
  reducedMotion = false,
  preset: LoopPreset = 'halo-draw'
): HaloDrawState {
  if (reducedMotion) {
    return {
      trimStart: 0,
      trimEnd: 1,
      tipAngle: 0,
      sparkIntensity: 0,
      closureFlash: 0,
      glowStrength: 0.65,
      poiseY: 0,
      poiseTiltZ: 0,
    };
  }

  // During initial intro reveal or manual load scrubbing (0%..99.9%)
  if (!introState.isSettled) {
    const end = introState.introHaloDraw;
    const isDrawing = end > 0.008 && end < 0.996;
    const flash = introState.introHaloFlash;
    // Settles smoothly to exact handoff values (spark=0.08, glow=0.90, poiseY=0) as end -> 1
    const drawSpark = isDrawing
      ? Math.sin(clamp01(end) * Math.PI) * 0.85 + 0.15
      : 0;
    const settledSpark = end >= 0.996 ? 0.08 : 0;
    const sparkIntensity = Math.max(drawSpark, settledSpark + flash * 0.72);
    return {
      trimStart: 0,
      trimEnd: end,
      tipAngle: end * Math.PI * 2,
      sparkIntensity,
      closureFlash: flash,
      glowStrength: 0.12 + end * 0.78 + flash * 0.42,
      poiseY: (1 - smootherstep(end)) * 0.032,
      poiseTiltZ: 0,
    };
  }

  const wrapped =
    ((loopTimeSeconds % LOOP_PERIOD_SECONDS) + LOOP_PERIOD_SECONDS) %
    LOOP_PERIOD_SECONDS;
  const rawU = wrapped / LOOP_PERIOD_SECONDS;
  const loopTheta = rawU * Math.PI * 2;

  const poiseY = Math.sin(loopTheta) * 0.011;
  const poiseTiltZ = Math.sin(loopTheta) * 0.012;

  // All showcase scenes except 'halo-draw' and 'ascii' keep a 100% solid architectural 3D halo ring
  // with an orbiting champagne specular glint (never vanishes halfway through Orbit!).
  if (preset !== 'halo-draw' && preset !== 'ascii') {
    const glintWave = 0.5 - 0.5 * Math.cos(loopTheta);
    const breathWave = Math.sin(loopTheta);
    const extraGlow = preset === 'levitation' ? 0.16 * breathWave : 0.1 * breathWave;
    return {
      trimStart: 0,
      trimEnd: 1,
      tipAngle: loopTheta,
      sparkIntensity: 0.08 + glintWave * (preset === 'light-sweep' ? 0.34 : 0.18),
      closureFlash: 0,
      glowStrength: 0.9 + extraGlow,
      poiseY,
      poiseTiltZ,
    };
  }

  // 'halo-draw': Luxury horology calligraphic motion with expressive Cubic-Bezier easing:
  // 1) Crown hold + priming glint sweep (0.00..0.18)
  // 2) Silk-snapped calligraphic dissolve with zero-velocity launch & vanish (0.18..0.54)
  // 3) Energetic liquid-gold redraw surge with long velvet deceleration landing (0.54..0.91)
  // 4) Radiant champagne closure bloom wave settling seamlessly to u = 0.00 (0.91..1.00)
  const u = (rawU + HALO_DRAW_HANDOFF_PHASE) % 1;

  // Phase 1: Velvet crown breath & priming light-glint lead-in (0.00 .. 0.20)
  // At u = 0: trimStart=0, trimEnd=1, sparkIntensity=0.08, glowStrength=0.90, closureFlash=0!
  if (u < 0.2) {
    const hT = cubicBezier(0.45, 0.0, 0.25, 1.0, u / 0.2);
    const breathBell = Math.pow(Math.sin(hT * Math.PI), 2);
    return {
      trimStart: 0,
      trimEnd: 1,
      tipAngle: hT * Math.PI * 2,
      sparkIntensity: 0.08 + Math.pow(hT, 1.35) * 0.34,
      closureFlash: 0,
      glowStrength: 0.9 + breathBell * 0.1,
      poiseY,
      poiseTiltZ,
    };
  }

  // Phase 2: Expressive Cubic-Bezier Calligraphic Dissolve (0.20 .. 0.56)
  // Graceful anticipation -> crisp fluid sweep -> weightless fade into pure golden spark
  if (u < 0.56) {
    const dNorm = (u - 0.2) / 0.36;
    const wT = cubicBezier(0.72, 0.0, 0.24, 1.0, dNorm);
    const momentum = Math.sin(dNorm * Math.PI);
    return {
      trimStart: wT,
      trimEnd: 1,
      tipAngle: wT * Math.PI * 2,
      sparkIntensity: 0.42 + Math.pow(momentum, 0.85) * 0.48,
      closureFlash: 0,
      glowStrength: 0.9 - smootherstep(dNorm) * 0.42,
      poiseY,
      poiseTiltZ,
    };
  }

  // Phase 3: Expressive Liquid-Gold Redraw (0.56 .. 0.91)
  // Decisive luminous launch -> long velvety exponential-out deceleration into seamless closure
  if (u < 0.91) {
    const rNorm = (u - 0.56) / 0.35;
    const dT = cubicBezier(0.28, 0.0, 0.12, 1.0, rNorm);
    const momentum = Math.sin(rNorm * Math.PI);
    return {
      trimStart: 0,
      trimEnd: dT,
      tipAngle: dT * Math.PI * 2,
      sparkIntensity: 0.42 + Math.pow(momentum, 0.75) * 0.56,
      closureFlash: 0,
      glowStrength: 0.48 + smootherstep(rNorm) * 0.42,
      poiseY,
      poiseTiltZ,
    };
  }

  // Phase 4: Radiant Champagne Closure Bloom Wave settling seamlessly to u = 0.00 (0.91 .. 1.00)
  const fT = (u - 0.91) / 0.09;
  const flash = Math.pow(Math.sin(fT * Math.PI), 1.6);
  return {
    trimStart: 0,
    trimEnd: 1,
    tipAngle: Math.PI * 2,
    sparkIntensity: 0.08 + (1 - smootherstep(fT)) * 0.34,
    closureFlash: flash * 0.92,
    glowStrength: 0.9 + flash * 0.32,
    poiseY,
    poiseTiltZ,
  };
}

/**
 * Animates the circular golden medallion perimeter with 100% seamless intro -> loop handoff:
 * - During intro: draws the outer gold ring 0° -> 360° with spark, flashes on seal,
 *   then ramps smoothly into the exact loop spark & glow amplitude by 100%.
 * - During loop: orbits a luminous chamfer highlight sweep & counter-rotating horology
 *   outer orbital arcs continuously around the circle.
 */
export function computeMedallionLoopState(
  loopTimeSeconds: number,
  introState: IntroTimelineState,
  haloDraw: HaloDrawState,
  reducedMotion = false
): MedallionLoopState {
  if (reducedMotion) {
    return {
      rimTrimStart: 0,
      rimTrimEnd: 1,
      sweepArcStart: 0,
      sweepArcEnd: 0,
      sparkProgress: 0,
      sparkIntensity: 0,
      outerOrbitAngle: 0,
      rimGlowPulse: 0.15,
      discOpacity: 1,
    };
  }

  if (!introState.isSettled) {
    const draw = introState.medallionRimDraw;
    const isDrawing = draw > 0.005 && draw < 0.995;
    const trailStart = Math.max(0, draw - 0.16);
    // Smoothly ramp into loop's base sparkIntensity (0.46) during the final 35% of intro
    const settleSparkBlend = smootherstep(clamp01((introState.progress - 0.65) / 0.35));
    const introSpark = isDrawing
      ? 0.92
      : Math.max(
          introState.medallionRimFlash * 0.85,
          settleSparkBlend * 0.46
        );
    return {
      rimTrimStart: 0,
      rimTrimEnd: draw,
      sweepArcStart: isDrawing ? trailStart : 0,
      sweepArcEnd: isDrawing ? draw : 0,
      sparkProgress: draw,
      sparkIntensity: introSpark,
      outerOrbitAngle: (1 - draw) * 0.9,
      rimGlowPulse:
        0.14 +
        haloDraw.glowStrength * 0.12 * settleSparkBlend +
        introState.medallionRimFlash * 0.65 +
        haloDraw.closureFlash * 0.45,
      discOpacity: introState.medallionDiscOpacity,
    };
  }

  const wrapped =
    ((loopTimeSeconds % LOOP_PERIOD_SECONDS) + LOOP_PERIOD_SECONDS) %
    LOOP_PERIOD_SECONDS;
  const u = wrapped / LOOP_PERIOD_SECONDS;

  const arcLen = 0.16;
  const sweepEnd = u;
  const sweepStart = u - arcLen;

  return {
    rimTrimStart: 0,
    rimTrimEnd: 1,
    sweepArcStart: sweepStart,
    sweepArcEnd: sweepEnd,
    sparkProgress: u,
    sparkIntensity: 0.46 + haloDraw.closureFlash * 0.48,
    outerOrbitAngle: -u * Math.PI * 2,
    rimGlowPulse:
      0.14 +
      haloDraw.glowStrength * 0.12 +
      haloDraw.closureFlash * 0.52,
    discOpacity: 1,
  };
}

/**
 * 6 curated luxury motion-artist 3D scenes — ALL start at exact zero pose at loopTime=0
 * and return periodically to exact zero at LOOP_PERIOD_SECONDS for seamless intro handoff & loops.
 */
export function computeLoopPose(
  loopTimeSeconds: number,
  preset: LoopPreset,
  pointerX: number,
  pointerY: number,
  reducedMotion = false
): LoopPose {
  const px = Math.max(-1, Math.min(1, pointerX));
  const py = Math.max(-1, Math.min(1, pointerY));

  if (reducedMotion) {
    return {
      posX: 0,
      posY: 0,
      posZ: 0,
      rotX: py * 0.05,
      rotY: px * 0.08,
      rotZ: 0,
      lightSweepAngle: 0,
      lightOrbitStrength: 0,
    };
  }

  const wrapped =
    ((loopTimeSeconds % LOOP_PERIOD_SECONDS) + LOOP_PERIOD_SECONDS) %
    LOOP_PERIOD_SECONDS;
  const u = wrapped / LOOP_PERIOD_SECONDS;
  const theta = u * Math.PI * 2;

  switch (preset) {
    case 'halo-draw': {
      return {
        posX: 0,
        posY: Math.sin(theta) * 0.014,
        posZ: 0,
        rotX: Math.sin(theta) * 0.024 + py * 0.07,
        rotY: Math.sin(theta) * 0.11 + px * 0.22,
        rotZ: 0,
        lightSweepAngle: theta,
        lightOrbitStrength: 0,
      };
    }

    case 'subtle-3d': {
      return {
        posX: Math.sin(theta) * 0.025,
        posY: Math.sin(theta * 2) * 0.022,
        posZ: Math.sin(theta) * 0.14,
        rotX: Math.sin(theta * 2) * 0.062 + py * 0.08,
        rotY: Math.sin(theta) * 0.44 + px * 0.26,
        rotZ: Math.sin(theta) * 0.022,
        lightSweepAngle: theta,
        lightOrbitStrength: 0.25,
      };
    }

    case 'orbit': {
      const easedTurn = u - (Math.sin(theta) / (Math.PI * 2)) * 0.52;
      return {
        posX: 0,
        posY: Math.sin(theta) * 0.016,
        posZ: 0,
        rotX: Math.sin(theta) * 0.055 + py * 0.07,
        rotY: easedTurn * Math.PI * 2 + px * 0.2,
        rotZ: 0,
        lightSweepAngle: theta,
        lightOrbitStrength: 0.15,
      };
    }

    case 'light-sweep': {
      // Dramatic horology light-sweep: statuesque emblem while studio key & rim lights orbit 360°
      return {
        posX: 0,
        posY: Math.sin(theta) * 0.012,
        posZ: (1 - Math.cos(theta)) * 0.06,
        rotX: Math.sin(theta) * 0.03 + py * 0.07,
        rotY: Math.sin(theta) * 0.16 + px * 0.22,
        rotZ: 0,
        lightSweepAngle: theta,
        lightOrbitStrength: 1.0,
      };
    }

    case 'pendulum': {
      // Deeply weighted architectural figure-8 sculptural sway revealing gold depth & crown silhouette
      return {
        posX: Math.sin(theta) * 0.075,
        posY: Math.sin(theta * 2) * 0.042,
        posZ: (1 - Math.cos(theta)) * 0.1,
        rotX: Math.sin(theta * 2) * 0.085 + py * 0.08,
        rotY: Math.sin(theta) * 0.46 + px * 0.24,
        rotZ: -Math.sin(theta) * 0.055 + 0,
        lightSweepAngle: theta,
        lightOrbitStrength: 0.4,
      };
    }

    case 'levitation': {
      // Ethereal zero-G luxury slow-motion suspension with smooth Z-depth push/pull
      return {
        posX: Math.sin(theta) * 0.03,
        posY: Math.sin(theta) * 0.105,
        posZ: (1 - Math.cos(theta)) * 0.28,
        rotX: Math.sin(theta) * 0.058 + py * 0.08,
        rotY: Math.sin(theta * 2) * 0.19 + px * 0.22,
        rotZ: Math.sin(theta) * 0.032,
        lightSweepAngle: theta,
        lightOrbitStrength: 0.55,
      };
    }

    case 'ascii': {
      // Sculptural ASCII Variation: crisp breathing poise with subtle 3D perspective sway & light sweep
      return {
        posX: 0,
        posY: Math.sin(theta) * 0.022,
        posZ: 0,
        rotX: Math.sin(theta) * 0.02 + py * 0.05,
        rotY: Math.sin(theta) * 0.26 + px * 0.24,
        rotZ: 0,
        lightSweepAngle: theta,
        lightOrbitStrength: 0.65,
      };
    }
  }
}

export function normalizeLogoBounds(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  targetSpan = 2.65
): NormalizedBounds {
  const width = Math.max(0.0001, maxX - minX);
  const height = Math.max(0.0001, maxY - minY);
  const maxXY = Math.max(width, height);
  const scale = targetSpan / maxXY;

  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  return {
    scale,
    offsetX: -centerX * scale + 0,
    offsetY: -centerY * scale + 0,
    offsetZ: -centerZ * scale + 0,
  };
}
