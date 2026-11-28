import http from 'http';
import crypto from 'crypto';
import { safeStorage, shell } from 'electron';
import { getLocalDateString, TaskRepository } from '../db/task-repository';
import { CalendarEvent, Task } from '../types';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

const TOKEN_STORAGE_KEY = 'google_oauth_tokens_v1';

interface GoogleApiEventItem {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  htmlLink?: string;
  creator?: { self?: boolean };
  organizer?: { self?: boolean };
  attendees?: Array<{ self?: boolean; responseStatus?: string }>;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

export function shouldAutoImportCalendarEvent(item: GoogleApiEventItem): boolean {
  if (item.status === 'cancelled') {
    return false;
  }
  const selfAttendee = item.attendees?.find((a) => a.self);
  if (selfAttendee) {
    return selfAttendee.responseStatus === 'accepted';
  }
  // Solo event or event created/organized by the user
  return Boolean(
    item.creator?.self || item.organizer?.self || !item.attendees || item.attendees.length === 0,
  );
}

export class GoogleCalendarService {
  constructor(
    private readonly repo: TaskRepository,
    private readonly onAutoImport?: () => void,
  ) {}

  private saveTokens(tokens: StoredTokens): void {
    const raw = JSON.stringify(tokens);
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(raw).toString('base64');
      this.repo.setRawSetting(TOKEN_STORAGE_KEY, `enc:${encrypted}`);
    } else {
      this.repo.setRawSetting(TOKEN_STORAGE_KEY, `plain:${raw}`);
    }
  }

  private loadTokens(): StoredTokens | null {
    const stored = this.repo.getRawSetting(TOKEN_STORAGE_KEY);
    if (!stored) {
      return null;
    }
    try {
      if (stored.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
        const decrypted = safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
        return JSON.parse(decrypted) as StoredTokens;
      }
      if (stored.startsWith('plain:')) {
        return JSON.parse(stored.slice(6)) as StoredTokens;
      }
      return JSON.parse(stored) as StoredTokens;
    } catch {
      return null;
    }
  }

  public disconnect(): void {
    this.repo.deleteRawSetting(TOKEN_STORAGE_KEY);
    this.repo.updateSettings({
      googleConnected: false,
      googleEmail: '',
      lastCalendarSync: null,
    });
  }

