const parseConfiguredOrigins = (value) =>
  String(value || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

export const getAllowedCorsOrigins = ({
  extraOrigins = [],
} = {}) => {
  const configuredOrigins = parseConfiguredOrigins(process.env.CORS_ORIGIN);

  const origins = Array.from(
    new Set([
      ...configuredOrigins,
      ...extraOrigins,
    ])
  );
  
  console.log('[CORS] Initialized with origins:', origins);
  return origins;
};

export const createCorsOriginValidator = (allowedOrigins) => (origin, callback) => {
  if (!origin) return callback(null, true);

  // Normalize origin (remove trailing slash)
  const normalizedOrigin = origin.replace(/\/$/, '');
  
  if (allowedOrigins.some(allowed => allowed.replace(/\/$/, '') === normalizedOrigin)) {
    return callback(null, true);
  }

  console.log('[CORS] Blocked origin:', origin);
  console.log('[CORS] Allowed origins:', allowedOrigins);
  
  // Instead of returning an error, we call with null, false
  // This allows the request to continue but without CORS headers, 
  // which is how the cors middleware expects it to work for non-allowed origins.
  return callback(null, false);
};
