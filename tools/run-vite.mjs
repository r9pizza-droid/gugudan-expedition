import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const mac = process.platform === 'darwin';
const command = mac ? 'python3' : process.execPath;
const parameters = mac
  ? [resolve('local_web_build.py'), '--dev', ...args]
  : [resolve('node_modules/vite/bin/vite.js'), ...args];

const child = spawn(command, parameters, { stdio: 'inherit' });
child.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 0 : 1);
});
