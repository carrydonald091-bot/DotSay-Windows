import fs from 'fs';
import os from 'os';
import path from 'path';

export type PotetoSkillSource =
  | '自定义目录'
  | '用户热更新目录'
  | '内置快照'
  | '内置精简兜底';

export interface PotetoSkillSnapshot {
  source: PotetoSkillSource;
  directoryPath: string | null;
  hasSkillFile: boolean;
  hasPatternsFile: boolean;
  modeASection: string;
  modeAChecklist: string;
  templates: Record<number, string>;
  principles24: string;
  highLeverageTerms: string;
  pitfalls14: string;
  loadedCharCount: number;
  statusSummary: string;
}

interface CacheKey {
  directoryPath: string;
  skillMTime: number | null;
  patternsMTime: number | null;
}

const EMBEDDED_MODE_A = `## 模式 A：土豆姐式提示词设计与诊断
核心信条：先对齐意图，再放高上限，最后锁死外部实证；能用结构/工具卡死的事，绝不写成长篇文字嘱咐。
五要素检查：Goal（具体坏了什么或终态）、Done check（可判 Pass/Fail 的完成条件）、Proof（命令输出/基准表/截图等真实外部产物）、Known context（已有日志/路径/复现步骤）、Real constraints（硬约束，如只读测试/零行为变化）。
主动删掉三样东西：手把手教 How、冗长步骤清单、先入为主的归因猜测。`;

const EMBEDDED_CHECKLIST =
  '- **模式 A（Prompt）**：[ ] 含可证伪完成判据与外部实证要求 [ ] 没把 AI 管死在微观步骤 [ ] 若用了 100x/妄想目标，已绑死基准与只读测试护栏 [ ] 几句大白话能直接复制发送。';

const EMBEDDED_TEMPLATES: Record<number, string> = {
  1: '### 1. 目标复述对齐：先别动手，用自己的话复述真实目标与核心问题，确认后再改代码。',
  3: '### 3. 词汇重框（/reframe）：用精确工程术语替代模糊口语，补齐漏掉的边界约束并重写需求。',
  4: '### 4. 深化不膨胀（/sharpen）：直指一手材料、具体方法与工具、以及主观之外的外部客观验收证据。',
  5: '### 5. 100x / 妄想目标：提高目标上限，必须绑死三条护栏：先交基线测量、既有测试只读禁删改、允许诚实报告物理/架构上限。',
  7: '### 7. 实证魔咒：加入 be empirical / prove empirically，要求真实命令输出、A/B 复现与端到端证据。',
  8: '### 8. 去冗长文本（/no-prose）：删除废话和复述代码，优先可执行硬检查。',
  9: '### 9. 环境加固（shift left）：把约束前移到架构、类型、Lint 与行为测试，而不是口头叮嘱。',
  12: '### 12. 一句话纠偏：范围精确、去黑话、直接切入执行或复现目标。',
};

const EMBEDDED_PRINCIPLES =
  '## 二、24 条工程原则核心：Laziness Protocol、Foundational Thinking、Subtract Before You Add、Model the Domain、Type System Discipline、Prove It Works、Fix Root Causes、Test Behavior Not Implementation、Explain the Number、Encode Lessons in Structure。';

const EMBEDDED_TERMS =
  '## 三、高杠杆专业术语：shift left、perceived latency、optimistic UI、graceful degradation、progressive disclosure、liveness、deadlock freedom、linearizability、vacuously true、coyote time、input buffering。';

const EMBEDDED_PITFALLS =
  '## 四、高频 Prompt 踩坑：禁止手写琐碎微观步骤；禁止模糊完成判据；禁止未经查证抛归因猜测；禁止把编译通过当修好；禁止轻信无基线的性能宣称。';

export function extractSkillModeA(markdown: string): string | null {
  const lines = markdown.split(/\r?\n/);
  const parts: string[] = [];

  const principleLine = lines.find((line) => line.includes('定位原则'));
  if (principleLine) {
    parts.push(principleLine.trim());
  }

  let inModeA = false;
  const modeALines: string[] = [];
  for (const line of lines) {
    if (line.startsWith('## ')) {
      if (line.includes('模式 A')) {
        inModeA = true;
        modeALines.push(line);
        continue;
      } else if (inModeA) {
        break;
      }
    } else if (inModeA) {
      if (line.trim() === '---') {
        break;
      }
      modeALines.push(line);
    }
  }

  const body = modeALines.join('\n').trim();
  if (!body) return null;
  parts.push(body);
  return parts.join('\n\n');
}

export function extractModeAChecklist(markdown: string): string | null {
  const lines = markdown.split(/\r?\n/);
  let inChecklist = false;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      inChecklist = line.includes('交付前自检');
      continue;
    }
    if (inChecklist && line.includes('模式 A')) {
      return line.trim();
    }
  }
  return null;
}

