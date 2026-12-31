import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createDefaultAppConfig,
  createDefaultLLMProfile,
  hasValidLLMCredentials,
  isCasualMessagingApp,
  isTerminalApp,
  normalizeAppConfig,
} from '../src/core/config';
import {
  buildOpenAIPayload,
  BUILT_IN_SPEECH_KERNEL,
  completionsURL,
  correctWithFailover,
  modelsListURL,
} from '../src/core/llmClient';
import { validatedHTTPSURL } from '../src/core/networkSecurity';
import {
  cleanRewriteOutput,
  parseLLMAutoRouteResponse,
  preRouteAuto,
} from '../src/core/potetoAutoRouter';
import { buildPotetoPrompt } from '../src/core/potetoPromptBuilder';
import { PotetoSkillLoader } from '../src/core/potetoSkillLoader';
import { runRewritePipeline } from '../src/core/rewritePipeline';
import { deliverTextWithSmartPaste, sanitizeForPaste } from '../src/platform/windowsBridge';

const REPO_SKILL_DIR = path.resolve(__dirname, '..', '..', 'resources', 'skills', 'poteto-distilled');

test('PotetoSkillLoader slices ONLY Mode A and strictly excludes X-tweet Mode B rules', () => {
  const loader = new PotetoSkillLoader();
  const snap = loader.load({ customDirectory: REPO_SKILL_DIR });

  assert.equal(snap.source, '自定义目录');
  assert.equal(snap.hasSkillFile, true);
  assert.equal(snap.hasPatternsFile, true);
  assert.ok(snap.modeASection.includes('模式 A：土豆姐式提示词设计与诊断'));
  assert.ok(!snap.modeASection.includes('模式 B：土豆姐 X 风格'));
  assert.ok(!snap.modeASection.includes('x-voice-playbook'));
  assert.ok(!snap.modeASection.includes('模式 C：'));
  assert.ok(snap.modeAChecklist.includes('模式 A'));
  assert.ok(!snap.modeAChecklist.includes('模式 B'));
  assert.equal(Object.keys(snap.templates).length, 12);
  assert.ok(snap.principles24.includes('Prove It Works'));
  assert.ok(snap.highLeverageTerms.includes('shift left'));
  assert.ok(snap.pitfalls14.includes('把「编译通过」当成「功能已修好」'));
});

test('PotetoSkillLoader supports hot reload, seeding without overwriting edits, and embedded fallback', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dotsay-win-skill-'));
  try {
    const userDir = path.join(tmp, 'user');
    const loader = new PotetoSkillLoader();
    loader.ensureUserSkillDirectorySeeded(userDir, REPO_SKILL_DIR);

    const skillPath = path.join(userDir, 'SKILL.md');
    assert.ok(fs.existsSync(skillPath));
    assert.ok(fs.existsSync(path.join(userDir, 'references', 'prompt-patterns.md')));

    // Edit user file and verify hot reload picks it up & subsequent seed does NOT overwrite it
    fs.writeFileSync(
      skillPath,
      '- **定位原则**：自定义V2\n## 模式 A：土豆姐式提示词设计与诊断\n热更新标记V2\n## 模式 B：X\n不应出现\n',
      'utf8'
    );
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(skillPath, future, future);

    loader.ensureUserSkillDirectorySeeded(userDir, REPO_SKILL_DIR);
    const reloaded = loader.load({ userSkillDirectory: userDir, bundledSkillDirectory: REPO_SKILL_DIR });
    assert.equal(reloaded.source, '用户热更新目录');
    assert.ok(reloaded.modeASection.includes('热更新标记V2'));
    assert.ok(!reloaded.modeASection.includes('不应出现'));

    const fallback = loader.load({
      userSkillDirectory: path.join(tmp, 'missing-u'),
      bundledSkillDirectory: path.join(tmp, 'missing-b'),
    });
    assert.equal(fallback.source, '内置精简兜底');
    assert.ok(fallback.modeASection.length > 50);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PotetoAutoRouter pre-routes empty/noise, explicit raw prefix, and Windows casual chat apps', () => {
  const cfg = createDefaultAppConfig().poteto;
  for (const noisy of ['', '   ', '。。。？！', '嗯', '呃啊嗯', 'uh', '原样转写：']) {
    const d = preRouteAuto({ rawTranscript: noisy, config: cfg, frontmostProcessName: 'Cursor.exe' });
    assert.equal(d.kind, 'emptyOrNoise', `Expected emptyOrNoise for ${JSON.stringify(noisy)}`);
  }

  const rawCmd = preRouteAuto({
    rawTranscript: '原样转写：不要改我这句话',
    config: cfg,
    frontmostProcessName: 'Cursor.exe',
  });
  assert.deepEqual(rawCmd, { kind: 'directRaw', cleanedText: '不要改我这句话', reason: '命中原样转写口令' });

  const wechat = preRouteAuto({
    rawTranscript: '晚上一起吃火锅吗',
    config: cfg,
    frontmostProcessName: 'WeChat.exe',
    frontmostAppName: 'WeChat',
  });
  assert.equal(wechat.kind, 'directProofread');

  const cursor = preRouteAuto({
    rawTranscript: '把列表卡顿修一下',
    config: cfg,
    frontmostProcessName: 'Cursor.exe',
    frontmostAppName: 'Cursor',
  });
  assert.equal(cursor.kind, 'llmAutoRoute');
});

