import fs from 'fs';
import path from 'path';

export interface AdPopupConfig {
  enabled: boolean;
  autoCloseSeconds: number;
  scriptSnippet: string;
  bannerEnabled: boolean;
  bannerScriptSnippet: string;
  monetagInPagePushEnabled: boolean;
  monetagVignetteEnabled: boolean;
  monetagPushNotificationsEnabled: boolean;
  customHeadAdsEnabled: boolean;
  customHeadAdsCode: string;
  customBodyAdsEnabled: boolean;
  customBodyAdsCode: string;
  updatedAtIso: string | null;
}

export interface AdConfigUpdateInput {
  enabled?: unknown;
  autoCloseSeconds?: unknown;
  scriptSnippet?: unknown;
  bannerEnabled?: unknown;
  bannerScriptSnippet?: unknown;
  monetagInPagePushEnabled?: unknown;
  monetagVignetteEnabled?: unknown;
  monetagPushNotificationsEnabled?: unknown;
  customHeadAdsEnabled?: unknown;
  customHeadAdsCode?: unknown;
  customBodyAdsEnabled?: unknown;
  customBodyAdsCode?: unknown;
}

export const DEFAULT_AUTO_CLOSE_SECONDS = 5;
export const MIN_AUTO_CLOSE_SECONDS = 1;
export const MAX_AUTO_CLOSE_SECONDS = 120;
export const MAX_AD_SCRIPT_LENGTH = 16000;
export const MAX_CUSTOM_ADS_LENGTH = 32000;

function createDefaultConfig(): AdPopupConfig {
  return {
    enabled: false,
    autoCloseSeconds: DEFAULT_AUTO_CLOSE_SECONDS,
    scriptSnippet: '',
    bannerEnabled: false,
    bannerScriptSnippet: '',
    monetagInPagePushEnabled: true,
    monetagVignetteEnabled: true,
    monetagPushNotificationsEnabled: true,
    customHeadAdsEnabled: false,
    customHeadAdsCode: '',
    customBodyAdsEnabled: false,
    customBodyAdsCode: '',
    updatedAtIso: null,
  };
}

