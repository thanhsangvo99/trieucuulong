import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type HotUpdatePhase =
  | 'idle'
  | 'fetching'
  | 'pulling'
  | 'installing'
  | 'building'
  | 'restarting'
  | 'done'
  | 'error';

export interface GitCommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  date: string;
}

export interface HotUpdateStatusResponse {
  repo: string;
  branch: string;
  local: GitCommitSummary | null;
  remote: GitCommitSummary | null;
  behindCount: number;
  aheadCount: number;
  hasUpdate: boolean;
  dirtyFilesCount: number;
  dirtyFilesPreview: string[];
  updating: boolean;
  phase: HotUpdatePhase;
  startedAt: string | null;
  finishedAt: string | null;
  lastUpdatedAt: string | null;
  lastUpdatedSha: string | null;
  error: string | null;
  logs: string[];
  serverPid: number;
  serverStartedAt: string;
  lastCheckAt: string | null;
}

export interface HotUpdateRunOptions {
  forceSync?: boolean;
  forceRestart?: boolean;
}

interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

const MAX_LOG_LINES = 120;

function formatVnNow(): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

function sanitizeRepoUrl(raw: string): string {
  const cleaned = raw.trim().replace(/:\/\/[^@]+@/g, '://');
  const m = cleaned.match(/github\.com[:/]([^/]+\/[^/.]+)(?:\.git)?$/i);
  return m ? m[1] : cleaned || 'thanhsangvo99/trieucuulong';
}

function hashFileSync(filePath: string): string {
  try {
    const buf = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(buf).digest('hex');
  } catch {
    return '';
  }
}

export class HotUpdateManager {
  private readonly appDir: string;
  private readonly serverStartedAt: string;
  private readonly onFrontendRebuilt?: () => void;
  private readonly onRequestRestart?: () => void;

  private updating = false;
  private phase: HotUpdatePhase = 'idle';
  private startedAt: string | null = null;
  private finishedAt: string | null = null;
  private lastUpdatedAt: string | null = null;
  private lastUpdatedSha: string | null = null;
  private lastCheckAt: string | null = null;
  private error: string | null = null;
  private logs: string[] = [];

  constructor(opts: {
    appDir: string;
    onFrontendRebuilt?: () => void;
    onRequestRestart?: () => void;
  }) {
    this.appDir = opts.appDir;
    this.serverStartedAt = new Date().toISOString();
    this.onFrontendRebuilt = opts.onFrontendRebuilt;
    this.onRequestRestart = opts.onRequestRestart;
  }

  private pushLog(msg: string): void {
    const line = `[${formatVnNow()}] ${msg}`;
    this.logs.push(line);
    if (this.logs.length > MAX_LOG_LINES) {
      this.logs = this.logs.slice(this.logs.length - MAX_LOG_LINES);
    }
  }

