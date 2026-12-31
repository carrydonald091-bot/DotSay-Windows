import { contextBridge, ipcRenderer } from 'electron';

export interface DotSayBridgeAPI {
  getBootstrap: () => Promise<unknown>;
  saveConfig: (partial: unknown) => Promise<unknown>;
  setRewriteMode: (mode: string) => Promise<unknown>;
  reloadSkills: () => Promise<unknown>;
  openSkillDirectory: () => Promise<string>;
  getPromptPreview: (mode: string) => Promise<string>;
  testPotetoRewrite: (draft: string, mode?: string) => Promise<unknown>;
  fetchLLMModels: (baseURL: string, apiKey: string) => Promise<string[]>;
  rewriteLastText: () => Promise<unknown>;
  submitRecordedWav: (wavBytes: Uint8Array, forceRaw: boolean) => Promise<unknown>;
  getHistory: () => Promise<unknown[]>;
  deleteHistory: (id: string) => Promise<unknown[]>;
  clearHistory: () => Promise<unknown[]>;
  copyText: (text: string) => Promise<boolean>;
  getDiagnostics: () => Promise<unknown[]>;
  clearDiagnostics: () => Promise<unknown[]>;
  toggleManualRecording: (forceRaw: boolean) => Promise<unknown>;
  onRecordingCommand: (cb: (payload: { action: 'start' | 'stop'; forceRaw: boolean; badge: string }) => void) => void;
  onConfigUpdated: (cb: (config: unknown) => void) => void;
  onHistoryUpdated: (cb: (entries: unknown[]) => void) => void;
  onHudUpdate: (cb: (state: unknown) => void) => void;
}

const api: DotSayBridgeAPI = {
  getBootstrap: () => ipcRenderer.invoke('dotsay:bootstrap'),
  saveConfig: (partial) => ipcRenderer.invoke('dotsay:save-config', partial),
  setRewriteMode: (mode) => ipcRenderer.invoke('dotsay:set-mode', mode),
  reloadSkills: () => ipcRenderer.invoke('dotsay:reload-skills'),
  openSkillDirectory: () => ipcRenderer.invoke('dotsay:open-skill-dir'),
  getPromptPreview: (mode) => ipcRenderer.invoke('dotsay:prompt-preview', mode),
  testPotetoRewrite: (draft, mode) => ipcRenderer.invoke('dotsay:test-poteto', { draft, mode }),
  fetchLLMModels: (baseURL, apiKey) => ipcRenderer.invoke('dotsay:fetch-llm-models', { baseURL, apiKey }),
  rewriteLastText: () => ipcRenderer.invoke('dotsay:rewrite-last'),
  submitRecordedWav: (wavBytes, forceRaw) =>
    ipcRenderer.invoke('dotsay:submit-wav', { wavBytes: Array.from(wavBytes), forceRaw }),
  getHistory: () => ipcRenderer.invoke('dotsay:get-history'),
  deleteHistory: (id) => ipcRenderer.invoke('dotsay:delete-history', id),
  clearHistory: () => ipcRenderer.invoke('dotsay:clear-history'),
  copyText: (text) => ipcRenderer.invoke('dotsay:copy-text', text),
  getDiagnostics: () => ipcRenderer.invoke('dotsay:get-diagnostics'),
  clearDiagnostics: () => ipcRenderer.invoke('dotsay:clear-diagnostics'),
  toggleManualRecording: (forceRaw) => ipcRenderer.invoke('dotsay:toggle-recording', { forceRaw }),
  onRecordingCommand: (cb) => {
    ipcRenderer.on('dotsay:recording-command', (_evt, payload) => cb(payload));
  },
  onConfigUpdated: (cb) => {
    ipcRenderer.on('dotsay:config-updated', (_evt, payload) => cb(payload));
  },
  onHistoryUpdated: (cb) => {
    ipcRenderer.on('dotsay:history-updated', (_evt, payload) => cb(payload));
  },
  onHudUpdate: (cb) => {
    ipcRenderer.on('dotsay:hud-update', (_evt, payload) => cb(payload));
  },
};

contextBridge.exposeInMainWorld('dotsay', api);
