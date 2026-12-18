import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';

interface AppInstallBannerProps {
  onOpenGuide: () => void;
  isInstalled: boolean;
}

const DISMISS_SESSION_KEY = 'trieu_cuu_long_install_banner_dismissed_v1';

export const AppInstallBanner: React.FC<AppInstallBannerProps> = ({
  onOpenGuide,
  isInstalled,
}) => {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(DISMISS_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [iconFailed, setIconFailed] = useState(false);

  if (isInstalled || dismissed) {
    return null;
  }

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_SESSION_KEY, '1');
    } catch {
      // ignore storage failure
    }
  };

  return (
    <div
      role="region"
      aria-label="Banner cài đặt ứng dụng Triều Cửu Long"
      data-testid="app-install-banner"
      className="bg-[#0C2340] text-white border-b border-[#1E3A5F]"
    >
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2.5 sm:gap-4">
        <button
          type="button"
          onClick={onOpenGuide}
          data-testid="app-install-banner-trigger"
          className="flex-1 min-w-0 flex items-center gap-2.5 sm:gap-3 text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] rounded-lg"
        >
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#0369A1] border border-white/15 flex items-center justify-center shrink-0 overflow-hidden">
            {!iconFailed ? (
              <img
                src="/pwa-192x192.png"
                alt="Biểu tượng ứng dụng Triều Cửu Long"
                referrerPolicy="no-referrer"
                onError={() => setIconFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <Smartphone className="w-5 h-5 text-white" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="text-xs sm:text-sm font-semibold text-white truncate group-hover:text-[#BAE6FD] transition-colors">
              Cài đặt ứng dụng Triều Cửu Long lên điện thoại
            </div>
            <p className="text-[11px] sm:text-xs text-slate-300 truncate">
              Mở nhanh 1 chạm · Có hướng dẫn bằng ảnh &amp; video cho Android và iOS
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenGuide}
            data-testid="app-install-banner-cta"
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 sm:px-4 py-1.5 text-xs font-semibold text-[#0C2340] bg-[#38BDF8] hover:bg-[#7DD3FC] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Cài đặt</span>
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            data-testid="app-install-banner-close"
            aria-label="Đóng banner cài đặt ứng dụng"
            className="inline-flex items-center justify-center min-w-[36px] min-h-[38px] rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
