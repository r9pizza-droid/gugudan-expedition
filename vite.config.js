import { defineConfig } from 'vite';
import { cpSync, mkdirSync, statSync } from 'node:fs';
import { resolve, extname, basename } from 'node:path';

const runtimeDirectories = ['maps', 'checkpoints', 'characters', 'rewards', 'ui', 'sounds', 'signs'];
const runtimeTypes = new Set(['.png', '.wav', '.mp3', '.ogg', '.webp']);
const runtimeJson = new Set(['checkpoint_coordinates.json', 'outfits.json', 'sprite_manifest.json', 'idle_manifest.json', 'uniform_frame_coordinates.json']);
const privatePaths = ['**/gugudan_data*.json', '**/gugudan_auth*.json', '**/gugudan_backup*.json', '**/backups/**', '**/data/**', '**/.env*', '**/.git/**'];

// Sprite manifests and their images use stable relative URLs at runtime.
function copyRuntimeAssets() {
  let outputDirectory;
  return {
    name: 'copy-runtime-assets',
    configResolved(config) {
      outputDirectory = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const destination = resolve(outputDirectory, 'assets');
      mkdirSync(destination, { recursive: true });
      cpSync('pair.html', resolve(outputDirectory, 'pair.html'));
      cpSync('assets/asset_manifest.json', resolve(destination, 'asset_manifest.json'));
      cpSync('assets/sign_layout.json', resolve(destination, 'sign_layout.json'));
      cpSync('assets/fonts/Galmuri-OFL.txt', resolve(destination, 'Galmuri-OFL.txt'));
      for (const directory of runtimeDirectories) {
        cpSync(resolve('assets', directory), resolve(destination, directory), {
          recursive: true,
          filter: source => {
            const name = basename(source).toLowerCase();
            if (name.startsWith('.') || /^(gugudan_(data|auth|backup)|data-location|password|credentials)/.test(name) || ['data', 'backups', 'src', 'vendor'].includes(name)) return false;
            return statSync(source).isDirectory() || runtimeTypes.has(extname(source).toLowerCase()) || runtimeJson.has(name);
          }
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
const localModules = process.env.GUGUDAN_LOCAL_NODE_MODULES;
const proxy = { '/api': apiProxy, '/connect.svg': apiProxy };
export default defineConfig({
  publicDir: 'public-app',
  ...(localModules ? {
    cacheDir: process.env.GUGUDAN_VITE_CACHE_DIR,
    resolve: { alias: { '@supabase/supabase-js': resolve(localModules, '@supabase/supabase-js') } }
  } : {}),
  plugins: [copyRuntimeAssets()],
  server: { host: '127.0.0.1', proxy, fs: {
    deny: privatePaths, ...(localModules ? { allow: [process.cwd(), localModules] } : {})
  } },
  preview: { host: '127.0.0.1', proxy }
});
