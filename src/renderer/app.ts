interface Window {
  dotsay: {
    getBootstrap: () => Promise<any>;
    saveConfig: (partial: any) => Promise<any>;
    setRewriteMode: (mode: string) => Promise<any>;
    reloadSkills: () => Promise<any>;
    openSkillDirectory: () => Promise<string>;
    getPromptPreview: (mode: string) => Promise<string>;
    testPotetoRewrite: (draft: string, mode?: string) => Promise<any>;
    fetchLLMModels: (baseURL: string, apiKey: string) => Promise<string[]>;
    rewriteLastText: () => Promise<any>;
    submitRecordedWav: (wavBytes: Uint8Array, forceRaw: boolean) => Promise<any>;
    getHistory: () => Promise<any[]>;
    deleteHistory: (id: string) => Promise<any[]>;
    clearHistory: () => Promise<any[]>;
    copyText: (text: string) => Promise<boolean>;
    getDiagnostics: () => Promise<any[]>;
    clearDiagnostics: () => Promise<any[]>;
    toggleManualRecording: (forceRaw: boolean) => Promise<{ recording: boolean }>;
    onRecordingCommand: (cb: (payload: { action: 'start' | 'stop'; forceRaw: boolean; badge: string }) => void) => void;
    onConfigUpdated: (cb: (config: any) => void) => void;
    onHistoryUpdated: (cb: (entries: any[]) => void) => void;
  };
}

let state: any = null;
let mediaStream: MediaStream | null = null;
let audioCtx: AudioContext | null = null;
let audioChunks: Float32Array[] = [];
let processorNode: ScriptProcessorNode | null = null;
let recordingSampleRate = 48000;

function encodePCM16Wav(chunks: Float32Array[], inputRate: number, targetRate = 16000): Uint8Array {
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = Math.min(merged.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, merged[srcIdx]));
    pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }

  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  let pos = 44;
  for (let i = 0; i < pcm.length; i++) {
    view.setInt16(pos, pcm[i], true);
    pos += 2;
  }
  return new Uint8Array(buffer);
}

async function startMicCapture(): Promise<void> {
  audioChunks = [];
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  audioCtx = new AudioContext();
  recordingSampleRate = audioCtx.sampleRate;
  const source = audioCtx.createMediaStreamSource(mediaStream);
  processorNode = audioCtx.createScriptProcessor(4096, 1, 1);
  processorNode.onaudioprocess = (e) => {
    const channel = e.inputBuffer.getChannelData(0);
    audioChunks.push(new Float32Array(channel));
  };
  source.connect(processorNode);
  processorNode.connect(audioCtx.destination);
}

