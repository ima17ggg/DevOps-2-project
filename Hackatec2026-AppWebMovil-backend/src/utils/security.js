import crypto from 'crypto';
import bcrypt from 'bcryptjs';

const parsedRounds = Number(process.env.BCRYPT_SALT_ROUNDS);
export const BCRYPT_SALT_ROUNDS =
  Number.isInteger(parsedRounds) && parsedRounds >= 10 && parsedRounds <= 15
    ? parsedRounds
    : 12;

// Duración estricta de sesión: 60 minutos
export const SESSION_DURATION_MINUTES = 60;
export const SESSION_DURATION_SECONDS = SESSION_DURATION_MINUTES * 60; // 3600 s
export const SESSION_DURATION_MS = SESSION_DURATION_SECONDS * 1000; // 3,600,000 ms
export const JWT_EXPIRES_IN = '60m';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;
const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

// Hash bcrypt simulado para mitigar ataques de enumeración por tiempo cuando el usuario no existe
const DUMMY_BCRYPT_HASH = bcrypt.hashSync(
  'hackatec-anti-timing-placeholder-secret',
  BCRYPT_SALT_ROUNDS
);

// Almacenes en memoria indexados únicamente por hash SHA-256 del token (nunca el JWT en claro)
const activeSessionHashes = new Map(); // tokenSha256 -> { subjectId, expiresAt }
const revokedTokenHashes = new Map(); // tokenSha256 -> expiresAt
const userRevokedBeforeSec = new Map(); // subjectId -> unixSeconds

/**
 * Genera un hash criptográfico SHA-256 en hexadecimal (para huella de tokens/sesiones).
 */
export function sha256Hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/**
 * Comparación en tiempo constante usando digests SHA-256 de longitud fija (32 bytes).
 */
