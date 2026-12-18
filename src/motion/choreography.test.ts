import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HALO_DRAW_HANDOFF_PHASE,
  INTRO_DURATION_SECONDS,
  LOOP_PERIOD_SECONDS,
  computeHaloDrawState,
  computeIntroState,
  computeLoopPose,
  computeMedallionLoopState,
  easeInOutQuart,
  easeOutExpo,
  isYellowAccentColor,
  normalizeLogoBounds,
  parseCssColorToRgb,
  smootherstep,
  type LoopPreset,
} from './choreography';

test('easing functions and color classifier behave accurately', () => {
  assert.equal(easeOutExpo(0), 0);
  assert.equal(easeOutExpo(1), 1);
  assert.equal(easeInOutQuart(0.5), 0.5);
  assert.equal(smootherstep(0), 0);
  assert.equal(smootherstep(0.5), 0.5);
  assert.equal(smootherstep(1), 1);

  assert.deepEqual(parseCssColorToRgb('#d8ae3b'), {
    r: 0xd8 / 255,
    g: 0xae / 255,
    b: 0x3b / 255,
  });
  assert.equal(isYellowAccentColor('#D8AE3B'), true);
  assert.equal(isYellowAccentColor('#FFD60A'), true);
  assert.equal(isYellowAccentColor('#F6F4EF'), false);
  assert.equal(isYellowAccentColor('#111215'), false);
});

test('cinematic intro scrubs monotonically 0%..100% with C2 easing across all acts', () => {
  const start = computeIntroState(0, false);
  assert.equal(start.isSettled, false);
  assert.equal(start.loaderPercent, 0);
  assert.equal(start.medallionRimDraw, 0);
  assert.equal(start.introHaloDraw, 0);
  assert.equal(start.logoOpacity, 0);
  assert.ok(start.rigRotY < -1.2);
  assert.ok(start.rigOffsetZ < -1.5);

  // Verify slow fractional scrubbing (1% steps) stays monotonic and smooth
  let prevRim = 0;
  let prevHalo = 0;
  let prevScale = 0;
  let prevOpacity = 0;
  for (let pct = 0; pct <= 100; pct++) {
    const s = computeIntroState((pct / 100) * INTRO_DURATION_SECONDS, false);
    assert.equal(s.loaderPercent, pct);
    assert.ok(s.medallionRimDraw >= prevRim - 1e-9);
    assert.ok(s.introHaloDraw >= prevHalo - 1e-9);
    assert.ok(s.rigScale >= prevScale - 1e-9);
    assert.ok(s.logoOpacity >= prevOpacity - 1e-9);
    prevRim = s.medallionRimDraw;
    prevHalo = s.introHaloDraw;
    prevScale = s.rigScale;
    prevOpacity = s.logoOpacity;
  }

  // Act I/II (20%): medallion drawing while 3D logo rapidly fades into solid rotating gold metal
  const act1 = computeIntroState(0.2 * INTRO_DURATION_SECONDS, false);
  assert.ok(act1.medallionRimDraw > 0.3 && act1.medallionRimDraw < 0.7);
  assert.ok(act1.logoOpacity > 0.5 && act1.logoOpacity < 0.96);
  assert.ok(act1.rigRotY < -1.0);
  assert.equal(act1.introHaloDraw, 0);

  // Act II mid-turn (34%): 100% solid 3D rotating emblem turning from side gold wall into front face!
  const act2 = computeIntroState(0.34 * INTRO_DURATION_SECONDS, false);
  assert.equal(act2.logoOpacity, 1);
  assert.ok(act2.rigRotY < -0.7 && act2.rigRotY > -1.25);

  // Act III (67%): circle finished, logo fully emerged, sculpted halo drawing cleanly
  const act3 = computeIntroState(0.67 * INTRO_DURATION_SECONDS, false);
  assert.equal(act3.medallionRimDraw, 1);
  assert.equal(act3.logoOpacity, 1);
  assert.ok(act3.introHaloDraw > 0.35 && act3.introHaloDraw < 0.65);

  const settled = computeIntroState(INTRO_DURATION_SECONDS, false);
  assert.equal(settled.isSettled, true);
  assert.equal(settled.loaderPercent, 100);
  assert.equal(settled.medallionRimDraw, 1);
  assert.equal(settled.logoOpacity, 1);
  assert.equal(settled.introHaloDraw, 1);
  assert.equal(settled.introHaloFlash, 0);
  assert.equal(settled.rigRotY, 0);
  assert.equal(settled.rigOffsetZ, 0);
  assert.equal(settled.veilOpacity, 0);
});

