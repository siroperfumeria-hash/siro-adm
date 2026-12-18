import { useEffect, useRef, useState } from 'react';

export type SiroRealtimeDomain =
  | 'products'
  | 'inventory'
  | 'spaces'
  | 'sales'
  | 'returns'
  | 'collections'
  | 'attributes'
  | 'categories'
  | 'siro_club'
  | 'dashboard';

export interface SiroRealtimeMessage {
  type: 'siro:event' | 'siro:connected';
  domain?: SiroRealtimeDomain;
  action?: string;
  id?: string;
  ts?: string;
  actor?: string;
  summary?: string;
}

export type SiroRealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

type ListenerFn = (msg: SiroRealtimeMessage) => void;

const listeners = new Set<ListenerFn>();
let sharedWs: WebSocket | null = null;
let sharedStatus: SiroRealtimeStatus = 'offline';
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let subscriberCount = 0;
const statusListeners = new Set<(status: SiroRealtimeStatus) => void>();

function notifyStatus(next: SiroRealtimeStatus) {
  sharedStatus = next;
  statusListeners.forEach((fn) => fn(next));
}

function buildWsUrl(): string | null {
  if (typeof window === 'undefined' || !window.location) return null;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function connectSharedSocket() {
  if (typeof window === 'undefined' || subscriberCount <= 0) return;
  if (sharedWs && (sharedWs.readyState === WebSocket.OPEN || sharedWs.readyState === WebSocket.CONNECTING)) {
    return;
  }
  const url = buildWsUrl();
  if (!url) return;

  notifyStatus(reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

  try {
    const ws = new WebSocket(url);
    sharedWs = ws;

    ws.onopen = () => {
      reconnectAttempt = 0;
      notifyStatus('connected');
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.data || '{}')) as SiroRealtimeMessage;
        if (parsed && parsed.type === 'siro:event') {
          listeners.forEach((fn) => fn(parsed));
        }
      } catch {
        // Ignore non-JSON messages
      }
    };

    ws.onclose = () => {
      if (sharedWs === ws) {
        sharedWs = null;
      }
      if (subscriberCount <= 0) {
        notifyStatus('offline');
        return;
      }
      notifyStatus('reconnecting');
      const delay = Math.min(30000, 1000 * Math.pow(1.6, Math.min(reconnectAttempt, 6)));
      reconnectAttempt += 1;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        connectSharedSocket();
      }, delay);
    };

    ws.onerror = () => {
      // Errors trigger onclose automatically; avoid noisy console spam
    };
  } catch {
    notifyStatus('offline');
  }
}

function disconnectIfUnused() {
  if (subscriberCount > 0) return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (sharedWs) {
    try {
      sharedWs.close();
    } catch {}
    sharedWs = null;
  }
  notifyStatus('offline');
}

export function useSiroRealtime(
  domains: SiroRealtimeDomain[] | '*',
  onEvent?: (event: SiroRealtimeMessage) => void
): {
  status: SiroRealtimeStatus;
  lastEvent: SiroRealtimeMessage | null;
} {
  const [status, setStatus] = useState<SiroRealtimeStatus>(sharedStatus);
  const [lastEvent, setLastEvent] = useState<SiroRealtimeMessage | null>(null);
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  const domainsKey = domains === '*' ? '*' : domains.join(',');

  useEffect(() => {
    subscriberCount += 1;
    const statusHandler = (next: SiroRealtimeStatus) => setStatus(next);
    statusListeners.add(statusHandler);

    const allowed = domainsKey === '*' ? null : new Set(domainsKey.split(',').filter(Boolean));
    const eventHandler: ListenerFn = (msg) => {
      if (allowed && (!msg.domain || !allowed.has(msg.domain))) {
        return;
      }
      setLastEvent(msg);
      if (callbackRef.current) {
        callbackRef.current(msg);
      }
    };
    listeners.add(eventHandler);

    connectSharedSocket();

    return () => {
      listeners.delete(eventHandler);
      statusListeners.delete(statusHandler);
      subscriberCount = Math.max(0, subscriberCount - 1);
      if (subscriberCount === 0) {
        disconnectIfUnused();
      }
    };
  }, [domainsKey]);

  return { status, lastEvent };
}
