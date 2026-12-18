import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ASCII_COLS,
  ASCII_ROWS,
  computeAsciiFrame,
  sampleRgbaToAsciiTemplate,
  type AsciiCellRole,
  type AsciiFrame,
  type CustomAsciiTemplate,
} from '../ascii/asciiEngine';
import {
  INTRO_DURATION_SECONDS,
  clamp01,
  computeHaloDrawState,
  computeIntroState,
  computeLoopPose,
  computeMedallionLoopState,
  type IntroTimelineState,
  type StageBackdrop,
  type StageShape,
} from '../motion/choreography';
import {
  loadImageAsset,
  rasterizeSvgToImage,
  type CustomLogoSource,
} from '../three/logoBuilders';

export interface AsciiStageHandle {
  replayIntro: () => void;
  resetView: () => void;
  focusHalo: () => void;
  getCurrentAsciiText: () => string;
  capturePngDataUrl: (transparent?: boolean) => string | null;
}

interface AsciiStageOverlayProps {
  active: boolean;
  stageShape: StageShape;
  backdrop: StageBackdrop;
  goldMode: boolean;
  glowFx: boolean;
  speed: number;
  paused: boolean;
  reducedMotion: boolean;
  manualLoadProgress: number | null;
  fullscreenView: boolean;
  dockCollapsed: boolean;
  zoom: number;
  customLogo: CustomLogoSource | null;
  skipIntroInitial: boolean;
  onIntroUpdate: (intro: IntroTimelineState) => void;
  onZoomBy: (factor: number) => void;
  onResetZoom: () => void;
}

interface RolePalette {
  body: string;
  bodyShine: string;
  halo: string;
  haloSpark: string;
  ring: string;
  ringHighlight: string;
  ringOrbit: string;
  bgTick: string;
  haloGlow: string;
  sparkGlow: string;
  ringGlow: string;
}

function getAsciiPalette(
  backdrop: StageBackdrop,
  goldMode: boolean
): RolePalette {
  if (backdrop === 'gallery') {
    if (goldMode) {
      return {
        body: '#8B620A',
        bodyShine: '#B88412',
        halo: '#A67206',
        haloSpark: '#D49816',
        ring: '#846422',
        ringHighlight: '#5A3E06',
        ringOrbit: '#B19A66',
        bgTick: '#A89B7D',
        haloGlow: 'none',
        sparkGlow: 'none',
        ringGlow: 'none',
      };
    }
    return {
      body: '#141519',
      bodyShine: '#3B4254',
      halo: '#996C08',
      haloSpark: '#C68C0B',
      ring: '#565C68',
      ringHighlight: '#111215',
      ringOrbit: '#9297A3',
      bgTick: '#8D929E',
      haloGlow: 'none',
      sparkGlow: 'none',
      ringGlow: 'none',
    };
  }

  if (goldMode) {
    return {
      body: '#E4BC4E',
      bodyShine: '#FFF1BE',
      halo: '#F3CA4F',
      haloSpark: '#FFF9DF',
      ring: '#C69A32',
      ringHighlight: '#FFE89E',
      ringOrbit: '#785E22',
      bgTick: '#6D5620',
      haloGlow: '0 0 10px rgba(243, 202, 79, 0.45)',
      sparkGlow: '0 0 14px rgba(255, 245, 200, 0.85)',
      ringGlow: '0 0 8px rgba(245, 208, 108, 0.45)',
    };
  }

  return {
    body: '#F2F0EB',
    bodyShine: '#FFFFFF',
    halo: '#E6BA3C',
    haloSpark: '#FFF6D0',
    ring: '#9DA6B6',
    ringHighlight: '#F0F5FF',
    ringOrbit: '#5B6475',
    bgTick: '#555E6F',
    haloGlow: '0 0 10px rgba(230, 186, 60, 0.45)',
    sparkGlow: '0 0 14px rgba(255, 242, 194, 0.82)',
    ringGlow: '0 0 8px rgba(215, 228, 255, 0.4)',
  };
}

