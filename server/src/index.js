require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const db = require('./config/db');
const { bootstrapWithRetry } = require('./config/autoMigrate');
const requestContext = require('./middleware/requestContext');
const errorHandler = require('./middleware/errorHandler');
const { scanDeadlineReminders } = require('./services/notificationService');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const departmentRoutes = require('./routes/departments');
const documentRoutes = require('./routes/documents');
const taskRoutes = require('./routes/tasks');
const archiveRoutes = require('./routes/archive');
const dashboardRoutes = require('./routes/dashboard');
const notificationRoutes = require('./routes/notifications');
const auditLogRoutes = require('./routes/auditLogs');
const aiRoutes = require('./routes/ai');
const adminOpsRoutes = require('./routes/adminOps');

const app = express();
const PORT = Number(process.env.PORT || 5050);

app.set('trust proxy', 1);
app.use(requestContext);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        frameSrc: ["'self'", 'blob:', 'data:'],
        objectSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
      },
    },
  })
);

const configuredOrigins = new Set(
  [
    process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    process.env.APP_PUBLIC_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.KOYEB_PUBLIC_DOMAIN ? `https://${process.env.KOYEB_PUBLIC_DOMAIN}` : null,
  ]
    .filter(Boolean)
    .flatMap((v) => String(v).split(','))
    .map((s) => s.trim())
    .filter(Boolean)
);

app.use(
  cors((req, cb) => {
    const origin = req.header('Origin');
    if (!origin || configuredOrigins.has(origin)) {
      return cb(null, { origin: true, credentials: true });
    }
    try {
      const originHost = new URL(origin).host;
      const reqHost = req.header('X-Forwarded-Host') || req.header('Host');
      if (reqHost && originHost === reqHost) {
        return cb(null, { origin: true, credentials: true });
      }
    } catch {}
    return cb(new Error('Origin not allowed by CORS policy'));
  })
);

app.use(
  '/api',
  rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

app.get('/api/health', async (_req, res) => {
  try {
    const info = await db.ping();
    res.json({
      status: 'ok',
      service: 'Công văn số QNU API',
      db: info.dbName,
      client: db.DB_CLIENT,
      authMode: db.AUTH_MODE,
    });
  } catch {
    res.status(503).json({ status: 'error', message: `Không thể kết nối CSDL (${db.DB_CLIENT}).` });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/archive', archiveRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/admin', adminOpsRoutes);

app.use('/api/*', (_req, res) => {
  res.status(404).json({ message: 'Không tìm thấy endpoint API yêu cầu.' });
});

const clientDistDir = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(path.join(clientDistDir, 'index.html'))) {
  app.use(express.static(clientDistDir, { index: false }));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.use(errorHandler);

async function startServer() {
  const shouldAutoMigrate =
    String(process.env.DB_AUTO_MIGRATE || '').toLowerCase() === 'true' ||
    (db.DB_CLIENT === 'postgres' && String(process.env.DB_AUTO_MIGRATE || '').toLowerCase() !== 'false') ||
    (db.AUTH_MODE === 'sql' && String(process.env.DB_AUTO_MIGRATE || '').toLowerCase() !== 'false');

  if (shouldAutoMigrate) {
    try {
      await bootstrapWithRetry();
    } catch (err) {
      console.error('[Startup] Lỗi AutoMigrate (vẫn khởi động HTTP server để xem /api/health):', err.message);
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Công văn số QNU API] Đang chạy tại http://0.0.0.0:${PORT} (DB Mode: ${db.AUTH_MODE})`);
    // Quét nhắc hạn nhiệm vụ định kỳ mỗi 30 phút
    setTimeout(() => scanDeadlineReminders(), 5000);
    setInterval(() => scanDeadlineReminders(), 30 * 60 * 1000);
  });
}

startServer();
