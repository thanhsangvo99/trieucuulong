import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { DeviceType, TrafficSummaryResponse } from '../server/trafficStore';
import {
  aggregateFirestoreVisitsToSummary,
  sanitizeAdSettingsForFirestore,
  sanitizeSiteVisitForFirestore,
  SiteVisitRecordInput,
} from './trafficAggregation';

export interface CloudAdSettings {
  popupEnabled: boolean;
  popupAutoCloseSeconds: number;
  popupScriptSnippet: string;
  bannerEnabled: boolean;
  bannerScriptSnippet: string;
  monetagInPagePushEnabled: boolean;
  monetagVignetteEnabled: boolean;
  monetagPushNotificationsEnabled: boolean;
  updatedAtIso: string | null;
}

function generateVisitDocId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `v_${Date.now().toString(36)}_${rand}`;
}

export async function recordVisitToFirestore(input: {
  visitorId?: string;
  ipAddress?: string;
  deviceType?: string;
  stationId?: string;
  stationName?: string;
  path?: string;
  referrerHost?: string;
  eventType?: string;
}): Promise<void> {
  const docId = generateVisitDocId();
  const path = `siteVisits/${docId}`;
  const sanitized = sanitizeSiteVisitForFirestore(input);
  try {
    await setDoc(doc(db, 'siteVisits', docId), {
      ...sanitized,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAdSettingsFromFirestore(): Promise<CloudAdSettings | null> {
  const path = 'adSettings/main';
  try {
    const snap = await getDoc(doc(db, 'adSettings', 'main'));
    if (!snap.exists()) return null;
    const raw = snap.data();
    const sanitized = sanitizeAdSettingsForFirestore({
      popupEnabled: raw.popupEnabled,
      popupAutoCloseSeconds: raw.popupAutoCloseSeconds,
      popupScriptSnippet: raw.popupScriptSnippet,
      bannerEnabled: raw.bannerEnabled,
      bannerScriptSnippet: raw.bannerScriptSnippet,
      monetagInPagePushEnabled: raw.monetagInPagePushEnabled,
      monetagVignetteEnabled: raw.monetagVignetteEnabled,
      monetagPushNotificationsEnabled: raw.monetagPushNotificationsEnabled,
    });
    let updatedAtIso: string | null = null;
    if (raw.updatedAt instanceof Timestamp) {
      updatedAtIso = raw.updatedAt.toDate().toISOString();
    }
    return {
      ...sanitized,
      updatedAtIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAdSettingsToFirestore(input: {
  popupEnabled: boolean;
  popupAutoCloseSeconds: number;
  popupScriptSnippet: string;
  bannerEnabled: boolean;
  bannerScriptSnippet: string;
  monetagInPagePushEnabled: boolean;
  monetagVignetteEnabled: boolean;
  monetagPushNotificationsEnabled: boolean;
}): Promise<CloudAdSettings> {
  const path = 'adSettings/main';
  const sanitized = sanitizeAdSettingsForFirestore(input);
  try {
    await setDoc(doc(db, 'adSettings', 'main'), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
    return {
      ...sanitized,
      updatedAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAdminTrafficSummaryFromFirestore(
  maxRecords: number = 2000
): Promise<TrafficSummaryResponse> {
  const path = 'siteVisits';
  try {
    const q = query(
      collection(db, 'siteVisits'),
      orderBy('createdAt', 'desc'),
      limit(maxRecords)
    );
    const snap = await getDocs(q);
    const records: SiteVisitRecordInput[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      const tsMs =
        data.createdAt instanceof Timestamp
          ? data.createdAt.toMillis()
          : Date.now();
      const deviceType: DeviceType =
        data.deviceType === 'mobile' ||
        data.deviceType === 'tablet' ||
        data.deviceType === 'desktop'
          ? data.deviceType
          : 'desktop';
      records.push({
        id: d.id,
        timestampMs: tsMs,
        visitorId: typeof data.visitorId === 'string' ? data.visitorId : 'unknown',
        ipAddress: typeof data.ipAddress === 'string' ? data.ipAddress : 'Không xác định',
        deviceType,
        stationId: typeof data.stationId === 'string' ? data.stationId : 'can-tho',
        stationName: typeof data.stationName === 'string' ? data.stationName : 'Cần Thơ',
        path: typeof data.path === 'string' ? data.path : '/',
        referrerHost:
          typeof data.referrerHost === 'string'
            ? data.referrerHost
            : 'Truy cập trực tiếp',
        eventType: data.eventType === 'station_view' ? 'station_view' : 'pageview',
      });
    }
    return aggregateFirestoreVisitsToSummary(records);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
