import {aisleKeys} from './grocery-aisles.js';
import {normalize} from './logic.js';

export const storageLocations=['Pantry','Fridge','Freezer','Counter'];
export const maxStockQuantity=1000000;

const matches=(item,row)=>normalize(item.name)===normalize(row.name)&&item.unit===row.unit;
const looseStock=item=>item.packageQuantity==null&&item.packageUnit==null;

export function purchaseLocation(pantry,row){
  const existing=pantry.filter(item=>matches(item,row)&&storageLocations.includes(item.location));
  return existing.find(item=>item.location==='Pantry')?.location??existing[0]?.location??'Pantry';
}

export function putAwayPurchases(state,week,rows,makeId=()=>crypto.randomUUID()){
  const pantry=state.pantry.map(item=>({...item}));
  const keys=new Set(),extraIds=new Set();
  for(const row of rows){
    const {name,unit,quantity,location,key}=row;
    if(!Number.isFinite(quantity)||quantity<=0||quantity>maxStockQuantity||!storageLocations.includes(location)){
      return {error:'Enter a positive quantity and select a storage location for every item.'};
    }
    // A shopping row has no known package size. Never assume a new jar
    // (or another package) has the same capacity as an existing one.
    const existing=pantry.find(item=>matches(item,row)&&item.location===location&&looseStock(item)&&!item.barcode);
    if(existing){
      const total=existing.quantity+quantity;
      if(total>maxStockQuantity)return {error:`${name} would exceed the maximum quantity in ${location}.`};
      existing.quantity=total;
    }else{
      pantry.push({id:makeId(),name,unit,quantity,category:aisleKeys.includes(row.category)?row.category:'Other',location,expiry:''});
    }
    keys.add(week+'|'+key);
    if(row.manual)extraIds.add(row.id);
  }
  return {state:{
    ...state,
    pantry,
    custom:state.custom.filter(row=>row.week!==week||!extraIds.has(row.id)),
    checked:state.checked.filter(key=>!keys.has(key)),
  }};
}