export function normalizeAutoCloseSeconds(value: unknown): number {
  if (value === null || value === undefined || value === '') {
    return DEFAULT_AUTO_CLOSE_SECONDS;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_AUTO_CLOSE_SECONDS;
  return Math.min(MAX_AUTO_CLOSE_SECONDS, Math.max(MIN_AUTO_CLOSE_SECONDS, Math.round(num)));
}

export function buildAdIframeSrcDoc(scriptSnippet: string): string {
  const trimmed = (scriptSnippet || '').trim();
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="referrer" content="no-referrer-when-downgrade" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: auto;
      background: #F8FAFC;
      font-family: system-ui, -apple-system, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    #ad-slot {
      width: 100%;
      min-height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
  </style>
</head>
<body>
  <div id="ad-slot">${trimmed}</div>
</body>
</html>`;
}

export class AdConfigStore {
  private config: AdPopupConfig;
  private readonly filePath: string | null;

  constructor(filePath: string | null = null) {
    this.filePath = filePath;
    this.config = this.loadFromDisk();
  }

  private loadFromDisk(): AdPopupConfig {
    if (!this.filePath) return createDefaultConfig();
    try {
      if (!fs.existsSync(this.filePath)) return createDefaultConfig();
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AdPopupConfig>;
      if (!parsed || typeof parsed !== 'object') return createDefaultConfig();
      return {
        enabled: Boolean(parsed.enabled),
        autoCloseSeconds: normalizeAutoCloseSeconds(parsed.autoCloseSeconds),
        scriptSnippet:
          typeof parsed.scriptSnippet === 'string'
            ? parsed.scriptSnippet.slice(0, MAX_AD_SCRIPT_LENGTH)
            : '',
        bannerEnabled: Boolean(parsed.bannerEnabled),
        bannerScriptSnippet:
          typeof parsed.bannerScriptSnippet === 'string'
            ? parsed.bannerScriptSnippet.slice(0, MAX_AD_SCRIPT_LENGTH)
            : '',
        monetagInPagePushEnabled:
          typeof parsed.monetagInPagePushEnabled === 'boolean'
            ? parsed.monetagInPagePushEnabled
            : true,
        monetagVignetteEnabled:
          typeof parsed.monetagVignetteEnabled === 'boolean'
            ? parsed.monetagVignetteEnabled
            : true,
        monetagPushNotificationsEnabled:
          typeof parsed.monetagPushNotificationsEnabled === 'boolean'
            ? parsed.monetagPushNotificationsEnabled
            : true,
        customHeadAdsEnabled: Boolean(parsed.customHeadAdsEnabled),
        customHeadAdsCode:
          typeof parsed.customHeadAdsCode === 'string'
            ? parsed.customHeadAdsCode.slice(0, MAX_CUSTOM_ADS_LENGTH)
            : '',
        customBodyAdsEnabled: Boolean(parsed.customBodyAdsEnabled),
        customBodyAdsCode:
          typeof parsed.customBodyAdsCode === 'string'
            ? parsed.customBodyAdsCode.slice(0, MAX_CUSTOM_ADS_LENGTH)
            : '',
        updatedAtIso: typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : null,
      };
    } catch {
      return createDefaultConfig();
    }
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.config), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Non-fatal persistence error; keep in-memory state working
    }
  }

  public getConfig(): AdPopupConfig {
    return { ...this.config };
  }

  public updateConfig(
    input: AdConfigUpdateInput,
    nowMs: number = Date.now()
  ): { ok: true; config: AdPopupConfig } | { ok: false; error: string } {
    if (
      input.scriptSnippet !== undefined &&
      typeof input.scriptSnippet !== 'string'
    ) {
      return { ok: false, error: 'Mã script quảng cáo popup không hợp lệ.' };
    }
    if (
      input.bannerScriptSnippet !== undefined &&
      typeof input.bannerScriptSnippet !== 'string'
    ) {
      return { ok: false, error: 'Mã script quảng cáo banner không hợp lệ.' };
    }

    const nextScript =
      typeof input.scriptSnippet === 'string'
        ? input.scriptSnippet.trim()
        : this.config.scriptSnippet;

    if (nextScript.length > MAX_AD_SCRIPT_LENGTH) {
      return {
        ok: false,
        error: `Mã script popup vượt quá giới hạn ${MAX_AD_SCRIPT_LENGTH.toLocaleString('vi-VN')} ký tự.`,
      };
    }

    const nextBannerScript =
      typeof input.bannerScriptSnippet === 'string'
        ? input.bannerScriptSnippet.trim()
        : this.config.bannerScriptSnippet;

    if (nextBannerScript.length > MAX_AD_SCRIPT_LENGTH) {
      return {
        ok: false,
        error: `Mã script banner vượt quá giới hạn ${MAX_AD_SCRIPT_LENGTH.toLocaleString('vi-VN')} ký tự.`,
      };
    }

    const nextEnabled =
      typeof input.enabled === 'boolean' ? input.enabled : this.config.enabled;

    const nextBannerEnabled =
      typeof input.bannerEnabled === 'boolean'
        ? input.bannerEnabled
        : this.config.bannerEnabled;

    const nextMonetagInPagePushEnabled =
      typeof input.monetagInPagePushEnabled === 'boolean'
        ? input.monetagInPagePushEnabled
        : this.config.monetagInPagePushEnabled;

    const nextMonetagVignetteEnabled =
      typeof input.monetagVignetteEnabled === 'boolean'
        ? input.monetagVignetteEnabled
        : this.config.monetagVignetteEnabled;

    const nextMonetagPushNotificationsEnabled =
      typeof input.monetagPushNotificationsEnabled === 'boolean'
        ? input.monetagPushNotificationsEnabled
        : this.config.monetagPushNotificationsEnabled;

    const nextAutoClose =
      input.autoCloseSeconds !== undefined
        ? normalizeAutoCloseSeconds(input.autoCloseSeconds)
        : this.config.autoCloseSeconds;

    const nextCustomHeadAdsEnabled =
      typeof input.customHeadAdsEnabled === 'boolean'
        ? input.customHeadAdsEnabled
        : this.config.customHeadAdsEnabled;
    let nextCustomHeadAdsCode = this.config.customHeadAdsCode;
    if (input.customHeadAdsCode !== undefined) {
      if (typeof input.customHeadAdsCode !== 'string') {
        return { ok: false, error: 'Mã quảng cáo <head> không hợp lệ.' };
      }
      if (input.customHeadAdsCode.length > MAX_CUSTOM_ADS_LENGTH) {
        return { ok: false, error: `Mã quảng cáo <head> quá dài (tối đa ${MAX_CUSTOM_ADS_LENGTH} ký tự).` };
      }
      nextCustomHeadAdsCode = input.customHeadAdsCode.trim();
    }

    const nextCustomBodyAdsEnabled =
      typeof input.customBodyAdsEnabled === 'boolean'
        ? input.customBodyAdsEnabled
        : this.config.customBodyAdsEnabled;
    let nextCustomBodyAdsCode = this.config.customBodyAdsCode;
    if (input.customBodyAdsCode !== undefined) {
      if (typeof input.customBodyAdsCode !== 'string') {
        return { ok: false, error: 'Mã quảng cáo <body> không hợp lệ.' };
      }
      if (input.customBodyAdsCode.length > MAX_CUSTOM_ADS_LENGTH) {
        return { ok: false, error: `Mã quảng cáo <body> quá dài (tối đa ${MAX_CUSTOM_ADS_LENGTH} ký tự).` };
      }
      nextCustomBodyAdsCode = input.customBodyAdsCode.trim();
    }

    this.config = {
      enabled: nextEnabled,
      autoCloseSeconds: nextAutoClose,
      scriptSnippet: nextScript,
      bannerEnabled: nextBannerEnabled,
      bannerScriptSnippet: nextBannerScript,
      monetagInPagePushEnabled: nextMonetagInPagePushEnabled,
      monetagVignetteEnabled: nextMonetagVignetteEnabled,
      monetagPushNotificationsEnabled: nextMonetagPushNotificationsEnabled,
      customHeadAdsEnabled: nextCustomHeadAdsEnabled,
      customHeadAdsCode: nextCustomHeadAdsCode,
      customBodyAdsEnabled: nextCustomBodyAdsEnabled,
      customBodyAdsCode: nextCustomBodyAdsCode,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    this.persistToDisk();

    return { ok: true, config: this.getConfig() };
  }
}
