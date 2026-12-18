import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  LocateFixed,
  MapPin,
  Star,
  X,
} from 'lucide-react';
import { getStationById, KttvOfficeId, TIDE_STATIONS } from './data/stations';
import {
  findNearestStation,
  formatDistanceKm,
  GeoCoords,
  haversineDistanceKm,
  rankStationsByDistance,
} from './utils/stationGeo';
import {
  sanitizeStoredFavorites,
  toggleFavoriteStationId,
} from './utils/stationOrder';
import {
  addDaysToDateStr,
  getDailyTideSummary,
  getVietnamNow,
  HeightUnit,
  parseDateStr,
} from './utils/tideEngine';
import { formatLunarShort } from './utils/lunarCalendar';
import { StationSidebar } from './components/StationSidebar';
import { DailyOverview } from './components/DailyOverview';
import { MonthlyCalendarView } from './components/MonthlyCalendarView';
import { DeltaMapView } from './components/DeltaMapView';
import { CompareStationsView } from './components/CompareStationsView';
import { AdminDashboard } from './components/AdminDashboard';
import { AdPopupModal } from './components/AdPopupModal';
import { MonetagScripts } from './components/MonetagScripts';
import { AppInstallBanner } from './components/AppInstallBanner';
import { InstallGuidePage } from './components/InstallGuidePage';
import { usePWAInstall } from './hooks/usePWAInstall';
import { isInstallGuidePath } from './utils/installGuide';
import {
  fetchAdSettingsFromFirestore,
  recordVisitToFirestore,
} from './utils/firestoreService';

type AppTab = 'daily' | 'monthly' | 'map' | 'compare';

const STORAGE_KEY_STATION = 'trieu_cuu_long_station_v1';
const STORAGE_KEY_FAVS = 'trieu_cuu_long_favs_v1';
const STORAGE_KEY_UNIT = 'trieu_cuu_long_unit_v1';
const STORAGE_KEY_VISITOR = 'trieu_cuu_long_vid_v1';
const VALID_STATION_ID_SET = new Set(TIDE_STATIONS.map((s) => s.id));

function isAdminPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/admin';
}

function getOrCreateVisitorId(): string {
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY_VISITOR);
    if (existing && /^[a-zA-Z0-9_-]{6,48}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `v_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
        : `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(STORAGE_KEY_VISITOR, generated);
    return generated;
  } catch {
    return `v_${Date.now().toString(36)}`;
  }
}

function readStoredStationId(): string {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY_STATION);
    if (saved && TIDE_STATIONS.some((s) => s.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'can-tho';
}

function readStoredFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_FAVS);
    if (raw !== null) {
      const sanitized = sanitizeStoredFavorites(JSON.parse(raw), VALID_STATION_ID_SET);
      if (sanitized !== null) {
        return sanitized;
      }
    }
  } catch {
    // ignore storage errors
  }
  return ['can-tho', 'phu-an', 'vung-tau'];
}

function readStoredUnit(): HeightUnit {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY_UNIT);
    if (saved === 'cm' || saved === 'm') return saved;
  } catch {
    // ignore storage errors
  }
  return 'm';
}

const NAV_TABS: { id: AppTab; label: string }[] = [
  { id: 'daily', label: 'Biểu đồ ngày' },
  { id: 'monthly', label: 'Lịch tháng' },
  { id: 'map', label: 'Bản đồ trạm' },
  { id: 'compare', label: 'So sánh trạm' },
];

