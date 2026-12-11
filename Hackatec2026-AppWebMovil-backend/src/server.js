import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { authenticateJWT } from './middleware/auth.js';
import { securityHeaders, apiRateLimiter } from './middleware/security.js';
import { errorHandler, asyncHandler } from './middleware/errors.js';
import { startQrScheduler } from './utils/qrScheduler.js';
import { queryOne } from './utils/db.js';
import { ensureSeedData } from './utils/initDb.js';

// Route imports
import usuariosRouter from './routes/usuarios.js';
import empleadosRouter from './routes/empleados.js';
import asignacionesRouter from './routes/asignaciones.js';
import plantasRouter from './routes/plantas.js';
import asistenciasRouter from './routes/asistencias.js';
import actividadesRouter from './routes/actividades.js';
import codigosQrRouter from './routes/codigos_qr.js';
import incidenciasRouter from './routes/incidencias.js';
import notificacionesRouter from './routes/notificaciones.js';
import clientesRouter from './routes/clientes.js';
import authRouter from './routes/auth.js';
import qrRouter from './routes/qr.js';
import gpsRouter from './routes/gps.js';
import excelRouter from './routes/excel.js';
import dashboardRouter from './routes/dashboard.js';
import rolesRouter from './routes/roles.js';
import checkinRouter from './routes/checkin.js';
import locationRoute from './routes/LocationRoute.js';
import reportesRouter from './routes/reportes.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeaders);

const configuredOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (configuredOrigins.includes(origin)) return true;

  if (process.env.NODE_ENV !== 'production') {
    try {
      const { hostname } = new URL(origin);
      if (
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname.startsWith('192.168.') ||
        hostname.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

// Middleware
app.use(cors({
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }
    const err = new Error('Origen no permitido por CORS');
    err.statusCode = 403;
    return callback(err);
  },
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
app.use('/api', apiRateLimiter);

// Health check
app.get('/health', asyncHandler(async (_req, res) => {
  await queryOne('SELECT 1 AS ok');
  res.json({
    success: true,
    data: { status: 'healthy', database: 'postgresql' },
    error: null,
    timestamp: new Date().toISOString(),
  });
}));

// Authentication Routes (public)
app.use('/api/auth', authRouter);

// CRUD Routes (all protected)
app.use('/api/usuarios', authenticateJWT, usuariosRouter);
app.use('/api/empleados', authenticateJWT, empleadosRouter);
app.use('/api/asignaciones', authenticateJWT, asignacionesRouter);
app.use('/api/roles', authenticateJWT, rolesRouter);
app.use('/api/plantas', authenticateJWT, plantasRouter);
app.use('/api/asistencias', authenticateJWT, asistenciasRouter);
app.use('/api/actividades', authenticateJWT, actividadesRouter);
app.use('/api/codigos-qr', authenticateJWT, codigosQrRouter);
app.use('/api/incidencias', authenticateJWT, incidenciasRouter);
app.use('/api/notificaciones', authenticateJWT, notificacionesRouter);
app.use('/api/clientes', authenticateJWT, clientesRouter);
app.use('/api/locations', locationRoute);

// Feature Routes
app.use('/api/qr', qrRouter); // May have public endpoints
app.use('/api/checkin', checkinRouter); // Public - QR scanning for check-in
app.use('/api/gps', authenticateJWT, gpsRouter);
app.use('/api/excel', authenticateJWT, excelRouter);
app.use('/api/dashboard', authenticateJWT, dashboardRouter);
app.use('/api/reportes', authenticateJWT, reportesRouter);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    data: null,
    error: 'Endpoint not found',
    timestamp: new Date().toISOString(),
  });
});

// Global error handler
app.use(errorHandler);

app.listen(PORT, async () => {
  console.log(`🚀 Server running on port ${PORT}`);
  await ensureSeedData();
  startQrScheduler();
});
