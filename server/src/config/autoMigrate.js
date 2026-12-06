const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const { seed } = require('./initDb');

const DATABASE_DIR = path.resolve(__dirname, '../../../database');
const POSTGRES_DIR = path.resolve(DATABASE_DIR, 'postgres');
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

async function applySqlFile(filePath, fileName, isPostgres) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const checksum = crypto.createHash('sha256').update(raw).digest('hex');

  const existing = await db.query(`SELECT Checksum FROM dbo.SchemaMigrations WHERE FileName = @f`, { f: fileName });
  if (existing.recordset[0]?.Checksum === checksum) {
    return false;
  }

  if (isPostgres) {
    await db.rawExec(raw);
  } else {
    const batches = splitSqlBatches(raw);
    for (const batch of batches) {
      await db.query(batch);
    }
  }

  if (existing.recordset.length > 0) {
    await db.query(
      `UPDATE dbo.SchemaMigrations SET Checksum = @c, AppliedAt = SYSDATETIME() WHERE FileName = @f`,
      { f: fileName, c: checksum }
    );
  } else {
    await db.query(
      `INSERT INTO dbo.SchemaMigrations (FileName, Checksum) VALUES (@f, @c)`,
      { f: fileName, c: checksum }
    );
  }
  return true;
}

/**
 * Tự động đồng bộ schema/migration (SQL Server hoặc PostgreSQL) và seed dữ liệu mẫu nếu CSDL còn trống.
 */
async function ensureDatabaseReady() {
  const isPostgres = db.DB_CLIENT === 'postgres';

  if (isPostgres) {
    await db.rawExec(`
      CREATE TABLE IF NOT EXISTS SchemaMigrations (
        FileName VARCHAR(150) PRIMARY KEY,
        Checksum CHAR(64) NOT NULL,
        AppliedAt TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
  } else {
    await db.query(`
      IF OBJECT_ID(N'dbo.SchemaMigrations', N'U') IS NULL
      CREATE TABLE dbo.SchemaMigrations (
        FileName NVARCHAR(150) PRIMARY KEY,
        Checksum CHAR(64) NOT NULL,
        AppliedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
      );
    `);
  }

  const targetDir = isPostgres ? POSTGRES_DIR : DATABASE_DIR;
  if (fs.existsSync(targetDir)) {
    const sqlFiles = fs
      .readdirSync(targetDir)
      .filter((f) => f.toLowerCase().endsWith('.sql') && !SKIP_FILES.has(f))
      .sort();

    for (const fileName of sqlFiles) {
      const applied = await applySqlFile(path.join(targetDir, fileName), fileName, isPostgres);
      if (applied) {
        console.log(`[AutoMigrate:${db.DB_CLIENT}] Đã áp dụng script SQL: ${fileName}`);
      }
    }
  }

  const userCountRes = await db.query(`SELECT COUNT(*) AS Cnt FROM dbo.Users`);
  if (Number(userCountRes.recordset[0]?.Cnt || 0) === 0) {
    console.log(`[AutoMigrate:${db.DB_CLIENT}] Bảng Users đang trống -> tự động khởi tạo dữ liệu mẫu QNU...`);
    await seed();
    await db.query(`
      UPDATE dbo.StaffRegistry
      SET DepartmentId = (SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = 'KCNTT')
      WHERE StaffCode IN ('QNU-CV003', 'QNU-LD002') AND DepartmentId IS NULL
    `);
    await db.query(`
      UPDATE dbo.StaffRegistry
      SET DepartmentId = (SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = 'PDT')
      WHERE StaffCode = 'QNU-CV004' AND DepartmentId IS NULL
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
