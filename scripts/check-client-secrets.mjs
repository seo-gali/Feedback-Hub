import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export function matchedSecretNames(contents, secrets) {
  const matches = [];
  for (const [name, value] of Object.entries(secrets)) {
    if (typeof value !== 'string' || value.length < 8) throw new Error('Secret scan input is missing or too short');
    const forms = [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value), Buffer.from(value).toString('base64')];
    if (forms.some((form) => contents.includes(Buffer.from(form)))) matches.push(name);
  }
  return matches;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const env = { ...parseEnv(readFileSync(join(root, '.env'), 'utf8')), ...process.env };
    const names = Object.keys(env).filter((name) => name === 'ADMIN_PW' || name === 'POSTGRES_PASSWORD' ||
      name === 'DATABASE_URL' || name === 'MAINTENANCE_DATABASE_URL' || name.startsWith('FEEDBACK_INTEGRATION_SECRET_'));
    for (const name of ['ADMIN_PW', 'DATABASE_URL', 'FEEDBACK_INTEGRATION_SECRET_BOILEROPS']) {
      if (!names.includes(name)) throw new Error('Required secret is unavailable');
    }
    const secrets = Object.fromEntries(names.map((name) => [name, env[name]]));
    for (const name of ['DATABASE_URL', 'MAINTENANCE_DATABASE_URL']) {
      if (env[name]) {
        const password = decodeURIComponent(new URL(env[name]).password);
        if (password) secrets[name + '_PASSWORD'] = password;
      }
    }
    let files = 0;
    const matched = new Set();
    const affectedTargets = new Set();
    for (const target of ['apps/admin/dist', 'packages/widget/dist']) {
      let targetFiles = 0;
      const walk = (directory) => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
          if (entry.isSymbolicLink()) throw new Error('Artifact links are not allowed');
          const path = join(directory, entry.name);
          if (entry.isDirectory()) walk(path);
          else if (entry.isFile()) {
            files++; targetFiles++;
            const hits = matchedSecretNames(readFileSync(path), secrets);
            for (const name of hits) matched.add(name);
            if (hits.length) affectedTargets.add(target);
          }
        }
      };
      walk(join(root, target));
      if (!targetFiles) throw new Error('Browser build output is empty');
    }
    console.log(JSON.stringify({ passed: matched.size === 0, artifactFiles: files, checkedSecretNames: Object.keys(secrets).sort(),
      matchedSecretNames: [...matched], affectedTargets: [...affectedTargets], valuesPrinted: false }));
    if (matched.size) process.exitCode = 1;
  } catch {
    console.error(JSON.stringify({ passed: false, code: 'CLIENT_SECRET_SCAN_FAILED', valuesPrinted: false }));
    process.exitCode = 1;
  }
}
