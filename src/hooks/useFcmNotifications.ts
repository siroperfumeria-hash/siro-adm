import { useState, useEffect, useCallback } from 'react';
import {
  fetchPushStatus,
  isVapidKeyConfigured,
  isWebPushSupported,
  requestServerAlertScan,
  requestServerTestPush,
  subscribeDeviceToFcm,
  subscribeForegroundFcmListener,
  unsubscribeDeviceFromFcm,
  updateServerPushPreferences,
  type ForegroundPushPayload,
  type PushCategory,
  type ServerPushStatus,
} from '../services/fcmClientService';

export function useFcmNotifications(userId?: string) {
  const supported = isWebPushSupported();
  const vapidConfigured = isVapidKeyConfigured();

  const [permission, setPermission] = useState<NotificationPermission>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'default';
  });

  const [status, setStatus] = useState<ServerPushStatus | null>(null);
  const [categories, setCategories] = useState<PushCategory[]>(['facturas', 'stock']);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error' | 'info'; message: string } | null>(null);
  const [foregroundPush, setForegroundPush] = useState<ForegroundPushPayload | null>(null);

  const refreshStatus = useCallback(async () => {
    if (!userId || !supported) return;
    const next = await fetchPushStatus();
    if (next) {
      setStatus(next);
      setIsSubscribed(next.currentDeviceSubscribed || (next.subscribedCount > 0 && Notification.permission === 'granted'));
      if (next.categories && next.categories.length > 0) {
        setCategories(next.categories);
      }
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermission(Notification.permission);
    }
  }, [userId, supported]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (!userId || !supported) return;
    let active = true;
    let unsub: (() => void) | null = null;

    void subscribeForegroundFcmListener((payload) => {
      if (!active) return;
      setForegroundPush(payload);
    }).then((fn) => {
      if (active) {
        unsub = fn;
      } else if (fn) {
        fn();
      }
    });

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [userId, supported]);

  const enablePush = useCallback(async () => {
    setIsBusy(true);
    setFeedback(null);
    const result = await subscribeDeviceToFcm(categories);
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermission(Notification.permission);
    }
    if (result.ok) {
      setIsSubscribed(true);
      setFeedback({ type: 'ok', message: 'Alertas push FCM activadas en este dispositivo.' });
      await refreshStatus();
    } else {
      setFeedback({ type: 'error', message: result.error || 'No se pudo activar Web Push.' });
    }
    setIsBusy(false);
    return result.ok;
  }, [categories, refreshStatus]);

  const disablePush = useCallback(async () => {
    setIsBusy(true);
    setFeedback(null);
    const result = await unsubscribeDeviceFromFcm();
    if (result.ok) {
      setIsSubscribed(false);
      setFeedback({ type: 'info', message: 'Alertas push desactivadas para este dispositivo.' });
      await refreshStatus();
    } else {
      setFeedback({ type: 'error', message: result.error || 'No se pudo desactivar Web Push.' });
    }
    setIsBusy(false);
    return result.ok;
  }, [refreshStatus]);

  const toggleCategory = useCallback(
    async (category: PushCategory) => {
      const exists = categories.includes(category);
      if (exists && categories.length === 1) {
        setFeedback({ type: 'info', message: 'Debe permanecer activa al menos una categoría.' });
        return;
      }
      const next: PushCategory[] = exists
        ? categories.filter((c) => c !== category)
        : [...categories, category];
      setCategories(next);
      if (isSubscribed) {
        const res = await updateServerPushPreferences(next);
        if (!res.ok) {
          setFeedback({ type: 'error', message: res.error || 'No se guardó la preferencia.' });
        }
      }
    },
    [categories, isSubscribed]
  );

  const sendTestPush = useCallback(async () => {
    setIsBusy(true);
    setFeedback(null);
    const res = await requestServerTestPush();
    setFeedback({ type: res.ok ? 'ok' : 'error', message: res.message });
    setIsBusy(false);
    return res.ok;
  }, []);

  const triggerScan = useCallback(async () => {
    setIsBusy(true);
    setFeedback(null);
    const res = await requestServerAlertScan(false);
    setFeedback({
      type: res.ok ? (res.sentCount > 0 ? 'ok' : 'info') : 'error',
      message: res.message,
    });
    setIsBusy(false);
    await refreshStatus();
  }, [refreshStatus]);

  return {
    supported,
    vapidConfigured,
    permission,
    status,
    categories,
    isSubscribed,
    isBusy,
    feedback,
    foregroundPush,
    dismissForegroundPush: () => setForegroundPush(null),
    clearFeedback: () => setFeedback(null),
    enablePush,
    disablePush,
    toggleCategory,
    sendTestPush,
    triggerScan,
    refreshStatus,
  };
}
