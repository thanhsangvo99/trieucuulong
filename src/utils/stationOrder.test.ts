import test from 'node:test';
import assert from 'node:assert/strict';
import { TIDE_STATIONS } from '../data/stations';
import {
  partitionSidebarStations,
  sanitizeStoredFavorites,
  toggleFavoriteStationId,
} from './stationOrder';

test('toggleFavoriteStationId prepends newly starred station to top and removes when toggled off', () => {
  const initial = ['can-tho', 'phu-an'];
  const added = toggleFavoriteStationId(initial, 'vam-lang');
  assert.deepEqual(added, ['vam-lang', 'can-tho', 'phu-an']);

  const removed = toggleFavoriteStationId(added, 'can-tho');
  assert.deepEqual(removed, ['vam-lang', 'phu-an']);
});

test('sanitizeStoredFavorites preserves order, deduplicates, and filters invalid IDs', () => {
  const valid = new Set(TIDE_STATIONS.map((s) => s.id));
  assert.deepEqual(
    sanitizeStoredFavorites(['vam-lang', 'invalid-id', 'can-tho', 'vam-lang', 123], valid),
    ['vam-lang', 'can-tho']
  );
  assert.deepEqual(sanitizeStoredFavorites([], valid), []);
  assert.equal(sanitizeStoredFavorites('not-an-array', valid), null);
});

test('partitionSidebarStations pins starred stations in favoriteIds order and removes duplicates from remaining', () => {
  const favIds = ['vam-lang', 'bien-hoa', 'can-tho'];
  const { favoriteStations, remainingStations } = partitionSidebarStations(TIDE_STATIONS, favIds);

  assert.deepEqual(
    favoriteStations.map((s) => s.id),
    ['vam-lang', 'bien-hoa', 'can-tho']
  );
  assert.equal(favoriteStations.length + remainingStations.length, TIDE_STATIONS.length);
  for (const favId of favIds) {
    assert.equal(
      remainingStations.some((s) => s.id === favId),
      false
    );
  }
});
