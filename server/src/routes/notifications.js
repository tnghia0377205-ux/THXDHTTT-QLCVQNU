const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { registerSseClient, unregisterSseClient } = require('../services/notificationService');

const router = express.Router();
router.use(authenticate);

// GET /api/notifications/stream (Server-Sent Events thời gian thực)
router.get('/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, userId: req.user.userId })}\n\n`);
  registerSseClient(req.user.userId, res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {}
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregisterSseClient(req.user.userId, res);
  });
});

// GET /api/notifications
router.get('/', async (req, res, next) => {
  try {
    const listRes = await db.query(
      `SELECT TOP 40 * FROM dbo.Notifications WHERE UserId = @uid ORDER BY CreatedAt DESC`,
      { uid: req.user.userId }
    );
    const unreadRes = await db.query(
      `SELECT COUNT(*) AS UnreadCount FROM dbo.Notifications WHERE UserId = @uid AND IsRead = 0`,
      { uid: req.user.userId }
    );
    res.json({
      notifications: listRes.recordset,
      unreadCount: Number(unreadRes.recordset[0]?.UnreadCount || 0),
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', async (req, res, next) => {
  try {
    await db.query(
      `UPDATE dbo.Notifications SET IsRead = 1, ReadAt = SYSDATETIME() WHERE NotificationId = @id AND UserId = @uid`,
      { id: Number(req.params.id), uid: req.user.userId }
    );
    res.json({ message: 'Đã đánh dấu đã đọc.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/notifications/read-all
router.post('/read-all', async (req, res, next) => {
  try {
    await db.query(
      `UPDATE dbo.Notifications SET IsRead = 1, ReadAt = SYSDATETIME() WHERE UserId = @uid AND IsRead = 0`,
      { uid: req.user.userId }
    );
    res.json({ message: 'Đã đánh dấu đọc tất cả thông báo.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
