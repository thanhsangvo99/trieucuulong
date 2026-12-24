import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, CloudDownload, GitBranch, Loader2, Lock, LogOut, RefreshCw, RotateCw, Search, Terminal } from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { DeviceType, TrafficSummaryResponse } from '../server/trafficStore';
import type { AdPopupConfig } from '../server/adConfigStore';
import type { HotUpdatePhase, HotUpdateStatusResponse } from '../server/hotUpdater';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  signInAdminWithGoogle,
  signOutFirebase,
} from '../firebase';
import {
  fetchAdSettingsFromFirestore,
  saveAdSettingsToFirestore,
} from '../utils/firestoreService';
import { MONETAG_SLOTS } from '../utils/monetagAds';

interface AdminDashboardProps {
  onBackToMain: () => void;
}

type ChartRange = '7d' | '24h';
type DeviceFilter = 'all' | DeviceType;

const DEVICE_LABELS: Record<DeviceType, string> = {
  mobile: 'Điện thoại',
  desktop: 'Máy tính',
  tablet: 'Máy tính bảng',
};

const MIN_AD_AUTO_CLOSE_SECONDS = 1;
const MAX_AD_AUTO_CLOSE_SECONDS = 120;
const DEFAULT_AD_AUTO_CLOSE_SECONDS = 5;

