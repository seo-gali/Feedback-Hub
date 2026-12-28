import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => {
  if (command === 'build') process.env.VITE_USER_NODE_ENV = '';
  return {
    envDir: resolve(import.meta.dirname, '../..'),
    plugins: [react()],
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
