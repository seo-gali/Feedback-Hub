import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const envDir = resolve(import.meta.dirname, '../..');
const headers = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };

function contentPolicy(mode: string) {
  const api = new URL(loadEnv(mode, envDir, 'VITE_').VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
  return `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' ${api}; base-uri 'none'; form-action 'none'`;
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build') process.env.VITE_USER_NODE_ENV = '';
  return {
    envDir,
    server: { headers },
    preview: { headers },
    plugins: [react(), {
      name: 'content-policy',
      apply: 'build',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentPolicy(mode) }, injectTo: 'head-prepend' }]
    }],
    optimizeDeps: {
      esbuildOptions: {
        plugins: process.platform === 'win32' ? [{
          name: 'windows-dependency-reader',
          setup(build) {
            build.onLoad({
              filter: /[\\/]node_modules[\\/](react|react-dom|scheduler|rrweb-snapshot)[\\/].*\.js$/,
              namespace: 'file'
            }, async ({ path }) => ({ contents: await readFile(path), loader: 'js' }));
          }
        }] : []
      }
    }
  };
});
