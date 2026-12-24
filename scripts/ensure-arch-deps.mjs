import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// macOS 로컬 개발 환경에서만 동작 (GitHub Actions / Windows / Linux는 즉시 통과)
if (process.platform !== 'darwin' || process.env.CI || process.env.GUGUDAN_ENSURING_DEPS === '1') {
  process.exit(0);
}

const root = process.cwd();
const nm = path.join(root, 'node_modules');

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

if (!fs.existsSync(path.join(nm, 'vite', 'package.json'))) {
  console.log('[ensure-arch-deps] node_modules 기본 설치 중...');
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, GUGUDAN_ENSURING_DEPS: '1' },
  });
}

const targets = [
  {
    base: 'rollup',
    items: [
      { pkg: '@rollup/rollup-darwin-arm64', bin: 'rollup.darwin-arm64.node' },
      { pkg: '@rollup/rollup-darwin-x64', bin: 'rollup.darwin-x64.node' },
    ],
  },
  {
    base: 'esbuild',
    items: [
      { pkg: '@esbuild/darwin-arm64', bin: 'bin/esbuild' },
      { pkg: '@esbuild/darwin-x64', bin: 'bin/esbuild' },
    ],
  },
];

for (const { base, items } of targets) {
  const basePkg = readJson(path.join(nm, base, 'package.json'));
  if (!basePkg?.version) continue;
  const ver = basePkg.version;

  for (const { pkg, bin } of items) {
    const dest = path.join(nm, ...pkg.split('/'));
    const cur = readJson(path.join(dest, 'package.json'));
    if (cur?.version === ver && fs.existsSync(path.join(dest, bin))) continue;

    console.log(`[ensure-arch-deps] ${pkg}@${ver} 자동 설치 중...`);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gugudan-arch-'));
    try {
      execFileSync('npm', ['pack', `${pkg}@${ver}`, '--silent'], {
        cwd: tmp,
        stdio: 'ignore',
      });
      const tgz = fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'));
      if (!tgz) throw new Error(`tarball not found: ${pkg}@${ver}`);
      fs.rmSync(dest, { recursive: true, force: true });
      fs.mkdirSync(dest, { recursive: true });
      execFileSync('tar', ['-xzf', path.join(tmp, tgz), '-C', dest, '--strip-components=1']);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}
