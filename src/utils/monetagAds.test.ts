import test from 'node:test';
import assert from 'node:assert/strict';
import { getActiveMonetagSlots, MONETAG_SLOTS } from './monetagAds';

test('MONETAG_SLOTS matches exact Monetag In-Page Push, Vignette, and Push Notifications zones and URLs', () => {
  assert.equal(MONETAG_SLOTS['inpage-push'].zone, '12504782');
  assert.equal(MONETAG_SLOTS['inpage-push'].src, 'https://nap5k.com/tag.min.js');
  assert.equal(MONETAG_SLOTS.vignette.zone, '12504784');
  assert.equal(MONETAG_SLOTS.vignette.src, 'https://n6wxm.com/vignette.min.js');
  assert.equal(MONETAG_SLOTS['push-notifications'].zone, '12506644');
  assert.equal(
    MONETAG_SLOTS['push-notifications'].src,
    'https://5gvci.com/act/files/tag.min.js?z=12506644'
  );
  assert.equal(MONETAG_SLOTS['push-notifications'].usesCfAsync, true);
});

test('getActiveMonetagSlots returns only enabled Monetag formats', () => {
  const allThree = getActiveMonetagSlots({
    monetagInPagePushEnabled: true,
    monetagVignetteEnabled: true,
    monetagPushNotificationsEnabled: true,
  });
  assert.deepEqual(
    allThree.map((s) => s.zone),
    ['12504782', '12504784', '12506644']
  );

  const onlyPushNotif = getActiveMonetagSlots({
    monetagInPagePushEnabled: false,
    monetagVignetteEnabled: false,
    monetagPushNotificationsEnabled: true,
  });
  assert.deepEqual(
    onlyPushNotif.map((s) => s.zone),
    ['12506644']
  );

  const none = getActiveMonetagSlots({
    monetagInPagePushEnabled: false,
    monetagVignetteEnabled: false,
    monetagPushNotificationsEnabled: false,
  });
  assert.deepEqual(none, []);
});
