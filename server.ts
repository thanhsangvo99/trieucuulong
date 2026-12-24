import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ALLOWED_KTTV_STATION_CODES,
  parseKttvHydroStationHtml,
  parseKttvNbArticleMeta,
  parseKttvNbBulletinListHtml,
  parseKttvNbPdfUrl,
  parseNationalHydroBulletinHtml,
  parseNationalTideBulletinHtml,
} from './src/server/kttvParser.ts';
import type {
  KttvBulletinItem,
  KttvBulletinsResponse,
  KttvStationResponse,
} from './src/server/kttvParser.ts';
import {
  TrafficTracker,
  detectDeviceType,
  migrateLegacyDataFile,
  normalizeIpAddress,
  resolvePersistentDataDir,
  sanitizeReferrerHost,
} from './src/server/trafficStore.ts';
import { AdminAuthManager } from './src/server/adminAuth.ts';
import { AdConfigStore } from './src/server/adConfigStore.ts';
import { HotUpdateManager } from './src/server/hotUpdater.ts';
import {
  buildUnifiedServiceWorkerJs,
  injectMonetagScriptsIntoHtml,
  parseFirestoreAdSettingsRestDoc,
  type ParsedFirestoreAdFlags,
} from './src/server/monetagHtml.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PERSISTENT_DATA_DIR = resolvePersistentDataDir(__dirname, process.env.DATA_DIR);
const TRAFFIC_DATA_PATH = path.join(PERSISTENT_DATA_DIR, 'traffic-stats.json');
const AD_CONFIG_DATA_PATH = path.join(PERSISTENT_DATA_DIR, 'ad-config.json');
migrateLegacyDataFile(TRAFFIC_DATA_PATH, path.resolve(__dirname, '.data', 'traffic-stats.json'));
migrateLegacyDataFile(AD_CONFIG_DATA_PATH, path.resolve(__dirname, '.data', 'ad-config.json'));
const trafficTracker = new TrafficTracker(TRAFFIC_DATA_PATH);
const adminAuth = new AdminAuthManager();
const adConfigStore = new AdConfigStore(AD_CONFIG_DATA_PATH);

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const FETCH_TIMEOUT_MS = 8500;
const ALLOWED_HOSTS = new Set(['kttv.gov.vn', 'kttv-nb.org.vn']);
const FIRESTORE_AD_CACHE_TTL_MS = 15 * 1000;

