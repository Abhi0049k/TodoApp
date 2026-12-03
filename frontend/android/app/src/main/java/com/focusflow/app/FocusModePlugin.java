package com.focusflow.app;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

@CapacitorPlugin(name = "FocusMode")
public class FocusModePlugin extends Plugin {
    private static final String CHANNEL_ID = "focusflow_focus_mode_v1";
    private static final String REMINDER_CHANNEL_ID = "focusflow_reminders_v1";
    private static final int NOTIFICATION_ID = 47891;
    private static final int REQ_POST_NOTIFICATIONS = 47892;
    private int nextReminderId = 47900;

    private static final String ACTION_COMPLETE = "com.focusflow.app.ACTION_FOCUS_COMPLETE";
    private static final String ACTION_TOGGLE_PAUSE = "com.focusflow.app.ACTION_FOCUS_TOGGLE_PAUSE";
    private static final String ACTION_EXIT = "com.focusflow.app.ACTION_FOCUS_EXIT";
    private static final String ACTION_DISMISS_REMINDER = "com.focusflow.app.ACTION_DISMISS_REMINDER";

    private int previousInterruptionFilter = NotificationManager.INTERRUPTION_FILTER_ALL;
    private boolean didModifyDnd = false;
    private BroadcastReceiver actionReceiver;
    private boolean receiverRegistered = false;

    @Override
    public void load() {
        super.load();
        ensureNotificationChannel();
        registerActionReceiver();
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager nm =
            (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Focus Mode Status",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Live focus timer, done/pending summary, and quick actions on lock screen");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);

