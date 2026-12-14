import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePs, processUsage } from '../lib/usage.mjs';

test('ps output becomes CPU percent and memory in bytes', () => {
  assert.deepEqual(parsePs('  12.5  204800\n'), { cpu: 12.5, memory: 204800 * 1024 });
  assert.equal(parsePs(''), null, 'the process is gone');
  assert.equal(parsePs('abc'), null);
});

test('processUsage asks ps for that pid, and nothing on Windows or without a pid', async () => {
  let asked = null;
  const run = (cmd, args, opts, done) => { asked = [cmd, ...args]; done(null, ' 3.0 1024'); };
  assert.deepEqual(await processUsage(42, { platform: 'darwin', run }), { cpu: 3, memory: 1024 * 1024 });
  assert.deepEqual(asked, ['ps', '-o', '%cpu=,rss=', '-p', '42']);
  assert.equal(await processUsage(42, { platform: 'win32', run }), null);
  assert.equal(await processUsage(0, { platform: 'darwin', run }), null);
  const failing = (cmd, args, opts, done) => done(new Error('no such process'));
  assert.equal(await processUsage(42, { platform: 'darwin', run: failing }), null);
});
