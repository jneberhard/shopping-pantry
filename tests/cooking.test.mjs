import {test} from 'node:test';
import assert from 'node:assert/strict';
import {consumeIngredients,recordCooking,removeCooking,recipesLastCooked} from '../dist/cooking.js';
import {emptyKitchen,mergeKitchen} from '../dist/sync.js';
import {shoppingList} from '../dist/logic.js';
const item=(id,name,quantity,unit='g')=>({id,name,quantity,unit,category:'Other',location:'Pantry',expiry:''});
const recipe={id:'r',name:'Rice bowl',servings:2,ingredients:[{name:'Rice',quantity:200,unit:'g'}]};
const record={id:'h',recipeId:'r',recipeName:'Rice bowl',servings:2,mealId:'m',date:'2026-11-19',notes:''};
function kitchen(){return {...emptyKitchen(),pantry:[item('p','Rice',1,'kg')],recipes:[structuredClone(recipe)],plan:[{id:'m',recipeId:'r',week:'2026-11-16',day:3,slot:'Dinner',servings:2}]};}
test('made meal scales servings, converts units, and saves deduction history',()=>{const original=kitchen();const {state}=recordCooking(original,{...record,servings:4});assert.equal(state.pantry[0].quantity,.6);assert.equal(state.history[0].pantryEffect.deductions[0].quantity,.4);assert.equal(original.pantry[0].quantity,1);});
test('fully used pantry rows leave inventory and duplicate ingredient lines aggregate',()=>{const result=consumeIngredients([item('p','Rice',300)],[...recipe.ingredients,{name:'rice',quantity:100,unit:'g'}],2,2);assert.deepEqual(result.pantry,[]);assert.equal(result.deductions.length,1);assert.equal(result.deductions[0].quantity,300);});
test('stock across multiple packages is deducted without going below zero',()=>{const result=consumeIngredients([item('p1','Rice',50),item('p2',' rice ',100)],recipe.ingredients,2,2);assert.equal(result.pantry.length,0);assert.equal(result.shortages[0].quantity,50);assert.equal(result.deductions.length,2);});
test('unmatched measurement types are reported and left alone',()=>{const result=consumeIngredients([item('p','Rice',1,'cup')],recipe.ingredients,2,2);assert.equal(result.pantry[0].quantity,1);assert.equal(result.deductions.length,0);assert.equal(result.shortages[0].quantity,200);});
test('saving the same meal again or editing notes never consumes twice',()=>{const once=recordCooking(kitchen(),record).state;const repeated=recordCooking(once,{...record,id:'another',notes:'Great dinner'}).state;assert.equal(repeated.pantry[0].quantity,.8);assert.equal(repeated.history.length,1);assert.equal(repeated.history[0].notes,'Great dinner');});
test('changing servings adjusts the previous deduction and undo restores stock',()=>{const once=recordCooking(kitchen(),record).state;const changed=recordCooking(once,{...record,servings:4}).state;assert.equal(changed.pantry[0].quantity,.6);const undone=removeCooking(changed,'h');assert.equal(undone.pantry[0].quantity,1);assert.equal(undone.history.length,0);assert.equal(removeCooking(undone,'h').pantry[0].quantity,1);});
test('undo restores only quantities actually deducted, including depleted rows',()=>{const data=kitchen();data.pantry=[item('p','Rice',50)];const once=recordCooking(data,record).state;assert.equal(once.pantry.length,0);const undone=removeCooking(once,'h');assert.equal(undone.pantry[0].quantity,50);});
test('undo adds to current inventory rather than overwriting later purchases',()=>{const once=recordCooking(kitchen(),record).state;once.pantry[0].quantity+=1;assert.equal(removeCooking(once,'h').pantry[0].quantity,2);});
test('saved ingredient snapshot protects adjustments from subsequent recipe edits',()=>{const once=recordCooking(kitchen(),record).state;once.recipes[0].ingredients[0].quantity=500;assert.equal(recordCooking(once,{...record,servings:4}).state.pantry[0].quantity,.6);});
test('made meals stop generating grocery demand while remaining meals still count',()=>{const data=kitchen();data.pantry=[item('p','Rice',200)];data.plan.push({...data.plan[0],id:'m2',day:4});const once=recordCooking(data,record).state;const list=shoppingList(once.pantry,once.recipes,once.plan,'2026-11-16',once.history);assert.equal(list.length,1);assert.equal(list[0].quantity,200);});
test('concurrent different meals using the same stock require review even for equal totals',()=>{const data=kitchen();const local=recordCooking(data,record).state;const remote=recordCooking(data,{...record,id:'h2',mealId:'m2'}).state;assert.ok(mergeKitchen(data,local,remote).conflicts.some(c=>c.includes('same pantry stock')));});
test('legacy history stays intact and undo makes no retrospective pantry changes',()=>{const data=kitchen();data.history=[record];assert.equal(removeCooking(data,'h').pantry[0].quantity,1);});
test('package sizes allow gram-based recipes to use fractions of cans and undo restores cans',()=>{const data=kitchen();data.recipes[0].ingredients=[{name:'Chickpeas',quantity:600,unit:'g'}];data.pantry=[{...item('can','Chickpeas',2,'can'),packageQuantity:400,packageUnit:'g'}];const cooked=recordCooking(data,record).state;assert.equal(cooked.pantry[0].quantity,.5);assert.equal(removeCooking(cooked,'h').pantry[0].quantity,2);});
test('can-based recipes consume cans directly even when package size is provided',()=>{const pantry=[{...item('can','Chickpeas',2,'can'),packageQuantity:400,packageUnit:'g'}];const result=consumeIngredients(pantry,[{name:'Chickpeas',quantity:1,unit:'can'}],2,2);assert.equal(result.pantry[0].quantity,1);assert.deepEqual(result.shortages,[]);});