        NotificationChannel reminderChannel = new NotificationChannel(
            REMINDER_CHANNEL_ID,
            "Task & Timer Reminders",
            NotificationManager.IMPORTANCE_HIGH
        );
        reminderChannel.setDescription("Heads-up alerts for upcoming time-blocked tasks and focus timers");
        reminderChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        reminderChannel.enableVibration(true);
        nm.createNotificationChannel(reminderChannel);
    }

    private void registerActionReceiver() {
        if (receiverRegistered) {
            return;
        }
        actionReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null || intent.getAction() == null) {
                    return;
                }
                String action = intent.getAction();
                JSObject payload = new JSObject();
                if (ACTION_COMPLETE.equals(action)) {
                    payload.put("action", "complete");
                    payload.put("taskId", intent.getStringExtra("taskId"));
                    int notifId = intent.getIntExtra("notifId", -1);
                    if (notifId > 0) {
                        NotificationManager nm =
                            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                        if (nm != null) nm.cancel(notifId);
                    }
                } else if (ACTION_DISMISS_REMINDER.equals(action)) {
                    int notifId = intent.getIntExtra("notifId", -1);
                    if (notifId > 0) {
                        NotificationManager nm =
                            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                        if (nm != null) nm.cancel(notifId);
                    }
                    return;
                } else if (ACTION_TOGGLE_PAUSE.equals(action)) {
                    payload.put("action", "toggle_pause");
                } else if (ACTION_EXIT.equals(action)) {
                    payload.put("action", "exit");
                    clearNotificationInternal();
                } else {
                    return;
                }
                notifyListeners("focusNotificationAction", payload);
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(ACTION_COMPLETE);
        filter.addAction(ACTION_TOGGLE_PAUSE);
        filter.addAction(ACTION_EXIT);
        filter.addAction(ACTION_DISMISS_REMINDER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getContext().registerReceiver(actionReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            getContext().registerReceiver(actionReceiver, filter);
        }
        receiverRegistered = true;
    }

    private void requestNotificationPermissionIfNeeded(Activity activity) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return;
        }
        if (
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(
                activity,
                new String[] { Manifest.permission.POST_NOTIFICATIONS },
                REQ_POST_NOTIFICATIONS
            );
        }
    }

    private void clearNotificationInternal() {
        NotificationManager nm =
            (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(NOTIFICATION_ID);
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        NotificationManager nm =
            (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        boolean dndGranted = nm != null && nm.isNotificationPolicyAccessGranted();
        JSObject ret = new JSObject();
        ret.put("dndGranted", dndGranted);
        ret.put("supported", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestDndPermission(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
            call.resolve();
        });
    }

    @PluginMethod
    public void enterFocusMode(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        boolean enableDnd = Boolean.TRUE.equals(call.getBoolean("enableDnd", true));

        activity.runOnUiThread(() -> {
            boolean dndEnabled = false;
            requestNotificationPermissionIfNeeded(activity);

            // 1. Use PRIORITY DND so distracting notifications are silenced while calls/Meet/alarms still work
            NotificationManager nm =
                (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (enableDnd && nm != null && nm.isNotificationPolicyAccessGranted()) {
                try {
                    previousInterruptionFilter = nm.getCurrentInterruptionFilter();
                    nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
                    didModifyDnd = true;
                    dndEnabled = true;
                } catch (Exception ignored) {
                    // Fallback gracefully if OEM blocks DND transition
                }
            }

            // 2. Immersive dark focus view while unlocked (no setShowWhenLocked / startLockTask to avoid lock-screen glitches)
            activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            activity.getWindow().getDecorView().setBackgroundColor(Color.parseColor("#08090d"));
            activity.getWindow().setStatusBarColor(Color.parseColor("#08090d"));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = activity.getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
                activity.getWindow().setAttributes(lp);
            }
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(
                    activity.getWindow(),
                    activity.getWindow().getDecorView()
                );
            if (controller != null) {
                controller.setSystemBarsBehavior(
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
                controller.hide(WindowInsetsCompat.Type.systemBars());
            }

            JSObject ret = new JSObject();
            ret.put("active", true);
            ret.put("dndEnabled", dndEnabled);
            ret.put("pinned", false);
            ret.put("dndGranted", nm != null && nm.isNotificationPolicyAccessGranted());
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void exitFocusMode(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            clearNotificationInternal();

            WindowManager.LayoutParams lp = activity.getWindow().getAttributes();
            lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
            activity.getWindow().setAttributes(lp);
            activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(
                    activity.getWindow(),
                    activity.getWindow().getDecorView()
                );
            if (controller != null) {
                controller.show(WindowInsetsCompat.Type.systemBars());
            }

            if (didModifyDnd) {
                NotificationManager nm =
                    (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && nm.isNotificationPolicyAccessGranted()) {
                    try {
                        nm.setInterruptionFilter(previousInterruptionFilter);
                    } catch (Exception ignored) {
                        // Ignore restore error
                    }
                }
                didModifyDnd = false;
            }

            JSObject ret = new JSObject();
            ret.put("active", false);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void updateFocusNotification(PluginCall call) {
        Context ctx = getContext();
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            call.resolve();
            return;
        }
        ensureNotificationChannel();

        int doneCount = call.getInt("doneCount", 0);
        int pendingCount = call.getInt("pendingCount", 0);
        String activeTaskId = call.getString("activeTaskId", "");
        String activeTaskTitle = call.getString("activeTaskTitle", "");
        String timerLabel = call.getString("timerLabel", "");
        boolean isRunning = Boolean.TRUE.equals(call.getBoolean("isRunning", false));
        boolean isPaused = Boolean.TRUE.equals(call.getBoolean("isPaused", false));
        JSArray pendingTitles = call.getArray("pendingTitles");

        int total = doneCount + pendingCount;
        String headerTitle = activeTaskTitle != null && !activeTaskTitle.isEmpty()
            ? (timerLabel != null && !timerLabel.isEmpty()
                ? timerLabel + " · " + activeTaskTitle
                : activeTaskTitle)
            : "Focus Mode · " + doneCount + "/" + total + " Done";
        String summaryLine = "Done: " + doneCount + "/" + total + " · Pending: " + pendingCount;

        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent contentPi = PendingIntent.getActivity(ctx, 1, openIntent, piFlags);

        NotificationCompat.InboxStyle inbox = new NotificationCompat.InboxStyle()
            .setBigContentTitle(headerTitle)
            .setSummaryText(summaryLine)
            .addLine("✓ Done: " + doneCount + "   ·   ○ Remaining: " + pendingCount);

        if (pendingTitles != null) {
            try {
                List<String> titles = pendingTitles.toList();
                int limit = Math.min(4, titles.size());
                for (int i = 0; i < limit; i++) {
                    inbox.addLine("○ " + titles.get(i));
                }
            } catch (Exception ignored) {
                // ignore malformed list
            }
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(headerTitle)
            .setContentText(summaryLine)
            .setStyle(inbox)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(contentPi);

        if (activeTaskId != null && !activeTaskId.isEmpty()) {
            Intent completeIntent = new Intent(ACTION_COMPLETE);
            completeIntent.setPackage(ctx.getPackageName());
            completeIntent.putExtra("taskId", activeTaskId);
            PendingIntent completePi = PendingIntent.getBroadcast(ctx, 2, completeIntent, piFlags);
            builder.addAction(0, "✓ Done", completePi);
        }

        if (isRunning || isPaused) {
            Intent pauseIntent = new Intent(ACTION_TOGGLE_PAUSE);
            pauseIntent.setPackage(ctx.getPackageName());
            PendingIntent pausePi = PendingIntent.getBroadcast(ctx, 3, pauseIntent, piFlags);
            builder.addAction(0, isPaused ? "▶ Resume" : "⏸ Pause", pausePi);
        }

        Intent exitIntent = new Intent(ACTION_EXIT);
        exitIntent.setPackage(ctx.getPackageName());
        PendingIntent exitPi = PendingIntent.getBroadcast(ctx, 4, exitIntent, piFlags);
        builder.addAction(0, "⏹ Exit", exitPi);

        NotificationManager nm =
            (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIFICATION_ID, builder.build());
        }
        call.resolve();
    }

    @PluginMethod
    public void clearFocusNotification(PluginCall call) {
        clearNotificationInternal();
        call.resolve();
    }

    @PluginMethod
    public void showReminderNotification(PluginCall call) {
        Context ctx = getContext();
        Activity activity = getActivity();
        if (activity != null) {
            requestNotificationPermissionIfNeeded(activity);
        }
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            call.resolve();
            return;
        }
        ensureNotificationChannel();

        String title = call.getString("title", "FocusFlow Reminder");
        String body = call.getString("body", "");
        String taskId = call.getString("taskId", "");
        boolean showDoneAction = Boolean.TRUE.equals(call.getBoolean("showDoneAction", false));

        nextReminderId = nextReminderId >= 47999 ? 47900 : nextReminderId + 1;
        int notifId = nextReminderId;

        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent contentPi = PendingIntent.getActivity(ctx, notifId, openIntent, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, REMINDER_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setContentIntent(contentPi);

        if (showDoneAction && taskId != null && !taskId.isEmpty()) {
            Intent doneIntent = new Intent(ACTION_COMPLETE);
            doneIntent.setPackage(ctx.getPackageName());
            doneIntent.putExtra("taskId", taskId);
            doneIntent.putExtra("notifId", notifId);
            PendingIntent donePi = PendingIntent.getBroadcast(ctx, notifId * 10 + 1, doneIntent, piFlags);
            builder.addAction(0, "✓ Yes, Done", donePi);

            Intent notYetIntent = new Intent(ACTION_DISMISS_REMINDER);
            notYetIntent.setPackage(ctx.getPackageName());
            notYetIntent.putExtra("notifId", notifId);
            PendingIntent notYetPi = PendingIntent.getBroadcast(ctx, notifId * 10 + 2, notYetIntent, piFlags);
            builder.addAction(0, "Not Yet", notYetPi);
        }

        NotificationManager nm =
            (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(notifId, builder.build());
        }
        call.resolve();
    }

    @PluginMethod
    public void setDimMode(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        boolean dimmed = Boolean.TRUE.equals(call.getBoolean("dimmed", false));
        activity.runOnUiThread(() -> {
            WindowManager.LayoutParams lp = activity.getWindow().getAttributes();
            lp.screenBrightness = dimmed
                ? 0.02f
                : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
            activity.getWindow().setAttributes(lp);
            JSObject ret = new JSObject();
            ret.put("dimmed", dimmed);
            call.resolve(ret);
        });
    }

    @Override
    protected void handleOnDestroy() {
        clearNotificationInternal();
        if (receiverRegistered && actionReceiver != null) {
            try {
                getContext().unregisterReceiver(actionReceiver);
            } catch (Exception ignored) {
                // ignore
            }
            receiverRegistered = false;
        }
        super.handleOnDestroy();
    }
}
