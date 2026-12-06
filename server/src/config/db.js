const path = require('path');
const { spawn } = require('child_process');
const readline = require('readline');
const mssql = require('mssql');
const { Pool: PgPool, types: pgTypes } = require('pg');
const { translateSqlToPostgres, restoreRowCase } = require('./postgresCompat');

// Trả BIGINT (COUNT/SUM) và DATE về đúng kiểu JS tương thích SQL Server
pgTypes.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10)));
pgTypes.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val)));
pgTypes.setTypeParser(1082, (val) => val);

const DB_CLIENT =
  process.env.DATABASE_URL || (process.env.DB_CLIENT || '').toLowerCase() === 'postgres'
    ? 'postgres'
    : 'mssql';

const RAW_AUTH_MODE = (process.env.DB_AUTH_MODE || 'windows').toLowerCase();
const AUTH_MODE =
  DB_CLIENT === 'postgres'
    ? 'postgres'
    : RAW_AUTH_MODE === 'windows' && process.platform !== 'win32'
    ? 'sql'
    : RAW_AUTH_MODE;

const DB_SERVER = process.env.DB_SERVER || 'localhost';
const DB_NAME = process.env.DB_NAME || 'CongVanSoQNU';
const DB_PORT = Number(process.env.DB_PORT || (DB_CLIENT === 'postgres' ? 5432 : 1433));
const DB_ENCRYPT =
  process.env.DB_ENCRYPT !== undefined
    ? String(process.env.DB_ENCRYPT).toLowerCase() === 'true'
    : DB_SERVER.toLowerCase().includes('.database.windows.net');
const DB_TRUST_CERT =
  process.env.DB_TRUST_CERT !== undefined
    ? String(process.env.DB_TRUST_CERT).toLowerCase() === 'true'
    : !DB_SERVER.toLowerCase().includes('.database.windows.net');

let pgPool = null;
function getPgPool() {
  if (!pgPool) {
    const connStr = process.env.DATABASE_URL;
    const isLocalHost =
      (connStr && /localhost|127\.0\.0\.1/.test(connStr)) ||
      (!connStr && (DB_SERVER === 'localhost' || DB_SERVER === '127.0.0.1'));
    const useSsl =
      process.env.DB_SSL !== undefined
        ? String(process.env.DB_SSL).toLowerCase() === 'true'
        : !isLocalHost;

    pgPool = connStr
      ? new PgPool({
          connectionString: connStr,
          ssl: useSsl ? { rejectUnauthorized: false } : false,
          max: 15,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 20000,
        })
      : new PgPool({
          host: DB_SERVER,
          port: DB_PORT,
          database: DB_NAME,
          user: process.env.DB_USER,
          password: process.env.DB_PASSWORD,
          ssl: useSsl ? { rejectUnauthorized: false } : false,
          max: 15,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 20000,
        });
  }
  return pgPool;
}

let mssqlPoolPromise = null;

function getMssqlPool() {
  if (!mssqlPoolPromise) {
    const config = process.env.DB_CONNECTION_STRING
      ? process.env.DB_CONNECTION_STRING
      : {
          server: DB_SERVER,
          port: DB_PORT,
          database: DB_NAME,
          user: process.env.DB_USER,
          password: process.env.DB_PASSWORD,
          connectionTimeout: 30000,
          requestTimeout: 30000,
          pool: { max: 15, min: 1, idleTimeoutMillis: 30000 },
          options: {
            encrypt: DB_ENCRYPT,
            trustServerCertificate: DB_TRUST_CERT,
          },
        };
    mssqlPoolPromise = new mssql.ConnectionPool(config).connect().catch((err) => {
      mssqlPoolPromise = null;
      throw err;
    });
  }
  return mssqlPoolPromise;
}

class PowerShellSqlClient {
  constructor(connectionString) {
    this.connectionString = connectionString;
    this.proc = null;
    this.pending = new Map();
    this.queue = Promise.resolve();
    this.seq = 0;
  }

  _ensureStarted() {
    if (this.proc && !this.proc.killed) return;
    const workerPath = path.join(__dirname, 'sqlWorker.ps1');
    this.proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', workerPath, '-ConnectionString', this.connectionString],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
    );

