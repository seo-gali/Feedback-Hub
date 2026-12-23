import { maskSnapshotText, type StaticNode } from '@feedback-hub/contracts';

export function secretRedactor(env: Readonly<Record<string, string | undefined>>) {
  const values = Object.entries(env).filter(([name]) => ['FEEDBACK_PROXY_SECRET', 'ADMIN_PW', 'DATABASE_URL', 'MAINTENANCE_DATABASE_URL', 'POSTGRES_PASSWORD'].includes(name) || name.startsWith('FEEDBACK_INTEGRATION_SECRET_'))
    .map(([, value]) => value).filter((value): value is string => Boolean(value));
  for (const name of ['DATABASE_URL', 'MAINTENANCE_DATABASE_URL']) {
    if (env[name]) { try { const password = decodeURIComponent(new URL(env[name]).password); if (password) values.push(password); } catch {} }
  }
  const weak = values.some((value) => value.length < 8);
  const forms = [...new Set(values.filter((value) => value.length >= 8).flatMap((value) => [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value), Buffer.from(value).toString('base64')]))].sort((a, b) => b.length - a.length);
  const known = (value: string) => {
    let result = value;
    for (const form of forms) result = result.replaceAll(form, '[비밀값 제외]');
    return result;
  };
  const text = (value: string) => {
    return maskSnapshotText(known(value))
      .replace(/(?:[A-Za-z]:[\\/]|\/(?:Users|home|etc|var|opt|private|mnt)\/)[^\s<>"']+/g, '[내부 경로 제외]')
      .replace(/\b(https?:\/\/[^\s?#<>"']+)[?#][^\s<>"']*/g, '$1');
  };
  const snapshot = (node: StaticNode): StaticNode => ({ ...node,
    ...(node.textContent === undefined ? {} : { textContent: text(node.textContent) }),
    ...(node.attributes?.style && text(node.attributes.style) !== node.attributes.style ? { attributes: {} } : {}),
    ...(node.childNodes ? { childNodes: node.childNodes.map(snapshot) } : {})
  });
  return { text, known, snapshot, weak, contains: (bytes: Buffer) => forms.some((form) => bytes.includes(Buffer.from(form))) };
}
