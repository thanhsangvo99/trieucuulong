import { TideStation, HarmonicConstituent } from '../data/stations';
import { solarToLunar, LunarDate, formatLunarShort } from './lunarCalendar';

export type HeightUnit = 'm' | 'cm';
export type AlertLevel = 'normal' | 'bd1' | 'bd2' | 'bd3';

export interface TideSample {
  /** Minutes from 00:00 of the base Vietnam date (can exceed 1440 for multi-day) */
  minutesFromStart: number;
  /** Hour label HH:mm in UTC+7 */
  timeLabel: string;
  /** ISO date YYYY-MM-DD in UTC+7 */
  dateStr: string;
  /** Height in meters */
  height: number;
  /** Instantaneous rate of change in cm/hour */
  rateCmPerHour: number;
  /** Flow trend */
  trend: 'rising' | 'falling' | 'slack';
}

export interface TideExtremum {
  type: 'high' | 'low';
  minutesFromStart: number;
  timeLabel: string;
  dateStr: string;
  height: number;
  alertLevel: AlertLevel;
}

export interface DailyTideSummary {
  dateStr: string;
  year: number;
  month: number;
  day: number;
  weekdayLabel: string;
  lunar: LunarDate;
  extrema: TideExtremum[];
  highs: TideExtremum[];
  lows: TideExtremum[];
  maxHeight: number;
  minHeight: number;
  maxTimeLabel: string;
  minTimeLabel: string;
  tidalRange: number;
  alertLevel: AlertLevel;
  alertLabel: string;
}

export interface PracticalAdvisory {
  category: 'Giao thông & Ngập úng' | 'Nuôi trồng thủy sản' | 'Tàu thuyền & Đánh bắt';
  level: 'low' | 'medium' | 'high';
  levelLabel: string;
  summary: string;
  detail: string;
}

const DEG2RAD = Math.PI / 180;
const VN_OFFSET_MS = 7 * 3600 * 1000;

/**
 * Parse YYYY-MM-DD safely without local browser timezone shift.
 */