export default function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [vnNow, setVnNow] = useState(() => getVietnamNow());
  const [activeTab, setActiveTab] = useState<AppTab>('daily');
  const [selectedStationId, setSelectedStationId] = useState<string>(readStoredStationId);
  const [selectedOfficeId, setSelectedOfficeId] = useState<KttvOfficeId | 'all'>('all');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(readStoredFavorites);
  const [unit, setUnit] = useState<HeightUnit>(readStoredUnit);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() => getVietnamNow().dateStr);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [userCoords, setUserCoords] = useState<GeoCoords | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [adPopup, setAdPopup] = useState<{
    scriptSnippet: string;
    autoCloseSeconds: number;
  } | null>(null);
  const [bannerAdScript, setBannerAdScript] = useState<string | null>(null);
  const [monetagInPagePushEnabled, setMonetagInPagePushEnabled] = useState<boolean | null>(null);
  const [monetagVignetteEnabled, setMonetagVignetteEnabled] = useState<boolean | null>(null);
  const [monetagPushNotificationsEnabled, setMonetagPushNotificationsEnabled] = useState<
    boolean | null
  >(null);

  const hasTrackedPageviewRef = useRef(false);
  const hasLoadedAdRef = useRef(false);
  const lastTrackedStationRef = useRef<string | null>(null);
  const onAdminRoute = isAdminPath(pathname);
  const onInstallGuideRoute = isInstallGuidePath(pathname);
  const pwaInstall = usePWAInstall();

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Track real pageview on main app (never tracks /admin) and persist to Cloud Firestore
  useEffect(() => {
    if (onAdminRoute || hasTrackedPageviewRef.current) return;
    hasTrackedPageviewRef.current = true;
    const initialStation = getStationById(selectedStationId);
    lastTrackedStationRef.current = initialStation.id;
    const visitorId = getOrCreateVisitorId();
    const visitPath = window.location.pathname || '/';
    void fetch('/api/analytics/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        visitorId,
        stationId: initialStation.id,
        stationName: initialStation.name,
        path: visitPath,
        referrer: document.referrer || '',
        eventType: 'pageview',
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { recorded?: Parameters<typeof recordVisitToFirestore>[0] } | null) => {
        if (payload?.recorded) {
          void recordVisitToFirestore(payload.recorded).catch(() => {
            // Firestore write errors are already logged via handleFirestoreError
          });
        }
      })
      .catch(() => {
        // ignore offline telemetry failures
      });
  }, [onAdminRoute, selectedStationId]);

  // Load main-page popup, banner & Monetag ad settings (reconciling Cloud Firestore & Express; never on /admin or /cai-dat)
  useEffect(() => {
    if (onAdminRoute || onInstallGuideRoute) {
      hasLoadedAdRef.current = false;
      return;
    }
    if (hasLoadedAdRef.current) return;
    hasLoadedAdRef.current = true;
    let active = true;

    type ResolvedAdPayload = {
      popupEnabled: boolean;
      popupAutoCloseSeconds: number;
      popupScriptSnippet: string;
      bannerEnabled: boolean;
      bannerScriptSnippet: string;
      monetagInPagePushEnabled: boolean;
      monetagVignetteEnabled: boolean;
      monetagPushNotificationsEnabled: boolean;
      updatedAtIso: string | null;
    };

    const applyAdPayload = (cfg: ResolvedAdPayload) => {
      if (!active) return;
      const popupSnippet = cfg.popupScriptSnippet.trim();
      if (cfg.popupEnabled && popupSnippet.length > 0) {
        setAdPopup({
          scriptSnippet: popupSnippet,
          autoCloseSeconds:
            cfg.popupAutoCloseSeconds >= 1 ? cfg.popupAutoCloseSeconds : 5,
        });
      } else {
        setAdPopup(null);
      }

      const bannerSnippet = cfg.bannerScriptSnippet.trim();
      if (cfg.bannerEnabled && bannerSnippet.length > 0) {
        setBannerAdScript(bannerSnippet);
      } else {
        setBannerAdScript(null);
      }

      setMonetagInPagePushEnabled(cfg.monetagInPagePushEnabled);
      setMonetagVignetteEnabled(cfg.monetagVignetteEnabled);
      setMonetagPushNotificationsEnabled(cfg.monetagPushNotificationsEnabled);
    };

    const parseTimestampMs = (iso: string | null): number => {
      if (!iso) return 0;
      const ms = Date.parse(iso);
      return Number.isFinite(ms) ? ms : 0;
    };

    const loadAds = async () => {
      const [cloudResult, serverResult] = await Promise.allSettled([
        fetchAdSettingsFromFirestore(),
        fetch('/api/ad-config').then(async (res) => {
          if (!res.ok) return null;
          const data = (await res.json()) as {
            enabled?: boolean;
            autoCloseSeconds?: number;
            scriptSnippet?: string;
            bannerEnabled?: boolean;
            bannerScriptSnippet?: string;
            monetagInPagePushEnabled?: boolean;
            monetagVignetteEnabled?: boolean;
            monetagPushNotificationsEnabled?: boolean;
            updatedAtIso?: string | null;
          };
          return {
            popupEnabled: Boolean(data.enabled),
            popupAutoCloseSeconds:
              typeof data.autoCloseSeconds === 'number' ? data.autoCloseSeconds : 5,
            popupScriptSnippet:
              typeof data.scriptSnippet === 'string' ? data.scriptSnippet : '',
            bannerEnabled: Boolean(data.bannerEnabled),
            bannerScriptSnippet:
              typeof data.bannerScriptSnippet === 'string' ? data.bannerScriptSnippet : '',
            monetagInPagePushEnabled:
              typeof data.monetagInPagePushEnabled === 'boolean'
                ? data.monetagInPagePushEnabled
                : true,
            monetagVignetteEnabled:
              typeof data.monetagVignetteEnabled === 'boolean'
                ? data.monetagVignetteEnabled
                : true,
            monetagPushNotificationsEnabled:
              typeof data.monetagPushNotificationsEnabled === 'boolean'
                ? data.monetagPushNotificationsEnabled
                : true,
            updatedAtIso: typeof data.updatedAtIso === 'string' ? data.updatedAtIso : null,
          } satisfies ResolvedAdPayload;
        }),
      ]);

      const cloud = cloudResult.status === 'fulfilled' ? cloudResult.value : null;
      const server = serverResult.status === 'fulfilled' ? serverResult.value : null;

      if (cloud && server) {
        const serverMs = parseTimestampMs(server.updatedAtIso);
        const cloudMs = parseTimestampMs(cloud.updatedAtIso);
        applyAdPayload(serverMs > cloudMs ? server : cloud);
        return;
      }

      if (cloud) {
        applyAdPayload(cloud);
        return;
      }

      if (server) {
        applyAdPayload(server);
      }
    };

    void loadAds();
    return () => {
      active = false;
    };
  }, [onAdminRoute, onInstallGuideRoute]);

  // Track station switches on main app (updates top stations without inflating pageviews)
  useEffect(() => {
    if (onAdminRoute || !hasTrackedPageviewRef.current) return;
    if (lastTrackedStationRef.current === selectedStationId) return;
    lastTrackedStationRef.current = selectedStationId;
    const activeSt = getStationById(selectedStationId);
    const visitorId = getOrCreateVisitorId();
    const visitPath = window.location.pathname || '/';
    void fetch('/api/analytics/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        visitorId,
        stationId: activeSt.id,
        stationName: activeSt.name,
        path: visitPath,
        eventType: 'station_view',
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { recorded?: Parameters<typeof recordVisitToFirestore>[0] } | null) => {
        if (payload?.recorded) {
          void recordVisitToFirestore(payload.recorded).catch(() => {
            // Firestore write errors are already logged via handleFirestoreError
          });
        }
      })
      .catch(() => {
        // ignore offline telemetry failures
      });
  }, [onAdminRoute, selectedStationId]);

  // Refresh Vietnam clock every 60 seconds
  useEffect(() => {
    const timer = window.setInterval(() => {
      setVnNow(getVietnamNow());
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_STATION, selectedStationId);
    } catch {
      // ignore
    }
  }, [selectedStationId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_FAVS, JSON.stringify(favoriteIds));
    } catch {
      // ignore
    }
  }, [favoriteIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_UNIT, unit);
    } catch {
      // ignore
    }
  }, [unit]);

  const station = useMemo(() => getStationById(selectedStationId), [selectedStationId]);
  const isToday = selectedDateStr === vnNow.dateStr;
  const isFavorite = favoriteIds.includes(station.id);

  const dailySummary = useMemo(
    () => getDailyTideSummary(station, selectedDateStr),
    [station, selectedDateStr]
  );

  const handleToggleFavorite = (stationId: string) => {
    setFavoriteIds((prev) => toggleFavoriteStationId(prev, stationId));
  };

  const handleFilterByOffice = (officeId: KttvOfficeId | 'all') => {
    setSelectedOfficeId(officeId);
    if (officeId !== 'all') {
      const currentMatches = station.kttvOfficeId === officeId;
      if (!currentMatches) {
        const firstStation = TIDE_STATIONS.find((s) => s.kttvOfficeId === officeId);
        if (firstStation) setSelectedStationId(firstStation.id);
      }
    }
  };

  const handleLocateNearestStation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationError('Trình duyệt hiện tại không hỗ trợ định vị GPS.');
      return;
    }

    setLocating(true);
    setLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        setUserCoords({ lat: latitude, lon: longitude, accuracyMeters: accuracy });
        const nearest = findNearestStation(latitude, longitude, TIDE_STATIONS);
        if (nearest) {
          setSelectedOfficeId('all');
          setSelectedStationId(nearest.station.id);
        }
        setMobileSidebarOpen(false);
        setLocating(false);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setLocationError(
            'Chưa được cấp quyền vị trí. Vui lòng cho phép truy cập GPS trên trình duyệt rồi thử lại.'
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setLocationError('Không xác định được vị trí thiết bị lúc này. Vui lòng kiểm tra GPS.');
        } else if (err.code === err.TIMEOUT) {
          setLocationError('Quá thời gian chờ tín hiệu GPS. Vui lòng thử lại.');
        } else {
          setLocationError('Không thể lấy vị trí thiết bị lúc này.');
        }
        setLocating(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  }, []);

  const rankedByDistance = useMemo(
    () =>
      userCoords ? rankStationsByDistance(userCoords.lat, userCoords.lon, TIDE_STATIONS) : [],
    [userCoords]
  );

  const currentStationDistanceKm = useMemo(
    () =>
      userCoords
        ? haversineDistanceKm(userCoords.lat, userCoords.lon, station.lat, station.lon)
        : null,
    [userCoords, station.lat, station.lon]
  );

  const nearestResult = rankedByDistance[0] ?? null;
  const secondNearestResult = rankedByDistance[1] ?? null;

  const { year: selYear, month: selMonth, day: selDay } = parseDateStr(selectedDateStr);
  const formattedDateVi = `${dailySummary.weekdayLabel}, ${String(selDay).padStart(2, '0')}/${String(selMonth).padStart(2, '0')}/${selYear}`;

  if (onAdminRoute) {
    return (
      <AdminDashboard
        onBackToMain={() => {
          window.history.pushState({}, '', '/');
          setPathname('/');
        }}
      />
    );
  }

  if (onInstallGuideRoute) {
    return (
      <InstallGuidePage
        onBackToMain={() => {
          window.history.pushState({}, '', '/');
          setPathname('/');
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
        detectedPlatform={pwaInstall.platform}
        isInstallable={pwaInstall.isInstallable}
        isInstalled={pwaInstall.isInstalled}
        onTriggerNativeInstall={pwaInstall.install}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FA] text-[#0F1E2E]">
      {/* Top-of-page App Install Banner (non-sticky so mobile sticky cap stays <= 15%) */}
      <AppInstallBanner
        isInstalled={pwaInstall.isInstalled}
        onOpenGuide={() => {
          window.history.pushState({}, '', '/cai-dat');
          setPathname('/cai-dat');
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
      />

      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-[57px] bg-white border-b border-[#DCE4EC] px-4 lg:px-6 flex items-center justify-between gap-4 lg:gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('daily');
          }}
          className="text-base sm:text-lg font-bold tracking-tight text-[#0C2340] whitespace-nowrap shrink-0"
        >
          Triều Cửu Long
        </a>

        {/* Zone 2: 4 Single-line Navigation Links (desktop) */}
        <nav
          aria-label="Điều hướng chính"
          className="hidden md:flex items-center gap-7 h-full"
        >
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#0369A1] text-[#0C2340]'
                    : 'border-transparent text-slate-600 hover:text-[#0C2340]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Mobile Navigation Row (compact, non-sticky so sticky cap stays <= 15%) */}
      <nav
        aria-label="Điều hướng di động"
        className="md:hidden bg-white border-b border-[#DCE4EC] px-3 py-2 flex items-center gap-1 overflow-x-auto"
      >
        {NAV_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#E0F2FE] text-[#0C2340]'
                  : 'text-slate-600 hover:bg-[#F6F8FA]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Main Split Workspace: Left Station Sidebar + Main Hydrographic Viewport */}
      <div className="flex-1 flex min-w-0">
        <StationSidebar
          selectedStationId={selectedStationId}
          onSelectStation={setSelectedStationId}
          selectedOfficeId={selectedOfficeId}
          onSelectOfficeId={handleFilterByOffice}
          favoriteIds={favoriteIds}
          onToggleFavorite={handleToggleFavorite}
          referenceDateStr={selectedDateStr}
          referenceMinutes={isToday ? vnNow.minutesOfDay : 720}
          unit={unit}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          userCoords={userCoords}
          locating={locating}
          onLocateNearest={handleLocateNearestStation}
        />

        <main className="flex-1 min-w-0 px-4 py-5 sm:px-6 lg:px-8 max-w-[1220px] mx-auto w-full space-y-6">
          {/* Station Context & Date Control Toolbar */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[#DCE4EC]">
            <div className="space-y-1.5 min-w-0">
              <div className="flex lg:hidden items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#DCE4EC] rounded-lg text-[#0C2340] hover:border-[#0369A1] whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#0369A1]" aria-hidden="true" />
                  Đổi trạm
                </button>
                <button
                  type="button"
                  onClick={handleLocateNearestStation}
                  disabled={locating}
                  data-testid="locate-nearest-btn-mobile"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0369A1] bg-[#E0F2FE]/70 hover:bg-[#E0F2FE] border border-[#BAE6FD] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  {locating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {locating ? 'Đang định vị...' : 'Trạm gần tôi'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#0C2340] leading-tight">
                  Trạm {station.name}
                </h1>
                <button
                  type="button"
                  onClick={() => handleToggleFavorite(station.id)}
                  aria-label={
                    isFavorite
                      ? `Bỏ lưu trạm ${station.name}`
                      : `Lưu trạm ${station.name} vào yêu thích`
                  }
                  aria-pressed={isFavorite}
                  className={`p-1.5 rounded-md transition-colors ${
                    isFavorite
                      ? 'text-[#D97706] hover:bg-amber-50'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={handleLocateNearestStation}
                  disabled={locating}
                  data-testid="locate-nearest-btn"
                  className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#0369A1] bg-[#E0F2FE]/70 hover:bg-[#E0F2FE] border border-[#BAE6FD] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  {locating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {locating ? 'Đang định vị...' : 'Trạm gần tôi'}
                </button>
              </div>

              {/* Clean unboxed metadata with typographic separators */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                <span>{station.province}</span>
                <span aria-hidden="true">·</span>
                <span>{station.waterway}</span>
                <span aria-hidden="true">·</span>
                <span>{station.regimeLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{station.datumLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#0F766E] font-medium">{station.officialAgency}</span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-[#0369A1]">
                <span>{formattedDateVi}</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>{formatLunarShort(dailySummary.lunar)}</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>{dailySummary.lunar.tideCycleLabel}</span>
              </div>

              {currentStationDistanceKm !== null && nearestResult && (
                <div
                  data-testid="nearest-station-banner"
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 pt-0.5"
                >
                  <span className="inline-flex items-center gap-1 font-medium text-[#0F766E]">
                    <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
                    Cách vị trí của bạn ~{formatDistanceKm(currentStationDistanceKm)}
                  </span>
                  {nearestResult.station.id === station.id ? (
                    <>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-medium text-[#0C2340]">Trạm gần bạn nhất</span>
                      {secondNearestResult && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedStationId(secondNearestResult.station.id)}
                            className="text-[#0369A1] hover:text-[#0C2340] underline underline-offset-2"
                          >
                            Gần kế tiếp: {secondNearestResult.station.name} (
                            {formatDistanceKm(secondNearestResult.distanceKm)})
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedStationId(nearestResult.station.id)}
                        className="text-[#0369A1] hover:text-[#0C2340] font-medium underline underline-offset-2"
                      >
                        Về trạm gần nhất: {nearestResult.station.name} (
                        {formatDistanceKm(nearestResult.distanceKm)})
                      </button>
                    </>
                  )}
                </div>
              )}

              {locationError && (
                <div
                  role="alert"
                  data-testid="location-error-notice"
                  className="inline-flex items-center gap-2 text-xs text-[#B45309] bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 mt-1"
                >
                  <span>{locationError}</span>
                  <button
                    type="button"
                    onClick={() => setLocationError(null)}
                    aria-label="Đóng thông báo định vị"
                    className="text-amber-700 hover:text-amber-900"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Right Controls: Date Stepper + Today + Unit Segmented Toggle */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex items-center bg-white border border-[#DCE4EC] rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSelectedDateStr((d) => addDaysToDateStr(d, -1))}
                  aria-label="Ngày trước"
                  className="px-2.5 py-2 text-slate-600 hover:text-[#0C2340] hover:bg-[#F6F8FA] transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <label htmlFor="tide-date-picker" className="sr-only">
                  Chọn ngày xem lịch thủy triều
                </label>
                <input
                  id="tide-date-picker"
                  type="date"
                  value={selectedDateStr}
                  onChange={(e) => {
                    if (e.target.value) setSelectedDateStr(e.target.value);
                  }}
                  className="px-2 py-1.5 text-xs font-mono tabular-nums text-[#0C2340] bg-transparent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setSelectedDateStr((d) => addDaysToDateStr(d, 1))}
                  aria-label="Ngày sau"
                  className="px-2.5 py-2 text-slate-600 hover:text-[#0C2340] hover:bg-[#F6F8FA] transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setSelectedDateStr(vnNow.dateStr)}
                disabled={isToday}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  isToday
                    ? 'bg-[#F1F5F9] text-slate-400 border-[#DCE4EC] cursor-default'
                    : 'bg-white text-[#0C2340] border-[#DCE4EC] hover:border-[#0369A1]'
                }`}
              >
                Hôm nay
              </button>

              <div
                role="group"
                aria-label="Đơn vị đo mực nước"
                className="inline-flex items-center p-0.5 bg-[#E2E8F0]/70 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => setUnit('m')}
                  aria-pressed={unit === 'm'}
                  className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors ${
                    unit === 'm'
                      ? 'bg-white text-[#0C2340] shadow-xs'
                      : 'text-slate-600 hover:text-[#0C2340]'
                  }`}
                >
                  m
                </button>
                <button
                  type="button"
                  onClick={() => setUnit('cm')}
                  aria-pressed={unit === 'cm'}
                  className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors ${
                    unit === 'cm'
                      ? 'bg-white text-[#0C2340] shadow-xs'
                      : 'text-slate-600 hover:text-[#0C2340]'
                  }`}
                >
                  cm
                </button>
              </div>
            </div>
          </div>

          {/* Active Workspace View */}
          {activeTab === 'daily' && (
            <DailyOverview
              station={station}
              dateStr={selectedDateStr}
              summary={dailySummary}
              unit={unit}
              isToday={isToday}
              currentMinutesOfDay={vnNow.minutesOfDay}
              currentTimeLabel={vnNow.timeLabel}
              selectedOfficeId={selectedOfficeId}
              onFilterByOffice={handleFilterByOffice}
              bannerAdScript={bannerAdScript}
            />
          )}

          {activeTab === 'monthly' && (
            <MonthlyCalendarView
              station={station}
              selectedDateStr={selectedDateStr}
              todayDateStr={vnNow.dateStr}
              unit={unit}
              onSelectDateAndOpenDaily={(dateStr) => {
                setSelectedDateStr(dateStr);
                setActiveTab('daily');
              }}
            />
          )}

          {activeTab === 'map' && (
            <DeltaMapView
              selectedStationId={selectedStationId}
              onSelectStation={setSelectedStationId}
              selectedOfficeId={selectedOfficeId}
              onSelectOfficeId={handleFilterByOffice}
              onOpenDailyView={(id) => {
                setSelectedStationId(id);
                setActiveTab('daily');
              }}
              dateStr={selectedDateStr}
              initialMinutes={isToday ? vnNow.minutesOfDay : 720}
              unit={unit}
            />
          )}

          {activeTab === 'compare' && (
            <CompareStationsView
              dateStr={selectedDateStr}
              unit={unit}
              onOpenStationDaily={(id) => {
                setSelectedStationId(id);
                setActiveTab('daily');
              }}
            />
          )}

          {/* Quiet Hydrographic Footer Note */}
          <footer className="pt-4 pb-6 border-t border-[#DCE4EC] text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p>
              Số liệu kết hợp đồng bộ trực tiếp từ Trung tâm Dự báo KTTV Quốc gia (kttv.gov.vn), Đài KTTV khu vực Nam Bộ (kttv-nb.org.vn) và mô hình điều hòa thiên văn chuẩn giờ Việt Nam UTC+7.
            </p>
            <p className="whitespace-nowrap shrink-0">
              {TIDE_STATIONS.length} trạm · ĐBSCL & Nam Bộ
            </p>
          </footer>
        </main>
      </div>

      {adPopup && (
        <AdPopupModal
          scriptSnippet={adPopup.scriptSnippet}
          autoCloseSeconds={adPopup.autoCloseSeconds}
          onClose={() => setAdPopup(null)}
        />
      )}

      <MonetagScripts
        inPagePushEnabled={monetagInPagePushEnabled}
        vignetteEnabled={monetagVignetteEnabled}
        pushNotificationsEnabled={monetagPushNotificationsEnabled}
      />
    </div>
  );
}
