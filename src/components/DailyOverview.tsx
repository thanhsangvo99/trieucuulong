import React, { useMemo, useState } from 'react';
import { KttvOfficeId, TideStation } from '../data/stations';
import {
  DailyTideSummary,
  HeightUnit,
  evaluateTideHeightAt,
  evaluateTideRateCmPerHour,
  findTideExtrema,
  formatHeight,
  formatHeightValueOnly,
  generatePracticalAdvisories,
  getTideSeries,
} from '../utils/tideEngine';
import { formatLunarShort } from '../utils/lunarCalendar';
import { TideChart } from './TideChart';
import { OfficialKttvPanel } from './OfficialKttvPanel';
import { AdBannerSlot } from './AdBannerSlot';

interface DailyOverviewProps {
  station: TideStation;
  dateStr: string;
  summary: DailyTideSummary;
  unit: HeightUnit;
  isToday: boolean;
  currentMinutesOfDay: number;
  currentTimeLabel: string;
  selectedOfficeId: KttvOfficeId | 'all';
  onFilterByOffice: (officeId: KttvOfficeId | 'all') => void;
  bannerAdScript?: string | null;
}

export const DailyOverview: React.FC<DailyOverviewProps> = ({
  station,
  dateStr,
  summary,
  unit,
  isToday,
  currentMinutesOfDay,
  currentTimeLabel,
  selectedOfficeId,
  onFilterByOffice,
  bannerAdScript,
}) => {
  const [chartDays, setChartDays] = useState<1 | 3>(1);

  const series = useMemo(
    () => getTideSeries(station, dateStr, chartDays, chartDays === 1 ? 15 : 30),
    [station, dateStr, chartDays]
  );

  const chartExtrema = useMemo(
    () => (chartDays === 1 ? summary.extrema : findTideExtrema(station, dateStr, 3)),
    [station, dateStr, chartDays, summary.extrema]
  );

  const referenceMinutes = isToday ? currentMinutesOfDay : 720; // 12:00 when viewing non-today date
  const nowHeight = useMemo(
    () => evaluateTideHeightAt(station, dateStr, referenceMinutes),
    [station, dateStr, referenceMinutes]
  );
  const nowRate = useMemo(
    () => evaluateTideRateCmPerHour(station, dateStr, referenceMinutes),
    [station, dateStr, referenceMinutes]
  );

  const hourlyRows = useMemo(() => {
    const rows = [];
    for (let h = 0; h < 24; h++) {
      const m = h * 60;
      const height = evaluateTideHeightAt(station, dateStr, m);
      const rate = evaluateTideRateCmPerHour(station, dateStr, m);
      rows.push({
        hour: h,
        timeLabel: `${String(h).padStart(2, '0')}:00`,
        height,
        rate,
      });
    }
    return rows;
  }, [station, dateStr]);

  const advisories = useMemo(
    () => generatePracticalAdvisories(station, summary, unit),
    [station, summary, unit]
  );

  const alertToneClass =
    summary.alertLevel === 'bd3'
      ? 'text-[#BE123C]'
      : summary.alertLevel === 'bd2' || summary.alertLevel === 'bd1'
      ? 'text-[#B45309]'
      : 'text-[#15803D]';

  const alertGlyph =
    summary.alertLevel === 'bd3'
      ? '✖'
      : summary.alertLevel === 'bd2' || summary.alertLevel === 'bd1'
      ? '▲'
      : '●';

  const minRowH = Math.min(...hourlyRows.map((r) => r.height));
  const maxRowH = Math.max(...hourlyRows.map((r) => r.height));
  const spanRowH = Math.max(0.05, maxRowH - minRowH);

  return (
    <div className="space-y-6">
      {/* 4-Column Key Hydrographic Metrics Strip */}
      <section
        aria-label="Chỉ số mực nước chính trong ngày"
        className="grid grid-cols-2 xl:grid-cols-4 bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
      >
        {/* KPI 1 */}
        <div className="p-3.5 sm:p-5 border-r border-b xl:border-b-0 border-[#DCE4EC]">
          <div className="text-xs font-medium text-slate-500">
            {isToday ? `Mực nước lúc ${currentTimeLabel}` : 'Mực nước lúc 12:00'}
          </div>
          <div className="mt-1 sm:mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-[#0C2340]">
              {formatHeightValueOnly(nowHeight, unit)}
            </span>
            <span className="text-xs font-mono text-slate-400">{unit}</span>
          </div>
          <div className="mt-1 text-[11px] sm:text-xs font-mono tabular-nums text-slate-600">
            {nowRate > 2
              ? `▲ Lên (+${nowRate.toFixed(0)} cm/h)`
              : nowRate < -2
              ? `▼ Xuống (${nowRate.toFixed(0)} cm/h)`
              : '— Đứng nước'}
          </div>
        </div>

        {/* KPI 2 */}
        <div className="p-3.5 sm:p-5 xl:border-r border-b xl:border-b-0 border-[#DCE4EC]">
          <div className="text-xs font-medium text-slate-500">Đỉnh triều cao nhất</div>
          <div className="mt-1 sm:mt-1.5 flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-[#0C2340]">
              {formatHeightValueOnly(summary.maxHeight, unit)}
            </span>
            <span className="text-xs font-mono text-slate-400">{unit}</span>
            <span className="text-[11px] sm:text-xs font-mono tabular-nums text-slate-500">
              {summary.maxTimeLabel}
            </span>
          </div>
          <div className={`mt-1 text-[11px] sm:text-xs font-medium ${alertToneClass}`}>
            {alertGlyph} {summary.alertLabel}
          </div>
        </div>

        {/* KPI 3 */}
        <div className="p-3.5 sm:p-5 border-r border-[#DCE4EC]">
          <div className="text-xs font-medium text-slate-500">Chân triều thấp nhất</div>
          <div className="mt-1 sm:mt-1.5 flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-[#0C2340]">
              {formatHeightValueOnly(summary.minHeight, unit)}
            </span>
            <span className="text-xs font-mono text-slate-400">{unit}</span>
            <span className="text-[11px] sm:text-xs font-mono tabular-nums text-slate-500">
              {summary.minTimeLabel}
            </span>
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-600">
            Biên độ:{' '}
            <span className="font-mono font-medium tabular-nums text-[#0C2340]">
              {formatHeight(summary.tidalRange, unit)}
            </span>
          </div>
        </div>

        {/* KPI 4 */}
        <div className="p-3.5 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Kỳ triều & Âm lịch</div>
          <div className="mt-1 sm:mt-1.5 text-lg sm:text-xl font-semibold text-[#0C2340] leading-7 sm:leading-8">
            {summary.lunar.tideCycleLabel}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-600 truncate">
            {formatLunarShort(summary.lunar)} · {summary.lunar.moonPhaseLabel}
          </div>
        </div>
      </section>

      {/* Primary Focal Anchor: Interactive Tide Hydrograph */}
      <TideChart
        station={station}
        series={series}
        extrema={chartExtrema}
        days={chartDays}
        onChangeDays={setChartDays}
        unit={unit}
        currentMinutesOfDay={isToday ? currentMinutesOfDay : null}
      />

      {/* Official State KTTV Live Data, Regional Bulletins & Nam Bo KTTV Offices */}
      <OfficialKttvPanel
        station={station}
        unit={unit}
        selectedOfficeId={selectedOfficeId}
        onFilterByOffice={onFilterByOffice}
      />

      {/* Fixed Under-Chart Ad Banner Slot (above Advisories & Hourly Table) */}
      {bannerAdScript && <AdBannerSlot scriptSnippet={bannerAdScript} />}

      {/* Two-Column Detail Split: Advisories on Left, Hourly Breakdown on Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 space-y-6">
          {/* Practical Mekong Delta Advisories */}
          <section
            aria-label="Khuyến nghị thực tế theo mực nước"
            className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[#DCE4EC]">
              <h3 className="text-sm font-semibold text-[#0C2340]">
                Khuyến nghị thực tế tại {station.name}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{station.notes}</p>
            </div>
            <div className="divide-y divide-[#EEF2F6]">
              {advisories.map((adv) => {
                const levelColor =
                  adv.level === 'high'
                    ? 'text-[#BE123C]'
                    : adv.level === 'medium'
                    ? 'text-[#B45309]'
                    : 'text-[#15803D]';
                return (
                  <div key={adv.category} className="px-5 py-4 space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h4 className="text-sm font-semibold text-[#0C2340]">{adv.category}</h4>
                      <span className={`text-xs font-medium ${levelColor}`}>{adv.levelLabel}</span>
                    </div>
                    <p className="text-sm font-medium text-[#0F1E2E]">{adv.summary}</p>
                    <p className="text-xs text-slate-600 leading-relaxed">{adv.detail}</p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Column: Hourly 00:00 - 23:00 Hydrographic Table */}
        <section
          aria-label="Bảng mực nước chi tiết từng giờ"
          className="xl:col-span-5 bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-[#DCE4EC] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0C2340]">Mực nước theo giờ (00:00 – 23:00)</h3>
            <span className="text-xs font-mono text-slate-500">{unit}</span>
          </div>

          <div className="max-h-[540px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[#F6F8FA] border-b border-[#DCE4EC] text-slate-500">
                <tr>
                  <th className="py-2 px-4 text-left font-medium">Giờ</th>
                  <th className="py-2 px-3 text-right font-medium">Mực nước</th>
                  <th className="py-2 px-3 text-left font-medium w-28">Tương đối</th>
                  <th className="py-2 px-4 text-right font-medium">Diễn biến</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {hourlyRows.map((row) => {
                  const pct = Math.max(4, Math.round(((row.height - minRowH) / spanRowH) * 100));
                  const isCurrentHour = isToday && Math.floor(currentMinutesOfDay / 60) === row.hour;
                  return (
                    <tr
                      key={row.hour}
                      className={
                        isCurrentHour
                          ? 'bg-[#E0F2FE]/55 font-semibold'
                          : 'hover:bg-[#F8FAFC] transition-colors'
                      }
                    >
                      <td className="py-2 px-4 font-mono tabular-nums text-[#0C2340]">
                        {row.timeLabel}
                        {isCurrentHour && <span className="ml-1.5 text-[10px] text-[#0369A1]">Hiện tại</span>}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-[#0C2340]">
                        {formatHeightValueOnly(row.height, unit)}
                      </td>
                      <td className="py-2 px-3">
                        <div className="h-2 w-full bg-[#EEF2F6] rounded-xs overflow-hidden">
                          <div
                            className="h-full bg-[#0284C7] rounded-xs"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                        {row.rate > 2
                          ? `▲ +${row.rate.toFixed(0)}`
                          : row.rate < -2
                          ? `▼ ${row.rate.toFixed(0)}`
                          : '— 0'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
