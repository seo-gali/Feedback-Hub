import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

export async function dockerConnection(tools, env, fileInfo, requireValue) {
  const pipes = (await readdir('\\\\.\\pipe\\')).filter(p=>/^dockslate_engine_S-[0-9-]+$/.test(p));
  requireValue(pipes.length <= 1, 'BACKUP_ENGINE_AMBIGUOUS');
  if (pipes.length) return {
    cli: resolve(tools.resources[0].path), host: ['--host','npipe:////./pipe/'+pipes[0]]
  };
  const cli = resolve(env.SystemRoot, 'System32/wsl.exe');
  const binary = await fileInfo(cli);
  requireValue(binary.sizeBytes === 274432 && binary.sha256 === '51d92e6e565162f4a84f2c9b34cc320ae24f3d5a2c6141fac4b8d122b05146fc', 'BACKUP_WSL_INTEGRITY');
  const prefix = ['-d','DockSlate','--exec'];
  const result = spawnSync(cli,[...prefix,'sha256sum','/usr/bin/docker'],{env,windowsHide:true,encoding:'utf8',timeout:30000});
  requireValue(result.status === 0, 'BACKUP_ENGINE_ACCESS');
  requireValue(result.stdout.trim() === '5fbf1d65d05315a4e89f561fee89731cec1f95094b86a56fac47e240edbf7bac  /usr/bin/docker', 'BACKUP_WSL_DOCKER_INTEGRITY');
  return {cli,host:[...prefix,'/usr/bin/docker','--host','unix:///var/run/docker.sock'],wsl:true};
}
