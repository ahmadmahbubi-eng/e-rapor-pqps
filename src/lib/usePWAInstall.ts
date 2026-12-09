import { useEffect, useRef, useState } from 'react';
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { apiRequest } from './api.ts';
import type { RoleType } from '../shared/types.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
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

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

interface RealtimeConfigResponse {
  mode: 'supabase' | 'websocket' | 'polling';
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  channels: string[];
}

/**
 * Unified real-time synchronization hook:
 * 1. On Vercel + Supabase: fetches HMAC-signed role-scoped channel list from /api/realtime/config
 *    and subscribes via @supabase/supabase-js Broadcast channels (zero PII in payload, strict role isolation).
 * 2. On persistent Node server (AI Studio / Cloud Run / VPS): connects via native /ws WebSocket.
 * 3. Graceful polling fallback if Supabase Realtime env vars are omitted on serverless.
 */
export function useRealtimeSync(
  enabled: boolean,
  activeRole: RoleType,
  onEvent: (event: { type: string; payload?: Record<string, unknown> }) => void
) {
  const [connected, setConnected] = useState(false);
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let supabaseClient: SupabaseClient | null = null;
    const subscribedChannels: RealtimeChannel[] = [];

    const startWebSocket = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => setConnected(true);
        ws.onclose = () => {
          setConnected(false);
          if (!disposed) {
            reconnectTimer = setTimeout(startWebSocket, 4000);
          }
        };
        ws.onerror = () => setConnected(false);
        ws.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(String(evt.data));
            if (parsed?.type && parsed.type !== 'connected' && parsed.type !== 'pong') {
              callbackRef.current(parsed);
            }
          } catch {
            // ignore
          }
        };
      } catch {
        setConnected(false);
      }
    };

    const init = async () => {
      try {
        const cfg = await apiRequest<RealtimeConfigResponse>('/realtime/config');
        if (disposed) return;

        if (cfg.mode === 'supabase' && cfg.supabaseUrl && cfg.supabaseAnonKey && cfg.channels.length > 0) {
          supabaseClient = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
              detectSessionInUrl: false,
            },
            realtime: {
              params: { eventsPerSecond: 10 },
            },
          });

          for (const topic of cfg.channels) {
            const ch = supabaseClient
              .channel(topic, { config: { broadcast: { self: false } } })
              .on('broadcast', { event: 'erapor-sync' }, (msg) => {
                const body = msg?.payload as
                  | { type?: string; payload?: Record<string, unknown> }
                  | undefined;
                if (body?.type) {
                  callbackRef.current({ type: body.type, payload: body.payload });
                }
              })
              .subscribe((status) => {
                if (disposed) return;
                if (status === 'SUBSCRIBED') setConnected(true);
                if (status === 'CLOSED' || status === 'CHANNEL_ERROR') setConnected(false);
              });
            subscribedChannels.push(ch);
          }
          return;
        }

        if (cfg.mode === 'websocket') {
          startWebSocket();
          return;
        }

        // Fallback periodic refresh if neither Supabase Realtime nor WS is active
        pollTimer = setInterval(() => {
          if (document.visibilityState === 'visible') {
            callbackRef.current({ type: 'data:changed' });
          }
        }, 25000);
      } catch {
        if (!disposed) startWebSocket();
      }
    };

    init();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (ws) ws.close();
      if (supabaseClient) {
        for (const ch of subscribedChannels) {
          supabaseClient.removeChannel(ch);
        }
      }
    };
  }, [enabled, activeRole]);

  return connected;
}
