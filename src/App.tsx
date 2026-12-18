import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  Crosshair,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeIntroState,
  type IntroTimelineState,
  type LoopPreset,
  type StageBackdrop,
  type StageShape,
} from './motion/choreography';
import type { CustomLogoSource } from './three/logoBuilders';
import {
  LogoStageController,
  type StageConfig,
  type StageMetrics,
} from './three/stageScene';
import {
  AsciiStageOverlay,
  type AsciiStageHandle,
} from './components/AsciiStageOverlay';
import { ExportModal } from './components/ExportModal';
import { IntroPreloader } from './components/IntroPreloader';
import { StudioControlDock } from './components/StudioControlDock';
import { StudioHeader } from './components/StudioHeader';

const BACKDROP_CYCLE: StageBackdrop[] = ['obsidian', 'warm-dark', 'gallery'];
const SAVED_LOGO_STORAGE_KEY = 'vlv_saved_logo_v3';

function getInitialSkipIntro(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function loadSavedLogo(): CustomLogoSource | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SAVED_LOGO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomLogoSource>;
    if (
      (parsed.kind === 'svg' || parsed.kind === 'png') &&
      parsed.name &&
      parsed.content
    ) {
      return {
        kind: parsed.kind,
        name: parsed.name,
        content: parsed.content,
      };
    }
  } catch {
    // Ignore malformed localStorage state
  }
  return null;
}

