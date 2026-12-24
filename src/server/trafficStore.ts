import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type DeviceType = 'mobile' | 'desktop' | 'tablet';
export type TrafficEventType = 'pageview' | 'station_view';

export interface TrafficVisitInput {
  visitorId?: string;
  ipAddress?: string;
  stationId?: string;
  stationName?: string;
  path?: string;
  referrer?: string;
  userAgent?: string;
  eventType?: TrafficEventType;
}

export interface TrafficVisitRecord {
  id: string;
  timestampIso: string;
  vnTimeLabel: string;
  visitorShortId: string;
  ipAddress: string;
  path: string;
  stationId: string;
  stationName: string;
  deviceType: DeviceType;
  referrerHost: string;
  eventType: TrafficEventType;
}

export interface IpDeviceStatRecord {
  ipAddress: string;
  primaryDevice: DeviceType;
  deviceTypes: DeviceType[];
  deviceCounts: Record<DeviceType, number>;
  pageviews: number;
  stationViews: number;
  lastStationName: string;
  firstSeenVnLabel: string;
  lastSeenVnLabel: string;
  lastSeenMs: number;
}

interface DailyBucket {
  pageviews: number;
  uniqueVisitorIds: string[];
  uniqueIps?: string[];
}

interface HourlyBucket {
  pageviews: number;
  uniqueVisitorIds: string[];
}

interface PersistedTrafficData {
  version: 1;
  totalPageviews: number;
  totalStationViews: number;
  uniqueVisitorIds: string[];
  dailyStats: Record<string, DailyBucket>;
  hourlyStats: Record<string, HourlyBucket>;
  deviceCounts: Record<DeviceType, number>;
  stationCounts: Record<string, { stationId: string; stationName: string; views: number }>;
  ipStats: Record<string, IpDeviceStatRecord>;
  recentVisits: TrafficVisitRecord[];
  visitorLastSeen: Record<string, number>;
}

export interface TrafficSummaryResponse {
  overview: {
    totalPageviews: number;
    todayPageviews: number;
    yesterdayPageviews: number;
    uniqueVisitorsTotal: number;
    todayUniqueVisitors: number;
    uniqueIpsTotal: number;
    todayUniqueIps: number;
    activeLast15Min: number;
    totalStationViews: number;
  };
  last7Days: {
    dateStr: string;
    label: string;
    pageviews: number;
    uniqueVisitors: number;
  }[];
  last24Hours: {
    hourKey: string;
    label: string;
    pageviews: number;
  }[];
  devices: Record<DeviceType, number>;
  topStations: {
    stationId: string;
    stationName: string;
    views: number;
  }[];
  ipStats: IpDeviceStatRecord[];
  recentVisits: TrafficVisitRecord[];
  serverStartedAtIso: string;
  generatedAtIso: string;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const ACTIVE_WINDOW_MS = 15 * 60 * 1000;
const MAX_UNIQUE_VISITORS = 50000;
const MAX_TRACKED_IPS = 20000;
const MAX_RECENT_VISITS = 100;
const MAX_DAILY_BUCKETS = 90;
const MAX_HOURLY_BUCKETS = 72;

export function getVietnamDateParts(epochMs: number): {
  dateStr: string;
  hourKey: string;
  vnTimeLabel: string;
  shortDateLabel: string;
  hourLabel: string;
} {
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

export function detectDeviceType(userAgent: string): DeviceType {
  const ua = (userAgent || '').toLowerCase();
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) {
    return 'tablet';
  }
  if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

export function sanitizeReferrerHost(rawReferrer: string | undefined): string {
  if (!rawReferrer || typeof rawReferrer !== 'string') return 'Trực tiếp';
  const trimmed = rawReferrer.trim();
  if (!trimmed) return 'Trực tiếp';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'Trực tiếp';
    }
    return parsed.hostname.slice(0, 80) || 'Trực tiếp';
  } catch {
    return 'Trực tiếp';
  }
}

