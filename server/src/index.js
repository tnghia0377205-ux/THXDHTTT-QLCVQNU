require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const db = require('./config/db');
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
        connectSrc: ["'self'"],
      },
    },
  })
);

const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim());

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error('Origin not allowed by CORS policy'));
    },
    credentials: true,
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
    res.json({ status: 'ok', service: 'Công văn số QNU API', db: info.dbName, authMode: db.AUTH_MODE });
  } catch {
    res.status(503).json({ status: 'error', message: 'Không thể kết nối SQL Server 2022.' });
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

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`[Công văn số QNU API] Đang chạy tại http://localhost:${PORT} (DB Mode: ${db.AUTH_MODE})`);
  // Quét nhắc hạn nhiệm vụ định kỳ mỗi 30 phút
  setTimeout(() => scanDeadlineReminders(), 5000);
  setInterval(() => scanDeadlineReminders(), 30 * 60 * 1000);
});
