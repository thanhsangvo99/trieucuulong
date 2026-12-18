import React, { useEffect } from 'react';
import { MONETAG_SLOTS, type MonetagSlotKey } from '../utils/monetagAds';

interface MonetagScriptsProps {
  inPagePushEnabled: boolean | null;
  vignetteEnabled: boolean | null;
  pushNotificationsEnabled: boolean | null;
}

function findSlotScripts(slotKey: MonetagSlotKey): HTMLScriptElement[] {
  const spec = MONETAG_SLOTS[slotKey];
  const matches = new Set<HTMLScriptElement>();
  document
    .querySelectorAll<HTMLScriptElement>(
      `script[data-monetag-slot="${slotKey}"], script[data-zone="${spec.zone}"]`
    )
    .forEach((node) => matches.add(node));
  document.querySelectorAll<HTMLScriptElement>('script[src]').forEach((node) => {
    if (node.src === spec.src || node.getAttribute('src') === spec.src) {
      matches.add(node);
    }
  });
  return Array.from(matches);
}

function removeMonetagScript(slotKey: MonetagSlotKey): void {
  findSlotScripts(slotKey).forEach((node) => node.remove());
}

function ensureMonetagScript(slotKey: MonetagSlotKey): void {
  const spec = MONETAG_SLOTS[slotKey];
  const existing = findSlotScripts(slotKey);
  const validExisting = existing.find(
    (node) => node.src === spec.src || node.getAttribute('src') === spec.src
  );
  if (validExisting) {
    if (!validExisting.dataset.monetagSlot) {
      validExisting.dataset.monetagSlot = slotKey;
    }
    return;
  }
  existing.forEach((node) => node.remove());

  const target = spec.usesCfAsync
    ? document.head || document.documentElement
    : [document.documentElement, document.body].filter(Boolean).pop();
  if (!target) return;

  const script = document.createElement('script');
  script.dataset.monetagSlot = slotKey;
  if (spec.usesCfAsync) {
    script.setAttribute('data-cfasync', 'false');
  } else {
    script.dataset.zone = spec.zone;
  }
  script.async = true;
  script.src = spec.src;
  target.appendChild(script);
}

/**
 * Keeps Monetag scripts synced on public SPA transitions without duplicating
 * scripts already injected into <head> by server.ts, and cleans them up when
 * unmounting (e.g. navigating to /admin).
 */
export const MonetagScripts: React.FC<MonetagScriptsProps> = ({
  inPagePushEnabled,
  vignetteEnabled,
  pushNotificationsEnabled,
}) => {
  useEffect(() => {
    if (inPagePushEnabled === null) return;
    if (inPagePushEnabled) {
      ensureMonetagScript('inpage-push');
    } else {
      removeMonetagScript('inpage-push');
    }
  }, [inPagePushEnabled]);

  useEffect(() => {
    if (vignetteEnabled === null) return;
    if (vignetteEnabled) {
      ensureMonetagScript('vignette');
    } else {
      removeMonetagScript('vignette');
    }
  }, [vignetteEnabled]);

  useEffect(() => {
    if (pushNotificationsEnabled === null) return;
    if (pushNotificationsEnabled) {
      ensureMonetagScript('push-notifications');
    } else {
      removeMonetagScript('push-notifications');
    }
  }, [pushNotificationsEnabled]);

  useEffect(() => {
    return () => {
      removeMonetagScript('inpage-push');
      removeMonetagScript('vignette');
      removeMonetagScript('push-notifications');
    };
  }, []);

  return null;
};
