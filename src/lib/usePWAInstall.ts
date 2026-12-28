import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { apiRequest } from './api.ts';
import type { RoleType } from '../shared/types.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Keep captured prompt across views (LoginView -> DashboardView)
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    globalDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));

    const checkStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    setIsInstalled(checkStandalone());

    const handler = (e: Event) => {
      e.preventDefault();
      globalDeferredPrompt = e as BeforeInstallPromptEvent;
      setDeferredPrompt(globalDeferredPrompt);
    };
    const installedHandler = () => {
      globalDeferredPrompt = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', installedHandler);

    // Watch Service Worker updates so installed PWA updates automatically without reinstall
    let onControllerChange: (() => void) | null = null;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (!reg) return;
        if (reg.waiting) setUpdateAvailable(true);
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              setUpdateAvailable(true);
            }
          });
        });
      });

      let refreshed = false;
      onControllerChange = () => {
        if (refreshed) return;
        refreshed = true;
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installedHandler);
      if (onControllerChange && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const promptObj = deferredPrompt || globalDeferredPrompt;
    if (!promptObj) return false;
    await promptObj.prompt();
    const { outcome } = await promptObj.userChoice;
    if (outcome === 'accepted') {
      globalDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const applyAppUpdate = useCallback(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        } else {
          window.location.reload();
        }
      });
    } else {
      window.location.reload();
    }
  }, []);

  const canPrompt = Boolean(deferredPrompt || globalDeferredPrompt);

  return {
    canPrompt,
    isInstallable: canPrompt,
    isInstalled,
    isIOS,
    isAndroid,
    updateAvailable,
    promptInstall,
    install: promptInstall,
    applyAppUpdate,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return isOnline;
}

interface RealtimeConfig {
  mode: 'supabase' | 'websocket' | 'polling';
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  channel?: string;
  channels?: string[];
}

export function useRealtimeSync(
  enabled: boolean,
  activeRole: RoleType | undefined,
  onEvent: (event: { type: string; payload?: Record<string, unknown> }) => void
) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;

    let closed = false;
    let ws: WebSocket | null = null;
    let supabaseClient: SupabaseClient | null = null;
    const supabaseChannels: RealtimeChannel[] = [];
    let pollTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const triggerDebouncedEvent = (type: string, payload?: Record<string, unknown>) => {
      if (closed) return;
      onEventRef.current({ type, payload });
    };

    const startPollingFallback = () => {
      if (pollTimer) window.clearInterval(pollTimer);
      pollTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          triggerDebouncedEvent('sync:poll', {});
        }
      }, 90000);
    };

    const connectWebSocket = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        ws = new WebSocket(`${proto}//${window.location.host}/ws`);
        ws.onmessage = (msg) => {
          try {
            const parsed = JSON.parse(msg.data);
            if (parsed?.type && parsed.type !== 'connected') {
              triggerDebouncedEvent(parsed.type, parsed.payload);
            }
          } catch {
            // ignore malformed message
          }
        };
        ws.onclose = () => {
          if (!closed) {
            reconnectTimer = window.setTimeout(connectWebSocket, 5000);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        startPollingFallback();
      }
    };

    apiRequest<RealtimeConfig>('/realtime/config')
      .then(async (cfg) => {
        if (closed) return;
        const channelsToJoin =
          Array.isArray(cfg?.channels) && cfg.channels.length > 0
            ? cfg.channels
            : cfg?.channel
            ? [cfg.channel]
            : ['erapor-pqps-sync'];

        if (cfg?.mode === 'supabase' && cfg.supabaseUrl && cfg.supabaseAnonKey) {
          const { createClient } = await import('@supabase/supabase-js');
          if (closed) return;
          supabaseClient = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });

          for (const channelName of channelsToJoin) {
            const ch = supabaseClient
              .channel(channelName)
              .on('broadcast', { event: 'erapor_event' }, (msg) => {
                const body = msg?.payload as
                  | { type?: string; payload?: Record<string, unknown> }
                  | undefined;
                if (body?.type) {
                  triggerDebouncedEvent(body.type, body.payload);
                }
              })
              .subscribe();
            supabaseChannels.push(ch);
          }

          startPollingFallback();
        } else if (cfg?.mode === 'websocket') {
          connectWebSocket();
        } else {
          startPollingFallback();
        }
      })
      .catch(() => {
        if (!closed) startPollingFallback();
      });

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pollTimer) window.clearInterval(pollTimer);
      ws?.close();
      if (supabaseClient) {
        for (const ch of supabaseChannels) {
          supabaseClient.removeChannel(ch);
        }
      }
    };
  }, [enabled, activeRole]);
}