async function stopMicCaptureAndSubmit(forceRaw: boolean): Promise<void> {
  if (processorNode) {
    processorNode.disconnect();
    processorNode = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  if (audioCtx) {
    await audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  const wav = encodePCM16Wav(audioChunks, recordingSampleRate, 16000);
  audioChunks = [];
  await window.dotsay.submitRecordedWav(wav, forceRaw);
}

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function renderModes(): void {
  const grid = $('modeGrid');
  grid.innerHTML = '';
  const activeMode = state.config.poteto.activeMode;

  for (const mode of state.modes) {
    const btn = document.createElement('button');
    btn.className = `mode-tile${mode.id === activeMode ? ' selected' : ''}`;
    btn.innerHTML = `<div class="mode-tile-title">${mode.displayName}</div><div class="mode-tile-sub">${mode.subtitle}</div>`;
    btn.onclick = async () => {
      state.config = await window.dotsay.setRewriteMode(mode.id);
      renderAll();
    };
    grid.appendChild(btn);
  }
}

function renderLLMProfiles(): void {
  const list = $('llmList');
  list.innerHTML = '';
  const profiles = state.config.llmPipeline.profiles as any[];
  profiles.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'profile-row';
    row.innerHTML = `
      <div class="profile-row-top">
        <input type="checkbox" data-role="enabled" ${p.enabled ? 'checked' : ''} />
        <span class="badge">${p.preset}</span>
        <input type="text" data-role="name" value="${escapeHtml(p.name)}" style="flex:1;" />
        <button class="btn btn-ghost" data-role="fetch">拉取模型</button>
        <button class="btn btn-danger" data-role="delete">删除</button>
      </div>
      <div class="profile-fields">
        <input type="text" data-role="baseURL" placeholder="Base URL (https://... 或 http://127.0.0.1:...)" value="${escapeHtml(p.baseURL)}" />
        <input type="text" data-role="model" placeholder="模型 ID" value="${escapeHtml(p.model)}" />
        <input type="password" data-role="apiKey" placeholder="${p.preset === 'ollama' || p.preset === 'lmStudio' ? '本地可留空' : 'API Key'}" value="${escapeHtml(p.apiKey)}" />
        <button class="btn btn-primary" data-role="save">保存</button>
      </div>
    `;
    const getUpdated = () => ({
      ...p,
      enabled: (row.querySelector('[data-role="enabled"]') as HTMLInputElement).checked,
      name: (row.querySelector('[data-role="name"]') as HTMLInputElement).value.trim(),
      baseURL: (row.querySelector('[data-role="baseURL"]') as HTMLInputElement).value.trim(),
      model: (row.querySelector('[data-role="model"]') as HTMLInputElement).value.trim(),
      apiKey: (row.querySelector('[data-role="apiKey"]') as HTMLInputElement).value.trim(),
    });
    (row.querySelector('[data-role="save"]') as HTMLButtonElement).onclick = async () => {
      const next = [...state.config.llmPipeline.profiles];
      next[idx] = getUpdated();
      const res = await window.dotsay.saveConfig({ llmPipeline: { profiles: next } });
      state.config = res.config;
      renderAll();
    };
    (row.querySelector('[data-role="delete"]') as HTMLButtonElement).onclick = async () => {
      const next = state.config.llmPipeline.profiles.filter((_: any, i: number) => i !== idx);
      const res = await window.dotsay.saveConfig({ llmPipeline: { profiles: next } });
      state.config = res.config;
      renderAll();
    };
    (row.querySelector('[data-role="fetch"]') as HTMLButtonElement).onclick = async () => {
      const cur = getUpdated();
      try {
        const models = await window.dotsay.fetchLLMModels(cur.baseURL, cur.apiKey);
        if (models.length > 0) {
          (row.querySelector('[data-role="model"]') as HTMLInputElement).value = models[0];
          alert(`已拉取 ${models.length} 个模型，前 8 个：\n${models.slice(0, 8).join('\n')}`);
        }
      } catch (err: any) {
        alert(`拉取失败：${err?.message || err}`);
      }
    };
    list.appendChild(row);
  });
}

function renderASRProfiles(): void {
  const list = $('asrList');
  list.innerHTML = '';
  const profiles = state.config.asrProfiles as any[];
  profiles.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'profile-row';
    const isCli = p.kind === 'localCli';
    row.innerHTML = `
      <div class="profile-row-top">
        <input type="checkbox" data-role="enabled" ${p.enabled ? 'checked' : ''} />
        <span class="badge">${isCli ? '本地 CLI' : 'Whisper HTTP'}</span>
        <input type="text" data-role="name" value="${escapeHtml(p.name)}" style="flex:1;" />
        <button class="btn btn-danger" data-role="delete">删除</button>
      </div>
      <div class="profile-fields">
        <input type="text" data-role="col1" placeholder="${isCli ? 'whisper-cli.exe 路径' : 'Base URL'}" value="${escapeHtml(isCli ? p.cliBinaryPath : p.baseURL)}" />
        <input type="text" data-role="col2" placeholder="${isCli ? '参数模板含 {wav}' : '模型 ID (如 whisper-1)'}" value="${escapeHtml(isCli ? p.cliArgsTemplate : p.model)}" />
        <input type="password" data-role="apiKey" placeholder="${isCli ? 'CLI 无需 Key' : 'API Key（本地可留空）'}" value="${escapeHtml(p.apiKey)}" ${isCli ? 'disabled' : ''} />
        <button class="btn btn-primary" data-role="save">保存</button>
      </div>
    `;
    (row.querySelector('[data-role="save"]') as HTMLButtonElement).onclick = async () => {
      const next = [...state.config.asrProfiles];
      const col1 = (row.querySelector('[data-role="col1"]') as HTMLInputElement).value.trim();
      const col2 = (row.querySelector('[data-role="col2"]') as HTMLInputElement).value.trim();
      next[idx] = {
        ...p,
        enabled: (row.querySelector('[data-role="enabled"]') as HTMLInputElement).checked,
        name: (row.querySelector('[data-role="name"]') as HTMLInputElement).value.trim(),
        ...(isCli ? { cliBinaryPath: col1, cliArgsTemplate: col2 } : { baseURL: col1, model: col2 }),
        apiKey: (row.querySelector('[data-role="apiKey"]') as HTMLInputElement).value.trim(),
      };
      const res = await window.dotsay.saveConfig({ asrProfiles: next });
      state.config = res.config;
      renderAll();
    };
    (row.querySelector('[data-role="delete"]') as HTMLButtonElement).onclick = async () => {
      const next = state.config.asrProfiles.filter((_: any, i: number) => i !== idx);
      const res = await window.dotsay.saveConfig({ asrProfiles: next });
      state.config = res.config;
      renderAll();
    };
    list.appendChild(row);
  });
}

