import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyKitchen,mergeKitchen,KitchenSync} from '../dist/sync.js';
const item=(id,quantity=1)=>({id,name:id,quantity,unit:'each',category:'Other',location:'Pantry',expiry:''});
test('changes to different records merge without losing either device',()=>{const base=emptyKitchen();base.pantry=[item('a'),item('b')];const local=structuredClone(base),remote=structuredClone(base);local.pantry[0].quantity=3;remote.pantry[1].quantity=4;const result=mergeKitchen(base,local,remote);assert.deepEqual(result.conflicts,[]);assert.equal(result.state.pantry.find(r=>r.id==='a').quantity,3);assert.equal(result.state.pantry.find(r=>r.id==='b').quantity,4);});
test('concurrent edits to same ingredient pause for a user choice',()=>{const base=emptyKitchen();base.pantry=[item('a')];const local=structuredClone(base),remote=structuredClone(base);local.pantry[0].quantity=2;remote.pantry[0].quantity=5;assert.equal(mergeKitchen(base,local,remote).conflicts.length,1);});
test('deleting an item conflicts with editing it elsewhere',()=>{const base=emptyKitchen();base.pantry=[item('a')];const local=structuredClone(base),remote=structuredClone(base);local.pantry=[];remote.pantry[0].quantity=5;assert.equal(mergeKitchen(base,local,remote).conflicts.length,1);});
test('different shopping checks merge and local unchecks are preserved',()=>{const base=emptyKitchen();base.checked=['old'];const local=structuredClone(base),remote=structuredClone(base);local.checked=['local'];remote.checked=['old','remote'];assert.deepEqual(new Set(mergeKitchen(base,local,remote).state.checked),new Set(['local','remote']));});
test('same slot with different new meal IDs requires a choice',()=>{const base=emptyKitchen();base.recipes=[{id:'r'}];const local=structuredClone(base),remote=structuredClone(base);const meal={recipeId:'r',week:'2026-11-16',day:0,slot:'Dinner'};local.plan=[{id:'a',...meal}];remote.plan=[{id:'b',...meal}];assert.equal(mergeKitchen(base,local,remote).conflicts.length,1);});
const response=(status,value)=>({ok:status>=200&&status<300,status,json:async()=>structuredClone(value)});
const memory=()=>{const data=new Map();return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};};
test('private cache is scoped to signed-in user; guest data is not uploaded',async()=>{const requests=[];const sync=new KitchenSync({storage:memory(),fetcher:async(url,options)=>{requests.push([url,options]);if(url==='/api/setup')return response(200,{configured:true});if(url.includes('get-session'))return response(200,{user:{id:'user-a'}});return response(200,{revision:0,state:emptyKitchen()});}});await sync.start();assert.ok(requests.every(([,opts])=>opts.method!=='PUT'));assert.equal(sync.cacheKey(),'pantry-table-account-user-a');});
test('edits made during an in-flight save remain pending',async()=>{const base=emptyKitchen();let complete;const sync=new KitchenSync({storage:memory(),fetcher:()=>new Promise(resolve=>{complete=resolve;})});sync.user={id:'a'};sync.base=base;sync.local=structuredClone(base);sync.local.pantry=[item('a',2)];sync.dirty=true;const running=sync.sync();const sent=structuredClone(sync.local);sync.setLocal({...sent,pantry:[item('a',3)]});complete(response(200,{revision:1,state:sent}));await running;clearTimeout(sync.timer);assert.equal(sync.local.pantry[0].quantity,3);assert.equal(sync.dirty,true);assert.equal(sync.revision,1);});
test('a stale revision merges remote changes, then retries instead of overwriting',async()=>{const base=emptyKitchen();base.pantry=[item('a'),item('b')];const local=structuredClone(base),remote=structuredClone(base);local.pantry[0].quantity=2;remote.pantry[1].quantity=3;const sync=new KitchenSync({storage:memory(),fetcher:async()=>response(409,{revision:2,state:remote})});sync.user={id:'a'};sync.base=base;sync.local=local;sync.dirty=true;await sync.sync();clearTimeout(sync.timer);assert.equal(sync.local.pantry.find(p=>p.id==='b').quantity,3);assert.equal(sync.local.pantry.find(p=>p.id==='a').quantity,2);assert.equal(sync.revision,2);assert.equal(sync.dirty,true);});
test('network failure retains pending state in account cache',async()=>{const storage=memory();const sync=new KitchenSync({storage,fetcher:async()=>{throw Error('offline');}});sync.user={id:'a'};sync.setLocal({...emptyKitchen(),pantry:[item('a')]});clearTimeout(sync.timer);await sync.sync();assert.equal(sync.status,'offline');assert.equal(JSON.parse(storage.getItem(sync.cacheKey())).state.pantry.length,1);assert.equal(sync.dirty,true);});
test('normal sign-out keeps the cache and releases private account state',async()=>{
  const storage=memory(),sync=new KitchenSync({storage,fetcher:async()=>response(200,{})});
  sync.user={id:'one'};sync.local={...emptyKitchen(),pantry:[item('one')]};sync.base=structuredClone(sync.local);sync.persist();
  const cache=sync.cacheKey();await sync.signOut();
  assert.ok(storage.getItem(cache));assert.equal(sync.user,null);assert.deepEqual(sync.local,emptyKitchen());assert.deepEqual(sync.base,emptyKitchen());assert.equal(sync.status,'guest');
});
test('shared-device sign-out requires explicit discard, preserves other accounts, and clears memory',async()=>{
  const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const sync=new KitchenSync({storage,fetcher:async()=>response(200,{})});
  sync.user={id:'one'};sync.setLocal({...emptyKitchen(),pantry:[item('one')]});clearTimeout(sync.timer);
  const cache=sync.cacheKey();storage.setItem('pantry-table-v1','guest');storage.setItem('pantry-table-account-two','other');
  await assert.rejects(sync.signOut({clearDevice:true}),/not synced/);
  assert.ok(storage.getItem(cache));assert.equal(sync.user.id,'one');
  assert.deepEqual(await sync.signOut({clearDevice:true,discardUnsynced:true}),{cleared:true});
  assert.equal(storage.getItem(cache),null);assert.equal(storage.getItem('pantry-table-v1'),null);
  assert.equal(storage.getItem('pantry-table-account-two'),'other');
  assert.equal(sync.user,null);assert.deepEqual(sync.local,emptyKitchen());
  assert.equal(JSON.parse(storage.getItem('pantry-table-session-event')).accountId,'one');
});
test('unsynced cached edits from a second tab trigger the cleanup warning',()=>{
  const storage=memory(),sync=new KitchenSync({storage,fetcher:async()=>response(200,{})});sync.user={id:'one'};
  storage.setItem(sync.cacheKey(),JSON.stringify({state:{...emptyKitchen(),pantry:[item('second-tab')]},base:emptyKitchen(),revision:0}));
  assert.equal(sync.hasUnsyncedChanges(),true);
});
test('a failed server sign-out never deletes local data',async()=>{
  const storage=memory(),sync=new KitchenSync({storage,fetcher:async()=>response(503,{})});
  sync.user={id:'one'};sync.persist();const cache=sync.cacheKey();
  await assert.rejects(sync.signOut({clearDevice:true}),/Could not sign out/);
  assert.ok(storage.getItem(cache));assert.equal(sync.user.id,'one');
});
test('a browser tab whose session changed never uploads its old kitchen to the new account',async()=>{
  const calls=[],sync=new KitchenSync({storage:memory(),fetcher:async(url,options)=>{
    calls.push({url,options});
    if(url==='/api/setup')return response(200,{configured:true});
    if(url.includes('get-session'))return response(200,{user:{id:'two'}});
    if(options.method==='PUT')return response(412,{error:'ACCOUNT_CHANGED'});
    return response(200,{revision:0,state:emptyKitchen()});
  }});
  sync.user={id:'one'};sync.setLocal({...emptyKitchen(),pantry:[item('one')]});clearTimeout(sync.timer);
  await sync.sync();clearTimeout(sync.timer);
  assert.equal(sync.user.id,'two');assert.deepEqual(sync.local,emptyKitchen());
  assert.equal(calls[0].options.headers['X-Kitchen-Account'],'one');
  assert.equal(calls.filter(c=>c.options.method==='PUT').length,1);
});
