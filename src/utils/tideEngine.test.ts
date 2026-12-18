import test from 'node:test';
import assert from 'node:assert/strict';
import { KTTV_NAM_BO_OFFICES, TIDE_STATIONS, getKttvOfficeById, getStationById } from '../data/stations';
import {
  evaluateTideHeightAt,
  findTideExtrema,
  getDailyTideSummary,
  getMonthlyTideCalendar,
  classifyAlertLevel,
  exportMonthlyScheduleCsv,
  generatePracticalAdvisories,
  formatHeight,
} from './tideEngine';

test('all 36 Southern Vietnam, Mekong Delta & inland stations and 8 KTTV offices evaluate finite, strictly non-negative heights', () => {
  assert.equal(TIDE_STATIONS.length, 36);
  assert.equal(KTTV_NAM_BO_OFFICES.length, 8);
  const inlandCount = TIDE_STATIONS.filter((s) => s.isInland).length;
  assert.ok(inlandCount >= 20, `Expected inland stations >= 20, got ${inlandCount}`);

  // Verify every Southern KTTV office has at least 1 station and valid portalUrl
  const officeIds = new Set(KTTV_NAM_BO_OFFICES.map((o) => o.id));
  for (const office of KTTV_NAM_BO_OFFICES) {
    assert.ok(office.portalUrl.startsWith('https://kttv-nb.org.vn/'), `${office.id} portalUrl`);
    const count = TIDE_STATIONS.filter((s) => s.kttvOfficeId === office.id).length;
    assert.ok(count >= 1, `${office.id} must manage at least 1 station`);
  }

  // Verify key headwater, Rừng Sác, and newly added stations exist
  assert.equal(getStationById('tan-chau').kttvCode, '69759');
  assert.equal(getStationById('chau-doc').kttvCode, '66760');
  const longTau = getStationById('long-tau-rung-sac');
  assert.equal(longTau.id, 'long-tau-rung-sac');
  assert.equal(longTau.datumShort, 'Số 0 Hải đồ');
  assert.ok(longTau.lagHoursFromVungTau > 0 && longTau.lagHoursFromVungTau < getStationById('nha-be').lagHoursFromVungTau);

  for (const newId of [
    'ben-luc',
    'go-dau',
    'vam-lang',
    'cho-lach',
    'my-hoa',
    'an-thuan',
    'tra-vinh',
    'dai-ngai',
    'tp-ca-mau',
    'ha-tien',
  ]) {
    const st = getStationById(newId);
    assert.equal(st.id, newId, `Expected station ${newId} to exist`);
    assert.ok(officeIds.has(st.kttvOfficeId), `${newId} references valid KTTV office`);
    assert.equal(getKttvOfficeById(st.kttvOfficeId).id, st.kttvOfficeId);
  }

  const testDates = ['2026-04-15', '2026-10-25', '2026-12-10', '2026-12-26'];
  for (const station of TIDE_STATIONS) {
    assert.ok(officeIds.has(station.kttvOfficeId), `${station.id} has valid kttvOfficeId`);
    for (const dateStr of testDates) {
      for (let m = 0; m < 1440; m += 60) {
        const h = evaluateTideHeightAt(station, dateStr, m);
        assert.ok(Number.isFinite(h), `${station.id} ${dateStr} ${m} finite`);
        assert.ok(h >= 0, `${station.id} ${dateStr} ${m} must never be negative, got ${h}`);
      }
    }
    const summary = getDailyTideSummary(station, '2026-12-10');
    assert.ok(summary.minHeight >= 0, `${station.id} minHeight >= 0`);
    assert.ok(summary.maxHeight > summary.minHeight, `${station.id} has positive range`);
    assert.ok(summary.extrema.length >= 2, `${station.id} has at least 2 extrema per day`);
  }
});

test('East Sea stations show semi-diurnal behavior while West Sea stations have smaller diurnal range', () => {
  const vungTau = getStationById('vung-tau');
  const rachGia = getStationById('rach-gia');

  const vtSummary = getDailyTideSummary(vungTau, '2026-12-10');
  const rgSummary = getDailyTideSummary(rachGia, '2026-12-10');

  assert.ok(vtSummary.extrema.length >= 3, `Vũng Tàu semi-diurnal extrema count=${vtSummary.extrema.length}`);
  assert.ok(vtSummary.tidalRange > 2.0, `Vũng Tàu range=${vtSummary.tidalRange}m`);
  assert.ok(vtSummary.maxHeight > 3.4 && vtSummary.maxHeight < 4.5, `Vũng Tàu max=${vtSummary.maxHeight}m`);

  assert.ok(rgSummary.tidalRange < 1.4, `Rạch Giá diurnal range=${rgSummary.tidalRange}m`);
  assert.ok(vtSummary.tidalRange > rgSummary.tidalRange * 1.8, 'East Sea range significantly larger than West Sea');
});

