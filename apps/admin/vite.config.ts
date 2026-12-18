import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({ envDir: resolve(import.meta.dirname, '../..'), plugins: [react()] });
