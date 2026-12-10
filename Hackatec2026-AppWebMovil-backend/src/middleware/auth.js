import jwt from 'jsonwebtoken';
import {
  getJwtSecret,
  getClearCookieOptions,
  isSessionTokenRevoked,
  JWT_EXPIRES_IN,
} from '../utils/security.js';

function getCookieValue(req, name) {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;

  const cookies = cookieHeader.split(';');
  for (const cookie of cookies) {
    const [rawKey, ...rawValueParts] = cookie.trim().split('=');
    if (rawKey === name) {
      try {
        return decodeURIComponent(rawValueParts.join('='));
      } catch {
        return null;
      }
    }
  }

  return null;
}

export function getAuthToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }

  return getCookieValue(req, 'auth_token');
}

export async function authenticateJWT(req, res, next) {
  try {
    const token = getAuthToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        data: null,
        error: 'Token de autenticación ausente o inválido',
        code: 'MISSING_TOKEN',
        timestamp: new Date().toISOString(),
      });
    }

    try {
      const decoded = jwt.verify(token, getJwtSecret(), {
        algorithms: ['HS256'],
        maxAge: JWT_EXPIRES_IN,
      });

      if (isSessionTokenRevoked(token, decoded)) {
        res.clearCookie('auth_token', getClearCookieOptions());
        return res.status(401).json({
          success: false,
          data: null,
          error: 'La sesión fue cerrada o revocada. Inicia sesión nuevamente.',
          code: 'SESSION_REVOKED',
          timestamp: new Date().toISOString(),
        });
      }

      req.user = decoded;
      req.authToken = token;
      return next();
    } catch (error) {
      res.clearCookie('auth_token', getClearCookieOptions());
      const isExpired = error?.name === 'TokenExpiredError';
      return res.status(401).json({
        success: false,
        data: null,
        error: isExpired
          ? 'La sesión expiró después de 60 minutos. Inicia sesión nuevamente.'
          : 'Token inválido o expirado',
        code: isExpired ? 'SESSION_EXPIRED' : 'INVALID_TOKEN',
        timestamp: new Date().toISOString(),
      });
    }
  } catch {
    return res.status(401).json({
      success: false,
      data: null,
      error: 'Error de autenticación',
      timestamp: new Date().toISOString(),
    });
  }
}

export function optionalAuth(req, _res, next) {
  const token = getAuthToken(req);

  if (token) {
    try {
      const decoded = jwt.verify(token, getJwtSecret(), {
        algorithms: ['HS256'],
        maxAge: JWT_EXPIRES_IN,
      });
      if (!isSessionTokenRevoked(token, decoded)) {
        req.user = decoded;
        req.authToken = token;
      }
    } catch {
      // Token inválido o expirado, pero es opcional, así que continuamos en modo anónimo
    }
  }
  next();
}
