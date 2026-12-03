// godot_check: every script and scene of a project loaded headless (bridge/check.gd), and what Godot said was wrong,
// as { checked, errors: [{ file, line, message }] }. A project never opened in the editor is imported first, so its
// resources exist.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const CHECK_TIMEOUT_MS = 180_000;
const IMPORT_TIMEOUT_MS = 300_000;
const MAX_OUTPUT = 20 * 1024 * 1024;

function run(godot, args, cwd, timeout) {
  return new Promise((resolve) => {
    execFile(godot, args, { cwd, timeout, maxBuffer: MAX_OUTPUT }, (error, stdout, stderr) => {
      resolve({ code: error?.code ?? 0, timedOut: Boolean(error?.killed), output: `${stdout}\n${stderr}` });
    });
  });
}

// Godot's error lines: "SCRIPT ERROR: Parse Error: …" or "ERROR: …", with "   at: GDScript::reload (res://x.gd:7)" after.
const ERROR = /^(?:SCRIPT ERROR|ERROR|USER SCRIPT ERROR):\s*(.+)$/;
const AT = /^\s+at:\s.*?\((res:\/\/[^:)]+)(?::(\d+))?\)/;
// … or the file and line in the message itself: "res://a.tscn:170 - Parse Error: …".
const INLINE = /^(res:\/\/[^:\s]+):(\d+) - (.+)$/;
const FAILED = /^STELLAR-CHECK failed:\s*(res:\/\/\S+)/;
const SUMMARY = /^STELLAR-CHECK checked=(\d+) failed=(\d+)/;
// Follow-on noise of one broken script: the load that failed because of it.
const NOISE = /^(?:Failed to load script|Failed loading resource|Error loading resource|Cannot open file|Parse Error: Could not (?:preload|resolve)|Unable to load)/;

/** Godot's output → { checked, errors }: each error once, with its file and line when Godot said them. */
export function parseCheckOutput(output) {
  const lines = String(output || '').split('\n');
  const errors = [];
  const seen = new Set();
  const failedFiles = new Set();
  let checked = 0;
  const add = (error) => {
    const id = `${error.file}:${error.line}:${error.message}`;
    if (seen.has(id)) return;
    seen.add(id);
    errors.push(error);
  };
  lines.forEach((line, i) => {
    const summary = SUMMARY.exec(line);
    if (summary) checked = Number(summary[1]);
    const failed = FAILED.exec(line);
    if (failed) failedFiles.add(failed[1]);
    const error = ERROR.exec(line);
    if (!error || NOISE.test(error[1])) return;
    const inline = INLINE.exec(error[1]);
    if (inline) {
      add({ file: inline[1], line: Number(inline[2]), message: inline[3].trim() });
      return;
    }
    const at = AT.exec(lines[i + 1] || '');
    add({ file: at?.[1] || '', line: at?.[2] ? Number(at[2]) : null, message: error[1].trim() });
  });
  for (const file of failedFiles) {
    if (!errors.some((e) => e.file === file)) add({ file, line: null, message: 'Laadt niet (zie de fouten van wat het gebruikt).' });
  }
  return { checked, errors };
}

/** Checks project `root` with Godot program `godot`; `bridgeDir` holds check.gd. */
export async function checkProject(godot, root, bridgeDir) {
  if (!existsSync(path.join(root, '.godot'))) {
    await run(godot, ['--headless', '--path', root, '--import'], root, IMPORT_TIMEOUT_MS);
  }
  const result = await run(godot, ['--headless', '--path', root, '--script', path.join(bridgeDir, 'check.gd')], root, CHECK_TIMEOUT_MS);
  if (result.timedOut) throw new Error('De check duurde te lang (meer dan 3 minuten).');
  return parseCheckOutput(result.output);
}