    const rl = readline.createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      try {
        const msg = JSON.parse(line);
        const handler = this.pending.get(msg.id);
        if (handler) {
          this.pending.delete(msg.id);
          if (msg.ok) handler.resolve(msg);
          else handler.reject(new Error(msg.error || 'SQL execution error'));
        }
      } catch (err) {
        console.error('SQL worker parse error:', err.message, line);
      }
    });

    this.proc.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8').trim();
      if (text) console.error('[SQL Worker stderr]:', text);
    });

    this.proc.on('exit', (code) => {
      for (const [, handler] of this.pending.entries()) {
        handler.reject(new Error(`SQL worker exited with code ${code}`));
      }
      this.pending.clear();
      this.proc = null;
    });
  }

  _send(op, sqlText = '', params = {}) {
    return new Promise((resolve, reject) => {
      this._ensureStarted();
      const id = String(++this.seq);
      this.pending.set(id, { resolve, reject });
      const payload = JSON.stringify({ id, op, sql: sqlText, params }) + '\n';
      this.proc.stdin.write(payload, 'utf8');
    });
  }

  runExclusive(fn) {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  query(sqlText, params = {}) {
    return this.runExclusive(() => this._send('query', sqlText, params));
  }

  async transaction(fn) {
    return this.runExclusive(async () => {
      await this._send('begin');
      try {
        const txCtx = {
          query: (sqlText, params = {}) => this._send('query', sqlText, params),
        };
        const result = await fn(txCtx);
        await this._send('commit');
        return result;
      } catch (err) {
        try {
          await this._send('rollback');
        } catch (_) {}
        throw err;
      }
    });
  }
}

const windowsConnStr = `Server=${DB_SERVER};Database=${DB_NAME};Integrated Security=True;TrustServerCertificate=True;MultipleActiveResultSets=True;`;
const winClient = DB_CLIENT === 'mssql' && AUTH_MODE === 'windows' ? new PowerShellSqlClient(windowsConnStr) : null;

function bindMssqlParams(request, params = {}) {
  for (const [key, val] of Object.entries(params || {})) {
    const cleanKey = key.replace(/^@/, '');
    request.input(cleanKey, val === undefined ? null : val);
  }
  return request;
}

async function execPgQuery(clientOrPool, sqlText, params = {}) {
  const { sql, values, aliasMap } = translateSqlToPostgres(sqlText, params);
  const res = await clientOrPool.query(sql, values);
  return {
    recordset: (res.rows || []).map((r) => restoreRowCase(r, aliasMap)),
    rowsAffected: [res.rowCount || 0],
  };
}

async function query(sqlText, params = {}) {
  if (DB_CLIENT === 'postgres') {
    return execPgQuery(getPgPool(), sqlText, params);
  }
  if (AUTH_MODE === 'windows') {
    return winClient.query(sqlText, params);
  }
  const pool = await getMssqlPool();
  const request = bindMssqlParams(pool.request(), params);
  return request.query(sqlText);
}

async function rawExec(sqlText) {
  if (DB_CLIENT === 'postgres') {
    return getPgPool().query(sqlText);
  }
  return query(sqlText);
}

async function transaction(fn) {
  if (DB_CLIENT === 'postgres') {
    const client = await getPgPool().connect();
    try {
      await client.query('BEGIN');
      const txCtx = {
        query: (sqlText, params = {}) => execPgQuery(client, sqlText, params),
      };
      const result = await fn(txCtx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
      throw err;
    } finally {
      client.release();
    }
  }
  if (AUTH_MODE === 'windows') {
    return winClient.transaction(fn);
  }
  const pool = await getMssqlPool();
  const tx = new mssql.Transaction(pool);
  await tx.begin();
  try {
    const txCtx = {
      query: async (sqlText, params = {}) => {
        const request = bindMssqlParams(new mssql.Request(tx), params);
        return request.query(sqlText);
      },
    };
    const result = await fn(txCtx);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

async function ping() {
  const res = await query(
    DB_CLIENT === 'postgres' ? 'SELECT 1 AS ok, current_database() AS dbName' : 'SELECT 1 AS ok, DB_NAME() AS dbName'
  );
  return res.recordset[0];
}

module.exports = {
  query,
  rawExec,
  transaction,
  ping,
  AUTH_MODE,
  DB_CLIENT,
};