export function sanitizeCleanText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

export function normalizeVisitorId(raw: unknown): string {
  if (typeof raw === 'string') {
    const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (clean.length >= 6) return clean;
  }
  return `v_${crypto.randomBytes(8).toString('hex')}`;
}

export function normalizeIpAddress(raw: unknown): string {
  if (typeof raw !== 'string') return 'Không rõ';
  // Handle comma-separated X-Forwarded-For chains (take first client hop)
  const firstHop = raw.split(',')[0]?.trim() ?? '';
  if (!firstHop) return 'Không rõ';

  // Strip IPv6-mapped IPv4 prefix (::ffff:127.0.0.1 -> 127.0.0.1)
  let cleaned = firstHop.replace(/^::ffff:/i, '');
  if (cleaned === '::1') cleaned = '127.0.0.1';

  // Keep only valid IPv4/IPv6 characters
  cleaned = cleaned.replace(/[^0-9a-fA-F:.]/g, '').slice(0, 45);
  return cleaned || 'Không rõ';
}

function getPrimaryDevice(counts: Record<DeviceType, number>): DeviceType {
  if (counts.mobile >= counts.desktop && counts.mobile >= counts.tablet) return 'mobile';
  if (counts.tablet > counts.desktop) return 'tablet';
  return 'desktop';
}

function createEmptyData(): PersistedTrafficData {
  return {
    version: 1,
    totalPageviews: 0,
    totalStationViews: 0,
    uniqueVisitorIds: [],
    dailyStats: {},
    hourlyStats: {},
    deviceCounts: {
      mobile: 0,
      desktop: 0,
      tablet: 0,
    },
    stationCounts: {},
    ipStats: {},
    recentVisits: [],
    visitorLastSeen: {},
  };
}

export function resolvePersistentDataDir(appDir: string, envDataDir?: string): string {
  const trimmedEnv = (envDataDir || '').trim();
  if (trimmedEnv) {
    const resolved = path.resolve(trimmedEnv);
    fs.mkdirSync(resolved, { recursive: true });
    return resolved;
  }
  const externalDir = path.resolve(appDir, '..', 'trieucuulong-data');
  try {
    fs.mkdirSync(externalDir, { recursive: true });
    fs.accessSync(externalDir, fs.constants.W_OK);
    return externalDir;
  } catch {
    const fallbackDir = path.resolve(appDir, '.data');
    fs.mkdirSync(fallbackDir, { recursive: true });
    return fallbackDir;
  }
}

export function migrateLegacyDataFile(targetPath: string, legacyPath: string): void {
  try {
    if (path.resolve(targetPath) === path.resolve(legacyPath)) return;
    if (fs.existsSync(targetPath) || !fs.existsSync(legacyPath)) return;
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.copyFileSync(legacyPath, targetPath);
  } catch {}
}

export class TrafficTracker {
  private data: PersistedTrafficData;
  private uniqueVisitorSet: Set<string>;
  private readonly filePath: string | null;
  private readonly serverStartedAtIso: string;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private readonly persistDebounceMs: number;

  constructor(
    filePath: string | null = null,
    nowMs: number = Date.now(),
    persistDebounceMs: number = 20_000
  ) {
    this.filePath = filePath;
    this.persistDebounceMs = Math.max(0, persistDebounceMs);
    this.serverStartedAtIso = new Date(nowMs).toISOString();
    this.data = this.loadFromDisk();
    this.uniqueVisitorSet = new Set(this.data.uniqueVisitorIds);
  }

