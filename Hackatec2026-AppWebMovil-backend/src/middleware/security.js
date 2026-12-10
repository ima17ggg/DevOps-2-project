import { rateLimit } from 'express-rate-limit';

/**
 * Cabeceras HTTP de seguridad estándar para endurecer las respuestas del API.
 */
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');

  if (req.path.startsWith('/api/auth')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }

  next();
}

/**
 * Limitador contra fuerza bruta en endpoints de inicio de sesión.
 * Permite hasta 10 intentos fallidos cada 15 minutos por IP.
 */
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      data: null,
      error: 'Demasiados intentos de inicio de sesión. Por seguridad, espera 15 minutos antes de intentar de nuevo.',
      timestamp: new Date().toISOString(),
    });
  },
});

/**
 * Limitador general de peticiones para proteger la API contra abuso / DoS.
 */
export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      data: null,
      error: 'Demasiadas solicitudes. Intenta nuevamente en un momento.',
      timestamp: new Date().toISOString(),
    });
  },
});
