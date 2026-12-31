import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { ASRProfile, hasValidASRCredentials } from './config';
import { redactSecrets, validatedEndpointURL } from './networkSecurity';

const execFileAsync = promisify(execFile);

export interface ASRResult {
  text: string;
  providerName: string;
  didFallback: boolean;
}

export function transcriptionsURL(baseURL: string): URL | null {
  return validatedEndpointURL(baseURL, {
    appendSuffixIfNeeded: '/audio/transcriptions',
    allowLocalLoopbackHTTP: true,
  });
}

function splitArgsRespectingQuotes(template: string, wavPath: string): string[] {
  const replaced = template.replace(/\{wav\}/g, `"${wavPath}"`);
  const args: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < replaced.length; i++) {
    const ch = replaced[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (/\s/.test(ch) && !inQuotes) {
      if (current) {
        args.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) args.push(current);
  return args;
}

async function transcribeWithOpenAIWhisper(wavBuffer: Buffer, profile: ASRProfile): Promise<string> {
  const url = transcriptionsURL(profile.baseURL);
  if (!url) {
    throw new Error(`无效的 ASR 地址：${profile.baseURL}`);
  }
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(wavBuffer)], { type: 'audio/wav' }), 'speech.wav');
  form.append('model', profile.model.trim() || 'whisper-1');
  if (profile.language.trim() && profile.language.trim() !== 'auto') {
    form.append('language', profile.language.trim());
  }

  const headers: Record<string, string> = {};
  if (profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(5_000, profile.timeoutSeconds * 1000));
  try {
    const res = await fetch(url.toString(), {
      method: 'POST',
      headers,
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = redactSecrets((await res.text()).slice(0, 200));
      throw new Error(`ASR HTTP ${res.status}：${body}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as { text?: string };
      return (json.text ?? '').trim();
    }
    return (await res.text()).trim();
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithLocalCLI(wavBuffer: Buffer, profile: ASRProfile): Promise<string> {
  const binary = profile.cliBinaryPath.trim();
  if (!binary || !fs.existsSync(binary)) {
    throw new Error(`未找到本地 ASR 可执行文件：${binary || '(未配置)'}`);
  }
  const tmpWav = path.join(os.tmpdir(), `dotsay-win-${Date.now()}-${Math.random().toString(16).slice(2)}.wav`);
  fs.writeFileSync(tmpWav, wavBuffer);
  try {
    const argsTemplate = profile.cliArgsTemplate.trim() || '-f {wav}';
    const args = splitArgsRespectingQuotes(argsTemplate, tmpWav);
    const { stdout } = await execFileAsync(binary, args, {
      timeout: Math.max(10_000, profile.timeoutSeconds * 1000),
      windowsHide: true,
    });
    return stdout
      .replace(/\[\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}\]\s*/g, '')
      .trim();
  } finally {
    try {
      fs.unlinkSync(tmpWav);
    } catch {
      // ignore
    }
  }
}

export async function transcribeWithFailover(
  wavBuffer: Buffer,
  profiles: ASRProfile[]
): Promise<ASRResult> {
  const candidates = profiles.filter((p) => p.enabled && hasValidASRCredentials(p));
  if (candidates.length === 0) {
    throw new Error('请先在「模型」页启用并配置至少一个语音识别服务（本地 Whisper Server / whisper-cli.exe / 云端 API）');
  }

  let lastError = '未知语音识别错误';
  for (let i = 0; i < candidates.length; i++) {
    const profile = candidates[i];
    try {
      const text =
        profile.kind === 'localCli'
          ? await transcribeWithLocalCLI(wavBuffer, profile)
          : await transcribeWithOpenAIWhisper(wavBuffer, profile);
      return {
        text: text.trim(),
        providerName: profile.name,
        didFallback: i > 0,
      };
    } catch (err) {
      lastError = redactSecrets(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(lastError);
}
