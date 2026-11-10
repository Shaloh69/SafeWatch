// Diagnose remote calls from the UniThrift server (run ON gk with E2E_REMOTE_RUN / MEDIA_FIXTURE_CMD in env).
//   node deploy/dev-hosts/gk-pipetest.mjs [suite]   no arg: media-fixture clear via pipes vs file handles (2026-11-11:
//   pipes hang, files return in 0.5 s); with a suite file: run it through E2E_REMOTE_RUN with file handles, 240 s limit.
import { spawnSync } from 'child_process';
import fs from 'fs';
const suite = process.argv[2];
const f = 'E:/SafeWatch/logs/pipetest.out';
function viaFiles(cmd, timeout) {
  const fd = fs.openSync(f, 'w');
  const t = Date.now();
  const r = spawnSync(cmd, { shell: true, timeout, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  const out = fs.readFileSync(f, 'utf8').trim().split('\n');
  return `status=${r.status} signal=${r.signal} ${Date.now() - t} ms, ${out.length} lines, last=[${out.pop()}]`;
}
if (suite) {
  console.log(`suite ${suite} via files: ` + viaFiles(process.env.E2E_REMOTE_RUN.replace('{file}', suite), 240_000));
} else {
  const cmd = process.env.MEDIA_FIXTURE_CMD.replace('{op}', 'media-fixture clear');
  const t = Date.now();
  const a = spawnSync(cmd, { shell: true, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] });
  console.log(`pipes: status=${a.status} signal=${a.signal} ${Date.now() - t} ms out=[${(a.stdout || '').trim()}]`);
  console.log('files: ' + viaFiles(cmd, 30_000));
}