test('intro(100%) hands off to loop(0s) with ZERO discontinuity across ALL 6 scenes', () => {
  const almostDone = computeIntroState(INTRO_DURATION_SECONDS - 1e-5, false);
  const settled = computeIntroState(INTRO_DURATION_SECONDS, false);
  const presets: LoopPreset[] = [
    'halo-draw',
    'subtle-3d',
    'orbit',
    'light-sweep',
    'pendulum',
    'levitation',
    'ascii',
  ];

  for (const preset of presets) {
    const endIntroHalo = computeHaloDrawState(0, almostDone, false, preset);
    const startLoopHalo = computeHaloDrawState(0, settled, false, preset);
    assert.equal(startLoopHalo.trimStart, 0);
    assert.equal(startLoopHalo.trimEnd, 1);
    assert.ok(Math.abs(endIntroHalo.trimStart - startLoopHalo.trimStart) < 1e-4);
    assert.ok(Math.abs(endIntroHalo.trimEnd - startLoopHalo.trimEnd) < 1e-4);
    assert.ok(Math.abs(endIntroHalo.glowStrength - startLoopHalo.glowStrength) < 1e-3);
    assert.ok(Math.abs(endIntroHalo.sparkIntensity - startLoopHalo.sparkIntensity) < 1e-3);
    assert.ok(Math.abs(endIntroHalo.poiseY - startLoopHalo.poiseY) < 1e-4);

    const endIntroMed = computeMedallionLoopState(0, almostDone, endIntroHalo, false);
    const startLoopMed = computeMedallionLoopState(0, settled, startLoopHalo, false);
    assert.ok(Math.abs(endIntroMed.rimTrimEnd - startLoopMed.rimTrimEnd) < 1e-4);
    assert.ok(Math.abs(endIntroMed.sparkIntensity - startLoopMed.sparkIntensity) < 1e-3);
    assert.ok(Math.abs(endIntroMed.rimGlowPulse - startLoopMed.rimGlowPulse) < 1e-3);

    const startPose = computeLoopPose(0, preset, 0, 0, false);
    assert.equal(startPose.posX, 0);
    assert.equal(startPose.posY, 0);
    assert.equal(startPose.posZ, 0);
    assert.equal(startPose.rotX, 0);
    assert.equal(startPose.rotY, 0);
    assert.equal(startPose.rotZ, 0);
  }
});

test('halo-draw flows continuously hold -> dissolve -> redraw -> velvet closure while orbit stays 100% solid', () => {
  const settled = computeIntroState(INTRO_DURATION_SECONDS, true);
  const timeForPhase = (targetU: number) => {
    const rawU = (targetU - HALO_DRAW_HANDOFF_PHASE + 1) % 1;
    return rawU * LOOP_PERIOD_SECONDS;
  };

  // Phase 1: brief velvet crown breath at loopTime = 0 (u = 0.00..0.12)
  const hold = computeHaloDrawState(0, settled, false, 'halo-draw');
  assert.equal(hold.trimStart, 0);
  assert.equal(hold.trimEnd, 1);

  // Phase 2: constant silky C2 dissolve (u = 0.40)
  const dissolve = computeHaloDrawState(timeForPhase(0.4), settled, false, 'halo-draw');
  assert.ok(dissolve.trimStart > 0.25 && dissolve.trimStart < 0.75);
  assert.equal(dissolve.trimEnd, 1);

  // Phase 3: immediate continuous 360° calligraphic redraw with zero dead pause (u = 0.64)
  const drawing = computeHaloDrawState(timeForPhase(0.64), settled, false, 'halo-draw');
  assert.equal(drawing.trimStart, 0);
  assert.ok(drawing.trimEnd > 0.3 && drawing.trimEnd < 0.75);
  assert.ok(drawing.sparkIntensity > 0.7);

  // Phase 4: velvet golden closure seal (u = 0.96)
  const closure = computeHaloDrawState(timeForPhase(0.96), settled, false, 'halo-draw');
  assert.equal(closure.trimStart, 0);
  assert.equal(closure.trimEnd, 1);
  assert.ok(closure.closureFlash > 0.65);

  // Periodicity check
  const atPeriod = computeHaloDrawState(LOOP_PERIOD_SECONDS, settled, false, 'halo-draw');
  assert.ok(Math.abs(hold.trimStart - atPeriod.trimStart) < 1e-6);
  assert.ok(Math.abs(hold.trimEnd - atPeriod.trimEnd) < 1e-6);
  assert.ok(Math.abs(hold.poiseY - atPeriod.poiseY) < 1e-6);

  // In Orbit (and other non-draw scenes), halo NEVER wipes out or vanishes mid-spin!
  for (let i = 0; i < 20; i++) {
    const t = (i / 20) * LOOP_PERIOD_SECONDS;
    const orbitHalo = computeHaloDrawState(t, settled, false, 'orbit');
    assert.equal(orbitHalo.trimStart, 0);
    assert.equal(orbitHalo.trimEnd, 1);
  }
});

test('all 6 loop presets remain strictly seamless and periodic', () => {
  const presets: LoopPreset[] = [
    'halo-draw',
    'subtle-3d',
    'orbit',
    'light-sweep',
    'pendulum',
    'levitation',
    'ascii',
  ];
  for (const preset of presets) {
    const a = computeLoopPose(0, preset, 0, 0, false);
    const b = computeLoopPose(LOOP_PERIOD_SECONDS, preset, 0, 0, false);
    assert.ok(Math.abs(a.posX - b.posX) < 1e-6);
    assert.ok(Math.abs(a.posY - b.posY) < 1e-6);
    assert.ok(Math.abs(a.posZ - b.posZ) < 1e-6);
    assert.ok(Math.abs(a.rotX - b.rotX) < 1e-6);
    assert.ok(Math.abs(a.rotZ - b.rotZ) < 1e-6);
    const rotYDiff = Math.abs((a.rotY - b.rotY) % (Math.PI * 2));
    assert.ok(rotYDiff < 1e-6 || Math.abs(rotYDiff - Math.PI * 2) < 1e-6);
  }
});

test('normalizeLogoBounds handles zero-centered bounds without negative zero', () => {
  const norm = normalizeLogoBounds(-100, -100, -5, 100, 100, 5, 2.6);
  assert.equal(norm.offsetX, 0);
  assert.equal(norm.offsetY, 0);
  assert.equal(norm.offsetZ, 0);
});
