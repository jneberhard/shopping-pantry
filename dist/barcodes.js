import {allUnits,packageUnits,measureUnits} from './units.js';

// Treat a UPC-A and its zero-prefixed EAN-13 as the same retail code.
export function barcodeKey(input,format=''){
  let value=String(input??'').trim().replace(/[\s-]+/g,'');
  if(format==='UPC_E'){
    if(!/^[01][0-9]{7}$/.test(value))return null;
    const [number,a,b,c,d,e,last,check]=value;
    value=number+(/[012]/.test(last)?a+b+last+'0000'+c+d+e:last==='3'?a+b+c+'00000'+d+e:last==='4'?a+b+c+d+'00000'+e:a+b+c+d+e+'0000'+last)+check;
  }
  if(!/^(?:[0-9]{8}|[0-9]{12,14})$/.test(value)||/^0+$/.test(value))return null;
  const sum=[...value].reverse().reduce((n,d,i)=>n+Number(d)*(i%2?3:1),0);
  return sum%10===0?value.padStart(14,'0'):null;
}

// Manual 8-digit entry may be an EAN-8 or a compressed UPC-E; never guess
// if the printed digits validate in both formats with different product keys.
export function barcodeCandidates(input){
  const value=String(input??'').trim().replace(/[\s-]+/g,'');
  const standard=barcodeKey(value),compressed=value.length===8?barcodeKey(value,'UPC_E'):null;
  const candidates=[];
  if(standard)candidates.push({format:value.length===8?'EAN-8':'GTIN',code:standard});
  if(compressed&&compressed!==standard)candidates.push({format:'UPC-E',code:compressed});
  return candidates;
}

const close=(a,b)=>Math.abs(a-b)<=1e-9;
const validQuantity=n=>Number.isFinite(n)&&n>0&&n<=1000000;
const label=s=>typeof s==='string'&&s.trim().length>0&&s.length<=100;
export const barcodeProductValid=p=>p&&barcodeKey(p.id)===p.id&&typeof p.id==='string'&&label(p.name)&&label(p.category)&&allUnits.includes(p.unit)&&
  ['Pantry','Fridge','Freezer','Counter'].includes(p.location)&&((p.packageQuantity==null&&p.packageUnit==null)||
  (packageUnits.includes(p.unit)&&validQuantity(p.packageQuantity)&&measureUnits.includes(p.packageUnit)));

export function barcodeDefaults(state,code){
  return state.barcodeProducts?.find(p=>p.id===code)||state.pantry.find(p=>p.barcode===code)||{};
}

export function addBarcodeStock(state,item){
  const {barcode:code,name,unit,category,location,quantity,packageQuantity=null,packageUnit=null}=item;
  const product={id:code,name,unit,category,location,packageQuantity,packageUnit};
  if(!barcodeProductValid(product)||!validQuantity(quantity))throw Error('Enter a valid product and a quantity greater than zero.');
  const catalog=state.barcodeProducts||[];
  if(catalog.length>=1000&&!catalog.some(p=>p.id===code))throw Error('Your kitchen already remembers 1,000 barcodes.');
  const match=state.pantry.find(p=>p.barcode===code&&p.name===name&&p.unit===unit&&p.category===category&&p.location===location&&p.expiry===item.expiry&&Boolean(p.useSoon)===Boolean(item.useSoon)&&
    (p.packageQuantity??null)===packageQuantity&&(p.packageUnit??null)===packageUnit);
  const total=(match?.quantity||0)+quantity;
  if(!validQuantity(total))throw Error('That would exceed the maximum amount per pantry entry.');
  if(!match&&state.pantry.length>=1000)throw Error('Your pantry already contains 1,000 entries.');
  const pantry=match?state.pantry.map(p=>p.id===match.id?{...p,quantity:total}:p):[...state.pantry,item];
  return {...state,pantry,barcodeProducts:[...catalog.filter(p=>p.id!==code),product]};
}

export function removeBarcodeStock(state,code,id,amount){
  const item=state.pantry.find(p=>p.id===id&&p.barcode===code);
  if(!item||!validQuantity(amount)||amount>item.quantity&&!close(amount,item.quantity))throw Error('Enter an amount no greater than what is currently on hand.');
  const rest=Math.max(0,Number((item.quantity-amount).toFixed(9)));
  return {...state,pantry:state.pantry.flatMap(p=>p.id!==id?[p]:rest?[{...p,quantity:rest}]:[])};
}
