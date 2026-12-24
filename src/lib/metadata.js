import { isValidTokenSymbol } from './validation.js';

// Token metadata is served by the application itself (api/metadata.js) from the values in the link, so people
// never have to host a JSON file. The link is what the launch stores on-chain; nothing is kept on a server.
export const METADATA_BASE_URL = 'https://blueprint-ammora.vercel.app';
const MAX_NAME = 64;
const MAX_DESCRIPTION = 280;
const MAX_IMAGE_URL = 600;
const MAX_LINK_LENGTH = 2000; // the launch validator accepts at most 2048 characters

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const clean = (value) => String(value ?? '').replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim();

/** Returns a safe https logo address, or an empty string when the value is empty. Throws for anything else. */
export function normalizeImageUrl(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (text.length > MAX_IMAGE_URL || /\s/.test(text)) throw new Error('The logo link must be a single address of at most ' + MAX_IMAGE_URL + ' characters.');
  let url;
  try { url = new URL(text); } catch { throw new Error('The logo link must be a valid https address.'); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
    throw new Error('The logo link must be a valid https address.');
  }
  return url.toString();
}

/** Validates the token fields and returns the metadata document (name, symbol, description, optional image). */
export function buildMetadataDocument({ name, symbol, description, image }) {
  const cleanName = clean(name);
  if (cleanName.length < 2 || cleanName.length > MAX_NAME) throw new Error('The token name must have 2 to ' + MAX_NAME + ' characters.');
  const cleanSymbol = String(symbol ?? '').trim();
  if (!isValidTokenSymbol(cleanSymbol)) throw new Error('The symbol must have 2 to 12 letters or numbers.');
  const cleanDescription = clean(description);
  if (cleanDescription.length > MAX_DESCRIPTION) throw new Error('The description can have at most ' + MAX_DESCRIPTION + ' characters.');
  const cleanImage = normalizeImageUrl(image);
  return {
    name: cleanName,
    symbol: cleanSymbol,
    description: cleanDescription,
    ...(cleanImage ? { image: cleanImage } : {}),
  };
}

/** The https link that the launch stores on-chain and that serves the metadata document. */
export function buildMetadataUri(fields, baseUrl = METADATA_BASE_URL) {
  const document = buildMetadataDocument(fields);
  const params = new URLSearchParams({ n: document.name, s: document.symbol });
  if (document.description) params.set('d', document.description);
  if (document.image) params.set('i', document.image);
  const uri = baseUrl.replace(/\/$/, '') + '/api/metadata?' + params.toString();
  if (uri.length > MAX_LINK_LENGTH) {
    throw new Error('The token details are too long for the metadata link. Use a shorter name or description.');
  }
  return uri;
}

/** Reads the document back from a request's query parameters (used by api/metadata.js). */
export function metadataFromQuery(query) {
  return buildMetadataDocument({ name: query.n, symbol: query.s, description: query.d, image: query.i });
}
