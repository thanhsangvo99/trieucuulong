/**
 * Pure parsers for official Vietnamese state hydro-meteorological portals:
 * - National Center for Hydro-Meteorological Forecasting (kttv.gov.vn)
 * - Southern Regional Hydro-Meteorological Center (kttv-nb.org.vn)
 */

export interface KttvStationPoint {
  label: string;
  day: number;
  month: number;
  hour: number;
  /** Strictly non-negative height in meters */
  heightMeters: number;
  /** Strictly non-negative height in cm */
  heightCm: number;
  kind: 'observed' | 'forecast';
}

export interface KttvStationResponse {
  stationCode: string;
  stationName: string;
  riverName: string;
  sourceName: string;
  sourceUrl: string;
  fetchedAtIso: string;
  points: KttvStationPoint[];
  latestPoint: KttvStationPoint | null;
  maxMeters: number;
  minMeters: number;
}

export interface KttvBulletinItem {
  id: string;
  title: string;
  agency: string;
  publishedLabel: string;
  summary: string;
  articleUrl: string;
  pdfUrl?: string;
}

export interface KttvBulletinsResponse {
  fetchedAtIso: string;
  nationalTideSummary: string | null;
  nationalTideUrl: string | null;
  nationalHydroSummary: string | null;
  nationalHydroUrl: string | null;
  regionalBulletins: KttvBulletinItem[];
}

export const ALLOWED_KTTV_STATION_CODES: Record<
  string,
  { fallbackName: string; fallbackRiver: string }
> = {
  '69759': { fallbackName: 'Tân Châu', fallbackRiver: 'Sông Tiền' },
  '66760': { fallbackName: 'Châu Đốc', fallbackRiver: 'Sông Hậu' },
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—');
}

export function stripHtmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse a `kttv.gov.vn/kttv/vi-VN/<code>/maphydroinfor.html` Highcharts page.
 * Ensures chronological ordering and strictly non-negative water levels.
 */
export function parseKttvHydroStationHtml(
  html: string,
  stationCode: string,
  sourceUrl: string,
  fetchedAtIso = new Date().toISOString()
): KttvStationResponse {
  const meta = ALLOWED_KTTV_STATION_CODES[stationCode];
  const rawName = html.match(/Tên trạm:<\/span><\/td>\s*<td[^>]*>([^<]+)</i)?.[1];
  const rawRiver = html.match(/Sông:<\/span><\/td>\s*<td[^>]*>([^<]+)</i)?.[1];

  const stationName = decodeHtmlEntities(rawName ?? meta?.fallbackName ?? stationCode).trim();
  const riverName = decodeHtmlEntities(rawRiver ?? meta?.fallbackRiver ?? '').trim();

  const categoriesBlock = html.match(/categories:\s*\[([^\]]*)\]/i)?.[1] ?? '';
  const dataBlock = html.match(/data:\s*\[([^\]]*)\]/i)?.[1] ?? '';

  const categories = [...categoriesBlock.matchAll(/'([^']+)'|"([^"]+)"/g)].map(
    (m) => (m[1] ?? m[2] ?? '').trim()
  );

  // Extract `{ color: 'blue', y: 147 }` or `{ y: 147 }` or numeric values
  const dataEntries: { y: number; color: string }[] = [];
  const objMatches = [...dataBlock.matchAll(/\{([^}]+)\}/g)];
  if (objMatches.length > 0) {
    for (const m of objMatches) {
      const inner = m[1];
      const yMatch = inner.match(/y\s*:\s*(-?\d+(?:\.\d+)?)/i);
      if (!yMatch) continue;
      const colorMatch = inner.match(/color\s*:\s*['"]([^'"]+)['"]/i);
      dataEntries.push({
        y: parseFloat(yMatch[1]),
        color: (colorMatch?.[1] ?? 'blue').toLowerCase(),
      });
    }
  } else {
    for (const m of dataBlock.matchAll(/-?\d+(?:\.\d+)?/g)) {
      dataEntries.push({ y: parseFloat(m[0]), color: 'blue' });
    }
  }

  const count = Math.min(categories.length, dataEntries.length);
  const dedupMap = new Map<string, KttvStationPoint>();

  for (let i = 0; i < count; i++) {
    const label = categories[i];
    const entry = dataEntries[i];
    if (!Number.isFinite(entry.y)) continue;

    // Parse "8/12(07h)" -> day=8, month=12, hour=7
    const tm = label.match(/(\d{1,2})\/(\d{1,2})\s*\((\d{1,2})h\)/i);
    if (!tm) continue;
    const day = Number(tm[1]);
    const month = Number(tm[2]);
    const hour = Number(tm[3]);

    // Strictly non-negative water level for chart & display
    const heightCm = Math.max(0, Math.round(entry.y));
    const heightMeters = Math.round((heightCm / 100) * 100) / 100;
    const kind: 'observed' | 'forecast' =
      entry.color.includes('red') || entry.color.includes('orange') ? 'forecast' : 'observed';

    const sortKey = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}-${String(hour).padStart(2, '0')}`;
    dedupMap.set(sortKey, {
      label: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')} ${String(hour).padStart(2, '0')}:00`,
      day,
      month,
      hour,
      heightCm,
      heightMeters,
      kind,
    });
  }

  // Handle Dec -> Jan year rollover safely if months span 12 and 1
  const points = [...dedupMap.values()].sort((a, b) => {
    const aMonthOrd = a.month === 1 && b.month === 12 ? 13 : a.month;
    const bMonthOrd = b.month === 1 && a.month === 12 ? 13 : b.month;
    if (aMonthOrd !== bMonthOrd) return aMonthOrd - bMonthOrd;
    if (a.day !== b.day) return a.day - b.day;
    return a.hour - b.hour;
  });

  const latestPoint = points.length > 0 ? points[points.length - 1] : null;
  const maxMeters = points.length > 0 ? Math.max(...points.map((p) => p.heightMeters)) : 0;
  const minMeters = points.length > 0 ? Math.min(...points.map((p) => p.heightMeters)) : 0;

  return {
    stationCode,
    stationName,
    riverName,
    sourceName: 'Trung tâm Dự báo KTTV Quốc gia (kttv.gov.vn)',
    sourceUrl,
    fetchedAtIso,
    points,
    latestPoint,
    maxMeters,
    minMeters,
  };
}

