import { execFile } from 'child_process';
import { promisify } from 'util';
import { isTerminalApp, TerminalMultilineMode } from '../core/config';
import { ActiveWindowContext } from '../core/potetoPromptBuilder';

const execFileAsync = promisify(execFile);

export interface ClipboardAdapter {
  readText(): string;
  writeText(text: string): void;
}

export interface PasteDeliveryResult {
  text: string;
  method: 'ctrlV' | 'cmdV' | 'copiedFallback';
  clipboardRestored: boolean;
  reason: string;
}

/**
 * Strips ASCII control characters (ESC, NUL, etc.) and optionally flattens newlines/tabs
 * for terminals or single-line inputs so multi-line output never triggers unintended commands.
 */
export function sanitizeForPaste(text: string, flattenNewlines: boolean): string {
  let out = '';
  let lastWasSpace = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x0a || code === 0x0d || code === 0x09) {
      if (flattenNewlines) {
        if (!lastWasSpace) {
          out += ' ';
          lastWasSpace = true;
        }
      } else {
        out += text[i];
        lastWasSpace = false;
      }
    } else if (code < 0x20 || code === 0x7f) {
      continue;
    } else {
      out += text[i];
      lastWasSpace = text[i] === ' ';
    }
  }
  return flattenNewlines ? out.trim() : out;
}

const WIN_FOREGROUND_PS = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class DotSayWin32 {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
}
"@
$hwnd = [DotSayWin32]::GetForegroundWindow()
$pidOut = 0
[DotSayWin32]::GetWindowThreadProcessId($hwnd, [ref]$pidOut) | Out-Null
$sb = New-Object System.Text.StringBuilder 256
[DotSayWin32]::GetWindowText($hwnd, $sb, 256) | Out-Null
$proc = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
$obj = @{
  processName = if ($proc) { "$($proc.ProcessName).exe" } else { "" }
  appName = if ($proc) { $proc.ProcessName } else { "" }
  windowTitle = $sb.ToString()
}
$obj | ConvertTo-Json -Compress
`.trim();

const WIN_SEND_CTRL_V_PS = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class DotSayKey {
  [DllImport("user32.dll", SetLastError=true)]
  public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  public const byte VK_CONTROL = 0x11;
  public const byte VK_V = 0x56;
  public const uint KEYEVENTF_KEYUP = 0x0002;
}
"@
[DotSayKey]::keybd_event([DotSayKey]::VK_CONTROL, 0, 0, [UIntPtr]::Zero)
[DotSayKey]::keybd_event([DotSayKey]::VK_V, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 25
[DotSayKey]::keybd_event([DotSayKey]::VK_V, 0, [DotSayKey]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
[DotSayKey]::keybd_event([DotSayKey]::VK_CONTROL, 0, [DotSayKey]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
`.trim();

export async function getActiveWindowContext(): Promise<ActiveWindowContext> {
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_FOREGROUND_PS],
        { timeout: 1500, windowsHide: true }
      );
      const parsed = JSON.parse(stdout.trim()) as ActiveWindowContext;
      return {
        processName: parsed.processName || null,
        appName: parsed.appName || null,
        windowTitle: parsed.windowTitle || null,
      };
    } catch {
      return {};
    }
  }
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync(
        'osascript',
        ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'],
        { timeout: 1200 }
      );
      const name = stdout.trim();
      return { appName: name || null, processName: name || null };
    } catch {
      return {};
    }
  }
  return {};
}

async function sendNativePasteShortcut(): Promise<'ctrlV' | 'cmdV'> {
  if (process.platform === 'win32') {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_SEND_CTRL_V_PS],
      { timeout: 2500, windowsHide: true }
    );
    return 'ctrlV';
  }
  if (process.platform === 'darwin') {
    await execFileAsync(
      'osascript',
      ['-e', 'tell application "System Events" to keystroke "v" using command down'],
      { timeout: 2000 }
    );
    return 'cmdV';
  }
  throw new Error('当前平台未支持自动模拟粘贴');
}

export async function deliverTextWithSmartPaste(params: {
  text: string;
  clipboard: ClipboardAdapter;
  restoreDelayMs: number;
  terminalMultilineMode: TerminalMultilineMode;
  isPotetoMode: boolean;
  activeWindow?: ActiveWindowContext | null;
  copyOnly?: boolean;
  pasteTrigger?: () => Promise<'ctrlV' | 'cmdV'>;
}): Promise<PasteDeliveryResult> {
  const isTerminal = isTerminalApp(params.activeWindow?.processName, params.activeWindow?.appName);
  const allowMultilineInTerminal =
    params.isPotetoMode && params.terminalMultilineMode === 'preserveInPotetoMode';
  const shouldFlatten = isTerminal && !allowMultilineInTerminal;
  const sanitized = sanitizeForPaste(params.text, shouldFlatten);

  if (!sanitized) {
    return { text: '', method: 'copiedFallback', clipboardRestored: false, reason: 'empty_after_sanitizing' };
  }

  if (params.copyOnly || (isTerminal && params.terminalMultilineMode === 'copyOnlyInTerminal')) {
    params.clipboard.writeText(sanitized);
    return {
      text: sanitized,
      method: 'copiedFallback',
      clipboardRestored: false,
      reason: isTerminal ? 'terminal_copy_only_policy' : 'copy_only_requested',
    };
  }

  const previousClipboard = params.clipboard.readText();
  params.clipboard.writeText(sanitized);

  let method: 'ctrlV' | 'cmdV';
  try {
    method = params.pasteTrigger ? await params.pasteTrigger() : await sendNativePasteShortcut();
  } catch {
    return {
      text: sanitized,
      method: 'copiedFallback',
      clipboardRestored: false,
      reason: 'paste_shortcut_failed_retained_clipboard',
    };
  }

  const delayMs = Math.max(80, Math.min(1200, params.restoreDelayMs));
  await new Promise((resolve) => setTimeout(resolve, delayMs));

  let restored = false;
  // Preserve newly copied content if the user copied something else during the delay
  if (params.clipboard.readText() === sanitized && previousClipboard !== sanitized) {
    params.clipboard.writeText(previousClipboard);
    restored = true;
  }

  return {
    text: sanitized,
    method,
    clipboardRestored: restored,
    reason: 'pasted',
  };
}
