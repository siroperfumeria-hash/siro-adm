import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer, IncomingMessage } from 'http';
import { verifySessionToken, parseCookieValue, SESSION_COOKIE_NAME } from '../middleware/auth';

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

export interface SiroRealtimeEvent {
  type: 'siro:event';
  domain: SiroRealtimeDomain;
  action: string;
  id?: string;
  ts: string;
  actor?: string;
  summary?: string;
}

interface TrackedSocket extends WebSocket {
  isAlive?: boolean;
  userEmail?: string;
}

let activeWss: WebSocketServer | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;

function isSameOriginOrLocalWs(req: IncomingMessage): boolean {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const reqHost = String(req.headers.host || '').split(':')[0].toLowerCase();
    const origHost = parsed.hostname.toLowerCase();
    if (!reqHost) return true;
    if (origHost === reqHost) return true;
    if (origHost === 'localhost' || origHost === '127.0.0.1') return true;
    const xfh = String(req.headers['x-forwarded-host'] || '').split(',')[0].split(':')[0].trim().toLowerCase();
    if (xfh && origHost === xfh) return true;
    return false;
  } catch {
    return false;
  }
}

export function attachRealtimeWebSocket(httpServer: HttpServer): WebSocketServer {
  if (activeWss) return activeWss;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  activeWss = wss;

  httpServer.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath !== '/ws') {
      return;
    }

    if (!isSameOriginOrLocalWs(request)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const token = parseCookieValue(request.headers.cookie, SESSION_COOKIE_NAME) || '';
    const user = token ? verifySessionToken(token) : null;
    if (!user && process.env.NODE_ENV === 'production') {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      const tracked = ws as TrackedSocket;
      tracked.isAlive = true;
      tracked.userEmail = user?.email || 'session';
      wss.emit('connection', tracked, request);
    });
  });

  wss.on('connection', (ws: TrackedSocket) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    try {
      ws.send(
        JSON.stringify({
          type: 'siro:connected',
          ts: new Date().toISOString(),
        })
      );
    } catch {
      // ignore initial write errors
    }

    ws.on('error', () => {
      // prevent uncaught socket error crash
    });
  });

  heartbeatTimer = setInterval(() => {
    if (!activeWss) return;
    activeWss.clients.forEach((client) => {
      const tracked = client as TrackedSocket;
      if (tracked.isAlive === false) {
        tracked.terminate();
        return;
      }
      tracked.isAlive = false;
      try {
        tracked.ping();
      } catch {
        // ignore ping failure
      }
    });
  }, 30000);
  heartbeatTimer.unref();

  return wss;
}

export function broadcastSiroEvent(event: Omit<SiroRealtimeEvent, 'type' | 'ts'>): void {
  if (!activeWss || activeWss.clients.size === 0) return;
  const payload: SiroRealtimeEvent = {
    type: 'siro:event',
    ts: new Date().toISOString(),
    ...event,
  };
  const serialized = JSON.stringify(payload);
  activeWss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(serialized);
      } catch {
        // ignore disconnected socket
      }
    }
  });
}

export function getRealtimeStats(): { connectedClients: number; transportActive: boolean } {
  return {
    connectedClients: activeWss ? activeWss.clients.size : 0,
    transportActive: Boolean(activeWss),
  };
}

export function closeRealtimeWebSocket(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (activeWss) {
    activeWss.close();
    activeWss = null;
  }
}
