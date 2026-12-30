/**
 * Visual Novel Hooker & Session Manager (Electron Main Process)
 *
 * Bridges Visual Novels directly into Ttsu Grammar Reader without any browser:
 * 1. Auto-detects local Textractor (x86/x64) & installs bundled `textractor_websocket` DLLs in 1 click
 * 2. Direct in-app process hooking via `TextractorCLI.exe` (UTF-16LE stdin/stdout + auto arch detection)
 * 3. Native Electron Clipboard Watcher (immune to Chrome Manifest V3 limits)
 * 4. VN Game Window Screenshot capture via `desktopCapturer` (for Anki mining)
 * 5. Persistent per-game VN reading sessions & saved thread preferences (`vn-sessions.json`)
 */

import { clipboard, desktopCapturer } from 'electron';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { promisify } from 'node:util';
import {
  parseTextractorCliLine,
  scoreJapaneseDialogue,
  type ParsedCliFrame,
} from './textCleaner';

const execFileAsync = promisify(execFile);

export interface TextractorDetectResult {
  found: boolean;
  rootDir: string;
  hasX86Cli: boolean;
  hasX64Cli: boolean;
  hasX86Gui: boolean;
  hasX64Gui: boolean;
  hasX86WsPlugin: boolean;
  hasX64WsPlugin: boolean;
  wsInSavedExtensionsX86: boolean;
  wsInSavedExtensionsX64: boolean;
}

export interface RunningWindowInfo {
  pid: number;
  processName: string;
  windowTitle: string;
  exePath: string;
  arch: 'x86' | 'x64';
}

export interface VnHookThread {
  handle: string;
  threadKey: string;
  name: string;
  hookCode: string;
  latestText: string;
  lineCount: number;
  score: number;
  isSystem: boolean;
  updatedAt: number;
}

export interface VnAttachedStatus {
  attached: boolean;
  pid?: number;
  arch?: 'x86' | 'x64';
  processName?: string;
  windowTitle?: string;
  selectedThreadKey?: string | null;
  clipboardWatching: boolean;
  error?: string;
}

export interface VnLinePushEvent {
  text: string;
  source: 'cli' | 'clipboard';
  threadKey?: string;
  threadName?: string;
  gameName?: string;
  timestamp: number;
}

export interface VnStoredLine {
  id: string;
  text: string;
  timestamp: number;
  source: 'ws' | 'cli' | 'clipboard' | 'manual';
  translationVi?: string;
  translationEn?: string;
}

export interface VnSessionRecord {
  id: string;
  gameName: string;
  exeName?: string;
  createdAt: number;
  updatedAt: number;
  totalChars: number;
  totalLines: number;
  elapsedSeconds: number;
  lines: VnStoredLine[];
}

export interface VnManagerCallbacks {
  onLine: (event: VnLinePushEvent) => void;
  onThreads: (threads: VnHookThread[], selectedThreadKey: string | null) => void;
  onStatus: (status: VnAttachedStatus) => void;
}

const MAX_STORED_LINES_PER_SESSION = 600;

function readSavedExtensions(archDir: string): string {
  const fp = path.join(archDir, 'SavedExtensions.txt');
  if (!fs.existsSync(fp)) return '';
  try {
    return fs.readFileSync(fp, 'utf8');
  } catch {
    return '';
  }
}

function hasWsDllInDir(archDir: string, arch: 'x86' | 'x64'): boolean {
  const base = `textractor_websocket_${arch}`;
  return (
    fs.existsSync(path.join(archDir, `${base}.dll`)) ||
    fs.existsSync(path.join(archDir, `${base}.xdll`))
  );
}

