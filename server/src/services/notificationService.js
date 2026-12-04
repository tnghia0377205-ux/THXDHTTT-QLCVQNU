const db = require('../config/db');

// SSE subscribers map: userId -> Set<res>
const sseClients = new Map();

function registerSseClient(userId, res) {
  const key = Number(userId);
  if (!sseClients.has(key)) sseClients.set(key, new Set());
  sseClients.get(key).add(res);
}

function unregisterSseClient(userId, res) {
  const key = Number(userId);
  const set = sseClients.get(key);
  if (set) {
    set.delete(res);
    if (set.size === 0) sseClients.delete(key);
  }
}

function pushSseEvent(userId, eventName, data) {
  const set = sseClients.get(Number(userId));
  if (!set) return;
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try {
      res.write(payload);
    } catch {}
  }
}

async function notifyUsers(userIds, { type, title, message, relatedEntityType = null, relatedEntityId = null }) {
  const uniqueIds = [...new Set((userIds || []).filter((id) => Number.isInteger(Number(id))))];
  for (const userId of uniqueIds) {
    try {
      const ins = await db.query(
        `INSERT INTO dbo.Notifications (UserId, Type, Title, Message, RelatedEntityType, RelatedEntityId)
         OUTPUT INSERTED.*
         VALUES (@userId, @type, @title, @message, @relatedEntityType, @relatedEntityId)`,
        {
          userId: Number(userId),
          type,
          title: String(title).slice(0, 240),
          message: String(message).slice(0, 990),
          relatedEntityType,
          relatedEntityId: relatedEntityId ? Number(relatedEntityId) : null,
        }
      );
      if (ins.recordset[0]) {
        pushSseEvent(userId, 'notification', ins.recordset[0]);
      }
    } catch (err) {
      console.error('Notification insert error:', err.message);
    }
  }
}

// Quét nhiệm vụ sắp đến hạn (trong 2 ngày) hoặc quá hạn (chống gửi trùng trong ngày)
async function scanDeadlineReminders() {
  try {
    const res = await db.query(`
      SELECT t.TaskId, t.DocumentId, t.AssignedToUserId, COALESCE(t.ExtendedDueDate, t.DueDate) AS EffectiveDue,
             d.DocumentNumber, d.IncomingNumber, d.Title
      FROM dbo.DocumentProcessing t
      JOIN dbo.Documents d ON d.DocumentId = t.DocumentId AND d.IsDeleted = 0
      WHERE t.Status NOT IN ('DA_HOAN_THANH', 'TRA_LAI', 'DA_HUY')
        AND COALESCE(t.ExtendedDueDate, t.DueDate) IS NOT NULL
        AND COALESCE(t.ExtendedDueDate, t.DueDate) <= DATEADD(DAY, 2, CAST(GETDATE() AS DATE))
    `);

    const todayStr = new Date().toISOString().slice(0, 10);
    for (const row of res.recordset) {
      const dueStr = String(row.EffectiveDue).slice(0, 10);
      const isOverdue = dueStr < todayStr;
      const type = isOverdue ? 'TASK_OVERDUE' : 'TASK_DUE_SOON';
      const dupCheck = await db.query(
        `SELECT TOP 1 NotificationId FROM dbo.Notifications
         WHERE UserId = @uid AND Type = @type AND RelatedEntityId = @docId AND CAST(CreatedAt AS DATE) = CAST(GETDATE() AS DATE)`,
        { uid: row.AssignedToUserId, type, docId: row.DocumentId }
      );
      if (dupCheck.recordset.length === 0) {
        const docRef = row.DocumentNumber || row.IncomingNumber || `#${row.DocumentId}`;
        await notifyUsers([row.AssignedToUserId], {
          type,
          title: isOverdue ? `Cảnh báo quá hạn: ${docRef}` : `Nhắc hạn xử lý: ${docRef}`,
          message: `Nhiệm vụ #${row.TaskId} (${row.Title}) có hạn hoàn thành ${dueStr}.`,
          relatedEntityType: 'DOCUMENT',
          relatedEntityId: row.DocumentId,
        });
      }
    }
  } catch (err) {
    console.error('Deadline scanner error:', err.message);
  }
}

module.exports = {
  registerSseClient,
  unregisterSseClient,
  pushSseEvent,
  notifyUsers,
  scanDeadlineReminders,
};
