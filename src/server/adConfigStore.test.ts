import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AdConfigStore,
  buildAdIframeSrcDoc,
  DEFAULT_AUTO_CLOSE_SECONDS,
  MAX_AD_SCRIPT_LENGTH,
} from './adConfigStore';

test('AdConfigStore defaults to disabled popup/banner and enabled Monetag formats', () => {
  const store = new AdConfigStore(null);
  const cfg = store.getConfig();
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.autoCloseSeconds, DEFAULT_AUTO_CLOSE_SECONDS);
  assert.equal(cfg.scriptSnippet, '');
  assert.equal(cfg.monetagInPagePushEnabled, true);
  assert.equal(cfg.monetagVignetteEnabled, true);
});

test('AdConfigStore validates, updates, clamps seconds, and persists to disk', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcl-ad-'));
  const filePath = path.join(tmpDir, 'ad-config.json');

  try {
    const store1 = new AdConfigStore(filePath);
    const tooLong = store1.updateConfig({
      enabled: true,
      scriptSnippet: 'a'.repeat(MAX_AD_SCRIPT_LENGTH + 1),
    });
    assert.equal(tooLong.ok, false);

    const updated = store1.updateConfig({
      enabled: true,
      autoCloseSeconds: 10,
      scriptSnippet: '<script src="https://example-ad.test/ad.js"></script>',
      monetagInPagePushEnabled: false,
      monetagVignetteEnabled: true,
    });
    assert.equal(updated.ok, true);
    if (updated.ok) {
      assert.equal(updated.config.autoCloseSeconds, 10);
      assert.equal(updated.config.monetagInPagePushEnabled, false);
      assert.equal(updated.config.monetagVignetteEnabled, true);
    }

    const clampedHigh = store1.updateConfig({ autoCloseSeconds: 999 });
    assert.equal(clampedHigh.ok, true);
    if (clampedHigh.ok) assert.equal(clampedHigh.config.autoCloseSeconds, 120);

    const clampedLow = store1.updateConfig({ autoCloseSeconds: 0 });
    assert.equal(clampedLow.ok, true);
    if (clampedLow.ok) assert.equal(clampedLow.config.autoCloseSeconds, 1);

    const emptyFallback = store1.updateConfig({ autoCloseSeconds: '' });
    assert.equal(emptyFallback.ok, true);
    if (emptyFallback.ok) assert.equal(emptyFallback.config.autoCloseSeconds, 5);

    const savedCustom = store1.updateConfig({
      autoCloseSeconds: 15,
      monetagVignetteEnabled: false,
    });
    assert.equal(savedCustom.ok, true);

    const store2 = new AdConfigStore(filePath);
    const reloaded = store2.getConfig();
    assert.equal(reloaded.enabled, true);
    assert.equal(reloaded.autoCloseSeconds, 15);
    assert.equal(reloaded.monetagInPagePushEnabled, false);
    assert.equal(reloaded.monetagVignetteEnabled, false);
    assert.equal(
      reloaded.scriptSnippet,
      '<script src="https://example-ad.test/ad.js"></script>'
    );
    assert.ok(reloaded.updatedAtIso);

    // Legacy config file without Monetag keys defaults both to true
    fs.writeFileSync(
      filePath,
      JSON.stringify({ enabled: false, autoCloseSeconds: 5, scriptSnippet: '' }),
      'utf8'
    );
    const legacyStore = new AdConfigStore(filePath);
    assert.equal(legacyStore.getConfig().monetagInPagePushEnabled, true);
    assert.equal(legacyStore.getConfig().monetagVignetteEnabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildAdIframeSrcDoc wraps ad network script inside isolated HTML document', () => {
  const html = buildAdIframeSrcDoc('<script>console.log("ad")</script>');
  assert.ok(html.includes('<!doctype html>'));
  assert.ok(html.includes('<div id="ad-slot"><script>console.log("ad")</script></div>'));
});
