// Browser-local storage, kept separate for every wallet address. Two people who use the same browser, or
// one person who switches wallets, never see each other's drafts or transaction history. Before a wallet
// is connected a separate "guest" bucket is used.
const BASE_KEYS = {
  drafts: 'ammora-blueprint:drafts:v2',
  activity: 'ammora-blueprint:activity:v2',
};

/** Storage owner for a wallet address (lower-cased), or "guest" when no wallet is connected. */
export function ownerKey(address) {
  const value = String(address ?? '').trim().toLowerCase();
  return /^0x[0-9a-f]{40}$/.test(value) ? value : 'guest';
}

const keyFor = (name, owner) => BASE_KEYS[name] + ':' + ownerKey(owner);

// Stored collections are always arrays of objects. Anything else (corrupt JSON,
// a manually edited value, data from another app) falls back to an empty list so
// the UI never crashes on `.map` / `.some`.
function readList(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      : [];
  } catch {
    return [];
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadDrafts = (owner) => readList(keyFor('drafts', owner));
export const loadActivity = (owner) => readList(keyFor('activity', owner));
export const persistDrafts = (items, owner) => write(keyFor('drafts', owner), items);
export const persistActivity = (items, owner) => write(keyFor('activity', owner), items);

export function upsertDraft(items, draft) {
  const exists = items.some((item) => item.id === draft.id);
  const now = new Date().toISOString();
  return exists
    ? items.map((item) => item.id === draft.id
      ? { ...item, ...draft, createdAt: item.createdAt || draft.createdAt || now, updatedAt: now }
      : item)
    : [{ ...draft, createdAt: now, updatedAt: now }, ...items];
}

export function createId() {
  return globalThis.crypto?.randomUUID?.() ?? ('draft-' + Date.now() + '-' + Math.random().toString(16).slice(2));
}
