import React, { useMemo, useState } from 'react';
import { Loader2, LocateFixed, Search, Star, X } from 'lucide-react';
import {
  KTTV_NAM_BO_OFFICES,
  KttvOfficeId,
  REGION_LABELS,
  RegionGroup,
  TIDE_STATIONS,
  TideStation,
} from '../data/stations';
import {
  evaluateTideHeightAt,
  evaluateTideRateCmPerHour,
  formatHeight,
  HeightUnit,
  classifyAlertLevel,
} from '../utils/tideEngine';
import {
  formatDistanceKm,
  GeoCoords,
  haversineDistanceKm,
  rankStationsByDistance,
} from '../utils/stationGeo';
import { partitionSidebarStations } from '../utils/stationOrder';

export type StationFilterMode = 'all' | 'inland' | 'favorites' | 'east' | 'west';

interface StationSidebarProps {
  selectedStationId: string;
  onSelectStation: (stationId: string) => void;
  selectedOfficeId: KttvOfficeId | 'all';
  onSelectOfficeId: (officeId: KttvOfficeId | 'all') => void;
  favoriteIds: string[];
  onToggleFavorite: (stationId: string) => void;
  referenceDateStr: string;
  referenceMinutes: number;
  unit: HeightUnit;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  userCoords: GeoCoords | null;
  locating: boolean;
  onLocateNearest: () => void;
}

const REGION_ORDER: RegionGroup[] = [
  'noi_dia_dbscl',
  'dong_nam_bo',
  'song_tien',
  'song_hau_ca_mau',
  'bien_tay',
];