  private async getValidAccessToken(): Promise<string> {
    const tokens = this.loadTokens();
    if (!tokens) {
      throw new Error('Google Calendar is not connected.');
    }
    if (Date.now() < tokens.expiresAt - 60_000) {
      return tokens.accessToken;
    }
    const settings = this.repo.getSettings();
    const body = new URLSearchParams({
      client_id: settings.googleClientId,
      client_secret: settings.googleClientSecret,
      refresh_token: tokens.refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to refresh Google token: ${text}`);
    }
    const json = (await res.json()) as { access_token: string; expires_in: number };
    const updated: StoredTokens = {
      accessToken: json.access_token,
      refreshToken: tokens.refreshToken,
      expiresAt: Date.now() + json.expires_in * 1000,
    };
    this.saveTokens(updated);
    return updated.accessToken;
  }

  /**
   * Starts a local loopback OAuth 2.0 authorization flow for Desktop apps.
   */
  public async connect(): Promise<{ connected: boolean; email?: string; error?: string }> {
    const settings = this.repo.getSettings();
    if (!settings.googleClientId || !settings.googleClientSecret) {
      return {
        connected: false,
        error: 'Please enter your Google OAuth Desktop Client ID and Client Secret in Settings first.',
      };
    }

    const state = crypto.randomBytes(16).toString('hex');

    return new Promise((resolve) => {
      const server = http.createServer(async (req, res) => {
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1');
          if (url.pathname !== '/callback') {
            res.writeHead(404);
            res.end();
            return;
          }
          const code = url.searchParams.get('code');
          const returnedState = url.searchParams.get('state');
          const authError = url.searchParams.get('error');

          if (authError || !code || returnedState !== state) {
            res.writeHead(400, { 'Content-Type': 'text/html' });
            res.end('<h2>Google Calendar authorization failed or was cancelled. You may close this tab.</h2>');
            server.close();
            resolve({ connected: false, error: authError ?? 'Authorization cancelled' });
            return;
          }

          const address = server.address();
          const port = typeof address === 'object' && address ? address.port : 0;
          const redirectUri = `http://127.0.0.1:${port}/callback`;

          const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              code,
              client_id: settings.googleClientId,
              client_secret: settings.googleClientSecret,
              redirect_uri: redirectUri,
              grant_type: 'authorization_code',
            }),
          });

          if (!tokenRes.ok) {
            const errText = await tokenRes.text();
            res.writeHead(500, { 'Content-Type': 'text/html' });
            res.end('<h2>Could not complete token exchange. Check your Client ID & Secret.</h2>');
            server.close();
            resolve({ connected: false, error: errText });
            return;
          }

          const tokenJson = (await tokenRes.json()) as {
            access_token: string;
            refresh_token?: string;
            expires_in: number;
          };

          let email = '';
          const userRes = await fetch(GOOGLE_USERINFO_URL, {
            headers: { Authorization: `Bearer ${tokenJson.access_token}` },
          });
          if (userRes.ok) {
            const userJson = (await userRes.json()) as { email?: string };
            email = userJson.email ?? '';
          }

          this.saveTokens({
            accessToken: tokenJson.access_token,
            refreshToken: tokenJson.refresh_token ?? '',
            expiresAt: Date.now() + tokenJson.expires_in * 1000,
          });

          this.repo.updateSettings({
            googleConnected: true,
            googleEmail: email,
          });

          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(
            '<html><body style="font-family: -apple-system, sans-serif; padding: 40px; text-align: center;">' +
              '<h2>Google Calendar Connected</h2>' +
              '<p>You can close this window and return to FocusFlow.</p>' +
              '</body></html>',
          );
          server.close();
          resolve({ connected: true, email });
        } catch (err) {
          server.close();
          resolve({
            connected: false,
            error: err instanceof Error ? err.message : 'Unknown OAuth error',
          });
        }
      });

      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        const redirectUri = `http://127.0.0.1:${port}/callback`;
        const authUrl = new URL(GOOGLE_AUTH_URL);
        authUrl.searchParams.set('client_id', settings.googleClientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', SCOPES);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        authUrl.searchParams.set('state', state);
        void shell.openExternal(authUrl.toString());
      });

      // Timeout after 3 minutes if user never completes auth
      setTimeout(() => {
        if (server.listening) {
          server.close();
          resolve({ connected: false, error: 'Authorization timed out.' });
        }
      }, 180_000);
    });
  }

  public async syncDate(date: string): Promise<{ events: CalendarEvent[]; error?: string }> {
    try {
      const accessToken = await this.getValidAccessToken();
      // Sync a 30-day window starting from `date` so upcoming events (e.g. Dec 5) are captured with their true dates
      const startDay = new Date(`${date}T00:00:00`);
      const endDay = new Date(`${date}T23:59:59`);
      endDay.setDate(endDay.getDate() + 30);
      const endDateStr = getLocalDateString(endDay);

      const url = new URL(GOOGLE_CALENDAR_API);
      url.searchParams.set('timeMin', startDay.toISOString());
      url.searchParams.set('timeMax', endDay.toISOString());
      url.searchParams.set('singleEvents', 'true');
      url.searchParams.set('orderBy', 'startTime');
      url.searchParams.set('maxResults', '250');

      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        const text = await res.text();
        return { events: this.repo.getCalendarEventsForDate(date), error: text };
      }

      const data = (await res.json()) as {
        items?: GoogleApiEventItem[];
      };

      const existingById = new Map(
        this.repo.getCalendarEventsInRange(date, endDateStr).map((e) => [e.id, e]),
      );
      const now = new Date().toISOString();
      const autoImportIds: string[] = [];

      const mapped: CalendarEvent[] = (data.items ?? [])
        .filter((item) => item.status !== 'cancelled')
        .map((item) => {
          const allDay = Boolean(item.start?.date && !item.start?.dateTime);
          const startIso = item.start?.dateTime ?? `${item.start?.date ?? date}T00:00:00`;
          const endIso = item.end?.dateTime ?? `${item.end?.date ?? date}T23:59:59`;
          const eventDate = allDay
            ? (item.start?.date ?? startIso.slice(0, 10))
            : getLocalDateString(new Date(startIso));

          const existingTask = this.repo.getTaskByGoogleEventId(item.id);
          const existingLinkedId = existingById.get(item.id)?.linkedTaskId ?? existingTask?.id ?? null;

          if (!existingLinkedId && shouldAutoImportCalendarEvent(item)) {
            autoImportIds.push(item.id);
          }

          return {
            id: item.id,
            title: item.summary ?? '(Untitled Event)',
            description: item.description ?? '',
            startIso,
            endIso,
            date: eventDate,
            allDay,
            htmlLink: item.htmlLink ?? '',
            linkedTaskId: existingLinkedId,
            updatedAt: now,
          };
        });

      this.repo.upsertCalendarEventsInRange(date, endDateStr, mapped);

      // Automatically add created or accepted calendar events directly into the to-do list on their actual date
      for (const eventId of autoImportIds) {
        this.repo.createTaskFromCalendarEvent(eventId, 'day_bound');
      }
      if (autoImportIds.length > 0) {
        this.onAutoImport?.();
      }

      this.repo.updateSettings({ lastCalendarSync: now });
      return { events: this.repo.getCalendarEventsForDate(date) };
    } catch (err) {
      return {
        events: this.repo.getCalendarEventsForDate(date),
        error: err instanceof Error ? err.message : 'Calendar sync failed',
      };
    }
  }

  public async pushTaskToCalendar(task: Task): Promise<{ event?: CalendarEvent; error?: string }> {
    try {
      const accessToken = await this.getValidAccessToken();
      const startTime = task.scheduledStart ?? '09:00';
      const startDate = new Date(`${task.scheduledDate}T${startTime}:00`);
      const endDate = task.scheduledEnd
        ? new Date(`${task.scheduledDate}T${task.scheduledEnd}:00`)
        : new Date(startDate.getTime() + task.estimatedMinutes * 60_000);

      const payload = {
        summary: task.title,
        description: task.notes || `Time-blocked from FocusFlow (${task.lifecycle})`,
        start: { dateTime: startDate.toISOString() },
        end: { dateTime: endDate.toISOString() },
      };

      const endpoint = task.googleEventId
        ? `${GOOGLE_CALENDAR_API}/${encodeURIComponent(task.googleEventId)}`
        : GOOGLE_CALENDAR_API;
      const method = task.googleEventId ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const text = await res.text();
        return { error: text };
      }

      const created = (await res.json()) as { id: string; htmlLink?: string };
      this.repo.updateTask(task.id, { googleEventId: created.id });

      const calEvent: CalendarEvent = {
        id: created.id,
        title: task.title,
        description: payload.description,
        startIso: startDate.toISOString(),
        endIso: endDate.toISOString(),
        date: task.scheduledDate,
        allDay: false,
        htmlLink: created.htmlLink ?? '',
        linkedTaskId: task.id,
        updatedAt: new Date().toISOString(),
      };

      const existing = this.repo
        .getCalendarEventsForDate(task.scheduledDate)
        .filter((e) => e.id !== calEvent.id);
      this.repo.upsertCalendarEvents(task.scheduledDate, [...existing, calEvent]);

      return { event: calEvent };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Failed to push task to calendar' };
    }
  }
}
