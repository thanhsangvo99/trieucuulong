import React, { useMemo } from 'react';
import { buildAdIframeSrcDoc } from '../utils/adSnippet';

interface AdBannerSlotProps {
  scriptSnippet: string;
}

export const AdBannerSlot: React.FC<AdBannerSlotProps> = ({ scriptSnippet }) => {
  const trimmed = scriptSnippet.trim();
  const srcDoc = useMemo(() => buildAdIframeSrcDoc(trimmed), [trimmed]);

  if (!trimmed) return null;

  return (
    <section
      aria-label="Quảng cáo banner"
      data-testid="ad-banner-slot"
      className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
    >
      <div className="px-4 py-1.5 bg-[#F6F8FA] border-b border-[#DCE4EC] flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Quảng cáo
        </span>
      </div>
      <div className="p-3 sm:p-4 flex items-center justify-center bg-[#F8FAFC]">
        <iframe
          title="Banner quảng cáo"
          data-testid="ad-banner-iframe"
          srcDoc={srcDoc}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
          referrerPolicy="no-referrer-when-downgrade"
          className="w-full max-w-[728px] h-[260px] border-0 rounded-lg bg-[#F8FAFC]"
        />
      </div>
    </section>
  );
};
