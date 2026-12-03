import { FC, useEffect, useState } from 'react';
import {
  Calendar,
  Database,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { desktopApi } from 'services/desktop-bridge';
import { AppSettings } from 'shared/types';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onCalendarChanged: () => Promise<void>;
}

const SettingsView: FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onCalendarChanged,
}) => {
  const [clientId, setClientId] = useState(settings.googleClientId);
  const [clientSecret, setClientSecret] = useState(settings.googleClientSecret);
  const [geminiKey, setGeminiKey] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [dbPath, setDbPath] = useState('');

  useEffect(() => {
    setClientId(settings.googleClientId);
    setClientSecret(settings.googleClientSecret);
  }, [settings.googleClientId, settings.googleClientSecret]);

  useEffect(() => {
    void desktopApi.getDatabasePath().then(setDbPath);
  }, []);

  const handleSaveGeminiKey = async () => {
    if (!geminiKey.trim()) return;
    const res = await desktopApi.saveGeminiApiKey(geminiKey.trim());
    setGeminiKey('');
    if (res.configured) {
      await onUpdateSettings({ geminiConfigured: true });
      setStatusMsg('Gemini API key saved securely in your macOS Keychain.');
    }
  };

  const handleClearGeminiKey = async () => {
    await desktopApi.clearGeminiApiKey();
    await onUpdateSettings({ geminiConfigured: false });
    setStatusMsg('Gemini API key removed.');
  };

  const handleConnectGoogle = async () => {
    setConnecting(true);
    setStatusMsg(null);
    await onUpdateSettings({
      googleClientId: clientId.trim(),
      googleClientSecret: clientSecret.trim(),
    });
    const res = await desktopApi.connectGoogleCalendar();
    setConnecting(false);
    if (res.connected) {
      setStatusMsg(`Connected as ${res.email || 'Google Account'}. Syncing today's events...`);
      await onCalendarChanged();
    } else {
      setStatusMsg(res.error ?? 'Failed to connect Google Calendar.');
    }
  };

  const handleDisconnectGoogle = async () => {
    await desktopApi.disconnectGoogleCalendar();
    setStatusMsg('Disconnected Google Calendar.');
    await onCalendarChanged();
  };

  const handleExport = async (format: 'json' | 'csv') => {
    const res = await desktopApi.exportData(format);
    if (res.path) {
      setStatusMsg(`Backup exported to ${res.path}`);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-7 py-6 max-w-3xl space-y-6 pb-20 md:pb-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">Preferences</p>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">
          Settings &amp; Integrations
        </h1>
      </div>

      {statusMsg && (
        <div className="px-4 py-3 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-xs text-indigo-700 dark:text-indigo-200">
          {statusMsg}
        </div>
      )}

      {/* Gemini AI Assistant */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-500" />
              Gemini AI Assistant
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Chat with Gemini Flash-Lite to create, schedule, and prioritize tasks directly in FocusFlow.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              settings.geminiConfigured
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {settings.geminiConfigured ? 'Connected' : 'Not Set'}
          </span>
        </div>

        <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400 space-y-1">
          <div className="font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
            <ExternalLink className="w-3.5 h-3.5" />
            Get your free Gemini API key in 30 seconds:
          </div>
          <p>
            1. Visit <strong>aistudio.google.com/apikey</strong> and sign in with your Google account.
          </p>
          <p>
            2. Click <strong>Create API key</strong>, paste it below — it is encrypted locally in your macOS Keychain.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={geminiKey}
            onChange={(e) => setGeminiKey(e.target.value)}
            placeholder={
              settings.geminiConfigured
                ? '•••••••••••••••• (enter new key to replace)'
                : 'AIzaSy...'
            }
            className="flex-1 min-w-[200px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-violet-500 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-zinc-200 outline-none"
          />
          <button
            type="button"
            onClick={handleSaveGeminiKey}
            disabled={!geminiKey.trim()}
            className="px-4 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-40 text-white text-xs font-semibold"
          >
            Save Key
          </button>
          {settings.geminiConfigured && (
            <button
              type="button"
              onClick={handleClearGeminiKey}
              className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-rose-500/20 hover:text-rose-400 text-zinc-600 dark:text-zinc-300 text-xs"
            >
              Remove
            </button>
          )}
        </div>
      </section>

      {/* Google Calendar Integration */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-500" />
              Google Calendar (Two-Way Sync)
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Optional OAuth connection. Tokens are encrypted in your system keychain via Electron safeStorage.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              settings.googleConnected
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {settings.googleConnected ? 'Connected' : 'Not Connected'}
          </span>
        </div>

        <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400 space-y-1">
          <div className="font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
            <ExternalLink className="w-3.5 h-3.5" />
            Quick 2-minute Google Cloud Desktop OAuth setup:
          </div>
          <p>
            1. Open Google Cloud Console → APIs &amp; Services → Enable <strong>Google Calendar API</strong>.
          </p>
          <p>
            2. Create Credentials → <strong>OAuth Client ID</strong> → Application type:{' '}
            <strong>Desktop app</strong>.
          </p>
          <p>3. Paste your Client ID &amp; Client Secret below, then click Connect.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Google OAuth Client ID
            </label>
            <input
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="xxxx.apps.googleusercontent.com"
              className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-zinc-200 outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Google OAuth Client Secret
            </label>
            <input
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder="GOCSPX-..."
              className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-zinc-200 outline-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {settings.googleConnected ? (
            <>
              <button
                type="button"
                onClick={onCalendarChanged}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Sync Now
              </button>
              <button
                type="button"
                onClick={handleDisconnectGoogle}
                className="px-3.5 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-rose-500/20 hover:text-rose-400 text-zinc-600 dark:text-zinc-300 text-xs font-medium"
              >
                Disconnect ({settings.googleEmail || 'Account'})
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={connecting}
              onClick={handleConnectGoogle}
              className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {connecting ? 'Waiting for browser authorization...' : 'Connect Google Calendar'}
            </button>
          )}
        </div>
      </section>

      {/* Desktop & Focus Timer Settings */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 space-y-4">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Desktop &amp; Focus Timer
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Pomodoro Focus (min)
            </label>
            <input
              type="number"
              min={5}
              max={120}
              value={settings.pomodoroFocusMinutes}
              onChange={(e) =>
                void onUpdateSettings({ pomodoroFocusMinutes: Number(e.target.value) })
              }
              className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-zinc-200 outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Break Duration (min)
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={settings.pomodoroBreakMinutes}
              onChange={(e) =>
                void onUpdateSettings({ pomodoroBreakMinutes: Number(e.target.value) })
              }
              className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-zinc-200 outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Global Quick-Capture
            </label>
            <input
              type="text"
              value={settings.globalShortcut}
              onChange={(e) => void onUpdateSettings({ globalShortcut: e.target.value })}
              className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-200 outline-none"
            />
          </div>
        </div>

        <label className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800/70 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
              Launch at macOS Login (24/7 Tray)
            </div>
            <div className="text-[11px] text-zinc-500">
              Automatically starts FocusFlow in the menu bar when you turn on your Mac.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.launchAtLogin}
            onChange={(e) => void onUpdateSettings({ launchAtLogin: e.target.checked })}
            className="w-4 h-4 accent-indigo-500"
          />
        </label>
      </section>

      {/* Local SQLite Storage & Backups */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-500" />
            Local-First SQLite Storage
          </h2>
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            100% Local · No Account Needed
          </span>
        </div>

        <div className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 break-all">
          {dbPath}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs text-zinc-800 dark:text-zinc-200"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON Backup
          </button>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs text-zinc-800 dark:text-zinc-200"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </section>
    </div>
  );
};

export default SettingsView;
