import type {
  DeviceType,
  IpDeviceStatRecord,
  TrafficSummaryResponse,
  TrafficVisitRecord,
} from '../server/trafficStore';

export interface SiteVisitRecordInput {
  id: string;
  timestampMs: number;
  visitorId: string;
  ipAddress: string;
  deviceType: DeviceType;
  stationId: string;
  stationName: string;
  path: string;
  referrerHost: string;
  eventType: 'pageview' | 'station_view';
}

export interface SanitizedSiteVisitPayload {
  visitorId: string;
  ipAddress: string;
  deviceType: DeviceType;
  stationId: string;
  stationName: string;
  path: string;
  referrerHost: string;
  eventType: 'pageview' | 'station_view';
}

export interface SanitizedAdSettingsPayload {
  popupEnabled: boolean;
  popupAutoCloseSeconds: number;
  popupScriptSnippet: string;
  bannerEnabled: boolean;
  bannerScriptSnippet: string;
  monetagInPagePushEnabled: boolean;
  monetagVignetteEnabled: boolean;
  monetagPushNotificationsEnabled: boolean;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const ACTIVE_WINDOW_MS = 15 * 60 * 1000;

// Verbatim constants synced with firebase-blueprint.json & firestore.rules
export const BLUEPRINT_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const MAX_AD_SCRIPT_CHARS = 16000;
export const MIN_AUTO_CLOSE_SECONDS = 1;
export const MAX_AUTO_CLOSE_SECONDS = 120;

function sanitizeIdentifier(raw: string | undefined, fallback: string, maxLen: number): string {
  const cleaned = (raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
  return cleaned.length > 0 && BLUEPRINT_ID_REGEX.test(cleaned) ? cleaned : fallback;
}

export function sanitizeSiteVisitForFirestore(input: {
  visitorId?: string;
  ipAddress?: string;
  deviceType?: string;
  stationId?: string;
  stationName?: string;
  path?: string;
  referrerHost?: string;
  eventType?: string;
}): SanitizedSiteVisitPayload {
  const deviceType: DeviceType =
    input.deviceType === 'mobile' || input.deviceType === 'tablet' || input.deviceType === 'desktop'
      ? input.deviceType
      : 'desktop';
  const eventType: 'pageview' | 'station_view' =
    input.eventType === 'station_view' ? 'station_view' : 'pageview';
  const rawPath = (input.path || '/').trim().slice(0, 120) || '/';
  const safePath = rawPath === '/admin' ? '/' : rawPath;

  return {
    visitorId: sanitizeIdentifier(input.visitorId, 'anon_visitor', 64),
    ipAddress: ((input.ipAddress || '').trim() || 'Không xác định').slice(0, 64),
    deviceType,
    stationId: sanitizeIdentifier(input.stationId, 'can-tho', 64),
    stationName: ((input.stationName || '').trim() || 'Cần Thơ').slice(0, 80),
    path: safePath,
    referrerHost: ((input.referrerHost || '').trim() || 'Truy cập trực tiếp').slice(0, 120),
    eventType,
  };
}

export function sanitizeAdSettingsForFirestore(input: {
  popupEnabled?: unknown;
  popupAutoCloseSeconds?: unknown;
  popupScriptSnippet?: unknown;
  bannerEnabled?: unknown;
  bannerScriptSnippet?: unknown;
  monetagInPagePushEnabled?: unknown;
  monetagVignetteEnabled?: unknown;
  monetagPushNotificationsEnabled?: unknown;
}): SanitizedAdSettingsPayload {
  const rawSec = input.popupAutoCloseSeconds;
  const parsedSec = rawSec === '' || rawSec === null || rawSec === undefined ? NaN : Number(rawSec);
  const clampedSec = Number.isFinite(parsedSec)
    ? Math.min(MAX_AUTO_CLOSE_SECONDS, Math.max(MIN_AUTO_CLOSE_SECONDS, Math.round(parsedSec)))
    : 5;

  const popupSnippet =
    typeof input.popupScriptSnippet === 'string'
      ? input.popupScriptSnippet.trim().slice(0, MAX_AD_SCRIPT_CHARS)
      : '';
  const bannerSnippet =
    typeof input.bannerScriptSnippet === 'string'
      ? input.bannerScriptSnippet.trim().slice(0, MAX_AD_SCRIPT_CHARS)
      : '';

  return {
    popupEnabled: Boolean(input.popupEnabled),
    popupAutoCloseSeconds: clampedSec,
    popupScriptSnippet: popupSnippet,
    bannerEnabled: Boolean(input.bannerEnabled),
    bannerScriptSnippet: bannerSnippet,
    monetagInPagePushEnabled:
      typeof input.monetagInPagePushEnabled === 'boolean'
        ? input.monetagInPagePushEnabled
        : true,
    monetagVignetteEnabled:
      typeof input.monetagVignetteEnabled === 'boolean'
        ? input.monetagVignetteEnabled
        : true,
    monetagPushNotificationsEnabled:
      typeof input.monetagPushNotificationsEnabled === 'boolean'
        ? input.monetagPushNotificationsEnabled
        : true,
  };
}

function getVnParts(epochMs: number) {
  const d = new Date(epochMs + VN_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hour = String(d.getUTCHours()).padStart(2, '0');
  const minute = String(d.getUTCMinutes()).padStart(2, '0');
  const second = String(d.getUTCSeconds()).padStart(2, '0');
  return {
    dateStr: `${year}-${month}-${day}`,
    hourKey: `${year}-${month}-${day}T${hour}`,
    vnTimeLabel: `${hour}:${minute}:${second} ${day}/${month}/${year}`,
    shortDateLabel: `${day}/${month}`,
    hourLabel: `${hour}h`,
  };
}

export function aggregateFirestoreVisitsToSummary(
  visits: SiteVisitRecordInput[],
  nowMs: number = Date.now()
): TrafficSummaryResponse {
  const sortedAsc = [...visits].sort((a, b) => a.timestampMs - b.timestampMs);
  const todayParts = getVnParts(nowMs);
  const yesterdayParts = getVnParts(nowMs - 24 * 60 * 60 * 1000);

  let totalPageviews = 0;
  let totalStationViews = 0;
  const uniqueVisitors = new Set<string>();
  const uniqueIpsAll = new Set<string>();
  const todayUniqueIpsSet = new Set<string>();
  const activeVisitors = new Set<string>();

  const dailyPageviews = new Map<string, number>();
  const dailyUniqueMap = new Map<string, Set<string>>();
  const hourlyPageviews = new Map<string, number>();
  const devices: Record<DeviceType, number> = { mobile: 0, desktop: 0, tablet: 0 };
  const stationMap = new Map<string, { stationId: string; stationName: string; views: number }>();
  const ipMap = new Map<
    string,
    {
      ipAddress: string;
      pageviews: number;
      stationViews: number;
      deviceTypes: Set<DeviceType>;
      deviceCounts: Record<DeviceType, number>;
      lastStationName: string;
      firstSeenMs: number;
      lastSeenMs: number;
    }
  >();

  const recentPageviews: { timestampMs: number; record: TrafficVisitRecord }[] = [];

  for (const v of sortedAsc) {
    if (v.path === '/admin' || v.path.startsWith('/admin/')) continue;
    const parts = getVnParts(v.timestampMs);
    uniqueVisitors.add(v.visitorId);
    if (nowMs - v.timestampMs <= ACTIVE_WINDOW_MS) {
      activeVisitors.add(v.visitorId);
    }

    if (v.ipAddress && v.ipAddress !== 'Không xác định') {
      uniqueIpsAll.add(v.ipAddress);
      if (parts.dateStr === todayParts.dateStr) {
        todayUniqueIpsSet.add(v.ipAddress);
      }
    }

    const stEntry = stationMap.get(v.stationId) ?? {
      stationId: v.stationId,
      stationName: v.stationName,
      views: 0,
    };
    stEntry.stationName = v.stationName;
    stEntry.views += 1;
    stationMap.set(v.stationId, stEntry);
    totalStationViews += 1;

    const ipEntry = ipMap.get(v.ipAddress) ?? {
      ipAddress: v.ipAddress,
      pageviews: 0,
      stationViews: 0,
      deviceTypes: new Set<DeviceType>(),
      deviceCounts: { mobile: 0, desktop: 0, tablet: 0 },
      lastStationName: v.stationName,
      firstSeenMs: v.timestampMs,
      lastSeenMs: v.timestampMs,
    };
    ipEntry.stationViews += 1;
    ipEntry.deviceTypes.add(v.deviceType);
    ipEntry.deviceCounts[v.deviceType] = (ipEntry.deviceCounts[v.deviceType] || 0) + 1;
    if (v.timestampMs >= ipEntry.lastSeenMs) {
      ipEntry.lastSeenMs = v.timestampMs;
      ipEntry.lastStationName = v.stationName;
    }
    if (v.timestampMs < ipEntry.firstSeenMs) {
      ipEntry.firstSeenMs = v.timestampMs;
    }
    ipMap.set(v.ipAddress, ipEntry);

    if (v.eventType === 'pageview') {
      totalPageviews += 1;
      ipEntry.pageviews += 1;
      devices[v.deviceType] = (devices[v.deviceType] || 0) + 1;
      dailyPageviews.set(parts.dateStr, (dailyPageviews.get(parts.dateStr) ?? 0) + 1);
      const daySet = dailyUniqueMap.get(parts.dateStr) ?? new Set<string>();
      daySet.add(v.visitorId);
      dailyUniqueMap.set(parts.dateStr, daySet);
      hourlyPageviews.set(parts.hourKey, (hourlyPageviews.get(parts.hourKey) ?? 0) + 1);

      recentPageviews.push({
        timestampMs: v.timestampMs,
        record: {
          id: v.id,
          timestampIso: new Date(v.timestampMs).toISOString(),
          vnTimeLabel: parts.vnTimeLabel,
          visitorShortId: v.visitorId.slice(0, 12),
          ipAddress: v.ipAddress,
          deviceType: v.deviceType,
          stationId: v.stationId,
          stationName: v.stationName,
          path: v.path,
          referrerHost: v.referrerHost,
          eventType: v.eventType,
        },
      });
    }
  }

  const last7Days: TrafficSummaryResponse['last7Days'] = [];
  for (let i = 6; i >= 0; i--) {
    const p = getVnParts(nowMs - i * 24 * 60 * 60 * 1000);
    last7Days.push({
      dateStr: p.dateStr,
      label: p.shortDateLabel,
      pageviews: dailyPageviews.get(p.dateStr) ?? 0,
      uniqueVisitors: dailyUniqueMap.get(p.dateStr)?.size ?? 0,
    });
  }

  const last24Hours: TrafficSummaryResponse['last24Hours'] = [];
  for (let i = 23; i >= 0; i--) {
    const p = getVnParts(nowMs - i * 60 * 60 * 1000);
    last24Hours.push({
      hourKey: p.hourKey,
      label: p.hourLabel,
      pageviews: hourlyPageviews.get(p.hourKey) ?? 0,
    });
  }

  const topStations = Array.from(stationMap.values())
    .sort((a, b) => b.views - a.views)
    .slice(0, 10);

  const ipStats: IpDeviceStatRecord[] = Array.from(ipMap.values())
    .sort((a, b) => b.lastSeenMs - a.lastSeenMs || b.pageviews - a.pageviews)
    .slice(0, 200)
    .map((entry) => {
      const sortedDevices: DeviceType[] = ['mobile', 'desktop', 'tablet'];
      let primaryDevice: DeviceType = 'desktop';
      let bestCount = -1;
      for (const dt of sortedDevices) {
        if (entry.deviceCounts[dt] > bestCount) {
          bestCount = entry.deviceCounts[dt];
          primaryDevice = dt;
        }
      }
      return {
        ipAddress: entry.ipAddress,
        primaryDevice,
        deviceTypes: Array.from(entry.deviceTypes),
        deviceCounts: entry.deviceCounts,
        pageviews: entry.pageviews,
        stationViews: entry.stationViews,
        lastStationName: entry.lastStationName,
        firstSeenVnLabel: getVnParts(entry.firstSeenMs).vnTimeLabel,
        lastSeenVnLabel: getVnParts(entry.lastSeenMs).vnTimeLabel,
        lastSeenMs: entry.lastSeenMs,
      };
    });

  const recentVisits = recentPageviews
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .slice(0, 30)
    .map((item) => item.record);

  const earliestMs = sortedAsc.length > 0 ? sortedAsc[0].timestampMs : nowMs;

  return {
    overview: {
      totalPageviews,
      todayPageviews: dailyPageviews.get(todayParts.dateStr) ?? 0,
      yesterdayPageviews: dailyPageviews.get(yesterdayParts.dateStr) ?? 0,
      uniqueVisitorsTotal: uniqueVisitors.size,
      todayUniqueVisitors: dailyUniqueMap.get(todayParts.dateStr)?.size ?? 0,
      uniqueIpsTotal: uniqueIpsAll.size,
      todayUniqueIps: todayUniqueIpsSet.size,
      activeLast15Min: activeVisitors.size,
      totalStationViews,
    },
    last7Days,
    last24Hours,
    devices,
    topStations,
    ipStats,
    recentVisits,
    serverStartedAtIso: new Date(earliestMs).toISOString(),
    generatedAtIso: new Date(nowMs).toISOString(),
  };
}
