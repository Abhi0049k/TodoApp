import { FC, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CheckCircle2,
  Cloud,
  Laptop,
  RefreshCw,
  Smartphone,
  Unplug,
  Wifi,
  X,
} from 'lucide-react';
import {
  desktopApi,
  getSavedPairing,
  isElectronEnv,
  pairWithDesktop,
  syncWithSupabaseCloud,
  testDesktopConnection,
  unpairDesktop,
} from 'services/desktop-bridge';
import {
  getSupabaseConfig,
  isSupabaseConfigured,
  saveSupabaseConfig,
  testSupabaseConnection,
} from 'services/supabase-sync';
import { PhoneSyncInfo } from 'shared/types';

interface PhoneSyncPanelProps {
  onSynced: () => Promise<void>;
}

const PhoneSyncPanel: FC<PhoneSyncPanelProps> = ({ onSynced }) => {
  const [syncInfo, setSyncInfo] = useState<PhoneSyncInfo | null>(null);
  const [desktopIp, setDesktopIp] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [pairingState, setPairingState] = useState(getSavedPairing());
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(
    null,
  );
  const [connecting, setConnecting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [cloudCfg] = useState(getSupabaseConfig());
  const [cloudStatus, setCloudStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);

  const handleCloudSyncNow = async () => {
    setCloudSyncing(true);
    setCloudStatus(null);
    saveSupabaseConfig(cloudCfg);
    const check = await testSupabaseConnection();
    if (!check.ok) {
      setCloudSyncing(false);
      setCloudStatus({ ok: false, msg: check.error ?? 'Supabase connection failed.' });
      return;
    }
    await syncWithSupabaseCloud();
    await onSynced();
    setCloudSyncing(false);
    setCloudStatus({ ok: true, msg: 'Live Cloud Sync active across Mac & Android (5G / Wi-Fi)!' });
  };

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopScanner = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  useEffect(() => {
    return () => stopScanner();
  }, [stopScanner]);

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
    setStatusMsg({
      type: 'info',
      text: 'Generated new pairing code. Re-scan or enter the new code on your phone.',
    });
  };

  const completePairing = useCallback(
    async (url: string, codeOrToken: string) => {
      setConnecting(true);
      setStatusMsg(null);
      const res = await pairWithDesktop(url, codeOrToken);
      setConnecting(false);
      if (res.ok) {
        setPairingState(getSavedPairing());
        setStatusMsg({ type: 'ok', text: `Connected live to ${res.hostName}!` });
        await onSynced();
      } else {
        setStatusMsg({ type: 'err', text: res.error ?? 'Failed to connect.' });
      }
    },
    [onSynced],
  );

  const startQrScanner = async () => {
    setStatusMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusMsg({
        type: 'err',
        text: 'Camera API unavailable here. Use the quick IP + 6-digit code below.',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScanning(true);

      const tick = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(imageData.data, imageData.width, imageData.height);
            if (code?.data) {
              try {
                const payload = JSON.parse(code.data) as {
                  app?: string;
                  url?: string;
                  token?: string;
                  code?: string;
                };
                if (payload.app === 'focusflow' && payload.url && (payload.token || payload.code)) {
                  stopScanner();
                  void completePairing(payload.url, payload.token ?? payload.code ?? '');
                  return;
                }
              } catch {
                // Ignore non-FocusFlow QR codes
              }
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
        rafRef.current = requestAnimationFrame(tick);
      }, 100);
    } catch {
      setStatusMsg({
        type: 'err',
        text: 'Camera permission denied. Allow camera access or enter the Mac IP & 6-digit code below.',
      });
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setStatusMsg(null);
    const res = await testDesktopConnection(desktopIp);
    setTesting(false);
    if (res.ok) {
      setStatusMsg({
        type: 'ok',
        text: `Reachable! Found FocusFlow on ${res.hostName}. Now enter the 6-digit code and tap Connect.`,
      });
    } else {
      setStatusMsg({ type: 'err', text: res.error ?? 'Could not reach desktop.' });
    }
  };

  const handleMobilePair = async (e: FormEvent) => {
    e.preventDefault();
    await completePairing(desktopIp, pairingCode);
  };

  const handleDisconnect = () => {
    unpairDesktop();
    setPairingState(null);
    setStatusMsg({ type: 'info', text: 'Disconnected from desktop.' });
  };

  // Desktop View: Cloud Sync (Anywhere) + Local LAN QR Code
  if (isElectronEnv) {
    return (
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Supabase Cloud Sync Card */}
        <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 flex items-center gap-1.5">
              <Cloud className="w-3.5 h-3.5" />
              Supabase Cloud Sync (Anywhere)
            </span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
              {isSupabaseConfigured() ? 'Configured' : 'Off'}
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Syncs Mac &amp; Android over 5G or any Wi-Fi automatically — even when your Mac is asleep.
          </p>
          <button
            type="button"
            disabled={cloudSyncing}
            onClick={() => void handleCloudSyncNow()}
            className="w-full py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-spin' : ''}`} />
            {cloudSyncing ? 'Syncing with Supabase...' : 'Test & Sync Cloud Now'}
          </button>
          {cloudStatus && (
            <div
              className={`text-[11px] px-2.5 py-1.5 rounded-lg ${
                cloudStatus.ok
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
              }`}
            >
              {cloudStatus.msg}
            </div>
          )}
        </div>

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
            On your Android phone (same Wi-Fi), open <strong>Sync</strong> and scan the QR code — or enter just the IP &amp; 6-digit code.
          </p>
        </div>

        {syncInfo?.qrDataUrl && (
          <div className="flex flex-col items-center p-4 rounded-xl bg-white border border-zinc-200 dark:border-zinc-800">
            <img src={syncInfo.qrDataUrl} alt="Phone pairing QR code" className="w-48 h-48" />
            <div className="mt-2 text-xs text-zinc-700 font-mono font-semibold">{syncInfo.ip}</div>
          </div>
        )}

        <div className="p-3.5 rounded-xl bg-zinc-100 dark:bg-[#161922] border border-zinc-200 dark:border-zinc-800 space-y-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Mac Wi-Fi IP</div>
            <div className="text-sm font-mono font-bold text-zinc-900 dark:text-zinc-100 mt-0.5 select-all">
              {syncInfo?.ip || 'Starting...'}
              <span className="text-xs font-normal text-zinc-500">:{syncInfo?.port ?? 47891}</span>
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">6-Digit Pairing Code</div>
            <div className="text-2xl font-mono font-bold tracking-[0.25em] text-indigo-500 dark:text-indigo-400 mt-0.5 select-all">
              {syncInfo?.pairingCode || '------'}
            </div>
          </div>
        </div>

        {statusMsg && (
          <div className="text-xs px-3 py-2 rounded-lg bg-indigo-500/15 text-indigo-400">
            {statusMsg.text}
          </div>
        )}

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

  // Mobile / Android View: Supabase Cloud Sync + Optional LAN Wi-Fi Pairing
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {/* Supabase Cloud Sync Card */}
      <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 flex items-center gap-1.5">
            <Cloud className="w-4 h-4" />
            Supabase Cloud Sync (5G / Wi-Fi)
          </span>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
            {isSupabaseConfigured() ? 'Active' : 'Not Set'}
          </span>
        </div>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          Your phone syncs directly with your Supabase Postgres database — no same-Wi-Fi pairing needed!
        </p>
        <button
          type="button"
          disabled={cloudSyncing}
          onClick={() => void handleCloudSyncNow()}
          className="w-full py-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-spin' : ''}`} />
          {cloudSyncing ? 'Syncing...' : 'Sync with Cloud Now'}
        </button>
        {cloudStatus && (
          <div
            className={`text-[11px] px-2.5 py-1.5 rounded-lg ${
              cloudStatus.ok
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
            }`}
          >
            {cloudStatus.msg}
          </div>
        )}
      </div>

      {pairingState ? (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
          <div className="flex items-center gap-2 text-emerald-500 dark:text-emerald-400 text-sm font-semibold">
            <Laptop className="w-4 h-4" />
            Connected to {pairingState.hostName}
          </div>
          <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
            {pairingState.url}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void onSynced()}
              className="flex-1 py-2.5 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold"
            >
              Sync Now
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1 px-3 py-2.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs"
            >
              <Unplug className="w-3.5 h-3.5" />
              Unpair
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 1-Tap QR Scanner */}
          {scanning ? (
            <div className="relative rounded-2xl overflow-hidden bg-black border border-indigo-500/50">
              <video ref={videoRef} playsInline muted className="w-full h-64 object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              <button
                type="button"
                onClick={stopScanner}
                className="absolute top-3 right-3 p-2 rounded-full bg-black/70 text-white"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="absolute bottom-3 inset-x-3 text-center text-xs bg-black/70 text-white py-1.5 px-3 rounded-lg">
                Point camera at the QR code on FocusFlow Desktop
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void startQrScanner()}
              className="w-full py-3.5 px-4 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm"
            >
              <Camera className="w-4 h-4" />
              Scan QR Code on Mac
            </button>
          )}

          <div className="flex items-center gap-3 text-[11px] text-zinc-500">
            <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
            <span>or enter Mac IP &amp; code</span>
            <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
          </div>

          <form onSubmit={handleMobilePair} className="space-y-3">
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Mac Wi-Fi IP (shown on Mac Sync tab)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={desktopIp}
                  onChange={(e) => setDesktopIp(e.target.value)}
                  placeholder="e.g. 192.168.1.12"
                  className="flex-1 bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-2.5 text-sm font-mono text-zinc-900 dark:text-zinc-100 outline-none"
                />
                <button
                  type="button"
                  disabled={testing || !desktopIp.trim()}
                  onClick={() => void handleTestConnection()}
                  className="px-3 py-2 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 disabled:opacity-40 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                >
                  {testing ? 'Testing...' : 'Test'}
                </button>
              </div>
              <p className="text-[10px] text-zinc-500 mt-1">
                No need to type <code className="text-zinc-400">http://</code> or port <code className="text-zinc-400">:47891</code> — we add it automatically.
              </p>
            </div>

            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                6-Digit Pairing Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={pairingCode}
                onChange={(e) => setPairingCode(e.target.value)}
                placeholder="123456"
                className="w-full bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-2.5 text-base font-mono tracking-[0.2em] text-zinc-900 dark:text-zinc-100 outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={connecting}
              className="w-full py-2.5 rounded-lg bg-zinc-900 dark:bg-indigo-500/20 border border-zinc-700 dark:border-indigo-500/40 hover:bg-indigo-500 hover:text-white text-white dark:text-indigo-200 text-xs font-semibold transition-colors"
            >
              {connecting ? 'Connecting...' : 'Connect to Desktop'}
            </button>
          </form>

          <div className="p-3 rounded-xl bg-zinc-100 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400 flex items-start gap-2">
            <Smartphone className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
            <span>
              Both devices must be on the <strong>same Wi-Fi network</strong>. If Test fails, make sure macOS Firewall allows incoming connections for Electron/FocusFlow.
            </span>
          </div>
        </>
      )}

      {statusMsg && (
        <div
          className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
              : statusMsg.type === 'err'
                ? 'bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300'
                : 'bg-indigo-500/15 border border-indigo-500/30 text-indigo-600 dark:text-indigo-300'
          }`}
        >
          {statusMsg.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{statusMsg.text}</span>
        </div>
      )}
    </div>
  );
};

export default PhoneSyncPanel;
