import { useEffect, useState } from 'react';
import { Check, Copy, Download, Terminal, Upload, X } from 'lucide-react';
import type {
  LoopPreset,
  StageBackdrop,
  StageShape,
} from '../motion/choreography';
import type { StageMetrics } from '../three/stageScene';
import { buildWebEmbedSnippet } from '../utils/exportSnippet';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  logoName: string;
  customSvgText: string | null;
  loopPreset: LoopPreset;
  stageShape: StageShape;
  backdrop: StageBackdrop;
  goldMode?: boolean;
  glowFx: boolean;
  speed: number;
  metrics: StageMetrics;
  getAsciiSnapshot?: () => string;
  onImportSvg: () => void;
  onDownloadPng: () => void;
}

export function ExportModal({
  open,
  onClose,
  logoName,
  customSvgText,
  loopPreset,
  stageShape,
  backdrop,
  goldMode = false,
  glowFx,
  speed,
  metrics,
  getAsciiSnapshot,
  onImportSvg,
  onDownloadPng,
}: ExportModalProps) {
  const [copied, setCopied] = useState(false);
  const [copiedAscii, setCopiedAscii] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isAscii = loopPreset === 'ascii';

  const snippet = buildWebEmbedSnippet({
    logoName,
    loopPreset,
    stageShape,
    backdrop,
    goldMode,
    glowFx,
    speed,
    customSvgText,
  });

  const copyText = async (text: string, onSuccess: () => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onSuccess();
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      onSuccess();
    }
  };

  const handleCopy = () => {
    void copyText(snippet, () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };

  const handleCopyAsciiFrame = () => {
    const raw = getAsciiSnapshot?.() ?? '';
    if (!raw) return;
    void copyText(raw, () => {
      setCopiedAscii(true);
      window.setTimeout(() => setCopiedAscii(false), 2000);
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/72 p-4 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#101116] text-[#F4F2ED] shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h2
              id="export-modal-title"
              className="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight"
            >
              {isAscii ? 'Exporteer ASCII animatie & loader' : 'Exporteer VLV animatie'}
            </h2>
            <p className="mt-0.5 text-xs text-[#F4F2ED]/60">
              {logoName} · {stageShape === 'circle' ? 'Rondje' : 'Volledig'} ·{' '}
              {glowFx ? 'Glow FX aan' : 'Glow FX uit'} ·{' '}
              {isAscii ? (
                <span className="font-[family-name:var(--font-mono)] tabular-nums">
                  76×41 ASCII
                </span>
              ) : (
                <>
                  <span className="font-[family-name:var(--font-mono)] tabular-nums">
                    {metrics.triangles.toLocaleString('nl-NL')}
                  </span>{' '}
                  vlakken
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Sluit exportvenster"
            className="cursor-pointer inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F4F2ED]/70 hover:bg-white/8 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Code Preview */}
        <div className="flex-1 overflow-auto p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F4F2ED]/70">
            <span>
              {isAscii
                ? 'Zelfstandige React ASCII loader & animatie zonder WebGL-afhankelijkheid.'
                : customSvgText
                  ? 'Jouw geïmporteerde SVG is direct ingebed in de exportcode.'
                  : 'Importeer optioneel jouw .svg bestand om het direct in de code in te bedden.'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isAscii ? (
                <button
                  type="button"
                  onClick={handleCopyAsciiFrame}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-[#D8AE3B]/45 px-3 py-1.5 text-xs font-medium text-[#F5D678] hover:bg-[#D8AE3B]/15 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B]"
                >
                  {copiedAscii ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>ASCII gekopieerd</span>
                    </>
                  ) : (
                    <>
                      <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Kopieer ASCII tekst</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onImportSvg}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-[#D8AE3B]/45 px-3 py-1.5 text-xs font-medium text-[#F5D678] hover:bg-[#D8AE3B]/15 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{customSvgText ? 'Andere SVG / PNG' : 'Importeer SVG / PNG'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onDownloadPng}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-[#F4F2ED] hover:bg-white/8 transition-colors focus-visible:outline-2 focus-visible:outline-[#D8AE3B]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>PNG transparant</span>
              </button>
            </div>
          </div>

          <pre className="overflow-x-auto rounded-xl border border-white/8 bg-[#070709] p-4 font-[family-name:var(--font-mono)] text-xs leading-relaxed text-[#E4E4E7]">
            <code>{snippet}</code>
          </pre>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between border-t border-white/10 px-6 py-4">
          <span className="text-xs text-[#F4F2ED]/55">
            {isAscii
              ? 'Inclusief geanimeerde ASCII cirkel, tekenende halo, ASCII loader & reduced-motion'
              : 'Inclusief tekenende 3D halo, Glow FX en prefers-reduced-motion'}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg px-4 py-2 text-xs font-medium text-[#F4F2ED]/75 hover:text-white transition-colors"
            >
              Sluiten
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-[#D8AE3B] px-4 py-2 text-xs font-semibold text-[#0A0906] hover:bg-[#e5bc4b] transition-colors focus-visible:outline-2 focus-visible:outline-white"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Gekopieerd</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kopieer code</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
