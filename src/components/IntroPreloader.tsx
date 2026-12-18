import { formatAsciiLoaderLine } from '../ascii/asciiEngine';
import type { IntroTimelineState, StageBackdrop } from '../motion/choreography';

interface IntroPreloaderProps {
  intro: IntroTimelineState;
  backdrop: StageBackdrop;
  /** Render authentic real-ASCII loader bar & spinner when ASCII Variation is active */
  asciiMode?: boolean;
  /** Suppress the floating hairline while the user manually scrubs the dock slider */
  hidden?: boolean;
}

/**
 * Non-blocking, cinema-minimal hairline reveal progress whisper at the bottom edge
 * so the 3D golden circle draw-on, VLV A emergence, and halo ignition remain 100%
 * visible on canvas from frame 0 (zero opaque black curtain covering the reveal!).
 */
export function IntroPreloader({
  intro,
  backdrop,
  asciiMode = false,
  hidden = false,
}: IntroPreloaderProps) {
  if (hidden || intro.isSettled || intro.veilOpacity <= 0.005) {
    return null;
  }

  const isLight = backdrop === 'gallery';
  const paddedPercent = String(intro.loaderPercent).padStart(2, '0');

  if (asciiMode) {
    // Exit cleanly as the bottom dock fades in (zero overlap during 78%..100% handoff!)
    const asciiLoaderOpacity = Math.max(
      0,
      Math.min(1, intro.veilOpacity * (1 - intro.chromeOpacity * 1.25))
    );
    if (asciiLoaderOpacity <= 0.01) {
      return null;
    }

    const asciiLoader = formatAsciiLoaderLine(
      intro.loaderPercent,
      intro.progress * 2.8,
      24
    );

    return (
      <div
        data-testid="intro-preloader"
        data-loader-mode="ascii"
        aria-live="polite"
        style={{
          opacity: asciiLoaderOpacity,
          transform: `translate3d(0, ${intro.veilTranslateY}px, 0)`,
        }}
        className={`fixed inset-x-0 bottom-10 sm:bottom-12 z-30 flex justify-center pointer-events-none px-4 ${
          isLight ? 'text-[#111215]' : 'text-[#F4F2ED]'
        }`}
      >
        <div className="flex flex-col items-center gap-1.5 font-[family-name:var(--font-mono)] text-xs">
          <div className="flex items-center gap-2 text-[11px] opacity-75">
            <span>VLV</span>
            <span aria-hidden="true">·</span>
            <span>ASCII Loader</span>
          </div>
          <div className="flex items-center gap-2 whitespace-pre tabular-nums">
            <span className={isLight ? 'text-[#996C08] font-semibold' : 'text-[#E6BA3C] font-semibold'}>
              {asciiLoader.spinner}
            </span>
            <span className={isLight ? 'text-[#141519]' : 'text-[#F2F0EB]'}>
              {asciiLoader.bar}
            </span>
            <span className={isLight ? 'text-[#996C08] font-semibold' : 'text-[#E6BA3C] font-semibold'}>
              {asciiLoader.percentText}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="intro-preloader"
      data-loader-mode="3d"
      aria-live="polite"
      style={{
        opacity: intro.veilOpacity,
        transform: `translate3d(0, ${intro.veilTranslateY}px, 0)`,
      }}
      className={`fixed inset-x-0 bottom-10 sm:bottom-12 z-30 flex justify-center pointer-events-none px-8 ${
        isLight ? 'text-[#111215]' : 'text-[#F4F2ED]'
      }`}
    >
      <div className="flex w-full max-w-xs flex-col gap-2">
        <div className="flex items-center justify-between text-[11px] tracking-[0.22em] uppercase opacity-70">
          <span className="font-[family-name:var(--font-display)] font-medium">
            VLV
          </span>
          <span className="font-[family-name:var(--font-mono)] tabular-nums">
            {paddedPercent}%
          </span>
        </div>

        <div
          className={`h-px w-full overflow-hidden ${
            isLight ? 'bg-black/14' : 'bg-white/14'
          }`}
        >
          <div
            style={{
              transform: `scaleX(${Math.max(0.02, intro.loaderPercent / 100)})`,
              transformOrigin: 'left center',
            }}
            className="h-full w-full bg-gradient-to-r from-[#C89B2D] via-[#F2D37A] to-[#D8AE3B]"
          />
        </div>
      </div>
    </div>
  );
}
