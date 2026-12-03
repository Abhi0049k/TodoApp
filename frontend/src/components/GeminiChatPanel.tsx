import { FC, FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  Pencil,
  PlusCircle,
  Repeat,
  Send,
  Sparkles,
  Square,
} from 'lucide-react';
import MarkdownText from 'components/MarkdownText';
import { desktopApi } from 'services/desktop-bridge';
import { GeminiActionSummary, GeminiChatMessage } from 'shared/types';
import { generateId } from 'utils/task-parser';

interface GeminiChatPanelProps {
  todayDate: string;
  geminiConfigured: boolean;
  onTasksMutated: () => Promise<void>;
  onOpenSettings: () => void;
}

const SUGGESTIONS = [
  'Plan my day around my meetings',
  'Add 3 tasks: review PRs (30m, today-only), write RFC (carry-over, P1), gym at 19:00',
  'What should I work on for the next 45 minutes?',
];

const MAX_TEXTAREA_HEIGHT = 140;

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function getActionBadgeMeta(type: GeminiActionSummary['type']) {
  switch (type) {
    case 'created_task':
      return {
        label: 'Created',
        icon: PlusCircle,
        containerClass:
          'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300',
        pillClass: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-200',
      };
    case 'created_recurring':
      return {
        label: 'Recurring',
        icon: Repeat,
        containerClass:
          'bg-violet-500/10 border-violet-500/25 text-violet-700 dark:text-violet-300',
        pillClass: 'bg-violet-500/20 text-violet-700 dark:text-violet-200',
      };
    case 'updated_task':
      return {
        label: 'Updated',
        icon: Pencil,
        containerClass: 'bg-sky-500/10 border-sky-500/25 text-sky-700 dark:text-sky-300',
        pillClass: 'bg-sky-500/20 text-sky-700 dark:text-sky-200',
      };
    case 'completed_task':
      return {
        label: 'Completed',
        icon: CheckCircle2,
        containerClass:
          'bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300',
        pillClass: 'bg-amber-500/20 text-amber-700 dark:text-amber-200',
      };
  }
}

const GeminiChatPanel: FC<GeminiChatPanelProps> = ({
  todayDate,
  geminiConfigured,
  onTasksMutated,
  onOpenSettings,
}) => {
  const [messages, setMessages] = useState<GeminiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Auto-resize multiline textarea whenever input changes
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
  }, [input]);

  // Recording elapsed timer
  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const id = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);

  // Clean up microphone stream on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const userMsg: GeminiChatMessage = {
      id: generateId(),
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setVoiceError(null);
    setSending(true);

    const res = await desktopApi.chatWithGemini(
      trimmed,
      nextHistory.map((m) => ({ role: m.role, text: m.text })),
      todayDate,
    );

    const assistantMsg: GeminiChatMessage = {
      id: generateId(),
      role: 'assistant',
      text: res.error ? `⚠️ ${res.error}` : res.reply,
      actions: res.actions,
      timestamp: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, assistantMsg]);
    setSending(false);
    if (res.actions && res.actions.length > 0) {
      await onTasksMutated();
    }
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setRecording(false);
  };

  const startRecording = async () => {
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Voice recording is not supported in this browser/device.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          chunksRef.current.push(evt.data);
        }
      };

      recorder.onstop = async () => {
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;

        const blob = new Blob(chunksRef.current, { type: finalMime });
        chunksRef.current = [];
        if (blob.size < 200) {
          return;
        }

        setTranscribing(true);
        try {
          const base64 = await blobToBase64(blob);
          const cleanMime = finalMime.split(';')[0] || 'audio/webm';
          const res = await desktopApi.transcribeAudio(base64, cleanMime);
          if (res.error) {
            setVoiceError(res.error);
          } else if (res.text) {
            setInput((prev) => (prev.trim() ? `${prev.trim()}\n${res.text}` : res.text));
            textareaRef.current?.focus();
          } else {
            setVoiceError('Could not hear speech. Please try again.');
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setRecording(true);
    } catch {
      setVoiceError('Microphone access was denied. Enable mic permission in System Settings.');
    }
  };

  const toggleRecording = () => {
    if (recording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {!geminiConfigured && (
          <div className="p-3.5 rounded-xl bg-violet-500/10 border border-violet-500/25 space-y-2">
            <div className="text-xs font-semibold text-violet-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Connect Gemini AI
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Add your free Gemini API key from Google AI Studio to chat and create/schedule todos
              directly.
            </p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-semibold transition-colors"
            >
              Add Gemini API Key
            </button>
          </div>
        )}

        {messages.length === 0 && geminiConfigured && (
          <div className="space-y-2 pt-2">
            <p className="text-xs text-zinc-500">
              Ask Gemini to add tasks, break down work, or plan your day:
            </p>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void sendMessage(s)}
                className="w-full text-left p-2.5 rounded-xl bg-zinc-100 dark:bg-[#161922] hover:bg-zinc-200 dark:hover:bg-[#1c202b] border border-zinc-200 dark:border-zinc-800/80 text-xs text-zinc-700 dark:text-zinc-300 transition-colors"
              >
                &ldquo;{s}&rdquo;
              </button>
            ))}
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[90%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-indigo-500 text-white whitespace-pre-wrap break-words'
                  : 'bg-zinc-100 dark:bg-[#161922] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200'
              }`}
            >
              {msg.role === 'assistant' ? <MarkdownText text={msg.text} /> : msg.text}
            </div>

            {msg.actions && msg.actions.length > 0 && (
              <div className="mt-1.5 space-y-1 w-full max-w-[90%]">
                {msg.actions.map((act, idx) => {
                  const meta = getActionBadgeMeta(act.type);
                  const Icon = meta.icon;
                  return (
                    <div
                      key={`${msg.id}-${act.taskId ?? idx}`}
                      className={`flex items-start gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] ${meta.containerClass}`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1 leading-snug">
                        <span
                          className={`inline-block text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded mr-1.5 align-middle ${meta.pillClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="font-semibold align-middle">{act.title}</span>
                        {act.detail && (
                          <div className="text-[10px] opacity-80 mt-0.5 truncate">{act.detail}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-zinc-400 px-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
            Gemini is thinking...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {voiceError && (
        <div className="mx-3 mb-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-[11px] text-rose-500 dark:text-rose-300">
          {voiceError}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-zinc-200 dark:border-zinc-800/80 flex items-end gap-2"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={transcribing}
          placeholder={
            recording
              ? `Listening... (${recordSeconds}s) — click Stop to transcribe`
              : transcribing
                ? 'Transcribing voice with Gemini...'
                : 'Tell Gemini to add or plan tasks... (Shift+Enter for newline)'
          }
          className="flex-1 resize-none overflow-y-auto bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-violet-500 rounded-lg px-3 py-2 text-xs leading-relaxed text-zinc-900 dark:text-zinc-100 outline-none max-h-[140px]"
        />
        <button
          type="button"
          onClick={toggleRecording}
          disabled={sending || transcribing || !geminiConfigured}
          title={recording ? 'Stop recording & transcribe' : 'Speak prompt (Mic → Gemini)'}
          className={`p-2 rounded-lg transition-colors shrink-0 ${
            recording
              ? 'bg-rose-500 hover:bg-rose-400 text-white animate-pulse'
              : 'bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 disabled:opacity-40'
          }`}
        >
          {transcribing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : recording ? (
            <Square className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Mic className="w-3.5 h-3.5" />
          )}
        </button>
        <button
          type="submit"
          disabled={sending || recording || transcribing || !input.trim()}
          className="p-2 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-40 text-white transition-colors shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};

export default GeminiChatPanel;
