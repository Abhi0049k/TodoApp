import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { getSavedPairing, updatePairedDesktopUrl } from 'services/desktop-bridge';

export interface DiscoveredDesktop {
  host: string;
  port: number;
  url: string;
  deviceId: string;
  hostName: string;
}

interface LanDiscoveryPluginInterface {
  startDiscovery(): Promise<{ started: boolean }>;
  stopDiscovery(): Promise<{ stopped: boolean }>;
  addListener(
    eventName: 'desktopDiscovered',
    listenerFunc: (desktop: DiscoveredDesktop) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeLanDiscovery = registerPlugin<LanDiscoveryPluginInterface>('LanDiscovery');
const isAndroidNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/**
 * Starts mDNS/NSD discovery on Android so a previously paired MacBook automatically
 * reconnects even when its Wi-Fi IP changes across networks.
 */
export function startPairedDesktopAutoDiscovery(onReconnected?: () => void): () => void {
  if (!isAndroidNative) {
    return () => {};
  }

  let listenerHandle: PluginListenerHandle | null = null;
  let active = true;

  void (async () => {
    try {
      listenerHandle = await NativeLanDiscovery.addListener('desktopDiscovered', (desktop) => {
        if (!active || !desktop?.url) {
          return;
        }
        const saved = getSavedPairing();
        if (!saved) {
          return;
        }
        const idMatches = Boolean(saved.deviceId && desktop.deviceId && saved.deviceId === desktop.deviceId);
        const hostMatches = Boolean(
          !saved.deviceId &&
            saved.hostName &&
            desktop.hostName &&
            saved.hostName.toLowerCase() === desktop.hostName.toLowerCase(),
        );
        if (idMatches || hostMatches) {
          const changed = updatePairedDesktopUrl(desktop.url, desktop.hostName, desktop.deviceId);
          if (changed) {
            onReconnected?.();
          }
        }
      });
      if (active) {
        await NativeLanDiscovery.startDiscovery();
      }
    } catch {
      // Ignore if native NSD plugin unavailable
    }
  })();

  return () => {
    active = false;
    void listenerHandle?.remove();
    void NativeLanDiscovery.stopDiscovery().catch(() => {});
  };
}