export default function App() {
  const skipIntroInitial = useMemo(() => getInitialSkipIntro(), []);

  const [loopPreset, setLoopPreset] = useState<LoopPreset>('halo-draw');
  const [stageShape, setStageShape] = useState<StageShape>('circle');
  const [backdrop, setBackdrop] = useState<StageBackdrop>('obsidian');
  const [goldMode, setGoldMode] = useState<boolean>(false);
  const [glowFx, setGlowFx] = useState<boolean>(true);
  const [customLogo, setCustomLogo] = useState<CustomLogoSource | null>(() =>
    loadSavedLogo()
  );
  const [speed, setSpeed] = useState<number>(1.0);
  const [paused, setPaused] = useState<boolean>(false);
  const [manualLoadProgress, setManualLoadProgress] = useState<number | null>(
    null
  );
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [fullscreenView, setFullscreenView] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1.0);
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    getPrefersReducedMotion()
  );

  const [introState, setIntroState] = useState<IntroTimelineState>(() =>
    computeIntroState(0, skipIntroInitial)
  );
  const [metrics, setMetrics] = useState<StageMetrics>({
    triangles: 0,
    parts: 0,
    isSoftwareGl: false,
  });

  const stageRootRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<LogoStageController | null>(null);
  const asciiStageRef = useRef<AsciiStageHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nativeFsActiveRef = useRef<boolean>(false);

  const isAsciiMode = loopPreset === 'ascii';

  const stageConfig: StageConfig = useMemo(
    () => ({
      loopPreset,
      stageShape,
      backdrop,
      goldMode,
      glowFx,
      speed,
      paused,
      customLogo,
      reducedMotion,
      manualLoadProgress,
      fullscreenView,
      dockCollapsed,
      suspended: isAsciiMode,
    }),
    [
      loopPreset,
      stageShape,
      backdrop,
      goldMode,
      glowFx,
      speed,
      paused,
      customLogo,
      reducedMotion,
      manualLoadProgress,
      fullscreenView,
      dockCollapsed,
      isAsciiMode,
    ]
  );

  const initialConfigRef = useRef<StageConfig>(stageConfig);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Mount WebGL stage once inside dedicated isolated ref container
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const controller = new LogoStageController(
      host,
      initialConfigRef.current,
      {
        onIntroUpdate: (nextIntro) => setIntroState(nextIntro),
        onMetricsUpdate: (nextMetrics) => setMetrics(nextMetrics),
        onZoomChange: (nextZoom) => setZoom(nextZoom),
        onError: (msg) => setUploadError(msg),
      },
      skipIntroInitial
    );
    controllerRef.current = controller;

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [skipIntroInitial]);

  useEffect(() => {
    controllerRef.current?.updateConfig(stageConfig);
  }, [stageConfig]);

  // Keep native browser Fullscreen API synchronized with fullscreenView
  useEffect(() => {
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      if (active) {
        nativeFsActiveRef.current = true;
        setFullscreenView(true);
      } else if (nativeFsActiveRef.current) {
        nativeFsActiveRef.current = false;
        setFullscreenView(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    setFullscreenView((prev) => {
      const next = !prev;
      if (next) {
        const el = stageRootRef.current;
        if (el && typeof el.requestFullscreen === 'function') {
          el.requestFullscreen().catch(() => {
            // Seamlessly stays in full-viewport cinema inspection mode when iframe blocks native fullscreen
          });
        }
      } else if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {
          // Ignore exit error
        });
      }
      return next;
    });
  }, []);

  const handleZoomBy = useCallback((factor: number) => {
    if (isAsciiMode) {
      setZoom((prev) => {
        const next = Math.max(0.65, Math.min(4.5, prev * factor));
        return Math.round(next * 100) / 100;
      });
    } else {
      controllerRef.current?.zoomBy(factor);
    }
  }, [isAsciiMode]);

  const handleZoomIn = useCallback(() => {
    handleZoomBy(1.28);
  }, [handleZoomBy]);

  const handleZoomOut = useCallback(() => {
    handleZoomBy(1 / 1.28);
  }, [handleZoomBy]);

  const handleResetZoom = useCallback(() => {
    if (isAsciiMode) {
      setZoom(1.0);
      asciiStageRef.current?.resetView();
    } else {
      controllerRef.current?.resetView();
    }
  }, [isAsciiMode]);

  const handleFocusHalo = useCallback(() => {
    if (isAsciiMode) {
      setZoom(2.2);
      asciiStageRef.current?.focusHalo();
    } else {
      controllerRef.current?.focusHalo();
    }
  }, [isAsciiMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (exportOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        handleToggleFullscreen();
      } else if (e.key === 'Escape' && fullscreenView) {
        setFullscreenView(false);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomBy(1.25);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleZoomBy(1 / 1.25);
      } else if (e.key === '0') {
        e.preventDefault();
        handleResetZoom();
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((prev) => !prev);
      } else if (e.key === 'r' || e.key === 'R') {
        setManualLoadProgress(null);
        if (isAsciiMode) {
          asciiStageRef.current?.replayIntro();
        } else {
          controllerRef.current?.replayIntro();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    exportOpen,
    fullscreenView,
    handleToggleFullscreen,
    handleZoomBy,
    handleResetZoom,
    isAsciiMode,
  ]);

  const handleLoadSvgFile = useCallback((file: File) => {
    setUploadError(null);
    const lower = file.name.toLowerCase();
    const isSvg = file.type === 'image/svg+xml' || lower.endsWith('.svg');
    const isPng = file.type === 'image/png' || lower.endsWith('.png');

    if (!isSvg && !isPng) {
      setUploadError(
        'Kies een .svg vectorbestand of een hoge resolutie .png bestand (achtergrond wordt automatisch transparant gemaakt).'
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (isSvg) {
        if (!content.includes('<svg')) {
          setUploadError('Het gekozen bestand bevat geen geldige SVG-code.');
          return;
        }
        const nextLogo: CustomLogoSource = {
          kind: 'svg',
          name: file.name,
          content,
        };
        setCustomLogo(nextLogo);
        setManualLoadProgress(null);
        try {
          window.localStorage.setItem(
            SAVED_LOGO_STORAGE_KEY,
            JSON.stringify(nextLogo)
          );
        } catch {
          // ignore quota errors
        }
        if (isAsciiMode) {
          asciiStageRef.current?.replayIntro();
        } else {
          controllerRef.current?.replayIntro();
        }
      } else {
        if (!content.startsWith('data:image/')) {
          setUploadError('Kon het PNG-bestand niet inlezen.');
          return;
        }
        const nextLogo: CustomLogoSource = {
          kind: 'png',
          name: file.name,
          content,
        };
        setCustomLogo(nextLogo);
        setManualLoadProgress(null);
        try {
          if (content.length < 3_000_000) {
            window.localStorage.setItem(
              SAVED_LOGO_STORAGE_KEY,
              JSON.stringify(nextLogo)
            );
          }
        } catch {
          // ignore quota errors for large PNGs
        }
        if (isAsciiMode) {
          asciiStageRef.current?.replayIntro();
        } else {
          controllerRef.current?.replayIntro();
        }
      }
    };
    reader.onerror = () => {
      setUploadError('Kon het bestand niet lezen.');
    };
    if (isSvg) {
      reader.readAsText(file);
    } else {
      reader.readAsDataURL(file);
    }
  }, [isAsciiMode]);

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleLoadSvgFile(file);
    e.target.value = '';
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget === e.target) setIsDragOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleLoadSvgFile(file);
  };

  const handleCycleBackdrop = useCallback(() => {
    setBackdrop((prev) => {
      const idx = BACKDROP_CYCLE.indexOf(prev);
      return BACKDROP_CYCLE[(idx + 1) % BACKDROP_CYCLE.length];
    });
  }, []);

  const handleReplayIntro = useCallback(() => {
    setPaused(false);
    setManualLoadProgress(null);
    if (isAsciiMode) {
      asciiStageRef.current?.replayIntro();
    } else {
      controllerRef.current?.replayIntro();
    }
  }, [isAsciiMode]);

  const handleResetAutoLoad = useCallback(() => {
    setManualLoadProgress(null);
    setPaused(false);
    if (isAsciiMode) {
      asciiStageRef.current?.replayIntro();
    } else {
      controllerRef.current?.replayIntro();
    }
  }, [isAsciiMode]);

  const handleClearCustomSvg = useCallback(() => {
    setCustomLogo(null);
    try {
      window.localStorage.removeItem(SAVED_LOGO_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const handleDownloadPng = useCallback(() => {
    const dataUrl = isAsciiMode
      ? asciiStageRef.current?.capturePngDataUrl(true)
      : controllerRef.current?.capturePngDataUrl(true);
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = isAsciiMode
      ? `vlv-ascii-logo-${stageShape}-transparant.png`
      : `vlv-motion-logo-${stageShape}-transparant.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, [isAsciiMode, stageShape]);

  const activeLogoName = customLogo ? customLogo.name : 'VLV Logo';
  // Keep studio chrome 100% visible & interactive whenever user manually scrubs load progress
  const effectiveChromeOpacity =
    manualLoadProgress !== null ? 1 : introState.chromeOpacity;
  const effectiveLoadPercent =
    manualLoadProgress !== null
      ? Math.round(manualLoadProgress)
      : introState.loaderPercent;

  const isLightBackdrop = backdrop === 'gallery';
  const zoomPercent = Math.round(zoom * 100);

  return (
    <div
      ref={stageRootRef}
      data-stage-state={introState.isSettled ? 'looping' : 'intro'}
      data-load-progress={String(effectiveLoadPercent)}
      data-loop-preset={loopPreset}
      data-stage-shape={stageShape}
      data-gold-mode={goldMode ? 'gold' : 'normal'}
      data-glow-fx={glowFx ? 'on' : 'off'}
      data-backdrop={backdrop}
      data-fullscreen={fullscreenView ? 'on' : 'off'}
      data-zoom={String(zoomPercent)}
      data-logo-source={activeLogoName}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative h-screen w-screen overflow-hidden select-none transition-colors duration-500 ${
        backdrop === 'gallery'
          ? 'bg-[#F4F2ED]'
          : backdrop === 'warm-dark'
            ? 'bg-[#12100E]'
            : 'bg-[#070709]'
      }`}
    >
      {/* Hidden accessible SVG / PNG file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".svg,.png,image/svg+xml,image/png"
        aria-label="Importeer SVG of PNG logo"
        onChange={handleFileInputChange}
        className="sr-only"
      />

      {/* Dedicated isolated WebGL canvas host */}
      <div
        ref={canvasHostRef}
        aria-hidden={isAsciiMode}
        className={`absolute inset-0 z-0 h-full w-full cursor-grab active:cursor-grabbing touch-none transition-opacity duration-300 ${
          isAsciiMode ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      />

      {/* Real-ASCII Variation Stage (pure live animated ASCII characters) */}
      <AsciiStageOverlay
        ref={asciiStageRef}
        active={isAsciiMode}
        stageShape={stageShape}
        backdrop={backdrop}
        goldMode={goldMode}
        glowFx={glowFx}
        speed={speed}
        paused={paused}
        reducedMotion={reducedMotion}
        manualLoadProgress={manualLoadProgress}
        fullscreenView={fullscreenView}
        dockCollapsed={dockCollapsed}
        zoom={zoom}
        customLogo={customLogo}
        skipIntroInitial={skipIntroInitial}
        onIntroUpdate={setIntroState}
        onZoomBy={handleZoomBy}
        onResetZoom={handleResetZoom}
      />

      {/* Minimal Top Bar (3-zone contract) */}
      <StudioHeader
        backdrop={backdrop}
        chromeOpacity={effectiveChromeOpacity}
        fullscreenView={fullscreenView}
        onImportSvg={() => fileInputRef.current?.click()}
        onReplayIntro={handleReplayIntro}
        onCycleBackdrop={handleCycleBackdrop}
        onToggleFullscreen={handleToggleFullscreen}
        onOpenExport={() => setExportOpen(true)}
      />

      {/* Validation Error Notice */}
      {uploadError && (
        <div
          role="alert"
          className="fixed top-20 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-[#D8AE3B]/45 bg-[#181510] px-4 py-2.5 text-xs font-medium text-[#FCE9B2] shadow-lg"
        >
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            className="ml-3 underline hover:text-white cursor-pointer"
          >
            Sluiten
          </button>
        </div>
      )}

      {/* Drag-and-drop viewport overlay */}
      {isDragOver && (
        <div className="pointer-events-none fixed inset-4 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#D8AE3B] bg-[#070709]/84">
          <div className="flex flex-col items-center gap-2 text-center text-[#F4F2ED]">
            <Upload className="h-7 w-7 text-[#D8AE3B]" aria-hidden="true" />
            <p className="font-[family-name:var(--font-display)] text-lg font-semibold">
              Laat je SVG-logo los
            </p>
            <p className="text-xs text-[#F4F2ED]/65">
              Jouw vector wordt rechtstreeks als 3D Bezier-model geladen met tekenende gouden halo
            </p>
          </div>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <StudioControlDock
        backdrop={backdrop}
        chromeOpacity={effectiveChromeOpacity}
        collapsed={dockCollapsed}
        fullscreenView={fullscreenView}
        onToggleCollapsed={() => setDockCollapsed((prev) => !prev)}
        onToggleFullscreen={handleToggleFullscreen}
        zoom={zoom}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onResetZoom={handleResetZoom}
        onFocusHalo={handleFocusHalo}
        loopPreset={loopPreset}
        onChangeLoopPreset={setLoopPreset}
        stageShape={stageShape}
        onChangeStageShape={setStageShape}
        goldMode={goldMode}
        onChangeGoldMode={setGoldMode}
        glowFx={glowFx}
        onToggleGlowFx={() => setGlowFx((prev) => !prev)}
        customSvgName={customLogo?.name ?? null}
        onClearCustomSvg={handleClearCustomSvg}
        onTriggerSvgImport={() => fileInputRef.current?.click()}
        speed={speed}
        onChangeSpeed={setSpeed}
        paused={paused}
        onTogglePaused={() => setPaused((prev) => !prev)}
        onCycleBackdrop={handleCycleBackdrop}
        manualLoadProgress={manualLoadProgress}
        liveLoadPercent={introState.loaderPercent}
        onChangeManualLoadProgress={setManualLoadProgress}
        onResetAutoLoad={handleResetAutoLoad}
      />

      {/* Minimal Bottom-Center Fullscreen Inspection Bar (zero viewport occlusion) */}
      {fullscreenView && (
        <aside
          aria-label="Volledig scherm inspectiebalk"
          className={`fixed bottom-4 left-1/2 z-20 -translate-x-1/2 flex items-center gap-1.5 sm:gap-2 rounded-full border px-2.5 sm:px-3.5 py-1.5 transition-colors duration-200 ${
            isLightBackdrop
              ? 'bg-[#FFFFFF]/95 text-[#111215] border-black/10 shadow-[0_14px_38px_rgba(17,18,21,0.12)]'
              : 'bg-[#101116]/94 text-[#F4F2ED] border-white/12 shadow-[0_18px_48px_rgba(0,0,0,0.65)]'
          }`}
        >
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Uitzoomen"
            title="Uitzoomen (-)"
            className={`cursor-pointer inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
              isLightBackdrop ? 'hover:bg-black/8' : 'hover:bg-white/10'
            }`}
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleResetZoom}
            title="Reset zoom en positie (0)"
            data-testid="fullscreen-zoom-readout"
            className={`cursor-pointer rounded-full px-2 py-1 font-[family-name:var(--font-mono)] text-xs tabular-nums font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
              Math.abs(zoom - 1) > 0.03
                ? 'text-[#D8AE3B]'
                : 'opacity-85 hover:opacity-100'
            }`}
          >
            {zoomPercent}%
          </button>

          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Inzoomen"
            title="Inzoomen (+)"
            className={`cursor-pointer inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
              isLightBackdrop ? 'hover:bg-black/8' : 'hover:bg-white/10'
            }`}
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>

          <div
            className={`h-4 w-px ${isLightBackdrop ? 'bg-black/12' : 'bg-white/12'}`}
          />

          <button
            type="button"
            onClick={handleFocusHalo}
            title="Zoom in op de 3D halo"
            className={`cursor-pointer inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
              isLightBackdrop ? 'hover:bg-black/8' : 'hover:bg-white/10'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5 text-[#D8AE3B]" aria-hidden="true" />
            <span>Halo</span>
          </button>

          {Math.abs(zoom - 1) > 0.03 && (
            <button
              type="button"
              onClick={handleResetZoom}
              aria-label="Herstel beeld"
              title="Herstel beeld (0)"
              className={`cursor-pointer inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
                isLightBackdrop ? 'hover:bg-black/8' : 'hover:bg-white/10'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setPaused((prev) => !prev)}
            aria-label={paused ? 'Hervat animatie' : 'Pauzeer animatie'}
            title="Pauzeer / hervat (Spatie)"
            className={`cursor-pointer inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
              isLightBackdrop ? 'hover:bg-black/8' : 'hover:bg-white/10'
            }`}
          >
            {paused ? (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <div
            className={`h-4 w-px ${isLightBackdrop ? 'bg-black/12' : 'bg-white/12'}`}
          />

          <button
            type="button"
            onClick={handleToggleFullscreen}
            title="Sluit volledig scherm (Esc)"
            className={`cursor-pointer inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
              isLightBackdrop
                ? 'bg-[#111215] text-[#F4F2ED] hover:bg-[#272930]'
                : 'bg-[#F4F2ED] text-[#070709] hover:bg-white'
            }`}
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sluit</span>
          </button>
        </aside>
      )}

      {/* Choreographed Loading Reveal Whisper (hidden during manual dock scrubbing) */}
      <IntroPreloader
        intro={introState}
        backdrop={backdrop}
        asciiMode={isAsciiMode}
        hidden={manualLoadProgress !== null}
      />

      {/* Export Code & PNG Snapshot Modal */}
      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        logoName={activeLogoName}
        customSvgText={customLogo?.kind === 'svg' ? customLogo.content : null}
        loopPreset={loopPreset}
        stageShape={stageShape}
        backdrop={backdrop}
        goldMode={goldMode}
        glowFx={glowFx}
        speed={speed}
        metrics={metrics}
        getAsciiSnapshot={() =>
          asciiStageRef.current?.getCurrentAsciiText() ?? ''
        }
        onImportSvg={() => fileInputRef.current?.click()}
        onDownloadPng={handleDownloadPng}
      />
    </div>
  );
}