  private schedulePersist(): void {
    if (!this.filePath) return;
    if (this.persistDebounceMs <= 0) {
      this.persistToDisk();
      return;
    }
    this.dirty = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      if (this.dirty) {
        this.dirty = false;
        this.persistToDisk();
      }
    }, this.persistDebounceMs);
    if (typeof this.persistTimer.unref === 'function') {
      this.persistTimer.unref();
    }
  }

  public flush(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.dirty) {
      this.dirty = false;
      this.persistToDisk();
    }
  }

  private loadFromDisk(): PersistedTrafficData {
    if (!this.filePath) return createEmptyData();
    try {
      if (!fs.existsSync(this.filePath)) {
        return createEmptyData();
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedTrafficData>;
      if (!parsed || typeof parsed !== 'object') return createEmptyData();
      return {
        version: 1,
        totalPageviews: Number.isFinite(parsed.totalPageviews) ? Number(parsed.totalPageviews) : 0,
        totalStationViews: Number.isFinite(parsed.totalStationViews)
          ? Number(parsed.totalStationViews)
          : 0,
        uniqueVisitorIds: Array.isArray(parsed.uniqueVisitorIds)
          ? parsed.uniqueVisitorIds.filter((v): v is string => typeof v === 'string')
          : [],
        dailyStats:
          parsed.dailyStats && typeof parsed.dailyStats === 'object' ? parsed.dailyStats : {},
        hourlyStats:
          parsed.hourlyStats && typeof parsed.hourlyStats === 'object' ? parsed.hourlyStats : {},
        deviceCounts: {
          mobile: Number(parsed.deviceCounts?.mobile) || 0,
          desktop: Number(parsed.deviceCounts?.desktop) || 0,
          tablet: Number(parsed.deviceCounts?.tablet) || 0,
        },
        stationCounts:
          parsed.stationCounts && typeof parsed.stationCounts === 'object'
            ? parsed.stationCounts
            : {},
        ipStats:
          parsed.ipStats && typeof parsed.ipStats === 'object' ? parsed.ipStats : {},
        recentVisits: Array.isArray(parsed.recentVisits)
          ? parsed.recentVisits.slice(0, MAX_RECENT_VISITS).map((item) => ({
              ...item,
              ipAddress: normalizeIpAddress(item.ipAddress),
            }))
          : [],
        visitorLastSeen:
          parsed.visitorLastSeen && typeof parsed.visitorLastSeen === 'object'
            ? parsed.visitorLastSeen
            : {},
      };
    } catch {
      return createEmptyData();
    }
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Non-fatal persistence error; keep in-memory analytics working
    }
  }

  private pruneOldBuckets(nowMs: number): void {
    const dailyKeys = Object.keys(this.data.dailyStats).sort();
    if (dailyKeys.length > MAX_DAILY_BUCKETS) {
      const toRemove = dailyKeys.slice(0, dailyKeys.length - MAX_DAILY_BUCKETS);
      for (const k of toRemove) delete this.data.dailyStats[k];
    }

    const hourlyKeys = Object.keys(this.data.hourlyStats).sort();
    if (hourlyKeys.length > MAX_HOURLY_BUCKETS) {
      const toRemove = hourlyKeys.slice(0, hourlyKeys.length - MAX_HOURLY_BUCKETS);
      for (const k of toRemove) delete this.data.hourlyStats[k];
    }

    const cutoff = nowMs - 24 * 60 * 60 * 1000;
    for (const [vid, ts] of Object.entries(this.data.visitorLastSeen)) {
      if (ts < cutoff) {
        delete this.data.visitorLastSeen[vid];
      }
    }

    const ipEntries = Object.entries(this.data.ipStats);
    if (ipEntries.length > MAX_TRACKED_IPS) {
      ipEntries.sort((a, b) => b[1].lastSeenMs - a[1].lastSeenMs);
      const keep = ipEntries.slice(0, MAX_TRACKED_IPS);
      this.data.ipStats = Object.fromEntries(keep);
    }
  }

  public recordVisit(input: TrafficVisitInput, nowMs: number = Date.now()): boolean {
    const cleanPath = sanitizeCleanText(input.path, '/', 120);
    if (cleanPath.startsWith('/admin') || cleanPath.startsWith('/api')) {
      return false;
    }

    const eventType: TrafficEventType =
      input.eventType === 'station_view' ? 'station_view' : 'pageview';
    const visitorId = normalizeVisitorId(input.visitorId);
    const ipAddress = normalizeIpAddress(input.ipAddress);
    const stationId = sanitizeCleanText(input.stationId, '', 48).replace(/[^a-z0-9-]/gi, '');
    const stationName = sanitizeCleanText(input.stationName, stationId || 'Không xác định', 64);
    const deviceType = detectDeviceType(input.userAgent || '');
    const referrerHost = sanitizeReferrerHost(input.referrer);
    const vnParts = getVietnamDateParts(nowMs);

    this.data.visitorLastSeen[visitorId] = nowMs;

    if (!this.uniqueVisitorSet.has(visitorId)) {
      this.uniqueVisitorSet.add(visitorId);
      this.data.uniqueVisitorIds.push(visitorId);
      if (this.data.uniqueVisitorIds.length > MAX_UNIQUE_VISITORS) {
        const dropped = this.data.uniqueVisitorIds.shift();
        if (dropped) this.uniqueVisitorSet.delete(dropped);
      }
    }

    // Upsert per-IP device statistics
    let ipEntry = this.data.ipStats[ipAddress];
    if (!ipEntry) {
      ipEntry = {
        ipAddress,
        primaryDevice: deviceType,
        deviceTypes: [deviceType],
        deviceCounts: { mobile: 0, desktop: 0, tablet: 0 },
        pageviews: 0,
        stationViews: 0,
        lastStationName: stationName,
        firstSeenVnLabel: vnParts.vnTimeLabel,
        lastSeenVnLabel: vnParts.vnTimeLabel,
        lastSeenMs: nowMs,
      };
      this.data.ipStats[ipAddress] = ipEntry;
    }
    ipEntry.lastSeenVnLabel = vnParts.vnTimeLabel;
    ipEntry.lastSeenMs = nowMs;
    if (stationName && stationName !== 'Không xác định') {
      ipEntry.lastStationName = stationName;
    }
    if (!ipEntry.deviceTypes.includes(deviceType)) {
      ipEntry.deviceTypes.push(deviceType);
    }

    if (stationId) {
      const existing = this.data.stationCounts[stationId];
      if (existing) {
        existing.views += 1;
        existing.stationName = stationName;
      } else {
        this.data.stationCounts[stationId] = {
          stationId,
          stationName,
          views: 1,
        };
      }
      this.data.totalStationViews += 1;
      ipEntry.stationViews += 1;
    }

    if (eventType === 'pageview') {
      this.data.totalPageviews += 1;
      this.data.deviceCounts[deviceType] = (this.data.deviceCounts[deviceType] || 0) + 1;

      ipEntry.pageviews += 1;
      ipEntry.deviceCounts[deviceType] = (ipEntry.deviceCounts[deviceType] || 0) + 1;
      ipEntry.primaryDevice = getPrimaryDevice(ipEntry.deviceCounts);

      const dayBucket =
        this.data.dailyStats[vnParts.dateStr] ??
        (this.data.dailyStats[vnParts.dateStr] = {
          pageviews: 0,
          uniqueVisitorIds: [],
          uniqueIps: [],
        });
      dayBucket.pageviews += 1;
      if (!dayBucket.uniqueVisitorIds.includes(visitorId)) {
        dayBucket.uniqueVisitorIds.push(visitorId);
      }
      if (!Array.isArray(dayBucket.uniqueIps)) {
        dayBucket.uniqueIps = [];
      }
      if (!dayBucket.uniqueIps.includes(ipAddress)) {
        dayBucket.uniqueIps.push(ipAddress);
      }

      const hourBucket =
        this.data.hourlyStats[vnParts.hourKey] ??
        (this.data.hourlyStats[vnParts.hourKey] = { pageviews: 0, uniqueVisitorIds: [] });
      hourBucket.pageviews += 1;
      if (!hourBucket.uniqueVisitorIds.includes(visitorId)) {
        hourBucket.uniqueVisitorIds.push(visitorId);
      }

      const record: TrafficVisitRecord = {
        id: `${nowMs}-${crypto.randomBytes(4).toString('hex')}`,
        timestampIso: new Date(nowMs).toISOString(),
        vnTimeLabel: vnParts.vnTimeLabel,
        visitorShortId: visitorId.slice(-8),
        ipAddress,
        path: cleanPath,
        stationId: stationId || 'can-tho',
        stationName,
        deviceType,
        referrerHost,
        eventType: 'pageview',
      };
      this.data.recentVisits.unshift(record);
      if (this.data.recentVisits.length > MAX_RECENT_VISITS) {
        this.data.recentVisits.length = MAX_RECENT_VISITS;
      }
    }

    this.pruneOldBuckets(nowMs);
    this.schedulePersist();
    return true;
  }

  public getSummary(nowMs: number = Date.now()): TrafficSummaryResponse {
    const todayParts = getVietnamDateParts(nowMs);
    const yesterdayParts = getVietnamDateParts(nowMs - 24 * 60 * 60 * 1000);

    const todayBucket = this.data.dailyStats[todayParts.dateStr];
    const yesterdayBucket = this.data.dailyStats[yesterdayParts.dateStr];

    const activeCutoff = nowMs - ACTIVE_WINDOW_MS;
    let activeLast15Min = 0;
    for (const ts of Object.values(this.data.visitorLastSeen)) {
      if (ts >= activeCutoff) activeLast15Min += 1;
    }

    const last7Days: TrafficSummaryResponse['last7Days'] = [];
    for (let i = 6; i >= 0; i -= 1) {
      const parts = getVietnamDateParts(nowMs - i * 24 * 60 * 60 * 1000);
      const bucket = this.data.dailyStats[parts.dateStr];
      last7Days.push({
        dateStr: parts.dateStr,
        label: parts.shortDateLabel,
        pageviews: bucket?.pageviews ?? 0,
        uniqueVisitors: bucket?.uniqueVisitorIds.length ?? 0,
      });
    }

    const last24Hours: TrafficSummaryResponse['last24Hours'] = [];
    for (let i = 23; i >= 0; i -= 1) {
      const parts = getVietnamDateParts(nowMs - i * 60 * 60 * 1000);
      const bucket = this.data.hourlyStats[parts.hourKey];
      last24Hours.push({
        hourKey: parts.hourKey,
        label: parts.hourLabel,
        pageviews: bucket?.pageviews ?? 0,
      });
    }

    const topStations = Object.values(this.data.stationCounts)
      .sort((a, b) => b.views - a.views)
      .slice(0, 10);

    const ipStats = Object.values(this.data.ipStats)
      .sort((a, b) => b.pageviews - a.pageviews || b.lastSeenMs - a.lastSeenMs)
      .slice(0, 100);

    return {
      overview: {
        totalPageviews: this.data.totalPageviews,
        todayPageviews: todayBucket?.pageviews ?? 0,
        yesterdayPageviews: yesterdayBucket?.pageviews ?? 0,
        uniqueVisitorsTotal: this.data.uniqueVisitorIds.length,
        todayUniqueVisitors: todayBucket?.uniqueVisitorIds.length ?? 0,
        uniqueIpsTotal: Object.keys(this.data.ipStats).length,
        todayUniqueIps: todayBucket?.uniqueIps?.length ?? 0,
        activeLast15Min,
        totalStationViews: this.data.totalStationViews,
      },
      last7Days,
      last24Hours,
      devices: { ...this.data.deviceCounts },
      topStations,
      ipStats,
      recentVisits: this.data.recentVisits.slice(0, 30),
      serverStartedAtIso: this.serverStartedAtIso,
      generatedAtIso: new Date(nowMs).toISOString(),
    };
  }
}