interface FirebaseAppletConfigFile {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const FIRESTORE_AD_DOC_URL = (() => {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfigFile;
    if (parsed.projectId && parsed.firestoreDatabaseId) {
      return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        parsed.projectId
      )}/databases/${encodeURIComponent(parsed.firestoreDatabaseId)}/documents/adSettings/main`;
    }
  } catch {
    // ignore missing config
  }
  return null;
})();

let firestoreAdFlagsCache: {
  expiresAt: number;
  data: ParsedFirestoreAdFlags | null;
} | null = null;

async function fetchFirestoreMonetagFlags(): Promise<ParsedFirestoreAdFlags | null> {
  if (!FIRESTORE_AD_DOC_URL) return null;
  if (firestoreAdFlagsCache && firestoreAdFlagsCache.expiresAt > Date.now()) {
    return firestoreAdFlagsCache.data;
  }
  try {
    const res = await fetch(FIRESTORE_AD_DOC_URL, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: 'application/json' },
    });
    const parsed = res.ok ? parseFirestoreAdSettingsRestDoc(await res.json()) : null;
    firestoreAdFlagsCache = {
      expiresAt: Date.now() + FIRESTORE_AD_CACHE_TTL_MS,
      data: parsed,
    };
    return parsed;
  } catch {
    return firestoreAdFlagsCache?.data ?? null;
  }
}

async function resolveEffectiveMonetagFlags(): Promise<{
  inPagePushEnabled: boolean;
  vignetteEnabled: boolean;
  pushNotificationsEnabled: boolean;
  customHeadAdsEnabled: boolean;
  customHeadAdsCode: string;
  customBodyAdsEnabled: boolean;
  customBodyAdsCode: string;
}> {
  const localCfg = adConfigStore.getConfig();
  const cloudCfg = await fetchFirestoreMonetagFlags();
  const customPart = {
    customHeadAdsEnabled: localCfg.customHeadAdsEnabled,
    customHeadAdsCode: localCfg.customHeadAdsCode,
    customBodyAdsEnabled: localCfg.customBodyAdsEnabled,
    customBodyAdsCode: localCfg.customBodyAdsCode,
  };
  if (cloudCfg) {
    const localMs = localCfg.updatedAtIso ? Date.parse(localCfg.updatedAtIso) || 0 : 0;
    const cloudMs = cloudCfg.updatedAtIso ? Date.parse(cloudCfg.updatedAtIso) || 0 : 0;
    if (cloudMs >= localMs) {
      return {
        inPagePushEnabled: cloudCfg.monetagInPagePushEnabled,
        vignetteEnabled: cloudCfg.monetagVignetteEnabled,
        pushNotificationsEnabled: cloudCfg.monetagPushNotificationsEnabled,
        ...customPart,
      };
    }
  }
  return {
    inPagePushEnabled: localCfg.monetagInPagePushEnabled,
    vignetteEnabled: localCfg.monetagVignetteEnabled,
    pushNotificationsEnabled: localCfg.monetagPushNotificationsEnabled,
    ...customPart,
  };
}

function isSpaHtmlRequest(req: express.Request): boolean {
  if (req.method !== 'GET') return false;
  const reqPath = req.path || '/';
  if (
    reqPath.startsWith('/api/') ||
    reqPath.startsWith('/@') ||
    reqPath.startsWith('/src/') ||
    reqPath.startsWith('/node_modules/')
  ) {
    return false;
  }
  if (reqPath === '/' || reqPath === '/index.html') return true;
  if (path.extname(reqPath) !== '') return false;
  return true;
}

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const stationCache = new Map<string, CacheEntry<KttvStationResponse>>();
let bulletinsCache: CacheEntry<KttvBulletinsResponse> | null = null;

async function fetchOfficialHtml(rawUrl: string): Promise<string> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error('Blocked outbound host');
  }

  const res = await fetch(parsed.toString(), {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'User-Agent': 'TrieuCuuLongHydroClient/1.0 (+https://kttv.gov.vn)',
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
    },
  });
  if (res.url) {
    const finalParsed = new URL(res.url);
    if (finalParsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(finalParsed.hostname)) {
      throw new Error('Blocked outbound redirect');
    }
  }
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status}`);
  }
  return await res.text();
}

async function fetchKttvStationLive(stationCode: string): Promise<KttvStationResponse> {
  const cached = stationCache.get(stationCode);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const sourceUrl = `https://kttv.gov.vn/kttv/vi-VN/${stationCode}/maphydroinfor.html`;
  const html = await fetchOfficialHtml(sourceUrl);
  const parsed = parseKttvHydroStationHtml(html, stationCode, sourceUrl);

  stationCache.set(stationCode, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    data: parsed,
  });
  return parsed;
}

