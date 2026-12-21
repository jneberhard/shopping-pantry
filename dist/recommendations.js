import {base, normalize, stockFor} from './logic.js';

const tolerance = 1e-8;

export function recommendRecipes(pantry, recipes, today) {
  const stockByName = new Map();
  for (const item of pantry) {
    if (item.quantity <= 0 || (today && item.expiry && item.expiry < today)) continue;
    const key = normalize(item.name);
    const rows = stockByName.get(key) || [];
    rows.push(item);
    stockByName.set(key, rows);
  }
  for (const rows of stockByName.values()) {
    rows.sort((a, b) => Number(b.useSoon === true) - Number(a.useSoon === true));
  }

  const ready = [], almost = [];
  for (const recipe of recipes) {
    const remainingByRow = new Map();
    const missing = new Map(), useSoon = new Map();
    for (const ingredient of recipe.ingredients) {
      const key = normalize(ingredient.name);
      const target = base(ingredient.quantity, ingredient.unit);
      let remaining = target.quantity;
      for (const row of stockByName.get(key) || []) {
        if (remaining <= tolerance) break;
        const quantity = remainingByRow.get(row) ?? row.quantity;
        if (quantity <= 0) continue;
        const available = stockFor({...row, quantity}, ingredient.unit);
        if (available.dimension !== target.dimension || available.quantity <= 0) continue;
        const used = Math.min(remaining, available.quantity);
        if (used <= tolerance) continue;
        remainingByRow.set(row, Math.max(0, quantity - used / available.factor));
        remaining -= used;
        if (row.useSoon === true) useSoon.set(key, row.name);
      }
      if (remaining > tolerance) missing.set(key, ingredient.name);
    }
    const result = {recipe, missing: [...missing.values()], useSoon: [...useSoon.values()]};
    if (missing.size === 0) ready.push(result);
    else if (missing.size <= 2) almost.push(result);
  }

  const priority = (a, b) =>
    b.useSoon.length - a.useSoon.length || a.recipe.minutes - b.recipe.minutes ||
    a.recipe.name.localeCompare(b.recipe.name) || a.recipe.id.localeCompare(b.recipe.id);
  return {
    ready: ready.sort(priority),
    almost: almost.sort((a, b) => a.missing.length - b.missing.length || priority(a, b)),
  };
}
