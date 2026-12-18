import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, LocateFixed, ZoomIn, ZoomOut } from 'lucide-react';
import { TideStation } from '../data/stations';
import {
  TideExtremum,
  TideSample,
  HeightUnit,
  formatHeight,
  formatHeightValueOnly,
  formatMinutesToHHMM,
  classifyAlertLevel,
  getAlertShortLabel,
  parseDateStr,
} from '../utils/tideEngine';
import {
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  clampZoomScale,
  computeScrollLeftAfterZoom,
  computeScrollLeftForMinutes,
  getHourlyLabelStepMinutes,
  getPixelsPerHour,
  getScrollableChartWidth,
} from '../utils/chartZoom';

interface TideChartProps {
  station: TideStation;
  series: TideSample[];
  extrema: TideExtremum[];
  days: 1 | 3;
  onChangeDays: (days: 1 | 3) => void;
  unit: HeightUnit;
  currentMinutesOfDay?: number | null;
}

const CHART_HEIGHT = 290;
const PAD = { top: 44, right: 36, bottom: 40, left: 34 };
const PLOT_H = CHART_HEIGHT - PAD.top - PAD.bottom;

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function interpolateSampleAt(
  series: TideSample[],
  targetMinutes: number
): { height: number; rateCmPerHour: number; trend: 'rising' | 'falling' | 'slack' } | null {
  if (series.length === 0) return null;
  if (targetMinutes <= series[0].minutesFromStart) {
    return {
      height: Math.max(0, series[0].height),
      rateCmPerHour: series[0].rateCmPerHour,
      trend: series[0].trend,
    };
  }
  const last = series[series.length - 1];
  if (targetMinutes >= last.minutesFromStart) {
    return {
      height: Math.max(0, last.height),
      rateCmPerHour: last.rateCmPerHour,
      trend: last.trend,
    };
  }
  for (let i = 0; i < series.length - 1; i++) {
    const a = series[i];
    const b = series[i + 1];
    if (targetMinutes >= a.minutesFromStart && targetMinutes <= b.minutesFromStart) {
      const span = Math.max(1, b.minutesFromStart - a.minutesFromStart);
      const t = (targetMinutes - a.minutesFromStart) / span;
      const rate = a.rateCmPerHour + (b.rateCmPerHour - a.rateCmPerHour) * t;
      return {
        height: Math.max(0, a.height + (b.height - a.height) * t),
        rateCmPerHour: rate,
        trend: rate > 2 ? 'rising' : rate < -2 ? 'falling' : 'slack',
      };
    }
  }
  return null;
}

function findNearestSampleIndex(series: TideSample[], targetMinutes: number): number {
  if (series.length <= 1) return 0;
  let lo = 0;
  let hi = series.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].minutesFromStart < targetMinutes) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0) {
    const prevDiff = Math.abs(series[lo - 1].minutesFromStart - targetMinutes);
    const currDiff = Math.abs(series[lo].minutesFromStart - targetMinutes);
    if (prevDiff < currDiff) return lo - 1;
  }
  return lo;
}

function formatCompactChartVal(heightMeters: number, unit: HeightUnit): string {
  const safe = Math.max(0, heightMeters);
  if (unit === 'cm') return `${Math.round(safe * 100)}`;
  // Crisp 1-decimal or 2-decimal precision matching maritime tables
  return safe.toFixed(2);
}

