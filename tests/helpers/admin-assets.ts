import { readFile, readdir } from 'node:fs/promises';

export async function readAdminAssets() {
  const assets = new Map<string, { bytes: Buffer; type: string }>();
  assets.set('/admin', { bytes: await readFile('apps/admin/dist/index.html'), type: 'text/html; charset=utf-8' });
  for (const name of await readdir('apps/admin/dist/assets')) {
    if (!/^[a-zA-Z0-9_.-]+\.(?:js|css)$/.test(name)) continue;
    assets.set(`/assets/${name}`, { bytes: await readFile(`apps/admin/dist/assets/${name}`), type: name.endsWith('.css') ? 'text/css' : 'application/javascript' });
  }
  return assets;
}