test('PotetoAutoRouter strictly parses high/low/unverified routes and never masks missing headers', () => {
  const high = parseLLMAutoRouteResponse(
    '[[POTETO_ROUTE mode=hundredX confidence=high candidates=hundredX,reframe reason=明确要求极限提速与基线]]\n先测 baseline 再优化构建速度，既有测试只读禁删改。',
    '把构建速度提快别改测试',
    'reframeWithWarning'
  );
  assert.equal(high.selectedMode, 'hundredX');
  assert.equal(high.confidence, 'high');
  assert.equal(high.historyBadge, '自动→100x');
  assert.equal(high.hudWarningMessage, null);
  assert.equal(high.usedLowConfidenceFallback, false);
  assert.ok(!high.rewrittenText.includes('POTETO_ROUTE'));

  const lowWarn = parseLLMAutoRouteResponse(
    '[[POTETO_ROUTE mode=align confidence=low candidates=align,reframe reason=指代不明]]\n先别改代码，复述目标。',
    '那个东西怪怪的看看怎么弄',
    'reframeWithWarning'
  );
  assert.equal(lowWarn.confidence, 'low');
  assert.equal(lowWarn.usedLowConfidenceFallback, true);
  assert.equal(lowWarn.historyBadge, '自动·低置信(对齐)');
  assert.ok(lowWarn.hudWarningMessage?.includes('低置信'));

  const lowRaw = parseLLMAutoRouteResponse(
    '[[POTETO_ROUTE mode=align confidence=low candidates=align,reframe reason=指代不明]]\n先别改代码，复述目标。',
    '那个东西怪怪的看看怎么弄',
    'keepRawTranscript'
  );
  assert.equal(lowRaw.selectedMode, 'raw');
  assert.equal(lowRaw.rewrittenText, '那个东西怪怪的看看怎么弄');
  assert.equal(lowRaw.historyBadge, '自动·低置信(原文)');

  const untagged = parseLLMAutoRouteResponse(
    '直接输出一段没有路由头的话',
    '原始口语',
    'reframeWithWarning'
  );
  assert.equal(untagged.confidence, 'unverified');
  assert.equal(untagged.usedLowConfidenceFallback, true);
  assert.equal(untagged.historyBadge, '自动·未标定');
});

test('cleanRewriteOutput strips fences, boilerplate prefixes, and outer quotes while preserving internal quotes', () => {
  assert.equal(cleanRewriteOutput('改写后的提示词：\n```markdown\n请先输出 baseline\n```'), '请先输出 baseline');
  assert.equal(cleanRewriteOutput('「定位内存泄漏并贴出快照」'), '定位内存泄漏并贴出快照');
  const inner = '使用 "be empirical" 验证，禁止只说 "build passed"。';
  assert.equal(cleanRewriteOutput(inner), inner);
});

