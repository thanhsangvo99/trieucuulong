export const MONETAG_INPAGE_PUSH_SNIPPET =
  "<script>(function(s){s.dataset.zone='12517131',s.src='https://nap5k.com/tag.min.js'})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))</script>";

export const MONETAG_VIGNETTE_SNIPPET =
  "<script>(function(s){s.dataset.zone='12517132',s.src='https://n6wxm.com/vignette.min.js'})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))</script>";

export const MONETAG_PUSH_NOTIFICATIONS_SNIPPET =
  '<script src="https://5gvci.com/act/files/tag.min.js?z=12516975" data-cfasync="false" async></script>';

export const MONETAG_PUSH_SW_SNIPPET = [
  'self.options = {',
  '    "domain": "3nbf4.com",',
  '    "zoneId": 12516975',
  '}',
  'self.lary = ""',
  'try {',
  "    importScripts('https://3nbf4.com/act/files/service-worker.min.js?r=sw')",
  '} catch (_e) {}',
].join('\n');

export function shouldInjectMonetagOnPath(pathname: string): boolean {
  const normalized = (pathname || '/').replace(/\/+$/, '') || '/';
  if (
    normalized === '/admin' ||
    normalized.startsWith('/admin/') ||
    normalized === '/cai-dat' ||
    normalized.startsWith('/cai-dat/') ||
    normalized.startsWith('/api/')
  ) {
    return false;
  }
  return true;
}

export function buildMonetagHeadSnippets(opts: {
  inPagePushEnabled: boolean;
  vignetteEnabled: boolean;
  pushNotificationsEnabled?: boolean;
}): string {
  const parts: string[] = [];
  if (opts.inPagePushEnabled) {
    parts.push(MONETAG_INPAGE_PUSH_SNIPPET);
  }
  if (opts.vignetteEnabled) {
    parts.push(MONETAG_VIGNETTE_SNIPPET);
  }
  if (opts.pushNotificationsEnabled) {
    parts.push(MONETAG_PUSH_NOTIFICATIONS_SNIPPET);
  }
  return parts.join('\n    ');
}

export function injectMonetagScriptsIntoHtml(
  html: string,
  opts: {
    pathname: string;
    inPagePushEnabled: boolean;
    vignetteEnabled: boolean;
    pushNotificationsEnabled?: boolean;
    customHeadAdsEnabled?: boolean;
    customHeadAdsCode?: string;
    customBodyAdsEnabled?: boolean;
    customBodyAdsCode?: string;
  }
): string {
  if (!shouldInjectMonetagOnPath(opts.pathname)) {
    return html;
  }

  let out = html;

  const headParts: string[] = [];
  const monetagSnippets = buildMonetagHeadSnippets({
    inPagePushEnabled: opts.inPagePushEnabled,
    vignetteEnabled: opts.vignetteEnabled,
    pushNotificationsEnabled: opts.pushNotificationsEnabled,
  });
  if (monetagSnippets) {
    headParts.push(monetagSnippets);
  }
  const customHead =
    opts.customHeadAdsEnabled && typeof opts.customHeadAdsCode === 'string'
      ? opts.customHeadAdsCode.trim()
      : '';
  if (customHead) {
    headParts.push(`<!-- Custom Head Ads -->\n    ${customHead}\n    <!-- /Custom Head Ads -->`);
  }

  if (headParts.length > 0) {
    const headOpenMatch = out.match(/<head\b[^>]*>/i);
    if (headOpenMatch && headOpenMatch.index !== undefined) {
      const insertPos = headOpenMatch.index + headOpenMatch[0].length;
      out = `${out.slice(0, insertPos)}\n    ${headParts.join('\n    ')}${out.slice(insertPos)}`;
    }
  }

  const customBody =
    opts.customBodyAdsEnabled && typeof opts.customBodyAdsCode === 'string'
      ? opts.customBodyAdsCode.trim()
      : '';
  if (customBody) {
    const bodyCloseMatch = out.match(/<\/body>/i);
    if (bodyCloseMatch && bodyCloseMatch.index !== undefined) {
      const insertPos = bodyCloseMatch.index;
      out = `${out.slice(0, insertPos)}\n    <!-- Custom Body Ads -->\n    ${customBody}\n    <!-- /Custom Body Ads -->\n  ${out.slice(insertPos)}`;
    }
  }

  return out;
}

export function buildUnifiedServiceWorkerJs(
  baseSwContent: string,
  pushNotificationsEnabled: boolean
): string {
  const trimmedBase = (baseSwContent || '').trim();
  if (!pushNotificationsEnabled) {
    return trimmedBase || '// Triều Cửu Long Service Worker\n';
  }
  if (!trimmedBase) {
    return `${MONETAG_PUSH_SW_SNIPPET}\n`;
  }
  return `${MONETAG_PUSH_SW_SNIPPET}\n\n${trimmedBase}\n`;
}

export interface ParsedFirestoreAdFlags {
  monetagInPagePushEnabled: boolean;
  monetagVignetteEnabled: boolean;
  monetagPushNotificationsEnabled: boolean;
  updatedAtIso: string | null;
}

export function parseFirestoreAdSettingsRestDoc(
  docJson: unknown
): ParsedFirestoreAdFlags | null {
  if (!docJson || typeof docJson !== 'object') return null;
  const fields = (docJson as { fields?: Record<string, Record<string, unknown>> }).fields;
  if (!fields || typeof fields !== 'object') return null;

  const inPageVal = fields.monetagInPagePushEnabled?.booleanValue;
  const vignetteVal = fields.monetagVignetteEnabled?.booleanValue;
  const pushVal = fields.monetagPushNotificationsEnabled?.booleanValue;
  const updatedVal = fields.updatedAt?.timestampValue;

  return {
    monetagInPagePushEnabled: typeof inPageVal === 'boolean' ? inPageVal : true,
    monetagVignetteEnabled: typeof vignetteVal === 'boolean' ? vignetteVal : true,
    monetagPushNotificationsEnabled: typeof pushVal === 'boolean' ? pushVal : true,
    updatedAtIso: typeof updatedVal === 'string' ? updatedVal : null,
  };
}
