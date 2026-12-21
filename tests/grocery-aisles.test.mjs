import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groceryAisle,groupedGroceries} from '../dist/grocery-aisles.js';
import {putAwayPurchases} from '../dist/purchases.js';
import {emptyKitchen} from '../dist/sync.js';
import {kitchenSchema} from '../lib/kitchen-schema.ts';

test('groups planned items and extras by aisle without changing check keys or quantities',()=>{
  const names=['Milk','Cherry tomatoes','Canned black beans','Frozen blueberries','Chicken breast','Bread','Brown rice','Pesto','A mystery item'];
  const rows=names.map((name,i)=>({name,key:'k'+i,unit:'each',quantity:i+1}));
  const aisles=groupedGroceries(rows,[]);
  assert.deepEqual(aisles.map(a=>a.label),['Fruits & vegetables','Dairy & eggs','Meat, seafood & proteins','Bakery & bread','Grains & pasta','Canned goods','Pantry staples','Frozen','Other']);
  assert.equal(aisles[0].rows[0],rows[1]);
  assert.equal(aisles[5].rows[0],rows[2]);
  assert.equal(aisles.flatMap(g=>g.rows).length,rows.length);
});
test('manual selections override inference; known pantry categories classify unusual ingredients',()=>{
  const pantry=[{name:'Specialty Ingredient',category:'Dairy & eggs'}];
  assert.equal(groceryAisle({name:'specialty ingredient'},pantry),'Dairy & eggs');
  assert.equal(groceryAisle({name:'Tomatoes',unit:'can'},[]),'Canned goods');
  assert.equal(groceryAisle({name:'Tomatoes',unit:'can',manual:true,category:'Other'},[]),'Other');
  assert.equal(groceryAisle({name:'Coconut milk',unit:'each'},[]),'Staples');
  assert.deepEqual(groupedGroceries([],pantry),[]);
});
test('choosing an aisle survives validation and put-away without changing location or key behavior',()=>{
  const row={id:'extra1',key:'extra-extra1',name:'Mystery',quantity:2,unit:'each',week:'2026-12-21',manual:true,category:'Dairy & eggs'};
  const state=kitchenSchema.parse({...emptyKitchen(),custom:[row],checked:['2026-12-21|extra-extra1']});
  const result=putAwayPurchases(state,row.week,[{...row,location:'Fridge'}],()=> 'new');
  assert.equal(result.state.pantry[0].category,'Dairy & eggs');
  assert.equal(result.state.pantry[0].location,'Fridge');
  assert.deepEqual(result.state.custom,[]);
  assert.deepEqual(result.state.checked,[]);
});
