import pg from 'pg';
import type { Pool, PoolClient } from 'pg';

export function apiPool(connectionString: string) {
  const pool = new pg.Pool({ connectionString, application_name: 'feedback-hub-api', connectionTimeoutMillis: 5000,
    lock_timeout: 5000, statement_timeout: 15_000, idle_in_transaction_session_timeout: 30_000 });
  pool.on('error', () => console.error('DB_POOL_CONNECTION_LOST'));
  return pool;
}

export async function assertRuntimeDatabaseRole(pool: Pick<Pool, 'query'>) {
  const { rows } = await pool.query(`SELECT current_user AS role,rolsuper AS superuser,
    rolcreatedb AS create_database,rolcreaterole AS create_role,rolreplication AS replication,rolbypassrls AS bypass_rls,
    has_schema_privilege(current_user,'public','CREATE') AS schema_create,
    has_database_privilege(current_user,current_database(),'CREATE') AS database_create,
    EXISTS(SELECT FROM pg_database d WHERE d.datname=current_database() AND pg_has_role(current_user,d.datdba,'MEMBER')) AS database_owner,
    EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind IN ('r','p') AND pg_has_role(current_user,c.relowner,'MEMBER')) AS table_owner,
    EXISTS(SELECT FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER') AND
      (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR r.rolname LIKE 'pg_%')) AS privileged_membership
    FROM pg_roles WHERE rolname=current_user`);
  const role = rows[0];
  if (!role || Object.entries(role).some(([name, value]) => name !== 'role' && value !== false)) {
    throw new Error('API DB 계정은 소유권·관리자 권한이 없는 실행 전용 역할이어야 합니다.');
  }
  return role;
}

export const auditedTransaction = <T>(pool: Pool, actorId: string, run: (client: PoolClient) => Promise<T>) => transaction(pool, async (client) => {
  await client.query("SELECT set_config('feedback_hub.actor_id',$1,true)", [actorId]);
  return run(client);
});

export async function transaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  const disconnected = () => { broken = true; };
  client.on?.('error', disconnected);
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (!broken) {
      try { await client.query('ROLLBACK'); }
      catch { broken = true; }
    }
    throw error;
  } finally {
    client.off?.('error', disconnected);
    client.release(broken);
  }
}
