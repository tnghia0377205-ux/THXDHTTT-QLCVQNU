const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { translateSqlToPostgres, restoreRowCase } = require('../src/config/postgresCompat');

function run() {
  // 1. Check PostgreSQL schema file exists & basic syntax sanity
  const pgSchemaPath = path.resolve(__dirname, '../../database/postgres/00_schema_pg.sql');
  const pgSql = fs.readFileSync(pgSchemaPath, 'utf8');
  assert(pgSql.includes('CREATE TABLE IF NOT EXISTS Users'), 'Missing Users table');
  assert(pgSql.includes('CREATE TABLE IF NOT EXISTS Departments'), 'Missing Departments table');
  assert(pgSql.includes('CREATE TABLE IF NOT EXISTS EmailLogs'), 'Missing EmailLogs table');
  assert(pgSql.includes('BEFORE UPDATE OR DELETE ON AuditLogs'), 'Missing immutable AuditLogs trigger');

  // 2. Test TOP 1 + WITH (UPDLOCK, HOLDLOCK) -> LIMIT 1 FOR UPDATE
  const q1 = translateSqlToPostgres(
    `SELECT TOP 1 EntryHash FROM dbo.AuditLogs WITH (UPDLOCK, HOLDLOCK) ORDER BY AuditLogId DESC`,
    {}
  );
  assert(!/\bdbo\./i.test(q1.sql));
  assert(!/\bTOP\b/i.test(q1.sql));
  assert(q1.sql.includes('LIMIT 1 FOR UPDATE'), `Got: ${q1.sql}`);

  // 3. Test OUTPUT INSERTED.* -> RETURNING * + BOOLEAN coercion
  const q2 = translateSqlToPostgres(
    `INSERT INTO dbo.Departments (Code, Name, UnitType, ParentId, HeadUserId, IsCentralDocHub, RoleDescription)
     OUTPUT INSERTED.*
     VALUES (@code, @name, @unitType, @parentId, @headUserId, @hub, @desc)`,
    { code: 'TEST', name: 'Test', unitType: 'Phòng ban', parentId: null, headUserId: null, hub: 1, desc: null }
  );
  assert(q2.sql.includes('RETURNING *'), `Got: ${q2.sql}`);
  assert(q2.sql.includes('NULL'), 'Null params should emit literal NULL for type safety');
  assert(q2.values.includes(true), `Expected coerced boolean true, got: ${JSON.stringify(q2.values)}`);

  // 4. Test nested AVG(CAST(DATEDIFF(HOUR, ...) AS FLOAT))
  const q3 = translateSqlToPostgres(
    `SELECT AVG(CAST(DATEDIFF(HOUR, CreatedAt, CompletedAt) AS FLOAT)) AS AvgHours FROM dbo.DocumentProcessing WHERE CompletedAt IS NOT NULL AND (@isSpec = 0 OR AssignedToUserId = @uid)`,
    { isSpec: 0, uid: 1 }
  );
  assert(q3.sql.includes('DOUBLE PRECISION'), `Got: ${q3.sql}`);
  assert(q3.sql.includes('EXTRACT(EPOCH FROM'), `Got: ${q3.sql}`);

  // 5. Test pagination OFFSET ... FETCH NEXT + YEAR + LIKE -> ILIKE
  const q4 = translateSqlToPostgres(
    `SELECT d.* FROM dbo.Documents d WHERE d.IsDeleted = 0 AND (@year IS NULL OR YEAR(COALESCE(d.IssueDate, d.CreatedAt)) = @year) AND (@search IS NULL OR d.Title LIKE @search) ORDER BY d.DocumentId DESC OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY`,
    { year: null, search: '%qnu%', offset: 0, pageSize: 15 }
  );
  assert(q4.sql.includes('d.IsDeleted = FALSE'), `Got: ${q4.sql}`);
  assert(q4.sql.includes('(NULL IS NULL'), `Got: ${q4.sql}`);
  assert(q4.sql.includes('ILIKE'), `Got: ${q4.sql}`);
  assert(q4.sql.includes('LIMIT $2 OFFSET $3'), `Got: ${q4.sql}`);
  assert.deepStrictEqual(q4.values, ['%qnu%', 15, 0]);
  assert(q4.sql.includes('EXTRACT(YEAR FROM'), `Got: ${q4.sql}`);

  // 6. Test UPDATE OUTPUT INSERTED
  const q5 = translateSqlToPostgres(
    `UPDATE dbo.DocumentSequences WITH (UPDLOCK, ROWLOCK) SET LastValue = LastValue + 1, UpdatedAt = SYSDATETIME() OUTPUT INSERTED.LastValue, INSERTED.Prefix WHERE SequenceKey = @k`,
    { k: 'OUTGOING_2026' }
  );
  assert(q5.sql.includes('RETURNING LastValue, Prefix'), `Got: ${q5.sql}`);
  assert(!/WITH\s*\(/i.test(q5.sql));

  // 7. Test row casing restorer + alias override
  const restored = restoreRowCase(
    { userid: 1, full_name: 'x', iscentraldochub: true, avghours: 4.5, createdat: new Date('2026-12-06T00:00:00Z') },
    q3.aliasMap
  );
  assert.strictEqual(restored.UserId, 1);
  assert.strictEqual(restored.IsCentralDocHub, true);
  assert.strictEqual(restored.AvgHours, 4.5);
  assert.strictEqual(restored.CreatedAt, '2026-12-06T00:00:00.000Z');

  // 8. Test DATEADD
  const q6 = translateSqlToPostgres(
    `SELECT * FROM dbo.UserSessions WHERE ExpiresAt > DATEADD(DAY, -7, CAST(GETDATE() AS DATE))`,
    {}
  );
  assert(q6.sql.includes("INTERVAL '1 day'"), `Got: ${q6.sql}`);
  assert(q6.sql.includes('NOW()'), `Got: ${q6.sql}`);

  console.log('ALL PostgreSQL compatibility & schema tests PASSED!');
}

run();
