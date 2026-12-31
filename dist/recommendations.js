import {base, normalize, stockFor} from './logic.js';

const tolerance = 1e-8;

export function assessRecipes(pantry, recipes, today) {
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

  const assessments = [];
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
    assessments.push({recipe, missing: [...missing.values()], useSoon: [...useSoon.values()]});
  }
  return assessments;
}

export function recommendRecipes(pantry, recipes, today) {
  const assessments = assessRecipes(pantry, recipes, today);
  const priority = (a, b) =>
    b.useSoon.length - a.useSoon.length || a.recipe.minutes - b.recipe.minutes ||
    a.recipe.name.localeCompare(b.recipe.name) || a.recipe.id.localeCompare(b.recipe.id);
  return {
    ready: assessments.filter(row => row.missing.length === 0).sort(priority),
    almost: assessments.filter(row => row.missing.length > 0 && row.missing.length <= 2)
      .sort((a, b) => a.missing.length - b.missing.length || priority(a, b)),
  };
}
