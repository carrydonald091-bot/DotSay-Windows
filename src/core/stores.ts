import fs from 'fs';
import path from 'path';
import { AppConfig, createDefaultAppConfig, normalizeAppConfig } from './config';

export interface HistoryEntry {
  id: string;
  createdAt: string;
  finalText: string;
  rawASRText: string;
  elapsedSeconds?: number;
  asrElapsedSeconds?: number;
  llmElapsedSeconds?: number;
  appName?: string | null;
  asrModelName?: string | null;
  llmModelName?: string | null;
  rewriteMode?: string | null;
  copiedOnly: boolean;
}

export interface DiagnosticEvent {
  id: string;
  timestamp: string;
  stage: string;
  details: Record<string, string>;
}

function writeJSONAtomically(filePath: string, payload: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export class ConfigStore {
  private config: AppConfig;
  public readonly filePath: string;

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, 'config.json');
    this.config = this.load();
  }

  private load(): AppConfig {
    try {
      if (!fs.existsSync(this.filePath)) {
        const fresh = createDefaultAppConfig();
        writeJSONAtomically(this.filePath, fresh);
        return fresh;
      }
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<AppConfig>;
      return normalizeAppConfig(parsed);
    } catch {
      return createDefaultAppConfig();
    }
  }

  public get(): AppConfig {
    return this.config;
  }

  public save(next: Partial<AppConfig>): AppConfig {
    this.config = normalizeAppConfig({
      ...this.config,
      ...next,
      trigger: { ...this.config.trigger, ...(next.trigger ?? {}) },
      behavior: { ...this.config.behavior, ...(next.behavior ?? {}) },
      llmPipeline: { ...this.config.llmPipeline, ...(next.llmPipeline ?? {}) },
      poteto: { ...this.config.poteto, ...(next.poteto ?? {}) },
    });
    writeJSONAtomically(this.filePath, this.config);
    return this.config;
  }
}

export class HistoryStore {
  private entries: HistoryEntry[] = [];
  public readonly filePath: string;
  public static readonly MAX_ENTRIES = 500;

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, 'history.json');
    this.entries = this.load();
  }

  private load(): HistoryEntry[] {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed.slice(0, HistoryStore.MAX_ENTRIES) : [];
    } catch {
      return [];
    }
  }

  public list(): HistoryEntry[] {
    return this.entries;
  }

  public record(entry: HistoryEntry): void {
    if (!entry.finalText.trim()) return;
    this.entries.unshift(entry);
    if (this.entries.length > HistoryStore.MAX_ENTRIES) {
      this.entries = this.entries.slice(0, HistoryStore.MAX_ENTRIES);
    }
    writeJSONAtomically(this.filePath, this.entries);
  }

  public remove(id: string): void {
    this.entries = this.entries.filter((e) => e.id !== id);
    writeJSONAtomically(this.filePath, this.entries);
  }

  public clear(): void {
    this.entries = [];
    writeJSONAtomically(this.filePath, this.entries);
  }
}

export class DiagnosticLogStore {
  private events: DiagnosticEvent[] = [];
  public readonly filePath: string;
  public static readonly MAX_EVENTS = 500;

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, 'diagnostics.json');
    this.events = this.load();
  }

  private load(): DiagnosticEvent[] {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed.slice(-DiagnosticLogStore.MAX_EVENTS) : [];
    } catch {
      return [];
    }
  }

  public list(): DiagnosticEvent[] {
    return this.events;
  }

  public record(stage: string, details: Record<string, string> = {}): void {
    this.events.push({
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      stage,
      details,
    });
    if (this.events.length > DiagnosticLogStore.MAX_EVENTS) {
      this.events = this.events.slice(-DiagnosticLogStore.MAX_EVENTS);
    }
    writeJSONAtomically(this.filePath, this.events);
  }

  public clear(): void {
    this.events = [];
    writeJSONAtomically(this.filePath, this.events);
  }
}