function parseLeadingTemplateNumber(heading: string): number | null {
  const match = heading.slice(4).trim().match(/^(\d+)/);
  return match ? Number.parseInt(match[1], 10) : null;
}

export function parsePromptPatterns(markdown: string): {
  templates: Record<number, string>;
  principles24: string;
  highLeverageTerms: string;
  pitfalls14: string;
} {
  const lines = markdown.split(/\r?\n/);
  type Section = 'none' | 'templates' | 'principles' | 'terms' | 'pitfalls';
  let current: Section = 'none';
  let currentTemplateIndex: number | null = null;
  const templateBuffers: Record<number, string[]> = {};
  const principlesLines: string[] = [];
  const termsLines: string[] = [];
  const pitfallsLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith('## ')) {
      currentTemplateIndex = null;
      if (line.includes('12 大核心提示词模板') || line.startsWith('## 一、')) {
        current = 'templates';
      } else if (line.includes('24 条工程原则') || line.startsWith('## 二、')) {
        current = 'principles';
        principlesLines.push(line);
      } else if (line.includes('专业术语') || line.startsWith('## 三、')) {
        current = 'terms';
        termsLines.push(line);
      } else if (line.includes('踩坑') || line.startsWith('## 四、')) {
        current = 'pitfalls';
        pitfallsLines.push(line);
      } else {
        current = 'none';
      }
      continue;
    }

    if (current === 'templates') {
      if (line.startsWith('### ')) {
        const idx = parseLeadingTemplateNumber(line);
        currentTemplateIndex = idx;
        if (idx !== null) {
          templateBuffers[idx] = [line];
        }
      } else if (currentTemplateIndex !== null) {
        templateBuffers[currentTemplateIndex].push(line);
      }
    } else if (current === 'principles') {
      principlesLines.push(line);
    } else if (current === 'terms') {
      termsLines.push(line);
    } else if (current === 'pitfalls') {
      pitfallsLines.push(line);
    }
  }

  const templates: Record<number, string> = {};
  for (const [k, buf] of Object.entries(templateBuffers)) {
    const joined = buf.join('\n').trim();
    if (joined) templates[Number(k)] = joined;
  }

  return {
    templates,
    principles24: principlesLines.join('\n').trim(),
    highLeverageTerms: termsLines.join('\n').trim(),
    pitfalls14: pitfallsLines.join('\n').trim(),
  };
}

function buildStatusSummary(
  source: PotetoSkillSource,
  hasSkillFile: boolean,
  hasPatternsFile: boolean,
  loadedCharCount: number
): string {
  if (source === '内置精简兜底') {
    return `${source}（${loadedCharCount} 字符）`;
  }
  const files = [hasSkillFile ? 'SKILL.md' : null, hasPatternsFile ? 'prompt-patterns.md' : null]
    .filter(Boolean)
    .join(' + ');
  return `${source}（${files || '兜底'} · ${loadedCharCount} 字符）`;
}

export function parsePotetoSkillSnapshot(
  skillMarkdown: string | null,
  patternsMarkdown: string | null,
  source: PotetoSkillSource,
  directoryPath: string | null
): PotetoSkillSnapshot {
  const modeASection = (skillMarkdown && extractSkillModeA(skillMarkdown)) || EMBEDDED_MODE_A;
  const modeAChecklist = (skillMarkdown && extractModeAChecklist(skillMarkdown)) || EMBEDDED_CHECKLIST;
  const parsed = patternsMarkdown ? parsePromptPatterns(patternsMarkdown) : null;

  const templates =
    parsed && Object.keys(parsed.templates).length > 0 ? parsed.templates : { ...EMBEDDED_TEMPLATES };
  const principles24 = (parsed && parsed.principles24) || EMBEDDED_PRINCIPLES;
  const highLeverageTerms = (parsed && parsed.highLeverageTerms) || EMBEDDED_TERMS;
  const pitfalls14 = (parsed && parsed.pitfalls14) || EMBEDDED_PITFALLS;

  const loadedCharCount =
    modeASection.length +
    modeAChecklist.length +
    Object.values(templates).reduce((acc, s) => acc + s.length, 0) +
    principles24.length +
    highLeverageTerms.length +
    pitfalls14.length;

  const hasSkillFile = skillMarkdown !== null;
  const hasPatternsFile = patternsMarkdown !== null;

  return {
    source,
    directoryPath,
    hasSkillFile,
    hasPatternsFile,
    modeASection,
    modeAChecklist,
    templates,
    principles24,
    highLeverageTerms,
    pitfalls14,
    loadedCharCount,
    statusSummary: buildStatusSummary(source, hasSkillFile, hasPatternsFile, loadedCharCount),
  };
}

