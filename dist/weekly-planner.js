import {consumeIngredients} from './cooking.js';
import {dateKey} from './logic.js';
import {assessRecipes} from './recommendations.js';

export function planningDate(week, day) {
  const date = new Date(week + 'T12:00:00');
  date.setDate(date.getDate() + day);
  return dateKey(date);
}

export function openDinnerDays(plan, week, today) {
  const occupied = new Set(plan.filter(meal => meal.week === week && meal.slot === 'Dinner').map(meal => meal.day));
  return Array.from({length: 7}, (_, day) => day)
    .filter(day => !occupied.has(day) && planningDate(week, day) >= today);
}

function reserveMeal(pantry, recipe, servings, date) {
  const available = pantry.filter(item => item.quantity > 0 && (!item.expiry || item.expiry >= date));
  const {deductions} = consumeIngredients(available, recipe.ingredients, recipe.servings, servings);
  const used = new Map(deductions.map(({item, quantity}) => [item.id, quantity]));
  return pantry.map(item => used.has(item.id)
    ? {...item, quantity: Math.max(0, item.quantity - used.get(item.id))}
    : item);
}

function remainingPantry(state, week, today) {
  const completed = new Set(state.history.map(record => record.mealId).filter(Boolean));
  const recipes = new Map(state.recipes.map(recipe => [recipe.id, recipe]));
  const slotOrder = {Breakfast: 0, Lunch: 1, Dinner: 2};
  const planned = state.plan.filter(meal => meal.week === week && !completed.has(meal.id) && planningDate(week, meal.day) >= today)
    .sort((a, b) => a.day - b.day || slotOrder[a.slot] - slotOrder[b.slot]);
  let pantry = [...state.pantry].sort((a, b) => (a.expiry || '9999-12-31').localeCompare(b.expiry || '9999-12-31'));
  for (const meal of planned) {
    const recipe = recipes.get(meal.recipeId);
    if (recipe) pantry = reserveMeal(pantry, recipe, meal.servings, planningDate(week, meal.day));
  }
  return pantry;
}

function rankedDinners(pantry, recipes, date) {
  return assessRecipes(pantry, recipes, date).sort((a, b) =>
    b.useSoon.length - a.useSoon.length || a.missing.length - b.missing.length ||
    a.recipe.minutes - b.recipe.minutes || a.recipe.name.localeCompare(b.recipe.name) ||
    a.recipe.id.localeCompare(b.recipe.id));
}

export function suggestDinners(state, week, today) {
  let pantry = remainingPantry(state, week, today);
  const availableRecipes = new Map(state.recipes.map(recipe => [recipe.id, recipe]));
  const dinners = [];
  for (const day of openDinnerDays(state.plan, week, today).slice(0, 3)) {
    const date = planningDate(week, day);
    const choice = rankedDinners(pantry, [...availableRecipes.values()], date)[0];
    if (!choice?.useSoon.length) break;
    const {recipe} = choice;
    dinners.push({day, recipeId: recipe.id, included: true});
    availableRecipes.delete(recipe.id);
    pantry = reserveMeal(pantry, recipe, recipe.servings, date);
  }
  return dinners;
}

export function reviewDinners(state, week, today, choices) {
  let pantry = remainingPantry(state, week, today);
  return [...choices].sort((a, b) => a.day - b.day).map(choice => {
    const date = planningDate(week, choice.day);
    const options = rankedDinners(pantry, state.recipes, date);
    const selected = options.find(option => option.recipe.id === choice.recipeId);
    if (selected && choice.included) {
      pantry = reserveMeal(pantry, selected.recipe, selected.recipe.servings, date);
    }
    return {...choice, date, selected, options};
  });
}

export function dinnerEntries(state, week, today, choices) {
  const open = new Set(openDinnerDays(state.plan, week, today));
  const recipes = new Map(state.recipes.map(recipe => [recipe.id, recipe]));
  const entries = [];
  for (const {day, recipeId, included} of choices) {
    if (!included) continue;
    const recipe = recipes.get(recipeId);
    if (!open.has(day) || !recipe) return null;
    open.delete(day);
    entries.push({week, day, slot: 'Dinner', recipeId, servings: recipe.servings});
  }
  return entries;
}
