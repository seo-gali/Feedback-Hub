import { createHash, randomUUID } from 'node:crypto';
import { mkdir, lstat, open, unlink } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { transaction } from './db.js';
import { HttpError } from './http.js';
import { assertProjectStorage } from './storage-quota.js';

export const tooLarge = () => new HttpError(413, 'TOO_LARGE', '파일 수·전체 크기 한도를 초과했습니다.');

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const assetColumns = 'id,original_filename,content_type,size_bytes::int,sha256,kind,visibility,created_at';
export const fileExtensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/json': 'json', 'text/html': 'html', 'text/plain': 'txt' };
export const isImage = (contentType: string) => contentType.startsWith('image/');
export const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function privateStorageRoot(env: Readonly<Record<string, string | undefined>>) {
  const directory = resolve(workspace, env.PRIVATE_STORAGE_DIR ?? '.local/storage');
  if (relative(workspace, directory).split(sep)[0] !== '.local' || directory === resolve(workspace, '.local')) throw new Error('PRIVATE_STORAGE_DIR은 프로젝트 .local 아래의 비공개 디렉터리여야 합니다.');
  return directory;
}

async function storagePath(root: string, key: string, create = false) {
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(key)) throw new HttpError(409, 'ASSET_INTEGRITY', '파일 경로 검증에 실패했습니다.');
  const target = resolve(root, key), local = relative(workspace, target);
  if (!target.startsWith(`${root}${sep}`) || local.split(sep)[0] !== '.local') throw new HttpError(409, 'ASSET_INTEGRITY', '파일 경로 검증에 실패했습니다.');
  const directories = relative(workspace, resolve(target, '..')).split(sep);
  let directory = workspace;
  for (const component of directories) {
    directory = resolve(directory, component);
    if (create) await mkdir(directory, { recursive: false }).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
    const stat = await lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new HttpError(409, 'ASSET_INTEGRITY', '파일 디렉터리 검증에 실패했습니다.');
  }
  return target;
}

export async function readStoredAsset(root: string, asset: { object_key: string; sha256: string; size_bytes: string | number }) {
  const path = await storagePath(root, asset.object_key);
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== Number(asset.size_bytes)) throw new HttpError(409, 'ASSET_INTEGRITY', '파일 크기 검증에 실패했습니다.');
  const file = await open(path, 'r');
  try {
    const opened = await file.stat();
    if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size) throw new HttpError(409, 'ASSET_INTEGRITY', '파일 변경을 확인했습니다.');
    const bytes = await file.readFile();
    if (sha256(bytes) !== asset.sha256) throw new HttpError(409, 'ASSET_INTEGRITY', '파일 해시 검증에 실패했습니다.');
    return bytes;
  } finally { await file.close(); }
}

export async function saveAsset(client: PoolClient, root: string, createdFiles: string[], feedbackId: string, userId: string, bytes: Buffer,
  filename: string, contentType: string, maxProjectBytes: number, kind = 'attachment', visibility = 'public') {
  const digest = sha256(bytes);
  const existing = await client.query(`SELECT ${assetColumns},object_key FROM feedback_assets WHERE feedback_id=$1 AND sha256=$2 AND content_type=$3 AND kind=$4 AND visibility=$5 LIMIT 1`, [feedbackId, digest, contentType, kind, visibility]);
  if (existing.rows[0]) { await readStoredAsset(root, existing.rows[0]); return { asset: existing.rows[0], created: false }; }
  const projectId = (await client.query('SELECT project_id FROM feedback WHERE id=$1', [feedbackId])).rows[0].project_id;
  await assertProjectStorage(client, projectId, bytes.length, maxProjectBytes);
  const quota = await client.query('SELECT count(*)::int AS count,coalesce(sum(size_bytes),0)::bigint AS bytes FROM feedback_assets WHERE feedback_id=$1', [feedbackId]);
  if (quota.rows[0].count >= 10 || Number(quota.rows[0].bytes) + bytes.length > 30 * 1024 * 1024) throw tooLarge();
  const id = randomUUID(), key = `${feedbackId}/${id}`, path = await storagePath(root, key, true);
  const file = await open(path, 'wx', 0o600);
  createdFiles.push(path);
  try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
  const { rows } = await client.query(`INSERT INTO feedback_assets(id,feedback_id,uploaded_by,object_key,original_filename,content_type,size_bytes,sha256,kind,visibility)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${assetColumns},object_key`, [id, feedbackId, userId, key, filename, contentType, bytes.length, digest, kind, visibility]);
  return { asset: rows[0], created: true };
}

export async function storingFiles<T>(pool: Pool, run: (client: PoolClient, createdFiles: string[]) => Promise<T>): Promise<T> {
  const files: string[] = [];
  let readyToCommit = false;
  try {
    return await transaction(pool, async (client) => {
      const result = await run(client, files);
      readyToCommit = true;
      return result;
    });
  } catch (error) {
    if (readyToCommit && files.length) console.error('Private files preserved: commit outcome unconfirmed');
    else for (const path of files) await unlink(path).catch(() => { console.error('New private file cleanup failed'); });
    throw error;
  }
}

export async function feedbackImage(client: PoolClient, root: string, feedbackId: string, assetId: string, publicOnly = false) {
  const { rows } = await client.query('SELECT * FROM feedback_assets WHERE id=$1 AND feedback_id=$2', [assetId, feedbackId]);
  const asset = rows[0];
  if (!asset || !isImage(asset.content_type) || (publicOnly && asset.visibility !== 'public')) return null;
  await readStoredAsset(root, asset);
  return asset as { object_key: string };
}