export function timingSafeEqualStrings(a, b) {
  const digestA = crypto.createHash('sha256').update(String(a)).digest();
  const digestB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Verifica si una cadena corresponde a un hash bcrypt válido ($2a$, $2b$, $2y$).
 */
export function isBcryptHash(value) {
  return typeof value === 'string' && BCRYPT_HASH_REGEX.test(value);
}

/**
 * Valida longitud mínima y límite de bytes UTF-8 de bcrypt antes de hashear.
 */
export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    const err = new Error(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`);
    err.statusCode = 400;
    throw err;
  }

  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    const err = new Error(`La contraseña no debe exceder ${MAX_PASSWORD_BYTES} bytes`);
    err.statusCode = 400;
    throw err;
  }
}

/**
 * Genera el hash bcrypt de una contraseña en texto plano.
 */
export async function hashPassword(plainPassword, { skipMinLength = false } = {}) {
  if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
    const err = new Error('La contraseña no puede estar vacía');
    err.statusCode = 400;
    throw err;
  }

  if (!skipMinLength) {
    validatePasswordStrength(plainPassword);
  } else if (Buffer.byteLength(plainPassword, 'utf8') > MAX_PASSWORD_BYTES) {
    const err = new Error(`La contraseña no debe exceder ${MAX_PASSWORD_BYTES} bytes`);
    err.statusCode = 400;
    throw err;
  }

  return bcrypt.hash(plainPassword, BCRYPT_SALT_ROUNDS);
}

/**
 * Verifica una contraseña contra el valor almacenado:
 * - Si está en formato bcrypt: usa bcrypt.compare.
 * - Si es un registro heredado en texto plano: compara con SHA-256 en tiempo constante
 *   y marca needsRehash = true para migrarlo automáticamente a bcrypt.
 * - Si no existe usuario/contraseña: ejecuta bcrypt.compare contra DUMMY_BCRYPT_HASH
 *   para evitar ataques de tiempo.
 */
export async function verifyPassword(plainPassword, storedPassword) {
  const candidate = typeof plainPassword === 'string' ? plainPassword : '';

  // Evitar DoS de CPU si envían payloads enormes en login
  if (!candidate || Buffer.byteLength(candidate, 'utf8') > 256 || !storedPassword) {
    await bcrypt.compare('invalid-candidate', DUMMY_BCRYPT_HASH);
    return { valid: false, needsRehash: false };
  }

  if (isBcryptHash(storedPassword)) {
    const valid = await bcrypt.compare(candidate, storedPassword);
    const rounds = Number(storedPassword.split('$')[2] || 0);
    const needsRehash = valid && rounds < BCRYPT_SALT_ROUNDS;
    return { valid, needsRehash };
  }

  // Soporte de migración transparente para contraseñas legadas en texto plano
  await bcrypt.compare(candidate, DUMMY_BCRYPT_HASH);
  const valid = timingSafeEqualStrings(candidate, String(storedPassword));
  return { valid, needsRehash: valid };
}

/**
 * Obtiene y valida JWT_SECRET desde variables de entorno sin secretos por defecto inseguros.
 */
export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error(
      'JWT_SECRET no está definida. Configúrala en las variables de entorno antes de arrancar el servidor.'
    );
  }
  return secret;
}

export function getAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DURATION_MS,
  };
}

export function getClearCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  };
}

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [hash, meta] of activeSessionHashes.entries()) {
    if (meta.expiresAt <= now) activeSessionHashes.delete(hash);
  }
  for (const [hash, expiresAt] of revokedTokenHashes.entries()) {
    if (expiresAt <= now) revokedTokenHashes.delete(hash);
  }
}

// Limpieza periódica cada 10 minutos (unref para no bloquear el cierre del proceso)
setInterval(pruneExpiredSessions, 10 * 60 * 1000).unref();

/**
 * Registra la huella SHA-256 de una sesión emitida con vigencia de 60 minutos.
 */
export function registerSessionToken(token, subjectId) {
  if (!token) return null;
  pruneExpiredSessions();
  const tokenHash = sha256Hash(token);
  const expiresAt = Date.now() + SESSION_DURATION_MS;
  activeSessionHashes.set(tokenHash, {
    subjectId: String(subjectId),
    expiresAt,
  });
  return { tokenHash, expiresAt };
}

/**
 * Revoca inmediatamente un token guardando su hash SHA-256 hasta que expire su ventana de 60 min.
 */
export function revokeSessionToken(token, expUnixSec = null) {
  if (!token) return;
  const tokenHash = sha256Hash(token);
  activeSessionHashes.delete(tokenHash);
  const expiresAt = expUnixSec ? expUnixSec * 1000 : Date.now() + SESSION_DURATION_MS;
  revokedTokenHashes.set(tokenHash, expiresAt);
}

/**
 * Revoca todas las sesiones emitidas previamente para un usuario (ej. cambio de contraseña o baja).
 */
export function revokeAllUserSessions(subjectId) {
  if (!subjectId) return;
  const key = String(subjectId);
  userRevokedBeforeSec.set(key, Math.floor(Date.now() / 1000));
  for (const [hash, meta] of activeSessionHashes.entries()) {
    if (meta.subjectId === key) {
      revokedTokenHashes.set(hash, meta.expiresAt);
      activeSessionHashes.delete(hash);
    }
  }
}

/**
 * Verifica si el token fue revocado explícitamente (por hash SHA-256) o por invalidación global del usuario.
 */
export function isSessionTokenRevoked(token, decodedPayload = null) {
  if (!token) return true;
  const tokenHash = sha256Hash(token);
  const revokedExpiry = revokedTokenHashes.get(tokenHash);
  if (revokedExpiry) {
    if (revokedExpiry > Date.now()) return true;
    revokedTokenHashes.delete(tokenHash);
  }

  const subjectId = decodedPayload?.id_usuario ?? decodedPayload?.id_empleado;
  if (subjectId != null && decodedPayload?.iat != null) {
    const revokedAtSec = userRevokedBeforeSec.get(String(subjectId));
    if (revokedAtSec && decodedPayload.iat <= revokedAtSec) {
      return true;
    }
  }

  return false;
}
