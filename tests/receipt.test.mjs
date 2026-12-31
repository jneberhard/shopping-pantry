import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReceipt,addReceiptItems,maxReceiptItems} from '../dist/receipt.js';

const pantry=[{id:'milk',name:'Milk',quantity:2,unit:'each',category:'Dairy & eggs',location:'Fridge',expiry:''}];
const base={pantry,recipes:[],checked:['2026-12-28|milk'],custom:[{id:'grocery-milk'}]};
const receipt='FRESH MARKET\n123 MAIN STREET\n001234567890 MILK 3.49 F\n2 x APPLES 2.98\nBANANAS 1.29\n1.5 lb @ 0.86\nFROZEN PEAS 2.59\nPAPER TOWELS 4.99\nSAVE 0.50\nCOUPON -1.00\nSUBTOTAL 13.84\nTAX 1.09\nTOTAL 14.93\nVISA 14.93';
test('recognizes priced grocery lines, quantities, categories and locations; ignores tender and totals',()=>{
  const rows=parseReceipt(receipt,pantry);
  assert.deepEqual(rows.map(r=>[r.name,r.quantity,r.unit,r.location,r.include]),[
    ['Milk',1,'each','Fridge',true],
    ['Apples',2,'each','Fridge',true],
    ['Bananas',1.5,'lb','Fridge',true],
    ['Frozen Peas',1,'each','Freezer',true],
    ['Paper Towels',1,'each','Pantry',false],
  ]);
});
test('price, discount and sensitive payment lines are not products; empty OCR can be reviewed manually',()=>{
  assert.deepEqual(parseReceipt('STORE 123\n12/31/2026\nTAX 0.50\nCARD 1.00\nTOTAL 1.00\nMILK 2.99'),[]);
  assert.deepEqual(parseReceipt(''),[]);
  assert.deepEqual(parseReceipt('RETURN EGGS -2.99\nAPPLE -1.50\nCOUPON 1.00'),[]);
});
test('keeps product package labels without falsely treating sizes or prices as quantities',()=>{
  const rows=parseReceipt('MILK 1 GAL 3.99\nRICE 5 LB 6.99');
  assert.deepEqual(rows.map(r=>[r.name,r.quantity,r.unit]),[['Milk 1 Gal',1,'each'],['Rice 5 Lb',1,'each']]);
});
test('bounds review suggestions and leaves unchecked items out of the import',()=>{
  assert.equal(parseReceipt(Array(140).fill('APPLE 0.99').join('\n')).length,maxReceiptItems);
  const rows=parseReceipt(receipt,pantry).filter(r=>r.include);
  let id=0;const next=addReceiptItems(base,rows,()=>String(++id));
  assert.equal(next.pantry.find(p=>p.id==='milk').quantity,3);
  assert.equal(pantry[0].quantity,2);
  assert.equal(next.pantry.length,4);
  assert.equal(next.checked,base.checked);
  assert.equal(next.custom,base.custom);
});
test('never combines with barcoded, dated or sized inventory',()=>{
  const special={...pantry[0],barcode:'00012345678905',expiry:'2027-01-04'};
  const row={name:'Milk',quantity:1,unit:'each',category:'Dairy & eggs',location:'Fridge'};
  const next=addReceiptItems({...base,pantry:[special]},[row],()=> 'import');
  assert.deepEqual(next.pantry[0],special);
  assert.equal(next.pantry[1].id,'import');
});
test('rejects whole import on an invalid item or quantity overflow and never mutates originals',()=>{
  const row={name:'Milk',quantity:1,unit:'each',category:'Dairy & eggs',location:'Fridge'};
  for(const bad of [{...row,quantity:0},{...row,quantity:NaN},{...row,location:'Elsewhere'},{...row,unit:'dollars'},{...row,name:''}]){
    assert.throws(()=>addReceiptItems(base,[row,bad],()=> 'new'));
    assert.equal(base.pantry[0].quantity,2);
  }
  assert.throws(()=>addReceiptItems({...base,pantry:[{...pantry[0],quantity:1000000}]},[row],()=> 'new'),/maximum/);
});