function colorForRole(role: AsciiCellRole, palette: RolePalette): string {
  switch (role) {
    case 'body':
      return palette.body;
    case 'body-shine':
      return palette.bodyShine;
    case 'halo':
      return palette.halo;
    case 'halo-spark':
      return palette.haloSpark;
    case 'ring':
      return palette.ring;
    case 'ring-highlight':
      return palette.ringHighlight;
    case 'ring-orbit':
      return palette.ringOrbit;
    case 'bg-tick':
      return palette.bgTick;
    default:
      return 'transparent';
  }
}

function glowForRole(
  role: AsciiCellRole,
  palette: RolePalette,
  glowFx: boolean
): string {
  if (!glowFx) return '';
  if (role === 'halo') return palette.haloGlow;
  if (role === 'halo-spark') return palette.sparkGlow;
  if (role === 'ring-highlight') return palette.ringGlow;
  return '';
}

/**
 * Pure real-ASCII stage renderer that draws live animated 7-bit ASCII characters
 * directly into accessible DOM `<pre>` rows using safe textContent nodes (zero innerHTML).
 */
export const AsciiStageOverlay = forwardRef<
  AsciiStageHandle,
  AsciiStageOverlayProps
>(function AsciiStageOverlay(
  {
    active,
    stageShape,
    backdrop,
    goldMode,
    glowFx,
    speed,
    paused,
    reducedMotion,
    manualLoadProgress,
    fullscreenView,
    dockCollapsed,
    zoom,
    customLogo,
    skipIntroInitial,
    onIntroUpdate,
    onZoomBy,
    onResetZoom,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const rowNodesRef = useRef<HTMLDivElement[]>([]);
  const latestFrameRef = useRef<AsciiFrame | null>(null);
  const customTemplateRef = useRef<CustomAsciiTemplate | null>(null);

  // Store mutable React props in refs so the animation loop never tears down
  const propsRef = useRef({
    stageShape,
    backdrop,
    goldMode,
    glowFx,
    speed,
    paused,
    reducedMotion,
    manualLoadProgress,
    onIntroUpdate,
  });
  propsRef.current = {
    stageShape,
    backdrop,
    goldMode,
    glowFx,
    speed,
    paused,
    reducedMotion,
    manualLoadProgress,
    onIntroUpdate,
  };

  // Timeline & smooth interaction refs
  const introElapsedRef = useRef<number>(
    skipIntroInitial ? INTRO_DURATION_SECONDS : 0
  );
  const smoothedIntroRef = useRef<number>(skipIntroInitial ? 1 : 0);
  const skipIntroRef = useRef<boolean>(skipIntroInitial);
  const loopTimeRef = useRef<number>(0);
  const lastIntroEmitRef = useRef<number>(-1);
  const lastPercentRef = useRef<number>(-1);
  const lastSettledRef = useRef<boolean>(skipIntroInitial);
  const wasActiveRef = useRef<boolean>(false);

  const pointerTargetRef = useRef({ x: 0, y: 0 });
  const pointerCurrentRef = useRef({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const dragLastXRef = useRef(0);
  const dragSpinYRef = useRef(0);
  const [focusOffset, setFocusOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });

  // Responsive viewport dimensions for automatic clean ASCII sizing
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  });

  useEffect(() => {
    if (!active) return;
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setViewportSize({
        w: Math.max(320, el.clientWidth),
        h: Math.max(320, el.clientHeight),
      });
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [active]);

  // Rasterize custom uploaded SVG/PNG once into an ASCII template whenever customLogo changes
  useEffect(() => {
    let cancelled = false;
    if (!customLogo) {
      customTemplateRef.current = null;
      return;
    }

    const loadCustom = async () => {
      try {
        const img =
          customLogo.kind === 'svg'
            ? await rasterizeSvgToImage(customLogo.content)
            : await loadImageAsset(customLogo.content);
        if (cancelled) return;
        const size = 192;
        const off = document.createElement('canvas');
        off.width = size;
        off.height = size;
        const ctx = off.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, size, size);
        const aspect = img.width / Math.max(1, img.height);
        let dw = size - 16;
        let dh = size - 16;
        if (aspect > 1) dh = dw / aspect;
        else dw = dh * aspect;
        ctx.drawImage(img, (size - dw) * 0.5, (size - dh) * 0.5, dw, dh);
        const data = ctx.getImageData(0, 0, size, size);
        customTemplateRef.current = sampleRgbaToAsciiTemplate(
          data.data,
          size,
          size,
          46,
          22
        );
      } catch {
        if (!cancelled) customTemplateRef.current = null;
      }
    };

    loadCustom();
    return () => {
      cancelled = true;
    };
  }, [customLogo]);

  // Reset focus pan when zoom returns near 100%
  useEffect(() => {
    if (zoom <= 1.05 && (focusOffset.x !== 0 || focusOffset.y !== 0)) {
      setFocusOffset({ x: 0, y: 0 });
    }
  }, [zoom, focusOffset.x, focusOffset.y]);

  useImperativeHandle(
    ref,
    () => ({
      replayIntro: () => {
        skipIntroRef.current = false;
        introElapsedRef.current = 0;
        smoothedIntroRef.current = 0;
        loopTimeRef.current = 0;
        lastPercentRef.current = -1;
        lastSettledRef.current = false;
        propsRef.current.onIntroUpdate(computeIntroState(0, false));
      },
      resetView: () => {
        dragSpinYRef.current = 0;
        setFocusOffset({ x: 0, y: 0 });
      },
      focusHalo: () => {
        // Shift camera view smoothly onto the upper-right ASCII halo
        setFocusOffset({ x: -72, y: 125 });
      },
      getCurrentAsciiText: () => {
        const frame = latestFrameRef.current;
        return frame ? frame.lines.join('\n') : '';
      },
      capturePngDataUrl: (transparent = true) => {
        const frame = latestFrameRef.current;
        if (!frame) return null;
        const size = 1400;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const { backdrop: bd, goldMode: gm, glowFx: gf } = propsRef.current;
        if (!transparent) {
          ctx.fillStyle =
            bd === 'gallery'
              ? '#F4F2ED'
              : bd === 'warm-dark'
                ? '#12100E'
                : '#070709';
          ctx.fillRect(0, 0, size, size);
        } else {
          ctx.clearRect(0, 0, size, size);
        }

        const palette = getAsciiPalette(bd, gm);
        const fontSize = 24;
        const lineHeight = fontSize * 1.12;
        ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.textBaseline = 'top';
        const charW = ctx.measureText('M').width;
        const totalW = frame.cols * charW;
        const totalH = frame.rows * lineHeight;
        const startX = (size - totalW) * 0.5;
        const startY = (size - totalH) * 0.5;

        for (let r = 0; r < frame.rows; r++) {
          let cursorX = startX;
          const y = startY + r * lineHeight;
          for (const run of frame.styledRows[r]) {
            if (run.role !== 'empty') {
              ctx.fillStyle = colorForRole(run.role, palette);
              if (gf && bd !== 'gallery' && (run.role === 'halo' || run.role === 'halo-spark')) {
                ctx.shadowColor = 'rgba(243, 202, 79, 0.55)';
                ctx.shadowBlur = run.role === 'halo-spark' ? 14 : 8;
              } else {
                ctx.shadowBlur = 0;
              }
              ctx.fillText(run.text, cursorX, y);
            }
            cursorX += run.text.length * charW;
          }
        }
        return canvas.toDataURL('image/png');
      },
    }),
    []
  );

  // Sync smooth transition when entering ASCII mode
  useEffect(() => {
    if (active && !wasActiveRef.current) {
      // Entering ASCII Variation: start smoothly settled if already autostart/settled, or play cleanly if manual scrubbing
      if (propsRef.current.manualLoadProgress !== null) {
        skipIntroRef.current = false;
        const p = clamp01(propsRef.current.manualLoadProgress / 100);
        smoothedIntroRef.current = p;
        introElapsedRef.current = p * INTRO_DURATION_SECONDS;
      } else {
        skipIntroRef.current = true;
        smoothedIntroRef.current = 1;
        introElapsedRef.current = INTRO_DURATION_SECONDS;
        propsRef.current.onIntroUpdate(
          computeIntroState(INTRO_DURATION_SECONDS, true)
        );
      }
    }
    wasActiveRef.current = active;
  }, [active]);

  // Main real-ASCII animation loop (only runs while ASCII scene is active!)
  useEffect(() => {
    if (!active) return;

    const pre = preRef.current;
    if (!pre) return;

    // Create 41 row containers whenever <pre> mounts fresh (e.g. after switching back from 3D scenes)
    if (
      rowNodesRef.current.length !== ASCII_ROWS ||
      rowNodesRef.current[0]?.parentNode !== pre
    ) {
      pre.replaceChildren();
      const nodes: HTMLDivElement[] = [];
      for (let r = 0; r < ASCII_ROWS; r++) {
        const div = document.createElement('div');
        div.style.height = '1.08em';
        div.style.whiteSpace = 'pre';
        pre.appendChild(div);
        nodes.push(div);
      }
      rowNodesRef.current = nodes;
    }

    let rafId = 0;
    let lastNow = performance.now();
    let lastDomPaint = 0;

    const paintFrameToDom = (frame: AsciiFrame) => {
      const { backdrop: bd, goldMode: gm, glowFx: gf } = propsRef.current;
      const palette = getAsciiPalette(bd, gm);
      const rows = rowNodesRef.current;

      for (let r = 0; r < frame.rows; r++) {
        const rowEl = rows[r];
        const runs = frame.styledRows[r];
        const frag = document.createDocumentFragment();

        for (let i = 0; i < runs.length; i++) {
          const run = runs[i];
          if (run.role === 'empty') {
            frag.appendChild(document.createTextNode(run.text));
          } else {
            const span = document.createElement('span');
            span.textContent = run.text;
            span.style.color = colorForRole(run.role, palette);
            const shadow = glowForRole(run.role, palette, gf);
            if (shadow && shadow !== 'none') {
              span.style.textShadow = shadow;
            }
            if (run.role === 'halo-spark' || run.role === 'body-shine') {
              span.style.fontWeight = '600';
            }
            frag.appendChild(span);
          }
        }
        rowEl.replaceChildren(frag);
      }
    };

    const tick = (now: number) => {
      const rawDt = Math.max(0.001, (now - lastNow) * 0.001);
      const dt = Math.min(0.1, rawDt);
      lastNow = now;

      const p = propsRef.current;
      const isManual = p.manualLoadProgress !== null;
      let intro: IntroTimelineState;

      if (isManual) {
        skipIntroRef.current = false;
        const targetP = clamp01((p.manualLoadProgress ?? 0) / 100);
        const dampAlpha = 1 - Math.exp(-8.5 * dt);
        smoothedIntroRef.current += (targetP - smoothedIntroRef.current) * dampAlpha;
        if (targetP >= 0.999 && smoothedIntroRef.current >= 0.996) {
          smoothedIntroRef.current = 1;
        } else if (targetP <= 0.001 && smoothedIntroRef.current <= 0.003) {
          smoothedIntroRef.current = 0;
        }
        introElapsedRef.current = smoothedIntroRef.current * INTRO_DURATION_SECONDS;
        const reachedFull = targetP >= 0.999 && smoothedIntroRef.current >= 1;
        intro = computeIntroState(introElapsedRef.current, reachedFull);
        if (!reachedFull) loopTimeRef.current = 0;
      } else {
        const skip = skipIntroRef.current || p.reducedMotion;
        if (!skip) {
          introElapsedRef.current += dt;
        }
        smoothedIntroRef.current = skip
          ? 1
          : clamp01(introElapsedRef.current / INTRO_DURATION_SECONDS);
        intro = computeIntroState(introElapsedRef.current, skip);
      }

      if (!p.paused && intro.isSettled) {
        loopTimeRef.current += dt * p.speed;
      }

      // Smooth pointer parallax & interactive drag spin spring-back
      const ptrAlpha = 1 - Math.exp(-6.0 * dt);
      pointerCurrentRef.current.x +=
        (pointerTargetRef.current.x - pointerCurrentRef.current.x) * ptrAlpha;
      pointerCurrentRef.current.y +=
        (pointerTargetRef.current.y - pointerCurrentRef.current.y) * ptrAlpha;
      if (!isDraggingRef.current) {
        const spinAlpha = 1 - Math.exp(-3.2 * dt);
        dragSpinYRef.current += (0 - dragSpinYRef.current) * spinAlpha;
      }

      // Emit intro updates throttled to ~20Hz (and immediately on settle)
      const introChanged =
        intro.isSettled !== lastSettledRef.current ||
        intro.loaderPercent !== lastPercentRef.current;
      if (introChanged && (intro.isSettled || now - lastIntroEmitRef.current >= 45)) {
        lastIntroEmitRef.current = now;
        lastSettledRef.current = intro.isSettled;
        lastPercentRef.current = intro.loaderPercent;
        p.onIntroUpdate(intro);
      }

      // Paint real ASCII DOM at authentic 28fps cinema ASCII cadence (~35ms)
      if (now - lastDomPaint >= 34 || lastDomPaint === 0) {
        lastDomPaint = now;
        const haloDraw = computeHaloDrawState(
          loopTimeRef.current,
          intro,
          p.reducedMotion,
          'ascii'
        );
        const medallion = computeMedallionLoopState(
          loopTimeRef.current,
          intro,
          haloDraw,
          p.reducedMotion
        );
        const pose = computeLoopPose(
          loopTimeRef.current,
          'ascii',
          pointerCurrentRef.current.x,
          pointerCurrentRef.current.y,
          p.reducedMotion
        );

        const frame = computeAsciiFrame({
          intro,
          haloDraw,
          medallion,
          pose,
          loopTime: loopTimeRef.current,
          stageShape: p.stageShape,
          reducedMotion: p.reducedMotion,
          dragSpinY: dragSpinYRef.current,
          pointerX: pointerCurrentRef.current.x,
          pointerY: pointerCurrentRef.current.y,
          customTemplate: customTemplateRef.current,
        });

        latestFrameRef.current = frame;
        paintFrameToDom(frame);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      rowNodesRef.current = [];
    };
  }, [active]);

  // Force immediate repaint when visual styling toggles change while paused
  useEffect(() => {
    if (!active || !latestFrameRef.current) return;
    const frame = computeAsciiFrame({
      intro: computeIntroState(
        introElapsedRef.current,
        skipIntroRef.current || reducedMotion
      ),
      haloDraw: computeHaloDrawState(
        loopTimeRef.current,
        computeIntroState(
          introElapsedRef.current,
          skipIntroRef.current || reducedMotion
        ),
        reducedMotion,
        'ascii'
      ),
      medallion: computeMedallionLoopState(
        loopTimeRef.current,
        computeIntroState(
          introElapsedRef.current,
          skipIntroRef.current || reducedMotion
        ),
        computeHaloDrawState(
          loopTimeRef.current,
          computeIntroState(
            introElapsedRef.current,
            skipIntroRef.current || reducedMotion
          ),
          reducedMotion,
          'ascii'
        ),
        reducedMotion
      ),
      pose: computeLoopPose(
        loopTimeRef.current,
        'ascii',
        pointerCurrentRef.current.x,
        pointerCurrentRef.current.y,
        reducedMotion
      ),
      loopTime: loopTimeRef.current,
      stageShape,
      reducedMotion,
      dragSpinY: dragSpinYRef.current,
      pointerX: pointerCurrentRef.current.x,
      pointerY: pointerCurrentRef.current.y,
      customTemplate: customTemplateRef.current,
    });
    latestFrameRef.current = frame;

    const palette = getAsciiPalette(backdrop, goldMode);
    const rows = rowNodesRef.current;
    if (rows.length === frame.rows) {
      for (let r = 0; r < frame.rows; r++) {
        const frag = document.createDocumentFragment();
        for (const run of frame.styledRows[r]) {
          if (run.role === 'empty') {
            frag.appendChild(document.createTextNode(run.text));
          } else {
            const span = document.createElement('span');
            span.textContent = run.text;
            span.style.color = colorForRole(run.role, palette);
            const shadow = glowForRole(run.role, palette, glowFx);
            if (shadow && shadow !== 'none') span.style.textShadow = shadow;
            if (run.role === 'halo-spark' || run.role === 'body-shine') {
              span.style.fontWeight = '600';
            }
            frag.appendChild(span);
          }
        }
        rows[r].replaceChildren(frag);
      }
    }
  }, [active, backdrop, goldMode, glowFx, stageShape, reducedMotion, customLogo]);

  if (!active) return null;

  // Calculate crisp responsive font size so 76x41 real ASCII fits cleanly between header and dock with zero overlap
  const topReserve = fullscreenView ? 32 : 84;
  const bottomReserve = fullscreenView
    ? 88
    : dockCollapsed
      ? 84
      : viewportSize.w < 640
        ? 418
        : 248;
  const availW = Math.max(240, viewportSize.w - 32);
  const availH = Math.max(180, viewportSize.h - topReserve - bottomReserve);

  // JetBrains Mono char width ≈ 0.60 * fontSize, row height ≈ 1.08 * fontSize
  const maxFontByW = availW / (ASCII_COLS * 0.62);
  const maxFontByH = availH / (ASCII_ROWS * 1.1);
  const baseFontPx = Math.max(4.6, Math.min(14.5, Math.min(maxFontByW, maxFontByH)));

  // Vertical centering offset so the ASCII medallion sits dead-center in the unobstructed stage space
  const centerShiftY = (topReserve - bottomReserve) * 0.5;

  return (
    <div
      ref={containerRef}
      data-testid="ascii-stage"
      aria-label="VLV ASCII Animatie Stage"
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ny = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
        pointerTargetRef.current.x = Math.max(-1, Math.min(1, nx));
        pointerTargetRef.current.y = Math.max(-1, Math.min(1, ny));

        if (isDraggingRef.current) {
          const dx = e.clientX - dragLastXRef.current;
          dragLastXRef.current = e.clientX;
          dragSpinYRef.current = Math.max(
            -1.4,
            Math.min(1.4, dragSpinYRef.current + dx * 0.011)
          );
        }
      }}
      onPointerDown={(e) => {
        isDraggingRef.current = true;
        dragLastXRef.current = e.clientX;
      }}
      onPointerUp={() => {
        isDraggingRef.current = false;
      }}
      onPointerLeave={() => {
        isDraggingRef.current = false;
        pointerTargetRef.current.x = 0;
        pointerTargetRef.current.y = 0;
      }}
      onWheel={(e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        onZoomBy(factor);
      }}
      onDoubleClick={() => {
        dragSpinYRef.current = 0;
        setFocusOffset({ x: 0, y: 0 });
        onResetZoom();
      }}
      className="absolute inset-0 z-10 flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing touch-none"
    >
      <div
        style={{
          transform: `translate3d(${focusOffset.x}px, ${centerShiftY + focusOffset.y}px, 0) scale(${zoom})`,
          transition: 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="flex items-center justify-center will-change-transform"
      >
        <pre
          ref={preRef}
          data-testid="ascii-pre"
          style={{
            fontSize: `${baseFontPx.toFixed(2)}px`,
            lineHeight: 1.08,
          }}
          className="m-0 font-[family-name:var(--font-mono)] font-medium tracking-[0.01em] select-text"
        />
      </div>
    </div>
  );
});
