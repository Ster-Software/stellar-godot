// What the game's process takes of the computer, as the OS sees it (Activity Monitor, top): CPU and memory. Godot's
// own monitors (the bridge's stats) say what the game does inside; this is what it costs outside, the renderer and
// everything Godot loaded included.
import { execFile } from 'node:child_process';

const PS_TIMEOUT_MS = 2000;

/** `ps` output "  12.3  123456" (%cpu, rss in KB) → { cpu, memory } (percent of one core, bytes); null when unreadable. */
export function parsePs(output) {
  const [cpu, rss] = String(output || '').trim().split(/\s+/).map(Number);
  if (!Number.isFinite(cpu) || !Number.isFinite(rss)) return null;
  return { cpu, memory: rss * 1024 };
}

/** CPU and memory of process `pid` on macOS and Linux; null on Windows, for no pid, or when it is gone. */
export function processUsage(pid, { platform = process.platform, run = execFile } = {}) {
  if (!Number.isInteger(pid) || pid <= 0 || platform === 'win32') return Promise.resolve(null);
  return new Promise((resolve) => {
    run('ps', ['-o', '%cpu=,rss=', '-p', String(pid)], { timeout: PS_TIMEOUT_MS }, (err, stdout) => resolve(err ? null : parsePs(stdout)));
  });
}