function renderHistory(): void {
  const list = $('historyList');
  const query = (($('inputHistorySearch') as HTMLInputElement).value || '').trim().toLowerCase();
  const items = (state.history || []).filter((e: any) => {
    if (!query) return true;
    return (
      (e.finalText || '').toLowerCase().includes(query) ||
      (e.rawASRText || '').toLowerCase().includes(query) ||
      (e.rewriteMode || '').toLowerCase().includes(query) ||
      (e.appName || '').toLowerCase().includes(query)
    );
  });

  if (items.length === 0) {
    list.innerHTML = `<p class="muted">暂无匹配的历史记录。按主快捷键说话或点上方「按此试录」即可生成。</p>`;
    return;
  }

  list.innerHTML = '';
  for (const entry of items) {
    const card = document.createElement('div');
    card.className = 'history-card';
    card.innerHTML = `
      <div>${escapeHtml(entry.finalText)}</div>
      <div class="history-meta">
        <div>
          ${entry.rewriteMode ? `<span class="badge">${escapeHtml(entry.rewriteMode)}</span>` : ''}
          ${entry.appName ? `<span>${escapeHtml(entry.appName)}</span>` : ''}
          ${entry.elapsedSeconds ? `<span>${Number(entry.elapsedSeconds).toFixed(1)}s</span>` : ''}
        </div>
        <div class="btn-row">
          <button class="btn btn-ghost" data-role="copy">复制结果</button>
          ${entry.rawASRText && entry.rawASRText !== entry.finalText ? `<button class="btn btn-ghost" data-role="copyRaw">复制原文</button>` : ''}
          <button class="btn btn-danger" data-role="del">删除</button>
        </div>
      </div>
      ${entry.rawASRText && entry.rawASRText !== entry.finalText ? `<div class="raw-diff"><strong>识别原文：</strong>${escapeHtml(entry.rawASRText)}</div>` : ''}
    `;
    (card.querySelector('[data-role="copy"]') as HTMLButtonElement).onclick = () => window.dotsay.copyText(entry.finalText);
    const copyRawBtn = card.querySelector('[data-role="copyRaw"]') as HTMLButtonElement | null;
    if (copyRawBtn) copyRawBtn.onclick = () => window.dotsay.copyText(entry.rawASRText);
    (card.querySelector('[data-role="del"]') as HTMLButtonElement).onclick = async () => {
      state.history = await window.dotsay.deleteHistory(entry.id);
      renderHistory();
    };
    list.appendChild(card);
  }
}

function renderDiagnostics(): void {
  const box = $('diagnosticsBox');
  const events = state.diagnostics || [];
  box.textContent =
    events.length === 0
      ? '暂无诊断事件。'
      : events
          .slice(-100)
          .reverse()
          .map((e: any) => `[${e.timestamp}] ${e.stage} ${JSON.stringify(e.details)}`)
          .join('\n');
}

