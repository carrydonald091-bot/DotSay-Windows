import { randomUUID } from 'crypto';
import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray,
} from 'electron';
import fs from 'fs';
import path from 'path';
import { transcribeWithFailover } from '../core/asrClient';
import {
  ALL_REWRITE_MODES,
  AppConfig,
  LLM_VENDORS,
  REWRITE_MODE_META,
  RewriteMode,
} from '../core/config';
import { fetchAvailableModels } from '../core/llmClient';
import { buildPotetoSystemPrompt } from '../core/potetoPromptBuilder';
import { PotetoSkillLoader } from '../core/potetoSkillLoader';
import { runRewritePipeline } from '../core/rewritePipeline';
import { ConfigStore, DiagnosticLogStore, HistoryStore } from '../core/stores';
import {
  deliverTextWithSmartPaste,
  getActiveWindowContext,
} from '../platform/windowsBridge';

let tray: Tray | null = null;
let mainWindow: BrowserWindow | null = null;
let hudWindow: BrowserWindow | null = null;
let isQuitting = false;
let isRecording = false;
let recordingForceRaw = false;
let activeWindowAtStart: Awaited<ReturnType<typeof getActiveWindowContext>> | null = null;
let lastRawTranscript: string | null = null;
let hudHideTimer: NodeJS.Timeout | null = null;

let configStore!: ConfigStore;
let historyStore!: HistoryStore;
let diagnosticsStore!: DiagnosticLogStore;
const skillLoader = new PotetoSkillLoader();

function resolveResourcePath(...segments: string[]): string {
  const candidates = [
    path.join(process.resourcesPath, ...segments),
    path.resolve(__dirname, '..', '..', '..', 'resources', ...segments),
    path.resolve(process.cwd(), 'resources', ...segments),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0];
}

function getUserSkillDir(): string {
  return PotetoSkillLoader.defaultUserSkillDirectory(app.getPath('userData'));
}

function loadCurrentSkillSnapshot() {
  return skillLoader.load({
    customDirectory: configStore.get().poteto.customSkillDirectory,
    userSkillDirectory: getUserSkillDir(),
    bundledSkillDirectory: resolveResourcePath('skills', 'poteto-distilled'),
  });
}

function showHud(state: {
  kind: 'recording' | 'processing' | 'toast' | 'hide';
  text?: string;
  badge?: string;
  style?: 'success' | 'warning' | 'error';
  durationMs?: number;
}): void {
  if (hudHideTimer) {
    clearTimeout(hudHideTimer);
    hudHideTimer = null;
  }
  if (!hudWindow || hudWindow.isDestroyed()) return;

  if (state.kind === 'hide') {
    hudWindow.hide();
    return;
  }

  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const work = display.workArea;
  const width = 420;
  const height = 64;
  hudWindow.setBounds({
    x: Math.round(work.x + (work.width - width) / 2),
    y: Math.round(work.y + work.height - height - 18),
    width,
    height,
  });
  hudWindow.webContents.send('dotsay:hud-update', state);
  hudWindow.showInactive();

  if (state.kind === 'toast') {
    hudHideTimer = setTimeout(() => {
      if (hudWindow && !hudWindow.isDestroyed()) {
        hudWindow.hide();
      }
    }, state.durationMs ?? 1800);
  }
}

