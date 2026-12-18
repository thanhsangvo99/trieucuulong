import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  detectDeviceType,
  normalizeIpAddress,
  sanitizeReferrerHost,
  TrafficTracker,
} from './trafficStore';

test('normalizeIpAddress parses forwarded chains, strips IPv6-mapped IPv4, and sanitizes input', () => {
  assert.equal(normalizeIpAddress('14.161.22.10, 10.0.0.1'), '14.161.22.10');
  assert.equal(normalizeIpAddress('::ffff:113.161.78.9'), '113.161.78.9');
  assert.equal(normalizeIpAddress('::1'), '127.0.0.1');
  assert.equal(normalizeIpAddress(''), 'Không rõ');
});

test('detectDeviceType classifies mobile, tablet, and desktop user agents', () => {
  assert.equal(
    detectDeviceType('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148'),
    'mobile'
  );
  assert.equal(
    detectDeviceType('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15'),
    'tablet'
  );
  assert.equal(
    detectDeviceType('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0'),
    'desktop'
  );
});

test('sanitizeReferrerHost allows only http/https hosts and defaults safely', () => {
  assert.equal(sanitizeReferrerHost('https://www.facebook.com/groups/salan'), 'www.facebook.com');
  assert.equal(sanitizeReferrerHost('javascript:alert(1)'), 'Trực tiếp');
  assert.equal(sanitizeReferrerHost(''), 'Trực tiếp');
});

test('TrafficTracker counts pageviews, unique visitors, IP device stats, active window, and ignores /admin', () => {
  const baseMs = Date.UTC(2026, 11, 9, 8, 0, 0); // 15:00 UTC+7
  const tracker = new TrafficTracker(null, baseMs);

  // Ignored admin route
  assert.equal(
    tracker.recordVisit(
      { visitorId: 'visitor_admin_1', ipAddress: '1.2.3.4', path: '/admin', eventType: 'pageview' },
      baseMs
    ),
    false
  );

  // Visitor A pageview (mobile) from IP 14.161.22.10
  assert.equal(
    tracker.recordVisit(
      {
        visitorId: 'visitor_alpha_01',
        ipAddress: '14.161.22.10, 10.0.0.1',
        stationId: 'can-tho',
        stationName: 'Cần Thơ',
        path: '/',
        referrer: 'https://m.facebook.com/story',
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile',
        eventType: 'pageview',
      },
      baseMs
    ),
    true
  );

  // Visitor A switches station (station_view must NOT inflate totalPageviews)
  tracker.recordVisit(
    {
      visitorId: 'visitor_alpha_01',
      ipAddress: '14.161.22.10',
      stationId: 'vam-lang',
      stationName: 'Vàm Láng',
      path: '/',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile',
      eventType: 'station_view',
    },
    baseMs + 2 * 60 * 1000
  );

  // Second visit from same IP on mobile
  tracker.recordVisit(
    {
      visitorId: 'visitor_alpha_01',
      ipAddress: '14.161.22.10',
      stationId: 'vam-lang',
      stationName: 'Vàm Láng',
      path: '/',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile',
      eventType: 'pageview',
    },
    baseMs + 3 * 60 * 1000
  );

  // Visitor B pageview 20 min later (desktop) from a different IP
  const laterMs = baseMs + 20 * 60 * 1000;
  tracker.recordVisit(
    {
      visitorId: 'visitor_beta_002',
      ipAddress: '::ffff:113.161.78.9',
      stationId: 'can-tho',
      stationName: 'Cần Thơ',
      path: '/',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/124',
      eventType: 'pageview',
    },
    laterMs
  );

  const summary = tracker.getSummary(laterMs);
  assert.equal(summary.overview.totalPageviews, 3);
  assert.equal(summary.overview.todayPageviews, 3);
  assert.equal(summary.overview.uniqueVisitorsTotal, 2);
  assert.equal(summary.overview.uniqueIpsTotal, 2);
  assert.equal(summary.overview.todayUniqueIps, 2);
  assert.equal(summary.overview.activeLast15Min, 1);
  assert.equal(summary.devices.mobile, 2);
  assert.equal(summary.devices.desktop, 1);
  assert.equal(summary.ipStats.length, 2);
  assert.equal(summary.ipStats[0].ipAddress, '14.161.22.10');
  assert.equal(summary.ipStats[0].pageviews, 2);
  assert.equal(summary.ipStats[0].primaryDevice, 'mobile');
  assert.equal(summary.ipStats[0].lastStationName, 'Vàm Láng');
  assert.equal(summary.ipStats[1].ipAddress, '113.161.78.9');
  assert.equal(summary.ipStats[1].primaryDevice, 'desktop');
  assert.equal(summary.recentVisits[0].ipAddress, '113.161.78.9');
});

test('TrafficTracker persists and reloads IP and traffic stats from disk', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcl-traffic-'));
  const filePath = path.join(tmpDir, 'traffic.json');
  const nowMs = Date.UTC(2026, 11, 9, 9, 0, 0);

  try {
    const tracker1 = new TrafficTracker(filePath, nowMs);
    tracker1.recordVisit(
      {
        visitorId: 'visitor_persist_1',
        ipAddress: '171.244.10.22',
        stationId: 'phu-an',
        stationName: 'Phú An',
        path: '/',
        eventType: 'pageview',
      },
      nowMs
    );

    const tracker2 = new TrafficTracker(filePath, nowMs + 1000);
    const summary = tracker2.getSummary(nowMs + 1000);
    assert.equal(summary.overview.totalPageviews, 1);
    assert.equal(summary.overview.uniqueIpsTotal, 1);
    assert.equal(summary.ipStats[0].ipAddress, '171.244.10.22');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
