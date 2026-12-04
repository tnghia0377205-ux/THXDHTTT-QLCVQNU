const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { requireRole, requirePermission } = require('../middleware/rbac');
const { verifyAuditChain, logAudit } = require('../services/auditService');

const router = express.Router();

// CHỈ ADMIN MỚI ĐƯỢC XEM & XUẤT NHẬT KÝ THAO TÁC
router.use(authenticate, requireRole('ADMIN'), requirePermission('AUDIT_VIEW'));

// GET /api/audit-logs
router.get('/', async (req, res, next) => {
  try {
    const search = req.query.search ? `%${String(req.query.search).trim()}%` : null;
    const action = req.query.action || null;
    const severity = req.query.severity || null;
    const result = req.query.result || null;
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize || 25)));
    const offset = (page - 1) * pageSize;

    const listRes = await db.query(
      `SELECT AuditLogId, UserId, Username, RoleCode, Action, EntityType, EntityId,
              Details, BeforeData, AfterData, IpAddress, UserAgent, SessionId, RequestId,
              Result, Severity, PrevHash, EntryHash, CreatedAt
       FROM dbo.AuditLogs
       WHERE (@search IS NULL OR Username LIKE @search OR IpAddress LIKE @search OR Details LIKE @search OR EntityId LIKE @search OR RequestId LIKE @search)
         AND (@action IS NULL OR Action = @action)
         AND (@severity IS NULL OR Severity = @severity)
         AND (@result IS NULL OR Result = @result)
       ORDER BY CreatedAt DESC, AuditLogId DESC
       OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY`,
      { search, action, severity, result, offset, pageSize }
    );

    const countRes = await db.query(
      `SELECT COUNT(*) AS Total
       FROM dbo.AuditLogs
       WHERE (@search IS NULL OR Username LIKE @search OR IpAddress LIKE @search OR Details LIKE @search OR EntityId LIKE @search OR RequestId LIKE @search)
         AND (@action IS NULL OR Action = @action)
         AND (@severity IS NULL OR Severity = @severity)
         AND (@result IS NULL OR Result = @result)`,
      { search, action, severity, result }
    );

    const actionsRes = await db.query(`SELECT DISTINCT Action FROM dbo.AuditLogs ORDER BY Action`);

    res.json({
      logs: listRes.recordset,
      total: Number(countRes.recordset[0]?.Total || 0),
      page,
      pageSize,
      actions: actionsRes.recordset.map((r) => r.Action),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/audit-logs/verify-chain (Kiểm chứng tính toàn vẹn chuỗi băm nhật ký)
router.get('/verify-chain', async (_req, res, next) => {
  try {
    const result = await verifyAuditChain();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/audit-logs/export (Xuất Audit Log CSV UTF-8)
router.get('/export', async (req, res, next) => {
  try {
    const r = await db.query(
      `SELECT AuditLogId, CreatedAt, Username, RoleCode, Action, EntityType, EntityId, Result, Severity, IpAddress, RequestId, Details
       FROM dbo.AuditLogs ORDER BY AuditLogId DESC`
    );
    await logAudit({
      req,
      action: 'EXPORT_AUDIT_LOGS',
      entityType: 'AUDIT_LOG',
      details: `Xuất dữ liệu nhật ký kiểm toán (${r.recordset.length} bản ghi)`,
      severity: 'WARNING',
    });

    const header = 'AuditLogId,CreatedAt,Username,RoleCode,Action,EntityType,EntityId,Result,Severity,IpAddress,RequestId,Details\n';
    const rows = r.recordset
      .map((x) =>
        [
          x.AuditLogId,
          x.CreatedAt,
          x.Username || '',
          x.RoleCode || '',
          x.Action,
          x.EntityType,
          x.EntityId || '',
          x.Result,
          x.Severity,
          x.IpAddress || '',
          x.RequestId || '',
          `"${String(x.Details || '').replace(/"/g, '""')}"`,
        ].join(',')
      )
      .join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="AuditLogs_QNU_${Date.now()}.csv"`);
    res.send('\uFEFF' + header + rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/audit-logs/security-events
router.get('/security-events', async (_req, res, next) => {
  try {
    const r = await db.query(
      `SELECT TOP 100 s.*, u.Username, u.FullName
       FROM dbo.SecurityEvents s
       LEFT JOIN dbo.Users u ON u.UserId = s.UserId
       ORDER BY s.Resolved ASC, s.CreatedAt DESC`
    );
    res.json({ events: r.recordset });
  } catch (err) {
    next(err);
  }
});

// POST /api/audit-logs/security-events/:id/resolve
router.post('/security-events/:id/resolve', async (req, res, next) => {
  try {
    await db.query(`UPDATE dbo.SecurityEvents SET Resolved = 1 WHERE EventId = @id`, { id: Number(req.params.id) });
    await logAudit({
      req,
      action: 'RESOLVE_SECURITY_EVENT',
      entityType: 'SECURITY_EVENT',
      entityId: `#${req.params.id}`,
      details: `Đánh dấu đã xử lý cảnh báo bảo mật #${req.params.id}`,
    });
    res.json({ message: 'Đã đánh dấu xử lý cảnh báo bảo mật.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
