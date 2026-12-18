import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseKttvHydroStationHtml,
  parseKttvNbBulletinListHtml,
  parseKttvNbPdfUrl,
  parseNationalHydroBulletinHtml,
  parseNationalTideBulletinHtml,
} from './kttvParser';

test('parseKttvHydroStationHtml parses chronological points and clamps negative values to 0', () => {
  const sampleHtml = `
    <table>
      <tr><td><span>Tên trạm:</span></td><td>Tân Châu</td></tr>
      <tr><td><span>Sông:</span></td><td>Sông Tiền</td></tr>
    </table>
    <script>
      Highcharts.chart('chartContainerLine', {
        xAxis: { categories: ['8/12(07h)','7/12(19h)','8/12(01h)','7/12(13h)'] },
        series: [{ data: [{ color: 'blue', y: 147 }, { color: 'blue', y: 143 }, { color: 'blue', y: -12 }, { color: 'red', y: 155 }] }]
      });
    </script>
  `;

  const parsed = parseKttvHydroStationHtml(
    sampleHtml,
    '69759',
    'https://kttv.gov.vn/kttv/vi-VN/69759/maphydroinfor.html',
    '2026-12-08T06:00:00.000Z'
  );

  assert.equal(parsed.stationName, 'Tân Châu');
  assert.equal(parsed.riverName, 'Sông Tiền');
  assert.equal(parsed.points.length, 4);

  // Chronological sorting: 7/12 13h -> 7/12 19h -> 8/12 01h -> 8/12 07h
  assert.equal(parsed.points[0].label, '07/12 13:00');
  assert.equal(parsed.points[0].kind, 'forecast');
  assert.equal(parsed.points[0].heightMeters, 1.55);

  assert.equal(parsed.points[2].label, '08/12 01:00');
  assert.equal(parsed.points[2].heightCm, 0); // clamped non-negative
  assert.equal(parsed.points[2].heightMeters, 0);

  assert.equal(parsed.latestPoint?.label, '08/12 07:00');
  assert.equal(parsed.latestPoint?.heightCm, 147);
  assert.ok(parsed.minMeters >= 0);
});

test('parseKttvNbBulletinListHtml and parseKttvNbPdfUrl extract official Nam Bo bulletins', () => {
  const listHtml = `
    <div>
      <a href="/index.php/thong-tin-kttv/thuy-van/100-thong-tin-kttv/thuy-van/29783-tin-ca-nh-ba-o">
        TIN CẢNH BÁO TRIỀU CƯỜNG TRÊN SÔNG SÀI GÒN - RA NGÀY 08-12-2026
      </a>
    </div>
  `;
  const items = parseKttvNbBulletinListHtml(listHtml);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, '29783');
  assert.equal(items[0].publishedLabel, '08/12/2026');
  assert.ok(items[0].articleUrl.startsWith('https://kttv-nb.org.vn/'));

  const pdf = parseKttvNbPdfUrl(
    '<a href="https://kttv-nb.org.vn/attachments/article/29783/HOCM_CBTC_20261208_0900.pdf">PDF</a>'
  );
  assert.equal(pdf, 'https://kttv-nb.org.vn/attachments/article/29783/HOCM_CBTC_20261208_0900.pdf');
});

test('parseNationalTideBulletinHtml extracts strictly Southern Vietnam tide forecast without Bắc Bộ / Trung Bộ', () => {
  const html = `
    <div>
      🔹Ven biển Bắc Bộ: Hòn Dấu: Nước lớn 345 - 348cm.
      🔹Ven biển Trung Bộ: Quy Nhơn: Nước lớn 228 - 230cm.
      🔹Ven biển Nam Bộ: Đang trong giai đoạn triều cao, có xu hướng giảm đến cuối thời kỳ. Vũng Tàu: • Nước lớn: 400 - 402cm (00h - 02h) • Nước ròng: 80 - 86cm (07h - 09h)
      ⚠️Cảnh báo: Đề phòng dòng chảy xa bờ.
      📅Bản tin được phát lúc 09h30 ngày 08/12/2026
      Chi tiết tin
    </div>
  `;
  const summary = parseNationalTideBulletinHtml(html);
  assert.ok(summary?.includes('Ven biển Nam Bộ'));
  assert.ok(summary?.includes('Vũng Tàu'));
  assert.ok(!summary?.includes('Bắc Bộ'));
  assert.ok(!summary?.includes('Hòn Dấu'));
  assert.ok(!summary?.includes('Trung Bộ'));
  assert.ok(!summary?.includes('Quy Nhơn'));
  assert.ok(!summary?.includes('Chi tiết tin'));
});

test('parseNationalHydroBulletinHtml extracts strictly Nam Bo FORECAST (ignoring HIỆN TRẠNG, Bắc Bộ, Trung Bộ, and handling NFD headings)', () => {
  const html = `
    <div>
      📍HIỆN TRẠNG NGUỒN NƯỚC
      ✅ Lưu vực sông Hồng - Thái Bình: Tổng lượng dòng chảy khu vực Bắc Bộ thấp hơn TBNN.
      ✅ Các lưu vực sông thuộc khu vực Trung Bộ: Sông Thu Bồn cao hơn TBNN.
      ✅ Các lưu vực sông thuộc khu vực Nam Bộ: Dòng chảy trên sông Cửu Long đang giảm dần.
      📍DƯ\u0323 BA\u0301O NGUỒN NƯỚC
      ✅ Lưu vực sông Hồng - Thái Bình: Tuần tới, khu vực Bắc Bộ thấp hơn TBNN 6 - 80%.
      ✅ Các lưu vực sông thuộc khu vực Trung Bộ: Sông Tả Trạch cao hơn 80%, Thu Bồn và Trà Khúc cao hơn 9-36%.
      ✅ Các lưu vực sông thuộc khu vực Nam Bộ: Dòng chảy trên sông Cửu Long trên sông Tiền tại Tân Châu, trên sông Hậu tại Châu Đốc thấp hơn TBNN cùng kỳ 15 - 45% .
      Thông tin chi tiết trong file đính kèm
    </div>
  `;
  const summary = parseNationalHydroBulletinHtml(html);
  assert.ok(summary);
  assert.ok(summary.includes('khu vực Nam Bộ'));
  assert.ok(summary.includes('Tân Châu'));
  assert.ok(summary.includes('Châu Đốc'));
  assert.ok(summary.includes('15 - 45%.'));
  assert.ok(!summary.includes('Bắc Bộ'));
  assert.ok(!summary.includes('Trung Bộ'));
  assert.ok(!summary.includes('sông Hồng'));
  assert.ok(!summary.includes('Thu Bồn'));
  assert.ok(!summary.includes('HIỆN TRẠNG'));
  assert.ok(!summary.includes('đang giảm dần'));
});