export function parseDateStr(dateStr: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateStr.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function toDateStr(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseDateStr(dateStr);
  const utcMs = Date.UTC(year, month - 1, day) + deltaDays * 86400 * 1000;
  const d = new Date(utcMs);
  return toDateStr(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Returns today's date string (YYYY-MM-DD) and current minutes-since-midnight in Vietnam time (UTC+7).
 */
export function getVietnamNow(): { dateStr: string; minutesOfDay: number; timeLabel: string } {
  const vnDate = new Date(Date.now() + VN_OFFSET_MS);
  const year = vnDate.getUTCFullYear();
  const month = vnDate.getUTCMonth() + 1;
  const day = vnDate.getUTCDate();
  const hours = vnDate.getUTCHours();
  const minutes = vnDate.getUTCMinutes();
  return {
    dateStr: toDateStr(year, month, day),
    minutesOfDay: hours * 60 + minutes,
    timeLabel: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
  };
}

export function getWeekdayVi(year: number, month: number, day: number): string {
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const labels = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  return labels[dow];
}

export function formatMinutesToHHMM(minutesOfDay: number): string {
  const wrapped = ((Math.round(minutesOfDay) % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Convert a Vietnam (UTC+7) wall-clock timestamp to UTC Unix milliseconds.
 */
function vietnamTimeToUtcMs(year: number, month: number, day: number, minutesOfDay: number): number {
  const midnightUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0) - VN_OFFSET_MS;
  return midnightUtcMs + minutesOfDay * 60 * 1000;
}

/**
 * Astronomical fundamental arguments (Doodson / Schureman, degrees) at a given UTC Unix timestamp,
 * expressed with local solar hour angle for UTC+7 so constituent phase lags g(UTC+7) align accurately.
 */
function getAstronomicalArguments(utcMs: number) {
  // Days since J2000.0 (2000-01-01 12:00:00 UTC)
  const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
  const d = (utcMs - J2000_MS) / 86400000;
  const T = d / 36525;

  // Mean longitude of Moon (s), Sun (h), lunar perigee (p) in degrees
  const s = 218.3164477 + 13.17639648 * d - 0.0015786 * T * T;
  const h = 280.46646 + 0.98564736 * d + 0.0003032 * T * T;
  const p = 83.3532465 + 0.11140408 * d - 0.01032 * T * T;

  // Local mean solar time in degrees for UTC+7 (0° at local midnight, 180° at local noon)
  const vnHours = (((utcMs + VN_OFFSET_MS) / 3600000) % 24 + 24) % 24;
  const tSolar = vnHours * 15; // degrees since midnight UTC+7

  // Mean lunar time tau = tSolar + h - s (degrees)
  const tau = tSolar + h - s;

  return { tau, s, h, p };
}

/**
 * Compute equilibrium astronomical phase V0+u (degrees) for a tidal constituent.
 */
function getConstituentPhaseDeg(name: HarmonicConstituent['name'], args: ReturnType<typeof getAstronomicalArguments>): number {
  const { tau, s, h, p } = args;
  switch (name) {
    case 'M2':
      return 2 * tau;
    case 'S2':
      return 2 * tau + 2 * s - 2 * h; // = 2 * tSolar
    case 'N2':
      return 2 * tau - s + p;
    case 'K2':
      return 2 * tau + 2 * s;
    case 'K1':
      return tau + s + 90;
    case 'O1':
      return tau - s - 90;
    case 'P1':
      return tau + s - 2 * h - 90;
    case 'Q1':
      return tau - 2 * s + p - 90;
    case 'M4':
      return 4 * tau;
    case 'MS4':
      return 4 * tau + 2 * s - 2 * h;
    case 'Sa':
      return h;
    case 'Ssa':
      return 2 * h;
  }
}

/**
 * Evaluate exact harmonic tide height (meters) for a station at a Vietnam wall-clock time.
 */
export function evaluateTideHeightAt(
  station: TideStation,
  dateStr: string,
  minutesFromMidnight: number
): number {
  const { year, month, day } = parseDateStr(dateStr);
  const utcMs = vietnamTimeToUtcMs(year, month, day, minutesFromMidnight);
  const args = getAstronomicalArguments(utcMs);

  let height = station.z0;
  for (const c of station.constituents) {
    const vDeg = getConstituentPhaseDeg(c.name, args);
    height += c.amplitude * Math.cos((vDeg - c.phase) * DEG2RAD);
  }
  return Math.max(0, Math.round(height * 1000) / 1000);
}

/**
 * Evaluate instantaneous rate of change (cm/hour) via central difference (±5 min).
 */
export function evaluateTideRateCmPerHour(
  station: TideStation,
  dateStr: string,
  minutesFromMidnight: number
): number {
  const hBefore = evaluateTideHeightAt(station, dateStr, minutesFromMidnight - 5);
  const hAfter = evaluateTideHeightAt(station, dateStr, minutesFromMidnight + 5);
  // (delta meters / (10/60 hours)) * 100 cm/m = delta * 600
  return Math.round((hAfter - hBefore) * 600 * 10) / 10;
}

export function classifyAlertLevel(station: TideStation, heightMeters: number): AlertLevel {
  if (!station.thresholds) return 'normal';
  if (heightMeters >= station.thresholds.bd3) return 'bd3';
  if (heightMeters >= station.thresholds.bd2) return 'bd2';
  if (heightMeters >= station.thresholds.bd1) return 'bd1';
  return 'normal';
}

export function getAlertLabel(level: AlertLevel): string {
  switch (level) {
    case 'bd3':
      return 'Vượt Báo động III';
    case 'bd2':
      return 'Vượt Báo động II';
    case 'bd1':
      return 'Vượt Báo động I';
    default:
      return 'Bình thường';
  }
}

export function getAlertShortLabel(level: AlertLevel): string {
  switch (level) {
    case 'bd3':
      return 'BĐ III';
    case 'bd2':
      return 'BĐ II';
    case 'bd1':
      return 'BĐ I';
    default:
      return 'Bình thường';
  }
}

export function formatHeight(heightMeters: number, unit: HeightUnit, includeSign = false): string {
  if (unit === 'cm') {
    const cm = Math.round(heightMeters * 100);
    const sign = includeSign && cm > 0 ? '+' : '';
    return `${sign}${cm} cm`;
  }
  const sign = includeSign && heightMeters > 0 ? '+' : '';
  return `${sign}${heightMeters.toFixed(2)} m`;
}

export function formatHeightValueOnly(heightMeters: number, unit: HeightUnit): string {
  if (unit === 'cm') {
    return `${Math.round(heightMeters * 100)}`;
  }
  return heightMeters.toFixed(2);
}

/**
 * Generate evenly-spaced tide samples over `days` (default 1 day = 24h) starting at `dateStr` 00:00.
 */
export function getTideSeries(
  station: TideStation,
  dateStr: string,
  days = 1,
  stepMinutes = 15
): TideSample[] {
  const totalMinutes = days * 1440;
  const samples: TideSample[] = [];
  for (let m = 0; m <= totalMinutes; m += stepMinutes) {
    const height = evaluateTideHeightAt(station, dateStr, m);
    const rate = evaluateTideRateCmPerHour(station, dateStr, m);
    const dayOffset = Math.floor(m / 1440);
    const sampleDateStr = dayOffset === 0 ? dateStr : addDaysToDateStr(dateStr, dayOffset);
    const trend: TideSample['trend'] =
      Math.abs(rate) < 3 ? 'slack' : rate > 0 ? 'rising' : 'falling';

    samples.push({
      minutesFromStart: m,
      timeLabel: formatMinutesToHHMM(m),
      dateStr: sampleDateStr,
      height,
      rateCmPerHour: rate,
      trend,
    });
  }
  return samples;
}

/**
 * Find exact high and low tide extrema within [0, days * 1440) minutes using 10-min scan + 1-min parabolic refinement.
 */
export function findTideExtrema(
  station: TideStation,
  dateStr: string,
  days = 1
): TideExtremum[] {
  const totalMinutes = days * 1440;
  const step = 10;
  const extrema: TideExtremum[] = [];

  // Scan slightly outside boundaries so extrema near 00:00 or 23:59 are caught
  let prev = evaluateTideHeightAt(station, dateStr, -step);
  let curr = evaluateTideHeightAt(station, dateStr, 0);

  for (let m = 0; m < totalMinutes; m += step) {
    const next = evaluateTideHeightAt(station, dateStr, m + step);

    const isLocalMax = curr >= prev && curr > next;
    const isLocalMin = curr <= prev && curr < next;

    if (isLocalMax || isLocalMin) {
      // Refine within [m - step, m + step] at 1-minute resolution
      let bestM = m;
      let bestH = curr;
      for (let rm = m - step; rm <= m + step; rm++) {
        const rh = evaluateTideHeightAt(station, dateStr, rm);
        if (isLocalMax ? rh > bestH : rh < bestH) {
          bestH = rh;
          bestM = rm;
        }
      }

      if (bestM >= 0 && bestM < totalMinutes) {
        const last = extrema[extrema.length - 1];
        // Filter out micro-ripples closer than 120 minutes or same type
        if (!last || (bestM - last.minutesFromStart >= 120 && last.type !== (isLocalMax ? 'high' : 'low'))) {
          const dayOffset = Math.floor(bestM / 1440);
          extrema.push({
            type: isLocalMax ? 'high' : 'low',
            minutesFromStart: bestM,
            timeLabel: formatMinutesToHHMM(bestM),
            dateStr: dayOffset === 0 ? dateStr : addDaysToDateStr(dateStr, dayOffset),
            height: Math.round(bestH * 100) / 100,
            alertLevel: isLocalMax ? classifyAlertLevel(station, bestH) : 'normal',
          });
        }
      }
    }

    prev = curr;
    curr = next;
  }

  return extrema;
}

/**
 * Compute full daily summary for a station on a given YYYY-MM-DD.
 */
export function getDailyTideSummary(station: TideStation, dateStr: string): DailyTideSummary {
  const { year, month, day } = parseDateStr(dateStr);
  const lunar = solarToLunar(year, month, day);
  const extrema = findTideExtrema(station, dateStr, 1);
  const highs = extrema.filter((e) => e.type === 'high');
  const lows = extrema.filter((e) => e.type === 'low');

  // Fallback to 15-min scan for absolute daily min/max if an extremum sits on boundary
  const series = getTideSeries(station, dateStr, 1, 15);
  let maxSample = series[0];
  let minSample = series[0];
  for (const s of series) {
    if (s.height > maxSample.height) maxSample = s;
    if (s.height < minSample.height) minSample = s;
  }

  const topHigh = highs.length
    ? highs.reduce((a, b) => (b.height > a.height ? b : a))
    : null;
  const bottomLow = lows.length
    ? lows.reduce((a, b) => (b.height < a.height ? b : a))
    : null;

  const maxHeight = topHigh ? Math.max(topHigh.height, maxSample.height) : maxSample.height;
  const minHeight = bottomLow ? Math.min(bottomLow.height, minSample.height) : minSample.height;
  const maxTimeLabel = topHigh && topHigh.height >= maxSample.height - 0.02 ? topHigh.timeLabel : maxSample.timeLabel;
  const minTimeLabel = bottomLow && bottomLow.height <= minSample.height + 0.02 ? bottomLow.timeLabel : minSample.timeLabel;

  const alertLevel = classifyAlertLevel(station, maxHeight);

  return {
    dateStr,
    year,
    month,
    day,
    weekdayLabel: getWeekdayVi(year, month, day),
    lunar,
    extrema,
    highs,
    lows,
    maxHeight: Math.round(maxHeight * 100) / 100,
    minHeight: Math.round(minHeight * 100) / 100,
    maxTimeLabel,
    minTimeLabel,
    tidalRange: Math.round((maxHeight - minHeight) * 100) / 100,
    alertLevel,
    alertLabel: getAlertLabel(alertLevel),
  };
}

/**
 * Compute summaries for every day of a calendar month (month is 1..12).
 */
export function getMonthlyTideCalendar(
  station: TideStation,
  year: number,
  month: number
): DailyTideSummary[] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days: DailyTideSummary[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    days.push(getDailyTideSummary(station, toDateStr(year, month, d)));
  }
  return days;
}

/**
 * Generate practical Mekong Delta & Southern Vietnam advisories from actual day's extrema & alert state.
 */
export function generatePracticalAdvisories(
  station: TideStation,
  summary: DailyTideSummary,
  unit: HeightUnit
): PracticalAdvisory[] {
  const peakTimes = summary.highs.map((h) => h.timeLabel).join(' và ') || summary.maxTimeLabel;
  const lowTimes = summary.lows.map((l) => l.timeLabel).join(' và ') || summary.minTimeLabel;
  const maxStr = formatHeight(summary.maxHeight, unit);
  const minStr = formatHeight(summary.minHeight, unit);

  // 1. Traffic & Urban Flooding Advisory
  let floodAdvisory: PracticalAdvisory;
  if (summary.alertLevel === 'bd3') {
    floodAdvisory = {
      category: 'Giao thông & Ngập úng',
      level: 'high',
      levelLabel: 'Nguy cơ ngập cao',
      summary: `Đỉnh triều ${maxStr} vượt Báo động III lúc ${summary.maxTimeLabel}.`,
      detail: `Chủ động tránh các tuyến đường trũng thấp ven ${station.waterway} trong khung giờ ±90 phút quanh ${peakTimes}. Lưu ý kê cao tài sản và kiểm tra cống ngăn triều.`,
    };
  } else if (summary.alertLevel === 'bd2' || summary.alertLevel === 'bd1') {
    floodAdvisory = {
      category: 'Giao thông & Ngập úng',
      level: 'medium',
      levelLabel: 'Ngập cục bộ vùng trũng',
      summary: `Đỉnh triều ${maxStr} (${summary.alertLabel}) vào lúc ${summary.maxTimeLabel}.`,
      detail: `Các tuyến đường ven sông, rạch thấp tại ${station.province} có khả năng ngập nhẹ quanh khung giờ ${peakTimes}, đặc biệt nếu trùng mưa lớn.`,
    };
  } else {
    floodAdvisory = {
      category: 'Giao thông & Ngập úng',
      level: 'low',
      levelLabel: 'An toàn',
      summary: `Đỉnh triều lớn nhất ${maxStr} lúc ${summary.maxTimeLabel}, dưới ngưỡng cảnh báo.`,
      detail: `Giao thông đường bộ ven ${station.waterway} thuận lợi trong ngày, chưa ghi nhận nguy cơ ngập do triều cường.`,
    };
  }

  // 2. Aquaculture & Agriculture Advisory (Lấy / Xả nước ao tôm, vườn cây ăn trái)
  const isSpring = summary.lunar.tideCycleKey === 'spring';
  const aquaAdvisory: PracticalAdvisory = {
    category: 'Nuôi trồng thủy sản',
    level: isSpring ? 'high' : summary.lunar.tideCycleKey === 'moderate' ? 'medium' : 'low',
    levelLabel: isSpring ? 'Nước rong — Biên độ lớn' : summary.lunar.tideCycleKey === 'moderate' ? 'Thuận lợi thay nước' : 'Nước kém',
    summary: `Lấy nước tốt nhất gần đỉnh (${peakTimes}); xả đáy quanh chân triều (${lowTimes}).`,
    detail:
      station.seaInfluence === 'Biển Đông'
        ? `Biên độ triều đạt ${formatHeight(summary.tidalRange, unit)}. ${isSpring ? 'Kỳ nước rong lưu lượng trao đổi mạnh — nên kiểm tra độ mặn trước khi mở cống lấy nước.' : 'Thích hợp thay nước định kỳ cho ao nuôi vùng ven sông.'}`
        : `Chế độ nhật triều Biển Tây (biên độ ${formatHeight(summary.tidalRange, unit)}), nước lên xuống chậm, thuận lợi quản lý mực nước ao đầm.`,
  };

  // 3. Waterways & Navigation Advisory
  const strongCurrent = summary.tidalRange >= 2.6;
  const navAdvisory: PracticalAdvisory = {
    category: 'Tàu thuyền & Đánh bắt',
    level: strongCurrent ? 'medium' : 'low',
    levelLabel: strongCurrent ? 'Dòng chảy mạnh khi chuyển triều' : 'Tĩnh không & luồng ổn định',
    summary: `Mực nước thấp nhất ${minStr} lúc ${summary.minTimeLabel}; nước đứng quanh đỉnh và chân triều.`,
    detail: strongCurrent
      ? `Chênh lệch mực nước ${formatHeight(summary.tidalRange, unit)} tạo dòng triều chảy xiết ở giữa kỳ lên/xuống. Tàu tải trọng lớn lưu ý độ sâu luồng lúc ${lowTimes} và tĩnh không cầu lúc ${peakTimes}.`
      : `Chênh lệch triều ${formatHeight(summary.tidalRange, unit)} ở mức ôn hòa. Tàu thuyền ra vào ${station.waterway} thuận lợi, chú ý độ sâu cạn nhất quanh ${lowTimes}.`,
  };

  return [floodAdvisory, aquaAdvisory, navAdvisory];
}

/**
 * Export monthly tide schedule as UTF-8 CSV (with BOM for Excel Vietnamese compatibility).
 */
export function exportMonthlyScheduleCsv(
  station: TideStation,
  year: number,
  month: number,
  unit: HeightUnit
): string {
  const days = getMonthlyTideCalendar(station, year, month);
  const unitLabel = unit === 'cm' ? 'cm' : 'm';
  const header = [
    'Ngày Dương lịch',
    'Thứ',
    'Ngày Âm lịch',
    'Kỳ triều',
    `Đỉnh 1 (Giờ / ${unitLabel})`,
    `Đỉnh 2 (Giờ / ${unitLabel})`,
    `Chân 1 (Giờ / ${unitLabel})`,
    `Chân 2 (Giờ / ${unitLabel})`,
    `Cao nhất (${unitLabel})`,
    `Thấp nhất (${unitLabel})`,
    `Biên độ (${unitLabel})`,
    'Cảnh báo',
  ].join(',');

  const fmtExt = (ext?: TideExtremum) =>
    ext ? `${ext.timeLabel} (${formatHeightValueOnly(ext.height, unit)})` : '-';

  const rows = days.map((d) =>
    [
      d.dateStr,
      `"${d.weekdayLabel}"`,
      `"${formatLunarShort(d.lunar)}"`,
      `"${d.lunar.tideCycleLabel}"`,
      `"${fmtExt(d.highs[0])}"`,
      `"${fmtExt(d.highs[1])}"`,
      `"${fmtExt(d.lows[0])}"`,
      `"${fmtExt(d.lows[1])}"`,
      formatHeightValueOnly(d.maxHeight, unit),
      formatHeightValueOnly(d.minHeight, unit),
      formatHeightValueOnly(d.tidalRange, unit),
      `"${d.alertLabel}"`,
    ].join(',')
  );

  return '\uFEFF' + [header, ...rows].join('\n');
}
