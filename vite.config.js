import { defineConfig } from 'vite';
import { cpSync, mkdirSync } from 'node:fs';
import { resolve, extname } from 'node:path';

const runtimeDirectories = ['maps', 'checkpoints', 'characters', 'rewards', 'ui', 'sounds'];
const runtimeTypes = new Set(['.png', '.json', '.wav', '.mp3', '.ogg', '.webp']);
const privatePaths = ['**/gugudan_data*.json', '**/gugudan_auth*.json', '**/gugudan_backup*.json', '**/backups/**', '**/data/**', '**/.env*', '**/.git/**'];

// Sprite manifests and their images use stable relative URLs at runtime.
function copyRuntimeAssets() {
  return {
    name: 'copy-runtime-assets',
    closeBundle() {
      const destination = resolve('dist/assets');
      mkdirSync(destination, { recursive: true });
      cpSync('assets/asset_manifest.json', resolve(destination, 'asset_manifest.json'));
      cpSync('assets/fonts/Galmuri-OFL.txt', resolve(destination, 'Galmuri-OFL.txt'));
      for (const directory of runtimeDirectories) {
        cpSync(resolve('assets', directory), resolve(destination, directory), {
          recursive: true,
          filter: source => !extname(source) || runtimeTypes.has(extname(source).toLowerCase())
        });
      }
    }
  };
}
const apiProxy = {
  target: 'http://127.0.0.1:8765',
  changeOrigin: true,
  configure(proxy) {
    proxy.on('proxyReq', (outgoing, incoming) => {
      if (incoming.headers.origin === 'http://' + incoming.headers.host) {
        outgoing.setHeader('Origin', 'http://127.0.0.1:8765');
      }
    });
  }
};
const proxy = { '/api': apiProxy, '/connect.svg': apiProxy };
export default defineConfig({
  publicDir: 'public-app',
  plugins: [copyRuntimeAssets()],
  server: { host: '127.0.0.1', proxy, fs: { deny: privatePaths } },
  preview: { host: '127.0.0.1', proxy }
});
