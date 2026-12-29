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
  mode: 'manual' | 'supabase' | 'websocket' | 'polling';
  lowDataMode?: boolean;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  channel?: string;
  channels?: string[];
}

export function useRealtimeSync(
  enabled: boolean,
  activeRole: RoleType | undefined,
  onEvent: (event: { type: string; payload?: Record<string, unknown> }) => void,
  lowDataMode = true
) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    // Low Data Mode (default ON): zero automatic polling, zero background realtime network calls.
    // Data refreshes on page open, after saving, or when user presses the Refresh button.
    if (!enabled || lowDataMode) return;

    let closed = false;
    let ws: WebSocket | null = null;
    let supabaseClient: SupabaseClient | null = null;
    const supabaseChannels: RealtimeChannel[] = [];
    let pollTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let pollingActive = false;

    const triggerDebouncedEvent = (type: string, payload?: Record<string, unknown>) => {
      if (closed) return;
      onEventRef.current({ type, payload });
    };

    const stopPolling = () => {
      if (pollTimer) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const startPollingFallback = () => {
      pollingActive = true;
      stopPolling();
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      pollTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          triggerDebouncedEvent('sync:poll', {});
        }
      }, 180000);
    };

    const handleVisibilityChange = () => {
      if (closed) return;
      if (document.visibilityState !== 'visible') {
        stopPolling();
      } else if (pollingActive && navigator.onLine) {
        startPollingFallback();
      }
    };

    const handleOffline = () => stopPolling();
    const handleOnline = () => {
      if (!closed && pollingActive && document.visibilityState === 'visible') {
        startPollingFallback();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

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
          if (!closed && document.visibilityState === 'visible') {
            reconnectTimer = window.setTimeout(connectWebSocket, 10000);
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
        if (closed || cfg?.mode === 'manual' || cfg?.lowDataMode) return;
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
          // Do NOT run duplicate polling alongside Supabase Realtime
        } else if (cfg?.mode === 'websocket') {
          connectWebSocket();
        } else {
          startPollingFallback();
        }
      })
      .catch(() => {
        // Stay silent in low-bandwidth mode instead of aggressive polling
      });

    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      stopPolling();
      ws?.close();
      if (supabaseClient) {
        for (const ch of supabaseChannels) {
          supabaseClient.removeChannel(ch);
        }
      }
    };
  }, [enabled, activeRole, lowDataMode]);
}
