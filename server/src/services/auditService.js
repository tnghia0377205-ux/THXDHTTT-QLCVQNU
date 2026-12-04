const crypto = require('crypto');
const db = require('../config/db');

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'oldpassword',
  'newpassword',
  'initialpassword',
  'otp',
  'code',
  'token',
  'accesstoken',
  'refreshtoken',
  'mfasecret',
  'totpsecret',
  'activationtoken',
]);

function sanitizePayload(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizePayload);
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      clean[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      clean[k] = sanitizePayload(v);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

function computeEntryHash(prevHash, row) {
  const payload = [
    prevHash || 'GENESIS',
    row.userId ?? '',
    row.username ?? '',
    row.action,
    row.entityType,
    row.entityId ?? '',
    row.details ?? '',
    row.result,
    row.severity,
  ].join('|');
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

async function logAudit({
  req = null,
  user = null,
  action,
  entityType,
  entityId = null,
  details = '',
  beforeData = null,
  afterData = null,
  result = 'SUCCESS',
  severity = 'INFO',
}) {
  try {
    const actor = user || req?.user || null;
    const ip = req?.clientIp || req?.ip || '127.0.0.1';
    const userAgent = (req?.headers?.['user-agent'] || '').slice(0, 290);
    const sessionId = actor?.sid || null;
    const requestId = req?.requestId || null;

    const cleanDetails = String(details || '').slice(0, 990);
    const cleanEntityId = entityId !== null && entityId !== undefined ? String(entityId) : null;

    await db.transaction(async (tx) => {
      const prevRes = await tx.query(`SELECT TOP 1 EntryHash FROM dbo.AuditLogs WITH (UPDLOCK, HOLDLOCK) ORDER BY AuditLogId DESC`);
      const prevHash = prevRes.recordset[0]?.EntryHash || 'GENESIS';
      const entryHash = computeEntryHash(prevHash, {
        userId: actor?.userId ?? null,
        username: actor?.username ?? null,
        action,
        entityType,
        entityId: cleanEntityId,
        details: cleanDetails,
        result,
        severity,
      });

      await tx.query(
        `INSERT INTO dbo.AuditLogs (
          UserId, Username, RoleCode, Action, EntityType, EntityId,
          Details, BeforeData, AfterData, IpAddress, UserAgent,
          SessionId, RequestId, Result, Severity, PrevHash, EntryHash
        )
        VALUES (
          @userId, @username, @roleCode, @action, @entityType, @entityId,
          @details, @beforeData, @afterData, @ipAddress, @userAgent,
          @sessionId, @requestId, @result, @severity, @prevHash, @entryHash
        )`,
        {
          userId: actor?.userId ?? null,
          username: actor?.username ?? null,
          roleCode: actor?.roleCode ?? null,
          action,
          entityType,
          entityId: cleanEntityId,
          details: cleanDetails,
          beforeData: beforeData ? JSON.stringify(sanitizePayload(beforeData)) : null,
          afterData: afterData ? JSON.stringify(sanitizePayload(afterData)) : null,
          ipAddress: String(ip).slice(0, 60),
          userAgent,
          sessionId,
          requestId,
          result,
          severity,
          prevHash,
          entryHash,
        }
      );
    });
  } catch (err) {
    console.error('[CRITICAL] AuditLog write error:', err.message);
  }
}

async function verifyAuditChain() {
  const res = await db.query(
    `SELECT AuditLogId, UserId, Username, Action, EntityType, EntityId, Details, Result, Severity, PrevHash, EntryHash
     FROM dbo.AuditLogs
     WHERE EntryHash IS NOT NULL
     ORDER BY AuditLogId ASC`
  );
  const rows = res.recordset;
  const seenHashes = new Set(['GENESIS']);
  let brokenAt = null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const expected = computeEntryHash(row.PrevHash || 'GENESIS', {
      userId: row.UserId,
      username: row.Username,
      action: row.Action,
      entityType: row.EntityType,
      entityId: row.EntityId,
      details: row.Details,
      result: row.Result,
      severity: row.Severity,
    });
    const prevKnown = seenHashes.has(row.PrevHash || 'GENESIS');
    const linearOk = row.AuditLogId <= 72 ? prevKnown : i > 0 && row.PrevHash === rows[i - 1].EntryHash;
    if (expected !== row.EntryHash || !linearOk) {
      brokenAt = row.AuditLogId;
      break;
    }
    seenHashes.add(row.EntryHash);
  }
  return { valid: brokenAt === null, checkedCount: rows.length, brokenAt };
}

async function logSecurityEvent({ userId = null, eventType, severity = 'MEDIUM', ipAddress = '127.0.0.1', details = '' }) {
  try {
    await db.query(
      `INSERT INTO dbo.SecurityEvents (UserId, EventType, Severity, IpAddress, Details)
       VALUES (@userId, @eventType, @severity, @ipAddress, @details)`,
      { userId, eventType, severity, ipAddress: String(ipAddress).slice(0, 60), details: String(details).slice(0, 990) }
    );
  } catch (err) {
    console.error('SecurityEvent write error:', err.message);
  }
}

module.exports = { logAudit, logSecurityEvent, sanitizePayload, verifyAuditChain };
