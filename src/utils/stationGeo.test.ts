import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TIDE_STATIONS } from '../data/stations';
import {
  findNearestStation,
  formatDistanceKm,
  haversineDistanceKm,
  rankStationsByDistance,
} from './stationGeo';

describe('stationGeo nearest station lookup', () => {
  it('computes accurate great-circle distance between known Southern Vietnam points', () => {
    // Same point -> 0 km
    assert.equal(haversineDistanceKm(10.033, 105.788, 10.033, 105.788), 0);

    // TP.HCM (Phú An) to Vũng Tàu is roughly 60-70 km straight line
    const hcmToVt = haversineDistanceKm(10.776, 106.706, 10.346, 107.084);
    assert.ok(hcmToVt > 55 && hcmToVt < 72, `expected ~63 km, got ${hcmToVt}`);
  });

  it('finds the closest hydrographic station for key Mekong Delta & Rừng Sác coordinates', () => {
    const nearCanTho = findNearestStation(10.035, 105.785, TIDE_STATIONS);
    assert.equal(nearCanTho?.station.id, 'can-tho');
    assert.ok((nearCanTho?.distanceKm ?? 99) < 3);

    const nearLongTau = findNearestStation(10.41, 106.95, TIDE_STATIONS);
    assert.equal(nearLongTau?.station.id, 'long-tau-rung-sac');
    assert.ok((nearLongTau?.distanceKm ?? 99) < 12);

    const nearVamLang = findNearestStation(10.38, 106.76, TIDE_STATIONS);
    assert.equal(nearVamLang?.station.id, 'vam-lang');
    assert.ok((nearVamLang?.distanceKm ?? 99) < 12);

    const nearPhuQuoc = findNearestStation(10.12, 104.01, TIDE_STATIONS);
    assert.equal(nearPhuQuoc?.station.id, 'phu-quoc');
  });

  it('ranks all 36 stations in non-decreasing order of distance', () => {
    const ranked = rankStationsByDistance(10.776, 106.706, TIDE_STATIONS);
    assert.equal(ranked.length, TIDE_STATIONS.length);
    assert.equal(ranked[0].station.id, 'phu-an');
    for (let i = 1; i < ranked.length; i++) {
      assert.ok(ranked[i].distanceKm >= ranked[i - 1].distanceKm);
    }
  });

  it('formats distances cleanly for meters, short km, and long km', () => {
    assert.equal(formatDistanceKm(0.42), '420 m');
    assert.equal(formatDistanceKm(3.46), '3.5 km');
    assert.equal(formatDistanceKm(24.8), '25 km');
  });
});
