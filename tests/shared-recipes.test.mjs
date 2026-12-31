import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sharedRecipeHandler,sharedRecipeSchema,maxSharedRecipes,pageSize} from '../lib/shared-recipes.ts';

const url = 'https://kitchen.example/api/shared-recipes';
const origin = 'https://kitchen.example';
const sample = {name:'Tomato soup',description:'Dinner',category:'Other',minutes:30,servings:4,image:'',steps:'Heat tomatoes.\nBlend.',ingredients:[{name:'Tomatoes',quantity:2,unit:'cup'}]};
function fixture(initial=[]){
  let rows=[...initial], next=10000, databaseCalls=0, txOptions, listOptions;
  const sharedRecipe={
    findMany:async(args)=>{
      listOptions=args;
      return rows.filter(r=>(!args.where.ownerId || r.ownerId===args.where.ownerId)
        &&(!args.where.id?.lt||r.id<args.where.id.lt)
        &&(!args.where.name?.contains||r.name.toLowerCase().includes(args.where.name.contains.toLowerCase())))
        .sort((a,b)=>b.id.localeCompare(a.id)).slice(0,args.take);
    },
    findUnique:async({where})=>rows.find(r=>r.ownerId===where.ownerId_contentHash.ownerId&&r.contentHash===where.ownerId_contentHash.contentHash)||null,
    count:async({where})=>rows.filter(r=>r.ownerId===where.ownerId).length,
    create:async({data})=>{const row={...data,id:'shared-'+String(next++),secret:'private-data'};rows.push(row);return row;},
    deleteMany:async({where})=>{const old=rows.length;rows=rows.filter(r=>r.id!==where.id||r.ownerId!==where.ownerId);return {count:old-rows.length};},
  };
  const db={sharedRecipe,$transaction:async(fn,opts)=>{txOptions=opts;return fn({sharedRecipe});}};
  const handler=sharedRecipeHandler({
    configured:()=>true, origin:()=>origin,
    session:async request=>request.headers.get('authorization')?{user:{id:request.headers.get('authorization')}}:null,
    database:()=>{databaseCalls++;return db;},
  });
  function request(method='GET',user='alice',body,extra={},query=''){
    const headers={...(user?{authorization:user,'x-kitchen-account':user}:{}),...(method!=='GET'?{origin,'content-type':'application/json'}:{}),...extra};
    return handler(new Request(url+query,{method,headers,...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})}));
  }
  return {request,get rows(){return rows;},get databaseCalls(){return databaseCalls;},get txOptions(){return txOptions;},get listOptions(){return listOptions;}};
}

test('signed-out, spoofed account, stale tab and cross-origin requests never reach the library database',async()=>{
  const f=fixture();
  assert.equal((await f.request('GET',null)).status,401);
  assert.equal((await f.request('GET','alice',undefined,{'x-kitchen-account':'bob'})).status,412);
  assert.equal((await f.request('POST','alice',{recipe:sample},{origin:'https://other.example'})).status,403);
  assert.equal((await f.request('DELETE','alice',{id:'test'},{origin:'https://other.example'})).status,403);
  assert.equal(f.databaseCalls,0);
});
test('publishing an opt-in snapshot is idempotent, removes private identifiers, and never returns owner data',async()=>{
  const f=fixture();
  const response=await f.request('POST','alice',{ownerId:'bob',recipe:{...sample,id:'private-id',ownerId:'bob',householdId:'private-kitchen',ingredients:[{...sample.ingredients[0],secret:'not shared'}]}});
  assert.equal(response.status,201);
  assert.match(response.headers.get('cache-control'),/no-store/);
  const {recipe}=await response.json();
  assert.deepEqual(recipe,{...sample,id:'shared-10000',owned:true});
  assert.equal(f.rows[0].ownerId,'alice');
  assert.ok(!('householdId' in f.rows[0]));
  assert.equal(f.txOptions.isolationLevel,'Serializable');
  const repeat=await f.request('POST','alice',{recipe:sample});
  assert.equal(repeat.status,200);
  assert.equal(f.rows.length,1);
  const other=await (await f.request('GET','bob')).json();
  assert.deepEqual(other.recipes,[{...recipe,owned:false}]);
});
test('only the publishing account can unpublish; other users get a generic 404',async()=>{
  const f=fixture([{...sample,id:'shared-1',ownerId:'alice',contentHash:'private'}]);
  assert.equal((await f.request('DELETE','bob',{id:'shared-1',ownerId:'alice'})).status,404);
  assert.equal(f.rows.length,1);
  assert.equal((await f.request('DELETE','alice',{id:'shared-1'})).status,200);
  assert.equal(f.rows.length,0);
});
test('pagination is bounded and supports mine and title search without leaking publisher identity',async()=>{
  const rows=Array.from({length:35},(_,i)=>({...sample,id:'r'+String(i).padStart(3,'0'),ownerId:i%2?'alice':'bob'}));
  const f=fixture(rows);
  const first=await (await f.request()).json();
  assert.equal(first.recipes.length,pageSize);
  assert.equal(first.nextCursor,'r005');
  const second=await (await f.request('GET','alice',undefined,{},'?cursor='+first.nextCursor)).json();
  assert.equal(second.recipes.length,5);
  assert.equal(second.nextCursor,null);
  const mine=await (await f.request('GET','alice',undefined,{},'?q=tomato&mine=1')).json();
  assert.equal(mine.recipes.length,17);
  assert.ok(mine.recipes.every(r=>r.owned&&!('ownerId' in r)));
  await f.request('GET','alice',undefined,{},'?q=%25_');
  assert.equal(f.listOptions.where.name.contains,'\\%\\_');
  assert.equal((await f.request('GET','alice',undefined,{},'?cursor=x%22')).status,400);
  assert.equal((await f.request('GET','alice',undefined,{},'?q='+'x'.repeat(101))).status,400);
});
test('bounded JSON, schema validation and per-account publication limits',async()=>{
  const f=fixture();
  assert.equal((await f.request('POST','alice',{recipe:sample},{'content-type':'text/plain'})).status,415);
  assert.equal((await f.request('POST','alice','{')).status,400);
  assert.equal((await f.request('POST','alice','x'.repeat(131073))).status,413);
  assert.equal((await f.request('POST','alice',{recipe:{...sample,ingredients:[{name:'Tomatoes',quantity:0,unit:'cup'}]}})).status,400);
  assert.equal((await f.request('POST','alice',{recipe:{...sample,image:'data:image/png;base64,abc'}})).status,400);
  assert.equal((await f.request('POST','alice',{recipe:{...sample,steps:'x'.repeat(20001)}})).status,400);
  assert.equal(f.databaseCalls,0);
  assert.equal(sharedRecipeSchema.safeParse(sample).success,true);
  const full=fixture(Array.from({length:maxSharedRecipes},(_,i)=>({...sample,id:'r'+i,ownerId:'alice'})));
  assert.equal((await full.request('POST','alice',{recipe:sample})).status,409);
  assert.equal((await full.request('POST','bob',{recipe:sample})).status,201);
});
