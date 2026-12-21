import test from 'node:test';
import assert from 'node:assert/strict';
import {shoppingList} from '../dist/logic.js';
import {purchaseLocation,putAwayPurchases} from '../dist/purchases.js';

const week='2026-12-21',nextWeek='2026-12-28';
const pesto={key:'pesto|mass',name:'Pesto',unit:'g',quantity:190,location:'Fridge'};
const extra={id:'coffee',key:'extra-coffee',name:'Coffee',unit:'g',quantity:300,location:'Pantry',manual:true,week};
const item={id:'stock',name:'pesto',unit:'g',quantity:10,category:'Staples',location:'Pantry',expiry:''};
const key=(w,row)=>w+'|'+row.key;
const kitchen={pantry:[item],custom:[extra,{...extra,id:'next-coffee',week:nextWeek}],checked:[key(week,pesto),key(week,extra),key(nextWeek,pesto),week+'|bread']};

test('putting away the actual amount covers the recipe and leaves stock in the chosen location',()=>{
  const plans=[{week,id:'meal',recipeId:'pasta',servings:1}];
  const recipes=[{id:'pasta',name:'Pesto pasta',servings:1,ingredients:[{name:'Pesto',unit:'g',quantity:70}]}];
  assert.equal(shoppingList(kitchen.pantry,recipes,plans,week)[0].quantity,60);
  const {state}=putAwayPurchases(kitchen,week,[pesto],()=> 'jar');
  assert.deepEqual(state.pantry,[item,{id:'jar',name:'Pesto',unit:'g',quantity:190,category:'Other',location:'Fridge',expiry:''}]);
  assert.equal(shoppingList(state.pantry,recipes,plans,week).length,0);
  assert.equal(kitchen.pantry.length,1);
});

test('matching on location and unit preserves all other stock and its metadata',()=>{
  const stock={...item,id:'stock-fridge',location:'Fridge',expiry:'2026-12-24'};
  const {state}=putAwayPurchases({...kitchen,pantry:[item,stock]},week,[pesto]);
  assert.deepEqual(state.pantry,[item,{...stock,quantity:200}]);
  assert.equal(purchaseLocation([stock],pesto),'Fridge');
  assert.equal(purchaseLocation([],pesto),'Pantry');
});

test('new packages of unknown size do not inherit the capacity of existing packages',()=>{
  const stock={...item,quantity:1,unit:'jar',packageQuantity:100,packageUnit:'g'};
  const {state}=putAwayPurchases({...kitchen,pantry:[stock]},week,[{...pesto,unit:'jar',quantity:1,location:'Pantry'}],()=> 'new-jar');
  assert.equal(state.pantry[0].packageQuantity,100);
  assert.equal(state.pantry[0].quantity,1);
  assert.equal(state.pantry[1].packageQuantity,undefined);
});

test('only confirmed shopping rows for the current week are cleared',()=>{
  let id=0;
  const {state}=putAwayPurchases(kitchen,week,[pesto,extra],()=> 'new-'+(++id));
  assert.deepEqual(state.checked,[key(nextWeek,pesto),week+'|bread']);
  assert.deepEqual(state.custom,[kitchen.custom[1]]);
  assert.equal(state.pantry.at(-1).quantity,300);
});

test('invalid quantity, storage location, or resulting total prevents the entire batch',()=>{
  for(const changes of [{quantity:0},{quantity:-1},{quantity:Infinity},{location:'Garage'},{quantity:1000000,location:'Pantry'}]){
    const result=putAwayPurchases(kitchen,week,[extra,{...pesto,...changes}]);
    assert.equal(typeof result.error,'string');
    assert.equal(result.state,undefined);
    assert.deepEqual(kitchen.pantry,[item]);
    assert.equal(kitchen.checked.length,4);
  }
});