function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderAll(): void {
  $('platformBadge').textContent = `v${state.version} · ${state.platform} (${state.arch}) · 方向 B 全量平铺 + 智能自动`;
  $('skillStatusText').textContent = `Skill 来源：${state.skillStatus}`;
  ($('inputTemp') as HTMLInputElement).value = String(state.config.poteto.temperature);
  $('tempValue').textContent = Number(state.config.poteto.temperature).toFixed(2);
  ($('selectMaxTokens') as HTMLSelectElement).value = String(state.config.poteto.maxTokens);
  ($('selectLowConfPolicy') as HTMLSelectElement).value = state.config.poteto.lowConfidencePolicy;
  ($('chkAutoSwitchChat') as HTMLInputElement).checked = Boolean(state.config.poteto.autoSwitchForNonCodingApps);
  ($('inputGlossary') as HTMLInputElement).value = state.config.poteto.customGlossary;

  ($('inputPrimaryHotkey') as HTMLInputElement).value = state.config.trigger.primaryHotkey;
  ($('inputRawHotkey') as HTMLInputElement).value = state.config.trigger.rawHotkey;
  ($('inputPasteDelay') as HTMLInputElement).value = String(state.config.behavior.pasteRestoreDelayMs);
  $('delayValue').textContent = `${state.config.behavior.pasteRestoreDelayMs}ms`;
  ($('selectTerminalMode') as HTMLSelectElement).value = state.config.behavior.terminalMultilineMode;
  ($('chkShowElapsed') as HTMLInputElement).checked = Boolean(state.config.behavior.showElapsedTime);
  ($('chkLaunchAtLogin') as HTMLInputElement).checked = Boolean(state.config.behavior.launchAtLogin);

  renderModes();
  renderLLMProfiles();
  renderASRProfiles();
  renderHistory();
  renderDiagnostics();
}

