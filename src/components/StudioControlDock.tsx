import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  LoopPreset,
  StageBackdrop,
  StageShape,
} from '../motion/choreography';

interface StudioControlDockProps {
  backdrop: StageBackdrop;
  chromeOpacity: number;
  collapsed: boolean;
  fullscreenView: boolean;
  onToggleCollapsed: () => void;
  onToggleFullscreen: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFocusHalo: () => void;
  loopPreset: LoopPreset;
  onChangeLoopPreset: (preset: LoopPreset) => void;
  stageShape: StageShape;
  onChangeStageShape: (shape: StageShape) => void;
  goldMode: boolean;
  onChangeGoldMode: (gold: boolean) => void;
  glowFx: boolean;
  onToggleGlowFx: () => void;
  customSvgName: string | null;
  onClearCustomSvg: () => void;
  onTriggerSvgImport: () => void;
  speed: number;
  onChangeSpeed: (speed: number) => void;
  paused: boolean;
  onTogglePaused: () => void;
  onCycleBackdrop: () => void;
  /** Manual loading progress override [0..100] or null when in automatic playback */
  manualLoadProgress: number | null;
  /** Live intro loader percentage [0..100] reported by the stage */
  liveLoadPercent: number;
  onChangeManualLoadProgress: (value: number) => void;
  onResetAutoLoad: () => void;
}

const LOOP_OPTIONS: Array<{ id: LoopPreset; label: string }> = [
  { id: 'halo-draw', label: 'Halo tekenen' },
  { id: 'subtle-3d', label: 'Subtiel 3D' },
  { id: 'orbit', label: 'Orbit' },
  { id: 'light-sweep', label: 'Lichtveeg' },
  { id: 'pendulum', label: 'Pendel' },
  { id: 'levitation', label: 'Zwevend' },
  { id: 'ascii', label: 'ASCII' },
];

const SHAPE_OPTIONS: Array<{ id: StageShape; label: string }> = [
  { id: 'circle', label: 'Rondje' },
  { id: 'full', label: 'Volledig' },
];