function inspectTextractorRoot(candidateDir: string): TextractorDetectResult {
  let root = candidateDir;
  const baseLower = path.basename(candidateDir).toLowerCase();
  if (baseLower === 'x86' || baseLower === 'x64') {
    root = path.dirname(candidateDir);
  }

  const x86Dir = path.join(root, 'x86');
  const x64Dir = path.join(root, 'x64');

  const hasX86Cli = fs.existsSync(path.join(x86Dir, 'TextractorCLI.exe'));
  const hasX64Cli = fs.existsSync(path.join(x64Dir, 'TextractorCLI.exe'));
  const hasX86Gui = fs.existsSync(path.join(x86Dir, 'Textractor.exe'));
  const hasX64Gui = fs.existsSync(path.join(x64Dir, 'Textractor.exe'));

  const found = hasX86Cli || hasX64Cli || hasX86Gui || hasX64Gui;
  const savedX86 = found ? readSavedExtensions(x86Dir) : '';
  const savedX64 = found ? readSavedExtensions(x64Dir) : '';

  return {
    found,
    rootDir: found ? root : '',
    hasX86Cli,
    hasX64Cli,
    hasX86Gui,
    hasX64Gui,
    hasX86WsPlugin: found ? hasWsDllInDir(x86Dir, 'x86') : false,
    hasX64WsPlugin: found ? hasWsDllInDir(x64Dir, 'x64') : false,
    wsInSavedExtensionsX86: savedX86.includes('textractor_websocket_x86'),
    wsInSavedExtensionsX64: savedX64.includes('textractor_websocket_x64'),
  };
}

export class VnManager {
  private readonly sessionsPath: string;
  private readonly hookPrefsPath: string;
  private readonly bundledVnDir: string;
  private readonly callbacks: VnManagerCallbacks;

  private sessions: VnSessionRecord[] = [];
  private hookPrefs: Record<string, string> = {};

  private cliProc: ChildProcess | null = null;
  private attachedPid: number | null = null;
  private attachedArch: 'x86' | 'x64' | null = null;
  private attachedProcessName = '';
  private attachedWindowTitle = '';
  private selectedThreadKey: string | null = null;
  private userPinnedThread = false;
  private threads = new Map<string, VnHookThread>();
  private lastFrameThreadKey: string | null = null;
  private threadEmitTimer: NodeJS.Timeout | null = null;

  private clipboardTimer: NodeJS.Timeout | null = null;
  private lastClipboardText = '';

  constructor(userDataDir: string, bundledVnDir: string, callbacks: VnManagerCallbacks) {
    this.sessionsPath = path.join(userDataDir, 'vn-sessions.json');
    this.hookPrefsPath = path.join(userDataDir, 'vn-hook-prefs.json');
    this.bundledVnDir = bundledVnDir;
    this.callbacks = callbacks;
    this.sessions = this.loadSessions();
    this.hookPrefs = this.loadHookPrefs();
  }

  private loadSessions(): VnSessionRecord[] {
    if (!fs.existsSync(this.sessionsPath)) return [];
    try {
      const raw = JSON.parse(fs.readFileSync(this.sessionsPath, 'utf8'));
      return Array.isArray(raw) ? (raw as VnSessionRecord[]) : [];
    } catch {
      return [];
    }
  }

  private persistSessions(): void {
    try {
      fs.writeFileSync(this.sessionsPath, JSON.stringify(this.sessions, null, 2), 'utf8');
    } catch (err) {
      console.error('[VnManager] Failed to save vn-sessions.json:', err);
    }
  }

