import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { TideStation } from '../data/stations';
import {
  DailyTideSummary,
  HeightUnit,
  formatHeight,
  formatHeightValueOnly,
  getAlertShortLabel,
  getMonthlyTideCalendar,
  parseDateStr,
} from '../utils/tideEngine';
import { formatLunarCompact, formatLunarShort } from '../utils/lunarCalendar';

interface MonthlyCalendarViewProps {
  station: TideStation;
  selectedDateStr: string;
  todayDateStr: string;
  unit: HeightUnit;
  onSelectDateAndOpenDaily: (dateStr: string) => void;
}

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export const MonthlyCalendarView: React.FC<MonthlyCalendarViewProps> = ({
  station,
  selectedDateStr,
  todayDateStr,
  unit,
  onSelectDateAndOpenDaily,
}) => {
  const initial = parseDateStr(selectedDateStr);
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);
  const [displayMode, setDisplayMode] = useState<'grid' | 'table'>('grid');

  useEffect(() => {
    const parsed = parseDateStr(selectedDateStr);
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
  }, [selectedDateStr]);

  const days = useMemo(
    () => getMonthlyTideCalendar(station, viewYear, viewMonth),
    [station, viewYear, viewMonth]
  );

  // Leading empty cells for Monday-first Vietnamese calendar
  const leadingBlanks = useMemo(() => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
    // Convert Sun=0..Sat=6 -> Mon=0..Sun=6
    return (firstDow + 6) % 7;
  }, [viewYear, viewMonth]);

  // Identify top spring-tide peaks or alert days in the month
  const notablePeaks = useMemo(() => {
    const sorted = [...days].sort((a, b) => b.maxHeight - a.maxHeight);
    const alertDays = days.filter((d) => d.alertLevel !== 'normal');
    const source = alertDays.length > 0 ? alertDays : sorted.slice(0, 4);
    // Pick up to 4 highest distinct days
    return [...source].sort((a, b) => b.maxHeight - a.maxHeight).slice(0, 4).sort((a, b) => a.day - b.day);
  }, [days]);

  const monthPeak = useMemo(
    () => days.reduce((best, d) => (d.maxHeight > best.maxHeight ? d : best), days[0]),
    [days]
  );

  const monthLowest = useMemo(
    () => days.reduce((best, d) => (d.minHeight < best.minHeight ? d : best), days[0]),
    [days]
  );

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div className="space-y-5">
      {/* Month Control & Summary Bar */}
      <section className="bg-white border border-[#DCE4EC] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Tháng trước"
              className="p-2 border border-[#DCE4EC] rounded-lg text-slate-600 hover:text-[#0C2340] hover:bg-[#F6F8FA] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="text-lg font-semibold text-[#0C2340] min-w-[148px] text-center tabular-nums">
              Tháng {viewMonth} / {viewYear}
            </h2>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Tháng sau"
              className="p-2 border border-[#DCE4EC] rounded-lg text-slate-600 hover:text-[#0C2340] hover:bg-[#F6F8FA] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div
            role="group"
            aria-label="Chế độ xem lịch tháng"
            className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] rounded-lg"
          >
            <button
              type="button"
              onClick={() => setDisplayMode('grid')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                displayMode === 'grid'
                  ? 'bg-white text-[#0C2340] shadow-xs'
                  : 'text-slate-600 hover:text-[#0C2340]'
              }`}
            >
              Dạng lịch
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('table')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                displayMode === 'table'
                  ? 'bg-white text-[#0C2340] shadow-xs'
                  : 'text-slate-600 hover:text-[#0C2340]'
              }`}
            >
              Bảng chi tiết
            </button>
          </div>
        </div>

        {/* Monthly Highlights Row */}
        <div className="pt-3 border-t border-[#EEF2F6] flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-600">
            <span>
              Đỉnh cao nhất tháng:{' '}
              <strong className="font-mono tabular-nums text-[#0C2340]">
                {formatHeight(monthPeak.maxHeight, unit)}
              </strong>
              {' '}(ngày {String(monthPeak.day).padStart(2, '0')}/{String(viewMonth).padStart(2, '0')} ·{' '}
              {formatLunarCompact(monthPeak.lunar)} ÂL)
            </span>
            <span aria-hidden="true" className="text-slate-300">
              |
            </span>
            <span>
              Chân thấp nhất tháng:{' '}
              <strong className="font-mono tabular-nums text-[#0C2340]">
                {formatHeight(monthLowest.minHeight, unit)}
              </strong>
              {' '}(ngày {String(monthLowest.day).padStart(2, '0')}/{String(viewMonth).padStart(2, '0')})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500">Ngày triều cao đáng chú ý:</span>
            {notablePeaks.map((d) => (
              <button
                key={d.dateStr}
                type="button"
                onClick={() => onSelectDateAndOpenDaily(d.dateStr)}
                className="font-mono tabular-nums px-2 py-1 rounded-md border border-[#DCE4EC] bg-[#F6F8FA] hover:border-[#0369A1] text-[#0C2340] transition-colors whitespace-nowrap"
              >
                {String(d.day).padStart(2, '0')}/{String(viewMonth).padStart(2, '0')} (
                {formatHeightValueOnly(d.maxHeight, unit)} {unit})
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Calendar Grid View */}
      {displayMode === 'grid' ? (
        <section
          aria-label={`Lịch thủy triều tháng ${viewMonth} năm ${viewYear}`}
          className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
        >
          <div className="grid grid-cols-7 border-b border-[#DCE4EC] bg-[#F6F8FA]">
            {WEEKDAY_HEADERS.map((wd) => (
              <div
                key={wd}
                className="py-2.5 text-center text-xs font-semibold text-slate-600"
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-[#EEF2F6]">
            {Array.from({ length: leadingBlanks }).map((_, idx) => (
              <div key={`blank-${idx}`} className="min-h-[96px] sm:min-h-[112px] bg-[#FAFBFD]" />
            ))}

            {days.map((d: DailyTideSummary) => {
              const isSelected = d.dateStr === selectedDateStr;
              const isToday = d.dateStr === todayDateStr;
              const isSpring = d.lunar.tideCycleKey === 'spring';
              const isMoonKey = d.lunar.day === 1 || d.lunar.day === 15;

              const cellBg = isSelected
                ? 'bg-[#E0F2FE]/60'
                : d.alertLevel === 'bd3'
                ? 'bg-[#FFF1F2]/70'
                : d.alertLevel === 'bd2' || d.alertLevel === 'bd1'
                ? 'bg-[#FFFBEB]/70'
                : 'bg-white';

              return (
                <button
                  key={d.dateStr}
                  type="button"
                  onClick={() => onSelectDateAndOpenDaily(d.dateStr)}
                  aria-label={`Ngày ${d.day} tháng ${viewMonth}, ${formatLunarShort(d.lunar)}, đỉnh triều ${formatHeight(d.maxHeight, unit)}, ${d.alertLabel}`}
                  className={`min-h-[96px] sm:min-h-[116px] p-2 sm:p-2.5 text-left flex flex-col justify-between transition-colors hover:bg-[#F0F9FF] focus-visible:outline-2 focus-visible:outline-[#0369A1] ${cellBg}`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span
                      className={`text-sm font-mono tabular-nums ${
                        isToday
                          ? 'font-bold text-[#0369A1] underline underline-offset-4'
                          : isSelected
                          ? 'font-bold text-[#0C2340]'
                          : 'font-semibold text-[#0F1E2E]'
                      }`}
                    >
                      {d.day}
                    </span>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        isMoonKey ? 'font-semibold text-[#0369A1]' : 'text-slate-400'
                      }`}
                    >
                      {d.lunar.day === 1 ? `1/${d.lunar.month}` : d.lunar.day === 15 ? 'Rằm' : formatLunarCompact(d.lunar)}
                    </span>
                  </div>

                  <div className="mt-2 space-y-0.5">
                    <div className="flex items-baseline justify-between gap-1 text-xs font-mono tabular-nums">
                      <span className="text-slate-400 hidden sm:inline">Đỉnh</span>
                      <span
                        className={`font-semibold ${
                          d.alertLevel === 'bd3'
                            ? 'text-[#BE123C]'
                            : d.alertLevel === 'bd2' || d.alertLevel === 'bd1'
                            ? 'text-[#B45309]'
                            : 'text-[#0C2340]'
                        }`}
                      >
                        {formatHeightValueOnly(d.maxHeight, unit)}
                        <span className="text-[10px] font-normal text-slate-400 ml-0.5">{unit}</span>
                      </span>
                    </div>

                    <div className="hidden sm:flex items-baseline justify-between gap-1 text-[11px] font-mono tabular-nums text-slate-500">
                      <span>Chân</span>
                      <span>{formatHeightValueOnly(d.minHeight, unit)}</span>
                    </div>
                  </div>

                  <div className="mt-1.5 text-[10px] truncate">
                    {d.alertLevel !== 'normal' ? (
                      <span
                        className={`font-semibold ${
                          d.alertLevel === 'bd3' ? 'text-[#BE123C]' : 'text-[#B45309]'
                        }`}
                      >
                        ▲ {getAlertShortLabel(d.alertLevel)}
                      </span>
                    ) : isSpring ? (
                      <span className="text-[#0369A1] font-medium">Triều cường</span>
                    ) : (
                      <span className="text-slate-400 hidden sm:inline">{d.lunar.tideCycleLabel}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        /* Detailed Hydrographic Monthly Table View */
        <section
          aria-label={`Bảng số liệu thủy triều chi tiết tháng ${viewMonth} năm ${viewYear}`}
          className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#DCE4EC] bg-[#F6F8FA] text-slate-600">
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Ngày DL</th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">Âm lịch</th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">Kỳ triều</th>
                  <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Đỉnh 1</th>
                  <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Đỉnh 2</th>
                  <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Chân 1</th>
                  <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Chân 2</th>
                  <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Biên độ</th>
                  <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Cảnh báo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {days.map((d) => {
                  const fmtPair = (ext?: DailyTideSummary['highs'][number]) =>
                    ext ? (
                      <span className="font-mono tabular-nums">
                        <span className="text-slate-500 mr-1.5">{ext.timeLabel}</span>
                        <strong className="text-[#0C2340]">
                          {formatHeightValueOnly(ext.height, unit)}
                        </strong>
                      </span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    );

                  return (
                    <tr
                      key={d.dateStr}
                      className={`hover:bg-[#F0F9FF] transition-colors ${
                        d.dateStr === selectedDateStr ? 'bg-[#E0F2FE]/45' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectDateAndOpenDaily(d.dateStr)}
                          className="font-mono tabular-nums font-semibold text-[#0369A1] hover:underline"
                        >
                          {String(d.day).padStart(2, '0')}/{String(d.month).padStart(2, '0')}
                        </button>
                        <span className="text-slate-400 ml-1.5">{d.weekdayLabel.replace('Thứ ', 'T')}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatLunarCompact(d.lunar)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                        {d.lunar.tideCycleLabel}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">{fmtPair(d.highs[0])}</td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">{fmtPair(d.highs[1])}</td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">{fmtPair(d.lows[0])}</td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">{fmtPair(d.lows[1])}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatHeight(d.tidalRange, unit)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap font-medium">
                        <span
                          className={
                            d.alertLevel === 'bd3'
                              ? 'text-[#BE123C]'
                              : d.alertLevel === 'bd2' || d.alertLevel === 'bd1'
                              ? 'text-[#B45309]'
                              : 'text-slate-500'
                          }
                        >
                          {getAlertShortLabel(d.alertLevel)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
