import type { StageBackdrop } from '../motion/choreography';

interface StudioHeaderProps {
  backdrop: StageBackdrop;
  chromeOpacity: number;
  fullscreenView: boolean;
  onImportSvg: () => void;
  onReplayIntro: () => void;
  onCycleBackdrop: () => void;
  onToggleFullscreen: () => void;
  onOpenExport: () => void;
}

const BACKDROP_LABEL: Record<StageBackdrop, string> = {
  obsidian: 'Obsidiaan',
  'warm-dark': 'Warm Goud',
  gallery: 'Galerie Wit',
};

export function StudioHeader({
  backdrop,
  chromeOpacity,
  fullscreenView,
  onImportSvg,
  onReplayIntro,
  onCycleBackdrop,
  onToggleFullscreen,
  onOpenExport,
}: StudioHeaderProps) {
  const isLight = backdrop === 'gallery';

  return (
    <header
      style={{
        opacity: fullscreenView ? 0 : chromeOpacity,
        transform: fullscreenView
          ? 'translate3d(0, -100%, 0)'
          : 'translate3d(0, 0, 0)',
      }}
      aria-hidden={fullscreenView}
      className={`fixed top-0 left-0 right-0 z-20 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        fullscreenView ? 'pointer-events-none' : ''
      } ${
        isLight
          ? 'text-[#111215] border-b border-black/8 bg-[#F2F0EB]/94'
          : 'text-[#F4F2ED] border-b border-white/8 bg-[#070709]/90'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 sm:gap-8 px-4 sm:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <span className="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          VLV Motion
        </span>

        {/* Zone 2: Clean single-line text navigation actions */}
        <nav
          aria-label="Studio navigatie"
          className="flex items-center gap-3.5 sm:gap-7 text-[13px] sm:text-sm font-medium"
        >
          <button
            type="button"
            onClick={onImportSvg}
            className={`cursor-pointer whitespace-nowrap shrink-0 py-1 border-b border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] focus-visible:outline-offset-4 ${
              isLight
                ? 'text-[#111215]/75 hover:text-[#111215] hover:border-[#111215]/40'
                : 'text-[#F4F2ED]/75 hover:text-[#F4F2ED] hover:border-[#F4F2ED]/40'
            }`}
          >
            <span className="sm:hidden">SVG</span>
            <span className="hidden sm:inline">Importeer SVG</span>
          </button>

          <button
            type="button"
            onClick={onReplayIntro}
            className={`cursor-pointer whitespace-nowrap shrink-0 py-1 border-b border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] focus-visible:outline-offset-4 ${
              isLight
                ? 'text-[#111215]/75 hover:text-[#111215] hover:border-[#111215]/40'
                : 'text-[#F4F2ED]/75 hover:text-[#F4F2ED] hover:border-[#F4F2ED]/40'
            }`}
          >
            <span className="sm:hidden">Intro</span>
            <span className="hidden sm:inline">Intro afspelen</span>
          </button>

          <button
            type="button"
            onClick={onCycleBackdrop}
            className={`hidden md:inline-block cursor-pointer whitespace-nowrap shrink-0 py-1 border-b border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] focus-visible:outline-offset-4 ${
              isLight
                ? 'text-[#111215]/75 hover:text-[#111215] hover:border-[#111215]/40'
                : 'text-[#F4F2ED]/75 hover:text-[#F4F2ED] hover:border-[#F4F2ED]/40'
            }`}
          >
            Sfeer: {BACKDROP_LABEL[backdrop]}
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title="Volledig scherm en inzoomen (F)"
            className={`cursor-pointer whitespace-nowrap shrink-0 py-1 border-b border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] focus-visible:outline-offset-4 ${
              isLight
                ? 'text-[#111215]/75 hover:text-[#111215] hover:border-[#111215]/40'
                : 'text-[#F4F2ED]/75 hover:text-[#F4F2ED] hover:border-[#F4F2ED]/40'
            }`}
          >
            <span className="sm:hidden">Volledig</span>
            <span className="hidden sm:inline">Volledig scherm</span>
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenExport}
            className={`cursor-pointer whitespace-nowrap shrink-0 rounded-lg px-3 sm:px-4 py-2 text-xs sm:text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B] focus-visible:outline-offset-2 ${
              isLight
                ? 'bg-[#111215] text-[#F4F2ED] hover:bg-[#272930]'
                : 'bg-[#F4F2ED] text-[#070709] hover:bg-white'
            }`}
          >
            <span className="sm:hidden">Exporteer</span>
            <span className="hidden sm:inline">Exporteer code</span>
          </button>
        </div>
      </div>
    </header>
  );
}
