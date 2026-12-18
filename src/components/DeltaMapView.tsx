import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react';
import {
  KTTV_NAM_BO_OFFICES,
  KttvOfficeId,
  TIDE_STATIONS,
  TideStation,
  getKttvOfficeById,
  getStationById,
} from '../data/stations';
import {
  HeightUnit,
  classifyAlertLevel,
  evaluateTideHeightAt,
  evaluateTideRateCmPerHour,
  formatHeight,
  formatHeightValueOnly,
  formatMinutesToHHMM,
  getAlertLabel,
  getDailyTideSummary,
} from '../utils/tideEngine';
import {
  applyPinchGesture,
  computeMapViewBox,
  MAP_MAX_SCALE,
  MAP_MIN_SCALE,
  MapTransform,
  panMapBy,
  Point2D,
  zoomMapAtPoint,
} from '../utils/mapViewport';

interface DeltaMapViewProps {
  selectedStationId: string;
  onSelectStation: (stationId: string) => void;
  selectedOfficeId: KttvOfficeId | 'all';
  onSelectOfficeId: (officeId: KttvOfficeId | 'all') => void;
  onOpenDailyView: (stationId: string) => void;
  dateStr: string;
  initialMinutes: number;
  unit: HeightUnit;
}

/**
 * Stations in tightly packed clusters whose text labels appear on hover, selection,
 * or when filtering by their managing Đài KTTV so the 36-station overview stays overlap-free.
 */
const DENSE_CLUSTER_STATION_IDS = new Set<string>([
  'ben-luc',
  'vam-lang',
  'cho-lach',
  'my-hoa',
  'an-thuan',
  'dai-ngai',
]);

const LABEL_OFFSETS: Record<
  string,
  { dx: number; dy: number; anchor: 'start' | 'middle' | 'end' }
> = {
  'tan-chau': { dx: 10, dy: -8, anchor: 'start' },
  'chau-doc': { dx: -10, dy: -4, anchor: 'end' },
  'vam-nao': { dx: -10, dy: 4, anchor: 'end' },
  'cao-lanh': { dx: 10, dy: 0, anchor: 'start' },
  'long-xuyen': { dx: -10, dy: 4, anchor: 'end' },
  'moc-hoa': { dx: -10, dy: 2, anchor: 'end' },
  'go-dau': { dx: -10, dy: -2, anchor: 'end' },
  'tan-an': { dx: -10, dy: 2, anchor: 'end' },
  'ben-luc': { dx: 10, dy: -6, anchor: 'start' },
  'vi-thanh': { dx: -10, dy: 8, anchor: 'end' },
  'phung-hiep': { dx: -4, dy: 18, anchor: 'end' },
  'thu-dau-mot': { dx: 0, dy: -16, anchor: 'middle' },
  'bien-hoa': { dx: 10, dy: 0, anchor: 'start' },
  'phu-an': { dx: 10, dy: 0, anchor: 'start' },
  'nha-be': { dx: 10, dy: 4, anchor: 'start' },
  'long-tau-rung-sac': { dx: 10, dy: -14, anchor: 'start' },
  'vung-tau': { dx: 12, dy: 6, anchor: 'start' },
  'my-tho': { dx: -8, dy: -14, anchor: 'end' },
  'my-thuan': { dx: -10, dy: 4, anchor: 'end' },
  'cho-lach': { dx: 0, dy: -18, anchor: 'middle' },
  'my-hoa': { dx: 10, dy: -6, anchor: 'start' },
  'an-thuan': { dx: 10, dy: -2, anchor: 'start' },
  'vam-lang': { dx: 10, dy: -8, anchor: 'start' },
  'vam-kenh': { dx: 10, dy: 8, anchor: 'start' },
  'ben-trai': { dx: 10, dy: 6, anchor: 'start' },
  'tra-vinh': { dx: -10, dy: 4, anchor: 'end' },
  'can-tho': { dx: -10, dy: -2, anchor: 'end' },
  'dai-ngai': { dx: 10, dy: 0, anchor: 'start' },
  'tran-de': { dx: 10, dy: 4, anchor: 'start' },
  'ganh-hao': { dx: 10, dy: 6, anchor: 'start' },
  'tp-ca-mau': { dx: 0, dy: -16, anchor: 'middle' },
  'nam-can': { dx: 10, dy: 6, anchor: 'start' },
  'rach-gia': { dx: -10, dy: 4, anchor: 'end' },
  'ha-tien': { dx: -10, dy: -4, anchor: 'end' },
  'phu-quoc': { dx: 0, dy: -22, anchor: 'middle' },
  'song-doc': { dx: -10, dy: 4, anchor: 'end' },
};

