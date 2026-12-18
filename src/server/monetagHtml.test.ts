import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedServiceWorkerJs,
  injectMonetagScriptsIntoHtml,
  MONETAG_INPAGE_PUSH_SNIPPET,
  MONETAG_PUSH_NOTIFICATIONS_SNIPPET,
  MONETAG_PUSH_SW_SNIPPET,
  MONETAG_VIGNETTE_SNIPPET,
  parseFirestoreAdSettingsRestDoc,
  shouldInjectMonetagOnPath,
} from './monetagHtml';

const SAMPLE_HTML = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="monetag" content="811c1d26100aed20e2536f18dc0c1915">
  </head>
  <body><div id="root"></div></body>
</html>`;

test('shouldInjectMonetagOnPath allows public routes and blocks /admin, /cai-dat, and /api', () => {
  assert.equal(shouldInjectMonetagOnPath('/'), true);
  assert.equal(shouldInjectMonetagOnPath('/tram/can-tho'), true);
  assert.equal(shouldInjectMonetagOnPath('/admin'), false);
  assert.equal(shouldInjectMonetagOnPath('/admin/'), false);
  assert.equal(shouldInjectMonetagOnPath('/admin/stats'), false);
  assert.equal(shouldInjectMonetagOnPath('/cai-dat'), false);
  assert.equal(shouldInjectMonetagOnPath('/api/ad-config'), false);
});

test('injectMonetagScriptsIntoHtml places exact Monetag tags right after <head> when enabled', () => {
  const allThree = injectMonetagScriptsIntoHtml(SAMPLE_HTML, {
    pathname: '/',
    inPagePushEnabled: true,
    vignetteEnabled: true,
    pushNotificationsEnabled: true,
  });
  assert.ok(allThree.includes(MONETAG_INPAGE_PUSH_SNIPPET));
  assert.ok(allThree.includes(MONETAG_VIGNETTE_SNIPPET));
  assert.ok(allThree.includes(MONETAG_PUSH_NOTIFICATIONS_SNIPPET));
  assert.ok(allThree.indexOf('<head>') < allThree.indexOf(MONETAG_INPAGE_PUSH_SNIPPET));
  assert.ok(allThree.indexOf(MONETAG_PUSH_NOTIFICATIONS_SNIPPET) < allThree.indexOf('</head>'));

  const onlyPushNotif = injectMonetagScriptsIntoHtml(SAMPLE_HTML, {
    pathname: '/',
    inPagePushEnabled: false,
    vignetteEnabled: false,
    pushNotificationsEnabled: true,
  });
  assert.equal(onlyPushNotif.includes(MONETAG_INPAGE_PUSH_SNIPPET), false);
  assert.equal(onlyPushNotif.includes(MONETAG_VIGNETTE_SNIPPET), false);
  assert.ok(onlyPushNotif.includes(MONETAG_PUSH_NOTIFICATIONS_SNIPPET));

  const onAdmin = injectMonetagScriptsIntoHtml(SAMPLE_HTML, {
    pathname: '/admin',
    inPagePushEnabled: true,
    vignetteEnabled: true,
    pushNotificationsEnabled: true,
  });
  assert.equal(onAdmin, SAMPLE_HTML);

  const noneEnabled = injectMonetagScriptsIntoHtml(SAMPLE_HTML, {
    pathname: '/',
    inPagePushEnabled: false,
    vignetteEnabled: false,
    pushNotificationsEnabled: false,
  });
  assert.equal(noneEnabled, SAMPLE_HTML);
});

test('buildUnifiedServiceWorkerJs combines Monetag Push SW with Workbox SW when enabled and omits Monetag when disabled', () => {
  const workboxSample = 'define(["./workbox-123"],function(e){self.skipWaiting();});';

  const combined = buildUnifiedServiceWorkerJs(workboxSample, true);
  assert.ok(combined.startsWith(MONETAG_PUSH_SW_SNIPPET));
  assert.ok(combined.includes('"domain": "5gvci.com"'));
  assert.ok(combined.includes('"zoneId": 12506644'));
  assert.ok(
    combined.includes("importScripts('https://5gvci.com/act/files/service-worker.min.js?r=sw')")
  );
  assert.ok(combined.includes(workboxSample));

  const pwaOnly = buildUnifiedServiceWorkerJs(workboxSample, false);
  assert.equal(pwaOnly.includes('5gvci.com'), false);
  assert.equal(pwaOnly, workboxSample);
});

test('parseFirestoreAdSettingsRestDoc extracts Monetag booleans and defaults legacy docs to true', () => {
  const parsed = parseFirestoreAdSettingsRestDoc({
    fields: {
      monetagInPagePushEnabled: { booleanValue: false },
      monetagVignetteEnabled: { booleanValue: true },
      monetagPushNotificationsEnabled: { booleanValue: false },
      updatedAt: { timestampValue: '2026-12-16T09:00:00Z' },
    },
  });
  assert.deepEqual(parsed, {
    monetagInPagePushEnabled: false,
    monetagVignetteEnabled: true,
    monetagPushNotificationsEnabled: false,
    updatedAtIso: '2026-12-16T09:00:00Z',
  });

  const legacy = parseFirestoreAdSettingsRestDoc({
    fields: {
      popupEnabled: { booleanValue: false },
    },
  });
  assert.deepEqual(legacy, {
    monetagInPagePushEnabled: true,
    monetagVignetteEnabled: true,
    monetagPushNotificationsEnabled: true,
    updatedAtIso: null,
  });

  assert.equal(parseFirestoreAdSettingsRestDoc(null), null);
});