test('Loopback HTTP whitelist allows Ollama/LM Studio without API key while blocking remote HTTP', () => {
  assert.equal(completionsURL('http://127.0.0.1:11434/v1')?.toString(), 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(completionsURL('http://localhost:1234/v1')?.toString(), 'http://localhost:1234/v1/chat/completions');
  assert.equal(modelsListURL('http://127.0.0.1:11434/v1')?.toString(), 'http://127.0.0.1:11434/v1/models');

  assert.equal(completionsURL('http://192.168.1.5:11434/v1'), null);
  assert.equal(completionsURL('http://api.openai.com/v1'), null);
  assert.equal(validatedHTTPSURL('http://127.0.0.1:11434/v1'), null);

  const ollama = createDefaultLLMProfile('ollama');
  assert.equal(ollama.apiKey, '');
  assert.equal(hasValidLLMCredentials(ollama), true);

  const moonshot = createDefaultLLMProfile('moonshot');
  assert.equal(hasValidLLMCredentials(moonshot), false);

  // Kimi K3 omits custom temperature on first request
  const kimiPayload = buildOpenAIPayload({
    userMessage: 'hi',
    systemPrompt: 'sys',
    profile: moonshot,
    strategy: 'reasoningEffortLow',
    temperature: 0.25,
    maxTokens: 1536,
  });
  assert.equal(kimiPayload.temperature, undefined);
  assert.equal(kimiPayload.reasoning_effort, 'low');
  assert.equal(kimiPayload.max_tokens, 1536);
});

test('Windows app detection, terminal multiline sanitization, and clipboard restore guard work reliably', async () => {
  assert.equal(isCasualMessagingApp('WeChat.exe', 'WeChat'), true);
  assert.equal(isCasualMessagingApp('Feishu.exe', 'Feishu'), true);
  assert.equal(isCasualMessagingApp('Cursor.exe', 'Cursor'), false);

  assert.equal(isTerminalApp('WindowsTerminal.exe', 'WindowsTerminal'), true);
  assert.equal(isTerminalApp('pwsh.exe', 'pwsh'), true);
  assert.equal(isTerminalApp('Code.exe', 'Code'), false);

  const multiline = '第一行\n第二行\u001b[31m\u0000';
  assert.equal(sanitizeForPaste(multiline, false), '第一行\n第二行[31m');
  assert.equal(sanitizeForPaste(multiline, true), '第一行 第二行[31m');

  // Clipboard restore restores original clipboard after Ctrl+V delay
  let clip = '用户原剪贴板';
  const res = await deliverTextWithSmartPaste({
    text: '第一行\n第二行',
    clipboard: { readText: () => clip, writeText: (v) => { clip = v; } },
    restoreDelayMs: 80,
    terminalMultilineMode: 'preserveInPotetoMode',
    isPotetoMode: true,
    activeWindow: { processName: 'WindowsTerminal.exe', appName: 'WindowsTerminal' },
    pasteTrigger: async () => 'ctrlV',
  });
  assert.equal(res.method, 'ctrlV');
  assert.equal(res.text, '第一行\n第二行');
  assert.equal(res.clipboardRestored, true);
  assert.equal(clip, '用户原剪贴板');
});

test('Real loopback HTTP end-to-end rewrite pipeline verifies Poteto Mode A prompt, no Auth header, and route parsing', async () => {
  let receivedHeaders: http.IncomingHttpHeaders = {};
  let receivedBody: any = null;

  const server = http.createServer((req, res) => {
    receivedHeaders = req.headers;
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      receivedBody = JSON.parse(raw);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '[[POTETO_ROUTE mode=reframe confidence=high candidates=reframe,directExec reason=优化体验需求重框]]\n优化列表滚动帧率并降低感知延迟，先测 baseline 再交付前后性能对比数据（be empirical）。',
              },
            },
          ],
        })
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    const cfg = normalizeAppConfig(createDefaultAppConfig());
    cfg.poteto.activeMode = 'auto';
    cfg.llmPipeline.profiles = [
      {
        id: 'local-test',
        name: 'Local Loopback Mock',
        enabled: true,
        preset: 'ollama',
        baseURL: `http://127.0.0.1:${port}/v1`,
        apiKey: '',
        model: 'qwen2.5:14b',
        thinkingMode: 'auto',
        timeoutSeconds: 10,
      },
    ];

    const snapshot = new PotetoSkillLoader().load({ customDirectory: REPO_SKILL_DIR });
    const out = await runRewritePipeline({
      rawText: '把列表滑动卡顿修一下让它更跟手',
      config: cfg,
      activeWindow: { processName: 'Cursor.exe', appName: 'Cursor' },
      snapshot,
    });

    assert.equal(receivedHeaders.authorization, undefined);
    assert.ok(receivedBody.messages[0].content.includes('模式 A：土豆姐式提示词设计与诊断'));
    assert.ok(!receivedBody.messages[0].content.includes('模式 B：土豆姐 X 风格'));
    assert.ok(!receivedBody.messages[0].content.includes(BUILT_IN_SPEECH_KERNEL));
    assert.equal(out.resolvedMode, 'reframe');
    assert.equal(out.confidence, 'high');
    assert.equal(out.historyModeBadge, '自动→重框');
    assert.ok(out.finalText.startsWith('优化列表滚动帧率'));
    assert.ok(!out.finalText.includes('POTETO_ROUTE'));
  } finally {
    server.close();
  }
});

test('Failover surfaces redacted lastErrorMessage without leaking secrets', async () => {
  const cfg = createDefaultAppConfig();
  cfg.llmPipeline.profiles = [
    {
      ...createDefaultLLMProfile('moonshot'),
      apiKey: 'sk-secret-value-1234567890',
    },
  ];
  const res = await correctWithFailover({
    text: '测试文本',
    pipeline: cfg.llmPipeline,
    options: { bypassSpeechKernel: true },
    runner: async () => {
      throw new Error('HTTP 401: Unauthorized Bearer sk-secret-value-1234567890');
    },
  });
  assert.equal(res.allFailed, true);
  assert.equal(res.text, '测试文本');
  assert.ok(res.lastErrorMessage?.includes('401'));
  assert.ok(!res.lastErrorMessage?.includes('sk-secret-value'));
});

test('buildPotetoPrompt covers all 5 Poteto modes and injects glossary', () => {
  const snap = new PotetoSkillLoader().load({ customDirectory: REPO_SKILL_DIR });
  const cfg = createDefaultAppConfig().poteto;
  for (const mode of ['auto', 'reframe', 'hundredX', 'align', 'directExec'] as const) {
    const p = buildPotetoPrompt({ rawTranscript: '测试草稿', mode, config: cfg, snapshot: snap });
    assert.ok(p.systemPrompt.includes('硬性输出护栏'), `Missing guardrail in ${mode}`);
    assert.ok(p.systemPrompt.includes('比例自适应'), `Missing proportionality rule in ${mode}`);
    assert.ok(p.userMessage.includes('DotSay'), `Missing glossary in ${mode}`);
  }
});
