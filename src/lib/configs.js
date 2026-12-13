import {
  getAmmoraV4ConfigAtBlock,
  getAmmoraV4NextConfigId,
  giwaSepoliaAutoRoute,
  giwaSepoliaAutoRouteDeployment,
  resolveAmmoraFinalizedHead,
  verifyAmmoraV4CoreAtBlock,
} from '@ammora-protocol/sdk';
import { getPublicClient } from './ammora.js';
import { configIneligibilityReasons, isPositiveIntegerString } from './validation.js';

const launch = giwaSepoliaAutoRouteDeployment.contracts.launch;

// Each Config needs several contract reads, and the public RPC is paced, so Configs are read in small batches.
export const CONFIG_BATCH_SIZE = 4;
const MAX_BATCHES = 5;
const CACHE_KEY = 'ammora-blueprint:launchable-config:v1';

/**
 * Starts a read-only scan of the V4 Config Registry: one confirmed snapshot, the V4 core identity check
 * and the newest Config ID (the same SDK calls the official `list-configs` example uses).
 */
export async function startConfigScan() {
  const client = getPublicClient();
  const blockNumber = await resolveAmmoraFinalizedHead([client], giwaSepoliaAutoRoute.finality);
  await verifyAmmoraV4CoreAtBlock(client, {
    configRegistry: launch.configRegistry,
    launchFactory: launch.factory,
    graduationAdapter: launch.graduationAdapter,
    feePolicy: launch.feePolicy,
  }, blockNumber);
  const nextConfigId = await getAmmoraV4NextConfigId(client, launch.configRegistry, blockNumber);
  return {
    blockNumber: String(blockNumber),
    cursor: nextConfigId > 1n ? String(nextConfigId - 1n) : '0',
  };
}

/**
 * Reads up to CONFIG_BATCH_SIZE Configs, counting down from `cursor` (newest first). `onItem` is called
 * after each Config so the interface can show progress. A returned cursor of "0" means nothing is left.
 */
export async function readConfigBatch({ blockNumber, cursor }, onItem) {
  const client = getPublicClient();
  const items = [];
  let id = BigInt(cursor);
  while (id >= 1n && items.length < CONFIG_BATCH_SIZE) {
    const entry = await getAmmoraV4ConfigAtBlock(client, launch.configRegistry, id, BigInt(blockNumber));
    const reasons = configIneligibilityReasons(entry);
    const item = {
      configId: String(id),
      usable: reasons.length === 0,
      reasons,
      tokenDecimals: Number(entry?.config?.tokenDecimals ?? 0),
    };
    items.push(item);
    onItem?.(item);
    id -= 1n;
  }
  return { items, cursor: String(id) };
}

/**
 * Finds the newest Config that passes the launch gates (up to MAX_BATCHES batches). `onProgress` receives the
 * number of Configs checked so far. Throws a readable error when none qualifies.
 */
export async function findLaunchableConfigId(onProgress) {
  let state = await startConfigScan();
  let checked = 0;
  for (let round = 0; round < MAX_BATCHES; round += 1) {
    const result = await readConfigBatch(state, () => {
      checked += 1;
      onProgress?.(checked);
    });
    const first = result.items.find((item) => item.usable);
    if (first) return first.configId;
    state = { blockNumber: state.blockNumber, cursor: result.cursor };
    if (state.cursor === '0') break;
  }
  throw new Error('No launchable Config was found in the registry right now. Please try again in a few minutes.');
}

// The last Config that passed inspection is remembered in this browser, so the next launch skips the search.
// It is public registry information, not personal data, and it is verified again before every launch.
export function readCachedConfigId() {
  try {
    const value = window.localStorage.getItem(CACHE_KEY);
    return isPositiveIntegerString(value) ? value : '';
  } catch {
    return '';
  }
}

export function rememberConfigId(configId) {
  try { window.localStorage.setItem(CACHE_KEY, String(configId)); } catch { /* storage unavailable */ }
}

export function forgetConfigId() {
  try { window.localStorage.removeItem(CACHE_KEY); } catch { /* storage unavailable */ }
}
