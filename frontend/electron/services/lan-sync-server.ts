import crypto from 'crypto';
import http from 'http';
import os from 'os';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { getLocalDateString, TaskRepository } from '../db/task-repository';
import { GeminiAssistantService } from './gemini-ai';
import {
  CreateRecurringTemplateInput,
  CreateTaskInput,
  LogFocusSessionInput,
  PhoneSyncInfo,
  TrayTimerPayload,
  UpdateTaskInput,
} from '../types';

const SYNC_TOKEN_KEY = 'lan_sync_token_v1';
const SYNC_CODE_KEY = 'lan_sync_code_v1';
const DEFAULT_SYNC_PORT = 47891;

function getLanIpAddress(): string {
  const nets = os.networkInterfaces();
  const candidates: { name: string; address: string; score: number }[] = [];

  for (const name of Object.keys(nets)) {
    const lower = name.toLowerCase();
    // Skip VPN, AirDrop/AWDL, loopback, and bridge/docker interfaces
    if (
      lower.startsWith('utun') ||
      lower.startsWith('awdl') ||
      lower.startsWith('llw') ||
      lower.startsWith('bridge') ||
      lower.startsWith('docker') ||
      lower.startsWith('lo')
    ) {
      continue;
    }
    for (const net of nets[name] ?? []) {
      if (net.family !== 'IPv4' || net.internal) {
        continue;
      }
      let score = 0;
      if (lower === 'en0') score += 100; // Primary macOS Wi-Fi
      else if (lower === 'en1') score += 80;
      else if (lower.startsWith('en')) score += 60;
      if (net.address.startsWith('192.168.')) score += 30;
      else if (net.address.startsWith('10.')) score += 20;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(net.address)) score += 10;
      candidates.push({ name, address: net.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address ?? '127.0.0.1';
}

function generatePairingCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export class LanSyncServer {
  private server: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private clients = new Set<WebSocket>();
  private port = DEFAULT_SYNC_PORT;
  private token = '';
  private pairingCode = '';

  constructor(
    private readonly repo: TaskRepository,
    private readonly gemini: GeminiAssistantService,
    private readonly onRemoteMutation: () => void,
  ) {
    this.ensureCredentials();
  }

  private ensureCredentials(): void {
    const existingToken = this.repo.getRawSetting(SYNC_TOKEN_KEY);
    const existingCode = this.repo.getRawSetting(SYNC_CODE_KEY);
    this.token = existingToken ?? crypto.randomBytes(24).toString('hex');
    this.pairingCode = existingCode ?? generatePairingCode();
    if (!existingToken) {
      this.repo.setRawSetting(SYNC_TOKEN_KEY, this.token);
    }
    if (!existingCode) {
      this.repo.setRawSetting(SYNC_CODE_KEY, this.pairingCode);
    }
  }

  public async regeneratePairing(): Promise<PhoneSyncInfo> {
    this.token = crypto.randomBytes(24).toString('hex');
    this.pairingCode = generatePairingCode();
    this.repo.setRawSetting(SYNC_TOKEN_KEY, this.token);
    this.repo.setRawSetting(SYNC_CODE_KEY, this.pairingCode);
    for (const ws of this.clients) {
      ws.close();
    }
    this.clients.clear();
    return this.getSyncInfo();
  }

  public start(): void {
    if (this.server) {
      return;
    }
    this.server = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    this.wss = new WebSocketServer({ server: this.server, path: '/ws' });
    this.wss.on('connection', (ws, req) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const token = url.searchParams.get('token');
      if (token !== this.token) {
        ws.close(1008, 'Unauthorized');
        return;
      }
      this.clients.add(ws);
      ws.on('close', () => {
        this.clients.delete(ws);
      });
    });

    this.server.on('error', () => {
      // Fallback to ephemeral port if 47891 is busy
      if (this.port === DEFAULT_SYNC_PORT && this.server) {
        this.port = 0;
        this.server.listen(0, '0.0.0.0', () => {
          const addr = this.server?.address();
          if (addr && typeof addr === 'object') {
            this.port = addr.port;
          }
        });
      }
    });

    this.server.listen(DEFAULT_SYNC_PORT, '0.0.0.0', () => {
      const addr = this.server?.address();
      if (addr && typeof addr === 'object') {
        this.port = addr.port;
      }
    });
  }

  public stop(): void {
    for (const ws of this.clients) {
      ws.close();
    }
    this.clients.clear();
    this.wss?.close();
    this.server?.close();
    this.wss = null;
    this.server = null;
  }

  public broadcastDataChanged(): void {
    const msg = JSON.stringify({ type: 'data-changed', timestamp: Date.now() });
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
  }

  public broadcastTimerState(payload: TrayTimerPayload): void {
    const msg = JSON.stringify({ type: 'timer-sync', payload });
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
  }

  public async getSyncInfo(): Promise<PhoneSyncInfo> {
    const ip = getLanIpAddress();
    const url = `http://${ip}:${this.port}`;
    const qrPayload = JSON.stringify({
      app: 'focusflow',
      url,
      token: this.token,
      code: this.pairingCode,
      hostName: os.hostname(),
    });
    const qrDataUrl = await QRCode.toDataURL(qrPayload, {
      width: 240,
      margin: 2,
      color: { dark: '#111827', light: '#ffffff' },
    });

    return {
      running: Boolean(this.server?.listening),
      url,
      ip,
      port: this.port,
      pairingCode: this.pairingCode,
      qrDataUrl,
      connectedClients: this.clients.size,
      hostName: os.hostname(),
    };
  }

  private async readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      let data = '';
      req.on('data', (chunk) => {
        data += chunk;
      });
      req.on('end', () => {
        try {
          resolve(data ? (JSON.parse(data) as Record<string, unknown>) : {});
        } catch {
          resolve({});
        }
      });
    });
  }

  private sendJson(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    res.end(JSON.stringify(body));
  }

  private async handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname === '/api/health') {
      this.sendJson(res, 200, { ok: true, app: 'focusflow', hostName: os.hostname() });
      return;
    }

    if (url.pathname === '/api/pair' && req.method === 'POST') {
      const body = await this.readBody(req);
      const code = String(body.code ?? '').trim();
      const token = String(body.token ?? '').trim();
      if (code === this.pairingCode || token === this.token) {
        this.sendJson(res, 200, {
          ok: true,
          token: this.token,
          hostName: os.hostname(),
        });
        return;
      }
      this.sendJson(res, 401, { ok: false, error: 'Invalid pairing code' });
      return;
    }

    const authHeader = req.headers.authorization ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (bearer !== this.token) {
      this.sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    if (url.pathname === '/api/snapshot' && req.method === 'GET') {
      const date = url.searchParams.get('date') ?? getLocalDateString();
      const settings = this.repo.getSettings();
      this.sendJson(res, 200, {
        date,
        tasks: this.repo.getTasksForDate(date),
        archiveTasks: this.repo.getArchiveTasks(),
        recurringTemplates: this.repo.getRecurringTemplates(),
        calendarEvents: this.repo.getCalendarEventsForDate(date),
        focusSessions: this.repo.getFocusSessionsForDate(date),
        analytics: this.repo.getAnalytics(date),
        settings: {
          ...settings,
          googleClientSecret: '',
        },
      });
      return;
    }

    if (url.pathname === '/api/rpc' && req.method === 'POST') {
      const body = await this.readBody(req);
      const method = String(body.method ?? '');
      const params = (body.params ?? []) as unknown[];
      try {
        const result = await this.dispatchRpc(method, params);
        this.sendJson(res, 200, { ok: true, result });
      } catch (err) {
        this.sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'RPC error',
        });
      }
      return;
    }

    this.sendJson(res, 404, { error: 'Not found' });
  }

  private async dispatchRpc(method: string, params: unknown[]): Promise<unknown> {
    let mutated = false;
    let result: unknown;

    switch (method) {
      case 'getTasksForDate':
        result = this.repo.getTasksForDate(String(params[0] ?? getLocalDateString()));
        break;
      case 'getArchiveTasks':
        result = this.repo.getArchiveTasks();
        break;
      case 'getRecurringTemplates':
        result = this.repo.getRecurringTemplates();
        break;
      case 'getCalendarEventsForDate':
        result = this.repo.getCalendarEventsForDate(String(params[0] ?? getLocalDateString()));
        break;
      case 'getUpcomingCalendarEvents':
        result = this.repo.getUpcomingCalendarEvents(String(params[0] ?? getLocalDateString()));
        break;
      case 'createTaskFromEvent':
        result = this.repo.createTaskFromCalendarEvent(
          String(params[0]),
          (params[1] as 'day_bound' | 'carry_over' | 'recurring') ?? 'day_bound',
        );
        mutated = true;
        break;
      case 'getFocusSessionsForDate':
        result = this.repo.getFocusSessionsForDate(String(params[0] ?? getLocalDateString()));
        break;
      case 'getAnalytics':
        result = this.repo.getAnalytics(String(params[0] ?? getLocalDateString()));
        break;
      case 'getSettings':
        result = { ...this.repo.getSettings(), googleClientSecret: '' };
        break;
      case 'createTask':
        result = this.repo.createTask(params[0] as CreateTaskInput);
        mutated = true;
        break;
      case 'updateTask':
        result = this.repo.updateTask(String(params[0]), params[1] as UpdateTaskInput);
        mutated = true;
        break;
      case 'deleteTask':
        this.repo.deleteTask(String(params[0]));
        mutated = true;
        break;
      case 'toggleTaskStatus':
        result = this.repo.toggleTaskStatus(String(params[0]));
        mutated = true;
        break;
      case 'reviveTask':
        result = this.repo.reviveTask(String(params[0]), String(params[1]));
        mutated = true;
        break;
      case 'addSubtask':
        result = this.repo.addSubtask(String(params[0]), String(params[1]));
        mutated = true;
        break;
      case 'toggleSubtask':
        result = this.repo.toggleSubtask(String(params[0]));
        mutated = true;
        break;
      case 'deleteSubtask':
        this.repo.deleteSubtask(String(params[0]));
        mutated = true;
        break;
      case 'createRecurringTemplate':
        result = this.repo.createRecurringTemplate(params[0] as CreateRecurringTemplateInput);
        mutated = true;
        break;
      case 'toggleRecurringTemplate':
        result = this.repo.toggleRecurringTemplate(String(params[0]));
        mutated = true;
        break;
      case 'deleteRecurringTemplate':
        this.repo.deleteRecurringTemplate(String(params[0]));
        mutated = true;
        break;
      case 'runDailyRollover':
        result = this.repo.runDailyRollover(params[0] ? String(params[0]) : undefined);
        mutated = true;
        break;
      case 'logFocusSession':
        result = this.repo.logFocusSession(params[0] as LogFocusSessionInput);
        mutated = true;
        break;
      case 'chatWithGemini':
        result = await this.gemini.chat(
          String(params[0] ?? ''),
          (params[1] as { role: 'user' | 'assistant'; text: string }[]) ?? [],
          String(params[2] ?? getLocalDateString()),
        );
        mutated = true;
        break;
      default:
        throw new Error(`Unsupported RPC method: ${method}`);
    }

    if (mutated) {
      this.broadcastDataChanged();
      this.onRemoteMutation();
    }

    return result;
  }
}
