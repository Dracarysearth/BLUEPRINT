// Pure input validation helpers. Kept free of SDK, wallet and browser imports so
// they can be unit-tested with `node --test`.

export const MAX_METADATA_URI_LENGTH = 2048;

const INVALID_METADATA_URI = 'Metadata URI must contain a valid HTTPS URL, IPFS content identifier or Arweave transaction identifier.';

/** Returns the trimmed metadata URI or throws a user-readable Error. */
export function validateMetadataUri(value) {
  const uri = String(value ?? '').trim();
  if (uri.length > MAX_METADATA_URI_LENGTH || /\s/.test(uri)) {
    throw new Error('Metadata URI must be a valid URI no longer than ' + MAX_METADATA_URI_LENGTH + ' characters, without whitespace.');
  }
  if (/^https:\/\//i.test(uri)) {
    let parsed;
    try {
      parsed = new URL(uri);
    } catch {
      throw new Error(INVALID_METADATA_URI);
    }
    if (!parsed.hostname || parsed.username || parsed.password) throw new Error(INVALID_METADATA_URI);
  } else if (/^ipfs:\/\//i.test(uri)) {
    if (!uri.slice(7).split(/[?#]/)[0]) throw new Error(INVALID_METADATA_URI);
  } else if (/^ar:\/\//i.test(uri)) {
    if (!uri.slice(5).split(/[?#]/)[0]) throw new Error(INVALID_METADATA_URI);
  } else {
    throw new Error(INVALID_METADATA_URI);
  }
  return uri;
}

/** True for canonical positive integers such as "1" or "4021" (no sign, no leading zero, no decimals). */
export function isPositiveIntegerString(value) {
  return /^[1-9]\d*$/.test(String(value ?? ''));
}

export function isValidTokenSymbol(value) {
  return /^[A-Za-z0-9]{2,12}$/.test(String(value ?? '').trim());
}

export const GIWA_WETH_ADDRESS = '0x4200000000000000000000000000000000000006';
export const BLOCKED_CONFIG_ID = '6';
export const BLOCKED_CONFIG_HASH = '0x6048908774397e0691bb0e19f72dabb790eb0d892d6081d3622b39e7f738e667';

/**
 * Why a V4 Config cannot be used by this workspace's launch path (an empty list means it can).
 * Mirrors the launch gates: enabled, not the affected Config, concentrated migration, WETH quote asset,
 * zero base threshold, positive quote threshold and supply, token decimals 6-9. The full on-chain
 * inspection still runs before any launch; this only helps people find a Config worth inspecting.
 */
export function configIneligibilityReasons(entry) {
  const config = entry?.config;
  if (!config) return ['Config data unavailable'];
  const reasons = [];
  if (!entry.enabled) reasons.push('Disabled');
  if (String(entry.configId) === BLOCKED_CONFIG_ID || String(entry.configHash ?? '').toLowerCase() === BLOCKED_CONFIG_HASH) {
    reasons.push('Blocked by GIWA policy');
  }
  if (Number(config.migrationMode) !== 0) reasons.push('Not a concentrated Config');
  if (String(config.quoteToken ?? '').toLowerCase() !== GIWA_WETH_ADDRESS) reasons.push('Quote asset is not WETH');
  let baseThreshold;
  let quoteThreshold;
  let totalSupply;
  try {
    baseThreshold = BigInt(config.migrationBaseThreshold);
    quoteThreshold = BigInt(config.migrationQuoteThreshold);
    totalSupply = BigInt(config.totalSupply);
  } catch {
    reasons.push('Thresholds unreadable');
    return reasons;
  }
  if (baseThreshold !== 0n) reasons.push('Base threshold is not zero');
  if (quoteThreshold <= 0n || totalSupply <= 0n) reasons.push('Supply or quote threshold is zero');
  const decimals = Number(config.tokenDecimals);
  if (!Number.isInteger(decimals) || decimals < 6 || decimals > 9) reasons.push('Decimals outside 6\u20139');
  return reasons;
}