test('spring tide produces higher peaks and wider tidal range than neap tide at Can Tho', () => {
  const canTho = getStationById('can-tho');
  const springDay = getDailyTideSummary(canTho, '2026-12-10');
  const neapDay = getDailyTideSummary(canTho, '2026-12-17');

  assert.equal(springDay.lunar.tideCycleKey, 'spring');
  assert.equal(neapDay.lunar.tideCycleKey, 'neap');
  assert.ok(
    springDay.maxHeight > neapDay.maxHeight,
    `Spring peak (${springDay.maxHeight}m) should exceed neap peak (${neapDay.maxHeight}m)`
  );
  assert.ok(
    springDay.tidalRange > neapDay.tidalRange,
    `Spring range (${springDay.tidalRange}m) should exceed neap range (${neapDay.tidalRange}m)`
  );
});

test('tidal wave propagates with realistic lag from Vung Tau up to Phu An, Can Tho, and Tan Chau', () => {
  const vungTau = getStationById('vung-tau');
  const phuAn = getStationById('phu-an');
  const canTho = getStationById('can-tho');

  const vtHighs = findTideExtrema(vungTau, '2026-12-10', 2).filter((e) => e.type === 'high');
  const paHighs = findTideExtrema(phuAn, '2026-12-10', 2).filter((e) => e.type === 'high');
  const ctHighs = findTideExtrema(canTho, '2026-12-10', 2).filter((e) => e.type === 'high');

  const firstVt = vtHighs[0];
  const nextPa = paHighs.find((h) => h.minutesFromStart > firstVt.minutesFromStart + 60);
  const nextCt = ctHighs.find((h) => h.minutesFromStart > firstVt.minutesFromStart + 120);

  assert.ok(nextPa, 'Phu An peak follows Vung Tau');
  assert.ok(nextCt, 'Can Tho peak follows Vung Tau');

  const paLagHrs = (nextPa!.minutesFromStart - firstVt.minutesFromStart) / 60;
  const ctLagHrs = (nextCt!.minutesFromStart - firstVt.minutesFromStart) / 60;

  assert.ok(paLagHrs >= 2.0 && paLagHrs <= 4.0, `Phu An lag=${paLagHrs.toFixed(2)}h`);
  assert.ok(ctLagHrs >= 3.5 && ctLagHrs <= 6.0, `Can Tho lag=${ctLagHrs.toFixed(2)}h`);
  assert.ok(ctLagHrs > paLagHrs, 'Can Tho lags further inland than Phu An');
});

test('all 36 stations use Số 0 Hải đồ and alert classification, formatting, monthly calendar, advisories, and CSV work accurately', () => {
  for (const station of TIDE_STATIONS) {
    assert.equal(station.datumShort, 'Số 0 Hải đồ', `${station.id} must use Số 0 Hải đồ`);
  }

  const phuAn = getStationById('phu-an');
  const paSummary = getDailyTideSummary(phuAn, '2026-12-08');
  assert.ok(
    paSummary.maxHeight >= 3.3 && paSummary.maxHeight <= 4.1,
    `Phú An Chart Datum peak should be ~3.5–3.9m, got ${paSummary.maxHeight}m`
  );

  const canTho = getStationById('can-tho');
  assert.equal(classifyAlertLevel(canTho, 4.05), 'normal');
  assert.equal(classifyAlertLevel(canTho, 4.12), 'bd1');
  assert.equal(classifyAlertLevel(canTho, 4.25), 'bd2');
  assert.equal(classifyAlertLevel(canTho, 4.35), 'bd3');

  assert.equal(formatHeight(3.81, 'm'), '3.81 m');
  assert.equal(formatHeight(3.81, 'cm'), '381 cm');

  const dec2026 = getMonthlyTideCalendar(canTho, 2026, 12);
  assert.equal(dec2026.length, 31);

  const advisories = generatePracticalAdvisories(canTho, dec2026[9], 'm');
  assert.equal(advisories.length, 3);

  const csv = exportMonthlyScheduleCsv(canTho, 2026, 12, 'm');
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 32);
});