export const StationSidebar: React.FC<StationSidebarProps> = ({
  selectedStationId,
  onSelectStation,
  selectedOfficeId,
  onSelectOfficeId,
  favoriteIds,
  onToggleFavorite,
  referenceDateStr,
  referenceMinutes,
  unit,
  mobileOpen,
  onCloseMobile,
  userCoords,
  locating,
  onLocateNearest,
}) => {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<StationFilterMode>('all');

  const stationDistances = useMemo(() => {
    const map = new Map<string, number>();
    if (!userCoords) return map;
    for (const s of TIDE_STATIONS) {
      map.set(s.id, haversineDistanceKm(userCoords.lat, userCoords.lon, s.lat, s.lon));
    }
    return map;
  }, [userCoords]);

  const nearestTopStations = useMemo(() => {
    if (!userCoords) return [];
    return rankStationsByDistance(userCoords.lat, userCoords.lon, TIDE_STATIONS).slice(0, 3);
  }, [userCoords]);

  const officeCounts = useMemo(() => {
    const counts = new Map<KttvOfficeId, number>();
    for (const s of TIDE_STATIONS) {
      counts.set(s.kttvOfficeId, (counts.get(s.kttvOfficeId) ?? 0) + 1);
    }
    return counts;
  }, []);

  const stationSnapshots = useMemo(() => {
    const map = new Map<
      string,
      { height: number; rate: number; alertLevel: ReturnType<typeof classifyAlertLevel> }
    >();
    for (const s of TIDE_STATIONS) {
      const height = evaluateTideHeightAt(s, referenceDateStr, referenceMinutes);
      const rate = evaluateTideRateCmPerHour(s, referenceDateStr, referenceMinutes);
      map.set(s.id, {
        height,
        rate,
        alertLevel: classifyAlertLevel(s, height),
      });
    }
    return map;
  }, [referenceDateStr, referenceMinutes]);

  const filteredStations = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TIDE_STATIONS.filter((s) => {
      if (selectedOfficeId !== 'all' && s.kttvOfficeId !== selectedOfficeId) return false;
      if (filterMode === 'inland' && !s.isInland) return false;
      if (filterMode === 'favorites' && !favoriteIds.includes(s.id)) return false;
      if (filterMode === 'east' && s.seaInfluence !== 'Biển Đông') return false;
      if (filterMode === 'west' && s.seaInfluence !== 'Biển Tây') return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.province.toLowerCase().includes(q) ||
        s.waterway.toLowerCase().includes(q) ||
        s.officialAgency.toLowerCase().includes(q)
      );
    });
  }, [query, filterMode, favoriteIds, selectedOfficeId]);

  const { favoriteStations, remainingStations } = useMemo(
    () => partitionSidebarStations(filteredStations, favoriteIds),
    [filteredStations, favoriteIds]
  );

  const groupedStations = useMemo(() => {
    const groups: { key: RegionGroup; label: string; stations: TideStation[] }[] = [];
    for (const key of REGION_ORDER) {
      const stations = remainingStations.filter((s) => s.regionGroup === key);
      if (stations.length > 0) {
        groups.push({ key, label: REGION_LABELS[key], stations });
      }
    }
    return groups;
  }, [remainingStations]);

  const renderStationItem = (station: TideStation, keyPrefix = '') => {
    const isSelected = station.id === selectedStationId;
    const isFav = favoriteIds.includes(station.id);
    const snap = stationSnapshots.get(station.id);
    const rising = (snap?.rate ?? 0) > 2;
    const falling = (snap?.rate ?? 0) < -2;

    return (
      <li key={`${keyPrefix}${station.id}`} className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            onSelectStation(station.id);
            onCloseMobile();
          }}
          aria-current={isSelected ? 'true' : undefined}
          className={`flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg transition-colors flex items-center justify-between gap-2 ${
            isSelected
              ? 'bg-[#E0F2FE]/70 text-[#0C2340]'
              : 'hover:bg-[#F6F8FA] text-[#0F1E2E]'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`text-sm truncate ${
                  isSelected ? 'font-semibold text-[#0C2340]' : 'font-medium'
                }`}
              >
                {station.name}
              </span>
            </div>
            <div className="text-xs text-slate-500 truncate">
              {station.province} · {station.waterway}
              {stationDistances.has(station.id)
                ? ` · ${formatDistanceKm(stationDistances.get(station.id)!)}`
                : ''}
            </div>
            {station.kttvCode && (
              <div className="text-[11px] font-medium text-[#0F766E] truncate">
                KTTV trực tiếp · kttv.gov.vn
              </div>
            )}
          </div>

          {snap && (
            <div className="text-right shrink-0">
              <div
                className={`text-xs font-mono font-semibold tabular-nums ${
                  snap.alertLevel === 'bd3'
                    ? 'text-[#BE123C]'
                    : snap.alertLevel === 'bd2' || snap.alertLevel === 'bd1'
                    ? 'text-[#B45309]'
                    : 'text-[#0C2340]'
                }`}
              >
                {formatHeight(snap.height, unit)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                {rising ? '▲ Lên' : falling ? '▼ Xuống' : '— Đứng'}
              </div>
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => onToggleFavorite(station.id)}
          aria-label={
            isFav
              ? `Bỏ lưu trạm ${station.name}`
              : `Lưu trạm yêu thích ${station.name}`
          }
          aria-pressed={isFav}
          className={`p-2 rounded-md shrink-0 transition-colors ${
            isFav
              ? 'text-[#D97706] hover:bg-amber-50'
              : 'text-slate-300 hover:text-slate-500 hover:bg-[#F6F8FA]'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
        </button>
      </li>
    );
  };

  const sidebarInner = (
    <div className="flex h-full flex-col bg-white border-r border-[#DCE4EC]">
      <div className="p-4 border-b border-[#DCE4EC] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#0C2340]">
            Trạm thủy văn ({filteredStations.length}/{TIDE_STATIONS.length})
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onLocateNearest}
              disabled={locating}
              data-testid="sidebar-locate-btn"
              title="Lấy vị trí thiết bị để tìm trạm gần nhất"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#0369A1] bg-[#E0F2FE]/70 hover:bg-[#E0F2FE] rounded-md transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {locating ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <LocateFixed className="w-3 h-3" aria-hidden="true" />
              )}
              Gần tôi
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Đóng danh sách trạm"
              className="lg:hidden p-1.5 -mr-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="station-search-input" className="sr-only">
            Tìm kiếm trạm thủy văn theo tên, tỉnh hoặc sông
          </label>
          <input
            id="station-search-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm trạm, tỉnh, sông, Đài KTTV..."
            className="w-full pl-9 pr-8 py-2 text-sm bg-[#F6F8FA] border border-[#DCE4EC] rounded-lg text-[#0F1E2E] placeholder:text-slate-400 focus:outline-none focus:border-[#0369A1] focus:bg-white transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Lọc trạm theo khu vực"
          className="grid grid-cols-5 gap-0.5 p-1 bg-[#F1F5F9] rounded-lg"
        >
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'inland', label: 'Nội địa' },
              { id: 'favorites', label: 'Lưu' },
              { id: 'east', label: 'B.Đông' },
              { id: 'west', label: 'B.Tây' },
            ] as { id: StationFilterMode; label: string }[]
          ).map((tab) => {
            const active = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`py-1.5 px-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-[#0C2340] shadow-xs'
                    : 'text-slate-600 hover:text-[#0C2340]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div>
          <label htmlFor="kttv-office-filter" className="sr-only">
            Lọc theo Đài KTTV khu vực Nam Bộ
          </label>
          <select
            id="kttv-office-filter"
            data-testid="kttv-office-filter"
            value={selectedOfficeId}
            onChange={(e) => onSelectOfficeId(e.target.value as KttvOfficeId | 'all')}
            className="w-full px-2.5 py-1.5 text-xs font-medium text-[#0C2340] bg-[#F6F8FA] border border-[#DCE4EC] rounded-lg focus:outline-none focus:border-[#0369A1] focus:bg-white transition-colors"
          >
            <option value="all">
              Tất cả {KTTV_NAM_BO_OFFICES.length} Đài KTTV Nam Bộ ({TIDE_STATIONS.length})
            </option>
            {KTTV_NAM_BO_OFFICES.map((office) => (
              <option key={office.id} value={office.id}>
                {office.name} ({officeCounts.get(office.id) ?? 0})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
        {nearestTopStations.length > 0 &&
          !query.trim() &&
          filterMode === 'all' &&
          selectedOfficeId === 'all' && (
            <div data-testid="sidebar-nearest-group" className="space-y-1">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-[#0F766E] flex items-center gap-1">
                <LocateFixed className="w-3 h-3" aria-hidden="true" />
                Gần vị trí của bạn nhất
              </div>
              <ul className="space-y-0.5">
                {nearestTopStations.map(({ station, distanceKm }) => {
                  const isSelected = station.id === selectedStationId;
                  const isFav = favoriteIds.includes(station.id);
                  const snap = stationSnapshots.get(station.id);
                  return (
                    <li key={`near-${station.id}`} className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectStation(station.id);
                          onCloseMobile();
                        }}
                        className={`flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg transition-colors flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-[#E0F2FE]/80 text-[#0C2340]'
                            : 'bg-[#F0FDF4]/60 hover:bg-[#F0FDF4] text-[#0F1E2E]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate text-[#0C2340]">
                            {station.name}
                          </div>
                          <div className="text-xs text-[#0F766E] font-medium truncate">
                            Cách ~{formatDistanceKm(distanceKm)} · {station.province}
                          </div>
                        </div>
                        {snap && (
                          <div className="text-xs font-mono font-semibold tabular-nums text-[#0C2340] shrink-0">
                            {formatHeight(snap.height, unit)}
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(station.id)}
                        aria-label={
                          isFav
                            ? `Bỏ lưu trạm ${station.name}`
                            : `Lưu trạm yêu thích ${station.name}`
                        }
                        aria-pressed={isFav}
                        className={`p-2 rounded-md shrink-0 transition-colors ${
                          isFav
                            ? 'text-[#D97706] hover:bg-amber-50'
                            : 'text-slate-300 hover:text-slate-500 hover:bg-[#F6F8FA]'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

        {favoriteStations.length > 0 && (
          <div data-testid="sidebar-favorites-group" className="space-y-1">
            <div className="px-2.5 py-1 text-[11px] font-semibold text-[#B45309] flex items-center gap-1">
              <Star className="w-3 h-3 fill-current" aria-hidden="true" />
              Trạm ưa thích ({favoriteStations.length})
            </div>
            <ul className="space-y-0.5">
              {favoriteStations.map((station) => renderStationItem(station, 'fav-'))}
            </ul>
          </div>
        )}

        {favoriteStations.length === 0 && groupedStations.length === 0 ? (
          <div className="px-3 py-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              {filterMode === 'favorites'
                ? 'Chưa có trạm yêu thích nào'
                : 'Không tìm thấy trạm phù hợp'}
            </p>
            <p className="text-xs text-slate-500">
              {filterMode === 'favorites'
                ? 'Nhấn biểu tượng ngôi sao bên cạnh trạm để lưu nhanh.'
                : 'Thử bỏ lọc Đài KTTV hoặc nhập từ khóa khác như Cần Thơ, Vũng Tàu, Vàm Láng.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilterMode('all');
                onSelectOfficeId('all');
              }}
              className="mt-2 px-3 py-1.5 text-xs font-medium text-[#0369A1] hover:text-[#0C2340] underline underline-offset-4"
            >
              Hiển thị tất cả trạm
            </button>
          </div>
        ) : (
          groupedStations.map((group) => (
            <div key={group.key} className="space-y-1">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-500">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.stations.map((station) => renderStationItem(station))}
              </ul>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed-width left sidebar */}
      <aside className="hidden lg:block w-[280px] shrink-0 h-[calc(100vh-57px)] sticky top-[57px]">
        {sidebarInner}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Chọn trạm thủy văn"
        >
          <div
            className="fixed inset-0 bg-[#081829]/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[300px] max-w-[85vw] h-full shadow-xl">
            {sidebarInner}
          </div>
        </div>
      )}
    </>
  );
};
