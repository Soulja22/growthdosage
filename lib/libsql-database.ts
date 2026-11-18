import type { Client, InValue, ResultSet } from '@libsql/client';
import type { Database, DatabaseResult, Statement } from './database';

function result<T>(rows: ResultSet): DatabaseResult<T> {
  return { results: rows.rows.map(row => ({ ...row })) as T[], meta: { changes: rows.rowsAffected } };
}

export function libsqlDatabase(client: Client): Database {
  class Query implements Statement {
    readonly sql: string;
    readonly args: InValue[];
    constructor(sql: string, args: InValue[] = []) { this.sql = sql; this.args = args; }
    bind(...values: unknown[]) { return new Query(this.sql, values as InValue[]); }
    async all<T>() { return result<T>(await client.execute({ sql: this.sql, args: this.args })); }
    async first<T>() { return (await this.all<T>()).results[0] ?? null; }
    async run() { return this.all<Record<string, unknown>>(); }
  }
  return {
    prepare: sql => new Query(sql),
    async batch(statements) {
      const queries = statements.map(statement => {
        if (!(statement instanceof Query)) throw new Error('Statements must belong to the same database');
        return { sql: statement.sql, args: statement.args };
      });
      // A write transaction preserves revision checks and account/session creation.
      return (await client.batch(queries, 'write')).map(rows => result<Record<string, unknown>>(rows));
    },
  };
}