function createHudWindow(): void {
  hudWindow = new BrowserWindow({
    width: 420,
    height: 64,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  hudWindow.setIgnoreMouseEvents(true);
  const hudHtml = path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'hud.html');
  hudWindow.loadFile(hudHtml).catch(() => {});
}

function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  }

  const win = new BrowserWindow({
    width: 860,
    height: 660,
    minWidth: 740,
    minHeight: 560,
    title: 'DotSay Windows · 土豆姐语音提示词工具',
    backgroundColor: '#0f131a',
    icon: resolveResourcePath('icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.on('close', (evt) => {
    if (!isQuitting) {
      evt.preventDefault();
      win.hide();
    }
  });

  const indexHtml = path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'index.html');
  win.loadFile(indexHtml).catch(() => {});
  mainWindow = win;
  return win;
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const cfg = configStore.get();
  const activeMode = cfg.poteto.activeMode;
  const meta = REWRITE_MODE_META[activeMode];

  tray.setToolTip(`DotSay Windows [${meta.shortBadge}] — ${isRecording ? '录音中' : '就绪'}`);

  const modeItems: Electron.MenuItemConstructorOptions[] = ALL_REWRITE_MODES.map((mode) => ({
    label: REWRITE_MODE_META[mode].displayName,
    type: 'radio',
    checked: mode === activeMode,
    click: () => {
      configStore.save({ poteto: { ...configStore.get().poteto, activeMode: mode } });
      rebuildTrayMenu();
      mainWindow?.webContents.send('dotsay:config-updated', configStore.get());
      showHud({
        kind: 'toast',
        text: `已切换：${REWRITE_MODE_META[mode].displayName}`,
        style: 'success',
        durationMs: 1400,
      });
    },
  }));

  const recentEntries = historyStore.list().slice(0, 8);
  const historySubmenu: Electron.MenuItemConstructorOptions[] =
    recentEntries.length === 0
      ? [{ label: '暂无历史记录', enabled: false }]
      : [
          ...recentEntries.map((entry) => {
            const preview = entry.finalText.replace(/\s+/g, ' ').slice(0, 44);
            return {
              label: `${entry.rewriteMode ? `[${entry.rewriteMode}] ` : ''}${preview}${entry.finalText.length > 44 ? '…' : ''}`,
              click: () => {
                clipboard.writeText(entry.finalText);
                showHud({ kind: 'toast', text: '已复制到剪贴板', style: 'success', durationMs: 1300 });
              },
            };
          }),
          { type: 'separator' },
          {
            label: '打开设置查看全部历史…',
            click: () => createMainWindow(),
          },
        ];

  const menu = Menu.buildFromTemplate([
    { label: `改写模式（当前：${meta.shortBadge}）`, enabled: false },
    ...modeItems,
    { type: 'separator' },
    {
      label: isRecording ? '停止录音并改写' : `开始录音（${cfg.trigger.primaryHotkey || '未设快捷键'}）`,
      click: () => {
        void toggleRecordingSession(false);
      },
    },
    {
      label: '用当前模式重新改写上次文本',
      enabled: Boolean(lastRawTranscript || historyStore.list().length > 0),
      click: () => {
        void rewriteLastTranscript();
      },
    },
    { label: '最近转写记录', submenu: historySubmenu },
    { type: 'separator' },
    {
      label: '打开 Skill 目录（热更新）',
      click: () => {
        const dir = skillLoader.ensureUserSkillDirectorySeeded(
          getUserSkillDir(),
          resolveResourcePath('skills', 'poteto-distilled')
        );
        void shell.openPath(dir);
      },
    },
    {
      label: '设置…',
      click: () => createMainWindow(),
    },
    { type: 'separator' },
    {
      label: '退出 DotSay Windows',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function registerGlobalHotkeys(): { primaryOk: boolean; rawOk: boolean } {
  globalShortcut.unregisterAll();
  const cfg = configStore.get();
  let primaryOk = false;
  let rawOk = false;

  const primary = cfg.trigger.primaryHotkey.trim();
  if (primary) {
    try {
      primaryOk = globalShortcut.register(primary, () => {
        void toggleRecordingSession(false);
      });
    } catch {
      primaryOk = false;
    }
  }

  const rawKey = cfg.trigger.rawHotkey.trim();
  if (rawKey && rawKey.toLowerCase() !== primary.toLowerCase()) {
    try {
      rawOk = globalShortcut.register(rawKey, () => {
        void toggleRecordingSession(true);
      });
    } catch {
      rawOk = false;
    }
  }

  diagnosticsStore.record('hotkeys_registered', {
    primary: primary || 'none',
    primaryOk: String(primaryOk),
    raw: rawKey || 'none',
    rawOk: String(rawOk),
  });
  return { primaryOk, rawOk };
}

async function toggleRecordingSession(forceRaw: boolean): Promise<{ recording: boolean }> {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }

  if (!isRecording) {
    isRecording = true;
    recordingForceRaw = forceRaw;
    activeWindowAtStart = await getActiveWindowContext();
    const cfg = configStore.get();
    const badge = forceRaw ? '仅原文' : REWRITE_MODE_META[cfg.poteto.activeMode].shortBadge;
    diagnosticsStore.record('recording_started', {
      forceRaw: String(forceRaw),
      mode: cfg.poteto.activeMode,
      app: activeWindowAtStart.appName ?? 'unknown',
    });
    showHud({ kind: 'recording', badge, text: '录音中… 再按一次结束' });
    rebuildTrayMenu();
    mainWindow?.webContents.send('dotsay:recording-command', { action: 'start', forceRaw, badge });
  } else {
    isRecording = false;
    showHud({ kind: 'processing', text: '识别中…' });
    rebuildTrayMenu();
    mainWindow?.webContents.send('dotsay:recording-command', {
      action: 'stop',
      forceRaw: recordingForceRaw,
      badge: '',
    });
  }
  return { recording: isRecording };
}

async function processTranscriptAndDeliver(params: {
  rawText: string;
  forceRaw: boolean;
  asrElapsedMs?: number;
  asrProviderName?: string;
  activeWindow?: Awaited<ReturnType<typeof getActiveWindowContext>> | null;
  copyOnly?: boolean;
}) {
  const cfg = configStore.get();
  const totalStart = Date.now();
  const snapshot = loadCurrentSkillSnapshot();
  const stageTitle = params.forceRaw
    ? '输出原文'
    : REWRITE_MODE_META[cfg.poteto.activeMode].processingStageTitle;
  showHud({ kind: 'processing', text: stageTitle });

  const rewrite = await runRewritePipeline({
    rawText: params.rawText,
    config: cfg,
    forceRaw: params.forceRaw,
    activeWindow: params.activeWindow,
    snapshot,
  });

  if (rewrite.blockedEmptyOrNoise) {
    diagnosticsStore.record('auto_route_blocked', { reason: rewrite.reason ?? 'empty_or_noise' });
    showHud({
      kind: 'toast',
      text: rewrite.warningMessage ?? '未识别到有效语音内容',
      style: 'warning',
      durationMs: 1800,
    });
    return { rewrite, paste: null };
  }

  lastRawTranscript = params.rawText;

  const paste = await deliverTextWithSmartPaste({
    text: rewrite.finalText,
    clipboard: {
      readText: () => clipboard.readText(),
      writeText: (t) => clipboard.writeText(t),
    },
    restoreDelayMs: cfg.behavior.pasteRestoreDelayMs,
    terminalMultilineMode: cfg.behavior.terminalMultilineMode,
    isPotetoMode: REWRITE_MODE_META[rewrite.resolvedMode].isPotetoMode,
    activeWindow: params.activeWindow,
    copyOnly: params.copyOnly,
  });

  const totalSec = ((Date.now() - totalStart) + (params.asrElapsedMs ?? 0)) / 1000;
  historyStore.record({
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    finalText: paste.text || rewrite.finalText,
    rawASRText: params.rawText,
    elapsedSeconds: totalSec,
    asrElapsedSeconds: params.asrElapsedMs ? params.asrElapsedMs / 1000 : undefined,
    llmElapsedSeconds: rewrite.llmElapsedMs ? rewrite.llmElapsedMs / 1000 : undefined,
    appName: params.activeWindow?.appName ?? null,
    asrModelName: params.asrProviderName ?? null,
    llmModelName: rewrite.providerName,
    rewriteMode: rewrite.historyModeBadge,
    copiedOnly: paste.method === 'copiedFallback',
  });

  diagnosticsStore.record('delivery_completed', {
    requestedMode: rewrite.requestedMode,
    resolvedMode: rewrite.resolvedMode,
    confidence: rewrite.confidence ?? 'n/a',
    method: paste.method,
    chars: String((paste.text || rewrite.finalText).length),
  });

  mainWindow?.webContents.send('dotsay:history-updated', historyStore.list());
  rebuildTrayMenu();

  const timeSuffix = cfg.behavior.showElapsedTime ? ` · ${totalSec.toFixed(1)}s` : '';
  if (rewrite.warningMessage) {
    showHud({ kind: 'toast', text: rewrite.warningMessage, style: 'warning', durationMs: 2200 });
  } else if (paste.method === 'copiedFallback') {
    const prefix = rewrite.hudPrefix ? `${rewrite.hudPrefix} · 已复制` : '已复制到剪贴板';
    showHud({ kind: 'toast', text: `${prefix}${timeSuffix}`, style: 'success', durationMs: 1600 });
  } else {
    const prefix = rewrite.hudPrefix || REWRITE_MODE_META[rewrite.resolvedMode].shortBadge;
    showHud({ kind: 'toast', text: `${prefix}${timeSuffix}`, style: 'success', durationMs: 1400 });
  }

  return { rewrite, paste };
}

async function rewriteLastTranscript() {
  const source =
    lastRawTranscript ||
    (() => {
      const latest = historyStore.list()[0];
      return latest ? latest.rawASRText || latest.finalText : null;
    })();
  if (!source) {
    showHud({ kind: 'toast', text: '暂无可重新改写的历史文本', style: 'warning', durationMs: 1500 });
    return null;
  }
  const winCtx = await getActiveWindowContext();
  return processTranscriptAndDeliver({
    rawText: source,
    forceRaw: false,
    activeWindow: winCtx,
  });
}

function setupIPC(): void {
  ipcMain.handle('dotsay:bootstrap', () => {
    const snapshot = loadCurrentSkillSnapshot();
    return {
      platform: process.platform,
      arch: process.arch,
      version: app.getVersion(),
      config: configStore.get(),
      modes: ALL_REWRITE_MODES.map((m) => REWRITE_MODE_META[m]),
      llmVendors: LLM_VENDORS,
      skillStatus: snapshot.statusSummary,
      skillDirectory: getUserSkillDir(),
      history: historyStore.list(),
      diagnostics: diagnosticsStore.list(),
    };
  });

  ipcMain.handle('dotsay:save-config', (_evt, partial: Partial<AppConfig>) => {
    const updated = configStore.save(partial);
    registerGlobalHotkeys();
    if (process.platform === 'win32' || process.platform === 'darwin') {
      try {
        app.setLoginItemSettings({ openAtLogin: updated.behavior.launchAtLogin });
      } catch {
        // ignore in unsigned/dev mode
      }
    }
    rebuildTrayMenu();
    mainWindow?.webContents.send('dotsay:config-updated', updated);
    return {
      config: updated,
      skillStatus: loadCurrentSkillSnapshot().statusSummary,
    };
  });

  ipcMain.handle('dotsay:set-mode', (_evt, mode: RewriteMode) => {
    const updated = configStore.save({ poteto: { ...configStore.get().poteto, activeMode: mode } });
    rebuildTrayMenu();
    mainWindow?.webContents.send('dotsay:config-updated', updated);
    return updated;
  });

  ipcMain.handle('dotsay:reload-skills', () => {
    skillLoader.invalidateCache();
    const snap = loadCurrentSkillSnapshot();
    return { skillStatus: snap.statusSummary, loadedCharCount: snap.loadedCharCount };
  });

  ipcMain.handle('dotsay:open-skill-dir', async () => {
    const dir = skillLoader.ensureUserSkillDirectorySeeded(
      getUserSkillDir(),
      resolveResourcePath('skills', 'poteto-distilled')
    );
    skillLoader.invalidateCache();
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('dotsay:prompt-preview', (_evt, mode: RewriteMode) => {
    const snap = loadCurrentSkillSnapshot();
    return buildPotetoSystemPrompt(mode, snap);
  });

  ipcMain.handle('dotsay:test-poteto', async (_evt, payload: { draft: string; mode?: RewriteMode }) => {
    const cfg = configStore.get();
    const snapshot = loadCurrentSkillSnapshot();
    return runRewritePipeline({
      rawText: payload.draft,
      config: cfg,
      modeOverride: payload.mode ?? cfg.poteto.activeMode,
      snapshot,
    });
  });

  ipcMain.handle('dotsay:fetch-llm-models', async (_evt, payload: { baseURL: string; apiKey: string }) => {
    return fetchAvailableModels(payload.baseURL, payload.apiKey);
  });

  ipcMain.handle('dotsay:rewrite-last', async () => {
    return rewriteLastTranscript();
  });

  ipcMain.handle('dotsay:toggle-recording', async (_evt, payload: { forceRaw: boolean }) => {
    return toggleRecordingSession(Boolean(payload?.forceRaw));
  });

  ipcMain.handle('dotsay:submit-wav', async (_evt, payload: { wavBytes: number[]; forceRaw: boolean }) => {
    const cfg = configStore.get();
    const wavBuf = Buffer.from(payload.wavBytes);
    const asrStart = Date.now();
    try {
      const asr = await transcribeWithFailover(wavBuf, cfg.asrProfiles);
      const asrMs = Date.now() - asrStart;
      if (!asr.text.trim()) {
        showHud({ kind: 'toast', text: '未识别到语音内容', style: 'warning', durationMs: 1500 });
        return { ok: false, error: '未识别到语音内容' };
      }
      const delivery = await processTranscriptAndDeliver({
        rawText: asr.text,
        forceRaw: payload.forceRaw,
        asrElapsedMs: asrMs,
        asrProviderName: asr.providerName,
        activeWindow: activeWindowAtStart,
      });
      return { ok: true, asr, delivery };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      diagnosticsStore.record('asr_failed', { error: msg });
      showHud({ kind: 'toast', text: `听写失败：${msg.slice(0, 60)}`, style: 'error', durationMs: 2400 });
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('dotsay:get-history', () => historyStore.list());
  ipcMain.handle('dotsay:delete-history', (_evt, id: string) => {
    historyStore.remove(id);
    rebuildTrayMenu();
    return historyStore.list();
  });
  ipcMain.handle('dotsay:clear-history', () => {
    historyStore.clear();
    rebuildTrayMenu();
    return [];
  });
  ipcMain.handle('dotsay:copy-text', (_evt, text: string) => {
    clipboard.writeText(text);
    return true;
  });
  ipcMain.handle('dotsay:get-diagnostics', () => diagnosticsStore.list());
  ipcMain.handle('dotsay:clear-diagnostics', () => {
    diagnosticsStore.clear();
    return [];
  });
}

const smokeArg = process.argv.find((a) => a.startsWith('--smoke-screenshot='));
const smokeScreenshotPath = smokeArg ? smokeArg.slice('--smoke-screenshot='.length) : null;

const gotLock = smokeScreenshotPath ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    createMainWindow();
  });

  app.whenReady().then(async () => {
    const userDataDir = app.getPath('userData');
    configStore = new ConfigStore(userDataDir);
    historyStore = new HistoryStore(userDataDir);
    diagnosticsStore = new DiagnosticLogStore(userDataDir);

    setupIPC();
    createHudWindow();

    const trayIcon = nativeImage
      .createFromPath(resolveResourcePath('tray.png'))
      .resize({ width: 18, height: 18 });
    tray = new Tray(trayIcon);
    tray.on('double-click', () => createMainWindow());
    rebuildTrayMenu();
    registerGlobalHotkeys();

    const win = createMainWindow();

    if (smokeScreenshotPath) {
      win.webContents.once('did-finish-load', async () => {
        await new Promise((r) => setTimeout(r, 900));
        const image = await win.webContents.capturePage();
        fs.mkdirSync(path.dirname(smokeScreenshotPath), { recursive: true });
        fs.writeFileSync(smokeScreenshotPath, image.toPNG());
        isQuitting = true;
        app.quit();
      });
    }
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    // Keep alive in system tray unless quitting
    if (isQuitting) app.quit();
  });
}
