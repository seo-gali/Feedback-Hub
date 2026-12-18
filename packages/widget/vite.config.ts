import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    lib: {
      entry: resolve(import.meta.dirname, 'src/index.ts'),
      name: 'FeedbackHub',
      formats: ['es', 'iife'],
      fileName: (format) => format === 'iife' ? 'widget.iife.js' : 'widget.es.js'
    },
    outDir: 'dist'
  }
});
