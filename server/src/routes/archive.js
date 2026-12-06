const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

// GET /api/archive
router.get('/', async (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : null;
    const direction = req.query.direction || null;
    const search = req.query.search ? `%${String(req.query.search).trim()}%` : null;
    const showDeleted = req.query.deleted === 'true' && ['ADMIN', 'VAN_THU'].includes(req.user.roleCode);

    const archivedRes = await db.query(
      `SELECT d.*, dept.Name AS DepartmentName, unit.Name AS AssignedUnitName,
              (SELECT COUNT(*) FROM dbo.DocumentAttachments a WHERE a.DocumentId = d.DocumentId AND a.IsDeleted = 0) AS AttachmentCount
       FROM dbo.Documents d
       LEFT JOIN dbo.Departments dept ON dept.DepartmentId = d.DepartmentId
       LEFT JOIN dbo.Departments unit ON unit.DepartmentId = d.AssignedUnitId
       WHERE ((@deleted = 1 AND d.IsDeleted = 1) OR (@deleted = 0 AND d.IsDeleted = 0 AND d.Status = 'LUU_TRU'))
         AND (@year IS NULL OR YEAR(COALESCE(d.ArchivedAt, d.IssueDate, d.CreatedAt)) = @year)
         AND (@direction IS NULL OR d.Direction = @direction)
         AND (@search IS NULL OR d.Title LIKE @search OR d.DocumentNumber LIKE @search OR d.ArchiveBoxCode LIKE @search)
         AND (
           @role = 'LANH_DAO'
           OR (@role = 'VAN_THU' AND d.Confidentiality <> 'TUYET_MAT')
           OR d.Confidentiality = 'THUONG'
           OR d.CreatedBy = @uid
         )
       ORDER BY COALESCE(d.ArchivedAt, d.DeletedAt, d.CreatedAt) DESC`,
      {
        deleted: showDeleted ? 1 : 0,
        year,
        direction,
        search,
        role: req.user.roleCode,
        uid: req.user.userId,
      }
    );

    const yearsRes = await db.query(
      `SELECT DISTINCT YEAR(COALESCE(ArchivedAt, IssueDate, CreatedAt)) AS ArchiveYear
       FROM dbo.Documents WHERE IsDeleted = 0 AND Status = 'LUU_TRU'
       ORDER BY ArchiveYear DESC`
    );

    res.json({
      documents: archivedRes.recordset,
      years: yearsRes.recordset.map((r) => r.ArchiveYear),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
