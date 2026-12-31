import {test} from 'node:test';
import assert from 'node:assert/strict';
import {shoppingList} from '../dist/logic.js';
import {dinnerEntries, openDinnerDays, reviewDinners, suggestDinners} from '../dist/weekly-planner.js';

const week = '2027-01-04';
const stock = (id, name, quantity, unit='g', extra={}) => ({id, name, quantity, unit, ...extra});
const recipe = (id, ingredients, servings=2) => ({id, name:id, ingredients, servings, minutes:20});
const ingredient = (name, quantity, unit='g') => ({name, quantity, unit});
const meal = (day, slot, recipeId, servings=2) => ({id:'existing-'+day+'-'+slot, week, day, slot, recipeId, servings});
const kitchen = (values={}) => ({pantry:[], recipes:[], plan:[], history:[], ...values});

test('finds only upcoming empty dinner slots in the selected week', () => {
  const plan = [meal(2, 'Dinner', 'lentils'), meal(3, 'Lunch', 'lentils')];
  assert.deepEqual(openDinnerDays(plan, week, '2027-01-06'), [3, 4, 5, 6]);
  assert.deepEqual(openDinnerDays(plan, week, '2027-01-11'), []);
});

test('ranks distinct Use Soon dinners without promising the same marked stock twice', () => {
  const state = kitchen({
    pantry: [
      stock('pesto', 'Pesto', 1, 'jar', {useSoon:true, packageQuantity:100, packageUnit:'g'}),
      stock('spinach', 'Spinach', 30, 'g', {useSoon:true}),
    ],
    recipes: [
      recipe('A pasta', [ingredient('Pesto', 100)]),
      recipe('B bowl', [ingredient('Pesto', 100)]),
      recipe('C salad', [ingredient('Spinach', 30), ingredient('Lemon', 1, 'each')]),
    ],
  });
  const choices = suggestDinners(state, week, week);
  assert.deepEqual(choices.map(({day, recipeId}) => [day, recipeId]), [[0, 'A pasta'], [1, 'C salad']]);
  assert.deepEqual(reviewDinners(state, week, week, choices).map(row => row.selected.useSoon), [['Pesto'], ['Spinach']]);
  assert.equal(state.pantry[0].quantity, 1);
  assert.deepEqual(state.plan, []);
});

test('reserves scaled planned meals, skips cooked meals, and checks expiry for each dinner date', () => {
  const state = kitchen({
    pantry: [
      stock('beans', 'Beans', 70, 'g', {useSoon:true}),
      stock('greens', 'Greens', 60, 'g', {useSoon:true, expiry:'2027-01-05'}),
    ],
    recipes: [
      recipe('Bean soup', [ingredient('Beans', 40)]),
      recipe('Greens dinner', [ingredient('Greens', 30)]),
    ],
    plan: [meal(1, 'Dinner', 'Bean soup'), meal(4, 'Lunch', 'Bean soup', 4)],
  });
  const choices = suggestDinners(state, week, '2027-01-05');
  assert.deepEqual(choices, []);
  state.history = [{mealId:'existing-4-Lunch'}];
  const cooked = suggestDinners(state, week, '2027-01-05');
  assert.deepEqual(cooked.map(({day, recipeId}) => [day, recipeId]), [[2, 'Bean soup']]);
  state.plan = [meal(4, 'Dinner', 'Greens dinner')];
  assert.deepEqual(suggestDinners(state, week, week).map(row => row.recipeId), ['Bean soup','Greens dinner']);
});

test('swapping or skipping changes only the accepted dinners and their computed groceries', () => {
  const state = kitchen({
    pantry: [stock('rice', 'Rice', 100, 'g', {useSoon:true})],
    recipes: [
      recipe('A rice', [ingredient('Rice', 75)]),
      recipe('B rice', [ingredient('Rice', 25), ingredient('Peppers', 1, 'each')]),
      recipe('Flatbread', [ingredient('Flour', 25)], 4),
    ],
    plan: [meal(3, 'Dinner', 'Flatbread')],
  });
  const choices = suggestDinners(state, week, week);
  assert.equal(choices.length, 2);
  choices[0].recipeId = 'Flatbread';
  choices[1].included = false;
  const entries = dinnerEntries(state, week, week, choices);
  assert.deepEqual(entries, [{week, day:0, slot:'Dinner', recipeId:'Flatbread', servings:4}]);
  const groceries = shoppingList(state.pantry, state.recipes, [...state.plan, ...entries], week);
  assert.deepEqual(groceries.map(row => [row.name,row.quantity]), [['Flour', 37.5]]);
  assert.deepEqual(state.plan, [meal(3, 'Dinner', 'Flatbread')]);
});

test('refuses a batch if a dinner slot was filled, duplicated, or its recipe no longer exists', () => {
  const state = kitchen({plan:[meal(1, 'Dinner', 'soup')], recipes:[recipe('soup', [ingredient('Carrots', 50)])]});
  const valid = {day:0, recipeId:'soup', included:true};
  assert.equal(dinnerEntries(state, week, week, [valid,{...valid,day:1}]), null);
  assert.equal(dinnerEntries(state, week, week, [valid,{...valid,recipeId:'removed',day:2}]), null);
  assert.equal(dinnerEntries(state, week, week, [valid,valid]), null);
  assert.deepEqual(dinnerEntries(state, week, week, [{...valid,included:false}]), []);
});
