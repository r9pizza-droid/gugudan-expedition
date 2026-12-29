import { spawn } from 'node:child_process';
import { readdirSync, unlinkSync } from 'node:fs';
import net from 'node:net';
import { join, resolve } from 'node:path';

function cleanDSStore(dir) {
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) cleanDSStore(fullPath);
      else if (entry.name === '.DS_Store') unlinkSync(fullPath);
    }
  } catch {
    // Ignore missing dist directory before first build.
  }
}

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolvePromise) => {
    const socket = net.createConnection({ port, host });
    socket.once('connect', () => {
      socket.destroy();
      resolvePromise(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolvePromise(false);
    });
  });
}

async function waitForPort(port, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

let apiServer = null;
if (!(await isPortOpen(8765))) {
  cleanDSStore(resolve('dist'));
  apiServer = spawn('python3', [resolve('server.py')], {
    stdio: 'inherit',
    env: { ...process.env, GUGUDAN_NO_BROWSER: '1' },
  });
  await waitForPort(8765);
}

const args = process.argv.slice(2);
const mac = process.platform === 'darwin';
const command = mac ? 'python3' : process.execPath;
const parameters = mac
  ? [resolve('local_web_build.py'), '--dev', ...args]
  : [resolve('node_modules/vite/bin/vite.js'), ...args];

const child = spawn(command, parameters, { stdio: 'inherit' });
const cleanup = () => {
  if (apiServer && !apiServer.killed) apiServer.kill('SIGTERM');
};
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

child.on('error', error => {
  console.error(error.message);
  cleanup();
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  cleanup();
  process.exitCode = code ?? (signal === 'SIGINT' ? 0 : 1);
});
