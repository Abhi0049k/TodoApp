import fs from 'fs';
import path from 'path';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';

let sqlPromise: Promise<SqlJsStatic> | null = null;

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: (file: string) => {
        const unpacked = path.join(
          process.resourcesPath ?? '',
          'app.asar.unpacked',
          'node_modules',
          'sql.js',
          'dist',
          file,
        );
        if (fs.existsSync(unpacked)) {
          return unpacked;
        }
        const localWasm = path.join(__dirname, '..', '..', 'node_modules', 'sql.js', 'dist', file);
        if (fs.existsSync(localWasm)) {
          return localWasm;
        }
        return require.resolve(`sql.js/dist/${file}`);
      },
    });
  }
  return sqlPromise;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  lifecycle TEXT NOT NULL DEFAULT 'day_bound',
  status TEXT NOT NULL DEFAULT 'pending',
  priority INTEGER NOT NULL DEFAULT 2,
  category TEXT NOT NULL DEFAULT 'Work',
  tags TEXT NOT NULL DEFAULT '[]',
  estimated_minutes INTEGER NOT NULL DEFAULT 30,
  actual_seconds INTEGER NOT NULL DEFAULT 0,
  scheduled_date TEXT NOT NULL,
  original_date TEXT NOT NULL,
  scheduled_start TEXT,
  scheduled_end TEXT,
  is_top_three INTEGER NOT NULL DEFAULT 0,
  recurrence_rule TEXT,
  recurrence_template_id TEXT,
  google_event_id TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_scheduled_date ON tasks(scheduled_date);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_lifecycle ON tasks(lifecycle);

CREATE TABLE IF NOT EXISTS subtasks (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  title TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_subtasks_task_id ON subtasks(task_id);

CREATE TABLE IF NOT EXISTS recurring_templates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 2,
  category TEXT NOT NULL DEFAULT 'Work',
  tags TEXT NOT NULL DEFAULT '[]',
  estimated_minutes INTEGER NOT NULL DEFAULT 30,
  scheduled_start TEXT,
  scheduled_end TEXT,
  cadence TEXT NOT NULL DEFAULT 'daily',
  days_of_week TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
  active INTEGER NOT NULL DEFAULT 1,
  streak INTEGER NOT NULL DEFAULT 0,
  last_completed_date TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS focus_sessions (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  task_title TEXT NOT NULL,
  mode TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  date TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_date ON focus_sessions(date);

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_iso TEXT NOT NULL,
  end_iso TEXT NOT NULL,
  date TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  html_link TEXT NOT NULL DEFAULT '',
  linked_task_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_date ON calendar_events(date);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export class LocalDatabase {
  private db: Database;
  private readonly filePath: string | null;

  private constructor(db: Database, filePath: string | null) {
    this.db = db;
    this.filePath = filePath;
    this.db.run('PRAGMA foreign_keys = ON;');
    this.db.run(SCHEMA_SQL);
    this.persist();
  }

  /**
   * Opens or creates an embedded SQLite database at the given file path.
   * Pass null for an in-memory database (useful for unit tests).
   */
  public static async open(filePath: string | null): Promise<LocalDatabase> {
    const SQL = await getSqlJs();
    if (filePath && fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      return new LocalDatabase(new SQL.Database(buffer), filePath);
    }
    if (filePath) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }
    return new LocalDatabase(new SQL.Database(), filePath);
  }

  public getPath(): string {
    return this.filePath ?? ':memory:';
  }

  public run(sql: string, params: unknown[] = []): void {
    this.db.run(sql, params as (string | number | null | Uint8Array)[]);
    this.persist();
  }

  public exec(sql: string): void {
    this.db.exec(sql);
    this.persist();
  }

  public all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params as (string | number | null | Uint8Array)[]);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  public get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | undefined {
    const rows = this.all<T>(sql, params);
    return rows[0];
  }

  public persist(): void {
    if (!this.filePath) {
      return;
    }
    const data = this.db.export();
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.filePath);
  }

  public close(): void {
    this.persist();
    this.db.close();
  }
}
