const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

// GET /api/dashboard
router.get('/', async (req, res, next) => {
  try {
    const isSpecialist = req.user.roleCode === 'CHUYEN_VIEN';
    const docScope =
      req.user.roleCode === 'LANH_DAO'
        ? '1 = 1'
        : req.user.roleCode === 'VAN_THU'
        ? `(Confidentiality IN ('THUONG', 'MAT') OR CreatedBy = @uid)`
        : req.user.roleCode === 'ADMIN'
        ? `(Confidentiality = 'THUONG' OR CreatedBy = @uid)`
        : `(CreatedBy = @uid OR (Confidentiality = 'THUONG' AND (DepartmentId = @deptId OR AssignedUnitId = @deptId OR (Direction = 'OUTGOING' AND Status IN ('DA_PHAT_HANH', 'LUU_TRU')))) OR EXISTS (SELECT 1 FROM dbo.DocumentProcessing dp WHERE dp.DocumentId = dbo.Documents.DocumentId AND dp.AssignedToUserId = @uid))`;

    const params = { uid: req.user.userId, deptId: req.user.departmentId || 0, isSpec: isSpecialist ? 1 : 0 };

    const [
      docStats,
      statusBreakdown,
      urgencyBreakdown,
      taskStats,
      deptPerformance,
      avgCycle,
      recentDocs,
    ] = await Promise.all([
      db.query(
        `SELECT
           COUNT(*) AS TotalDocuments,
           SUM(CASE WHEN Direction = 'INCOMING' THEN 1 ELSE 0 END) AS IncomingCount,
           SUM(CASE WHEN Direction = 'OUTGOING' THEN 1 ELSE 0 END) AS OutgoingCount,
           SUM(CASE WHEN Status = 'LUU_TRU' THEN 1 ELSE 0 END) AS ArchivedCount,
           SUM(CASE WHEN Urgency IN ('KHAN', 'THUONG_KHAN', 'HOA_TOC') AND Status NOT IN ('DA_HOAN_THANH', 'DA_PHAT_HANH', 'LUU_TRU', 'THU_HOI') THEN 1 ELSE 0 END) AS UrgentPendingCount
         FROM dbo.Documents
         WHERE IsDeleted = 0 AND (${docScope})`,
        params
      ),
      db.query(
        `SELECT Direction, Status, COUNT(*) AS Cnt
         FROM dbo.Documents WHERE IsDeleted = 0 AND (${docScope})
         GROUP BY Direction, Status`,
        params
      ),
      db.query(
        `SELECT Urgency, Confidentiality, COUNT(*) AS Cnt
         FROM dbo.Documents WHERE IsDeleted = 0 AND (${docScope})
         GROUP BY Urgency, Confidentiality`,
        params
      ),
      db.query(
        `SELECT
           COUNT(*) AS TotalTasks,
           SUM(CASE WHEN Status = 'CHUA_TIEP_NHAN' THEN 1 ELSE 0 END) AS UnacknowledgedTasks,
           SUM(CASE WHEN Status IN ('DA_TIEP_NHAN', 'DANG_XU_LY', 'CHO_XAC_NHAN', 'YEU_CAU_XU_LY_LAI') THEN 1 ELSE 0 END) AS InProgressTasks,
           SUM(CASE WHEN Status = 'DA_HOAN_THANH' THEN 1 ELSE 0 END) AS CompletedTasks,
           SUM(CASE WHEN COALESCE(ExtendedDueDate, DueDate) IS NOT NULL AND COALESCE(ExtendedDueDate, DueDate) < CAST(GETDATE() AS DATE) AND Status NOT IN ('DA_HOAN_THANH', 'TRA_LAI', 'DA_HUY') THEN 1 ELSE 0 END) AS OverdueTasks
         FROM dbo.DocumentProcessing
         WHERE (@isSpec = 0 OR AssignedToUserId = @uid)`,
        params
      ),
      // Sử dụng correlated subquery độc lập để triệt tiêu hoàn toàn nguy cơ đếm trùng khi JOIN nhiều bảng (Section II.23)
      db.query(
        `SELECT TOP 8 d.Name AS DepartmentName,
                (SELECT COUNT(*) FROM dbo.Documents doc WHERE doc.IsDeleted = 0 AND (doc.DepartmentId = d.DepartmentId OR doc.AssignedUnitId = d.DepartmentId)) AS DocCount,
                (SELECT COUNT(*) FROM dbo.DocumentProcessing t JOIN dbo.Users u ON u.UserId = t.AssignedToUserId WHERE u.DepartmentId = d.DepartmentId) AS TaskCount,
                (SELECT COUNT(*) FROM dbo.DocumentProcessing t JOIN dbo.Users u ON u.UserId = t.AssignedToUserId WHERE u.DepartmentId = d.DepartmentId AND t.Status = 'DA_HOAN_THANH') AS CompletedTaskCount
         FROM dbo.Departments d
         WHERE d.IsActive = 1
         ORDER BY DocCount DESC`
      ),
      db.query(
        `SELECT AVG(CAST(DATEDIFF(HOUR, CreatedAt, CompletedAt) AS FLOAT)) AS AvgHours
         FROM dbo.DocumentProcessing
         WHERE CompletedAt IS NOT NULL AND (@isSpec = 0 OR AssignedToUserId = @uid)`,
        params
      ),
      db.query(
        `SELECT TOP 6 d.DocumentId, d.Direction, d.IncomingNumber, d.DocumentNumber, d.Title,
                d.Status, d.Urgency, d.Confidentiality, d.UpdatedAt, dept.Name AS DepartmentName
         FROM dbo.Documents d
         LEFT JOIN dbo.Departments dept ON dept.DepartmentId = d.DepartmentId
         WHERE d.IsDeleted = 0 AND (${docScope.replace(/Documents\./g, 'd.')})
         ORDER BY d.UpdatedAt DESC`,
        params
      ),
    ]);

    const tRow = taskStats.recordset[0] || {};
    const totalTasks = Number(tRow.TotalTasks || 0);
    const completedTasks = Number(tRow.CompletedTasks || 0);
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 100;

    res.json({
      summary: {
        ...(docStats.recordset[0] || {}),
        ...tRow,
        completionRate,
        avgProcessingHours: avgCycle.recordset[0]?.AvgHours ? Math.round(avgCycle.recordset[0].AvgHours * 10) / 10 : 0,
      },
      statusBreakdown: statusBreakdown.recordset,
      urgencyBreakdown: urgencyBreakdown.recordset,
      departmentPerformance: deptPerformance.recordset,
      recentDocuments: recentDocs.recordset,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
