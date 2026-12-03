import { FC } from 'react';
import {
  Archive,
  BarChart3,
  Calendar,
  Command,
  Moon,
  Repeat,
  Settings,
  Smartphone,
  Sparkles,
  Sun,
} from 'lucide-react';
import { AppSettings } from 'shared/types';

export type NavTab =
  | 'today'
  | 'calendar'
  | 'recurring'
  | 'archive'
  | 'analytics'
  | 'ai'
  | 'sync'
  | 'settings';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenCommandPalette: () => void;
  onOpenShutdown: () => void;
  onEnterFocusMode: () => void;
  onToggleTheme: () => void;
  todayPendingCount: number;
  settings: AppSettings;
}

const Sidebar: FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  onOpenCommandPalette,
  onOpenShutdown,
  onEnterFocusMode,
  onToggleTheme,
  todayPendingCount,
  settings,
}) => {
  const navItems: { id: NavTab; label: string; icon: typeof Sun; badge?: number }[] = [
    { id: 'today', label: 'Today', icon: Sun, badge: todayPendingCount || undefined },
    { id: 'calendar', label: 'Calendar', icon: Calendar },
    { id: 'recurring', label: 'Daily & Recurring', icon: Repeat },
    { id: 'archive', label: 'History & Missed', icon: Archive },
    { id: 'analytics', label: 'Focus Insights', icon: BarChart3 },
    { id: 'ai', label: 'Gemini AI', icon: Sparkles },
    { id: 'sync', label: 'Phone Sync', icon: Smartphone },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const mobileNavItems = [
    { id: 'today' as NavTab, label: 'Today', icon: Sun },
    { id: 'calendar' as NavTab, label: 'Calendar', icon: Calendar },
    { id: 'ai' as NavTab, label: 'Gemini', icon: Sparkles },
    { id: 'sync' as NavTab, label: 'Sync', icon: Smartphone },
    { id: 'settings' as NavTab, label: 'Settings', icon: Settings },
  ];

  const isMacDesktop =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-60 shrink-0 bg-white dark:bg-[#12141a] border-r border-zinc-200 dark:border-zinc-800/80 flex-col select-none">
        {/* macOS traffic light safe drag region */}
        <div
          className={`h-12 drag-region flex items-center justify-between ${
            isMacDesktop ? 'pl-20' : 'pl-4'
          } pr-3 border-b border-zinc-200 dark:border-zinc-800/60`}
        >
          <div className="flex items-center gap-2 no-drag">
            <img
              src="./app-icon.png"
              alt="FocusFlow"
              className="w-5 h-5 rounded-md shadow-xs"
            />
            <span className="text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              FocusFlow
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            title={`Switch to ${settings.theme === 'dark' ? 'Light' : 'Dark'} mode`}
            className="no-drag p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            {settings.theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Quick Capture trigger */}
        <div className="p-3">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-900/90 hover:bg-zinc-200/80 dark:hover:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Command className="w-3.5 h-3.5" />
              Quick capture...
            </span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 rounded border border-zinc-200 dark:border-zinc-700">
              {isMacDesktop ? '⌘K' : 'Ctrl+K'}
            </kbd>
          </button>
        </div>

        {/* Main Navigation */}
        <nav className="flex-1 px-2.5 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Status & Focus Mode / Shutdown Ritual */}
        <div className="p-3 space-y-2 border-t border-zinc-200 dark:border-zinc-800/70">
          <button
            type="button"
            onClick={onEnterFocusMode}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Enter Focus Mode
          </button>

          <button
            type="button"
            onClick={onOpenShutdown}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-900/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
          >
            <Moon className="w-3.5 h-3.5 text-amber-500" />
            End-of-Day Review
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/50 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 text-xs transition-colors"
          >
            <span className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400 truncate">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {settings.googleConnected ? settings.googleEmail || 'GCal Synced' : 'Connect Calendar'}
              </span>
            </span>
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                settings.googleConnected ? 'bg-emerald-400' : 'bg-zinc-400 dark:bg-zinc-600'
              }`}
            />
          </button>
        </div>
      </aside>

      {/* Mobile / iOS & Android Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-[#12141a] border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-around pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] px-1">
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium ${
                active ? 'text-indigo-500 dark:text-indigo-400' : 'text-zinc-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </nav>
    </>
  );
};

export default Sidebar;
