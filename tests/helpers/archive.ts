import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
export async function readArchive(bytes: Buffer) {
  const directory = resolve(process.env.HUB_TEST_TEMP ?? '.local', `zip-check-${randomUUID()}`);
  await mkdir(directory, { recursive: false });
  const path = resolve(directory, 'test.zip'); await writeFile(path, bytes, { flag: 'wx' });
  const result = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', resolve('tests/fixtures/read-zip.ps1'), '-ArchivePath', path], { encoding: 'utf8', windowsHide: true, maxBuffer: 60 * 1024 * 1024 });
  assert.equal(sha256(bytes), sha256(await readFile(path)));
  const entries = JSON.parse(result) as { path: string; bytes: string }[];
  return new Map(entries.map((entry) => [entry.path, Buffer.from(entry.bytes, 'base64')]));
}
