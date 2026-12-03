import { FC } from 'react';
import { Award, CheckCircle2, Clock, Flame, Target } from 'lucide-react';
import { AnalyticsSummary } from 'shared/types';
import { formatMinutesShort } from 'utils/task-parser';

interface AnalyticsViewProps {
  analytics: AnalyticsSummary | null;
}

const AnalyticsView: FC<AnalyticsViewProps> = ({ analytics }) => {
  if (!analytics) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">
        Loading focus insights...
      </div>
    );
  }

  const maxMinutes = Math.max(30, ...analytics.dailyFocusMinutes.map((d) => d.minutes));
  const completedSeries = analytics.dailyCompletedCounts ?? [];
  const maxCompleted = Math.max(4, ...completedSeries.map((d) => d.count));

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-7 py-6 max-w-4xl space-y-6 pb-20 md:pb-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
          7-Day Local Telemetry
        </p>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">Focus Insights</h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          Computed 100% locally from your SQLite database — never leaves your Mac.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 shadow-xs">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <Clock className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            Focus Time (7d)
          </div>
          <div className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-2">
            {formatMinutesShort(analytics.totalFocusMinutesThisWeek)}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 shadow-xs">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            Completed (7d)
          </div>
          <div className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-2">
            {analytics.totalCompletedThisWeek}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 shadow-xs">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <Target className="w-4 h-4 text-sky-500 dark:text-sky-400" />
            Estimate Accuracy
          </div>
          <div className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-2">
            {analytics.estimationAccuracyPercent !== null
              ? `${analytics.estimationAccuracyPercent}%`
              : '—'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 shadow-xs">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <Award className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            Top Habit Streak
          </div>
          <div className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-2">
            {analytics.topStreak}d
          </div>
        </div>
      </div>

      {/* 7-Day Completed Tasks Bar Chart */}
      {completedSeries.length > 0 && (
        <div className="p-5 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Daily Completed Tasks
            </h2>
            <span className="text-[11px] text-zinc-500">Last 7 days</span>
          </div>

          <div className="grid grid-cols-7 gap-3 items-end h-36 pt-4">
            {completedSeries.map((day) => {
              const heightPct =
                day.count > 0 ? Math.max(10, Math.round((day.count / maxCompleted) * 100)) : 4;
              const label = new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US', {
                weekday: 'short',
              });
              return (
                <div key={day.date} className="flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                    {day.count > 0 ? day.count : ''}
                  </span>
                  <div className="w-full max-w-[36px] bg-zinc-100 dark:bg-zinc-900 rounded-t-md h-full flex items-end overflow-hidden">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        day.count > 0
                          ? 'bg-emerald-500/85 hover:bg-emerald-400'
                          : 'bg-zinc-200 dark:bg-zinc-800'
                      }`}
                      style={{ height: `${heightPct}%` }}
                      title={`${day.date}: ${day.count} completed`}
                    />
                  </div>
                  <span className="text-[10px] text-zinc-500">{label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 7-Day Focus Bar Chart */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 space-y-4 shadow-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Daily Focus Minutes
          </h2>
          <span className="text-[11px] text-zinc-500">Last 7 days</span>
        </div>

        <div className="grid grid-cols-7 gap-3 items-end h-44 pt-4">
          {analytics.dailyFocusMinutes.map((day) => {
            const heightPct = Math.max(4, Math.round((day.minutes / maxMinutes) * 100));
            const label = new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US', {
              weekday: 'short',
            });
            return (
              <div key={day.date} className="flex flex-col items-center gap-2 h-full justify-end">
                <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                  {day.minutes > 0 ? `${day.minutes}m` : ''}
                </span>
                <div className="w-full max-w-[36px] bg-zinc-100 dark:bg-zinc-900 rounded-t-md h-full flex items-end overflow-hidden">
                  <div
                    className="w-full bg-indigo-500/85 hover:bg-indigo-400 rounded-t-md transition-all"
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="text-[11px] text-zinc-500">{label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Lifecycle Breakdown */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 space-y-3 shadow-xs">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Completion by Task Lifecycle (7d)
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-amber-600 dark:text-amber-300 font-medium">Day-Bound Done</div>
            <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1">
              {analytics.completedByLifecycle.day_bound}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-sky-600 dark:text-sky-300 font-medium">Carry-Over Done</div>
            <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1">
              {analytics.completedByLifecycle.carry_over}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-emerald-600 dark:text-emerald-300 font-medium">Recurring Done</div>
            <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1">
              {analytics.completedByLifecycle.recurring}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-rose-600 dark:text-rose-300 font-medium flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              Day-Bound Missed
            </div>
            <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1">
              {analytics.expiredDayBoundCount}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AnalyticsView;