export function StudioControlDock({
  backdrop,
  chromeOpacity,
  collapsed,
  fullscreenView,
  onToggleCollapsed,
  onToggleFullscreen,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFocusHalo,
  loopPreset,
  onChangeLoopPreset,
  stageShape,
  onChangeStageShape,
  goldMode,
  onChangeGoldMode,
  glowFx,
  onToggleGlowFx,
  customSvgName,
  onClearCustomSvg,
  onTriggerSvgImport,
  speed,
  onChangeSpeed,
  paused,
  onTogglePaused,
  onCycleBackdrop,
  manualLoadProgress,
  liveLoadPercent,
  onChangeManualLoadProgress,
  onResetAutoLoad,
}: StudioControlDockProps) {
  const isLight = backdrop === 'gallery';

  const surfaceCls = isLight
    ? 'bg-[#FFFFFF]/96 text-[#111215] border-black/10 shadow-[0_14px_38px_rgba(17,18,21,0.08)]'
    : 'bg-[#101116]/96 text-[#F4F2ED] border-white/10 shadow-[0_18px_48px_rgba(0,0,0,0.55)]';

  const segmentTrackCls = isLight ? 'bg-black/[0.045]' : 'bg-white/[0.055]';
  const activeSegCls = isLight
    ? 'bg-[#111215] text-[#F4F2ED]'
    : 'bg-[#F4F2ED] text-[#070709]';
  const inactiveSegCls = isLight
    ? 'text-[#111215]/70 hover:text-[#111215]'
    : 'text-[#F4F2ED]/70 hover:text-[#F4F2ED]';
  const dividerCls = isLight ? 'bg-black/10' : 'bg-white/10';
  const mutedLabelCls = isLight ? 'text-[#111215]/55' : 'text-[#F4F2ED]/55';

  const displayedLoad =
    manualLoadProgress !== null ? manualLoadProgress : liveLoadPercent;
  const isManualScrub = manualLoadProgress !== null;
  const zoomPercent = Math.round(zoom * 100);

  if (fullscreenView) {
    return null;
  }

  return (
    <aside
      aria-label="Animatie instellingen"
      style={{
        opacity: chromeOpacity,
        transform: collapsed
          ? 'translate3d(-50%, calc(100% + 16px), 0)'
          : 'translate3d(-50%, 0, 0)',
      }}
      className="fixed bottom-3 sm:bottom-4 left-1/2 z-20 w-[94vw] lg:w-fit max-w-[min(1240px,96vw)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
    >
      {/* Top-edge Cinema Mode Toggle */}
      <div className="mb-1.5 flex justify-center">
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          style={{
            transform: collapsed
              ? 'translate3d(0, -52px, 0)'
              : 'translate3d(0, 0, 0)',
          }}
          className={`cursor-pointer inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-medium whitespace-nowrap transition-all duration-200 focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${surfaceCls}`}
        >
          {collapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Toon paneel</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Verberg paneel</span>
            </>
          )}
        </button>
      </div>

      {/* Unified Two-Tier Control Dock (No backdrop-blur over WebGL) */}
      <div className={`rounded-2xl border p-3 sm:px-4 sm:py-3 ${surfaceCls}`}>
        <div className="flex flex-col gap-2.5">
          {/* Tier 1: Curated Scenes (6 presets) + Interactive Load Progress Scrubbing (0%–100%) */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end lg:justify-between lg:gap-5">
            {/* Group 1: 6 Motion Scenes */}
            <div className="flex flex-col gap-1">
              <span className={`text-[11px] font-medium ${mutedLabelCls}`}>
                Scène
              </span>
              <div
                role="group"
                aria-label="Animatiescène"
                className={`flex flex-wrap lg:flex-nowrap items-center gap-0.5 rounded-lg p-1 ${segmentTrackCls}`}
              >
                {LOOP_OPTIONS.map((opt) => {
                  const active = loopPreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeLoopPreset(opt.id)}
                      className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
                        active ? activeSegCls : inactiveSegCls
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`hidden lg:block h-9 w-px shrink-0 ${dividerCls}`} />

            {/* Group 2: Manual Percentage Load / Intro Progress Scrubbing with Continuous Easing */}
            <div className="flex flex-col gap-1 lg:min-w-[235px]">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="load-progress-slider"
                  className={`text-[11px] font-medium ${mutedLabelCls}`}
                >
                  Laadvoortgang (Intro)
                </label>
                <div className="flex items-center gap-2">
                  <span
                    data-testid="load-progress-readout"
                    className="font-[family-name:var(--font-mono)] text-[11px] tabular-nums font-medium text-[#D8AE3B]"
                  >
                    {Math.round(displayedLoad)}%
                  </span>
                  {isManualScrub && (
                    <button
                      type="button"
                      onClick={onResetAutoLoad}
                      aria-label="Herstel automatische intro"
                      className={`cursor-pointer inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${segmentTrackCls} ${inactiveSegCls}`}
                    >
                      <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>Auto</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 h-8">
                <input
                  id="load-progress-slider"
                  type="range"
                  aria-label="Laadvoortgang percentage"
                  min={0}
                  max={100}
                  step={0.5}
                  value={displayedLoad}
                  onChange={(e) =>
                    onChangeManualLoadProgress(parseFloat(e.target.value))
                  }
                  className="studio-slider w-full"
                />
              </div>
            </div>
          </div>

          {/* Subtle Hairline Separator */}
          <div className={`h-px w-full ${dividerCls}`} />

          {/* Tier 2: Stage Shape, Glow FX, Vector Source, Playback & Speed */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3.5">
              {/* Background Shape */}
              <div className="flex items-center gap-2">
                <span className={`text-[11px] font-medium ${mutedLabelCls}`}>
                  Vorm
                </span>
                <div
                  role="group"
                  aria-label="Achtergrond vorm"
                  className={`inline-flex items-center gap-0.5 rounded-lg p-0.5 ${segmentTrackCls}`}
                >
                  {SHAPE_OPTIONS.map((opt) => {
                    const active = stageShape === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeStageShape(opt.id)}
                        className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
                          active ? activeSegCls : inactiveSegCls
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color Style: Normaal (originele logo kleuren) vs Goud */}
              <div className="flex items-center gap-2">
                <span className={`text-[11px] font-medium ${mutedLabelCls}`}>
                  Kleur
                </span>
                <div
                  role="group"
                  aria-label="Kleurstijl"
                  className={`inline-flex items-center gap-0.5 rounded-lg p-0.5 ${segmentTrackCls}`}
                >
                  <button
                    type="button"
                    aria-pressed={!goldMode}
                    onClick={() => onChangeGoldMode(false)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
                      !goldMode ? activeSegCls : inactiveSegCls
                    }`}
                  >
                    Normaal
                  </button>
                  <button
                    type="button"
                    aria-pressed={goldMode}
                    onClick={() => onChangeGoldMode(true)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
                      goldMode
                        ? 'bg-[#D8AE3B] text-[#0A0906]'
                        : inactiveSegCls
                    }`}
                  >
                    Goud
                  </button>
                </div>
              </div>

              {/* Glow FX */}
              <div className="flex items-center gap-2">
                <span className={`text-[11px] font-medium ${mutedLabelCls}`}>
                  Glow FX
                </span>
                <button
                  type="button"
                  aria-pressed={glowFx}
                  onClick={onToggleGlowFx}
                  className={`cursor-pointer inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
                    glowFx
                      ? goldMode
                        ? 'bg-[#D8AE3B] text-[#0A0906]'
                        : activeSegCls
                      : `${segmentTrackCls} ${inactiveSegCls}`
                  }`}
                >
                  {glowFx ? 'Aan' : 'Uit'}
                </button>
              </div>

              {/* Vector Source */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onTriggerSvgImport}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium max-w-[165px] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${segmentTrackCls} ${inactiveSegCls}`}
                  title={customSvgName ?? 'Importeer jouw .svg of .png bestand'}
                >
                  <Upload
                    className="h-3.5 w-3.5 shrink-0 text-[#D8AE3B]"
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {customSvgName ?? 'Importeer SVG'}
                  </span>
                </button>
                {customSvgName && (
                  <button
                    type="button"
                    onClick={onClearCustomSvg}
                    aria-label="Herstel standaard VLV logo"
                    className={`cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${segmentTrackCls} ${inactiveSegCls}`}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Zoom, Halo Focus, Playback & Fullscreen */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              {/* Zoom Cluster */}
              <div
                role="group"
                aria-label="Zoom bediening"
                className={`inline-flex items-center gap-0.5 rounded-lg p-0.5 ${segmentTrackCls}`}
              >
                <button
                  type="button"
                  onClick={onZoomOut}
                  aria-label="Uitzoomen"
                  title="Uitzoomen (-)"
                  className={`cursor-pointer inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${inactiveSegCls}`}
                >
                  <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onResetZoom}
                  title="Reset zoom en positie (0)"
                  data-testid="dock-zoom-readout"
                  className={`cursor-pointer rounded-md px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[11px] tabular-nums font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${
                    Math.abs(zoom - 1) > 0.03 ? 'text-[#D8AE3B]' : inactiveSegCls
                  }`}
                >
                  {zoomPercent}%
                </button>
                <button
                  type="button"
                  onClick={onZoomIn}
                  aria-label="Inzoomen"
                  title="Inzoomen (+)"
                  className={`cursor-pointer inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${inactiveSegCls}`}
                >
                  <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={onFocusHalo}
                title="Zoom rechtstreeks in op de 3D halo"
                className={`cursor-pointer inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${segmentTrackCls} ${inactiveSegCls}`}
              >
                <Crosshair
                  className="h-3.5 w-3.5 text-[#D8AE3B]"
                  aria-hidden="true"
                />
                <span>Halo</span>
              </button>

              <button
                type="button"
                onClick={onTogglePaused}
                aria-label={paused ? 'Hervat animatie' : 'Pauzeer animatie'}
                className={`cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${segmentTrackCls} ${inactiveSegCls}`}
              >
                {paused ? (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              <span className={`text-[11px] font-medium ${mutedLabelCls}`}>
                Tempo
              </span>
              <label className="sr-only" htmlFor="speed-slider">
                Animatiesnelheid
              </label>
              <input
                id="speed-slider"
                type="range"
                min={0.4}
                max={2.0}
                step={0.1}
                value={speed}
                onChange={(e) => onChangeSpeed(parseFloat(e.target.value))}
                className="studio-slider w-16 sm:w-20"
              />
              <span className="font-[family-name:var(--font-mono)] text-[11px] tabular-nums opacity-80 w-7 text-right">
                {speed.toFixed(1)}×
              </span>

              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-label="Volledig scherm openen"
                title="Volledig scherm (F)"
                className={`cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] ${segmentTrackCls} ${inactiveSegCls}`}
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onCycleBackdrop}
                className={`md:hidden cursor-pointer rounded-lg px-2 py-1 text-xs font-medium whitespace-nowrap ${segmentTrackCls} ${inactiveSegCls}`}
              >
                Sfeer
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
