const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const { seed } = require('./initDb');

const DATABASE_DIR = path.resolve(__dirname, '../../../database');
const SKIP_FILES = new Set(['04_migrate_from_live.sql']);

function splitSqlBatches(sqlText) {
  return String(sqlText || '')
    .split(/^\s*GO\s*;?\s*$/gim)
    .map((b) => b.trim())
    .filter((batch) => {
      if (!batch) return false;
      const stripped = batch
        .replace(/--.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .trim();
      if (!stripped) return false;
      if (/^(USE\s+\[?[^\];\s]+\]?\s*;?)$/i.test(stripped)) return false;
      if (/\bCREATE\s+DATABASE\b/i.test(stripped)) return false;
      if (/^(SET\s+(ANSI_NULLS|QUOTED_IDENTIFIER)\s+(ON|OFF)\s*;?\s*)+$/i.test(stripped)) return false;
      return true;
    });
}

async function applySqlFile(filePath, fileName) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const checksum = crypto.createHash('sha256').update(raw).digest('hex');

  const existing = await db.query(`SELECT Checksum FROM dbo.SchemaMigrations WHERE FileName = @f`, { f: fileName });
  if (existing.recordset[0]?.Checksum === checksum) {
    return false;
  }

  const batches = splitSqlBatches(raw);
  for (const batch of batches) {
    await db.query(batch);
  }

  await db.query(
    `IF EXISTS (SELECT 1 FROM dbo.SchemaMigrations WHERE FileName = @f)
       UPDATE dbo.SchemaMigrations SET Checksum = @c, AppliedAt = SYSDATETIME() WHERE FileName = @f
     ELSE
       INSERT INTO dbo.SchemaMigrations (FileName, Checksum) VALUES (@f, @c)`,
    { f: fileName, c: checksum }
  );
  return true;
}

/**
 * Tự động chạy schema/migration (*.sql trong /database) và seed dữ liệu khởi tạo nếu CSDL còn trống.
 * Đảm bảo mọi lần chỉnh sửa/nâng cấp schema qua Git đều tự đồng bộ lên Cloud SQL Server an toàn.
 */
async function ensureDatabaseReady() {
  await db.query(`
    IF OBJECT_ID(N'dbo.SchemaMigrations', N'U') IS NULL
    CREATE TABLE dbo.SchemaMigrations (
      FileName NVARCHAR(150) PRIMARY KEY,
      Checksum CHAR(64) NOT NULL,
      AppliedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
    );
  `);

  if (fs.existsSync(DATABASE_DIR)) {
    const sqlFiles = fs
      .readdirSync(DATABASE_DIR)
      .filter((f) => f.toLowerCase().endsWith('.sql') && !SKIP_FILES.has(f))
      .sort();

    for (const fileName of sqlFiles) {
      const applied = await applySqlFile(path.join(DATABASE_DIR, fileName), fileName);
      if (applied) {
        console.log(`[AutoMigrate] Đã áp dụng script SQL: ${fileName}`);
      }
    }
  }

  const userCountRes = await db.query(`SELECT COUNT(*) AS Cnt FROM dbo.Users`);
  if ((userCountRes.recordset[0]?.Cnt || 0) === 0) {
    console.log('[AutoMigrate] Bảng Users đang trống -> tự động khởi tạo dữ liệu mẫu QNU...');
    await seed();
    await db.query(`
      UPDATE s
      SET DepartmentId = d.DepartmentId
      FROM dbo.StaffRegistry s
      JOIN dbo.Departments d
        ON (s.StaffCode IN ('QNU-CV003', 'QNU-LD002') AND d.Code = 'KCNTT')
        OR (s.StaffCode = 'QNU-CV004' AND d.Code = 'PDT')
      WHERE s.DepartmentId IS NULL
    `);
  }
}

async function bootstrapWithRetry(maxAttempts = 4) {
  for (let i = 1; i <= maxAttempts; i++) {
    try {
      await ensureDatabaseReady();
      return true;
    } catch (err) {
      console.error(`[AutoMigrate] Lần thử ${i}/${maxAttempts} thất bại:`, err.message);
      if (i === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 3000 * i));
    }
  }
  return false;
}

if (require.main === module) {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
  bootstrapWithRetry(1)
    .then(() => {
      console.log('[AutoMigrate] Hoàn tất đồng bộ CSDL.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[AutoMigrate] Thất bại:', err);
      process.exit(1);
    });
}

module.exports = { ensureDatabaseReady, bootstrapWithRetry };
