import React, { useMemo, useState } from 'react';
import { TIDE_STATIONS, TideStation, getStationById } from '../data/stations';
import {
  HeightUnit,
  formatHeight,
  formatHeightValueOnly,
  getDailyTideSummary,
  getTideSeries,
} from '../utils/tideEngine';

interface CompareStationsViewProps {
  dateStr: string;
  unit: HeightUnit;
  onOpenStationDaily: (stationId: string) => void;
}

const LINE_COLORS = ['#0369A1', '#0F766E', '#B45309', '#BE123C'];
const CHART_W = 920;
const CHART_H = 310;
const PAD = { top: 24, right: 28, bottom: 38, left: 54 };
const PLOT_W = CHART_W - PAD.left - PAD.right;
const PLOT_H = CHART_H - PAD.top - PAD.bottom;

export const CompareStationsView: React.FC<CompareStationsViewProps> = ({
  dateStr,
  unit,
  onOpenStationDaily,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([
    'vung-tau',
    'phu-an',
    'can-tho',
    'tan-chau',
  ]);

  const toggleStation = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev; // keep at least 1 station
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  const comparedData = useMemo(() => {
    return selectedIds.map((id, idx) => {
      const station: TideStation = getStationById(id);
      const series = getTideSeries(station, dateStr, 1, 20);
      const summary = getDailyTideSummary(station, dateStr);
      return {
        station,
        series,
        summary,
        color: LINE_COLORS[idx % LINE_COLORS.length],
      };
    });
  }, [selectedIds, dateStr]);

  const { yMin, yMax, yTicks } = useMemo(() => {
    let minVal = Infinity;
    let maxVal = 0;
    for (const item of comparedData) {
      for (const p of item.series) {
        const h = Math.max(0, p.height);
        if (h < minVal) minVal = h;
        if (h > maxVal) maxVal = h;
      }
    }
    if (!Number.isFinite(minVal)) minVal = 0;
    const span = Math.max(0.8, maxVal - minVal);
    // Strictly non-negative lower bound so negative numbers never appear on the Y axis
    const lo = Math.max(0, Math.floor((minVal - span * 0.1) * 2) / 2);
    const hi = Math.max(lo + 0.5, Math.ceil((maxVal + span * 0.1) * 2) / 2);
    const step = (hi - lo) / 5 <= 0.5 ? 0.5 : 1.0;
    const ticks: number[] = [];
    for (let v = Math.max(0, Math.ceil(lo / step) * step); v <= hi + 0.001; v += step) {
      const rounded = Math.round(v * 100) / 100;
      if (rounded >= 0) {
        ticks.push(rounded);
      }
    }
    return { yMin: lo, yMax: hi, yTicks: ticks };
  }, [comparedData]);

  const toX = (m: number) => PAD.left + (m / 1440) * PLOT_W;
  const toY = (h: number) => {
    const safeH = Math.max(0, h);
    return PAD.top + PLOT_H - ((safeH - yMin) / Math.max(0.01, yMax - yMin)) * PLOT_H;
  };

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = React.useRef<SVGSVGElement | null>(null);

  const sampleCount = comparedData[0]?.series.length ?? 0;
  const activeTimeLabel =
    hoverIdx !== null && comparedData[0]?.series[hoverIdx]
      ? comparedData[0].series[hoverIdx].timeLabel
      : null;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current || sampleCount === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = CHART_W / rect.width;
    const svgX = (e.clientX - rect.left) * scaleX;
    const ratio = Math.max(0, Math.min(1, (svgX - PAD.left) / PLOT_W));
    setHoverIdx(Math.round(ratio * (sampleCount - 1)));
  };

  return (
    <div className="space-y-6">
      {/* Station Selector Controls */}
      <section
        aria-label="Chọn tối đa 4 trạm để so sánh"
        className="bg-white border border-[#DCE4EC] rounded-xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0C2340]">
              So sánh diễn biến thủy triều đa trạm (tối đa 4 trạm)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Đối chiếu thời điểm đỉnh triều, độ trễ sóng triều từ cửa biển vào nội đồng và sự khác biệt giữa Biển Đông với Biển Tây.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Đang chọn {selectedIds.length}/4 trạm
          </span>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {TIDE_STATIONS.map((station) => {
            const idx = selectedIds.indexOf(station.id);
            const isSelected = idx !== -1;
            const color = isSelected ? LINE_COLORS[idx % LINE_COLORS.length] : undefined;

            return (
              <button
                key={station.id}
                type="button"
                onClick={() => toggleStation(station.id)}
                aria-pressed={isSelected}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#F0F9FF] text-[#0C2340] border-[#0369A1]'
                    : 'bg-white text-slate-600 border-[#DCE4EC] hover:border-slate-400 hover:text-[#0C2340]'
                }`}
              >
                {isSelected && (
                  <span
                    className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle"
                    style={{ backgroundColor: color }}
                  />
                )}
                {station.name}
              </button>
            );
          })}
        </div>
      </section>

      {/* Multi-Station Overlay Chart */}
      <section
        aria-label="Biểu đồ so sánh nhiều trạm"
        className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#DCE4EC] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
            {comparedData.map((item) => {
              const hoveredVal =
                hoverIdx !== null ? item.series[hoverIdx]?.height : undefined;
              return (
                <span key={item.station.id} className="font-medium text-[#0C2340]">
                  <span
                    className="inline-block w-3.5 h-0.5 align-middle mr-1.5"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.station.name}
                  {hoveredVal !== undefined ? (
                    <strong className="font-mono tabular-nums ml-1.5">
                      {formatHeight(hoveredVal, unit)}
                    </strong>
                  ) : (
                    <span className="text-slate-400 ml-1">({item.station.datumShort})</span>
                  )}
                </span>
              );
            })}
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {activeTimeLabel ? `Lúc ${activeTimeLabel} · UTC+7` : `Đơn vị: ${unit} · UTC+7`}
          </span>
        </div>

        <div className="p-3 sm:p-4">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            className="w-full h-auto cursor-crosshair select-none touch-pan-y"
            role="img"
            aria-label="Biểu đồ so sánh mực nước giữa các trạm đã chọn"
            data-testid="compare-chart-svg"
            onPointerMove={handlePointerMove}
            onPointerDown={handlePointerMove}
            onPointerLeave={() => setHoverIdx(null)}
          >
            {yTicks.map((val) => {
              const y = toY(val);
              return (
                <g key={val}>
                  <line
                    x1={PAD.left}
                    x2={CHART_W - PAD.right}
                    y1={y}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={PAD.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-500 text-[11px] font-mono tabular-nums"
                  >
                    {formatHeightValueOnly(val, unit)}
                  </text>
                </g>
              );
            })}

            {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((hr) => {
              const x = toX(hr * 60);
              return (
                <g key={hr}>
                  <line
                    x1={x}
                    x2={x}
                    y1={PAD.top}
                    y2={PAD.top + PLOT_H}
                    stroke="#EEF2F6"
                  />
                  <text
                    x={x}
                    y={CHART_H - 12}
                    textAnchor="middle"
                    className="fill-slate-500 text-[11px] font-mono tabular-nums"
                  >
                    {String(hr).padStart(2, '0')}:00
                  </text>
                </g>
              );
            })}

            {comparedData.map((item) => {
              const pts = item.series
                .map((p) => `${toX(p.minutesFromStart).toFixed(1)},${toY(p.height).toFixed(1)}`)
                .join(' ');
              return (
                <polyline
                  key={item.station.id}
                  points={pts}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={2.4}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              );
            })}

            {hoverIdx !== null && comparedData[0]?.series[hoverIdx] && (
              <g>
                <line
                  x1={toX(comparedData[0].series[hoverIdx].minutesFromStart)}
                  x2={toX(comparedData[0].series[hoverIdx].minutesFromStart)}
                  y1={PAD.top}
                  y2={PAD.top + PLOT_H}
                  stroke="#0C2340"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                {comparedData.map((item) => {
                  const p = item.series[hoverIdx];
                  if (!p) return null;
                  return (
                    <circle
                      key={`pt-${item.station.id}`}
                      cx={toX(p.minutesFromStart)}
                      cy={toY(p.height)}
                      r={4.5}
                      fill={item.color}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    />
                  );
                })}
              </g>
            )}

            <rect
              x={PAD.left}
              y={PAD.top}
              width={PLOT_W}
              height={PLOT_H}
              fill="none"
              stroke="#DCE4EC"
            />
          </svg>
        </div>
      </section>

      {/* Comparative Hydrographic Matrix */}
      <section
        aria-label="Bảng đối chiếu thông số giữa các trạm"
        className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#DCE4EC] bg-[#F6F8FA] text-slate-600">
                <th className="py-3 px-4 font-semibold">Trạm thủy văn</th>
                <th className="py-3 px-3 font-semibold">Chế độ triều</th>
                <th className="py-3 px-3 font-semibold">Mốc chuẩn</th>
                <th className="py-3 px-3 font-semibold text-right">Đỉnh cao nhất</th>
                <th className="py-3 px-3 font-semibold text-right">Chân thấp nhất</th>
                <th className="py-3 px-3 font-semibold text-right">Biên độ ngày</th>
                <th className="py-3 px-4 font-semibold text-right">Độ trễ / Vũng Tàu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {comparedData.map(({ station, summary, color }) => (
                <tr key={station.id} className="hover:bg-[#F8FAFC]">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onOpenStationDaily(station.id)}
                      className="font-semibold text-[#0C2340] hover:text-[#0369A1] text-left"
                    >
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle"
                        style={{ backgroundColor: color }}
                      />
                      {station.name}
                    </button>
                    <span className="text-slate-400 ml-1.5">· {station.province}</span>
                  </td>
                  <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{station.regimeLabel}</td>
                  <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{station.datumShort}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <strong className="text-[#0C2340]">{formatHeight(summary.maxHeight, unit)}</strong>
                    <span className="text-slate-400 ml-1.5">({summary.maxTimeLabel})</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <strong className="text-[#0C2340]">{formatHeight(summary.minHeight, unit)}</strong>
                    <span className="text-slate-400 ml-1.5">({summary.minTimeLabel})</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#0C2340] whitespace-nowrap">
                    {formatHeight(summary.tidalRange, unit)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {station.seaInfluence === 'Biển Tây'
                      ? 'Biển Tây'
                      : station.lagHoursFromVungTau === 0
                      ? 'Trạm gốc'
                      : `+${station.lagHoursFromVungTau.toFixed(1)} giờ`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