async function init(): Promise<void> {
  state = await window.dotsay.getBootstrap();

  // Populate vendor presets dropdown
  const presetSelect = $('selectAddLLMPreset') as HTMLSelectElement;
  presetSelect.innerHTML = state.llmVendors
    .map((v: any) => `<option value="${v.preset}">${v.group} · ${v.shortBadge}</option>`)
    .join('');

  // Tab switching
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      const target = (btn as HTMLElement).dataset.tab!;
      $(`tab-${target}`).classList.add('active');
      if (target === 'diagnostics') {
        state.diagnostics = await window.dotsay.getDiagnostics();
        renderDiagnostics();
      }
    });
  });

  // Poteto controls
  $('inputTemp').addEventListener('input', (e) => {
    $('tempValue').textContent = Number((e.target as HTMLInputElement).value).toFixed(2);
  });
  $('inputTemp').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      poteto: { temperature: Number((e.target as HTMLInputElement).value) },
    });
    state.config = res.config;
  });
  $('selectMaxTokens').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      poteto: { maxTokens: Number((e.target as HTMLSelectElement).value) },
    });
    state.config = res.config;
  });
  $('selectLowConfPolicy').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      poteto: { lowConfidencePolicy: (e.target as HTMLSelectElement).value },
    });
    state.config = res.config;
  });
  $('chkAutoSwitchChat').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      poteto: { autoSwitchForNonCodingApps: (e.target as HTMLInputElement).checked },
    });
    state.config = res.config;
  });
  $('inputGlossary').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      poteto: { customGlossary: (e.target as HTMLInputElement).value },
    });
    state.config = res.config;
  });

  // Skill actions
  $('btnReloadSkill').onclick = async () => {
    const res = await window.dotsay.reloadSkills();
    state.skillStatus = res.skillStatus;
    $('skillStatusText').textContent = `Skill 来源：${state.skillStatus}`;
  };
  $('btnOpenSkillDir').onclick = async () => {
    await window.dotsay.openSkillDirectory();
    const res = await window.dotsay.reloadSkills();
    state.skillStatus = res.skillStatus;
    $('skillStatusText').textContent = `Skill 来源：${state.skillStatus}`;
  };
  $('btnTogglePreview').onclick = async () => {
    const box = $('promptPreviewBox');
    if (!box.classList.contains('hidden')) {
      box.classList.add('hidden');
      return;
    }
    box.textContent = (await window.dotsay.getPromptPreview(state.config.poteto.activeMode)) || '（当前模式不加载土豆姐 Prompt）';
    box.classList.remove('hidden');
  };

  // Live rewrite test
  $('btnRunLiveTest').onclick = async () => {
    const draft = ($('inputSampleDraft') as HTMLInputElement).value.trim();
    if (!draft) return;
    const status = $('liveTestStatus');
    const out = $('outputSampleResult') as HTMLTextAreaElement;
    status.className = 'status-pill';
    status.textContent = '改写中…';
    const res = await window.dotsay.testPotetoRewrite(draft);
    if (res.warningMessage) {
      status.className = 'status-pill warn';
      status.textContent = `${res.historyModeBadge} · ${res.warningMessage}`;
    } else {
      const conf = res.confidence ? ` · ${res.confidence}` : '';
      const ms = res.llmElapsedMs ? `${res.llmElapsedMs}ms · ` : '';
      status.textContent = `完成（${ms}${res.historyModeBadge}${conf}${res.providerName ? ` · ${res.providerName}` : ''}）`;
    }
    out.value = res.finalText || '';
  };

  // Add LLM / ASR
  $('btnAddLLM').onclick = async () => {
    const preset = ($('selectAddLLMPreset') as HTMLSelectElement).value;
    const meta = state.llmVendors.find((v: any) => v.preset === preset) || state.llmVendors[0];
    const next = [
      ...state.config.llmPipeline.profiles,
      {
        id: `${Date.now()}`,
        name: `${meta.shortBadge} ${meta.defaultModel}`.trim(),
        enabled: true,
        preset: meta.preset,
        baseURL: meta.defaultBaseURL,
        apiKey: '',
        model: meta.defaultModel,
        thinkingMode: 'auto',
        timeoutSeconds: meta.defaultTimeoutSeconds,
      },
    ];
    const res = await window.dotsay.saveConfig({ llmPipeline: { profiles: next } });
    state.config = res.config;
    renderLLMProfiles();
  };

  $('btnAddASR').onclick = async () => {
    const next = [
      ...state.config.asrProfiles,
      {
        id: `${Date.now()}`,
        name: '自定义 Whisper HTTP',
        enabled: true,
        kind: 'openAIWhisper',
        baseURL: 'http://127.0.0.1:8178/v1',
        apiKey: '',
        model: 'whisper-1',
        language: 'zh',
        timeoutSeconds: 30,
        cliBinaryPath: '',
        cliArgsTemplate: '',
      },
    ];
    const res = await window.dotsay.saveConfig({ asrProfiles: next });
    state.config = res.config;
    renderASRProfiles();
  };

  // Triggers & Behavior
  $('inputPrimaryHotkey').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({ trigger: { primaryHotkey: (e.target as HTMLInputElement).value } });
    state.config = res.config;
  });
  $('inputRawHotkey').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({ trigger: { rawHotkey: (e.target as HTMLInputElement).value } });
    state.config = res.config;
  });
  $('inputPasteDelay').addEventListener('input', (e) => {
    $('delayValue').textContent = `${(e.target as HTMLInputElement).value}ms`;
  });
  $('inputPasteDelay').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      behavior: { pasteRestoreDelayMs: Number((e.target as HTMLInputElement).value) },
    });
    state.config = res.config;
  });
  $('selectTerminalMode').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      behavior: { terminalMultilineMode: (e.target as HTMLSelectElement).value },
    });
    state.config = res.config;
  });
  $('chkShowElapsed').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      behavior: { showElapsedTime: (e.target as HTMLInputElement).checked },
    });
    state.config = res.config;
  });
  $('chkLaunchAtLogin').addEventListener('change', async (e) => {
    const res = await window.dotsay.saveConfig({
      behavior: { launchAtLogin: (e.target as HTMLInputElement).checked },
    });
    state.config = res.config;
  });

  // History & Diagnostics
  $('inputHistorySearch').addEventListener('input', () => renderHistory());
  $('btnRewriteLast').onclick = () => window.dotsay.rewriteLastText();
  $('btnClearHistory').onclick = async () => {
    state.history = await window.dotsay.clearHistory();
    renderHistory();
  };
  $('btnClearDiagnostics').onclick = async () => {
    state.diagnostics = await window.dotsay.clearDiagnostics();
    renderDiagnostics();
  };

  // Manual quick record toggle
  $('btnRecordQuick').onclick = async () => {
    const res = await window.dotsay.toggleManualRecording(false);
    const btn = $('btnRecordQuick');
    btn.classList.toggle('recording', res.recording);
    btn.textContent = res.recording ? '停止并改写' : '按此试录';
  };

  window.dotsay.onRecordingCommand(async (cmd) => {
    const btn = $('btnRecordQuick');
    if (cmd.action === 'start') {
      btn.classList.add('recording');
      btn.textContent = '停止并改写';
      try {
        await startMicCapture();
      } catch (err: any) {
        alert(`麦克风启动失败：${err?.message || err}`);
      }
    } else {
      btn.classList.remove('recording');
      btn.textContent = '按此试录';
      await stopMicCaptureAndSubmit(cmd.forceRaw);
    }
  });

  window.dotsay.onConfigUpdated((cfg) => {
    state.config = cfg;
    renderAll();
  });

  window.dotsay.onHistoryUpdated((entries) => {
    state.history = entries;
    renderHistory();
  });

  renderAll();
}

void init();
