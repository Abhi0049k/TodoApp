import { FC, FormEvent, useEffect, useState } from 'react';
import { Laptop, RefreshCw, Smartphone, Unplug, Wifi } from 'lucide-react';
import {
  desktopApi,
  getSavedPairing,
  isElectronEnv,
  pairWithDesktop,
  unpairDesktop,
} from 'services/desktop-bridge';
import { PhoneSyncInfo } from 'shared/types';

interface PhoneSyncPanelProps {
  onSynced: () => Promise<void>;
}

const PhoneSyncPanel: FC<PhoneSyncPanelProps> = ({ onSynced }) => {
  const [syncInfo, setSyncInfo] = useState<PhoneSyncInfo | null>(null);
  const [desktopUrl, setDesktopUrl] = useState('http://192.168.1.10:47891');
  const [pairingCode, setPairingCode] = useState('');
  const [pairingState, setPairingState] = useState(getSavedPairing());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const loadDesktopInfo = async () => {
    if (!isElectronEnv) return;
    const info = await desktopApi.getPhoneSyncInfo();
    setSyncInfo(info);
  };

  useEffect(() => {
    void loadDesktopInfo();
  }, []);

  const handleRegenerate = async () => {
    const info = await desktopApi.regeneratePairingCode();
    setSyncInfo(info);
    setStatusMsg('Generated new pairing code. Re-pair your phone to reconnect.');
  };

  const handleMobilePair = async (e: FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    setStatusMsg(null);
    const res = await pairWithDesktop(desktopUrl, pairingCode);
    setConnecting(false);
    if (res.ok) {
      setPairingState(getSavedPairing());
      setStatusMsg(`Connected live to ${res.hostName}!`);
      await onSynced();
    } else {
      setStatusMsg(res.error ?? 'Failed to connect.');
    }
  };

  const handleDisconnect = () => {
    unpairDesktop();
    setPairingState(null);
    setStatusMsg('Disconnected from desktop.');
  };

  // Desktop View: Show QR code + LAN IP + 6-digit Pairing Code
  if (isElectronEnv) {
    return (
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <Wifi className="w-3.5 h-3.5" />
              LAN Sync Server Active
            </span>
            <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
              {syncInfo?.connectedClients ?? 0} phone connected
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Open FocusFlow on your Android phone on the same Wi-Fi and enter the URL &amp; pairing code below.
          </p>
        </div>

        {syncInfo?.qrDataUrl && (
          <div className="flex flex-col items-center p-4 rounded-xl bg-white border border-zinc-200 dark:border-zinc-800">
            <img src={syncInfo.qrDataUrl} alt="Phone pairing QR code" className="w-44 h-44" />
            <div className="mt-2 text-[11px] text-zinc-500 font-mono">{syncInfo.url}</div>
          </div>
        )}

        <div className="p-3.5 rounded-xl bg-zinc-100 dark:bg-[#161922] border border-zinc-200 dark:border-zinc-800 space-y-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Desktop Address</div>
            <div className="text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5 select-all">
              {syncInfo?.url || 'Starting...'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">6-Digit Pairing Code</div>
            <div className="text-2xl font-mono font-bold tracking-[0.25em] text-indigo-500 dark:text-indigo-400 mt-0.5 select-all">
              {syncInfo?.pairingCode || '------'}
            </div>
          </div>
        </div>

        {statusMsg && <div className="text-xs text-indigo-400">{statusMsg}</div>}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void loadDesktopInfo()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Status
          </button>
          <button
            type="button"
            onClick={() => void handleRegenerate()}
            className="px-3 py-2 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-rose-500/20 hover:text-rose-400 text-xs text-zinc-600 dark:text-zinc-400"
          >
            Reset Code
          </button>
        </div>
      </div>
    );
  }

  // Mobile / Android View: Pair with Mac Desktop
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {pairingState ? (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
            <Laptop className="w-4 h-4" />
            Synced Live with {pairingState.hostName}
          </div>
          <div className="text-[11px] font-mono text-zinc-400">{pairingState.url}</div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void onSynced()}
              className="flex-1 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold"
            >
              Sync Now
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-zinc-800 text-zinc-300 text-xs"
            >
              <Unplug className="w-3.5 h-3.5" />
              Unpair
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleMobilePair} className="space-y-3">
          <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-zinc-300 flex items-start gap-2">
            <Smartphone className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
            <span>
              Open <strong>FocusFlow</strong> on your Mac, open the <strong>Phone Sync</strong> tab, and enter the Desktop Address &amp; 6-digit code here.
            </span>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Desktop Address</label>
            <input
              type="url"
              required
              value={desktopUrl}
              onChange={(e) => setDesktopUrl(e.target.value)}
              placeholder="http://192.168.1.x:47891"
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">6-Digit Pairing Code</label>
            <input
              type="text"
              required
              value={pairingCode}
              onChange={(e) => setPairingCode(e.target.value)}
              placeholder="123456"
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-2 text-sm font-mono tracking-widest text-zinc-100 outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={connecting}
            className="w-full py-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-semibold"
          >
            {connecting ? 'Connecting...' : 'Connect to Desktop'}
          </button>
        </form>
      )}

      {statusMsg && <div className="text-xs text-indigo-400">{statusMsg}</div>}
    </div>
  );
};

export default PhoneSyncPanel;
