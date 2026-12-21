import {test} from 'node:test';
import assert from 'node:assert/strict';
import {barcodeKey,barcodeDefaults,addBarcodeStock,removeBarcodeStock} from '../dist/barcodes.js';
import {emptyKitchen,mergeKitchen} from '../dist/sync.js';
import {kitchenSchema} from '../lib/kitchen-schema.ts';
import {putAwayPurchases} from '../dist/purchases.js';

const code=barcodeKey('036000291452');
const pesto={id:'pesto',barcode:code,name:'Pesto',quantity:2,unit:'jar',category:'Other',location:'Fridge',expiry:'',packageQuantity:190,packageUnit:'g'};
test('retail barcode aliases preserve leading zeros and validate check digits',()=>{
  assert.equal(code,'00036000291452');
  assert.equal(barcodeKey('0 036000-291452'),code);
  assert.equal(barcodeKey('036000291453'),null);
  assert.equal(barcodeKey('00000000'),null);
  assert.equal(barcodeKey('https://036000291452'),null);
  assert.equal(barcodeKey('96385074'),'00000096385074');
  assert.equal(barcodeKey('04252614','UPC_E'),barcodeKey('042100005264'));
  assert.ok(barcodeKey('04252614','UPC_E'));
});
test('scanning does not mutate stock and compatible additions combine only within the selected batch',()=>{
  const initial=emptyKitchen();
  const first=addBarcodeStock(initial,pesto);
  const second=addBarcodeStock(first,{...pesto,id:'pesto-2',quantity:1});
  const third=addBarcodeStock(second,{...pesto,id:'pesto-3',location:'Pantry'});
  assert.deepEqual(initial.pantry,[]);
  assert.deepEqual(third.pantry.map(p=>[p.location,p.quantity]),[['Fridge',3],['Pantry',2]]);
  assert.equal(barcodeDefaults(third,code).packageQuantity,190);
});
test('removal limits the amount to the chosen linked row and remembers empty products',()=>{
  const first=addBarcodeStock(emptyKitchen(),pesto);
  assert.throws(()=>removeBarcodeStock(first,code,'pesto',3));
  assert.throws(()=>removeBarcodeStock(first,barcodeKey('96385074'),'pesto',1));
  const partial=removeBarcodeStock(first,code,'pesto',1);
  const empty=removeBarcodeStock(partial,code,'pesto',1);
  assert.equal(partial.pantry[0].quantity,1);
  assert.equal(empty.pantry.length,0);
  assert.equal(barcodeDefaults(empty,code).name,'Pesto');
});
test('older backups work; the database validates synced product metadata and rejects duplicate codes',()=>{
  const legacy=emptyKitchen(); delete legacy.barcodeProducts;
  assert.ok(kitchenSchema.safeParse(legacy).success);
  const first=addBarcodeStock(legacy,pesto);
  assert.equal(kitchenSchema.parse(first).pantry[0].barcode,code);
  assert.equal(kitchenSchema.parse(first).barcodeProducts[0].packageUnit,'g');
  assert.equal(kitchenSchema.safeParse({...first,barcodeProducts:[...first.barcodeProducts,...first.barcodeProducts]}).success,false);
  assert.equal(kitchenSchema.safeParse({...first,pantry:[{...pesto,barcode:'11111111111111'}]}).success,false);
  assert.deepEqual(mergeKitchen(legacy,first,legacy).state.barcodeProducts,first.barcodeProducts);
});
test('ordinary shopping receipts never silently acquire a retail barcode',()=>{
  const first=addBarcodeStock(emptyKitchen(),{...pesto,packageQuantity:null,packageUnit:null});
  const {state}=putAwayPurchases(first,'2026-12-21',[{name:'Pesto',location:'Fridge',unit:'jar',quantity:1,key:'pesto'}],()=> 'new');
  assert.equal(state.pantry[0].quantity,2);
  assert.equal(state.pantry[1].barcode,undefined);
});