export const TideChart: React.FC<TideChartProps> = ({
  station,
  series,
  extrema,
  days,
  onChangeDays,
  unit,
  currentMinutesOfDay = null,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(380);
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const totalMinutes = days * 1440;
  const pxPerHour = getPixelsPerHour(zoomScale);
  const svgWidth = getScrollableChartWidth(days, zoomScale, PAD.left, PAD.right, viewportWidth);
  const plotW = Math.max(100, svgWidth - PAD.left - PAD.right);

  // Refs for smooth pinch-to-zoom & drag scrolling without stale closures
  const zoomRef = useRef(zoomScale);
  zoomRef.current = zoomScale;
  const dimsRef = useRef({ plotW, svgWidth, viewportWidth, days, totalMinutes });
  dimsRef.current = { plotW, svgWidth, viewportWidth, days, totalMinutes };

  // Observe visible scroll viewport width
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setViewportWidth(w);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Scroll smoothly to focus on current time (or start of day) when station or 24h/72h changes
  const scrollToCurrentTime = useCallback(
    (smooth = true) => {
      const el = scrollRef.current;
      if (!el) return;
      const targetMin =
        currentMinutesOfDay !== null && currentMinutesOfDay >= 0 && currentMinutesOfDay <= totalMinutes
          ? currentMinutesOfDay
          : 0;
      const targetLeft = computeScrollLeftForMinutes(
        targetMin,
        totalMinutes,
        plotW,
        PAD.left,
        el.clientWidth || viewportWidth,
        svgWidth,
        0.34
      );
      if (smooth && typeof el.scrollTo === 'function') {
        el.scrollTo({ left: targetLeft, behavior: 'smooth' });
      } else {
        el.scrollLeft = targetLeft;
      }
    },
    [currentMinutesOfDay, totalMinutes, plotW, viewportWidth, svgWidth]
  );

  useEffect(() => {
    setSelectedIdx(null);
    const raf = requestAnimationFrame(() => {
      scrollToCurrentTime(false);
    });
    return () => cancelAnimationFrame(raf);
  }, [station.id, days]); // eslint-disable-line react-hooks/exhaustive-deps

  // Anchor-preserving zoom helper
  const applyZoom = useCallback((nextRawScale: number, anchorViewportX?: number) => {
    const el = scrollRef.current;
    const nextScale = clampZoomScale(nextRawScale);
    const prevScale = zoomRef.current;
    if (Math.abs(nextScale - prevScale) < 0.01) return;

    const { plotW: oldPlotW, viewportWidth: vw, days: d } = dimsRef.current;
    const actualVw = el?.clientWidth || vw;
    const oldScroll = el?.scrollLeft || 0;
    const anchorX = anchorViewportX ?? actualVw * 0.5;
    const newSvgW = getScrollableChartWidth(d, nextScale, PAD.left, PAD.right, actualVw);
    const newPlotW = Math.max(100, newSvgW - PAD.left - PAD.right);
    const nextScroll = computeScrollLeftAfterZoom(
      oldScroll,
      anchorX,
      oldPlotW,
      newPlotW,
      PAD.left,
      actualVw,
      newSvgW
    );

    setZoomScale(nextScale);
    requestAnimationFrame(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollLeft = nextScroll;
      }
    });
  }, []);

  // Two-finger pinch-to-zoom on mobile touchscreens & ctrl+wheel on trackpads
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    let pinch: {
      startDist: number;
      startScale: number;
      midViewportX: number;
    } | null = null;

    const distOf = (a: Touch, b: Touch) =>
      Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const midClientX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        pinch = {
          startDist: Math.max(12, distOf(e.touches[0], e.touches[1])),
          startScale: zoomRef.current,
          midViewportX: Math.max(0, Math.min(rect.width, midClientX - rect.left)),
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinch) {
        e.preventDefault();
        const curDist = Math.max(12, distOf(e.touches[0], e.touches[1]));
        const factor = curDist / pinch.startDist;
        applyZoom(pinch.startScale * factor, pinch.midViewportX);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinch = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const anchorX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        applyZoom(zoomRef.current * factor, anchorX);
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, [applyZoom]);

  // Desktop click-and-drag horizontal scrolling (feels identical to mobile swipe!)
  const dragRef = useRef<{ startX: number; startScrollLeft: number; moved: boolean } | null>(null);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !scrollRef.current) return;
    dragRef.current = {
      startX: e.clientX,
      startScrollLeft: scrollRef.current.scrollLeft,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current || !scrollRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 4) {
      dragRef.current.moved = true;
    }
    scrollRef.current.scrollLeft = dragRef.current.startScrollLeft - dx;
  };

  const handleMouseUpOrLeave = () => {
    dragRef.current = null;
    setIsDragging(false);
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragRef.current?.moved || !scrollRef.current || series.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * svgWidth;
    const ratio = Math.max(0, Math.min(1, (svgX - PAD.left) / plotW));
    const idx = findNearestSampleIndex(series, ratio * totalMinutes);
    setSelectedIdx((prev) => (prev === idx ? null : idx));
  };

  const scrollByViewport = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const delta = Math.max(200, el.clientWidth * 0.65) * dir;
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      el.scrollLeft += delta;
    }
  };

  // Vertical Y scale (strictly non-negative Số 0 Hải đồ with generous breathing room for labels)
  const { yMin, yMax } = useMemo(() => {
    let minVal = Infinity;
    let maxVal = 0;
    for (const s of series) {
      const h = Math.max(0, s.height);
      if (h < minVal) minVal = h;
      if (h > maxVal) maxVal = h;
    }
    if (!Number.isFinite(minVal)) minVal = 0;
    const effectiveMax = station.thresholds
      ? Math.max(maxVal, station.thresholds.bd3)
      : maxVal;
    const span = Math.max(0.65, effectiveMax - minVal);
    const paddedMin = Math.max(0, minVal - span * 0.22);
    const paddedMax = effectiveMax + span * 0.16;
    return { yMin: paddedMin, yMax: Math.max(paddedMin + 0.5, paddedMax) };
  }, [series, station.thresholds]);

  const toX = (minutes: number) => PAD.left + (minutes / Math.max(1, totalMinutes)) * plotW;
  const toY = (height: number) => {
    const safeH = Math.max(0, height);
    return PAD.top + PLOT_H - ((safeH - yMin) / Math.max(0.01, yMax - yMin)) * PLOT_H;
  };
  const plotBottomY = PAD.top + PLOT_H;

  const curvePoints = useMemo(
    () => series.map((s) => ({ x: toX(s.minutesFromStart), y: toY(Math.max(0, s.height)) })),
    [series, yMin, yMax, plotW, totalMinutes]
  );

  const linePath = useMemo(() => buildSmoothPath(curvePoints), [curvePoints]);
  const areaPath = useMemo(() => {
    if (curvePoints.length === 0) return '';
    const last = curvePoints[curvePoints.length - 1];
    const first = curvePoints[0];
    return `${linePath} L ${last.x.toFixed(1)} ${plotBottomY.toFixed(1)} L ${first.x.toFixed(1)} ${plotBottomY.toFixed(1)} Z`;
  }, [linePath, curvePoints, plotBottomY]);

  // Build clean collision-free hourly points & peak/low (NL / NR) badges
  const { hourlyMarkers, extremumMarkers } = useMemo(() => {
    const stepMin = getHourlyLabelStepMinutes(pxPerHour);
    const extItems = extrema
      .filter((ext) => ext.minutesFromStart >= 0 && ext.minutesFromStart <= totalMinutes)
      .map((ext) => ({
        ...ext,
        safeHeight: Math.max(0, ext.height),
        x: toX(ext.minutesFromStart),
        y: toY(Math.max(0, ext.height)),
      }));

    const hours: {
      minutes: number;
      x: number;
      y: number;
      height: number;
      timeText: string;
      dayHeader: string | null;
      suppressValueLabel: boolean;
      attachedExtremum: (typeof extItems)[number] | null;
    }[] = [];

    for (let m = 0; m <= totalMinutes; m += stepMin) {
      if (m === totalMinutes && days === 1) continue; // Keep 0h..23h clean just like the clip
      const interp = interpolateSampleAt(series, m);
      if (!interp) continue;
      const x = toX(m);
      const y = toY(interp.height);
      const hourOfDay = Math.floor((m % 1440) / 60);
      const minOfHour = m % 60;
      const timeText =
        minOfHour === 0
          ? `${hourOfDay}h`
          : `${hourOfDay}:${String(minOfHour).padStart(2, '0')}`;

      let dayHeader: string | null = null;
      if (days === 3 && m % 1440 === 0 && m < totalMinutes) {
        const sample = series.find((s) => s.minutesFromStart === m);
        if (sample) {
          const { day, month } = parseDateStr(sample.dateStr);
          dayHeader = `Ngày ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
        }
      }

      // Check if an extremum is very close (<= 15 min): attach NL/NR right to this hour
      // Or nearby (< 40px): suppress the regular hourly number so the exact peak/trough label shines cleanly
      let attachedExtremum: (typeof extItems)[number] | null = null;
      let suppressValueLabel = false;
      for (const ext of extItems) {
        const minDiff = Math.abs(ext.minutesFromStart - m);
        const pxDiff = Math.abs(ext.x - x);
        if (minDiff <= 15) {
          attachedExtremum = ext;
          break;
        }
        if (pxDiff < 38) {
          suppressValueLabel = true;
        }
      }

      hours.push({
        minutes: m,
        x,
        y,
        height: interp.height,
        timeText,
        dayHeader,
        suppressValueLabel,
        attachedExtremum,
      });
    }

    // Standalone extrema that weren't attached to an integer hour
    const attachedKeys = new Set(
      hours
        .filter((h) => h.attachedExtremum)
        .map((h) => `${h.attachedExtremum!.type}-${h.attachedExtremum!.minutesFromStart}`)
    );
    const standaloneExtrema = extItems.filter(
      (ext) => !attachedKeys.has(`${ext.type}-${ext.minutesFromStart}`)
    );

    return { hourlyMarkers: hours, extremumMarkers: standaloneExtrema };
  }, [series, extrema, days, totalMinutes, pxPerHour, plotW, yMin, yMax]);

  // Live current-time point
  const currentPoint = useMemo(() => {
    if (currentMinutesOfDay === null || currentMinutesOfDay < 0 || currentMinutesOfDay > totalMinutes) {
      return null;
    }
    const interp = interpolateSampleAt(series, currentMinutesOfDay);
    if (!interp) return null;
    return {
      minutes: currentMinutesOfDay,
      x: toX(currentMinutesOfDay),
      y: toY(interp.height),
      height: interp.height,
      rateCmPerHour: interp.rateCmPerHour,
      trend: interp.trend,
      timeLabel: formatMinutesToHHMM(currentMinutesOfDay),
    };
  }, [currentMinutesOfDay, totalMinutes, series, yMin, yMax, plotW]);

  // Selected (tapped/clicked) sample
  const activeSample = selectedIdx !== null ? series[selectedIdx] ?? null : null;
  const activeAlert = activeSample ? classifyAlertLevel(station, activeSample.height) : 'normal';

  // Primary-day extrema summary for the top-right header (just like the clip!)
  const primaryDayExtrema = useMemo(() => {
    const day0 = extrema.filter((e) => e.minutesFromStart >= 0 && e.minutesFromStart < 1440);
    const highs = day0.filter((e) => e.type === 'high');
    const lows = day0.filter((e) => e.type === 'low');
    return [...highs, ...lows].slice(0, 4);
  }, [extrema]);

  // Hero display values (active tapped point > live current point > highest peak of day)
  const heroDisplay = useMemo(() => {
    if (activeSample) {
      return {
        height: Math.max(0, activeSample.height),
        trend: activeSample.trend,
        rateCmPerHour: activeSample.rateCmPerHour,
        subtitle:
          days === 3
            ? `Lúc ${activeSample.timeLabel} · ${activeSample.dateStr.slice(8, 10)}/${activeSample.dateStr.slice(5, 7)}`
            : `Mực nước lúc ${activeSample.timeLabel}`,
      };
    }
    if (currentPoint) {
      return {
        height: currentPoint.height,
        trend: currentPoint.trend,
        rateCmPerHour: currentPoint.rateCmPerHour,
        subtitle: `Hiện tại (${currentPoint.timeLabel})`,
      };
    }
    const firstHigh = primaryDayExtrema.find((e) => e.type === 'high') ?? series[0];
    return {
      height: firstHigh ? Math.max(0, firstHigh.height) : 0,
      trend: 'slack' as const,
      rateCmPerHour: 0,
      subtitle: 'Đỉnh triều cao nhất ngày',
    };
  }, [activeSample, currentPoint, primaryDayExtrema, series, days]);

  // Threshold lines visible within Y range
  const thresholdLines = useMemo(() => {
    if (!station.thresholds) return [];
    const raw = [
      { key: 'bd3', val: station.thresholds.bd3, label: 'BĐ III', color: '#FB7185' },
      { key: 'bd2', val: station.thresholds.bd2, label: 'BĐ II', color: '#FB923C' },
      { key: 'bd1', val: station.thresholds.bd1, label: 'BĐ I', color: '#FBBF24' },
    ].filter((th) => th.val >= yMin && th.val <= yMax);

    let lastLabelY = -Infinity;
    return raw.map((th) => {
      const y = toY(th.val);
      const labelY = Math.max(y, lastLabelY + 15);
      lastLabelY = labelY;
      return { ...th, y, labelY };
    });
  }, [station.thresholds, yMin, yMax]);

  const bd1Y = station.thresholds ? toY(station.thresholds.bd1) : PAD.top - 10;
  const bd3Y = station.thresholds ? toY(station.thresholds.bd3) : PAD.top - 10;
  const pctInPlot = (yPos: number) =>
    `${Math.max(0, Math.min(100, ((yPos - PAD.top) / PLOT_H) * 100)).toFixed(2)}%`;

  // Subtle decorative ocean wave layers spanning full SVG width
  const waveBackdropPath = useMemo(() => {
    const segW = 140;
    const count = Math.ceil(svgWidth / segW) + 2;
    let d1 = `M 0 ${CHART_HEIGHT - 68}`;
    let d2 = `M 0 ${CHART_HEIGHT - 38}`;
    for (let i = 0; i < count; i++) {
      const x1 = i * segW + segW * 0.5;
      const x2 = (i + 1) * segW;
      const dy1 = i % 2 === 0 ? -9 : 9;
      const dy2 = i % 2 === 0 ? 7 : -7;
      d1 += ` Q ${x1} ${CHART_HEIGHT - 68 + dy1}, ${x2} ${CHART_HEIGHT - 68}`;
      d2 += ` Q ${x1} ${CHART_HEIGHT - 38 + dy2}, ${x2} ${CHART_HEIGHT - 38}`;
    }
    d1 += ` L ${svgWidth} ${CHART_HEIGHT} L 0 ${CHART_HEIGHT} Z`;
    d2 += ` L ${svgWidth} ${CHART_HEIGHT} L 0 ${CHART_HEIGHT} Z`;
    return { d1, d2 };
  }, [svgWidth]);

  const trendBadgeLabel =
    heroDisplay.trend === 'rising'
      ? 'Nước đang lên'
      : heroDisplay.trend === 'falling'
      ? 'Nước đang rút'
      : 'Nước đang đứng';

  return (
    <section
      aria-label="Biểu đồ đường cong thủy triều"
      className="rounded-2xl overflow-hidden border border-[#183D66] bg-gradient-to-b from-[#0A2544] via-[#0F335B] to-[#0B223D] text-white shadow-sm"
    >
      {/* Top Ocean Hero Summary Band (inspired by marine tide card) */}
      <div className="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight text-white">
              {formatHeight(heroDisplay.height, unit)}
            </span>
            {activeSample && (
              <span className="text-xs font-mono text-sky-200/90">
                ({activeSample.timeLabel})
              </span>
            )}
          </div>
          <h2 className="text-sm sm:text-base font-semibold text-white/95 mt-0.5 truncate">
            {station.name}
          </h2>
          <p className="text-xs text-sky-200/75 truncate">
            {station.province} · {station.waterway}
          </p>
        </div>

        {/* Right: Rising/Falling Status + High/Low Extrema List */}
        <div className="flex flex-col items-end gap-1.5 ml-auto text-right">
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
              heroDisplay.trend === 'rising'
                ? 'bg-amber-400/15 text-amber-300 border-amber-300/35'
                : heroDisplay.trend === 'falling'
                ? 'bg-teal-400/15 text-teal-200 border-teal-300/35'
                : 'bg-sky-400/15 text-sky-200 border-sky-300/30'
            }`}
          >
            {trendBadgeLabel}
          </span>
          <div className="space-y-0.5 text-xs font-mono tabular-nums text-sky-100/90">
            {primaryDayExtrema.map((ext) => (
              <div key={`${ext.type}-${ext.minutesFromStart}`}>
                <span className={ext.type === 'high' ? 'text-sky-200/90' : 'text-sky-300/75'}>
                  {ext.type === 'high' ? 'Nước lớn' : 'Nước ròng'}{' '}
                </span>
                <span className="text-white/95 font-medium">{ext.timeLabel}</span>
                <span className="text-sky-300/70"> - </span>
                <span
                  className={
                    ext.alertLevel === 'bd3'
                      ? 'text-rose-300 font-semibold'
                      : ext.alertLevel === 'bd1' || ext.alertLevel === 'bd2'
                      ? 'text-amber-300 font-semibold'
                      : 'text-white font-semibold'
                  }
                >
                  {formatHeight(Math.max(0, ext.height), unit)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Toolbar: Swipe hint / Probe Readout + Zoom + 24h/72h */}
      <div className="px-4 sm:px-5 py-2 border-t border-white/10 bg-[#081D36]/55 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] sm:text-xs text-sky-200/80 min-w-0">
          {activeSample ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums text-white">
              <span className="text-amber-300 font-semibold">
                {days === 3
                  ? `${activeSample.dateStr.slice(8, 10)}/${activeSample.dateStr.slice(5, 7)} · ${activeSample.timeLabel}`
                  : `Lúc ${activeSample.timeLabel}`}
              </span>
              <span>{formatHeight(Math.max(0, activeSample.height), unit)}</span>
              <span className="text-sky-200">
                {activeSample.rateCmPerHour > 2
                  ? `▲ +${Math.abs(activeSample.rateCmPerHour).toFixed(0)} cm/h`
                  : activeSample.rateCmPerHour < -2
                  ? `▼ -${Math.abs(activeSample.rateCmPerHour).toFixed(0)} cm/h`
                  : '— Đứng nước'}
              </span>
              {station.thresholds && (
                <span
                  className={
                    activeAlert === 'bd3'
                      ? 'text-rose-300 font-semibold'
                      : activeAlert !== 'normal'
                      ? 'text-amber-300 font-semibold'
                      : 'text-sky-300/80'
                  }
                >
                  {activeAlert !== 'normal'
                    ? getAlertShortLabel(activeAlert)
                    : `Cách BĐ I: ${formatHeight(
                        Math.max(0, station.thresholds.bd1 - activeSample.height),
                        unit
                      )}`}
                </span>
              )}
            </div>
          ) : (
            <span>← Kéo ngang qua lại để xem từng giờ · Chạm điểm để xem chi tiết →</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
          {currentPoint && (
            <button
              type="button"
              onClick={() => scrollToCurrentTime(true)}
              aria-label="Cuộn tới giờ hiện tại"
              data-testid="chart-jump-now"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-[11px] font-medium text-sky-100 transition-colors"
            >
              <LocateFixed className="w-3.5 h-3.5 text-cyan-300" />
              <span className="hidden xs:inline sm:inline">Hiện tại</span>
            </button>
          )}

          {/* Zoom Controls */}
          <div
            role="group"
            aria-label="Thu phóng biểu đồ"
            className="flex items-center gap-0.5 p-0.5 bg-white/10 rounded-lg"
          >
            <button
              type="button"
              onClick={() => applyZoom(zoomScale - 0.25)}
              disabled={zoomScale <= MIN_ZOOM_SCALE + 0.02}
              aria-label="Thu nhỏ biểu đồ"
              data-testid="chart-zoom-out"
              className="flex items-center justify-center min-w-[30px] min-h-[28px] rounded-md text-sky-100 hover:bg-white/15 disabled:opacity-35 transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span
              data-testid="chart-zoom-level"
              className="px-1 text-[11px] font-mono tabular-nums text-sky-100/95 min-w-[34px] text-center"
            >
              {zoomScale.toFixed(1)}x
            </span>
            <button
              type="button"
              onClick={() => applyZoom(zoomScale + 0.25)}
              disabled={zoomScale >= MAX_ZOOM_SCALE - 0.02}
              aria-label="Phóng to biểu đồ"
              data-testid="chart-zoom-in"
              className="flex items-center justify-center min-w-[30px] min-h-[28px] rounded-md text-sky-100 hover:bg-white/15 disabled:opacity-35 transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Desktop quick horizontal scroll buttons (cleanly in toolbar, never covering data) */}
          <div
            role="group"
            aria-label="Cuộn ngang biểu đồ"
            className="hidden sm:flex items-center gap-0.5 p-0.5 bg-white/10 rounded-lg"
          >
            <button
              type="button"
              onClick={() => scrollByViewport(-1)}
              aria-label="Kéo biểu đồ sang trái"
              data-testid="chart-scroll-left"
              className="flex items-center justify-center min-w-[28px] min-h-[28px] rounded-md text-sky-100 hover:bg-white/15 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => scrollByViewport(1)}
              aria-label="Kéo biểu đồ sang phải"
              data-testid="chart-scroll-right"
              className="flex items-center justify-center min-w-[28px] min-h-[28px] rounded-md text-sky-100 hover:bg-white/15 transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 24h / 72h Switch */}
          <div
            role="group"
            aria-label="Khung thời gian biểu đồ"
            className="flex items-center gap-0.5 p-0.5 bg-white/10 rounded-lg"
          >
            <button
              type="button"
              onClick={() => onChangeDays(1)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                days === 1
                  ? 'bg-white text-[#0C2340] shadow-xs'
                  : 'text-sky-100/85 hover:text-white'
              }`}
            >
              24 giờ
            </button>
            <button
              type="button"
              onClick={() => onChangeDays(3)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                days === 3
                  ? 'bg-white text-[#0C2340] shadow-xs'
                  : 'text-sky-100/85 hover:text-white'
              }`}
            >
              72 giờ
            </button>
          </div>
        </div>
      </div>

      {/* Large Horizontally-Scrollable Ocean Wave Chart */}
      <div className="relative">
        {/* Lightweight right-edge threshold text indicators (desktop only so mobile hourly numbers stay 100% clear) */}
        {thresholdLines.length > 0 && (
          <div className="pointer-events-none hidden sm:block absolute inset-y-0 right-1 z-10 w-12">
            <svg
              viewBox={`0 0 48 ${CHART_HEIGHT}`}
              className="w-full h-full"
              aria-hidden="true"
            >
              {thresholdLines.map((th) => (
                <text
                  key={`sticky-${th.key}`}
                  x={45}
                  y={th.labelY + 3}
                  textAnchor="end"
                  fill={th.color}
                  opacity={0.85}
                  className="text-[9.5px] font-mono font-bold"
                >
                  {th.label}
                </text>
              ))}
            </svg>
          </div>
        )}

        {/* Native Smooth Horizontal Scroll Viewport */}
        <div
          ref={scrollRef}
          data-testid="tide-scroll-container"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUpOrLeave}
          onMouseLeave={handleMouseUpOrLeave}
          className={`overflow-x-auto overscroll-x-contain select-none [scrollbar-width:thin] [scrollbar-color:rgba(148,163,184,0.35)_transparent] ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <svg
            width={svgWidth}
            height={CHART_HEIGHT}
            viewBox={`0 0 ${svgWidth} ${CHART_HEIGHT}`}
            className="block max-w-none"
            role="img"
            aria-label={`Biểu đồ mực nước trạm ${station.name} trong ${days === 1 ? '24 giờ' : '72 giờ'}`}
            data-testid="tide-curve-svg"
            onClick={handleSvgClick}
          >
            <defs>
              {/* Deep atmospheric ocean water gradient */}
              <linearGradient id="oceanBgGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0C2A4B" stopOpacity="0.95" />
                <stop offset="48%" stopColor="#14406B" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#0A233E" stopOpacity="0.98" />
              </linearGradient>

              {/* Soft luminous fill under the golden tide curve */}
              <linearGradient
                id="tideGoldenArea"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1={PAD.top}
                x2="0"
                y2={plotBottomY}
              >
                <stop offset="0%" stopColor="#FACC15" stopOpacity="0.26" />
                <stop offset="38%" stopColor="#38BDF8" stopOpacity="0.22" />
                <stop offset="85%" stopColor="#0284C7" stopOpacity="0.10" />
                <stop offset="100%" stopColor="#0C2340" stopOpacity="0.02" />
              </linearGradient>

              {/* Threshold-aware luminous golden curve stroke */}
              <linearGradient
                id="tideGoldenStroke"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1={PAD.top}
                x2="0"
                y2={plotBottomY}
              >
                {station.thresholds ? (
                  <>
                    <stop offset="0%" stopColor="#FB7185" />
                    <stop offset={pctInPlot(bd3Y)} stopColor="#FB7185" />
                    <stop offset={pctInPlot(bd1Y)} stopColor="#F59E0B" />
                    <stop
                      offset={pctInPlot(Math.min(plotBottomY, bd1Y + 6))}
                      stopColor="#FACC15"
                    />
                    <stop offset="100%" stopColor="#EAB308" />
                  </>
                ) : (
                  <>
                    <stop offset="0%" stopColor="#FDE047" />
                    <stop offset="100%" stopColor="#EAB308" />
                  </>
                )}
              </linearGradient>

              {/* Subtle ocean wave layer gradients */}
              <linearGradient id="oceanWave1" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.13" />
                <stop offset="100%" stopColor="#0C2A4B" stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id="oceanWave2" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.10" />
                <stop offset="100%" stopColor="#081C34" stopOpacity="0.06" />
              </linearGradient>

              <filter id="textGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="1" stdDeviation="1.4" floodColor="#041120" floodOpacity="0.75" />
              </filter>
            </defs>

            {/* Full Ocean Canvas Background */}
            <rect x={0} y={0} width={svgWidth} height={CHART_HEIGHT} fill="url(#oceanBgGrad)" />

            {/* Subtle Night-Time Atmospheric Shading (18:00–06:00) */}
            {Array.from({ length: days }, (_, d) => {
              const start = d * 1440;
              return (
                <g key={`night-bands-${d}`}>
                  <rect
                    x={toX(start)}
                    y={0}
                    width={Math.max(0, toX(start + 360) - toX(start))}
                    height={CHART_HEIGHT}
                    fill="#04101F"
                    opacity={0.22}
                  />
                  <rect
                    x={toX(start + 1080)}
                    y={0}
                    width={Math.max(0, toX(start + 1440) - toX(start + 1080))}
                    height={CHART_HEIGHT}
                    fill="#04101F"
                    opacity={0.22}
                  />
                </g>
              );
            })}

            {/* Layered Subtle Sea Wave Texture Backdrop */}
            <path d={waveBackdropPath.d1} fill="url(#oceanWave1)" />
            <path d={waveBackdropPath.d2} fill="url(#oceanWave2)" />

            {/* Subtle Flood Alert Reference Lines (BĐ I, II, III) */}
            {thresholdLines.map((th) => (
              <line
                key={`line-${th.key}`}
                x1={0}
                x2={svgWidth}
                y1={th.y}
                y2={th.y}
                stroke={th.color}
                strokeWidth={1}
                strokeDasharray="6 6"
                opacity={0.48}
              />
            ))}

            {/* Smooth Tide Water Area Fill & Luminous Golden Curve */}
            <path d={areaPath} fill="url(#tideGoldenArea)" />
            <path
              d={linePath}
              fill="none"
              stroke="#FACC15"
              strokeWidth={7}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.14}
            />
            <path
              d={linePath}
              fill="none"
              stroke="url(#tideGoldenStroke)"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Hourly Vertical Dashed Drop Lines, Glowing Dots, Big Numbers & Bottom Hour Labels */}
            {hourlyMarkers.map((hm) => {
              const attached = hm.attachedExtremum;
              const isHighExt = attached?.type === 'high';
              const isLowExt = attached?.type === 'low';
              const valY = Math.max(26, hm.y - 14);
              const badgeY = Math.max(12, valY - 15);

              return (
                <g key={`hour-${hm.minutes}`}>
                  {/* Day boundary header in 72h mode */}
                  {hm.dayHeader && (
                    <g>
                      <line
                        x1={hm.x}
                        x2={hm.x}
                        y1={0}
                        y2={plotBottomY + 8}
                        stroke="#7DD3FC"
                        strokeWidth={1}
                        strokeDasharray="4 4"
                        opacity={0.35}
                      />
                      <rect
                        x={hm.x + 6}
                        y={8}
                        width={76}
                        height={18}
                        rx={4}
                        fill="#091D35"
                        fillOpacity={0.85}
                        stroke="#38BDF8"
                        strokeOpacity={0.35}
                        strokeWidth={0.8}
                      />
                      <text
                        x={hm.x + 44}
                        y={20}
                        textAnchor="middle"
                        className="fill-sky-200 text-[10.5px] font-mono font-semibold"
                      >
                        {hm.dayHeader}
                      </text>
                    </g>
                  )}

                  {/* Vertical dashed guide line from curve dot down to hour label */}
                  <line
                    x1={hm.x}
                    x2={hm.x}
                    y1={hm.y + 4}
                    y2={plotBottomY + 8}
                    stroke="#CBD5E1"
                    strokeWidth={1}
                    strokeDasharray="2.5 3.5"
                    opacity={attached ? 0.45 : 0.28}
                  />

                  {/* Glowing dot on the curve */}
                  {attached && (
                    <circle
                      cx={hm.x}
                      cy={hm.y}
                      r={7.5}
                      fill={isHighExt ? '#FB7185' : '#38BDF8'}
                      fillOpacity={0.22}
                    />
                  )}
                  <circle
                    cx={hm.x}
                    cy={hm.y}
                    r={attached ? 4.2 : 3.2}
                    fill={attached ? '#FEF08A' : '#FDE047'}
                    stroke="#0A2544"
                    strokeWidth={1.3}
                  />

                  {/* Big Crisp Value directly above the dot (unless deferred to nearby exact peak/trough) */}
                  {!hm.suppressValueLabel && (
                    <g filter="url(#textGlow)">
                      {(isHighExt || isLowExt) && (
                        <text
                          x={hm.x}
                          y={badgeY}
                          textAnchor="middle"
                          fill="#FB7185"
                          className="text-[11px] font-bold tracking-wide"
                        >
                          {isHighExt ? 'NL' : 'NR'}
                        </text>
                      )}
                      <text
                        x={hm.x}
                        y={valY}
                        textAnchor="middle"
                        className={`font-mono tabular-nums ${
                          attached
                            ? 'fill-white text-[14px] font-bold'
                            : 'fill-white/95 text-[13px] font-semibold'
                        }`}
                      >
                        {formatCompactChartVal(attached ? attached.safeHeight : hm.height, unit)}
                      </text>
                    </g>
                  )}

                  {/* Bottom Hour Label (0h, 1h, 2h...) */}
                  <text
                    x={hm.x}
                    y={CHART_HEIGHT - 14}
                    textAnchor="middle"
                    className="fill-sky-100/90 text-[13px] font-medium font-mono tabular-nums"
                  >
                    {hm.timeText}
                  </text>
                </g>
              );
            })}

            {/* Standalone Peak (NL) & Trough (NR) Markers when between integer hours (e.g. 05:30, 12:40) */}
            {extremumMarkers.map((ext) => {
              const isHigh = ext.type === 'high';
              const valY = Math.max(26, ext.y - 14);
              const badgeY = Math.max(12, valY - 15);
              return (
                <g key={`ext-${ext.type}-${ext.minutesFromStart}`}>
                  <line
                    x1={ext.x}
                    x2={ext.x}
                    y1={ext.y + 4}
                    y2={plotBottomY + 6}
                    stroke="#FB7185"
                    strokeWidth={1}
                    strokeDasharray="2.5 3.5"
                    opacity={0.42}
                  />
                  <circle
                    cx={ext.x}
                    cy={ext.y}
                    r={8}
                    fill={isHigh ? '#FB7185' : '#38BDF8'}
                    fillOpacity={0.22}
                  />
                  <circle
                    cx={ext.x}
                    cy={ext.y}
                    r={4.3}
                    fill="#FFFFFF"
                    stroke={isHigh ? '#FB7185' : '#FACC15'}
                    strokeWidth={2}
                  />
                  <g filter="url(#textGlow)">
                    <text
                      x={ext.x}
                      y={badgeY}
                      textAnchor="middle"
                      fill="#FB7185"
                      className="text-[11px] font-bold tracking-wide"
                    >
                      {isHigh ? 'NL' : 'NR'}
                    </text>
                    <text
                      x={ext.x}
                      y={valY}
                      textAnchor="middle"
                      className="fill-white text-[14px] font-mono font-bold tabular-nums"
                    >
                      {formatCompactChartVal(ext.safeHeight, unit)}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Live Current-Time Vertical Indicator & Cyan Pulse Dot */}
            {currentPoint && (
              <g className="pointer-events-none">
                <line
                  x1={currentPoint.x}
                  x2={currentPoint.x}
                  y1={24}
                  y2={plotBottomY + 8}
                  stroke="#22D3EE"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                  opacity={0.85}
                />
                <circle
                  cx={currentPoint.x}
                  cy={currentPoint.y}
                  r={10}
                  fill="#22D3EE"
                  fillOpacity={0.22}
                />
                <circle
                  cx={currentPoint.x}
                  cy={currentPoint.y}
                  r={4.8}
                  fill="#22D3EE"
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
                <g transform={`translate(${currentPoint.x}, 14)`}>
                  <rect
                    x={-36}
                    y={-9}
                    width={72}
                    height={17}
                    rx={8.5}
                    fill="#0891B2"
                    stroke="#67E8F9"
                    strokeOpacity={0.5}
                    strokeWidth={0.8}
                  />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    className="fill-white text-[9.5px] font-semibold"
                  >
                    Hiện tại
                  </text>
                </g>
              </g>
            )}

            {/* Selected (Tapped/Clicked) Sample Beam & Highlight */}
            {activeSample && (() => {
              const px = toX(activeSample.minutesFromStart);
              const py = toY(Math.max(0, activeSample.height));
              return (
                <g className="pointer-events-none">
                  <line
                    x1={px}
                    x2={px}
                    y1={PAD.top - 10}
                    y2={plotBottomY + 8}
                    stroke="#FDE047"
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                    opacity={0.9}
                  />
                  <circle cx={px} cy={py} r={10} fill="#FDE047" fillOpacity={0.25} />
                  <circle
                    cx={px}
                    cy={py}
                    r={5.2}
                    fill="#FACC15"
                    stroke="#FFFFFF"
                    strokeWidth={2.2}
                  />
                </g>
              );
            })()}
          </svg>
        </div>
      </div>

      {/* Compact Marine Footer Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5 bg-[#071A30] border-t border-white/10 text-[11px] sm:text-xs text-sky-200/80">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            <span className="font-bold text-rose-400 mr-1">NL</span>
            Nước lớn (Đỉnh)
          </span>
          <span>
            <span className="font-bold text-rose-400 mr-1">NR</span>
            Nước ròng (Chân)
          </span>
          <span>
            <span className="inline-block w-3 h-0.5 bg-amber-300 align-middle mr-1.5" />
            Mực nước ({station.datumShort})
          </span>
          {station.thresholds && (
            <span className="text-sky-200/70">
              BĐ I ({formatHeight(station.thresholds.bd1, unit)}) · BĐ II (
              {formatHeight(station.thresholds.bd2, unit)}) · BĐ III (
              {formatHeight(station.thresholds.bd3, unit)})
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] text-sky-300/70">Giờ Việt Nam (UTC+7)</span>
      </div>
    </section>
  );
};