/**
 * Parse bulletin list from Đài Khí tượng Thủy văn khu vực Nam Bộ (kttv-nb.org.vn/index.php/thong-tin-kttv/thuy-van).
 */
export function parseKttvNbBulletinListHtml(html: string): {
  id: string;
  title: string;
  articleUrl: string;
  publishedLabel: string;
}[] {
  const results: { id: string; title: string; articleUrl: string; publishedLabel: string }[] = [];
  const seen = new Set<string>();

  const linkRegex =
    /<a[^>]+href="(\/index\.php\/(?:thong-tin-kttv\/thuy-van\/)?100-thong-tin-kttv\/thuy-van\/(\d+)-[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;

  for (const m of html.matchAll(linkRegex)) {
    const relHref = m[1];
    const id = m[2];
    const rawTitle = stripHtmlToText(m[3]);
    if (!rawTitle || rawTitle.length < 10 || seen.has(id)) continue;
    seen.add(id);

    const dateMatch = (rawTitle + ' ' + relHref).match(/(\d{2}[-/]\d{2}[-/]\d{4})/);
    const publishedLabel = dateMatch ? dateMatch[1].replace(/-/g, '/') : 'Mới cập nhật';

    results.push({
      id,
      title: rawTitle,
      articleUrl: `https://kttv-nb.org.vn${relHref}`,
      publishedLabel,
    });
    if (results.length >= 6) break;
  }

  return results;
}

/**
 * Extract full untruncated bulletin title and publish date from a kttv-nb.org.vn article page.
 */
export function parseKttvNbArticleMeta(
  articleHtml: string,
  fallbackTitle: string,
  fallbackDate: string
): { title: string; publishedLabel: string } {
  const titleMatch = articleHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const raw = titleMatch ? stripHtmlToText(titleMatch[1]).replace(/\s*-\s*Đài KTTV.*$/i, '').trim() : '';
  const title = raw.length > 10 ? raw : fallbackTitle;
  const dateMatch = title.match(/(\d{2}[-/]\d{2}[-/]\d{4})/);
  const publishedLabel = dateMatch ? dateMatch[1].replace(/-/g, '/') : fallbackDate;
  return { title, publishedLabel };
}

/**
 * Extract official PDF attachment link from a kttv-nb.org.vn article page (strictly https://kttv-nb.org.vn/).
 */
