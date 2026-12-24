import { useCallback, useEffect, useState } from 'react';
import {
  detectMobilePlatform,
  isSamsungInternetBrowser,
  type MobilePlatform,
} from '../utils/installGuide';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [platform, setPlatform] = useState<MobilePlatform>('android');
  const [isSamsungBrowser, setIsSamsungBrowser] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent;
    const samsung = isSamsungInternetBrowser(ua);
    setPlatform(detectMobilePlatform(ua));
    setIsSamsungBrowser(samsung);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (samsung) {
        setDeferredPrompt(null);
        return;
      }
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt || isSamsungBrowser) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt, isSamsungBrowser]);

  return {
    isInstallable: Boolean(deferredPrompt) && !isSamsungBrowser,
    isInstalled,
    isIOS: platform === 'ios',
    isSamsungBrowser,
    platform,
    install,
  };
}
