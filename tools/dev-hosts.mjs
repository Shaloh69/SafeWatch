#!/usr/bin/env node
// SafeWatch dev hosts (R-30, user 2026-11-10): NO dev servers on the laptop. The laptop keeps editing, git and
// ssh; everything that runs lives on three PCs (deploy/dev-hosts/README.md):
//   vf     SafeWatch server  desktop-vf3d79q  dev MySQL (safewatch_dev), dev API :3001, dev media, SMB shares
//   gk     UniThrift server  desktop-gklhcri  dev admin/teacher (127.0.0.1:32000/32002), e2e runner + Chromium (E:)
//   kiosk  UniThrift kiosk   desktop-plnv8vd  offline worker + pytest (below-normal priority; LIVE kiosk machine)
//
//   node tools/dev-hosts.mjs sync [vf,gk,kiosk]        ship the working tree (git bundle over scp), check the sha
//   node tools/dev-hosts.mjs status                    free RAM + SafeWatch dev pieces on all three
//   node tools/dev-hosts.mjs api start|stop|restart    dev API on vf
//   node tools/dev-hosts.mjs dash start|stop admin|teacher|all    dev dashboards on gk
//   node tools/dev-hosts.mjs test [run-all args]       sync vf+gk, run tests/e2e/run-all.mjs ON gk, fetch screenshots
//   node tools/dev-hosts.mjs pytest [args]             sync kiosk, run the AIserver pytest suite ON the kiosk PC
//   node tools/dev-hosts.mjs worker start|stop|status  offline worker on the kiosk PC
//   node tools/dev-hosts.mjs push <host> <local> <remoteDir>   copy in 16 MB pieces, sha256-checked (flaky Wi-Fi)
//   node tools/dev-hosts.mjs on <host> -- <cmd>        run any command in that host's checkout (PowerShell)
import { spawnSync } from 'child_process';
import { mkdirSync, rmSync, statSync, readdirSync, openSync, readSync, closeSync, writeFileSync, readFileSync } from 'fs';
import { createHash } from 'crypto';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOSTS = {
  vf: { ssh: 'unkno@100.73.32.85', repo: 'D:\\SafeWatch', prodRepo: 'D:\\SafeWatchProd', bundle: 'D:/SafeWatchData/safewatch.bundle', cmdShell: false },
  gk: { ssh: 'transfer@100.122.239.125', repo: 'E:\\SafeWatch\\dev', prodRepo: 'E:\\SafeWatch\\prod', bundle: 'E:/SafeWatch/safewatch.bundle', cmdShell: false },
  // The kiosk PC's OpenSSH login shell is cmd.exe (left alone: the live kiosk's maintenance scripts use it).
  kiosk: { ssh: 'unithrift-kiosk', repo: 'C:\\SafeWatch\\dev', bundle: 'C:/SafeWatch/safewatch.bundle', cmdShell: true },
};