  private runCmd(
    bin: string,
    args: string[],
    timeoutMs: number = 180_000,
    extraEnv?: Record<string, string>
  ): Promise<ExecResult> {
    return new Promise((resolve) => {
      const prefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        HOME: process.env.HOME || '/data/data/com.termux/files/home',
        PREFIX: prefix,
        TMPDIR: process.env.TMPDIR || `${prefix}/tmp`,
        PATH: `${prefix}/bin:/system/bin:${process.env.PATH || ''}`,
        GIT_TERMINAL_PROMPT: '0',
        ...extraEnv,
      };
      execFile(
        bin,
        args,
        {
          cwd: this.appDir,
          env,
          timeout: timeoutMs,
          maxBuffer: 8 * 1024 * 1024,
        },
        (err, stdout, stderr) => {
          const outStr = typeof stdout === 'string' ? stdout : String(stdout || '');
          const errStr = typeof stderr === 'string' ? stderr : String(stderr || '');
          if (!err) {
            resolve({ code: 0, stdout: outStr, stderr: errStr });
            return;
          }
          const code =
            typeof (err as NodeJS.ErrnoException & { code?: number | string }).code === 'number'
              ? Number((err as NodeJS.ErrnoException & { code?: number }).code)
              : 1;
          resolve({
            code,
            stdout: outStr,
            stderr: errStr || err.message || 'Command failed',
          });
        }
      );
    });
  }

  private async readCommit(ref: string): Promise<GitCommitSummary | null> {
    const r = await this.runCmd('git', ['log', '-1', '--format=%H%n%h%n%s%n%cI', ref], 15_000);
    if (r.code !== 0) return null;
    const lines = r.stdout.trim().split('\n');
    if (lines.length < 4) return null;
    return {
      sha: lines[0].trim(),
      shortSha: lines[1].trim(),
      message: lines[2].trim(),
      date: lines[3].trim(),
    };
  }

  private async getBranchAndRepo(): Promise<{ branch: string; repo: string }> {
    const [bRes, rRes] = await Promise.all([
      this.runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], 10_000),
      this.runCmd('git', ['remote', 'get-url', 'origin'], 10_000),
    ]);
    const branch =
      bRes.code === 0 && bRes.stdout.trim() && bRes.stdout.trim() !== 'HEAD'
        ? bRes.stdout.trim()
        : 'main';
    const repo = sanitizeRepoUrl(rRes.stdout || '');
    return { branch, repo };
  }

  public async getStatus(fetchRemote: boolean = false): Promise<HotUpdateStatusResponse> {
    const { branch, repo } = await this.getBranchAndRepo();

    if (fetchRemote && !this.updating) {
      const f = await this.runCmd('git', ['fetch', '--prune', 'origin', branch], 45_000);
      this.lastCheckAt = new Date().toISOString();
      if (f.code !== 0 && !this.error) {
        this.pushLog(`Kiểm tra GitHub thất bại: ${(f.stderr || f.stdout).trim().slice(0, 240)}`);
      }
    }

    const [local, remote, countsRes, dirtyRes] = await Promise.all([
      this.readCommit('HEAD'),
      this.readCommit(`origin/${branch}`),
      this.runCmd('git', ['rev-list', '--left-right', '--count', `HEAD...origin/${branch}`], 10_000),
      this.runCmd('git', ['status', '--porcelain'], 10_000),
    ]);

    let aheadCount = 0;
    let behindCount = 0;
    if (countsRes.code === 0) {
      const parts = countsRes.stdout.trim().split(/\s+/);
      aheadCount = Number(parts[0]) || 0;
      behindCount = Number(parts[1]) || 0;
    }

    const dirtyLines = dirtyRes.code === 0
      ? dirtyRes.stdout
          .split('\n')
          .map((l) => l.trimEnd())
          .filter(Boolean)
      : [];

    return {
      repo,
      branch,
      local,
      remote,
      behindCount,
      aheadCount,
      hasUpdate: behindCount > 0 || Boolean(local && remote && local.sha !== remote.sha && behindCount > 0),
      dirtyFilesCount: dirtyLines.length,
      dirtyFilesPreview: dirtyLines.slice(0, 12),
      updating: this.updating,
      phase: this.phase,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      lastUpdatedAt: this.lastUpdatedAt,
      lastUpdatedSha: this.lastUpdatedSha,
      error: this.error,
      logs: [...this.logs],
      serverPid: process.pid,
      serverStartedAt: this.serverStartedAt,
      lastCheckAt: this.lastCheckAt,
    };
  }

  public startUpdate(opts: HotUpdateRunOptions = {}): { ok: boolean; error?: string } {
    if (this.updating) {
      return { ok: false, error: 'Đang có tiến trình Hot-Update chạy. Vui lòng đợi hoàn tất.' };
    }
    this.updating = true;
    this.phase = 'fetching';
    this.startedAt = new Date().toISOString();
    this.finishedAt = null;
    this.error = null;
    this.logs = [];
    this.pushLog('Bắt đầu Hot-Update từ GitHub...');

    void this.runUpdatePipeline(opts);
    return { ok: true };
  }

  private async runUpdatePipeline(opts: HotUpdateRunOptions): Promise<void> {
    const distDir = path.join(this.appDir, 'dist');
    const distBackup = path.join(this.appDir, 'dist.hotupdate.bak');
    let prevSha = '';
    let didResetGit = false;

    try {
      const { branch, repo } = await this.getBranchAndRepo();
      const prevCommit = await this.readCommit('HEAD');
      prevSha = prevCommit?.sha || '';
      const prevPkgHash = hashFileSync(path.join(this.appDir, 'package.json'));

      // 1. Fetch from GitHub
      this.phase = 'fetching';
      this.pushLog(`Đang kiểm tra nhánh ${branch} trên ${repo}...`);
      const fetchRes = await this.runCmd('git', ['fetch', '--prune', 'origin', branch], 60_000);
      if (fetchRes.code !== 0) {
        throw new Error(`git fetch thất bại: ${(fetchRes.stderr || fetchRes.stdout).trim()}`);
      }
      this.lastCheckAt = new Date().toISOString();

      const remoteCommit = await this.readCommit(`origin/${branch}`);
      if (!remoteCommit) {
        throw new Error(`Không đọc được nhánh origin/${branch} từ GitHub.`);
      }
      this.pushLog(`Bản GitHub mới nhất: ${remoteCommit.shortSha} — ${remoteCommit.message}`);

      // 2. Pull / sync code
      this.phase = 'pulling';
      const dirtyRes = await this.runCmd('git', ['status', '--porcelain'], 10_000);
      const isDirty = Boolean(dirtyRes.stdout.trim());

      if (isDirty) {
        if (!opts.forceSync) {
          throw new Error(
            'Thư mục code trên S10 đang có chỉnh sửa cục bộ chưa commit. Hãy bật tùy chọn "Tự sao lưu cục bộ (git stash) & đồng bộ theo GitHub" rồi thử lại.'
          );
        }
        const stashName = `hotupdate-backup-${Date.now()}`;
        this.pushLog(`Phát hiện chỉnh sửa cục bộ → tự động sao lưu vào git stash (${stashName})...`);
        const stashRes = await this.runCmd('git', ['stash', 'push', '-u', '-m', stashName], 30_000);
        if (stashRes.code !== 0) {
          throw new Error(`Không thể sao lưu git stash: ${(stashRes.stderr || stashRes.stdout).trim()}`);
        }
      }

      if (opts.forceSync) {
        this.pushLog(`Đang đồng bộ nhánh ${branch} về origin/${branch} (${remoteCommit.shortSha})...`);
        const resetRes = await this.runCmd('git', ['reset', '--hard', `origin/${branch}`], 30_000);
        if (resetRes.code !== 0) {
          throw new Error(`git reset thất bại: ${(resetRes.stderr || resetRes.stdout).trim()}`);
        }
        didResetGit = true;
      } else {
        this.pushLog(`Đang kéo code mới (git pull --ff-only origin ${branch})...`);
        const pullRes = await this.runCmd('git', ['pull', '--ff-only', 'origin', branch], 45_000);
        if (pullRes.code !== 0) {
          throw new Error(
            `git pull --ff-only thất bại (nhánh lệch nhau). Hãy bật tùy chọn "Đồng bộ sạch theo GitHub" để cập nhật.\nChi tiết: ${(pullRes.stderr || pullRes.stdout).trim()}`
          );
        }
        didResetGit = true;
      }

      const newCommit = await this.readCommit('HEAD');
      const newSha = newCommit?.sha || remoteCommit.sha;

      // Determine changed files between prevSha and newSha
      let changedFiles: string[] = [];
      if (prevSha && newSha && prevSha !== newSha) {
        const diffRes = await this.runCmd('git', ['diff', '--name-only', prevSha, newSha], 15_000);
        if (diffRes.code === 0) {
          changedFiles = diffRes.stdout
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
        }
      }

      const newPkgHash = hashFileSync(path.join(this.appDir, 'package.json'));
      const viteBinPath = path.join(this.appDir, 'node_modules', 'vite', 'bin', 'vite.js');
      const needNpmInstall = prevPkgHash !== newPkgHash || !fs.existsSync(viteBinPath);

      // 3. Install dependencies only when package.json changed
      if (needNpmInstall) {
        this.phase = 'installing';
        this.pushLog('Phát hiện thay đổi package.json → đang chạy npm install...');
        const prefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
        const npmRes = await this.runCmd(
          'npm',
          ['install', '--legacy-peer-deps', '--no-audit', '--no-fund'],
          240_000,
          { LD_PRELOAD: `${prefix}/lib/libtermux-exec-ld-preload.so` }
        );
        if (npmRes.code !== 0) {
          throw new Error(`npm install thất bại: ${(npmRes.stderr || npmRes.stdout).trim().slice(-400)}`);
        }
        this.pushLog('Cài đặt thư viện npm hoàn tất.');
      } else {
        this.pushLog('package.json không đổi → bỏ qua npm install để tiết kiệm thời gian.');
      }

      // 4. Backup current dist/ and rebuild frontend with Vite
      this.phase = 'building';
      this.pushLog('Sao lưu dist/ hiện tại và build giao diện production (Vite)...');
      try {
        if (fs.existsSync(distBackup)) {
          fs.rmSync(distBackup, { recursive: true, force: true });
        }
        if (fs.existsSync(distDir)) {
          fs.cpSync(distDir, distBackup, { recursive: true });
        }
      } catch {
        // Ignore backup error if dist didn't exist yet
      }

      const buildRes = await this.runCmd(
        process.execPath,
        [viteBinPath, 'build'],
        240_000
      );
      if (buildRes.code !== 0) {
        // Restore previous dist + git commit on build failure
        this.pushLog('Build Vite thất bại → tự động khôi phục bản cũ an toàn...');
        if (fs.existsSync(distBackup)) {
          fs.rmSync(distDir, { recursive: true, force: true });
          fs.renameSync(distBackup, distDir);
        }
        if (didResetGit && prevSha) {
          await this.runCmd('git', ['reset', '--hard', prevSha], 30_000);
        }
        throw new Error(`Vite build thất bại: ${(buildRes.stderr || buildRes.stdout).trim().slice(-500)}`);
      }

      if (fs.existsSync(distBackup)) {
        fs.rmSync(distBackup, { recursive: true, force: true });
      }
      this.pushLog('Build giao diện Vite thành công!');

      // Immediately hot-reload index.html in memory
      if (this.onFrontendRebuilt) {
        this.onFrontendRebuilt();
        this.pushLog('Đã nạp nóng dist/index.html mới vào bộ nhớ server.');
      }

      const backendChanged = changedFiles.some(
        (f) => f === 'server.ts' || f.startsWith('src/server/') || f === 'package.json'
      );
      const shouldRestart = Boolean(opts.forceRestart || backendChanged);

      this.lastUpdatedAt = new Date().toISOString();
      this.lastUpdatedSha = newCommit?.shortSha || remoteCommit.shortSha;

      if (shouldRestart && this.onRequestRestart) {
        this.phase = 'restarting';
        this.pushLog(
          backendChanged
            ? 'Phát hiện thay đổi mã backend (server.ts / src/server/) → đang khởi động lại server tự động qua Watchdog (~3 giây)...'
            : 'Đang khởi động lại server theo yêu cầu qua Watchdog (~3 giây)...'
        );
        this.finishedAt = new Date().toISOString();
        this.updating = false;
        setTimeout(() => {
          this.onRequestRestart?.();
        }, 1800);
        return;
      }

      this.phase = 'done';
      this.finishedAt = new Date().toISOString();
      this.updating = false;
      this.pushLog(`Hot-Update hoàn tất không gián đoạn (bản ${this.lastUpdatedSha})!`);
    } catch (err) {
      this.phase = 'error';
      this.error = err instanceof Error ? err.message : String(err);
      this.finishedAt = new Date().toISOString();
      this.updating = false;
      this.pushLog(`LỖI: ${this.error}`);
    }
  }
}
