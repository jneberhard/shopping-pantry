import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recommendRecipes} from '../dist/recommendations.js';
import {kitchenSchema} from '../lib/kitchen-schema.ts';
import {seed} from '../dist/seed.js';

const ingredient=(name, quantity, unit='g')=>({name,quantity,unit});
const recipe=(id, ingredients, minutes=20)=>({id,name:id,servings:2,minutes,ingredients});

test('ranks ready recipes and recipes short by one or two ingredient names',()=>{
  const pantry=[{...ingredient('Rice',1,'kg'),useSoon:true},ingredient('Eggs',6,'each')];
  const recipes=[
    recipe('Eggs', [ingredient('Eggs',2,'each')],5),
    recipe('Rice', [ingredient('rice',100)],25),
    recipe('Rice Bowl', [ingredient('Rice',150),ingredient('Avocado',1,'each')]),
    recipe('Salad', [ingredient('Spinach',40),ingredient('Cucumber',30)]),
    recipe('Missing Too Much', [ingredient('Chicken',40),ingredient('Yogurt',30),ingredient('Peppers',10)]),
  ];
  const {ready,almost}=recommendRecipes(pantry,recipes);
  assert.deepEqual(ready.map(r=>r.recipe.id),['Rice','Eggs']);
  assert.deepEqual(ready[0].useSoon,['Rice']);
  assert.deepEqual(almost.map(r=>r.missing),[['Avocado'],['Spinach','Cucumber']]);
  assert.equal(pantry[0].quantity,1);
});

test('compares whole-recipe quantities including repeats and known package sizes',()=>{
  const pantry=[{...ingredient('Pesto',1,'jar'),packageQuantity:190,packageUnit:'g',useSoon:true}];
  const enough=recipe('Pasta',[ingredient('pesto',60),ingredient(' Pesto ',130)]);
  const short=recipe('Double Pasta',[ingredient('Pesto',60),ingredient('Pesto',140),ingredient('Pesto',30)]);
  const {ready,almost}=recommendRecipes(pantry,[enough,short]);
  assert.deepEqual(ready.map(r=>r.recipe.id),['Pasta']);
  assert.deepEqual(almost[0].missing,['Pesto']);
  assert.deepEqual(almost[0].useSoon,['Pesto']);
});

test('does not count unavailable, incompatible, or past best-before marked stock',()=>{
  const pantry=[
    {...ingredient('Pesto',1,'jar'),useSoon:true},
    {...ingredient('Pesto',190),expiry:'2026-12-20',useSoon:true},
    {...ingredient('Pesto',0),useSoon:true},
    {...ingredient('Pesto',190),expiry:'2026-12-21'},
  ];
  const enough=recipe('Pasta',[ingredient('Pesto',60)]);
  const short=recipe('Extra Pesto',[ingredient('Pesto',250)]);
  const {ready,almost}=recommendRecipes(pantry,[enough,short],'2026-12-21');
  assert.deepEqual(ready[0].useSoon,[]);
  assert.deepEqual(almost[0].missing,['Pesto']);
  assert.deepEqual(almost[0].useSoon,[]);
});

test('device backups and synced kitchens can preserve use-soon flags',()=>{
  const data=seed();
  data.pantry[0].useSoon=true;
  assert.equal(kitchenSchema.parse(data).pantry[0].useSoon,true);
  assert.equal(kitchenSchema.safeParse(data).success,true); // neighboring legacy rows omit it
  data.pantry[0].useSoon='true';
  assert.equal(kitchenSchema.safeParse(data).success,false);
});