const run = (cmd, args, opt = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', cwd: root, maxBuffer: 64 << 20, ...opt });
  if (opt.check !== false && r.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} -> exit ${r.status}\n${(r.stderr || '') + (r.stdout || '')}`.slice(0, 3000));
  }
  return r;
};
const git = (...a) => run('git', a).stdout.trim();

// PowerShell on the host. Script text goes through -EncodedCommand so neither bash nor cmd.exe can mangle quotes or $.
export function ps(host, script, { check = true, inherit = false } = {}) {
  const h = HOSTS[host];
  const enc = Buffer.from(`$ProgressPreference='SilentlyContinue'; ${script}`, 'utf16le').toString('base64');
  const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', h.ssh,
    `powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${enc}`],
  { encoding: 'utf8', maxBuffer: 64 << 20, stdio: inherit ? 'inherit' : 'pipe' });
  if (check && r.status !== 0) throw new Error(`[${host}] exit ${r.status}\n${(r.stderr || '') + (r.stdout || '')}`.slice(0, 3000));
  return r;
}

function scpWithRetry(src, dst, tries = 4) {
  for (let i = 1; i <= tries; i++) {
    const r = run('scp', ['-q', '-o', 'BatchMode=yes', src, dst], { check: false });
    if (r.status === 0) return;
    console.error(`scp attempt ${i} failed: ${(r.stderr || '').trim()}`);
  }
  throw new Error(`scp ${src} -> ${dst} failed ${tries} times`);
}

// Snapshot the working tree (tracked + untracked, honouring .gitignore, never .claude/) as refs/sync/wip.
function wipRef() {
  const head = git('rev-parse', 'HEAD');
  const idx = path.join(root, '.git', 'sync-index');
  const env = { ...process.env, GIT_INDEX_FILE: idx };
  run('git', ['read-tree', 'HEAD'], { env });
  run('git', ['add', '-A', '--', '.', ':(exclude).claude'], { env });
  const tree = run('git', ['write-tree'], { env }).stdout.trim();
  rmSync(idx, { force: true });
  const sha = tree === git('rev-parse', 'HEAD^{tree}')
    ? head
    : run('git', ['commit-tree', tree, '-p', head, '-m', 'dev-hosts sync (working tree)']).stdout.trim();
  git('update-ref', 'refs/sync/wip', sha);
  return sha;
}

export function sync(hosts) {
  const sha = wipRef();
  const tmp = path.join(os.tmpdir(), 'safewatch-devhosts');
  mkdirSync(tmp, { recursive: true });
  const b = path.join(tmp, 'safewatch.bundle');
  run('git', ['bundle', 'create', b, 'refs/sync/wip']);
  for (const host of hosts) {
    const h = HOSTS[host];
    const dir = h.bundle.replace(/\/[^/]+$/, '');
    ps(host, `New-Item -ItemType Directory -Force '${dir}' | Out-Null`);
    scpWithRetry(b, `${h.ssh}:${h.bundle}`);
    // git writes progress/warnings to stderr; judge it by exit codes, never by stderr (PowerShell 5.1 turns
    // native stderr into error records).
    const r = ps(host, `
      $repo = '${h.repo}'; $b = '${h.bundle}'
      function G { $out = & git @args 2>&1; if ($LASTEXITCODE -ne 0) { "git $args failed: $out"; exit 1 } }
      if (-not (Test-Path "$repo\\.git")) { New-Item -ItemType Directory -Force $repo | Out-Null; G init --quiet $repo }
      G -C $repo fetch --quiet $b '+refs/sync/wip:refs/sync/wip'
      G -C $repo -c advice.detachedHead=false checkout --quiet -f --detach refs/sync/wip
      git -C $repo rev-parse HEAD`);
    const got = r.stdout.trim().split(/\r?\n/).pop();
    if (got !== sha) throw new Error(`[${host}] checkout is ${got}, expected ${sha}`);
    console.log(`synced ${host} -> ${sha.slice(0, 10)}`);
  }
  return sha;
}

// PRODUCTION release (P2: every run is its own yes, so it refuses without --yes-production). Ships COMMITTED HEAD only
// (a dirty working tree is refused: production never runs uncommitted code) into the host's production checkout
// (vf D:\SafeWatchProd, gk E:\SafeWatch\prod), detached at that commit, sha checked. No GitHub push (the repo is public).
// vf still needs deploy/server-pc/prod-update.ps1 afterwards (npm ci, builds, service restart).
export function release(hosts, yes) {
  if (!yes) throw new Error('production release: pass --yes-production (P2: only with the owner\'s yes for THIS release)');
  const dirty = git('status', '--porcelain', '--', '.', ':(exclude).claude');
  if (dirty) throw new Error(`refused: uncommitted changes (production runs committed code only):\n${dirty}`);
  const sha = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/release/main', sha);
  const tmp = path.join(os.tmpdir(), 'safewatch-devhosts');
  mkdirSync(tmp, { recursive: true });
  const b = path.join(tmp, 'safewatch-release.bundle');
  run('git', ['bundle', 'create', b, 'refs/release/main']);
  for (const host of hosts) {
    const h = HOSTS[host];
    if (!h.prodRepo) throw new Error(`${host} has no production checkout`);
    const rb = h.bundle.replace(/[^/]+$/, 'safewatch-release.bundle');
    scpWithRetry(b, `${h.ssh}:${rb}`);
    const r = ps(host, `
      $repo = '${h.prodRepo}'; $b = '${rb}'
      function G { $out = & git @args 2>&1; if ($LASTEXITCODE -ne 0) { "git $args failed: $out"; exit 1 } }
      if (-not (Test-Path "$repo\\.git")) { New-Item -ItemType Directory -Force $repo | Out-Null; G init --quiet $repo }
      G -C $repo fetch --quiet $b '+refs/release/main:refs/release/main'
      G -C $repo -c advice.detachedHead=false checkout --quiet -f --detach refs/release/main
      git -C $repo rev-parse HEAD`);
    const got = r.stdout.trim().split(/\r?\n/).pop();
    if (got !== sha) throw new Error(`[${host}] production checkout is ${got}, expected ${sha}`);
    console.log(`released ${host} (${h.prodRepo}) -> ${sha.slice(0, 10)}`);
  }
  return sha;
}

// Copy a file or folder to a host in 16 MB pieces (the kiosk PC's Wi-Fi drops long scp transfers), each piece retried
// on its own and skipped if already there, then reassembled remotely and checked by SHA-256.
export function push(host, local, remoteDir) {
  const files = [];
  const walk = (p, rel) => {
    if (statSync(p).isDirectory()) for (const f of readdirSync(p)) walk(path.join(p, f), rel ? `${rel}/${f}` : f);
    else files.push([p, rel]);
  };
  walk(local, statSync(local).isDirectory() ? path.basename(local) : '');
  const tmp = path.join(os.tmpdir(), 'safewatch-push'); mkdirSync(tmp, { recursive: true });
  const CH = 16 << 20;
  for (const [p, rel0] of files) {
    const rel = rel0 || path.basename(p);
    const hash = createHash('sha256').update(readFileSync(p)).digest('hex').toUpperCase();
    const dest = `${remoteDir}/${rel}`.replace(/\\/g, '/');
    const have = ps(host, `if (Test-Path '${dest}') { (Get-FileHash '${dest}' -Algorithm SHA256).Hash }`, { check: false }).stdout.trim();
    if (have === hash) { console.log(`ok (already) ${rel}`); continue; }
    const size = statSync(p).size; const n = Math.max(1, Math.ceil(size / CH));
    const rdir = `${remoteDir}/.push/${rel.replace(/[\\/]/g, '__')}`;
    ps(host, `New-Item -ItemType Directory -Force '${rdir}' | Out-Null`);
    const fd = openSync(p, 'r');
    for (let i = 0; i < n; i++) {
      const len = Math.min(CH, size - i * CH); const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, i * CH);
      const want = createHash('sha256').update(buf).digest('hex').toUpperCase();
      const part = `${rdir}/${String(i).padStart(4, '0')}.part`;
      const got = ps(host, `if (Test-Path '${part}') { (Get-FileHash '${part}' -Algorithm SHA256).Hash }`, { check: false }).stdout.trim();
      if (got === want) continue;
      const lp = path.join(tmp, 'piece'); writeFileSync(lp, buf);
      // Verify AFTER upload too: a transfer cut by the kiosk's Wi-Fi once left a bad piece that only the final
      // sha256 caught (2026-11-10).
      for (let a = 1; ; a++) {
        scpWithRetry(lp, `${HOSTS[host].ssh}:${part}`, 6);
        const now = ps(host, `(Get-FileHash '${part}' -Algorithm SHA256).Hash`, { check: false }).stdout.trim();
        if (now === want) break;
        if (a >= 4) throw new Error(`[${host}] ${rel} piece ${i}: still bad after ${a} uploads`);
      }
    }
    closeSync(fd);
    const r = ps(host, `
      $dest = '${dest}'; New-Item -ItemType Directory -Force (Split-Path $dest) | Out-Null
      $out = [IO.File]::Create($dest)
      foreach ($f in (Get-ChildItem '${rdir}' -Filter *.part | Sort-Object Name)) { $b = [IO.File]::ReadAllBytes($f.FullName); $out.Write($b, 0, $b.Length) }
      $out.Close(); $h = (Get-FileHash $dest -Algorithm SHA256).Hash
      if ($h -eq '${hash}') { Remove-Item -Recurse -Force '${rdir}' }
      $h`);
    const got = r.stdout.trim().split(/\r?\n/).pop();
    if (got !== hash) throw new Error(`[${host}] ${rel}: sha256 ${got} != ${hash}`);
    console.log(`ok ${rel} (${(size / 1048576).toFixed(1)} MB, ${n} piece${n > 1 ? 's' : ''}, sha256 checked)`);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const pick = (s, dflt) => (s ? s.split(',') : dflt).map((x) => { if (!HOSTS[x]) throw new Error(`unknown host ${x}`); return x; });

try {
  switch (cmd) {
    case 'sync': sync(pick(rest[0], Object.keys(HOSTS))); break;
    case 'status':
      for (const host of Object.keys(HOSTS)) {
        const r = ps(host, `& '${HOSTS[host].repo}\\deploy\\dev-hosts\\status.ps1'`, { check: false });
        console.log(`== ${host}\n${(r.stdout || r.stderr).trim()}`);
      }
      break;
    case 'api': {
      const verb = { start: 'start', stop: 'stop', restart: 'restart-api', status: 'status' }[rest[0] || 'status'];
      ps('vf', `& 'D:\\SafeWatchData\\run\\dev-stack.ps1' ${verb} api`, { inherit: true });
      break;
    }
    case 'dash':
      ps('gk', `& '${HOSTS.gk.repo}\\deploy\\dev-hosts\\gk-dash.ps1' ${rest[0] || 'status'} ${rest[1] || 'all'}`, { inherit: true });
      break;
    case 'test': {
      sync(['vf', 'gk']);
      const args = rest.map((a) => `'${a.replace(/'/g, "''")}'`).join(',');
      // Splat from a variable: `& script @(...)` would pass the whole array as ONE argument.
      const r = ps('gk', `$a = @(${args}); & '${HOSTS.gk.repo}\\deploy\\dev-hosts\\gk-test.ps1' @a`, { check: false, inherit: true });
      const shots = path.join(root, 'design/screenshots/e2e');
      mkdirSync(shots, { recursive: true });
      run('scp', ['-q', '-r', '-o', 'BatchMode=yes', `${HOSTS.gk.ssh}:E:/SafeWatch/dev/design/screenshots/e2e/.`, shots], { check: false });
      console.log(`screenshots copied to ${shots} (read them: TRACK-RULES §3)`);
      process.exitCode = r.status;
      break;
    }
    case 'pytest': {
      sync(['kiosk']);
      const args = rest.join(' ');
      const r = ps('kiosk', `& '${HOSTS.kiosk.repo}\\deploy\\dev-hosts\\kiosk-pytest.ps1' ${args}`, { check: false, inherit: true });
      process.exitCode = r.status;
      break;
    }
    case 'worker':
      ps('kiosk', `& '${HOSTS.kiosk.repo}\\deploy\\dev-hosts\\kiosk-worker.ps1' ${rest[0] || 'status'}`, { inherit: true });
      break;
    case 'release':   // PRODUCTION (P2): node tools/dev-hosts.mjs release <vf|gk|vf,gk> --yes-production
      release(pick(rest[0]), rest.includes('--yes-production'));
      break;
    case 'push': {
      const [host, local, remoteDir] = rest;
      push(pick(host)[0], path.resolve(local), remoteDir);
      break;
    }
    case 'on': {
      const host = pick(rest[0])[0];
      const i = rest.indexOf('--');
      const r = ps(host, `Set-Location '${HOSTS[host].repo}'; ${rest.slice(i + 1).join(' ')}`, { check: false, inherit: true });
      process.exitCode = r.status;
      break;
    }
    default:
      console.log(run('node', ['-e', "console.log(require('fs').readFileSync(process.argv[1],'utf8').split('\\n').filter(l=>l.startsWith('//')).slice(0,15).join('\\n'))", fileURLToPath(import.meta.url)]).stdout);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
