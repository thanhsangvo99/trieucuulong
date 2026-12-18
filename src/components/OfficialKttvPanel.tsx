import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { KttvOfficeId, TideStation } from '../data/stations';
import { HeightUnit, formatHeight, formatHeightValueOnly } from '../utils/tideEngine';
import type { KttvStationResponse } from '../server/kttvParser';

interface OfficialKttvPanelProps {
  station: TideStation;
  unit: HeightUnit;
  selectedOfficeId: KttvOfficeId | 'all';
  onFilterByOffice: (officeId: KttvOfficeId | 'all') => void;
}

const OBS_W = 860;
const OBS_H = 240;
const OBS_PAD = { top: 24, right: 32, bottom: 38, left: 54 };
const OBS_PLOT_W = OBS_W - OBS_PAD.left - OBS_PAD.right;
const OBS_PLOT_H = OBS_H - OBS_PAD.top - OBS_PAD.bottom;

function isSafeOfficialUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return url.startsWith('https://kttv.gov.vn/') || url.startsWith('https://kttv-nb.org.vn/');
}

function formatFetchedTimeVn(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    }).format(d);
  } catch {
    return '';
  }
}

const SCROLL_STORAGE_KEY = 'trieu-cuu-long:scroll-y:v1';

export const OfficialKttvPanel: React.FC<OfficialKttvPanelProps> = ({
  station,
  unit,
}) => {
  const [liveData, setLiveData] = useState<KttvStationResponse | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pendingRestoreYRef = useRef<number | null>(null);

  // Remember scroll position across page reload
  useEffect(() => {
    let rafId = 0;
    const cancelPendingRestore = () => {
      pendingRestoreYRef.current = null;
    };

    const persistScroll = () => {
      if (pendingRestoreYRef.current !== null) return;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        try {
          window.sessionStorage.setItem(SCROLL_STORAGE_KEY, String(Math.round(window.scrollY)));
        } catch {
          // Ignore storage errors
        }
      });
    };

    const flushScrollNow = () => {
      if (pendingRestoreYRef.current !== null) return;
      try {
        window.sessionStorage.setItem(SCROLL_STORAGE_KEY, String(Math.round(window.scrollY)));
      } catch {
        // Ignore storage errors
      }
    };

    const navEntries =
      typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
        ? (performance.getEntriesByType('navigation') as PerformanceNavigationTiming[])
        : [];
    const isReload = navEntries[0]?.type === 'reload';

    if (isReload) {
      try {
        const savedY = Number(window.sessionStorage.getItem(SCROLL_STORAGE_KEY));
        if (Number.isFinite(savedY) && savedY > 0) {
          pendingRestoreYRef.current = savedY;
          window.requestAnimationFrame(() => {
            if (pendingRestoreYRef.current !== null) {
              window.scrollTo({ top: pendingRestoreYRef.current, behavior: 'instant' as ScrollBehavior });
              pendingRestoreYRef.current = null;
            }
          });
        }
      } catch {
        // Ignore storage errors
      }
    }

    window.addEventListener('wheel', cancelPendingRestore, { passive: true });
    window.addEventListener('touchstart', cancelPendingRestore, { passive: true });
    window.addEventListener('keydown', cancelPendingRestore, { passive: true });
    window.addEventListener('scroll', persistScroll, { passive: true });
    window.addEventListener('beforeunload', flushScrollNow);
    window.addEventListener('pagehide', flushScrollNow);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('wheel', cancelPendingRestore);
      window.removeEventListener('touchstart', cancelPendingRestore);
      window.removeEventListener('keydown', cancelPendingRestore);
      window.removeEventListener('scroll', persistScroll);
      window.removeEventListener('beforeunload', flushScrollNow);
      window.removeEventListener('pagehide', flushScrollNow);
    };
  }, []);

  const fetchStationLive = useCallback(
    async (forceRefresh = false) => {
      if (!station.kttvCode) {
        setLiveData(null);
        setLiveError(null);
        setLiveLoading(false);
        return;
      }

      setLiveLoading(true);
      setLiveError(null);
      try {
        const qs = forceRefresh ? '?refresh=1' : '';
        const res = await fetch(`/api/kttv/station/${encodeURIComponent(station.kttvCode)}${qs}`);
        if (!res.ok) {
          throw new Error('Không thể tải số liệu thực đo từ cổng KTTV Quốc gia.');
        }
        const json = (await res.json()) as KttvStationResponse;
        setLiveData(json);
      } catch (err) {
        setLiveError(
          err instanceof Error
            ? err.message
            : 'Không thể kết nối máy chủ kttv.gov.vn lúc này.'
        );
      } finally {
        setLiveLoading(false);
      }
    },
    [station.kttvCode]
  );

  useEffect(() => {
    setHoverIdx(null);
    void fetchStationLive(false);
  }, [fetchStationLive]);

  const datumOffset = station.chartDatumOffset ?? 0;

  const points = useMemo(() => {
    if (!liveData?.points) return [];
    return liveData.points.map((p) => {
      const convertedMeters = Math.max(0, Math.round((p.heightMeters + datumOffset) * 100) / 100);
      return {
        ...p,
        heightMeters: convertedMeters,
        heightCm: Math.round(convertedMeters * 100),
      };
    });
  }, [liveData, datumOffset]);

  const convertedLatest = points.length > 0 ? points[points.length - 1] : null;
  const convertedMax = points.length > 0 ? Math.max(...points.map((p) => p.heightMeters)) : 0;
  const convertedMin = points.length > 0 ? Math.min(...points.map((p) => p.heightMeters)) : 0;

  const { yMin, yMax, yTicks } = useMemo(() => {
    if (points.length === 0) {
      return { yMin: 0, yMax: 2, yTicks: [0, 0.5, 1, 1.5, 2] };
    }
    let minVal = Infinity;
    let maxVal = 0;
    for (const p of points) {
      if (p.heightMeters < minVal) minVal = p.heightMeters;
      if (p.heightMeters > maxVal) maxVal = p.heightMeters;
    }
    if (!Number.isFinite(minVal)) minVal = 0;
    const span = Math.max(0.5, maxVal - minVal);
    // Strictly non-negative lower bound so negative numbers never appear on Y-axis
    const lo = Math.max(0, Math.floor((minVal - span * 0.15) * 4) / 4);
    const hi = Math.max(lo + 0.5, Math.ceil((maxVal + span * 0.15) * 4) / 4);
    const rawStep = (hi - lo) / 4;
    const step = rawStep <= 0.25 ? 0.25 : rawStep <= 0.5 ? 0.5 : 1.0;
    const ticks: number[] = [];
    for (let v = Math.max(0, Math.ceil(lo / step) * step); v <= hi + 0.001; v += step) {
      const rounded = Math.round(v * 100) / 100;
      if (rounded >= 0) ticks.push(rounded);
    }
    return { yMin: lo, yMax: hi, yTicks: ticks };
  }, [points]);

  const toX = (idx: number) => {
    if (points.length <= 1) return OBS_PAD.left;
    return OBS_PAD.left + (idx / (points.length - 1)) * OBS_PLOT_W;
  };
  const toY = (h: number) => {
    const safeH = Math.max(0, h);
    return OBS_PAD.top + OBS_PLOT_H - ((safeH - yMin) / Math.max(0.01, yMax - yMin)) * OBS_PLOT_H;
  };

  const polylineStr = useMemo(
    () => points.map((p, i) => `${toX(i).toFixed(1)},${toY(p.heightMeters).toFixed(1)}`).join(' '),
    [points, yMin, yMax]
  );

  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    const coords = points.map((p, i) => `${toX(i).toFixed(1)} ${toY(p.heightMeters).toFixed(1)}`);
    const lastX = toX(points.length - 1).toFixed(1);
    const firstX = toX(0).toFixed(1);
    const baseY = (OBS_PAD.top + OBS_PLOT_H).toFixed(1);
    return `M ${coords[0]} L ${coords.slice(1).join(' L ')} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  }, [points, yMin, yMax]);

  const xTickIndices = useMemo(() => {
    if (points.length === 0) return [];
    const targetCount = Math.min(6, points.length);
    if (targetCount <= 1) return [0];
    const indices: number[] = [];
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.round((i / (targetCount - 1)) * (points.length - 1));
      if (!indices.includes(idx)) indices.push(idx);
    }
    return indices;
  }, [points]);

  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current || points.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = OBS_W / rect.width;
    const svgX = (e.clientX - rect.left) * scaleX;
    const ratio = Math.max(0, Math.min(1, (svgX - OBS_PAD.left) / OBS_PLOT_W));
    setHoverIdx(Math.round(ratio * (points.length - 1)));
  };

  if (!station.kttvCode) {
    return null;
  }

  return (
    <div className="space-y-6">
      {/* Live Observed Hydrograph from kttv.gov.vn for supported headwater/inland stations */}
      <section
        aria-label="Số liệu thực đo trực tiếp từ Trung tâm Dự báo KTTV Quốc gia"
        data-testid="kttv-live-station-section"
        className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#DCE4EC] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0C2340]">
              Số liệu thực đo trực tiếp · Trạm {station.name} (Mã {station.kttvCode})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Nguồn trực tiếp: Trung tâm Dự báo KTTV Quốc gia (kttv.gov.vn)
              {liveData?.fetchedAtIso ? ` · Đồng bộ lúc ${formatFetchedTimeVn(liveData.fetchedAtIso)}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void fetchStationLive(true)}
              disabled={liveLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0C2340] bg-[#F6F8FA] hover:bg-[#E2E8F0]/70 border border-[#DCE4EC] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${liveLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Cập nhật lại
            </button>
            {isSafeOfficialUrl(liveData?.sourceUrl) && (
              <a
                href={liveData.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#0369A1] hover:text-[#0C2340] border border-[#DCE4EC] rounded-lg transition-colors whitespace-nowrap"
              >
                Trang gốc
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        {liveLoading && !liveData ? (
          <div className="p-6 text-sm text-slate-500">
            Đang kết nối và lấy số liệu thực đo từ kttv.gov.vn...
          </div>
        ) : liveError && !liveData ? (
          <div className="p-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[#B45309]">{liveError}</p>
            <button
              type="button"
              onClick={() => void fetchStationLive(true)}
              className="px-3 py-1.5 text-xs font-medium text-[#0369A1] border border-[#DCE4EC] rounded-lg hover:bg-[#F6F8FA]"
            >
              Thử lại
            </button>
          </div>
        ) : liveData && points.length > 0 ? (
          <div>
            {/* Compact observed metrics bar */}
            <div className="grid grid-cols-3 border-b border-[#EEF2F6] bg-[#F8FAFC] text-xs">
              <div className="px-4 py-2.5 border-r border-[#EEF2F6]">
                <div className="text-slate-500">Mực nước đo gần nhất</div>
                <div className="mt-0.5 font-mono font-bold tabular-nums text-sm text-[#0C2340]">
                  {convertedLatest ? formatHeight(convertedLatest.heightMeters, unit) : '—'}
                  {convertedLatest && (
                    <span className="ml-1.5 text-xs font-normal text-slate-500">
                      ({convertedLatest.label})
                    </span>
                  )}
                </div>
              </div>
              <div className="px-4 py-2.5 border-r border-[#EEF2F6]">
                <div className="text-slate-500">Cao nhất chuỗi đo</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-sm text-[#0C2340]">
                  {formatHeight(convertedMax, unit)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-slate-500">Thấp nhất chuỗi đo</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-sm text-[#0C2340]">
                  {formatHeight(convertedMin, unit)}
                </div>
              </div>
            </div>

            {/* Hover reading bar */}
            <div className="px-5 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Chuỗi quan trắc {points.length} kỳ gần nhất trên {liveData.riverName || station.waterway}
                {datumOffset > 0 ? ` · Quy đổi +${datumOffset.toFixed(2)} m từ Hòn Dấu` : ''}
              </span>
              <span className="font-mono tabular-nums text-[#0C2340] font-medium">
                {activePoint
                  ? `${activePoint.label} · ${formatHeight(activePoint.heightMeters, unit)} (${
                      activePoint.kind === 'forecast' ? 'Dự báo' : 'Thực đo'
                    })`
                  : `Đơn vị: ${unit} · Số 0 Hải đồ`}
              </span>
            </div>

            <div className="px-3 py-2 sm:px-4">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${OBS_W} ${OBS_H}`}
                className="w-full h-auto select-none cursor-crosshair touch-pan-y"
                role="img"
                aria-label={`Biểu đồ thực đo KTTV trực tiếp trạm ${station.name}`}
                data-testid="kttv-observed-chart-svg"
                onPointerMove={handlePointerMove}
                onPointerDown={handlePointerMove}
                onPointerLeave={() => setHoverIdx(null)}
              >
                <defs>
                  <linearGradient id="kttvObsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0F766E" stopOpacity="0.2" />
                    <stop offset="100%" stopColor="#0F766E" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {yTicks.map((val) => {
                  const y = toY(val);
                  return (
                    <g key={val}>
                      <line
                        x1={OBS_PAD.left}
                        x2={OBS_W - OBS_PAD.right}
                        y1={y}
                        y2={y}
                        stroke="#E2E8F0"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={OBS_PAD.left - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-slate-500 text-[11px] font-mono tabular-nums"
                      >
                        {formatHeightValueOnly(val, unit)}
                      </text>
                    </g>
                  );
                })}

                {xTickIndices.map((idx) => {
                  const p = points[idx];
                  const x = toX(idx);
                  return (
                    <g key={idx}>
                      <line
                        x1={x}
                        x2={x}
                        y1={OBS_PAD.top}
                        y2={OBS_PAD.top + OBS_PLOT_H}
                        stroke="#EEF2F6"
                      />
                      <text
                        x={x}
                        y={OBS_H - 12}
                        textAnchor="middle"
                        className="fill-slate-500 text-[10px] font-mono tabular-nums"
                      >
                        {p.label}
                      </text>
                    </g>
                  );
                })}

                <path d={areaPath} fill="url(#kttvObsFill)" />
                <polyline
                  points={polylineStr}
                  fill="none"
                  stroke="#0F766E"
                  strokeWidth={2.2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />

                {points.map((p, i) => (
                  <circle
                    key={p.label}
                    cx={toX(i)}
                    cy={toY(p.heightMeters)}
                    r={hoverIdx === i ? 4.8 : 2.3}
                    fill={p.kind === 'forecast' ? '#D97706' : '#0F766E'}
                    stroke="#FFFFFF"
                    strokeWidth={hoverIdx === i ? 2 : 1}
                  />
                ))}

                {activePoint && hoverIdx !== null && (
                  <line
                    x1={toX(hoverIdx)}
                    x2={toX(hoverIdx)}
                    y1={OBS_PAD.top}
                    y2={OBS_PAD.top + OBS_PLOT_H}
                    stroke="#0F766E"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                )}

                <rect
                  x={OBS_PAD.left}
                  y={OBS_PAD.top}
                  width={OBS_PLOT_W}
                  height={OBS_PLOT_H}
                  fill="none"
                  stroke="#DCE4EC"
                />
              </svg>
            </div>
          </div>
        ) : (
          <div className="p-5 text-xs text-slate-500">
            Cổng KTTV Quốc gia chưa cập nhật điểm đo mới cho trạm này.
          </div>
        )}
      </section>
    </div>
  );
};
