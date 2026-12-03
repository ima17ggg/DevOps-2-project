import 'dotenv/config';
import pg from 'pg';

const { Pool, types } = pg;

// Parsear tipos de PostgreSQL para mantener compatibilidad JSON exacta en JS:
// 20 = INT8 (bigint) -> Number
// 1700 = NUMERIC -> Number (float)
// 1082 = DATE -> 'YYYY-MM-DD' string
// 1114 = TIMESTAMP WITHOUT TIME ZONE -> ISO-like string
// 1184 = TIMESTAMP WITH TIME ZONE -> ISO-8601 UTC string
types.setTypeParser(20, (val) => (val === null ? null : Number(val)));
types.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val)));
types.setTypeParser(1082, (val) => val);
types.setTypeParser(1114, (val) => (val ? val.replace(' ', 'T') : null));
types.setTypeParser(1184, (val) => (val ? new Date(val).toISOString() : null));

const connectionString =
  process.env.DATABASE_URL ||
  `postgresql://${process.env.PGUSER || process.env.POSTGRES_USER || 'postgres'}:${
    process.env.PGPASSWORD || process.env.POSTGRES_PASSWORD || 'postgres'
  }@${process.env.PGHOST || 'localhost'}:${
    process.env.PGPORT || process.env.POSTGRES_PORT || 5432
  }/${process.env.PGDATABASE || process.env.POSTGRES_DB || 'hackatec'}`;

export const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX || 20),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('[PostgreSQL] Error inesperado en cliente inactivo del pool:', err.message);
});

export async function query(text, params = []) {
  const result = await pool.query(text, params);
  return result.rows;
}

export async function queryOne(text, params = []) {
  const result = await pool.query(text, params);
  return result.rows[0] || null;
}

export function notFoundError(message = 'Registro no encontrado') {
  const err = new Error(message);
  err.statusCode = 404;
  return err;
}

function filterAllowedEntries(data, allowedColumns, excludeColumn = null) {
  const allowedSet = new Set(allowedColumns);
  return Object.entries(data || {}).filter(
    ([key, value]) => key !== excludeColumn && allowedSet.has(key) && value !== undefined
  );
}

export async function insertRow(table, data, allowedColumns) {
  const entries = filterAllowedEntries(data, allowedColumns);

  if (entries.length === 0) {
    return queryOne(`INSERT INTO public."${table}" DEFAULT VALUES RETURNING *`);
  }

  const cols = entries.map(([col]) => `"${col}"`).join(', ');
  const placeholders = entries.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = entries.map(([, val]) => val);

  return queryOne(
    `INSERT INTO public."${table}" (${cols}) VALUES (${placeholders}) RETURNING *`,
    values
  );
}

export async function updateRow(table, idColumn, idValue, data, allowedColumns) {
  const entries = filterAllowedEntries(data, allowedColumns, idColumn);

  if (entries.length === 0) {
    return queryOne(`SELECT * FROM public."${table}" WHERE "${idColumn}" = $1`, [idValue]);
  }

  const setClause = entries.map(([col], idx) => `"${col}" = $${idx + 1}`).join(', ');
  const values = entries.map(([, val]) => val);
  values.push(idValue);

  return queryOne(
    `UPDATE public."${table}" SET ${setClause} WHERE "${idColumn}" = $${values.length} RETURNING *`,
    values
  );
}
