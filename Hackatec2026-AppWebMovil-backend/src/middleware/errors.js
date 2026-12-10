export function errorHandler(err, _req, res, _next) {
  console.error('Error:', err);

  const timestamp = new Date().toISOString();
  const statusCode = err.statusCode || 500;
  const isProd = process.env.NODE_ENV === 'production';
  const message =
    statusCode >= 500 && isProd
      ? 'Internal server error'
      : err.message || 'Internal server error';

  // Handle PostgreSQL constraint & format errors
  if (err.code === '23505') {
    return res.status(409).json({
      success: false,
      data: null,
      error: 'Duplicate entry - this record already exists',
      timestamp,
    });
  }

  if (err.code === '23503') {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'Invalid reference - related record not found',
      timestamp,
    });
  }

  if (err.code === '23502') {
    return res.status(400).json({
      success: false,
      data: null,
      error: `Missing required field${err.column ? `: ${err.column}` : ''}`,
      timestamp,
    });
  }

  if (err.code === '22P02') {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'Invalid parameter or identifier format',
      timestamp,
    });
  }

  return res.status(statusCode).json({
    success: false,
    data: null,
    error: message,
    timestamp,
  });
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
