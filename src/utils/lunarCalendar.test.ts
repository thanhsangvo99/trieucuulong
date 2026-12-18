import test from 'node:test';
import assert from 'node:assert/strict';
import { solarToLunar, formatLunarShort } from './lunarCalendar';

test('solarToLunar accurately computes known Vietnamese Tet and Mid-Autumn dates', () => {
  // Tết Bính Ngọ 2026: 17/02/2026 = Mùng 1 tháng 1 năm 2026
  const tet2026 = solarToLunar(2026, 2, 17);
  assert.equal(tet2026.day, 1);
  assert.equal(tet2026.month, 1);
  assert.equal(tet2026.year, 2026);
  assert.equal(tet2026.isLeap, false);
  assert.equal(tet2026.tideCycleKey, 'spring');
  assert.equal(formatLunarShort(tet2026), 'Mùng 1/1 ÂL');

  // Rằm Trung Thu 2026: 25/09/2026 = 15/8 ÂL
  const midAutumn2026 = solarToLunar(2026, 9, 25);
  assert.equal(midAutumn2026.day, 15);
  assert.equal(midAutumn2026.month, 8);
  assert.equal(midAutumn2026.moonPhaseKey, 'full');
  assert.equal(midAutumn2026.tideCycleKey, 'spring');

  // Tết Đinh Mùi 2027: 06/02/2027 = 1/1 ÂL
  const tet2027 = solarToLunar(2027, 2, 6);
  assert.equal(tet2027.day, 1);
  assert.equal(tet2027.month, 1);
  assert.equal(tet2027.year, 2027);
});

test('solarToLunar classifies neap tides around first and last quarter moon', () => {
  // 2026-02-24 is 8/1 ÂL -> Thượng huyền -> Triều kém
  const neap = solarToLunar(2026, 2, 24);
  assert.equal(neap.day, 8);
  assert.equal(neap.month, 1);
  assert.equal(neap.tideCycleKey, 'neap');
  assert.equal(neap.tideCycleLabel, 'Triều kém');
});