test('confirmed quantities use the entered amounts and leave skipped ingredients untouched',()=>{
  const data=kitchen();
  data.recipes[0].ingredients.push({name:'Pesto',quantity:60,unit:'g'});
  data.pantry.push(item('pesto','Pesto',190));
  const {state}=recordCooking(data,record,[125,0]);
  assert.deepEqual(state.pantry.map(p=>p.quantity),[.875,190]);
  assert.equal(state.history[0].pantryEffect.ingredients[1].quantity,0);
  const edited=recordCooking(state,{...record,date:'2026-11-20'}).state;
  assert.equal(edited.pantry[0].quantity,.875);
  assert.equal(edited.history[0].date,'2026-11-20');
  const corrected=recordCooking(edited,{...record,date:'2026-11-20'},[100,60]).state;
  assert.deepEqual(corrected.pantry.map(p=>p.quantity),[.9,130]);
  assert.deepEqual(removeCooking(corrected,'h').pantry.map(p=>p.quantity),[1,190]);
  assert.throws(()=>recordCooking(data,record,[-1,0]),/valid amount/);
  assert.throws(()=>recordCooking(data,record,[100]),/valid amount/);
});
test('last cooked list groups by recipe, using latest date and both sort directions',()=>{
  const other={...record,id:'other',recipeId:'different',recipeName:'Pasta',date:'2026-11-17'};
  const older={...record,id:'older',date:'2026-11-16'};
  const history=[older,other,record];
  assert.deepEqual(recipesLastCooked(history).map(x=>[x.latest.id,x.count]),[['h',2],['other',1]]);
  assert.deepEqual(recipesLastCooked(history,'oldest').map(x=>[x.latest.id,x.count]),[['other',1],['h',2]]);
});
test('marked stock is used first and a fully consumed use-soon flag survives undo',()=>{
  const data=kitchen();
  data.pantry=[item('large','Rice',500),{...item('leftovers','Rice',200),useSoon:true}];
  const cooked=recordCooking(data,record).state;
  assert.deepEqual(cooked.pantry.map(p=>p.id),['large']);
  assert.equal(cooked.history[0].pantryEffect.deductions[0].item.id,'leftovers');
  assert.equal(removeCooking(cooked,'h').pantry.find(p=>p.id==='leftovers').useSoon,true);
});
