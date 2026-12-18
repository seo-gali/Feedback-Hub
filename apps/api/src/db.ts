import type { Pool, PoolClient } from 'pg';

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

export async function transaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