  private loadHookPrefs(): Record<string, string> {
    if (!fs.existsSync(this.hookPrefsPath)) return {};
    try {
      const raw = JSON.parse(fs.readFileSync(this.hookPrefsPath, 'utf8'));
      return raw && typeof raw === 'object' ? (raw as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  private persistHookPrefs(): void {
    try {
      fs.writeFileSync(this.hookPrefsPath, JSON.stringify(this.hookPrefs, null, 2), 'utf8');
    } catch {
      // ignore
    }
  }

  getSessions(): VnSessionRecord[] {
    return [...this.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  saveSession(session: VnSessionRecord): VnSessionRecord {
    const trimmedLines = Array.isArray(session.lines)
      ? session.lines.slice(-MAX_STORED_LINES_PER_SESSION)
      : [];
    const normalized: VnSessionRecord = {
      ...session,
      updatedAt: Date.now(),
      lines: trimmedLines,
    };
    const idx = this.sessions.findIndex((s) => s.id === normalized.id);
    if (idx >= 0) this.sessions[idx] = normalized;
    else this.sessions.unshift(normalized);
    this.persistSessions();
    return normalized;
  }

  deleteSession(sessionId: string): boolean {
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.id !== sessionId);
    if (this.sessions.length !== before) {
      this.persistSessions();
      return true;
    }
    return false;
  }

  getStatus(): VnAttachedStatus {
    return {
      attached: Boolean(this.cliProc && this.attachedPid),
      pid: this.attachedPid ?? undefined,
      arch: this.attachedArch ?? undefined,
      processName: this.attachedProcessName || undefined,
      windowTitle: this.attachedWindowTitle || undefined,
      selectedThreadKey: this.selectedThreadKey,
      clipboardWatching: Boolean(this.clipboardTimer),
    };
  }

  private emitStatus(error?: string): void {
    this.callbacks.onStatus({
      ...this.getStatus(),
      error,
    });
  }

  private scheduleThreadEmit(): void {
    if (this.threadEmitTimer) return;
    this.threadEmitTimer = setTimeout(() => {
      this.threadEmitTimer = null;
      const list = Array.from(this.threads.values()).sort((a, b) => {
        if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1;
        if (b.score !== a.score) return b.score - a.score;
        return b.updatedAt - a.updatedAt;
      });
      this.callbacks.onThreads(list, this.selectedThreadKey);
    }, 120);
  }

  /**
   * Auto-detects Textractor installation on Windows from preferred path, Downloads, Desktop, Tools, etc.
   */
  async detectTextractor(preferredDir?: string): Promise<TextractorDetectResult> {
    const candidates: string[] = [];
    if (preferredDir && fs.existsSync(preferredDir)) {
      candidates.push(preferredDir);
    }

    const home = os.homedir();
    const scanParents = [
      path.join(home, 'Downloads'),
      path.join(home, 'Desktop'),
      'C:\\Tools',
      'D:\\Tools',
      'D:\\',
      'D:\\Games',
      'D:\\Projects',
    ];

    for (const parent of scanParents) {
      if (!fs.existsSync(parent)) continue;
      try {
        for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
          if (entry.isDirectory() && /textractor/i.test(entry.name)) {
            candidates.push(path.join(parent, entry.name));
          }
        }
      } catch {
        // ignore inaccessible folder
      }
    }

    // Check Desktop .lnk shortcuts pointing to Textractor.exe
    const desktopDir = path.join(home, 'Desktop');
    if (fs.existsSync(desktopDir)) {
      try {
        const lnks = fs
          .readdirSync(desktopDir)
          .filter((f) => /textractor.*\.lnk$/i.test(f));
        for (const lnk of lnks) {
          try {
            const lnkPath = path.join(desktopDir, lnk).replace(/'/g, "''");
            const { stdout } = await execFileAsync(
              'powershell.exe',
              [
                '-NoProfile',
                '-Command',
                `$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${lnkPath}'); Write-Output $s.TargetPath`,
              ],
              { timeout: 3000, windowsHide: true }
            );
            const target = stdout.trim();
            if (target && fs.existsSync(target)) {
              candidates.push(path.dirname(target));
            }
          } catch {
            // ignore shortcut resolution error
          }
        }
      } catch {
        // ignore
      }
    }

    for (const cand of candidates) {
      const res = inspectTextractorRoot(cand);
      if (res.found) return res;
    }

    return inspectTextractorRoot('');
  }

  /**
   * Copies bundled `textractor_websocket_x86.dll` & `x64.dll` (both .dll & .xdll)
   * into the user's Textractor folder and ensures they are listed in `SavedExtensions.txt`.
   */
  installWebsocketPlugin(rootDir: string): {
    ok: boolean;
    installed: string[];
    detect: TextractorDetectResult;
    error?: string;
  } {
    const detectBefore = inspectTextractorRoot(rootDir);
    if (!detectBefore.found) {
      return {
        ok: false,
        installed: [],
        detect: detectBefore,
        error: 'Textractor directory not found (expected x86/ or x64/ subfolder).',
      };
    }

    const installed: string[] = [];
    for (const arch of ['x86', 'x64'] as const) {
      const archDir = path.join(detectBefore.rootDir, arch);
      if (!fs.existsSync(archDir)) continue;

      const srcDll = path.join(this.bundledVnDir, `textractor_websocket_${arch}.dll`);
      if (!fs.existsSync(srcDll)) continue;

      const base = `textractor_websocket_${arch}`;
      const dstDll = path.join(archDir, `${base}.dll`);
      const dstXdll = path.join(archDir, `${base}.xdll`);

      try {
        fs.copyFileSync(srcDll, dstDll);
        fs.copyFileSync(srcDll, dstXdll);
        installed.push(`${arch}/${base}.xdll`);
      } catch (err) {
        return {
          ok: false,
          installed,
          detect: inspectTextractorRoot(detectBefore.rootDir),
          error: `Could not copy ${arch} DLL (close Textractor first if it is running): ${
            err instanceof Error ? err.message : String(err)
          }`,
        };
      }

      // Ensure extension is registered in SavedExtensions.txt
      const extFile = path.join(archDir, 'SavedExtensions.txt');
      let current = '';
      if (fs.existsSync(extFile)) {
        try {
          current = fs.readFileSync(extFile, 'utf8');
        } catch {
          current = '';
        }
      }
      if (!current.includes(base)) {
        const cleanCurrent = current.trim();
        const nextContent = cleanCurrent
          ? `${cleanCurrent.endsWith('>') ? cleanCurrent : `${cleanCurrent}>`}${base}>`
          : `Remove Repeated Characters>Regex Filter>${base}>`;
        fs.writeFileSync(extFile, nextContent, 'utf8');
      }
    }

    return {
      ok: installed.length > 0,
      installed,
      detect: inspectTextractorRoot(detectBefore.rootDir),
    };
  }

  /**
   * Launches external Textractor GUI (x86 or x64) for users who prefer GUI hook searching.
   */
  launchTextractorGui(rootDir: string, arch: 'x86' | 'x64'): { ok: boolean; error?: string } {
    const det = inspectTextractorRoot(rootDir);
    if (!det.found) return { ok: false, error: 'Textractor directory not found' };
    const archDir = path.join(det.rootDir, arch);
    const exePath = path.join(archDir, 'Textractor.exe');
    if (!fs.existsSync(exePath)) {
      return { ok: false, error: `Textractor.exe (${arch}) not found in ${archDir}` };
    }
    try {
      const child = spawn(exePath, [], {
        cwd: archDir,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Enumerates visible Windows processes so the user can pick a running Visual Novel directly inside the app.
   * Detects exact PE architecture (`x86` vs `x64`) so we spawn the matching `TextractorCLI.exe`.
   */
  async listRunningWindows(): Promise<RunningWindowInfo[]> {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$skip = @('TextInputHost','ApplicationFrameHost','ShellExperienceHost','SearchHost','SystemSettings','StartMenuExperienceHost','LockApp','NVIDIA Overlay','Taskmgr','explorer','Ttsu Grammar Reader','electron')
$list = @()
Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and ($skip -notcontains $_.ProcessName) } | ForEach-Object {
  $p = $_
  $exe = ''
  $arch = 'x86'
  try {
    $exe = $p.MainModule.FileName
    if ($exe -and (Test-Path -LiteralPath $exe)) {
      $fs = [System.IO.File]::OpenRead($exe)
      $br = New-Object System.IO.BinaryReader($fs)
      if ($fs.Length -gt 64) {
        $fs.Seek(60, [System.IO.SeekOrigin]::Begin) | Out-Null
        $peOffset = $br.ReadInt32()
        if ($peOffset -gt 0 -and ($peOffset + 6) -lt $fs.Length) {
          $fs.Seek($peOffset + 4, [System.IO.SeekOrigin]::Begin) | Out-Null
          $machine = $br.ReadUInt16()
          if ($machine -eq 0x8664 -or $machine -eq 0xAA64) { $arch = 'x64' } else { $arch = 'x86' }
        }
      }
      $br.Close()
      $fs.Close()
    }
  } catch {
    $arch = 'x86'
  }
  $list += [PSCustomObject]@{
    pid = $p.Id
    processName = $p.ProcessName
    windowTitle = $p.MainWindowTitle
    exePath = $exe
    arch = $arch
  }
}
if ($list.Count -eq 0) { '[]' } else { $list | ConvertTo-Json -Compress -Depth 3 }
`;
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        { timeout: 8000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }
      );
      const raw = stdout.trim();
      if (!raw || raw === '[]') return [];
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr
        .filter((item) => item && typeof item.pid === 'number' && item.windowTitle)
        .map((item) => ({
          pid: Number(item.pid),
          processName: String(item.processName || ''),
          windowTitle: String(item.windowTitle || ''),
          exePath: String(item.exePath || ''),
          arch: (item.arch === 'x64' ? 'x64' : 'x86') as 'x86' | 'x64',
        }))
        .sort((a, b) => a.windowTitle.localeCompare(b.windowTitle));
    } catch (err) {
      console.error('[VnManager] listRunningWindows failed:', err);
      return [];
    }
  }

  /**
   * Attaches directly to a running Visual Novel PID using `TextractorCLI.exe` (x86 or x64).
   * Streams all discovered hook threads and live dialogue straight into the app!
   */
  async attachProcess(opts: {
    pid: number;
    arch: 'x86' | 'x64';
    processName: string;
    windowTitle: string;
    rootDir: string;
  }): Promise<{ ok: boolean; error?: string }> {
    this.detachProcess();

    const det = inspectTextractorRoot(opts.rootDir);
    if (!det.found) {
      return { ok: false, error: 'Textractor folder not configured or invalid.' };
    }

    const archDir = path.join(det.rootDir, opts.arch);
    const cliExe = path.join(archDir, 'TextractorCLI.exe');
    if (!fs.existsSync(cliExe)) {
      return {
        ok: false,
        error: `TextractorCLI.exe (${opts.arch}) not found at ${cliExe}`,
      };
    }

    this.threads.clear();
    this.attachedPid = opts.pid;
    this.attachedArch = opts.arch;
    this.attachedProcessName = opts.processName;
    this.attachedWindowTitle = opts.windowTitle;
    this.lastFrameThreadKey = null;

    const savedKey = this.hookPrefs[opts.processName.toLowerCase()] || null;
    this.selectedThreadKey = savedKey;
    this.userPinnedThread = Boolean(savedKey);

    try {
      const child = spawn(cliExe, [], {
        cwd: archDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.cliProc = child;

      const decoder = new StringDecoder('utf16le');
      let pendingBuf = '';

      const handleDecodedLine = (line: string) => {
        const frame = parseTextractorCliLine(line);
        if (frame) {
          this.lastFrameThreadKey = frame.threadKey;
          this.ingestCliFrame(frame);
        } else if (line.trim() && this.lastFrameThreadKey) {
          // Multi-line VN dialogue continuation for the previous frame's thread
          const existing = this.threads.get(this.lastFrameThreadKey);
          if (existing && !existing.isSystem) {
            const combined = `${existing.latestText}\n${line.replace(/\r$/, '')}`.trim();
            existing.latestText = combined;
            existing.updatedAt = Date.now();
            existing.score = Math.max(existing.score, scoreJapaneseDialogue(combined));
            this.scheduleThreadEmit();
            if (this.selectedThreadKey === existing.threadKey) {
              this.callbacks.onLine({
                text: line.replace(/\r$/, ''),
                source: 'cli',
                threadKey: existing.threadKey,
                threadName: existing.name,
                gameName: this.attachedWindowTitle || this.attachedProcessName,
                timestamp: Date.now(),
              });
            }
          }
        }
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        pendingBuf += decoder.write(chunk);
        const lines = pendingBuf.split('\n');
        pendingBuf = lines.pop() ?? '';
        for (const l of lines) {
          handleDecodedLine(l);
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const msg = chunk.toString('utf8').trim();
        if (msg) console.warn('[TextractorCLI stderr]', msg);
      });

      child.on('exit', () => {
        if (this.cliProc === child) {
          this.cliProc = null;
          this.attachedPid = null;
          this.emitStatus();
        }
      });

      child.on('error', (err) => {
        console.error('[TextractorCLI error]', err);
        if (this.cliProc === child) {
          this.cliProc = null;
          this.attachedPid = null;
          this.emitStatus(err.message);
        }
      });

      // Send attach command in UTF-16LE (verified directly against TextractorCLI.exe)
      child.stdin?.write(Buffer.from(`attach -P${opts.pid}\n`, 'utf16le'));
      this.emitStatus();
      return { ok: true };
    } catch (err) {
      this.cliProc = null;
      this.attachedPid = null;
      const msg = err instanceof Error ? err.message : String(err);
      this.emitStatus(msg);
      return { ok: false, error: msg };
    }
  }

  private ingestCliFrame(frame: ParsedCliFrame): void {
    const now = Date.now();
    const score = frame.isSystem ? 0 : scoreJapaneseDialogue(frame.text);
    const prev = this.threads.get(frame.threadKey);
    const thread: VnHookThread = {
      handle: frame.handle,
      threadKey: frame.threadKey,
      name: frame.name,
      hookCode: frame.hookCode || prev?.hookCode || '',
      latestText: frame.text,
      lineCount: (prev?.lineCount ?? 0) + 1,
      score: prev ? Math.round(prev.score * 0.4 + score * 0.6) : score,
      isSystem: frame.isSystem,
      updatedAt: now,
    };
    this.threads.set(frame.threadKey, thread);

    // Auto-select the strongest Japanese dialogue thread until user manually picks one
    if (!this.userPinnedThread && !frame.isSystem && score >= 52) {
      const currentSelected = this.selectedThreadKey
        ? this.threads.get(this.selectedThreadKey)
        : null;
      if (!currentSelected || score > currentSelected.score + 12) {
        this.selectedThreadKey = frame.threadKey;
        this.emitStatus();
      }
    }

    this.scheduleThreadEmit();

    if (!frame.isSystem && this.selectedThreadKey === frame.threadKey && frame.text.trim()) {
      this.callbacks.onLine({
        text: frame.text,
        source: 'cli',
        threadKey: frame.threadKey,
        threadName: frame.name,
        gameName: this.attachedWindowTitle || this.attachedProcessName,
        timestamp: now,
      });
    }
  }

  selectThread(threadKey: string): boolean {
    this.selectedThreadKey = threadKey;
    this.userPinnedThread = true;
    if (this.attachedProcessName) {
      this.hookPrefs[this.attachedProcessName.toLowerCase()] = threadKey;
      this.persistHookPrefs();
    }
    this.emitStatus();
    this.scheduleThreadEmit();

    // Immediately push the latest line of the chosen thread so the user gets instant feedback
    const t = this.threads.get(threadKey);
    if (t && !t.isSystem && t.latestText.trim()) {
      this.callbacks.onLine({
        text: t.latestText,
        source: 'cli',
        threadKey: t.threadKey,
        threadName: t.name,
        gameName: this.attachedWindowTitle || this.attachedProcessName,
        timestamp: Date.now(),
      });
    }
    return true;
  }

  injectHookCode(hookCode: string): { ok: boolean; error?: string } {
    const clean = hookCode.trim();
    if (!clean) return { ok: false, error: 'Hook code is empty' };
    if (!this.cliProc || !this.attachedPid) {
      return { ok: false, error: 'Not attached to any Visual Novel process' };
    }
    try {
      this.cliProc.stdin?.write(Buffer.from(`${clean} -P${this.attachedPid}\n`, 'utf16le'));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  detachProcess(): void {
    if (this.threadEmitTimer) {
      clearTimeout(this.threadEmitTimer);
      this.threadEmitTimer = null;
    }
    const proc = this.cliProc;
    const pid = this.attachedPid;
    this.cliProc = null;
    this.attachedPid = null;
    this.attachedArch = null;
    this.attachedProcessName = '';
    this.attachedWindowTitle = '';
    this.selectedThreadKey = null;
    this.userPinnedThread = false;
    this.threads.clear();
    this.lastFrameThreadKey = null;

    if (proc) {
      try {
        if (pid) {
          proc.stdin?.write(Buffer.from(`detach -P${pid}\n`, 'utf16le'));
        }
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          if (!proc.killed) proc.kill();
        } catch {
          // ignore
        }
      }, 220);
    }

    this.callbacks.onThreads([], null);
    this.emitStatus();
  }

  /**
   * Native Electron Clipboard Watcher (immune to Chrome Manifest V3 restrictions).
   */
  setClipboardWatch(enabled: boolean): boolean {
    if (this.clipboardTimer) {
      clearInterval(this.clipboardTimer);
      this.clipboardTimer = null;
    }
    if (enabled) {
      try {
        this.lastClipboardText = clipboard.readText() || '';
      } catch {
        this.lastClipboardText = '';
      }
      this.clipboardTimer = setInterval(() => {
        try {
          const cur = clipboard.readText() || '';
          if (cur && cur !== this.lastClipboardText) {
            this.lastClipboardText = cur;
            this.callbacks.onLine({
              text: cur,
              source: 'clipboard',
              timestamp: Date.now(),
            });
          }
        } catch {
          // ignore transient clipboard lock
        }
      }, 260);
    }
    this.emitStatus();
    return Boolean(this.clipboardTimer);
  }

  /**
   * Captures a compact JPEG screenshot of the active Visual Novel window (for Anki mining without ShareX!).
   */
  async captureGameScreenshot(preferredTitle?: string): Promise<string | null> {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: 960, height: 540 },
      });
      if (sources.length === 0) return null;

      const targetQuery = (preferredTitle || this.attachedWindowTitle || this.attachedProcessName || '')
        .trim()
        .toLowerCase();

      let chosen =
        targetQuery
          ? sources.find((s) => s.name.toLowerCase().includes(targetQuery)) ||
            sources.find((s) =>
              targetQuery
                .split(/\s+/)
                .filter((w) => w.length >= 3)
                .some((w) => s.name.toLowerCase().includes(w))
            )
          : null;

      if (!chosen) {
        // Fallback: first non-Ttsu, non-empty window with visible thumbnail
        chosen =
          sources.find(
            (s) =>
              !/ttsu grammar reader|textractor|task manager/i.test(s.name) &&
              !s.thumbnail.isEmpty()
          ) || null;
      }

      if (!chosen || chosen.thumbnail.isEmpty()) return null;
      const jpgBuf = chosen.thumbnail.toJPEG(82);
      if (jpgBuf.length === 0) return null;
      return jpgBuf.toString('base64');
    } catch (err) {
      console.warn('[VnManager] captureGameScreenshot failed:', err);
      return null;
    }
  }

  dispose(): void {
    this.setClipboardWatch(false);
    this.detachProcess();
  }
}
