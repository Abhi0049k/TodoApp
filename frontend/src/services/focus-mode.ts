import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';

export interface FocusModeNativeResult {
  active: boolean;
  dndEnabled?: boolean;
  pinned?: boolean;
  dndGranted?: boolean;
}

export interface FocusNotificationPayload {
  doneCount: number;
  pendingCount: number;
  activeTaskId: string;
  activeTaskTitle: string;
  timerLabel: string;
  isRunning: boolean;
  isPaused: boolean;
  pendingTitles: string[];
}

export interface FocusNotificationActionEvent {
  action: 'complete' | 'toggle_pause' | 'exit';
  taskId?: string;
}

interface FocusModePluginInterface {
  getStatus(): Promise<{ dndGranted: boolean; supported: boolean }>;
  requestDndPermission(): Promise<void>;
  enterFocusMode(options: { enableDnd: boolean; pinApp: boolean }): Promise<FocusModeNativeResult>;
  exitFocusMode(): Promise<{ active: boolean }>;
  setDimMode(options: { dimmed: boolean }): Promise<{ dimmed: boolean }>;
  updateFocusNotification(payload: FocusNotificationPayload): Promise<void>;
  clearFocusNotification(): Promise<void>;
  showReminderNotification(options: {
    title: string;
    body: string;
    taskId?: string;
    showDoneAction?: boolean;
  }): Promise<void>;
  addListener(
    eventName: 'focusNotificationAction',
    listenerFunc: (event: FocusNotificationActionEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeFocusMode = registerPlugin<FocusModePluginInterface>('FocusMode');

export const isAndroidNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export async function getFocusModeStatus(): Promise<{ dndGranted: boolean; supported: boolean }> {
  if (!isAndroidNative) {
    return { dndGranted: false, supported: false };
  }
  try {
    return await NativeFocusMode.getStatus();
  } catch {
    return { dndGranted: false, supported: false };
  }
}

export async function requestAndroidDndPermission(): Promise<void> {
  if (!isAndroidNative) return;
  try {
    await NativeFocusMode.requestDndPermission();
  } catch {
    // ignore
  }
}

export async function enterNativeFocusMode(): Promise<FocusModeNativeResult> {
  if (!isAndroidNative) {
    return { active: true, dndEnabled: false, pinned: false, dndGranted: false };
  }
  try {
    return await NativeFocusMode.enterFocusMode({ enableDnd: true, pinApp: false });
  } catch {
    return { active: true, dndEnabled: false, pinned: false, dndGranted: false };
  }
}

export async function exitNativeFocusMode(): Promise<void> {
  if (!isAndroidNative) return;
  try {
    await NativeFocusMode.exitFocusMode();
  } catch {
    // ignore
  }
}

export async function setNativeDimMode(dimmed: boolean): Promise<void> {
  if (!isAndroidNative) return;
  try {
    await NativeFocusMode.setDimMode({ dimmed });
  } catch {
    // ignore
  }
}

export async function updateNativeFocusNotification(
  payload: FocusNotificationPayload,
): Promise<void> {
  if (!isAndroidNative) return;
  try {
    await NativeFocusMode.updateFocusNotification(payload);
  } catch {
    // ignore
  }
}

export async function clearNativeFocusNotification(): Promise<void> {
  if (!isAndroidNative) return;
  try {
    await NativeFocusMode.clearFocusNotification();
  } catch {
    // ignore
  }
}

export async function showNativeReminderNotification(
  title: string,
  body: string,
  options?: { taskId?: string; showDoneAction?: boolean },
): Promise<void> {
  if (!isAndroidNative) return;
  try {
    await NativeFocusMode.showReminderNotification({
      title,
      body,
      taskId: options?.taskId,
      showDoneAction: options?.showDoneAction,
    });
  } catch {
    // ignore
  }
}

export function onFocusNotificationAction(
  callback: (event: FocusNotificationActionEvent) => void,
): () => void {
  if (!isAndroidNative) {
    return () => {};
  }
  let handle: PluginListenerHandle | null = null;
  let active = true;
  void NativeFocusMode.addListener('focusNotificationAction', (evt) => {
    if (active) {
      callback(evt);
    }
  })
    .then((h) => {
      if (active) {
        handle = h;
      } else {
        void h.remove();
      }
    })
    .catch(() => {});

  return () => {
    active = false;
    void handle?.remove();
  };
}
