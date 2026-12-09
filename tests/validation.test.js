import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKED_CONFIG_HASH,
  GIWA_WETH_ADDRESS,
  configIneligibilityReasons,
  isPositiveIntegerString,
  isValidTokenSymbol,
  validateMetadataUri,
} from '../src/lib/validation.js';

test('metadata URI accepts HTTPS, IPFS and Arweave identifiers', () => {
  assert.equal(validateMetadataUri('https://example.com/token.json'), 'https://example.com/token.json');
  assert.equal(validateMetadataUri('  ipfs://bafybeigdyrzt  '), 'ipfs://bafybeigdyrzt');
  assert.equal(validateMetadataUri('ar://abc123'), 'ar://abc123');
});

test('metadata URI rejects whitespace anywhere inside the value', () => {
  assert.throws(() => validateMetadataUri('https://example.com/my token.json'), /without whitespace/);
  assert.throws(() => validateMetadataUri('ipfs://bafy\tcid'), /without whitespace/);
  assert.throws(() => validateMetadataUri('ipfs://bafy\ncid'), /without whitespace/);
});

test('metadata URI rejects empty, unsupported, credentialed and oversized values', () => {
  assert.throws(() => validateMetadataUri(''), /valid HTTPS URL/);
  assert.throws(() => validateMetadataUri('http://example.com/x.json'), /valid HTTPS URL/);
  assert.throws(() => validateMetadataUri('javascript:alert(1)'), /valid HTTPS URL/);
  assert.throws(() => validateMetadataUri('https://user:pass@example.com/x.json'), /valid HTTPS URL/);
  assert.throws(() => validateMetadataUri('ipfs://'), /valid HTTPS URL/);
  assert.throws(() => validateMetadataUri('ar://?x=1'), /valid HTTPS URL/);
  assert.throws(() => validateMetadataUri('https://example.com/' + 'a'.repeat(2100)), /2048/);
});

test('positive integer strings accept token IDs and reject everything else', () => {
  for (const ok of ['1', '9', '10', '4021', '123456789012345678901234567890']) {
    assert.equal(isPositiveIntegerString(ok), true, ok);
  }
  for (const bad of ['', '0', '01', '-1', '1.5', '1e3', ' 1', '1 ', 'abc', null, undefined]) {
    assert.equal(isPositiveIntegerString(bad), false, String(bad));
  }
});

test('token symbols are 2-12 letters or digits', () => {
  assert.equal(isValidTokenSymbol('BLUE'), true);
  assert.equal(isValidTokenSymbol('a1'), true);
  assert.equal(isValidTokenSymbol('A'), false);
  assert.equal(isValidTokenSymbol('TOOLONGSYMBOL1'), false);
  assert.equal(isValidTokenSymbol('BL UE'), false);
  assert.equal(isValidTokenSymbol('BL-UE'), false);
});

function eligibleEntry(overrides = {}, configOverrides = {}) {
  return {
    configId: 12n,
    enabled: true,
    configHash: '0x' + '11'.repeat(32),
    config: {
      quoteToken: GIWA_WETH_ADDRESS,
      migrationMode: 0,
      migrationBaseThreshold: 0n,
      migrationQuoteThreshold: 10n ** 18n,
      totalSupply: 10n ** 15n,
      tokenDecimals: 6,
      ...configOverrides,
    },
    ...overrides,
  };
}

test('an enabled concentrated WETH Config with a zero base threshold is eligible', () => {
  assert.deepEqual(configIneligibilityReasons(eligibleEntry()), []);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({}, { quoteToken: GIWA_WETH_ADDRESS.toUpperCase().replace('0X', '0x') })), []);
});

test('each unmet launch gate is reported as its own reason', () => {
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({ enabled: false })), ['Disabled']);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({ configId: 6n })), ['Blocked by GIWA policy']);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({ configHash: BLOCKED_CONFIG_HASH })), ['Blocked by GIWA policy']);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({}, { migrationMode: 1 })), ['Not a concentrated Config']);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({}, { quoteToken: '0x' + '22'.repeat(20) })), ['Quote asset is not WETH']);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({}, { migrationBaseThreshold: 5n })), ['Base threshold is not zero']);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({}, { migrationQuoteThreshold: 0n })), ['Supply or quote threshold is zero']);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({}, { tokenDecimals: 18 })), ['Decimals outside 6\u20139']);
});

test('several problems are all listed and malformed data is reported without throwing', () => {
  const reasons = configIneligibilityReasons(eligibleEntry({ enabled: false }, { migrationMode: 1 }));
  assert.deepEqual(reasons, ['Disabled', 'Not a concentrated Config']);
  assert.deepEqual(configIneligibilityReasons(eligibleEntry({}, { totalSupply: 'not-a-number' })), ['Thresholds unreadable']);
  assert.deepEqual(configIneligibilityReasons(null), ['Config data unavailable']);
  assert.deepEqual(configIneligibilityReasons({ enabled: true }), ['Config data unavailable']);
});