export class PotetoSkillLoader {
  private cachedKey: CacheKey | null = null;
  private cachedSnapshot: PotetoSkillSnapshot | null = null;

  public static defaultUserSkillDirectory(appDataDir?: string): string {
    if (appDataDir) {
      return path.join(appDataDir, 'skills', 'poteto-distilled');
    }
    const base =
      process.platform === 'win32'
        ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
        : path.join(os.homedir(), 'Library', 'Application Support');
    return path.join(base, 'DotSay-Windows', 'skills', 'poteto-distilled');
  }

  public static defaultBundledSkillDirectory(): string | null {
    const candidates: string[] = [];
    const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
    if (resourcesPath) {
      candidates.push(path.join(resourcesPath, 'skills', 'poteto-distilled'));
    }
    candidates.push(path.resolve(__dirname, '..', '..', '..', 'resources', 'skills', 'poteto-distilled'));
    candidates.push(path.resolve(process.cwd(), 'resources', 'skills', 'poteto-distilled'));
    for (const dir of candidates) {
      if (fs.existsSync(path.join(dir, 'SKILL.md'))) {
        return dir;
      }
    }
    return null;
  }

  public invalidateCache(): void {
    this.cachedKey = null;
    this.cachedSnapshot = null;
  }

  public ensureUserSkillDirectorySeeded(
    userSkillDirectory = PotetoSkillLoader.defaultUserSkillDirectory(),
    bundledDirectory = PotetoSkillLoader.defaultBundledSkillDirectory()
  ): string {
    const refsDir = path.join(userSkillDirectory, 'references');
    fs.mkdirSync(refsDir, { recursive: true });
    if (bundledDirectory) {
      const copies: Array<[string, string]> = [
        [path.join(bundledDirectory, 'SKILL.md'), path.join(userSkillDirectory, 'SKILL.md')],
        [
          path.join(bundledDirectory, 'references', 'prompt-patterns.md'),
          path.join(refsDir, 'prompt-patterns.md'),
        ],
      ];
      for (const [src, dst] of copies) {
        if (!fs.existsSync(dst) && fs.existsSync(src)) {
          fs.copyFileSync(src, dst);
        }
      }
    }
    return userSkillDirectory;
  }

  public load(options: {
    customDirectory?: string;
    userSkillDirectory?: string;
    bundledSkillDirectory?: string | null;
  } = {}): PotetoSkillSnapshot {
    const candidates: Array<{ source: PotetoSkillSource; dir: string }> = [];
    const customDir = (options.customDirectory ?? '').trim();
    if (customDir) {
      const expanded = customDir.startsWith('~')
        ? path.join(os.homedir(), customDir.slice(1))
        : customDir;
      candidates.push({ source: '自定义目录', dir: expanded });
      candidates.push({ source: '自定义目录', dir: path.join(expanded, 'skills', 'poteto-distilled') });
    }

    const userDir = options.userSkillDirectory ?? PotetoSkillLoader.defaultUserSkillDirectory();
    candidates.push({ source: '用户热更新目录', dir: userDir });

    const bundledDir =
      options.bundledSkillDirectory !== undefined
        ? options.bundledSkillDirectory
        : PotetoSkillLoader.defaultBundledSkillDirectory();
    if (bundledDir) {
      candidates.push({ source: '内置快照', dir: bundledDir });
    }

    for (const candidate of candidates) {
      const skillPath = path.join(candidate.dir, 'SKILL.md');
      const patternsPath = path.join(candidate.dir, 'references', 'prompt-patterns.md');
      const hasSkill = fs.existsSync(skillPath);
      const hasPatterns = fs.existsSync(patternsPath);
      if (!hasSkill && !hasPatterns) continue;

      const key: CacheKey = {
        directoryPath: candidate.dir,
        skillMTime: hasSkill ? fs.statSync(skillPath).mtimeMs : null,
        patternsMTime: hasPatterns ? fs.statSync(patternsPath).mtimeMs : null,
      };

      if (
        this.cachedKey &&
        this.cachedSnapshot &&
        this.cachedKey.directoryPath === key.directoryPath &&
        this.cachedKey.skillMTime === key.skillMTime &&
        this.cachedKey.patternsMTime === key.patternsMTime
      ) {
        return this.cachedSnapshot;
      }

      const skillMd = hasSkill ? fs.readFileSync(skillPath, 'utf8') : null;
      const patternsMd = hasPatterns ? fs.readFileSync(patternsPath, 'utf8') : null;
      const snapshot = parsePotetoSkillSnapshot(skillMd, patternsMd, candidate.source, candidate.dir);
      this.cachedKey = key;
      this.cachedSnapshot = snapshot;
      return snapshot;
    }

    return parsePotetoSkillSnapshot(null, null, '内置精简兜底', null);
  }
}

export const sharedSkillLoader = new PotetoSkillLoader();
