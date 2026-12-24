import { MAX_UPLOAD_BYTES, createRateLimiter, detectImageType } from '../src/lib/upload.js';

// Stores a token logo in Vercel Blob (public store) and returns its https address. The picture is checked by its
// file signature, limited in size, limited per visitor and only accepted from this site.
const limiter = createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000 });

function send(response, status, body) {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.end(JSON.stringify(body));
}

async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(request, response) {
  const tokenConfigured = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

  if (request.method === 'GET') {
    // Health check: is storage configured and the storage package installed?
    let packageInstalled = true;
    try { await import('@vercel/blob'); } catch { packageInstalled = false; }
    send(response, 200, { ready: tokenConfigured && packageInstalled, tokenConfigured, packageInstalled });
    return;
  }
  if (request.method !== 'POST') {
    response.setHeader('allow', 'GET, POST');
    send(response, 405, { error: 'Method not allowed.' });
    return;
  }

  const origin = request.headers.origin;
  if (origin) {
    let sameSite = false;
    try { sameSite = new URL(origin).host === request.headers.host; } catch { sameSite = false; }
    if (!sameSite) {
      send(response, 403, { error: 'Uploads are only accepted from this site.' });
      return;
    }
  }
  if (!tokenConfigured) {
    send(response, 503, { error: 'Photo upload is not available right now.' });
    return;
  }

  const visitor = String(request.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (!limiter.allow(visitor)) {
    send(response, 429, { error: 'Too many uploads. Please try again in a while.' });
    return;
  }

  const declared = Number(request.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
    send(response, 413, { error: 'The picture is too large. Choose a smaller one.' });
    return;
  }
  let bytes;
  try {
    bytes = await readBody(request, MAX_UPLOAD_BYTES);
  } catch {
    send(response, 413, { error: 'The picture is too large. Choose a smaller one.' });
    return;
  }
  const type = detectImageType(bytes);
  if (!type) {
    send(response, 415, { error: 'Only JPEG, PNG or WebP pictures are accepted.' });
    return;
  }

  try {
    const { put } = await import('@vercel/blob');
    const blob = await put('logos/logo.' + type.extension, bytes, {
      access: 'public',
      contentType: type.mime,
      addRandomSuffix: true,
      cacheControlMaxAge: 31536000,
    });
    send(response, 200, { url: blob.url });
  } catch (error) {
    console.error('Logo upload failed:', error?.message || error);
    send(response, 502, { error: 'The picture could not be stored. Please try again.' });
  }
}
