import { metadataFromQuery } from '../src/lib/metadata.js';

// Serves a token's metadata document from the values in the request, so no file has to be hosted or stored.
export default function handler(request, response) {
  try {
    const url = new URL(request.url, 'https://blueprint.invalid');
    const document = metadataFromQuery(Object.fromEntries(url.searchParams));
    response.statusCode = 200;
    response.setHeader('content-type', 'application/json; charset=utf-8');
    response.setHeader('cache-control', 'public, max-age=31536000, immutable');
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('access-control-allow-origin', '*');
    response.end(JSON.stringify(document));
  } catch (error) {
    response.statusCode = 400;
    response.setHeader('content-type', 'application/json; charset=utf-8');
    response.setHeader('cache-control', 'no-store');
    response.end(JSON.stringify({ error: error?.message || 'Invalid metadata request.' }));
  }
}
