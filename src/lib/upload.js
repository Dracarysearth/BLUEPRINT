// Pure helpers for the logo upload endpoint (api/upload-logo.js): picture type detection by file signature and a
// small in-memory rate limiter. Kept free of server and browser APIs so they can be unit-tested.

export const MAX_UPLOAD_BYTES = 256 * 1024;

const startsWith = (bytes, signature, offset = 0) => signature.every((value, index) => bytes[offset + index] === value);

/** Detects JPEG, PNG or WebP from the first bytes of the file (never from the declared content type). */
export function detectImageType(bytes) {
  if (!bytes || bytes.length < 16) return null;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', extension: 'jpg' };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', extension: 'png' };
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { mime: 'image/webp', extension: 'webp' };
  }
  return null;
}

/** Allows `limit` events per key within `windowMs`. State lives in memory, so it is best-effort per server instance. */
export function createRateLimiter({ limit, windowMs, now = () => Date.now() }) {
  const hits = new Map();
  return {
    allow(key) {
      const current = now();
      const recent = (hits.get(key) || []).filter((time) => current - time < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(current);
      hits.set(key, recent);
      if (hits.size > 5000) {
        for (const [entryKey, times] of hits) {
          if (!times.some((time) => current - time < windowMs)) hits.delete(entryKey);
        }
      }
      return true;
    },
  };
}
