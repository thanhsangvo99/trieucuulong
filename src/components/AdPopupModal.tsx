import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { buildAdIframeSrcDoc } from '../utils/adSnippet';

interface AdPopupModalProps {
  scriptSnippet: string;
  autoCloseSeconds?: number;
  onClose: () => void;
}

export const AdPopupModal: React.FC<AdPopupModalProps> = ({
  scriptSnippet,
  autoCloseSeconds = 5,
  onClose,
}) => {
  const safeSeconds = Math.max(1, Math.round(autoCloseSeconds));
  const [secondsLeft, setSecondsLeft] = useState<number>(safeSeconds);

  useEffect(() => {
    setSecondsLeft(safeSeconds);
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const autoCloseTimer = window.setTimeout(() => {
      onClose();
    }, safeSeconds * 1000);

    return () => {
      window.clearInterval(interval);
      window.clearTimeout(autoCloseTimer);
    };
  }, [safeSeconds, onClose]);

  const srcDoc = useMemo(() => buildAdIframeSrcDoc(scriptSnippet), [scriptSnippet]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quảng cáo tài trợ"
      data-testid="ad-popup-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#081829]/60 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-[420px] bg-white border border-[#DCE4EC] rounded-xl shadow-xl overflow-hidden">
        <div className="px-4 py-2.5 bg-[#F6F8FA] border-b border-[#DCE4EC] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Quảng cáo
            </span>
            <span
              data-testid="ad-popup-countdown"
              className="text-xs font-mono tabular-nums font-semibold text-[#0369A1]"
            >
              Tự đóng sau {secondsLeft}s
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-testid="ad-popup-close"
            aria-label="Đóng quảng cáo"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-[#0C2340] hover:bg-slate-200/60 rounded-md transition-colors"
          >
            <span>Đóng</span>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Sandboxed iframe isolates third-party ad network scripts from app storage & DOM */}
        <div className="bg-[#F8FAFC] p-2">
          <iframe
            title="Nội dung quảng cáo"
            data-testid="ad-popup-iframe"
            srcDoc={srcDoc}
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
            referrerPolicy="no-referrer-when-downgrade"
            className="w-full h-[280px] sm:h-[300px] border-0 rounded-lg bg-[#F8FAFC]"
          />
        </div>
      </div>
    </div>
  );
};