function parseAutoCloseSeconds(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_AD_AUTO_CLOSE_SECONDS;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return DEFAULT_AD_AUTO_CLOSE_SECONDS;
  return Math.min(MAX_AD_AUTO_CLOSE_SECONDS, Math.max(MIN_AD_AUTO_CLOSE_SECONDS, Math.round(n)));
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onBackToMain }) => {
  const [token, setToken] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<string>('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [stats, setStats] = useState<TrafficSummaryResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<ChartRange>('7d');
  const [ipSearch, setIpSearch] = useState('');
  const [deviceFilter, setDeviceFilter] = useState<DeviceFilter>('all');

  const [adEnabled, setAdEnabled] = useState(false);
  const [adAutoCloseSecondsInput, setAdAutoCloseSecondsInput] = useState(
    String(DEFAULT_AD_AUTO_CLOSE_SECONDS)
  );
  const [adScript, setAdScript] = useState('');
  const [bannerEnabled, setBannerEnabled] = useState(false);
  const [bannerScript, setBannerScript] = useState('');
  const [monetagInPagePushEnabled, setMonetagInPagePushEnabled] = useState(true);
  const [monetagVignetteEnabled, setMonetagVignetteEnabled] = useState(true);
  const [monetagPushNotificationsEnabled, setMonetagPushNotificationsEnabled] = useState(true);
  const [customHeadAdsEnabled, setCustomHeadAdsEnabled] = useState(false);
  const [customHeadAdsCode, setCustomHeadAdsCode] = useState('');
  const [customBodyAdsEnabled, setCustomBodyAdsEnabled] = useState(false);
  const [customBodyAdsCode, setCustomBodyAdsCode] = useState('');
  const [adUpdatedAt, setAdUpdatedAt] = useState<string | null>(null);
  const [adLoading, setAdLoading] = useState(false);
  const [adSaving, setAdSaving] = useState(false);
  const [adMessage, setAdMessage] = useState<string | null>(null);
  const [adError, setAdError] = useState<string | null>(null);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [cloudConnecting, setCloudConnecting] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);

  // Hot-Update từ GitHub
  const [updateStatus, setUpdateStatus] = useState<HotUpdateStatusResponse | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [startingUpdate, setStartingUpdate] = useState(false);
  const [updateForceSync, setUpdateForceSync] = useState(false);
  const [updateForceRestart, setUpdateForceRestart] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [showUpdateLogs, setShowUpdateLogs] = useState(false);
  const [waitingReconnectPid, setWaitingReconnectPid] = useState<number | null>(null);
  const [updateReadyReload, setUpdateReadyReload] = useState(false);

  const HOT_UPDATE_PHASE_LABELS: Record<HotUpdatePhase, string> = {
    idle: 'Sẵn sàng',
    fetching: 'Đang tải thông tin GitHub...',
    pulling: 'Đang kéo mã nguồn mới...',
    installing: 'Đang cài đặt thư viện npm...',
    building: 'Đang build giao diện Vite...',
    restarting: 'Đang khởi động lại server (~3 giây)...',
    done: 'Cập nhật hoàn tất',
    error: 'Có lỗi xảy ra',
  };

  const isCloudAdmin = Boolean(
    firebaseAuthReady &&
      firebaseUser &&
      firebaseUser.emailVerified &&
      firebaseUser.email === ADMIN_BOOTSTRAP_EMAIL
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setFirebaseAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const filteredIpStats = useMemo(() => {
    const list = stats?.ipStats ?? [];
    const q = ipSearch.trim().toLowerCase();
    return list.filter((row) => {
      if (deviceFilter !== 'all' && !row.deviceTypes.includes(deviceFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        row.ipAddress.toLowerCase().includes(q) ||
        row.lastStationName.toLowerCase().includes(q)
      );
    });
  }, [stats?.ipStats, ipSearch, deviceFilter]);

  const fetchStats = useCallback(
    async (authToken: string, preferCloud: boolean = isCloudAdmin) => {
      setLoadingStats(true);
      setStatsError(null);
      try {
        const res = await fetch('/api/admin/stats', {
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        });
        if (res.status === 401) {
          setToken(null);
          setStats(null);
          setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as TrafficSummaryResponse;
        setStats(data);
      } catch {
        setStatsError('Không thể tải dữ liệu truy cập lúc này. Vui lòng thử lại.');
      } finally {
        setLoadingStats(false);
      }
    },
    [isCloudAdmin]
  );

  const fetchUpdateStatus = useCallback(
    async (authToken: string, checkRemote: boolean = false) => {
      if (checkRemote) {
        setCheckingUpdate(true);
        setUpdateError(null);
      }
      try {
        const res = await fetch(
          `/api/admin/update/status${checkRemote ? '?check=1' : ''}`,
          {
            headers: { Authorization: `Bearer ${authToken}` },
          }
        );
        if (res.status === 401) return;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as HotUpdateStatusResponse;
        setUpdateStatus(data);
        if (data.phase === 'restarting' && !waitingReconnectPid) {
          setWaitingReconnectPid(data.serverPid);
        }
        if (data.phase === 'done' && data.lastUpdatedSha) {
          setUpdateReadyReload(true);
          setUpdateNotice(`Hot-Update hoàn tất lên bản ${data.lastUpdatedSha}.`);
        }
        if (data.phase === 'error' && data.error) {
          setUpdateError(data.error);
        }
      } catch (err) {
        if (checkRemote) {
          setUpdateError(err instanceof Error ? err.message : 'Không thể kiểm tra GitHub.');
        }
      } finally {
        if (checkRemote) setCheckingUpdate(false);
      }
    },
    [waitingReconnectPid]
  );

  const handleRunHotUpdate = useCallback(async () => {
    if (!token || startingUpdate || updateStatus?.updating) return;
    setStartingUpdate(true);
    setUpdateError(null);
    setUpdateNotice(null);
    setUpdateReadyReload(false);
    setShowUpdateLogs(true);
    try {
      const res = await fetch('/api/admin/update/run', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          forceSync: updateForceSync,
          forceRestart: updateForceRestart,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setUpdateNotice('Đang chạy Hot-Update từ GitHub...');
      await fetchUpdateStatus(token, false);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Không thể bắt đầu Hot-Update.');
    } finally {
      setStartingUpdate(false);
    }
  }, [token, startingUpdate, updateStatus?.updating, updateForceSync, updateForceRestart, fetchUpdateStatus]);

  useEffect(() => {
    if (token) {
      void fetchUpdateStatus(token, false);
    }
  }, [token, fetchUpdateStatus]);

  // Poll trạng thái mỗi 1.5s trong lúc đang cập nhật
  useEffect(() => {
    if (!token || !updateStatus?.updating) return;
    const id = window.setInterval(() => {
      void fetchUpdateStatus(token, false);
    }, 1500);
    return () => window.clearInterval(id);
  }, [token, updateStatus?.updating, fetchUpdateStatus]);

  // Chờ server Watchdog khởi động lại sau khi cập nhật backend
  useEffect(() => {
    if (!waitingReconnectPid) return;
    let cancelled = false;
    const id = window.setInterval(async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; pid?: number };
        if (!cancelled && data.ok && data.pid && data.pid !== waitingReconnectPid) {
          setWaitingReconnectPid(null);
          setUpdateReadyReload(true);
          setUpdateNotice(
            `Server đã khởi động lại thành công (PID #${data.pid}). Bấm "Tải lại trang" để dùng giao diện mới!`
          );
          if (token) void fetchUpdateStatus(token, false);
        }
      } catch {
        // Server đang khởi động lại, tiếp tục chờ
      }
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [waitingReconnectPid, token, fetchUpdateStatus]);

  const fetchAdConfig = useCallback(
    async (authToken: string, preferCloud: boolean = isCloudAdmin) => {
      setAdLoading(true);
      setAdError(null);
      try {
        if (preferCloud) {
          const cloudAd = await fetchAdSettingsFromFirestore();
          if (cloudAd) {
            setAdEnabled(cloudAd.popupEnabled);
            setAdAutoCloseSecondsInput(String(cloudAd.popupAutoCloseSeconds));
            setAdScript(cloudAd.popupScriptSnippet);
            setBannerEnabled(cloudAd.bannerEnabled);
            setBannerScript(cloudAd.bannerScriptSnippet);
            setMonetagInPagePushEnabled(cloudAd.monetagInPagePushEnabled);
            setMonetagVignetteEnabled(cloudAd.monetagVignetteEnabled);
            setMonetagPushNotificationsEnabled(cloudAd.monetagPushNotificationsEnabled);
            setAdUpdatedAt(cloudAd.updatedAtIso);
            try {
              const localRes = await fetch('/api/admin/ad-config', {
                headers: { Authorization: `Bearer ${authToken}` },
              });
              if (localRes.ok) {
                const localData = (await localRes.json()) as AdPopupConfig;
                setCustomHeadAdsEnabled(Boolean(localData.customHeadAdsEnabled));
                setCustomHeadAdsCode(
                  typeof localData.customHeadAdsCode === 'string' ? localData.customHeadAdsCode : ''
                );
                setCustomBodyAdsEnabled(Boolean(localData.customBodyAdsEnabled));
                setCustomBodyAdsCode(
                  typeof localData.customBodyAdsCode === 'string' ? localData.customBodyAdsCode : ''
                );
              }
            } catch {
              // Keep existing local state
            }
            return;
          }
        }
        const res = await fetch('/api/admin/ad-config', {
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        });
        if (res.status === 401) {
          setToken(null);
          setStats(null);
          setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as AdPopupConfig;
        setAdEnabled(Boolean(data.enabled));
        setAdAutoCloseSecondsInput(
          String(
            typeof data.autoCloseSeconds === 'number'
              ? data.autoCloseSeconds
              : DEFAULT_AD_AUTO_CLOSE_SECONDS
          )
        );
        setAdScript(typeof data.scriptSnippet === 'string' ? data.scriptSnippet : '');
        setBannerEnabled(Boolean(data.bannerEnabled));
        setBannerScript(
          typeof data.bannerScriptSnippet === 'string' ? data.bannerScriptSnippet : ''
        );
        setMonetagInPagePushEnabled(
          typeof data.monetagInPagePushEnabled === 'boolean'
            ? data.monetagInPagePushEnabled
            : true
        );
        setMonetagVignetteEnabled(
          typeof data.monetagVignetteEnabled === 'boolean'
            ? data.monetagVignetteEnabled
            : true
        );
        setMonetagPushNotificationsEnabled(
          typeof data.monetagPushNotificationsEnabled === 'boolean'
            ? data.monetagPushNotificationsEnabled
            : true
        );
        setCustomHeadAdsEnabled(Boolean(data.customHeadAdsEnabled));
        setCustomHeadAdsCode(
          typeof data.customHeadAdsCode === 'string' ? data.customHeadAdsCode : ''
        );
        setCustomBodyAdsEnabled(Boolean(data.customBodyAdsEnabled));
        setCustomBodyAdsCode(
          typeof data.customBodyAdsCode === 'string' ? data.customBodyAdsCode : ''
        );
        setAdUpdatedAt(data.updatedAtIso || null);
      } catch {
        setAdError('Không thể tải cấu hình quảng cáo lúc này.');
      } finally {
        setAdLoading(false);
      }
    },
    [isCloudAdmin]
  );

  const persistAdConfig = useCallback(
    async (
      next: {
        popupEnabled: boolean;
        popupAutoCloseSeconds: number;
        popupScriptSnippet: string;
        bannerEnabled: boolean;
        bannerScriptSnippet: string;
        monetagInPagePushEnabled: boolean;
        monetagVignetteEnabled: boolean;
        monetagPushNotificationsEnabled: boolean;
        customHeadAdsEnabled?: boolean;
        customHeadAdsCode?: string;
        customBodyAdsEnabled?: boolean;
        customBodyAdsCode?: string;
      },
      successText: string
    ) => {
      if (!token) return;
      setAdSaving(true);
      setAdError(null);
      setAdMessage(null);
      try {
        const res = await fetch('/api/admin/ad-config', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            enabled: next.popupEnabled,
            autoCloseSeconds: next.popupAutoCloseSeconds,
            scriptSnippet: next.popupScriptSnippet,
            bannerEnabled: next.bannerEnabled,
            bannerScriptSnippet: next.bannerScriptSnippet,
            monetagInPagePushEnabled: next.monetagInPagePushEnabled,
            monetagVignetteEnabled: next.monetagVignetteEnabled,
            monetagPushNotificationsEnabled: next.monetagPushNotificationsEnabled,
            customHeadAdsEnabled:
              next.customHeadAdsEnabled !== undefined
                ? next.customHeadAdsEnabled
                : customHeadAdsEnabled,
            customHeadAdsCode:
              next.customHeadAdsCode !== undefined ? next.customHeadAdsCode : customHeadAdsCode,
            customBodyAdsEnabled:
              next.customBodyAdsEnabled !== undefined
                ? next.customBodyAdsEnabled
                : customBodyAdsEnabled,
            customBodyAdsCode:
              next.customBodyAdsCode !== undefined ? next.customBodyAdsCode : customBodyAdsCode,
          }),
        });
        if (res.status === 401) {
          setToken(null);
          setStats(null);
          setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          return;
        }
        const payload = (await res.json()) as AdPopupConfig & { error?: string };
        if (!res.ok) {
          setAdError(payload.error || 'Không thể lưu cấu hình quảng cáo.');
          return;
        }

        let updatedIso = payload.updatedAtIso || null;
        if (isCloudAdmin) {
          const savedCloud = await saveAdSettingsToFirestore({
            popupEnabled: payload.enabled,
            popupAutoCloseSeconds: payload.autoCloseSeconds,
            popupScriptSnippet: payload.scriptSnippet,
            bannerEnabled: payload.bannerEnabled,
            bannerScriptSnippet: payload.bannerScriptSnippet,
            monetagInPagePushEnabled: payload.monetagInPagePushEnabled,
            monetagVignetteEnabled: payload.monetagVignetteEnabled,
            monetagPushNotificationsEnabled: payload.monetagPushNotificationsEnabled,
          });
          updatedIso = savedCloud.updatedAtIso || updatedIso;
        }

        setAdEnabled(Boolean(payload.enabled));
        setAdAutoCloseSecondsInput(String(payload.autoCloseSeconds));
        setAdScript(typeof payload.scriptSnippet === 'string' ? payload.scriptSnippet : '');
        setBannerEnabled(Boolean(payload.bannerEnabled));
        setBannerScript(
          typeof payload.bannerScriptSnippet === 'string' ? payload.bannerScriptSnippet : ''
        );
        setMonetagInPagePushEnabled(
          typeof payload.monetagInPagePushEnabled === 'boolean'
            ? payload.monetagInPagePushEnabled
            : true
        );
        setMonetagVignetteEnabled(
          typeof payload.monetagVignetteEnabled === 'boolean'
            ? payload.monetagVignetteEnabled
            : true
        );
        setMonetagPushNotificationsEnabled(
          typeof payload.monetagPushNotificationsEnabled === 'boolean'
            ? payload.monetagPushNotificationsEnabled
            : true
        );
        setCustomHeadAdsEnabled(Boolean(payload.customHeadAdsEnabled));
        setCustomHeadAdsCode(
          typeof payload.customHeadAdsCode === 'string' ? payload.customHeadAdsCode : ''
        );
        setCustomBodyAdsEnabled(Boolean(payload.customBodyAdsEnabled));
        setCustomBodyAdsCode(
          typeof payload.customBodyAdsCode === 'string' ? payload.customBodyAdsCode : ''
        );
        setAdUpdatedAt(updatedIso);
        setAdMessage(
          isCloudAdmin ? `${successText} (Đã đồng bộ Cloud Firestore)` : successText
        );
      } catch {
        setAdError('Không thể kết nối máy chủ để lưu quảng cáo. Vui lòng thử lại.');
      } finally {
        setAdSaving(false);
      }
    },
    [token, isCloudAdmin, customHeadAdsEnabled, customHeadAdsCode, customBodyAdsEnabled, customBodyAdsCode]
  );

  const handleToggleAdEnabled = () => {
    const nextEnabled = !adEnabled;
    const resolvedSeconds = parseAutoCloseSeconds(adAutoCloseSecondsInput);
    setAdEnabled(nextEnabled);
    setAdAutoCloseSecondsInput(String(resolvedSeconds));
    void persistAdConfig(
      {
        popupEnabled: nextEnabled,
        popupAutoCloseSeconds: resolvedSeconds,
        popupScriptSnippet: adScript,
        bannerEnabled,
        bannerScriptSnippet: bannerScript,
        monetagInPagePushEnabled,
        monetagVignetteEnabled,
        monetagPushNotificationsEnabled,
      },
      nextEnabled ? 'Đã bật quảng cáo popup trên trang chính.' : 'Đã tắt quảng cáo popup.'
    );
  };

  const handleToggleBannerEnabled = () => {
    const nextBannerEnabled = !bannerEnabled;
    const resolvedSeconds = parseAutoCloseSeconds(adAutoCloseSecondsInput);
    setBannerEnabled(nextBannerEnabled);
    setAdAutoCloseSecondsInput(String(resolvedSeconds));
    void persistAdConfig(
      {
        popupEnabled: adEnabled,
        popupAutoCloseSeconds: resolvedSeconds,
        popupScriptSnippet: adScript,
        bannerEnabled: nextBannerEnabled,
        bannerScriptSnippet: bannerScript,
        monetagInPagePushEnabled,
        monetagVignetteEnabled,
        monetagPushNotificationsEnabled,
      },
      nextBannerEnabled
        ? 'Đã bật banner cố định bên dưới biểu đồ.'
        : 'Đã tắt banner cố định bên dưới biểu đồ.'
    );
  };

  const handleToggleMonetagInPagePush = () => {
    const nextEnabled = !monetagInPagePushEnabled;
    const resolvedSeconds = parseAutoCloseSeconds(adAutoCloseSecondsInput);
    setMonetagInPagePushEnabled(nextEnabled);
    setAdAutoCloseSecondsInput(String(resolvedSeconds));
    void persistAdConfig(
      {
        popupEnabled: adEnabled,
        popupAutoCloseSeconds: resolvedSeconds,
        popupScriptSnippet: adScript,
        bannerEnabled,
        bannerScriptSnippet: bannerScript,
        monetagInPagePushEnabled: nextEnabled,
        monetagVignetteEnabled,
        monetagPushNotificationsEnabled,
      },
      nextEnabled
        ? `Đã bật quảng cáo Monetag In-Page Push (Zone ${MONETAG_SLOTS['inpage-push'].zone}).`
        : 'Đã tắt quảng cáo Monetag In-Page Push.'
    );
  };

  const handleToggleMonetagVignette = () => {
    const nextEnabled = !monetagVignetteEnabled;
    const resolvedSeconds = parseAutoCloseSeconds(adAutoCloseSecondsInput);
    setMonetagVignetteEnabled(nextEnabled);
    setAdAutoCloseSecondsInput(String(resolvedSeconds));
    void persistAdConfig(
      {
        popupEnabled: adEnabled,
        popupAutoCloseSeconds: resolvedSeconds,
        popupScriptSnippet: adScript,
        bannerEnabled,
        bannerScriptSnippet: bannerScript,
        monetagInPagePushEnabled,
        monetagVignetteEnabled: nextEnabled,
        monetagPushNotificationsEnabled,
      },
      nextEnabled
        ? `Đã bật quảng cáo Monetag Vignette Banner (Zone ${MONETAG_SLOTS.vignette.zone}).`
        : 'Đã tắt quảng cáo Monetag Vignette Banner.'
    );
  };

  const handleToggleMonetagPushNotifications = () => {
    const nextEnabled = !monetagPushNotificationsEnabled;
    const resolvedSeconds = parseAutoCloseSeconds(adAutoCloseSecondsInput);
    setMonetagPushNotificationsEnabled(nextEnabled);
    setAdAutoCloseSecondsInput(String(resolvedSeconds));
    void persistAdConfig(
      {
        popupEnabled: adEnabled,
        popupAutoCloseSeconds: resolvedSeconds,
        popupScriptSnippet: adScript,
        bannerEnabled,
        bannerScriptSnippet: bannerScript,
        monetagInPagePushEnabled,
        monetagVignetteEnabled,
        monetagPushNotificationsEnabled: nextEnabled,
      },
      nextEnabled
        ? `Đã bật quảng cáo Monetag Push Notifications (Zone ${MONETAG_SLOTS['push-notifications'].zone}).`
        : 'Đã tắt quảng cáo Monetag Push Notifications.'
    );
  };

  const handleSaveAdConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedSeconds = parseAutoCloseSeconds(adAutoCloseSecondsInput);
    setAdAutoCloseSecondsInput(String(resolvedSeconds));
    void persistAdConfig(
      {
        popupEnabled: adEnabled,
        popupAutoCloseSeconds: resolvedSeconds,
        popupScriptSnippet: adScript,
        bannerEnabled,
        bannerScriptSnippet: bannerScript,
        monetagInPagePushEnabled,
        monetagVignetteEnabled,
        monetagPushNotificationsEnabled,
        customHeadAdsEnabled,
        customHeadAdsCode,
        customBodyAdsEnabled,
        customBodyAdsCode,
      },
      'Đã lưu cấu hình quảng cáo thành công.'
    );
  };

  const handleConnectGoogleCloud = async () => {
    setCloudConnecting(true);
    setCloudNotice(null);
    try {
      const cred = await signInAdminWithGoogle();
      if (cred.user.email !== ADMIN_BOOTSTRAP_EMAIL || !cred.user.emailVerified) {
        await signOutFirebase();
        setCloudNotice(
          `Vui lòng đăng nhập đúng tài khoản quản trị ${ADMIN_BOOTSTRAP_EMAIL} để truy cập dữ liệu Cloud Firestore.`
        );
      }
    } catch {
      setCloudNotice('Chưa hoàn tất đăng nhập Google. Bạn có thể thử bấm lại để kết nối Cloud.');
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleDisconnectGoogleCloud = async () => {
    try {
      await signOutFirebase();
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!token || !firebaseAuthReady) return;
    void fetchStats(token, isCloudAdmin);
    void fetchAdConfig(token, isCloudAdmin);
    const timer = window.setInterval(() => {
      void fetchStats(token, false);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [token, firebaseAuthReady, isCloudAdmin, fetchStats, fetchAdConfig]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!username.trim() || !password) {
      setAuthError('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const payload = (await res.json()) as {
        token?: string;
        username?: string;
        error?: string;
      };
      if (!res.ok || !payload.token) {
        setAuthError(payload.error || 'Tên đăng nhập hoặc mật khẩu không đúng.');
        return;
      }
      setToken(payload.token);
      setAdminUser(payload.username || username.trim());
      setPassword('');
    } catch {
      setAuthError('Không thể kết nối máy chủ đăng nhập. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    const currentToken = token;
    setToken(null);
    setStats(null);
    setAdminUser('');
    setAdEnabled(false);
    setAdAutoCloseSecondsInput(String(DEFAULT_AD_AUTO_CLOSE_SECONDS));
    setAdScript('');
    setBannerEnabled(false);
    setBannerScript('');
    setMonetagInPagePushEnabled(true);
    setMonetagVignetteEnabled(true);
    setAdUpdatedAt(null);
    setAdMessage(null);
    setAdError(null);
    if (currentToken) {
      try {
        await fetch('/api/admin/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentToken}` },
        });
      } catch {
        // ignore network error on logout
      }
    }
  };

  if (!token) {
    return (
      <div className="min-h-screen bg-[#F6F8FA] text-[#0F1E2E] flex flex-col">
        <header className="h-[57px] bg-white border-b border-[#DCE4EC] px-4 lg:px-6 flex items-center justify-between">
          <span className="text-base sm:text-lg font-bold tracking-tight text-[#0C2340]">
            Triều Cửu Long · Quản trị
          </span>
          <button
            type="button"
            onClick={onBackToMain}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#0369A1] hover:text-[#0C2340]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Về trang chính
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <section
            aria-label="Đăng nhập trang quản trị"
            className="w-full max-w-md bg-white border border-[#DCE4EC] rounded-xl p-6 sm:p-8 shadow-xs space-y-6"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0369A1]">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Khu vực quản trị
              </div>
              <h1 className="text-xl font-bold text-[#0C2340]">
                Đăng nhập thống kê truy cập
              </h1>
              <p className="text-xs text-slate-500 leading-relaxed">
                Nhập tài khoản quản trị để xem lượng truy cập, khách duy nhất và các trạm được tra cứu nhiều nhất trên Triều Cửu Long.
              </p>
            </div>

            <form onSubmit={handleLogin} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-username"
                  className="block text-xs font-semibold text-[#0C2340]"
                >
                  Tên đăng nhập
                </label>
                <input
                  id="admin-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Nhập tên đăng nhập"
                  className="w-full px-3 py-2.5 text-sm bg-[#F6F8FA] border border-[#DCE4EC] rounded-lg text-[#0F1E2E] focus:outline-none focus:border-[#0369A1] focus:bg-white transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-semibold text-[#0C2340]"
                >
                  Mật khẩu
                </label>
                <input
                  id="admin-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  className="w-full px-3 py-2.5 text-sm bg-[#F6F8FA] border border-[#DCE4EC] rounded-lg text-[#0F1E2E] focus:outline-none focus:border-[#0369A1] focus:bg-white transition-colors"
                />
              </div>

              {authError && (
                <div
                  role="alert"
                  data-testid="admin-login-error"
                  className="text-xs text-[#BE123C] bg-rose-50 border border-rose-200 rounded-lg px-3 py-2.5"
                >
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                data-testid="admin-login-submit"
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0369A1] hover:bg-[#0C2340] rounded-lg transition-colors disabled:opacity-60"
              >
                {submitting ? 'Đang xác thực...' : 'Đăng nhập'}
              </button>
            </form>
          </section>
        </main>
      </div>
    );
  }

  const series =
    chartRange === '7d'
      ? (stats?.last7Days ?? []).map((d) => ({
          key: d.dateStr,
          label: d.label,
          value: d.pageviews,
          subLabel: `${d.uniqueVisitors} khách`,
        }))
      : (stats?.last24Hours ?? []).map((h) => ({
          key: h.hourKey,
          label: h.label,
          value: h.pageviews,
          subLabel: '',
        }));

  const maxSeriesVal = Math.max(1, ...series.map((s) => s.value));
  const totalDevices =
    (stats?.devices.mobile ?? 0) +
    (stats?.devices.desktop ?? 0) +
    (stats?.devices.tablet ?? 0);
  const maxStationViews = Math.max(
    1,
    ...(stats?.topStations ?? []).map((s) => s.views)
  );

  return (
    <div className="min-h-screen bg-[#F6F8FA] text-[#0F1E2E] flex flex-col">
      <header className="sticky top-0 z-30 h-[57px] bg-white border-b border-[#DCE4EC] px-4 lg:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#0C2340] truncate">
            Quản trị · Triều Cửu Long
          </h1>
          <span className="hidden sm:inline text-xs text-slate-500">
            Tài khoản: <strong className="text-[#0C2340]">{adminUser}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void fetchStats(token)}
            disabled={loadingStats}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0C2340] bg-white border border-[#DCE4EC] hover:border-[#0369A1] rounded-lg transition-colors disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Làm mới</span>
          </button>
          <button
            type="button"
            onClick={onBackToMain}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0369A1] bg-[#E0F2FE]/70 hover:bg-[#E0F2FE] rounded-lg transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Trang chính
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            data-testid="admin-logout-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-[#F1F5F9] hover:bg-slate-200 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Đăng xuất</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 py-6 sm:px-6 space-y-6">
        {/* Cloud Firestore Persistence Bar */}
        <section
          aria-label="Đồng bộ cơ sở dữ liệu Cloud Firestore"
          data-testid="admin-cloud-sync-bar"
          className={`rounded-xl border px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isCloudAdmin
              ? 'bg-teal-50/70 border-teal-200'
              : 'bg-sky-50/70 border-[#BAE6FD]'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-[#0C2340]">
              {isCloudAdmin
                ? 'Đã kết nối Cloud Firestore (Lưu vĩnh viễn qua mỗi lần deploy)'
                : 'Kết nối Cloud Firestore để xem lịch sử truy cập vĩnh viễn'}
            </div>
            <p className="text-xs text-slate-600">
              {isCloudAdmin
                ? `Lưu lượng truy cập đọc trực tiếp từ thư mục ngoài S10 · Tài khoản: ${firebaseUser?.email}. Mọi lượt truy cập và mã quảng cáo đều được giữ nguyên khi deploy code mới.`
                : `Mọi lượt truy cập trang chính đã được ghi tự động vào Cloud Firestore. Đăng nhập tài khoản Google ${ADMIN_BOOTSTRAP_EMAIL} để đọc toàn bộ lịch sử truy cập và lưu cấu hình quảng cáo vĩnh viễn.`}
            </p>
            {cloudNotice && (
              <p className="text-xs text-[#BE123C] font-medium pt-1">{cloudNotice}</p>
            )}
          </div>

          <div className="shrink-0 flex items-center gap-2">
            {isCloudAdmin ? (
              <button
                type="button"
                onClick={() => void handleDisconnectGoogleCloud()}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-[#DCE4EC] hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                Ngắt kết nối Google
              </button>
            ) : (
              <button
                type="button"
                data-testid="admin-google-sync-btn"
                disabled={cloudConnecting}
                onClick={() => void handleConnectGoogleCloud()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0369A1] hover:bg-[#0C2340] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {cloudConnecting ? 'Đang kết nối...' : 'Kết nối Google (Cloud)'}
              </button>
            )}
          </div>
        </section>

        {/* GitHub Hot-Update Card */}
        <section
          aria-label="Cập nhật nóng mã nguồn từ GitHub"
          data-testid="admin-hot-update-card"
          className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE4EC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <CloudDownload className="w-4 h-4 text-[#0369A1] shrink-0" aria-hidden="true" />
                <h2 className="text-sm sm:text-base font-semibold text-[#0C2340]">
                  Hot-Update mã nguồn từ GitHub
                </h2>
                {updateStatus && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-100 text-slate-700 border border-slate-200">
                    <GitBranch className="w-3 h-3" aria-hidden="true" />
                    {updateStatus.repo} · {updateStatus.branch}
                  </span>
                )}
                {waitingReconnectPid ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Đang chờ server khởi động lại...
                  </span>
                ) : updateStatus?.updating ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-[#0369A1] border border-sky-200">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {HOT_UPDATE_PHASE_LABELS[updateStatus.phase]}
                  </span>
                ) : updateStatus?.hasUpdate ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                    Có bản mới (+{updateStatus.behindCount} commit)
                  </span>
                ) : updateStatus ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 className="w-3 h-3" />
                    Đang ở bản mới nhất
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-slate-500">
                Kéo code trực tiếp từ GitHub, tự build Vite (có sao lưu tự hoàn tác nếu lỗi) và tự nạp nóng / khởi động lại qua Watchdog.
              </p>
            </div>

            <div className="shrink-0 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!token || checkingUpdate || Boolean(updateStatus?.updating)}
                onClick={() => token && void fetchUpdateStatus(token, true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0C2340] bg-white hover:bg-slate-50 border border-[#DCE4EC] rounded-lg transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                <span>{checkingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra GitHub'}</span>
              </button>

              <button
                type="button"
                data-testid="admin-hot-update-run-btn"
                disabled={!token || startingUpdate || Boolean(updateStatus?.updating) || Boolean(waitingReconnectPid)}
                onClick={() => void handleRunHotUpdate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0369A1] hover:bg-[#0C2340] rounded-lg transition-colors disabled:opacity-50"
              >
                {startingUpdate || updateStatus?.updating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudDownload className="w-3.5 h-3.5" />
                )}
                <span>
                  {updateStatus?.updating ? 'Đang cập nhật...' : 'Hot-Update ngay'}
                </span>
              </button>

              {updateReadyReload && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Tải lại trang</span>
                </button>
              )}
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3.5 space-y-3 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg bg-[#F6F8FA] border border-[#E6EDF4] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Bản đang chạy trên S10 {updateStatus?.serverPid ? `(PID #${updateStatus.serverPid})` : ''}
                </div>
                {updateStatus?.local ? (
                  <div className="mt-1 space-y-0.5">
                    <div className="font-mono font-semibold text-[#0C2340]">
                      {updateStatus.local.shortSha}{' '}
                      <span className="font-sans font-normal text-slate-700">
                        — {updateStatus.local.message}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-slate-400">Đang đọc thông tin commit...</div>
                )}
              </div>

              <div className="rounded-lg bg-[#F6F8FA] border border-[#E6EDF4] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Bản mới nhất trên GitHub (origin/{updateStatus?.branch || 'main'})
                </div>
                {updateStatus?.remote ? (
                  <div className="mt-1 space-y-0.5">
                    <div className="font-mono font-semibold text-[#0369A1]">
                      {updateStatus.remote.shortSha}{' '}
                      <span className="font-sans font-normal text-slate-700">
                        — {updateStatus.remote.message}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-slate-400">Bấm "Kiểm tra GitHub" để lấy commit mới nhất</div>
                )}
              </div>
            </div>

            {updateStatus && updateStatus.dirtyFilesCount > 0 && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  Phát hiện <strong>{updateStatus.dirtyFilesCount} tệp</strong> chỉnh sửa cục bộ chưa commit trên S10. Tích chọn <strong>Tự sao lưu cục bộ (git stash) &amp; đồng bộ theo GitHub</strong> bên dưới nếu muốn ghi đè sạch theo bản GitHub.
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
              <div className="flex flex-wrap items-center gap-4 text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={updateForceSync}
                    onChange={(e) => setUpdateForceSync(e.target.checked)}
                    className="rounded border-slate-300 text-[#0369A1] focus:ring-[#0369A1]"
                  />
                  <span>Tự sao lưu cục bộ (git stash) &amp; đồng bộ theo GitHub</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={updateForceRestart}
                    onChange={(e) => setUpdateForceRestart(e.target.checked)}
                    className="rounded border-slate-300 text-[#0369A1] focus:ring-[#0369A1]"
                  />
                  <span>Khởi động lại server sau khi build</span>
                </label>
              </div>

              {updateStatus && updateStatus.logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowUpdateLogs((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:underline"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>{showUpdateLogs ? 'Ẩn nhật ký' : `Xem nhật ký (${updateStatus.logs.length})`}</span>
                </button>
              )}
            </div>

            {updateNotice && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 font-medium">
                {updateNotice}
              </div>
            )}

            {updateError && (
              <div
                role="alert"
                className="rounded-lg bg-rose-50 border border-rose-200 text-[#BE123C] px-3 py-2 whitespace-pre-wrap"
              >
                {updateError}
              </div>
            )}

            {showUpdateLogs && updateStatus && updateStatus.logs.length > 0 && (
              <pre className="rounded-lg bg-[#0B1220] text-emerald-300 font-mono text-[11px] leading-relaxed p-3 max-h-52 overflow-y-auto whitespace-pre-wrap">
                {updateStatus.logs.join('\n')}
              </pre>
            )}
          </div>
        </section>

        {statsError && (
          <div
            role="alert"
            className="text-xs text-[#BE123C] bg-rose-50 border border-rose-200 rounded-lg px-4 py-3"
          >
            {statsError}
          </div>
        )}

        {/* KPI Overview Grid */}
        <section
          aria-label="Tổng quan lượt truy cập"
          data-testid="admin-kpi-grid"
          className="grid grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="bg-white border border-[#DCE4EC] rounded-xl p-4 sm:p-5">
            <div className="text-xs text-slate-500">Tổng lượt truy cập</div>
            <div
              data-testid="kpi-total-pageviews"
              className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-[#0C2340] mt-1.5"
            >
              {(stats?.overview.totalPageviews ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Lượt xem trạm: {(stats?.overview.totalStationViews ?? 0).toLocaleString('vi-VN')}
            </div>
          </div>

          <div className="bg-white border border-[#DCE4EC] rounded-xl p-4 sm:p-5">
            <div className="text-xs text-slate-500">Truy cập hôm nay</div>
            <div
              data-testid="kpi-today-pageviews"
              className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-[#0369A1] mt-1.5"
            >
              {(stats?.overview.todayPageviews ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Hôm qua: {(stats?.overview.yesterdayPageviews ?? 0).toLocaleString('vi-VN')} lượt
            </div>
          </div>

          <div className="bg-white border border-[#DCE4EC] rounded-xl p-4 sm:p-5">
            <div className="text-xs text-slate-500">IP thiết bị duy nhất</div>
            <div
              data-testid="kpi-unique-ips"
              className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-[#0C2340] mt-1.5"
            >
              {(stats?.overview.uniqueIpsTotal ?? 0).toLocaleString('vi-VN')}
            </div>
            <div
              data-testid="kpi-unique-visitors"
              className="text-xs text-slate-500 mt-1"
            >
              Hôm nay: {(stats?.overview.todayUniqueIps ?? 0).toLocaleString('vi-VN')} IP ·{' '}
              {(stats?.overview.uniqueVisitorsTotal ?? 0).toLocaleString('vi-VN')} khách
            </div>
          </div>

          <div className="bg-white border border-[#DCE4EC] rounded-xl p-4 sm:p-5">
            <div className="text-xs text-slate-500">Đang hoạt động (15 phút)</div>
            <div
              data-testid="kpi-active-visitors"
              className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-[#0F766E] mt-1.5"
            >
              {(stats?.overview.activeLast15Min ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-xs text-slate-500 mt-1">Theo giờ Việt Nam UTC+7</div>
          </div>
        </section>

        {/* Popup & Fixed Under-Chart Banner Ad Management */}
        <section
          aria-label="Quản lý quảng cáo"
          data-testid="admin-ad-settings"
          className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE4EC]">
            <h2 className="text-sm sm:text-base font-semibold text-[#0C2340]">
              Quản lý quảng cáo (Monetag, Popup & Banner)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chỉ hiển thị ở trang chính, không hiện ở trang quản trị /admin. Có thể bật tắt độc lập từng định dạng.
            </p>
          </div>

          <form onSubmit={handleSaveAdConfig} className="p-4 sm:p-5 space-y-5">
            {/* Slot 1: Auto-Closing Popup */}
            <div className="rounded-xl border border-[#DCE4EC] bg-[#FAFBFD] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs sm:text-sm font-semibold text-[#0C2340]">
                    1. Quảng cáo Popup khi mở trang
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Hiện giữa màn hình khi mở trang chính và tự động đóng sau số giây cài đặt.
                  </p>
                </div>

                <div className="flex items-center gap-3 self-start sm:self-auto shrink-0">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="admin-ad-seconds"
                      className="text-[11px] font-medium text-slate-600 whitespace-nowrap"
                    >
                      Tự đóng (giây):
                    </label>
                    <input
                      id="admin-ad-seconds"
                      data-testid="admin-ad-seconds-input"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={3}
                      placeholder={String(DEFAULT_AD_AUTO_CLOSE_SECONDS)}
                      aria-label="Số giây tự đóng popup (từ 1 đến 120 giây)"
                      value={adAutoCloseSecondsInput}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 3);
                        setAdAutoCloseSecondsInput(digitsOnly);
                        if (adMessage) setAdMessage(null);
                        if (adError) setAdError(null);
                      }}
                      onBlur={() => {
                        setAdAutoCloseSecondsInput(
                          String(parseAutoCloseSeconds(adAutoCloseSecondsInput))
                        );
                      }}
                      className="w-16 px-2 py-1 text-xs font-mono text-center bg-white border border-[#DCE4EC] rounded-md text-[#0C2340] focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      adEnabled ? 'text-[#0F766E]' : 'text-slate-500'
                    }`}
                  >
                    {adEnabled ? 'Đang bật' : 'Đang tắt'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={adEnabled}
                    aria-label={adEnabled ? 'Tắt quảng cáo popup' : 'Bật quảng cáo popup'}
                    data-testid="admin-ad-toggle"
                    disabled={adSaving || adLoading}
                    onClick={handleToggleAdEnabled}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0369A1] focus:ring-offset-1 disabled:opacity-60 ${
                      adEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        adEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="admin-ad-script"
                    className="block text-xs font-semibold text-[#0C2340]"
                  >
                    Mã script Popup (ví dụ: MultiTag Banner 300x250)
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {adScript.length.toLocaleString('vi-VN')} / 16.000 ký tự
                  </span>
                </div>
                <textarea
                  id="admin-ad-script"
                  data-testid="admin-ad-script-input"
                  rows={3}
                  value={adScript}
                  onChange={(e) => {
                    setAdScript(e.target.value);
                    if (adMessage) setAdMessage(null);
                    if (adError) setAdError(null);
                  }}
                  placeholder='Dán mã script quảng cáo popup vào đây, ví dụ: <script async src="https://..."></script>'
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DCE4EC] rounded-lg text-[#0F1E2E] placeholder:text-slate-400 focus:outline-none focus:border-[#0369A1] transition-colors"
                />
              </div>

              {adEnabled && !adScript.trim() && (
                <div className="text-xs text-[#B45309] bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Popup đang bật nhưng chưa có mã script — hãy dán mã và bấm Lưu để hiển thị.
                </div>
              )}
            </div>

            {/* Slot 2: Fixed Banner Below Chart */}
            <div className="rounded-xl border border-[#DCE4EC] bg-[#FAFBFD] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs sm:text-sm font-semibold text-[#0C2340]">
                    2. Banner cố định dưới biểu đồ mực nước
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Hiển thị cố định ngay bên dưới biểu đồ đường cong thủy triều và phía trên mục Khuyến nghị thực tế.
                  </p>
                </div>

                <div className="flex items-center gap-3 self-start sm:self-auto shrink-0">
                  <span
                    className={`text-xs font-semibold ${
                      bannerEnabled ? 'text-[#0F766E]' : 'text-slate-500'
                    }`}
                  >
                    {bannerEnabled ? 'Đang bật' : 'Đang tắt'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={bannerEnabled}
                    aria-label={
                      bannerEnabled
                        ? 'Tắt banner quảng cáo dưới biểu đồ'
                        : 'Bật banner quảng cáo dưới biểu đồ'
                    }
                    data-testid="admin-banner-toggle"
                    disabled={adSaving || adLoading}
                    onClick={handleToggleBannerEnabled}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0369A1] focus:ring-offset-1 disabled:opacity-60 ${
                      bannerEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        bannerEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="admin-banner-script"
                    className="block text-xs font-semibold text-[#0C2340]"
                  >
                    Mã script Banner cố định (MultiTag Banner 300x250 hoặc 300x100)
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {bannerScript.length.toLocaleString('vi-VN')} / 16.000 ký tự
                  </span>
                </div>
                <textarea
                  id="admin-banner-script"
                  data-testid="admin-banner-script-input"
                  rows={3}
                  value={bannerScript}
                  onChange={(e) => {
                    setBannerScript(e.target.value);
                    if (adMessage) setAdMessage(null);
                    if (adError) setAdError(null);
                  }}
                  placeholder='Dán mã script banner cố định vào đây, ví dụ: <script async src="https://..."></script>'
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DCE4EC] rounded-lg text-[#0F1E2E] placeholder:text-slate-400 focus:outline-none focus:border-[#0369A1] transition-colors"
                />
              </div>

              {bannerEnabled && !bannerScript.trim() && (
                <div className="text-xs text-[#B45309] bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Banner dưới biểu đồ đang bật nhưng chưa có mã script — hãy dán mã và bấm Lưu để hiển thị.
                </div>
              )}
            </div>

            {/* Slots 3, 4 & 5: Monetag Formats (In-Page Push, Vignette Banner, Push Notifications) */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Slot 3: Monetag In-Page Push */}
              <div
                data-testid="admin-monetag-inpage-card"
                className="rounded-xl border border-[#DCE4EC] bg-[#FAFBFD] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#0C2340]">
                      3. {MONETAG_SLOTS['inpage-push'].label}
                    </h3>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {MONETAG_SLOTS['inpage-push'].description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        monetagInPagePushEnabled ? 'text-[#0F766E]' : 'text-slate-500'
                      }`}
                    >
                      {monetagInPagePushEnabled ? 'Đang bật' : 'Đang tắt'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={monetagInPagePushEnabled}
                      aria-label={
                        monetagInPagePushEnabled
                          ? 'Tắt quảng cáo Monetag In-Page Push'
                          : 'Bật quảng cáo Monetag In-Page Push'
                      }
                      data-testid="admin-monetag-inpage-toggle"
                      disabled={adSaving || adLoading}
                      onClick={handleToggleMonetagInPagePush}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0369A1] focus:ring-offset-1 disabled:opacity-60 ${
                        monetagInPagePushEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          monetagInPagePushEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#E6EDF4] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Zone:{' '}
                    <strong className="font-mono text-[#0C2340]">
                      {MONETAG_SLOTS['inpage-push'].zone}
                    </strong>
                  </span>
                  <span className="font-mono text-slate-400 truncate">nap5k.com/tag.min.js</span>
                </div>
              </div>

              {/* Slot 4: Monetag Vignette Banner */}
              <div
                data-testid="admin-monetag-vignette-card"
                className="rounded-xl border border-[#DCE4EC] bg-[#FAFBFD] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#0C2340]">
                      4. {MONETAG_SLOTS.vignette.label}
                    </h3>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {MONETAG_SLOTS.vignette.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        monetagVignetteEnabled ? 'text-[#0F766E]' : 'text-slate-500'
                      }`}
                    >
                      {monetagVignetteEnabled ? 'Đang bật' : 'Đang tắt'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={monetagVignetteEnabled}
                      aria-label={
                        monetagVignetteEnabled
                          ? 'Tắt quảng cáo Monetag Vignette Banner'
                          : 'Bật quảng cáo Monetag Vignette Banner'
                      }
                      data-testid="admin-monetag-vignette-toggle"
                      disabled={adSaving || adLoading}
                      onClick={handleToggleMonetagVignette}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0369A1] focus:ring-offset-1 disabled:opacity-60 ${
                        monetagVignetteEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          monetagVignetteEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#E6EDF4] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Zone:{' '}
                    <strong className="font-mono text-[#0C2340]">
                      {MONETAG_SLOTS.vignette.zone}
                    </strong>
                  </span>
                  <span className="font-mono text-slate-400 truncate">
                    n6wxm.com/vignette.min.js
                  </span>
                </div>
              </div>

              {/* Slot 5: Monetag Push Notifications */}
              <div
                data-testid="admin-monetag-push-card"
                className="rounded-xl border border-[#DCE4EC] bg-[#FAFBFD] p-4 flex flex-col justify-between gap-3 md:col-span-2 lg:col-span-1"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#0C2340]">
                      5. {MONETAG_SLOTS['push-notifications'].label}
                    </h3>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {MONETAG_SLOTS['push-notifications'].description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        monetagPushNotificationsEnabled ? 'text-[#0F766E]' : 'text-slate-500'
                      }`}
                    >
                      {monetagPushNotificationsEnabled ? 'Đang bật' : 'Đang tắt'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={monetagPushNotificationsEnabled}
                      aria-label={
                        monetagPushNotificationsEnabled
                          ? 'Tắt quảng cáo Monetag Push Notifications'
                          : 'Bật quảng cáo Monetag Push Notifications'
                      }
                      data-testid="admin-monetag-push-toggle"
                      disabled={adSaving || adLoading}
                      onClick={handleToggleMonetagPushNotifications}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0369A1] focus:ring-offset-1 disabled:opacity-60 ${
                        monetagPushNotificationsEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          monetagPushNotificationsEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#E6EDF4] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Zone:{' '}
                    <strong className="font-mono text-[#0C2340]">
                      {MONETAG_SLOTS['push-notifications'].zone}
                    </strong>
                  </span>
                  <span className="font-mono text-slate-400 truncate">
                    5gvci.com + 3nbf4.com/sw.js
                  </span>
                </div>
              </div>
            </div>

            {/* Slot 6: Custom Global Ads Code (<head> & </body>) */}
            <div
              data-testid="admin-custom-ads-card"
              className="rounded-xl border border-[#BAE6FD] bg-[#F8FBFF] p-4 space-y-4"
            >
              <div className="space-y-1">
                <h3 className="text-xs sm:text-sm font-semibold text-[#0C2340]">
                  6. Chèn mã quảng cáo tùy chỉnh toàn trang (Monetag mới, MultiTag, Popunder, AdSense...)
                </h3>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Dán trực tiếp thẻ <code className="font-mono text-[#0369A1]">&lt;script&gt;</code> hoặc{' '}
                  <code className="font-mono text-[#0369A1]">&lt;meta&gt;</code> vào đây rồi bấm{' '}
                  <strong>Lưu cấu hình quảng cáo</strong> — áp dụng ngay lập tức không cần sửa file code hay build lại.
                  Hệ thống tự động <strong>không chèn vào /admin và /cai-dat</strong> để đảm bảo an toàn trang quản trị.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Custom <head> ads */}
                <div className="rounded-lg border border-[#DCE4EC] bg-white p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#0C2340]">
                        Mã chèn trong thẻ &lt;head&gt;
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Dùng cho Monetag MultiTag, thẻ xác minh &lt;meta&gt;, AdSense...
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-semibold ${
                          customHeadAdsEnabled ? 'text-[#0F766E]' : 'text-slate-500'
                        }`}
                      >
                        {customHeadAdsEnabled ? 'Đang bật' : 'Đang tắt'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={customHeadAdsEnabled}
                        data-testid="admin-custom-head-ads-toggle"
                        disabled={adSaving || adLoading}
                        onClick={() => {
                          setCustomHeadAdsEnabled((v) => !v);
                          setAdMessage(null);
                          setAdError(null);
                        }}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0369A1] focus:ring-offset-1 disabled:opacity-60 ${
                          customHeadAdsEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            customHeadAdsEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={5}
                    value={customHeadAdsCode}
                    data-testid="admin-custom-head-ads-input"
                    onChange={(e) => {
                      setCustomHeadAdsCode(e.target.value);
                      if (adMessage) setAdMessage(null);
                      if (adError) setAdError(null);
                    }}
                    placeholder={'Dán mã chèn vào <head>, ví dụ:\n<meta name="monetag" content="...">\n<script src="https://..." async></script>'}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#FAFBFD] border border-[#DCE4EC] rounded-lg text-[#0F1E2E] placeholder:text-slate-400 focus:outline-none focus:border-[#0369A1] focus:bg-white transition-colors"
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{customHeadAdsCode.length.toLocaleString('vi-VN')} / 32.000 ký tự</span>
                    {customHeadAdsCode && (
                      <button
                        type="button"
                        onClick={() => setCustomHeadAdsCode('')}
                        className="text-slate-500 hover:text-[#BE123C] underline"
                      >
                        Xóa ô này
                      </button>
                    )}
                  </div>
                </div>

                {/* Custom </body> ads */}
                <div className="rounded-lg border border-[#DCE4EC] bg-white p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#0C2340]">
                        Mã chèn trước thẻ &lt;/body&gt;
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Dùng cho Popunder, quảng cáo nổi, script chạy sau khi tải trang...
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-semibold ${
                          customBodyAdsEnabled ? 'text-[#0F766E]' : 'text-slate-500'
                        }`}
                      >
                        {customBodyAdsEnabled ? 'Đang bật' : 'Đang tắt'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={customBodyAdsEnabled}
                        data-testid="admin-custom-body-ads-toggle"
                        disabled={adSaving || adLoading}
                        onClick={() => {
                          setCustomBodyAdsEnabled((v) => !v);
                          setAdMessage(null);
                          setAdError(null);
                        }}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0369A1] focus:ring-offset-1 disabled:opacity-60 ${
                          customBodyAdsEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            customBodyAdsEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={5}
                    value={customBodyAdsCode}
                    data-testid="admin-custom-body-ads-input"
                    onChange={(e) => {
                      setCustomBodyAdsCode(e.target.value);
                      if (adMessage) setAdMessage(null);
                      if (adError) setAdError(null);
                    }}
                    placeholder={'Dán mã chèn trước </body>, ví dụ:\n<script>(function(s){...})()</script>'}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#FAFBFD] border border-[#DCE4EC] rounded-lg text-[#0F1E2E] placeholder:text-slate-400 focus:outline-none focus:border-[#0369A1] focus:bg-white transition-colors"
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{customBodyAdsCode.length.toLocaleString('vi-VN')} / 32.000 ký tự</span>
                    {customBodyAdsCode && (
                      <button
                        type="button"
                        onClick={() => setCustomBodyAdsCode('')}
                        className="text-slate-500 hover:text-[#BE123C] underline"
                      >
                        Xóa ô này
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {((customHeadAdsEnabled && !customHeadAdsCode.trim()) ||
                (customBodyAdsEnabled && !customBodyAdsCode.trim())) && (
                <div className="text-xs text-[#B45309] bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Bạn đang bật chèn mã tùy chỉnh nhưng ô mã còn trống — hãy dán đoạn mã quảng cáo rồi bấm <strong>Lưu cấu hình quảng cáo</strong>.
                </div>
              )}
            </div>

            {adUpdatedAt && (
              <p className="text-[11px] text-slate-500">
                Cập nhật lần cuối:{' '}
                <span className="font-mono tabular-nums text-slate-600">
                  {new Date(adUpdatedAt).toLocaleString('vi-VN', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                    hour12: false,
                  })}
                </span>
              </p>
            )}

            {adError && (
              <div
                role="alert"
                data-testid="admin-ad-error"
                className="text-xs text-[#BE123C] bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
              >
                {adError}
              </div>
            )}

            {adMessage && (
              <div
                role="status"
                data-testid="admin-ad-success"
                className="text-xs text-[#0F766E] bg-teal-50 border border-teal-200 rounded-lg px-3 py-2"
              >
                {adMessage}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                disabled={adSaving || (!adScript && !bannerScript)}
                onClick={() => {
                  setAdScript('');
                  setBannerScript('');
                  setAdMessage(null);
                  setAdError(null);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-600 bg-[#F1F5F9] hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50"
              >
                Xóa toàn bộ mã
              </button>

              <button
                type="submit"
                disabled={adSaving || adLoading}
                data-testid="admin-ad-save"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0369A1] hover:bg-[#0C2340] rounded-lg transition-colors disabled:opacity-60"
              >
                {adSaving ? 'Đang lưu...' : 'Lưu cấu hình quảng cáo'}
              </button>
            </div>
          </form>
        </section>

        {/* Traffic Trend Chart */}
        <section
          aria-label="Biểu đồ lượng truy cập"
          className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE4EC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-[#0C2340]">
                Lượt truy cập trang chính theo thời gian
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Không tính lượt vào trang quản trị /admin
              </p>
            </div>
            <div
              role="group"
              aria-label="Chọn khung thời gian biểu đồ"
              className="inline-flex items-center p-0.5 bg-[#F1F5F9] rounded-lg self-start sm:self-auto"
            >
              <button
                type="button"
                onClick={() => setChartRange('7d')}
                aria-pressed={chartRange === '7d'}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  chartRange === '7d'
                    ? 'bg-white text-[#0C2340] shadow-xs'
                    : 'text-slate-600 hover:text-[#0C2340]'
                }`}
              >
                7 ngày qua
              </button>
              <button
                type="button"
                onClick={() => setChartRange('24h')}
                aria-pressed={chartRange === '24h'}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  chartRange === '24h'
                    ? 'bg-white text-[#0C2340] shadow-xs'
                    : 'text-slate-600 hover:text-[#0C2340]'
                }`}
              >
                24 giờ qua
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 overflow-x-auto">
            <div
              className={`flex items-end gap-1.5 sm:gap-2.5 h-[190px] pt-6 ${
                chartRange === '24h' ? 'min-w-[540px]' : 'min-w-0'
              }`}
            >
              {series.map((bar) => {
                const heightPct = bar.value > 0 ? Math.max(8, Math.round((bar.value / maxSeriesVal) * 100)) : 2;
                return (
                  <div
                    key={bar.key}
                    className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1.5"
                    title={`${bar.label}: ${bar.value} lượt${bar.subLabel ? ` (${bar.subLabel})` : ''}`}
                  >
                    <span className="text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-600">
                      {bar.value > 0 ? bar.value : ''}
                    </span>
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div
                        className={`w-full max-w-[38px] rounded-t-md transition-all ${
                          bar.value > 0 ? 'bg-[#0369A1]' : 'bg-[#E2E8F0]'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {bar.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Top Stations + Device Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section
            aria-label="Trạm được xem nhiều nhất"
            className="lg:col-span-7 bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE4EC]">
              <h2 className="text-sm sm:text-base font-semibold text-[#0C2340]">
                Trạm được tra cứu nhiều nhất
              </h2>
            </div>
            <div className="p-4 sm:p-5">
              {!stats || stats.topStations.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Chưa có dữ liệu lượt xem trạm.
                </p>
              ) : (
                <ul className="space-y-3">
                  {stats.topStations.map((item) => {
                    const widthPct = Math.max(
                      6,
                      Math.round((item.views / maxStationViews) * 100)
                    );
                    return (
                      <li key={item.stationId} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-medium text-[#0C2340] truncate">
                            {item.stationName}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 shrink-0">
                            {item.views.toLocaleString('vi-VN')} lượt
                          </span>
                        </div>
                        <div className="h-2 bg-[#EEF2F6] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0369A1] rounded-full"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          <section
            aria-label="Phân bổ thiết bị truy cập"
            className="lg:col-span-5 bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE4EC]">
              <h2 className="text-sm sm:text-base font-semibold text-[#0C2340]">
                Thiết bị truy cập
              </h2>
            </div>
            <div className="p-4 sm:p-5 space-y-4">
              {(['mobile', 'desktop', 'tablet'] as const).map((dev) => {
                const count = stats?.devices[dev] ?? 0;
                const pct = totalDevices > 0 ? Math.round((count / totalDevices) * 100) : 0;
                return (
                  <div key={dev} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#0C2340]">{DEVICE_LABELS[dev]}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {count.toLocaleString('vi-VN')} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 bg-[#EEF2F6] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0F766E] rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Per-IP Device Statistics Table */}
        <section
          aria-label="Thống kê theo IP thiết bị"
          data-testid="admin-ip-stats-section"
          className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE4EC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-[#0C2340]">
                Thống kê theo IP thiết bị ({filteredIpStats.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tổng hợp số lượt truy cập và loại thiết bị theo từng địa chỉ IP
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-none">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="admin-ip-search" className="sr-only">
                  Tìm kiếm theo IP hoặc tên trạm
                </label>
                <input
                  id="admin-ip-search"
                  type="text"
                  value={ipSearch}
                  onChange={(e) => setIpSearch(e.target.value)}
                  placeholder="Tìm IP hoặc trạm..."
                  className="w-full sm:w-[190px] pl-8 pr-2.5 py-1.5 text-xs bg-[#F6F8FA] border border-[#DCE4EC] rounded-lg text-[#0F1E2E] placeholder:text-slate-400 focus:outline-none focus:border-[#0369A1] focus:bg-white"
                />
              </div>

              <label htmlFor="admin-device-filter" className="sr-only">
                Lọc theo loại thiết bị
              </label>
              <select
                id="admin-device-filter"
                value={deviceFilter}
                onChange={(e) => setDeviceFilter(e.target.value as DeviceFilter)}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#F6F8FA] border border-[#DCE4EC] rounded-lg text-[#0C2340] focus:outline-none focus:border-[#0369A1]"
              >
                <option value="all">Tất cả thiết bị</option>
                <option value="mobile">Điện thoại</option>
                <option value="desktop">Máy tính</option>
                <option value="tablet">Máy tính bảng</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F6F8FA] border-b border-[#DCE4EC] text-slate-600">
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Địa chỉ IP</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Thiết bị</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap text-right">Lượt vào trang</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap text-right">Lượt xem trạm</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Trạm gần nhất</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Truy cập gần nhất (UTC+7)</th>
                </tr>
              </thead>
              <tbody data-testid="admin-ip-stats-body" className="divide-y divide-[#EEF2F6]">
                {filteredIpStats.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-4 text-center text-slate-500">
                      Chưa có dữ liệu IP phù hợp.
                    </td>
                  </tr>
                ) : (
                  filteredIpStats.map((row) => (
                    <tr key={row.ipAddress} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#0C2340] whitespace-nowrap">
                        {row.ipAddress}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {row.deviceTypes.map((d) => DEVICE_LABELS[d]).join(', ')}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-[#0369A1] text-right whitespace-nowrap">
                        {row.pageviews.toLocaleString('vi-VN')}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 text-right whitespace-nowrap">
                        {row.stationViews.toLocaleString('vi-VN')}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#0C2340] whitespace-nowrap">
                        {row.lastStationName}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {row.lastSeenVnLabel}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent Visits Table */}
        <section
          aria-label="Lượt truy cập gần đây"
          className="bg-white border border-[#DCE4EC] rounded-xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE4EC] flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-semibold text-[#0C2340]">
              Lượt truy cập gần đây
            </h2>
            <span className="text-xs text-slate-500">
              Hiển thị tối đa 30 lượt mới nhất
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F6F8FA] border-b border-[#DCE4EC] text-slate-600">
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Thời gian (UTC+7)</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Địa chỉ IP</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Thiết bị</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Trạm</th>
                  <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Nguồn</th>
                </tr>
              </thead>
              <tbody data-testid="admin-recent-visits-body" className="divide-y divide-[#EEF2F6]">
                {!stats || stats.recentVisits.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-4 text-center text-slate-500">
                      Chưa ghi nhận lượt truy cập nào.
                    </td>
                  </tr>
                ) : (
                  stats.recentVisits.map((visit) => (
                    <tr key={visit.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#0C2340] whitespace-nowrap">
                        {visit.vnTimeLabel}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#0369A1] font-medium whitespace-nowrap">
                        {visit.ipAddress}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {DEVICE_LABELS[visit.deviceType]}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#0C2340] whitespace-nowrap">
                        {visit.stationName}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                        {visit.referrerHost}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
};
