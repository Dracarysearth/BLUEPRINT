import test from 'node:test';
import assert from 'node:assert/strict';
import {
  METADATA_BASE_URL,
  buildMetadataDocument,
  buildMetadataUri,
  metadataFromQuery,
  normalizeImageUrl,
} from '../src/lib/metadata.js';
import { validateMetadataUri } from '../src/lib/validation.js';
import handler from '../api/metadata.js';

function call(url) {
  const headers = {};
  const response = {
    statusCode: 0,
    setHeader(key, value) { headers[key.toLowerCase()] = value; },
    end(body) { response.body = body; },
  };
  handler({ url }, response);
  return { response, headers };
}

test('the metadata link round-trips name, symbol, description and logo', () => {
  const fields = { name: 'Blue Current', symbol: 'BLUE', description: 'A test token', image: 'https://example.com/logo.png' };
  const uri = buildMetadataUri(fields);
  assert.ok(uri.startsWith(METADATA_BASE_URL + '/api/metadata?'));
  const query = Object.fromEntries(new URL(uri).searchParams);
  assert.deepEqual(metadataFromQuery(query), {
    name: 'Blue Current', symbol: 'BLUE', description: 'A test token', image: 'https://example.com/logo.png',
  });
});

test('the generated link passes the launch validator and stays short', () => {
  const uri = buildMetadataUri({ name: 'Blue Current', symbol: 'BLUE', description: 'x'.repeat(280), image: 'https://example.com/' + 'a'.repeat(200) });
  assert.equal(validateMetadataUri(uri), uri);
  assert.ok(uri.length < 2048);
});

test('the logo is optional and the description is optional', () => {
  const doc = buildMetadataDocument({ name: 'Blue Current', symbol: 'BLUE' });
  assert.deepEqual(doc, { name: 'Blue Current', symbol: 'BLUE', description: '' });
  assert.ok(!buildMetadataUri({ name: 'Blue Current', symbol: 'BLUE' }).includes('i='));
});

test('invalid names, symbols, descriptions and logos are rejected', () => {
  assert.throws(() => buildMetadataDocument({ name: 'A', symbol: 'BLUE' }), /token name/);
  assert.throws(() => buildMetadataDocument({ name: 'x'.repeat(65), symbol: 'BLUE' }), /token name/);
  assert.throws(() => buildMetadataDocument({ name: 'Blue', symbol: 'B' }), /symbol/);
  assert.throws(() => buildMetadataDocument({ name: 'Blue', symbol: 'BL UE' }), /symbol/);
  assert.throws(() => buildMetadataDocument({ name: 'Blue', symbol: 'BLUE', description: 'x'.repeat(281) }), /description/);
  assert.throws(() => buildMetadataDocument({ name: 'Blue', symbol: 'BLUE', image: 'http://example.com/a.png' }), /https/);
  assert.throws(() => buildMetadataDocument({ name: 'Blue', symbol: 'BLUE', image: 'javascript:alert(1)' }), /https/);
  assert.throws(() => buildMetadataDocument({ name: 'Blue', symbol: 'BLUE', image: 'https://user:pw@example.com/a.png' }), /https/);
  assert.equal(normalizeImageUrl(''), '');
  assert.equal(normalizeImageUrl('   '), '');
});

test('a small embedded JPEG logo is accepted and survives the metadata link', () => {
  const jpeg = 'data:image/jpeg;base64,' + 'A'.repeat(700) + '+/==';
  assert.equal(normalizeImageUrl(jpeg), jpeg);
  const uri = buildMetadataUri({ name: 'Blue Current', symbol: 'BLUE', image: jpeg });
  assert.ok(uri.length <= 2000);
  assert.equal(validateMetadataUri(uri), uri);
  const doc = metadataFromQuery(Object.fromEntries(new URL(uri).searchParams));
  assert.equal(doc.image, jpeg);
});

test('other embedded pictures, scripts and oversized logos are rejected', () => {
  assert.throws(() => normalizeImageUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), /JPEG/);
  assert.throws(() => normalizeImageUrl('data:image/png;base64,AAAA'), /JPEG/);
  assert.throws(() => normalizeImageUrl('data:text/html;base64,PHNjcmlwdD4='), /JPEG/);
  assert.throws(() => normalizeImageUrl('data:image/jpeg;base64,' + 'A'.repeat(1300)), /JPEG/);
  assert.throws(() => normalizeImageUrl('data:image/jpeg;base64,not base64!'), /JPEG/);
});

test('a link that would exceed the on-chain limit is refused with a clear message', () => {
  const jpeg = 'data:image/jpeg;base64,' + 'A'.repeat(1150);
  assert.throws(
    () => buildMetadataUri({ name: '\u00e9'.repeat(64), symbol: 'BLUE', description: '\u00e9'.repeat(280), image: jpeg }),
    /too long/,
  );
});

test('control characters and extra spaces are removed from text fields', () => {
  const doc = buildMetadataDocument({ name: '  Blue\n\tCurrent  ', symbol: 'BLUE', description: 'a\u0000b   c' });
  assert.equal(doc.name, 'Blue Current');
  assert.equal(doc.description, 'a b c');
});

test('the endpoint returns the document as JSON with safe headers', () => {
  const uri = buildMetadataUri({ name: 'Blue Current', symbol: 'BLUE', image: 'https://example.com/logo.png' });
  const { response, headers } = call(new URL(uri).pathname + new URL(uri).search);
  assert.equal(response.statusCode, 200);
  assert.match(headers['content-type'], /application\/json/);
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.deepEqual(JSON.parse(response.body), { name: 'Blue Current', symbol: 'BLUE', description: '', image: 'https://example.com/logo.png' });
});

test('the endpoint refuses invalid requests without echoing HTML', () => {
  const { response, headers } = call('/api/metadata?n=A&s=BLUE');
  assert.equal(response.statusCode, 400);
  assert.match(headers['content-type'], /application\/json/);
  assert.equal(headers['cache-control'], 'no-store');
  assert.ok(JSON.parse(response.body).error);
  assert.equal(call('/api/metadata').response.statusCode, 400);
});
