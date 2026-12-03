import { FC, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { getTodayDateString } from 'utils/task-parser';

interface DatePickerPopoverProps {
  selectedDate: string;
  onSelectDate: (date: string) => void;
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function toDateStr(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function buildMonthGrid(year: number, monthIndex: number): { dateStr: string; inMonth: boolean; day: number }[] {
  const firstDay = new Date(year, monthIndex, 1);
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIndex, 0).getDate();

  const cells: { dateStr: string; inMonth: boolean; day: number }[] = [];

  for (let i = startOffset - 1; i >= 0; i -= 1) {
    const day = prevMonthDays - i;
    const prevDate = new Date(year, monthIndex - 1, day);
    cells.push({
      dateStr: toDateStr(prevDate.getFullYear(), prevDate.getMonth(), day),
      inMonth: false,
      day,
    });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({
      dateStr: toDateStr(year, monthIndex, day),
      inMonth: true,
      day,
    });
  }

  const remaining = (7 - (cells.length % 7)) % 7;
  for (let day = 1; day <= remaining; day += 1) {
    const nextDate = new Date(year, monthIndex + 1, day);
    cells.push({
      dateStr: toDateStr(nextDate.getFullYear(), nextDate.getMonth(), day),
      inMonth: false,
      day,
    });
  }

  return cells;
}

const DatePickerPopover: FC<DatePickerPopoverProps> = ({ selectedDate, onSelectDate }) => {
  const [open, setOpen] = useState(false);
  const parsed = useMemo(() => new Date(`${selectedDate}T12:00:00`), [selectedDate]);
  const [viewYear, setViewYear] = useState(parsed.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed.getMonth());
  const containerRef = useRef<HTMLDivElement>(null);
  const todayStr = getTodayDateString();

  useEffect(() => {
    if (open) {
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
  }, [open, parsed]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const monthLabel = useMemo(
    () =>
      new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
    [viewYear, viewMonth],
  );

  const cells = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const stepMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Open quick date-jump calendar"
        className={`p-1 rounded-md transition-colors ${
          open
            ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-300'
            : 'hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500'
        }`}
      >
        <CalendarIcon className="w-4 h-4" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 z-50 w-72 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800 shadow-xl p-3">
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              className="p-1 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
              title="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              className="p-1 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
              title="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center mb-1">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="text-[10px] font-medium text-zinc-400 py-0.5">
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell) => {
              const isSelected = cell.dateStr === selectedDate;
              const isToday = cell.dateStr === todayStr;
              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => {
                    onSelectDate(cell.dateStr);
                    setOpen(false);
                  }}
                  className={`h-8 rounded-lg text-xs font-medium transition-colors ${
                    isSelected
                      ? 'bg-indigo-500 text-white font-semibold'
                      : isToday
                        ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/40'
                        : cell.inMonth
                          ? 'text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          : 'text-zinc-400 dark:text-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="mt-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                onSelectDate(todayStr);
                setOpen(false);
              }}
              className="text-[11px] font-semibold text-indigo-500 dark:text-indigo-400 hover:underline"
            >
              Jump to Today
            </button>
            <span className="text-[10px] text-zinc-400">{selectedDate}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default DatePickerPopover;
