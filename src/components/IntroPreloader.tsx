import type { IntroTimelineState, StageBackdrop } from '../motion/choreography';

interface IntroPreloaderProps {
  intro: IntroTimelineState;
  backdrop: StageBackdrop;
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
  hidden = false,
}: IntroPreloaderProps) {
  if (hidden || intro.isSettled || intro.veilOpacity <= 0.005) {
    return null;
  }

  const isLight = backdrop === 'gallery';
  const paddedPercent = String(intro.loaderPercent).padStart(2, '0');

  return (
    <div
      data-testid="intro-preloader"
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
