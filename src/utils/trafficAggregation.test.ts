import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateFirestoreVisitsToSummary,
  sanitizeAdSettingsForFirestore,
  sanitizeSiteVisitForFirestore,
} from './trafficAggregation';

test('sanitizeSiteVisitForFirestore enforces blueprint bounds, enums, and blocks /admin path', () => {
  const sanitized = sanitizeSiteVisitForFirestore({
    visitorId: 'bad$id with spaces!@#',
    ipAddress: '203.113.152.10',
    deviceType: 'bot-crawler',
    stationId: 'can-tho',
    stationName: 'Cần Thơ',
    path: '/admin',
    referrerHost: 'facebook.com',
    eventType: 'unknown',
  });

  assert.match(sanitized.visitorId, /^[a-zA-Z0-9_-]+$/);
  assert.equal(sanitized.deviceType, 'desktop');
  assert.equal(sanitized.eventType, 'pageview');
  assert.equal(sanitized.path, '/');
});

test('sanitizeAdSettingsForFirestore clamps countdown, script lengths, and preserves Monetag toggles', () => {
  const sanitized = sanitizeAdSettingsForFirestore({
    popupEnabled: true,
    popupAutoCloseSeconds: 999,
    popupScriptSnippet: 'x'.repeat(17000),
    bannerEnabled: true,
    bannerScriptSnippet: '<script src="https://ads.example/banner.js"></script>',
    monetagInPagePushEnabled: false,
    monetagVignetteEnabled: true,
  });

  assert.equal(sanitized.popupEnabled, true);
  assert.equal(sanitized.popupAutoCloseSeconds, 120);
  assert.equal(sanitized.popupScriptSnippet.length, 16000);
  assert.equal(sanitized.bannerEnabled, true);
  assert.equal(
    sanitized.bannerScriptSnippet,
    '<script src="https://ads.example/banner.js"></script>'
  );
  assert.equal(sanitized.monetagInPagePushEnabled, false);
  assert.equal(sanitized.monetagVignetteEnabled, true);

  const legacyDefaults = sanitizeAdSettingsForFirestore({ popupAutoCloseSeconds: 10 });
  assert.equal(legacyDefaults.popupAutoCloseSeconds, 10);
  assert.equal(legacyDefaults.monetagInPagePushEnabled, true);
  assert.equal(legacyDefaults.monetagVignetteEnabled, true);

  const minBound = sanitizeAdSettingsForFirestore({ popupAutoCloseSeconds: 0 });
  assert.equal(minBound.popupAutoCloseSeconds, 1);

  const emptyBound = sanitizeAdSettingsForFirestore({ popupAutoCloseSeconds: '' });
  assert.equal(emptyBound.popupAutoCloseSeconds, 5);
});

test('aggregateFirestoreVisitsToSummary computes KPIs, unique IPs, device breakdown, and excludes /admin', () => {
  const nowMs = Date.UTC(2026, 11, 9, 10, 0, 0);
  const summary = aggregateFirestoreVisitsToSummary(
    [
      {
        id: 'v1',
        timestampMs: nowMs - 5 * 60 * 1000,
        visitorId: 'v_aaa',
        ipAddress: '113.161.42.10',
        deviceType: 'mobile',
        stationId: 'can-tho',
        stationName: 'Cần Thơ',
        path: '/',
        referrerHost: 'm.facebook.com',
        eventType: 'pageview',
      },
      {
        id: 'v2',
        timestampMs: nowMs - 2 * 60 * 1000,
        visitorId: 'v_aaa',
        ipAddress: '113.161.42.10',
        deviceType: 'mobile',
        stationId: 'my-thuan',
        stationName: 'Mỹ Thuận',
        path: '/',
        referrerHost: 'Truy cập trực tiếp',
        eventType: 'station_view',
      },
      {
        id: 'v3',
        timestampMs: nowMs - 25 * 60 * 60 * 1000,
        visitorId: 'v_bbb',
        ipAddress: '14.226.10.5',
        deviceType: 'desktop',
        stationId: 'vung-tau',
        stationName: 'Vũng Tàu',
        path: '/',
        referrerHost: 'Truy cập trực tiếp',
        eventType: 'pageview',
      },
      {
        id: 'v4',
        timestampMs: nowMs - 1000,
        visitorId: 'v_admin',
        ipAddress: '1.2.3.4',
        deviceType: 'desktop',
        stationId: 'can-tho',
        stationName: 'Cần Thơ',
        path: '/admin',
        referrerHost: 'Truy cập trực tiếp',
        eventType: 'pageview',
      },
    ],
    nowMs
  );

  assert.equal(summary.overview.totalPageviews, 2);
  assert.equal(summary.overview.todayPageviews, 1);
  assert.equal(summary.overview.yesterdayPageviews, 1);
  assert.equal(summary.overview.uniqueIpsTotal, 2);
  assert.equal(summary.overview.todayUniqueIps, 1);
  assert.equal(summary.overview.activeLast15Min, 1);
  assert.equal(summary.overview.totalStationViews, 3);
  assert.equal(summary.devices.mobile, 1);
  assert.equal(summary.devices.desktop, 1);
  assert.equal(summary.ipStats.length, 2);
  assert.equal(summary.ipStats[0].ipAddress, '113.161.42.10');
  assert.equal(summary.ipStats[0].lastStationName, 'Mỹ Thuận');
  assert.equal(summary.recentVisits.length, 2);
});