export const DeltaMapView: React.FC<DeltaMapViewProps> = ({
  selectedStationId,
  onSelectStation,
  selectedOfficeId,
  onSelectOfficeId,
  onOpenDailyView,
  dateStr,
  initialMinutes,
  unit,
}) => {
  const [simMinutes, setSimMinutes] = useState(
    Math.round(initialMinutes / 15) * 15
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [hoveredStationId, setHoveredStationId] = useState<string | null>(null);
  const [mapTransform, setMapTransform] = useState<MapTransform>({
    scale: 1,
    tx: 0,
    ty: 0,
  });
  const [isPanning, setIsPanning] = useState(false);
  const [viewportSize, setViewportSize] = useState({ width: 720, height: 550 });

  const mapViewportRef = useRef<HTMLDivElement | null>(null);
  const mapTransformRef = useRef<MapTransform>(mapTransform);
  mapTransformRef.current = mapTransform;

  useEffect(() => {
    const el = mapViewportRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    syncSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncSize);
    return () => window.removeEventListener('resize', syncSize);
  }, []);

  const activePointersRef = useRef<Map<number, Point2D>>(new Map());
  const dragStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTransform: MapTransform;
  } | null>(null);
  const pinchStartRef = useRef<{
    id1: number;
    id2: number;
    p1: Point2D;
    p2: Point2D;
    startTransform: MapTransform;
  } | null>(null);
  const didDragRef = useRef(false);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const getViewportSize = useCallback(() => {
    const el = mapViewportRef.current;
    if (!el) return { width: 720, height: 550 };
    const rect = el.getBoundingClientRect();
    return {
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
    };
  }, []);

  const handleZoomByFactor = useCallback(
    (factor: number, focalPoint?: Point2D) => {
      const { width, height } = getViewportSize();
      const ax = focalPoint ? focalPoint.x : width / 2;
      const ay = focalPoint ? focalPoint.y : height / 2;
      setMapTransform((prev) =>
        zoomMapAtPoint(prev, prev.scale * factor, ax, ay, width, height)
      );
    },
    [getViewportSize]
  );

  const handleResetMapZoom = useCallback(() => {
    setMapTransform({ scale: 1, tx: 0, ty: 0 });
  }, []);

  // Mouse wheel zoom centered on cursor (desktop map-app feel)
  useEffect(() => {
    const el = mapViewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const anchorX = e.clientX - rect.left;
      const anchorY = e.clientY - rect.top;
      const zoomStep = e.deltaY < 0 ? 1.22 : 1 / 1.22;
      setMapTransform((prev) =>
        zoomMapAtPoint(
          prev,
          prev.scale * zoomStep,
          anchorX,
          anchorY,
          Math.max(1, rect.width),
          Math.max(1, rect.height)
        )
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const toLocalPoint = (clientX: number, clientY: number): Point2D => {
    const el = mapViewportRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  const handleMapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Let floating zoom control buttons handle their own clicks
    if ((e.target as HTMLElement).closest('[data-map-control="true"]')) {
      return;
    }

    const pt = toLocalPoint(e.clientX, e.clientY);
    activePointersRef.current.set(e.pointerId, pt);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture error on synthetic events
    }

    const pointers = Array.from(activePointersRef.current.entries());
    if (pointers.length === 1) {
      didDragRef.current = false;
      pinchStartRef.current = null;
      dragStartRef.current = {
        pointerId: e.pointerId,
        startX: pt.x,
        startY: pt.y,
        startTransform: mapTransformRef.current,
      };
      if (mapTransformRef.current.scale > 1.01) {
        setIsPanning(true);
      }
    } else if (pointers.length === 2) {
      // Switch smoothly into two-finger pinch + pan gesture
      didDragRef.current = true;
      dragStartRef.current = null;
      setIsPanning(true);
      const [[id1, p1], [id2, p2]] = pointers;
      pinchStartRef.current = {
        id1,
        id2,
        p1: { ...p1 },
        p2: { ...p2 },
        startTransform: mapTransformRef.current,
      };
    }
  };

  const handleMapPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    const pt = toLocalPoint(e.clientX, e.clientY);
    activePointersRef.current.set(e.pointerId, pt);

    const { width, height } = getViewportSize();

    if (pinchStartRef.current && activePointersRef.current.size >= 2) {
      const pinch = pinchStartRef.current;
      const p1Now = activePointersRef.current.get(pinch.id1);
      const p2Now = activePointersRef.current.get(pinch.id2);
      if (p1Now && p2Now) {
        const next = applyPinchGesture(
          pinch.startTransform,
          pinch.p1,
          pinch.p2,
          p1Now,
          p2Now,
          width,
          height
        );
        setMapTransform(next);
      }
      return;
    }

    if (dragStartRef.current && dragStartRef.current.pointerId === e.pointerId) {
      const dx = pt.x - dragStartRef.current.startX;
      const dy = pt.y - dragStartRef.current.startY;
      if (Math.hypot(dx, dy) > 5) {
        didDragRef.current = true;
      }
      if (dragStartRef.current.startTransform.scale > 1.01 && didDragRef.current) {
        const next = panMapBy(dragStartRef.current.startTransform, dx, dy, width, height);
        setMapTransform(next);
      }
    }
  };

  const handleMapPointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = toLocalPoint(e.clientX, e.clientY);
    const wasSingleTap =
      activePointersRef.current.size === 1 &&
      !didDragRef.current &&
      e.type === 'pointerup' &&
      !(e.target as HTMLElement).closest('[role="button"]');

    activePointersRef.current.delete(e.pointerId);

    // Double-tap on map background zooms in (or resets if already zoomed in) like mobile maps
    if (wasSingleTap) {
      const now = Date.now();
      const prevTap = lastTapRef.current;
      if (
        prevTap &&
        now - prevTap.time < 320 &&
        Math.hypot(pt.x - prevTap.x, pt.y - prevTap.y) < 32
      ) {
        lastTapRef.current = null;
        const { width, height } = getViewportSize();
        setMapTransform((prev) =>
          prev.scale > 1.6
            ? { scale: 1, tx: 0, ty: 0 }
            : zoomMapAtPoint(prev, 2.4, pt.x, pt.y, width, height)
        );
      } else {
        lastTapRef.current = { time: now, x: pt.x, y: pt.y };
      }
    }

    // If one finger lifted during a two-finger pinch, hand off smoothly to remaining finger
    const remaining = Array.from(activePointersRef.current.entries());
    if (remaining.length === 1) {
      const [[remId, remPt]] = remaining;
      pinchStartRef.current = null;
      dragStartRef.current = {
        pointerId: remId,
        startX: remPt.x,
        startY: remPt.y,
        startTransform: mapTransformRef.current,
      };
    } else if (remaining.length === 0) {
      pinchStartRef.current = null;
      dragStartRef.current = null;
      setIsPanning(false);
    }
  };

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setSimMinutes((prev) => (prev + 30) % 1440);
    }, 650);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const officeStationCounts = useMemo(() => {
    const counts = new Map<KttvOfficeId, number>();
    for (const s of TIDE_STATIONS) {
      counts.set(s.kttvOfficeId, (counts.get(s.kttvOfficeId) ?? 0) + 1);
    }
    return counts;
  }, []);

  const stationStates = useMemo(() => {
    return TIDE_STATIONS.map((s) => {
      const height = evaluateTideHeightAt(s, dateStr, simMinutes);
      const rate = evaluateTideRateCmPerHour(s, dateStr, simMinutes);
      const alert = classifyAlertLevel(s, height);
      return { station: s, height, rate, alert };
    });
  }, [dateStr, simMinutes]);

  // Render dimmed stations first, matching stations next, and selected/hovered stations on top
  const orderedStationStates = useMemo(() => {
    return [...stationStates].sort((a, b) => {
      const rank = (id: string, officeId: KttvOfficeId) => {
        if (id === hoveredStationId) return 4;
        if (id === selectedStationId) return 3;
        if (selectedOfficeId !== 'all' && officeId === selectedOfficeId) return 2;
        if (selectedOfficeId !== 'all') return 0;
        return 1;
      };
      return (
        rank(a.station.id, a.station.kttvOfficeId) -
        rank(b.station.id, b.station.kttvOfficeId)
      );
    });
  }, [stationStates, hoveredStationId, selectedStationId, selectedOfficeId]);

  const activeStation: TideStation = getStationById(selectedStationId);
  const activeOffice = getKttvOfficeById(activeStation.kttvOfficeId);
  const activeState =
    stationStates.find((st) => st.station.id === selectedStationId) ?? stationStates[0];
  const activeSummary = useMemo(
    () => getDailyTideSummary(activeStation, dateStr),
    [activeStation, dateStr]
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left/Center Cartographic Map Stage */}
      <section
        aria-label="Bản đồ phân bố mực nước thủy triều ĐBSCL và Miền Nam"
        className="xl:col-span-8 bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE4EC] flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-[#0C2340] leading-snug">
              Bản đồ truyền sóng triều ĐBSCL & Nam Bộ ({TIDE_STATIONS.length} trạm)
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Kéo thanh thời gian hoặc chọn Đài KTTV để quan sát sóng triều Biển Đông dâng dọc sông Sài Gòn, Vàm Cỏ, sông Tiền, sông Hậu và nhịp nhật triều Biển Tây.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto lg:shrink-0">
            <label htmlFor="map-kttv-office-filter" className="sr-only">
              Lọc bản đồ theo Đài KTTV khu vực Nam Bộ
            </label>
            <select
              id="map-kttv-office-filter"
              data-testid="map-kttv-office-filter"
              value={selectedOfficeId}
              onChange={(e) => onSelectOfficeId(e.target.value as KttvOfficeId | 'all')}
              className="flex-1 sm:flex-none min-w-0 max-w-full px-2.5 py-1.5 text-xs font-medium bg-[#F6F8FA] border border-[#DCE4EC] rounded-lg text-[#0C2340] focus:outline-none focus:border-[#0369A1]"
            >
              <option value="all">Tất cả 8 Đài KTTV ({TIDE_STATIONS.length})</option>
              {KTTV_NAM_BO_OFFICES.map((office) => (
                <option key={office.id} value={office.id}>
                  {office.shortName} ({officeStationCounts.get(office.id) ?? 0})
                </option>
              ))}
            </select>
            <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#0C2340] bg-[#F6F8FA] border border-[#DCE4EC] px-2.5 sm:px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0">
              {formatMinutesToHHMM(simMinutes)} (UTC+7)
            </div>
          </div>
        </div>

        {/* Interactive Time Scrubber */}
        <div className="px-4 sm:px-5 py-3 bg-[#F6F8FA] border-b border-[#DCE4EC] flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Tạm dừng mô phỏng theo giờ' : 'Chạy mô phỏng theo giờ'}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium bg-white border border-[#DCE4EC] rounded-lg text-[#0C2340] hover:border-[#0369A1] transition-colors whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Tạm dừng' : 'Mô phỏng 24h'}
          </button>

          <label htmlFor="map-time-scrubber" className="sr-only">
            Chọn thời điểm trong ngày trên bản đồ
          </label>
          <input
            id="map-time-scrubber"
            type="range"
            min={0}
            max={1425}
            step={15}
            value={simMinutes}
            onChange={(e) => {
              setIsPlaying(false);
              setSimMinutes(Number(e.target.value));
            }}
            className="min-w-0 flex-1 accent-[#0369A1] cursor-pointer"
          />

          <span className="hidden sm:inline text-xs font-mono tabular-nums text-slate-500 shrink-0">
            00:00 – 23:45
          </span>
        </div>

        {/* Interactive Zoomable & Pannable Hydrographic Map Viewport */}
        <div className="p-2.5 sm:p-4 bg-[#EAF3FA]">
          <div
            ref={mapViewportRef}
            data-testid="map-zoom-viewport"
            data-zoom-scale={mapTransform.scale.toFixed(2)}
            onPointerDown={handleMapPointerDown}
            onPointerMove={handleMapPointerMove}
            onPointerUp={handleMapPointerUpOrCancel}
            onPointerCancel={handleMapPointerUpOrCancel}
            className={`relative w-full aspect-[720/550] min-h-[320px] overflow-hidden rounded-lg border border-[#CFE0EE] bg-[#DCEEFB] touch-none select-none ${
              mapTransform.scale > 1.01
                ? isPanning
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
                : 'cursor-default'
            }`}
          >
            {/* Subtle top-left mobile gesture hint */}
            <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 px-2.5 py-1 rounded-md bg-white/90 border border-[#CFE0EE] text-[11px] font-medium text-[#0C2340] shadow-xs backdrop-blur-[2px]">
              {mapTransform.scale > 1.01
                ? `Phóng to ${mapTransform.scale.toFixed(1)}x · Kéo để xem vùng chi tiết`
                : 'Chụm 2 ngón hoặc bấm +/- để thu phóng bản đồ'}
            </div>

            {/* Floating Map-App Zoom Controls (Bottom-Right) */}
            <div
              data-map-control="true"
              className="absolute bottom-2.5 right-2.5 z-20 flex flex-col items-center gap-1.5"
            >
              <div className="flex flex-col bg-white/95 border border-[#CFE0EE] rounded-lg shadow-sm overflow-hidden backdrop-blur-[2px]">
                <button
                  type="button"
                  data-testid="map-zoom-in"
                  onClick={() => handleZoomByFactor(1.4)}
                  disabled={mapTransform.scale >= MAP_MAX_SCALE - 0.01}
                  aria-label="Phóng to bản đồ"
                  className="p-2.5 sm:p-2 text-[#0C2340] hover:bg-[#F0F7FC] active:bg-[#E0F2FE] disabled:opacity-40 transition-colors border-b border-[#E2ECF4]"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <div
                  data-testid="map-zoom-level"
                  className="px-1.5 py-1 text-[10px] font-mono font-semibold tabular-nums text-center text-[#0369A1] bg-[#F8FBFE] border-b border-[#E2ECF4]"
                >
                  {mapTransform.scale.toFixed(1)}x
                </div>
                <button
                  type="button"
                  data-testid="map-zoom-out"
                  onClick={() => handleZoomByFactor(1 / 1.4)}
                  disabled={mapTransform.scale <= MAP_MIN_SCALE + 0.01}
                  aria-label="Thu nhỏ bản đồ"
                  className="p-2.5 sm:p-2 text-[#0C2340] hover:bg-[#F0F7FC] active:bg-[#E0F2FE] disabled:opacity-40 transition-colors"
                >
                  <Minus className="w-4 h-4" />
                </button>
              </div>

              {mapTransform.scale > 1.01 && (
                <button
                  type="button"
                  data-testid="map-zoom-reset"
                  onClick={handleResetMapZoom}
                  aria-label="Đặt lại góc nhìn bản đồ"
                  title="Đặt lại toàn cảnh"
                  className="p-2.5 sm:p-2 bg-white/95 border border-[#CFE0EE] rounded-lg shadow-sm text-[#0369A1] hover:bg-[#F0F7FC] active:bg-[#E0F2FE] transition-colors backdrop-blur-[2px]"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>

            {(() => {
              const vb = computeMapViewBox(
                mapTransform,
                viewportSize.width,
                viewportSize.height,
                720,
                550
              );
              return (
                <svg
                  viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
                  preserveAspectRatio="none"
                  className="w-full h-full block"
                  role="img"
                  aria-label="Bản đồ các trạm thủy văn khu vực Miền Nam và Đồng bằng sông Cửu Long"
                  data-testid="mekong-delta-map-svg"
                >
                {/* Subtle bathymetry & coordinate grid */}
                <g stroke="#C6DFF2" strokeWidth="0.8" strokeDasharray="4 4">
                  <line x1="0" y1="120" x2="720" y2="120" />
                  <line x1="0" y1="260" x2="720" y2="260" />
                  <line x1="0" y1="400" x2="720" y2="400" />
                  <line x1="180" y1="0" x2="180" y2="550" />
                  <line x1="360" y1="0" x2="360" y2="550" />
                  <line x1="540" y1="0" x2="540" y2="550" />
                </g>

                {/* Sea Labels */}
                <text x="615" y="345" textAnchor="middle" className="fill-[#3B76A1] text-[13px] font-semibold tracking-wider">
                  BIỂN ĐÔNG
                </text>
                <text x="615" y="363" textAnchor="middle" className="fill-[#5A8EB5] text-[10px]">
                  Bán nhật triều không đều
                </text>
                <text x="115" y="395" textAnchor="middle" className="fill-[#3B76A1] text-[12px] font-semibold tracking-wider">
                  VỊNH THÁI LAN
                </text>
                <text x="115" y="412" textAnchor="middle" className="fill-[#5A8EB5] text-[10px]">
                  Biển Tây · Nhật triều
                </text>

                {/* Stylized Southern Vietnam & Mekong Delta Landmass */}
                <path
                  d="M 175 18 L 690 18 L 690 160 L 635 178 L 598 206 L 575 212 L 548 192 L 535 216 L 520 236 L 502 268 L 486 298 L 460 330 L 434 366 L 385 404 L 315 446 L 260 492 L 222 522 L 195 516 L 198 475 L 204 435 L 226 370 L 245 316 L 236 272 L 204 238 L 166 196 L 194 148 L 240 112 L 220 56 Z"
                  fill="#F5F7F4"
                  stroke="#B7C9D6"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />

                {/* Phu Quoc Island */}
                <path
                  d="M 88 228 L 106 234 L 112 256 L 102 280 L 90 274 L 84 248 Z"
                  fill="#F5F7F4"
                  stroke="#B7C9D6"
                  strokeWidth="1.5"
                />

                {/* Major River Systems: Saigon, Dong Nai, Vam Co Dong/Tay, Tien, Ham Luong, Co Chien, Hau, Vam Nao, Xa No */}
                <g fill="none" stroke="#5AA7D6" strokeLinecap="round" strokeLinejoin="round">
                  {/* Sông Sài Gòn -> Nhà Bè -> Cửa Lòng Tàu / Cần Giờ */}
                  <path d="M 488 35 Q 502 68 506 84 Q 522 108 522 126 Q 528 148 536 168 Q 552 184 568 198" strokeWidth="3.2" />
                  {/* Sông Đồng Nai (Biên Hòa -> Nhà Bè) */}
                  <path d="M 590 48 Q 574 74 562 94 Q 548 124 532 152" strokeWidth="2.8" />
                  {/* Sông Vàm Cỏ Đông (Gò Dầu -> Bến Lức -> Cửa Soài Rạp / Vàm Láng) */}
                  <path d="M 438 34 Q 444 52 446 64 Q 466 108 484 146 Q 508 176 534 204" strokeWidth="2.4" />
                  {/* Sông Vàm Cỏ Tây (Mộc Hóa -> Tân An -> cửa Soài Rạp) */}
                  <path d="M 366 94 Q 400 118 438 146 Q 468 164 510 184" strokeWidth="2.4" />
                  {/* Sông Tiền (Tân Châu -> Cao Lãnh -> Mỹ Thuận -> Mỹ Tho -> Cửa Tiểu) */}
                  <path d="M 278 65 Q 286 112 342 176 Q 368 202 382 222 Q 424 218 462 204 Q 496 212 526 224" strokeWidth="4.0" />
                  {/* Sông Hàm Luông (Chợ Lách -> Mỹ Hóa -> An Thuận) */}
                  <path d="M 422 224 Q 440 234 454 242 Q 478 256 498 268" strokeWidth="2.8" />
                  {/* Sông Cổ Chiên (Chợ Lách -> Trà Vinh -> Bến Trại) */}
                  <path d="M 412 220 Q 436 254 450 282 Q 468 290 486 294" strokeWidth="3.0" />
                  {/* Sông Hậu (Châu Đốc -> Long Xuyên -> Cần Thơ -> Đại Ngãi -> Trần Đề) */}
                  <path d="M 248 90 Q 256 138 304 204 Q 332 238 356 268 Q 394 322 430 364" strokeWidth="4.0" />
                  {/* Sông Vàm Nao nối Sông Tiền & Sông Hậu */}
                  <path d="M 310 144 Q 292 162 276 172" strokeWidth="2.4" />
                  {/* Kênh Xà No & Ngã Bảy (Vị Thanh - Phụng Hiệp) */}
                  <path d="M 244 282 Q 282 302 312 318 Q 344 316 368 314 Q 380 296 366 276" strokeWidth="2.0" />
                  {/* Kênh Cà Mau / Gành Hào / Năm Căn / Sông Đốc */}
                  <path d="M 204 438 Q 232 426 256 416 Q 280 432 306 446" strokeWidth="2.4" />
                  <path d="M 238 492 Q 266 472 304 452" strokeWidth="2.2" />
                </g>

                {/* River Name Labels */}
                <text x="456" y="42" className="fill-[#256691] text-[9.5px] font-medium">S. Sài Gòn</text>
                <text x="330" y="148" className="fill-[#256691] text-[9.5px] font-medium">S. Tiền</text>
                <text x="266" y="190" className="fill-[#256691] text-[9.5px] font-medium">S. Hậu</text>

                {/* Station Interactive Markers */}
                {orderedStationStates.map(({ station, height, rate, alert }) => {
                  const isSelected = station.id === selectedStationId;
                  const isHovered = station.id === hoveredStationId;
                  const matchesOffice =
                    selectedOfficeId === 'all' || station.kttvOfficeId === selectedOfficeId;
                  const isRising = rate > 2;
                  const markerFill =
                    alert === 'bd3'
                      ? '#BE123C'
                      : alert === 'bd2' || alert === 'bd1'
                      ? '#D97706'
                      : station.regionGroup === 'noi_dia_dbscl'
                      ? '#4F46E5'
                      : station.seaInfluence === 'Biển Tây'
                      ? '#0F766E'
                      : '#0369A1';

                  const labelOffset = LABEL_OFFSETS[station.id] ?? {
                    dx: 10,
                    dy: 4,
                    anchor: 'start' as const,
                  };

                  // Reveal all 36 dense cluster labels automatically once zoomed in >= 1.5x
                  const showLabel =
                    isSelected ||
                    isHovered ||
                    mapTransform.scale >= 1.5 ||
                    (selectedOfficeId !== 'all'
                      ? matchesOffice
                      : !DENSE_CLUSTER_STATION_IDS.has(station.id));

                  // Keep marker dots & text crisp instead of oversized when zoomed deep in
                  const invScale = 1 / Math.pow(mapTransform.scale, 0.55);

                  return (
                    <g
                      key={station.id}
                      transform={`translate(${station.mapX}, ${station.mapY}) scale(${invScale.toFixed(3)})`}
                      opacity={matchesOffice || isSelected || isHovered ? 1 : 0.25}
                      role="button"
                      tabIndex={0}
                      aria-label={`Trạm ${station.name}, mực nước ${formatHeight(height, unit)}`}
                      onClick={() => {
                        if (didDragRef.current) return;
                        onSelectStation(station.id);
                      }}
                      onMouseEnter={() => setHoveredStationId(station.id)}
                      onMouseLeave={() =>
                        setHoveredStationId((prev) => (prev === station.id ? null : prev))
                      }
                      onFocus={() => setHoveredStationId(station.id)}
                      onBlur={() =>
                        setHoveredStationId((prev) => (prev === station.id ? null : prev))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectStation(station.id);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {(isSelected || isHovered) && (
                        <circle
                          r={isSelected ? 13 : 10}
                          fill={markerFill}
                          fillOpacity={0.2}
                          stroke={markerFill}
                          strokeWidth={1.5}
                        />
                      )}
                      <circle
                        r={isSelected ? 6.5 : isHovered ? 6 : 4.8}
                        fill={markerFill}
                        stroke="#FFFFFF"
                        strokeWidth={1.8}
                      />
                      {showLabel && (
                        <g transform={`translate(${labelOffset.dx}, ${labelOffset.dy})`}>
                          <text
                            textAnchor={labelOffset.anchor}
                            className={`text-[10px] ${
                              isSelected || isHovered
                                ? 'fill-[#081829] font-bold'
                                : 'fill-[#1E293B] font-semibold'
                            }`}
                            style={{ paintOrder: 'stroke', stroke: '#FFFFFF', strokeWidth: 3.5 }}
                          >
                            {station.name}
                          </text>
                          <text
                            y={11}
                            textAnchor={labelOffset.anchor}
                            className="text-[9.5px] font-mono tabular-nums fill-[#0369A1] font-semibold"
                            style={{ paintOrder: 'stroke', stroke: '#FFFFFF', strokeWidth: 3 }}
                          >
                            {formatHeightValueOnly(Math.max(0, height), unit)}
                            {unit} {isRising ? '▲' : rate < -2 ? '▼' : '—'}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
                </svg>
              );
            })()}
          </div>
        </div>

        {/* Map Legend */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#F6F8FA] border-t border-[#DCE4EC] flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#4F46E5] align-middle mr-1.5" />
              Nội địa & Đầu nguồn
            </span>
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#0369A1] align-middle mr-1.5" />
              Biển Đông (Bình thường)
            </span>
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#0F766E] align-middle mr-1.5" />
              Biển Tây (Nhật triều)
            </span>
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#D97706] align-middle mr-1.5" />
              Vượt BĐ I–II
            </span>
            <span>
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#BE123C] align-middle mr-1.5" />
              Vượt BĐ III
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            Phóng to từ 1.5x trở lên để hiển thị nhãn toàn bộ 36 trạm
          </span>
        </div>
      </section>

      {/* Right Inspection Card for Selected Station on Map */}
      <aside className="xl:col-span-4 bg-white border border-[#DCE4EC] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DCE4EC]">
          <div className="text-xs text-slate-500">
            {activeStation.province} · {activeStation.waterway}
          </div>
          <h3 className="text-lg font-semibold text-[#0C2340] mt-0.5">
            Trạm {activeStation.name}
          </h3>
          <div className="text-xs text-slate-500 mt-1">
            {activeStation.regimeLabel} · {activeStation.datumShort}
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-4 pb-4 border-b border-[#EEF2F6]">
            <div>
              <div className="text-xs text-slate-500">
                Lúc {formatMinutesToHHMM(simMinutes)}
              </div>
              <div className="text-2xl font-mono font-bold tabular-nums text-[#0C2340] mt-1">
                {formatHeight(activeState.height, unit)}
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                {activeState.rate > 2
                  ? `▲ +${activeState.rate.toFixed(0)} cm/h`
                  : activeState.rate < -2
                  ? `▼ ${activeState.rate.toFixed(0)} cm/h`
                  : '— Đứng nước'}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">Đỉnh cao nhất ngày</div>
              <div className="text-2xl font-mono font-bold tabular-nums text-[#0C2340] mt-1">
                {formatHeight(activeSummary.maxHeight, unit)}
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                lúc {activeSummary.maxTimeLabel}
              </div>
            </div>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Tọa độ địa lý</dt>
              <dd className="font-mono tabular-nums text-[#0C2340]">
                {activeStation.lat.toFixed(3)}°N, {activeStation.lon.toFixed(3)}°E
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Trạng thái cảnh báo</dt>
              <dd
                className={`font-medium ${
                  activeSummary.alertLevel === 'bd3'
                    ? 'text-[#BE123C]'
                    : activeSummary.alertLevel === 'bd2' || activeSummary.alertLevel === 'bd1'
                    ? 'text-[#B45309]'
                    : 'text-[#15803D]'
                }`}
              >
                {getAlertLabel(activeSummary.alertLevel)}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Độ trễ sóng triều</dt>
              <dd className="font-mono tabular-nums text-[#0C2340]">
                {activeStation.seaInfluence === 'Biển Tây'
                  ? 'Chế độ Biển Tây'
                  : activeStation.lagHoursFromVungTau === 0
                  ? 'Trạm chuẩn gốc (0h)'
                  : `+${activeStation.lagHoursFromVungTau.toFixed(1)} giờ sau Vũng Tàu`}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Biên độ triều ngày</dt>
              <dd className="font-mono tabular-nums text-[#0C2340]">
                {formatHeight(activeSummary.tidalRange, unit)}
              </dd>
            </div>
            <div className="flex justify-between gap-2 items-start">
              <dt className="text-slate-500 shrink-0">Đài KTTV quản lý</dt>
              <dd className="text-right">
                <a
                  href={activeOffice.portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#0369A1] hover:underline font-medium"
                >
                  {activeOffice.name}
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
              </dd>
            </div>
          </dl>

          <p className="text-xs text-slate-600 leading-relaxed pt-3 border-t border-[#EEF2F6]">
            {activeStation.notes}
          </p>

          <button
            type="button"
            onClick={() => onOpenDailyView(activeStation.id)}
            className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#0369A1] hover:bg-[#0C2340] rounded-lg transition-colors whitespace-nowrap"
          >
            Xem biểu đồ chi tiết trạm {activeStation.name}
          </button>
        </div>
      </aside>
    </div>
  );
};

