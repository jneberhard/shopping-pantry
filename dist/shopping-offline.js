export const offlineSessionKey = 'pantry-table-offline-session';
export const shoppingCheckPrefix = accountId => 'pantry-table-shopping-' + encodeURIComponent(accountId) + ':';

export function offlineSession(storage) {
  try {
    const session = JSON.parse(storage.getItem(offlineSessionKey));
    return typeof session?.accountId === 'string' && Number.isFinite(session.expiresAt) ? session : null;
  } catch {
    return null;
  }
}

export function pendingShoppingChecks(storage, accountId) {
  const changes = [];
  const prefix = shoppingCheckPrefix(accountId);
  for (let index = 0; index < storage.length; index++) {
    const entry = storage.key(index);
    if (!entry?.startsWith(prefix)) continue;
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
