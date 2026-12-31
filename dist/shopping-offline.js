export const offlineSessionKey = 'pantry-table-offline-session';
export const shoppingCheckPrefix = (accountId, kitchenId) =>
  'pantry-table-shopping-' + encodeURIComponent(accountId) + ':' + (kitchenId ? encodeURIComponent(kitchenId) + ':' : '');
export const sharedCachePrefix = accountId => 'pantry-table-shared-' + encodeURIComponent(accountId) + ':';
export const kitchenAccessEvent = 'pantry-table-kitchen-access';
export function storageKeys(storage) {
  return Array.from({ length: storage.length ?? 0 }, (_, index) => storage.key(index)).filter(Boolean);
}

export function offlineSession(storage) {
  try {
    const session = JSON.parse(storage.getItem(offlineSessionKey));
    if (typeof session?.accountId !== 'string' || !Number.isFinite(session.expiresAt)) return null;
    if (session.kitchenId != null && (typeof session.kitchenId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(session.kitchenId))) return null;
    return { ...session, kitchenId: session.kitchenId ?? null };
  } catch {
    return null;
  }
}

export function pendingShoppingChecks(storage, accountId, kitchenId) {
  const changes = [];
  const prefix = shoppingCheckPrefix(accountId, kitchenId);
  for (const entry of storageKeys(storage)) {
    if (!entry.startsWith(prefix) || entry.slice(prefix.length).includes(':')) continue;
    try {
      const { key, checked, order } = JSON.parse(storage.getItem(entry));
      if (typeof key === 'string' && typeof checked === 'boolean' && Number.isFinite(order)) {
        changes.push({ entry, key, checked, order });
      }
    } catch {
      // Ignore an unreadable cache entry without blocking the rest of the list.
    }
  }
  return changes.sort((a, b) => a.order - b.order || a.entry.localeCompare(b.entry));
}

export function applyShoppingChecks(checked, changes) {
  const result = new Set(checked);
  for (const change of changes) {
    if (change.checked) result.add(change.key);
    else result.delete(change.key);
  }
  return [...result];
}
