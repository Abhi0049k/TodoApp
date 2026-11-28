import { FC, FormEvent, useEffect, useRef, useState } from 'react';
import { Command, CornerDownLeft, X } from 'lucide-react';
import { CreateTaskInput, TaskLifecycle } from 'shared/types';
import { parseQuickTaskInput } from 'utils/task-parser';

interface CommandPaletteProps {
  open: boolean;
  todayDate: string;
  onClose: () => void;
  onCreateTask: (input: CreateTaskInput) => Promise<void>;
}

const CommandPalette: FC<CommandPaletteProps> = ({ open, todayDate, onClose, onCreateTask }) => {
  const [value, setValue] = useState('');
  const [lifecycle, setLifecycle] = useState<TaskLifecycle>('day_bound');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setValue('');
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    const parsed = parseQuickTaskInput(value, lifecycle, todayDate);
    await onCreateTask(parsed);
    setValue('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-28 px-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-700/80 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800">
          <Command className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Quick capture task... (e.g. Finalize sprint plan !p1 45m #work @carry-over)"
            className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 bg-zinc-50 dark:bg-[#12141a] flex items-center justify-between text-[11px]">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'day_bound', label: 'Day-Bound' },
                { id: 'carry_over', label: 'Carry-Over' },
                { id: 'recurring', label: 'Daily Recurring' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLifecycle(opt.id)}
                className={`px-2 py-1 rounded-md font-medium ${
                  lifecycle === opt.id
                    ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="inline-flex items-center gap-1 text-zinc-500">
            <CornerDownLeft className="w-3 h-3" /> Enter to save
          </span>
        </div>
      </form>
    </div>
  );
};

export default CommandPalette;