export function parseKttvNbPdfUrl(articleHtml: string): string | undefined {
  const m = articleHtml.match(/href="(https:\/\/kttv-nb\.org\.vn\/attachments\/[^"]+\.pdf)"/i);
  if (m) return m[1];
  const rel = articleHtml.match(/href="(\/attachments\/[^"]+\.pdf)"/i);
  if (rel) return `https://kttv-nb.org.vn${rel[1]}`;
  return undefined;
}

const NON_SOUTH_REGION_STOP_RE =
  /(?:[✅📍🔹⚠️📅⏳]|Thông tin chi tiết|Chi tiết tin|Bản tin được phát|Bản tin tiếp theo|Tin phát lúc|Tin mới|Ven biển Bắc Bộ|Ven biển Trung Bộ|Lưu vực sông Hồng|khu vực Bắc Bộ|Khu vực Bắc Bộ|khu vực Trung Bộ|Khu vực Trung Bộ|khu vực Tây Nguyên|Khu vực Tây Nguyên|Các sông ở Bắc Bộ|Các sông ở Trung Bộ)/;

const NON_SOUTH_CONTENT_GUARD_RE =
  /(?:Bắc Bộ|Trung Bộ|Tây Nguyên|sông Hồng|sông Thái Bình|sông Đà|sông Cầu|sông Mã|sông Tả Trạch|Thu Bồn|Trà Khúc|Hòn Dấu|Quy Nhơn)/i;

function cleanBulletinSnippet(raw: string): string {
  return raw
    .replace(/^[\s✅📍🔹•\-–—]+/, '')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract strictly the Southern Vietnam (Ven biển Nam Bộ) forecast section
 * from kttv.gov.vn 10-day tide forecast bulletin HTML.
 */
export function parseNationalTideBulletinHtml(html: string): string | null {
  const text = stripHtmlToText(html);
  const markers = ['Ven biển Nam Bộ', 'Khu vực ven biển Nam Bộ', 'vùng biển Nam Bộ'];
  let idx = -1;
  for (const m of markers) {
    idx = text.indexOf(m);
    if (idx !== -1) break;
  }
  if (idx === -1) return null;

  const rest = text.slice(idx);
  const stopMatch = rest.slice(1).match(NON_SOUTH_REGION_STOP_RE);
  const endOffset = stopMatch && stopMatch.index !== undefined ? stopMatch.index + 1 : 550;
  const cleaned = cleanBulletinSnippet(rest.slice(0, Math.min(endOffset, 550)));
  if (cleaned.length <= 20 || NON_SOUTH_CONTENT_GUARD_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/**
 * Extract strictly the Southern Vietnam (Nam Bộ / Đông Nam Bộ / Sông Cửu Long) FORECAST section
 * from kttv.gov.vn hydrological / water-resource bulletin HTML.
 * Excludes HIỆN TRẠNG (current status) preamble and excludes Bắc Bộ, Trung Bộ, Tây Nguyên.
 */
export function parseNationalHydroBulletinHtml(html: string): string | null {
  const text = stripHtmlToText(html);

  // Narrow search to the FORECAST ("DỰ BÁO") section when present so we don't capture
  // the earlier "HIỆN TRẠNG" section followed by Bắc Bộ / Trung Bộ forecasts.
  const forecastHeadingMatch = text.match(
    /(?:DỰ BÁO NGUỒN NƯỚC|DỰ BÁO THỦY VĂN|NHẬN ĐỊNH XU THẾ|DỰ BÁO\s*:)/i
  );
  const searchScope =
    forecastHeadingMatch && forecastHeadingMatch.index !== undefined
      ? text.slice(forecastHeadingMatch.index)
      : text;

  const markers = [
    'Các lưu vực sông thuộc khu vực Nam Bộ',
    'Các lưu vực sông thuộc khu vực Đông Nam Bộ',
    'Khu vực Nam Bộ',
    'khu vực Nam Bộ',
    'Khu vực Đồng bằng sông Cửu Long',
    'Sông Cửu Long',
    'sông Cửu Long',
  ];

  let idx = -1;
  for (const m of markers) {
    idx = searchScope.indexOf(m);
    if (idx !== -1) break;
  }
  if (idx === -1) return null;

  const rest = searchScope.slice(idx);
  const stopMatch = rest.slice(1).match(NON_SOUTH_REGION_STOP_RE);
  const endOffset = stopMatch && stopMatch.index !== undefined ? stopMatch.index + 1 : 600;
  const cleaned = cleanBulletinSnippet(rest.slice(0, Math.min(endOffset, 600)));

  if (cleaned.length <= 20 || NON_SOUTH_CONTENT_GUARD_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}