async function fetchKttvBulletinsLive(): Promise<KttvBulletinsResponse> {
  if (bulletinsCache && bulletinsCache.expiresAt > Date.now()) {
    return bulletinsCache.data;
  }

  const fetchedAtIso = new Date().toISOString();
  let nationalTideSummary: string | null = null;
  let nationalTideUrl: string | null = null;
  let nationalHydroSummary: string | null = null;
  let nationalHydroUrl: string | null = null;
  const regionalBulletins: KttvBulletinItem[] = [];

  await Promise.allSettled([
    // 1. National Center for Hydro-Meteorological Forecasting (kttv.gov.vn) — strictly filtered to Nam Bộ
    (async () => {
      const [homeResult, tideCategoryResult] = await Promise.allSettled([
        fetchOfficialHtml('https://kttv.gov.vn/kttv/'),
        fetchOfficialHtml('https://kttv.gov.vn/kttv/vi-VN/1/thuy-trieu-23-15.html'),
      ]);

      const homeHtml = homeResult.status === 'fulfilled' ? homeResult.value : '';
      const tideCatHtml = tideCategoryResult.status === 'fulfilled' ? tideCategoryResult.value : '';

      const tideMatch =
        tideCatHtml.match(
          /href\s*=\s*"(https:\/\/kttv\.gov\.vn\/kttv\/vi-VN\/1\/ban-tin-du-bao-thuy-trieu[^"]+\.html)"/i
        ) ??
        homeHtml.match(
          /href\s*=\s*"(https:\/\/kttv\.gov\.vn\/kttv\/vi-VN\/1\/ban-tin-du-bao-thuy-trieu[^"]+\.html)"/i
        );
      const hydroMatch = homeHtml.match(
        /href\s*=\s*"(https:\/\/kttv\.gov\.vn\/kttv\/vi-VN\/1\/ban-tin-du-bao-(?:thuy-van-han-ngan|canh-bao-nguon-nuoc-thoi-han-ngan)[^"]+\.html)"/i
      );

      await Promise.allSettled([
        (async () => {
          if (tideMatch?.[1]) {
            nationalTideUrl = tideMatch[1];
            const tideHtml = await fetchOfficialHtml(tideMatch[1]);
            nationalTideSummary = parseNationalTideBulletinHtml(tideHtml);
          }
        })(),
        (async () => {
          if (hydroMatch?.[1]) {
            nationalHydroUrl = hydroMatch[1];
            const hydroHtml = await fetchOfficialHtml(hydroMatch[1]);
            nationalHydroSummary = parseNationalHydroBulletinHtml(hydroHtml);
          }
        })(),
      ]);
    })(),

    // 2. Southern Regional Hydro-Meteorological Center (kttv-nb.org.vn)
    (async () => {
      const listHtml = await fetchOfficialHtml(
        'https://kttv-nb.org.vn/index.php/thong-tin-kttv/thuy-van'
      );
      const items = parseKttvNbBulletinListHtml(listHtml).slice(0, 4);

      const enriched = await Promise.all(
        items.map(async (item): Promise<KttvBulletinItem> => {
          let pdfUrl: string | undefined;
          let fullTitle = item.title;
          let publishedLabel = item.publishedLabel;
          try {
            const artHtml = await fetchOfficialHtml(item.articleUrl);
            pdfUrl = parseKttvNbPdfUrl(artHtml);
            const meta = parseKttvNbArticleMeta(artHtml, item.title, item.publishedLabel);
            fullTitle = meta.title;
            publishedLabel = meta.publishedLabel;
          } catch {
            // Optional PDF & title enrichment; keep list entry even if subpage times out
          }
          return {
            id: item.id,
            title: fullTitle,
            agency: 'Đài KTTV khu vực Nam Bộ',
            publishedLabel,
            summary: pdfUrl
              ? 'Bản tin thủy văn / cảnh báo triều cường chính thức kèm tệp PDF chi tiết.'
              : 'Bản tin chính thức từ Đài Khí tượng Thủy văn khu vực Nam Bộ.',
            articleUrl: item.articleUrl,
            pdfUrl,
          };
        })
      );

      regionalBulletins.push(...enriched);
    })(),
  ]);

  const payload: KttvBulletinsResponse = {
    fetchedAtIso,
    nationalTideSummary,
    nationalTideUrl,
    nationalHydroSummary,
    nationalHydroUrl,
    regionalBulletins,
  };

  bulletinsCache = {
    expiresAt: Date.now() + CACHE_TTL_MS,
    data: payload,
  };
  return payload;
}

function parseCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || parseCliArg('--port')) || 3000;
  const HOST = process.env.HOST || parseCliArg('--host') || '0.0.0.0';

  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.status(200).json({ ok: true, pid: process.pid, uptimeSec: Math.floor(process.uptime()) });
  });

  // API: Public read-only ad config (popup + fixed banner + Monetag) for main page
  app.get('/api/ad-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = adConfigStore.getConfig();
    res.status(200).json({
      enabled: cfg.enabled,
      autoCloseSeconds: cfg.autoCloseSeconds,
      scriptSnippet: cfg.enabled ? cfg.scriptSnippet : '',
      bannerEnabled: cfg.bannerEnabled,
      bannerScriptSnippet: cfg.bannerEnabled ? cfg.bannerScriptSnippet : '',
      monetagInPagePushEnabled: cfg.monetagInPagePushEnabled,
      monetagVignetteEnabled: cfg.monetagVignetteEnabled,
      monetagPushNotificationsEnabled: cfg.monetagPushNotificationsEnabled,
      updatedAtIso: cfg.updatedAtIso,
    });
  });

  // Extract client IP safely behind Cloud Run / reverse proxy
  const extractClientIp = (req: express.Request): string => {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) return cfIp;
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff;
    }
    if (Array.isArray(xff) && xff.length > 0 && xff[0]) {
      return xff[0];
    }
    return req.ip || req.socket.remoteAddress || '';
  };

  // API: Record main website traffic (excludes /admin and /api routes)
  app.post('/api/analytics/visit', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawIp = extractClientIp(req);
    const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
    const rawPath = typeof body.path === 'string' ? body.path : '/';
    const eventType: 'pageview' | 'station_view' =
      body.eventType === 'station_view' ? 'station_view' : 'pageview';
    const visitorId = typeof body.visitorId === 'string' ? body.visitorId : undefined;
    const stationId = typeof body.stationId === 'string' ? body.stationId : 'can-tho';
    const stationName = typeof body.stationName === 'string' ? body.stationName : 'Cần Thơ';
    const referrer = typeof body.referrer === 'string' ? body.referrer : undefined;

    trafficTracker.recordVisit({
      visitorId,
      ipAddress: rawIp,
      stationId,
      stationName,
      path: rawPath,
      referrer,
      eventType,
      userAgent,
    });
    res.status(200).json({
      ok: true,
      recorded: {
        visitorId: visitorId || 'anon_visitor',
        ipAddress: normalizeIpAddress(rawIp),
        deviceType: detectDeviceType(userAgent),
        stationId,
        stationName,
        path: rawPath,
        referrerHost: sanitizeReferrerHost(referrer),
        eventType,
      },
    });
  });

  // API: Admin authentication (constant-time verification + Bearer token session)
  app.post('/api/admin/login', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = req.ip || req.socket.remoteAddress || 'unknown';
    if (adminAuth.isRateLimited(ipKey)) {
      res.status(429).json({
        error: 'Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau 15 phút.',
      });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!adminAuth.verifyCredentials(username, password)) {
      adminAuth.recordFailedAttempt(ipKey);
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      return;
    }

    adminAuth.clearFailedAttempts(ipKey);
    const session = adminAuth.createSession(username);
    res.status(200).json({
      token: session.token,
      username: session.username,
      expiresAt: session.expiresAt,
    });
  });

  app.post('/api/admin/logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    adminAuth.revokeBearerHeader(req.headers.authorization);
    res.status(200).json({ ok: true });
  });

  let reloadBuiltIndexHtml: (() => void) | null = null;
  const triggerGracefulRestart = () => {
    trafficTracker.flush();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
    console.log('[trieucuulong] Khởi động lại server sau Hot-Update...');
  };
  const hotUpdater = new HotUpdateManager({
    appDir: __dirname,
    onFrontendRebuilt: () => {
      reloadBuiltIndexHtml?.();
    },
    onRequestRestart: triggerGracefulRestart,
  });

  app.get('/api/admin/update/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = adminAuth.validateBearerHeader(req.headers.authorization);
    if (!session) {
      res.status(401).json({ error: 'Yêu cầu đăng nhập quản trị.' });
      return;
    }
    const checkRemote = req.query.check === '1' || req.query.check === 'true';
    const status = await hotUpdater.getStatus(checkRemote);
    res.status(200).json(status);
  });

  app.post('/api/admin/update/run', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = adminAuth.validateBearerHeader(req.headers.authorization);
    if (!session) {
      res.status(401).json({ error: 'Yêu cầu đăng nhập quản trị.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = hotUpdater.startUpdate({
      forceSync: Boolean(body.forceSync),
      forceRestart: Boolean(body.forceRestart),
    });
    if (!result.ok) {
      res.status(409).json({ error: result.error });
      return;
    }
    res.status(202).json({ ok: true, message: 'Đã bắt đầu Hot-Update từ GitHub.' });
  });

  app.get('/api/admin/stats', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = adminAuth.validateBearerHeader(req.headers.authorization);
    if (!session) {
      res.status(401).json({ error: 'Yêu cầu đăng nhập quản trị.' });
      return;
    }
    res.status(200).json(trafficTracker.getSummary());
  });

  app.get('/api/admin/ad-config', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = adminAuth.validateBearerHeader(req.headers.authorization);
    if (!session) {
      res.status(401).json({ error: 'Yêu cầu đăng nhập quản trị.' });
      return;
    }
    res.status(200).json(adConfigStore.getConfig());
  });

  app.put('/api/admin/ad-config', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = adminAuth.validateBearerHeader(req.headers.authorization);
    if (!session) {
      res.status(401).json({ error: 'Yêu cầu đăng nhập quản trị.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = adConfigStore.updateConfig({
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      autoCloseSeconds: body.autoCloseSeconds,
      scriptSnippet: body.scriptSnippet,
      bannerEnabled: typeof body.bannerEnabled === 'boolean' ? body.bannerEnabled : undefined,
      bannerScriptSnippet: body.bannerScriptSnippet,
      monetagInPagePushEnabled:
        typeof body.monetagInPagePushEnabled === 'boolean'
          ? body.monetagInPagePushEnabled
          : undefined,
      monetagVignetteEnabled:
        typeof body.monetagVignetteEnabled === 'boolean'
          ? body.monetagVignetteEnabled
          : undefined,
      monetagPushNotificationsEnabled:
        typeof body.monetagPushNotificationsEnabled === 'boolean'
          ? body.monetagPushNotificationsEnabled
          : undefined,
      customHeadAdsEnabled:
        typeof body.customHeadAdsEnabled === 'boolean' ? body.customHeadAdsEnabled : undefined,
      customHeadAdsCode: body.customHeadAdsCode,
      customBodyAdsEnabled:
        typeof body.customBodyAdsEnabled === 'boolean' ? body.customBodyAdsEnabled : undefined,
      customBodyAdsCode: body.customBodyAdsCode,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    firestoreAdFlagsCache = null;
    res.status(200).json(result.config);
  });

  // API: Live station hydrograph from kttv.gov.vn (strictly allowlisted station codes)
  app.get('/api/kttv/station/:code', async (req, res) => {
    const code = String(req.params.code || '').trim();
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_KTTV_STATION_CODES, code)) {
      res.status(400).json({ error: 'Mã trạm không nằm trong danh sách hỗ trợ trực tiếp.' });
      return;
    }

    const prevCached = stationCache.get(code)?.data;
    const forceRefresh = req.query.refresh === '1';
    if (forceRefresh) {
      stationCache.delete(code);
    }

    try {
      const data = await fetchKttvStationLive(code);
      res.json(data);
    } catch {
      if (prevCached) {
        res.json(prevCached);
        return;
      }
      res.status(502).json({
        error: 'Không thể kết nối máy chủ kttv.gov.vn lúc này.',
      });
    }
  });

  // API: Live regional & national hydrological/tide bulletins from kttv-nb.org.vn & kttv.gov.vn
  app.get('/api/kttv/bulletins', async (req, res) => {
    const prevCached = bulletinsCache?.data;
    const forceRefresh = req.query.refresh === '1';
    if (forceRefresh) {
      bulletinsCache = null;
    }

    try {
      const data = await fetchKttvBulletinsLive();
      res.json(data);
    } catch {
      if (prevCached) {
        res.json(prevCached);
        return;
      }
      res.status(502).json({
        error: 'Không thể tải bản tin từ cổng KTTV lúc này.',
      });
    }
  });

  const httpServer = http.createServer(app);
  const disableHmr = process.env.DISABLE_HMR === 'true';

  const distDir = path.resolve(__dirname, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distDir, 'index.html'));
  const isRunningViaTsx = process.execArgv.some((arg) => arg.includes('tsx'));
  const isProduction =
    process.env.NODE_ENV === 'production' || (hasBuiltDist && !isRunningViaTsx);

  const builtSwPath = path.join(distDir, 'sw.js');
  const builtSwContent =
    isProduction && fs.existsSync(builtSwPath) ? fs.readFileSync(builtSwPath, 'utf8') : '';

  // Unified Service Worker (/sw.js): combines Monetag Push Notifications SW (when enabled)
  // with VitePWA's Workbox SW so both Push Notifications and PWA installability work together.
  app.get('/sw.js', async (_req, res) => {
    const flags = await resolveEffectiveMonetagFlags();
    const swBody = buildUnifiedServiceWorkerJs(
      builtSwContent,
      flags.pushNotificationsEnabled
    );
    res
      .status(200)
      .setHeader('Content-Type', 'application/javascript; charset=utf-8')
      .setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
      .setHeader('Service-Worker-Allowed', '/')
      .send(swBody);
  });

  if (!isProduction) {
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          hmr: disableHmr ? false : { server: httpServer },
          ws: { server: httpServer },
          watch: disableHmr ? null : {},
        },
        appType: 'custom',
      })
    );

    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
      process.exit(1);
    });

    app.use((req, res, next) => {
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });

    app.use(async (req, res, next) => {
      if (!isSpaHtmlRequest(req)) {
        next();
        return;
      }
      try {
        const vite = await vitePromise;
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const flags = await resolveEffectiveMonetagFlags();
        const finalHtml = injectMonetagScriptsIntoHtml(transformed, {
          pathname: req.path,
          inPagePushEnabled: flags.inPagePushEnabled,
          vignetteEnabled: flags.vignetteEnabled,
          pushNotificationsEnabled: flags.pushNotificationsEnabled,
        });
        res
          .status(200)
          .setHeader('Cache-Control', 'no-store')
          .type('html')
          .send(finalHtml);
      } catch (err) {
        next(err);
      }
    });
  } else {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'sw.js' || base === 'registerSW.js') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    const builtIndexPath = path.join(distDir, 'index.html');
    let builtIndexHtml = fs.readFileSync(builtIndexPath, 'utf8');
    reloadBuiltIndexHtml = () => {
      try {
        builtIndexHtml = fs.readFileSync(builtIndexPath, 'utf8');
      } catch (err) {
        console.error('Failed to hot-reload dist/index.html:', err);
      }
    };
    app.get('*', async (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const flags = await resolveEffectiveMonetagFlags();
      const finalHtml = injectMonetagScriptsIntoHtml(builtIndexHtml, {
        pathname: req.path,
        inPagePushEnabled: flags.inPagePushEnabled,
        vignetteEnabled: flags.vignetteEnabled,
        pushNotificationsEnabled: flags.pushNotificationsEnabled,
        customHeadAdsEnabled: flags.customHeadAdsEnabled,
        customHeadAdsCode: flags.customHeadAdsCode,
        customBodyAdsEnabled: flags.customBodyAdsEnabled,
        customBodyAdsCode: flags.customBodyAdsCode,
      });
      res
        .status(200)
        .setHeader('Cache-Control', 'no-store')
        .type('html')
        .send(finalHtml);
    });
  }

  httpServer.on('error', (err) => {
    console.error('HTTP server error:', err);
    process.exit(1);
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });

  const gracefulFlushAndExit = (signal: string) => {
    trafficTracker.flush();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
    console.log(`[trieucuulong] Đã lưu thống kê trước khi dừng (${signal})`);
  };
  process.once('SIGTERM', () => gracefulFlushAndExit('SIGTERM'));
  process.once('SIGINT', () => gracefulFlushAndExit('SIGINT'));
  process.on('beforeExit', () => trafficTracker.flush());
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
