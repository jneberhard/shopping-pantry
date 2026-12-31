import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyKitchen,mergeKitchen,KitchenSync} from '../dist/sync.js';
import {offlineSessionKey} from '../dist/shopping-offline.js';
const item=(id,quantity=1)=>({id,name:id,quantity,unit:'each',category:'Other',location:'Pantry',expiry:''});
test('changes to different records merge without losing either device',()=>{const base=emptyKitchen();base.pantry=[item('a'),item('b')];const local=structuredClone(base),remote=structuredClone(base);local.pantry[0].quantity=3;remote.pantry[1].quantity=4;const result=mergeKitchen(base,local,remote);assert.deepEqual(result.conflicts,[]);assert.equal(result.state.pantry.find(r=>r.id==='a').quantity,3);assert.equal(result.state.pantry.find(r=>r.id==='b').quantity,4);});
test('concurrent edits to same ingredient pause for a user choice',()=>{const base=emptyKitchen();base.pantry=[item('a')];const local=structuredClone(base),remote=structuredClone(base);local.pantry[0].quantity=2;remote.pantry[0].quantity=5;assert.equal(mergeKitchen(base,local,remote).conflicts.length,1);});
test('deleting an item conflicts with editing it elsewhere',()=>{const base=emptyKitchen();base.pantry=[item('a')];const local=structuredClone(base),remote=structuredClone(base);local.pantry=[];remote.pantry[0].quantity=5;assert.equal(mergeKitchen(base,local,remote).conflicts.length,1);});
test('different shopping checks merge and local unchecks are preserved',()=>{const base=emptyKitchen();base.checked=['old'];const local=structuredClone(base),remote=structuredClone(base);local.checked=['local'];remote.checked=['old','remote'];assert.deepEqual(new Set(mergeKitchen(base,local,remote).state.checked),new Set(['local','remote']));});
test('same slot with different new meal IDs requires a choice',()=>{const base=emptyKitchen();base.recipes=[{id:'r'}];const local=structuredClone(base),remote=structuredClone(base);const meal={recipeId:'r',week:'2026-11-16',day:0,slot:'Dinner'};local.plan=[{id:'a',...meal}];remote.plan=[{id:'b',...meal}];assert.equal(mergeKitchen(base,local,remote).conflicts.length,1);});
const response=(status,value)=>({ok:status>=200&&status<300,status,json:async()=>structuredClone(value)});
const memory=()=>{
  const data=new Map();
  return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),
    key:index=>[...data.keys()][index]??null,get length(){return data.size;}};
};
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

test('cold offline startup restores only the last verified account and expires its access',async()=>{
  const storage=memory(),user={id:'a'};
  const state={...emptyKitchen(),pantry:[item('a')]};
  const online=new KitchenSync({storage,fetcher:async url=>{
    if(url==='/api/setup')return response(200,{configured:true});
    if(url.includes('get-session'))return response(200,{user,session:{expiresAt:new Date(Date.now()+60000).toISOString()}});
    return response(200,{revision:1,state});
  }});
  await online.start();
  storage.setItem('pantry-table-account-b',JSON.stringify({state:{...emptyKitchen(),pantry:[item('b')]},base:emptyKitchen(),revision:0}));
  const offline=new KitchenSync({storage,fetcher:async()=>{throw Error('offline');}});
  await offline.start({allowOffline:true});
  assert.equal(offline.status,'offline');
  assert.deepEqual(offline.local.pantry,[item('a')]);
  storage.setItem(offlineSessionKey,JSON.stringify({accountId:'a',expiresAt:Date.now()-1}));
  const expired=new KitchenSync({storage,fetcher:offline.fetcher});
  await expired.start({allowOffline:true});
  assert.equal(expired.user,null);
  assert.deepEqual(expired.local,emptyKitchen());
});

test('offline check-offs persist across a reopen and retry over newer server data',async()=>{
  const storage=memory(),key='2026-12-28|apples|count',other='2026-12-28|milk|volume';
  const base=emptyKitchen(),updated={...base,pantry:[item('from another device')],checked:[other]};
  const disconnected=new KitchenSync({storage,fetcher:async()=>{throw Error('offline');}});
  disconnected.user={id:'a'};
  assert.equal(disconnected.setShoppingCheck(key,true),true);
  clearTimeout(disconnected.timer);
  await disconnected.sync();
  assert.equal(disconnected.status,'offline');
  assert.equal(disconnected.hasUnsyncedChanges(),true);

  const saves=[];
  const reconnected=new KitchenSync({storage,fetcher:async(url,options)=>{
    saves.push(JSON.parse(options.body));
    return saves.length===1?response(409,{revision:1,state:updated}):response(200,{revision:2,state:saves[1].state});
  }});
  reconnected.user={id:'a'};
  assert.deepEqual(reconnected.checked([]),[key]);
  await reconnected.sync();
  clearTimeout(reconnected.timer);
  assert.equal(reconnected.changes().length,1);
  await reconnected.sync();
  assert.equal(saves[1].revision,1);
  assert.deepEqual(saves[1].state.pantry,updated.pantry);
  assert.deepEqual(new Set(saves[1].state.checked),new Set([key,other]));
  assert.deepEqual(reconnected.checked([]),[]);
  assert.equal(reconnected.hasUnsyncedChanges(),false);
});

test('a newer uncheck in another tab survives confirmation of the first check',async()=>{
  const storage=memory(),key='2026-12-28|apples|count';
  let finish;
  const first=new KitchenSync({storage,fetcher:()=>new Promise(resolve=>{finish=resolve;})});
  first.user={id:'a'};
  first.setShoppingCheck(key,true);
  clearTimeout(first.timer);
  const sending=first.sync();
  const second=new KitchenSync({storage,fetcher:first.fetcher});
  second.user={id:'a'};
  second.setShoppingCheck(key,false);
  clearTimeout(second.timer);
  finish(response(200,{revision:1,state:{...emptyKitchen(),checked:[key]}}));
  await sending;
  clearTimeout(first.timer);
  assert.deepEqual(first.local.checked,[key]);
  assert.deepEqual(first.checked(first.local.checked),[]);
  assert.equal(first.changes()[0].checked,false);
  const other=new KitchenSync({storage,fetcher:first.fetcher});
  other.user={id:'b'};
  assert.deepEqual(other.changes(),[]);
});

test('clearing the device removes offline access and queued checks for the signed-out account',async()=>{
  const storage=memory(),sync=new KitchenSync({storage,fetcher:async()=>response(200,{})});
  sync.user={id:'a'};
  sync.rememberSession({user:sync.user,session:{expiresAt:new Date(Date.now()+60000).toISOString()}});
  sync.setShoppingCheck('test',true);
  clearTimeout(sync.timer);
  await assert.rejects(sync.signOut(),/not synced/);
  await sync.signOut({clearDevice:true,discardUnsynced:true});
  assert.equal(storage.getItem(offlineSessionKey),null);
  assert.deepEqual(sync.changes('a'),[]);
  assert.equal(sync.restoreOffline(),false);
});

test('each shared kitchen isolates offline check-outs and revocation clears only that scope',async()=>{
  const storage=memory(),user={id:'visitor'},kitchenId='shared-home';
  const personal=new KitchenSync({storage});personal.user=user;
  const shared=new KitchenSync({storage,kitchenId,fetcher:async(url,options)=>{
    assert.equal(url,'/api/kitchen');
    assert.equal(options.headers['X-Kitchen-Account'],user.id);
    assert.equal(options.headers['X-Kitchen-Id'],kitchenId);
    return response(403,{error:'KITCHEN_ACCESS_REMOVED'});
  }});
  shared.user=user;
  personal.setShoppingCheck('item',true);
  shared.setShoppingCheck('item',false);
  clearTimeout(personal.timer);clearTimeout(shared.timer);
  personal.persist();shared.persist();
  assert.notEqual(shared.cacheKey(),personal.cacheKey());
  assert.deepEqual(personal.checked([]),['item']);
  assert.deepEqual(shared.checked(['item']),[]);
  await shared.sync();
  assert.equal(shared.status,'revoked');
  assert.equal(storage.getItem(shared.cacheKey()),null);
  assert.equal(shared.changes().length,0);
  assert.ok(storage.getItem(personal.cacheKey()));
  assert.deepEqual(personal.checked([]),['item']);
});

test('deletion backup uses personal cloud and pending personal state while visiting a shared kitchen',async()=>{
  const storage=memory(),user={id:'a'};
  const base=emptyKitchen();
  base.pantry=[item('on-device'),item('elsewhere')];
  const edited=structuredClone(base),remote=structuredClone(base);
  edited.pantry[0].quantity=2;remote.pantry[1].quantity=3;
  const calls=[];
  const sync=new KitchenSync({storage,kitchenId:'shared',fetcher:async(url,options)=>{
    calls.push({url,options});
    return response(200,{state:remote});
  }});
  sync.user=user;
  sync.local={...emptyKitchen(),pantry:[item('only in shared')]};
  sync.persist();
  storage.setItem(sync.cacheKey(user.id,null),JSON.stringify({state:edited,base,revision:1}));
  const personal=new KitchenSync({storage});personal.user=user;
  personal.setShoppingCheck('personal-item',true);
  sync.setShoppingCheck('shared-item',true);
  clearTimeout(personal.timer);clearTimeout(sync.timer);
  const backup=await sync.personalBackup();
  assert.deepEqual(calls[0].options.headers,{'X-Kitchen-Account':user.id});
  assert.deepEqual(backup.state.pantry,[item('on-device',2),item('elsewhere',3)]);
  assert.deepEqual(backup.state.checked,['personal-item']);
});

test('failed deletion preserves local data and confirmed deletion clears only the current account',async()=>{
  const storage=memory(),user={id:'a'};
  let deleted=false;
  const sync=new KitchenSync({storage,kitchenId:'shared',fetcher:async(url,options)=>{
    assert.equal(url,'/api/auth/delete-kitchen-account');
    assert.equal(options.headers['X-Kitchen-Account'],user.id);
    assert.deepEqual(JSON.parse(options.body),{password:'example password',confirmation:'DELETE'});
    return deleted?response(200,{deleted:true}):response(400,{code:'INVALID_PASSWORD'});
  }});
  sync.user=user;
  const sharedKey=sync.cacheKey(),ownKey=sync.cacheKey(user.id,null);
  sync.persist();
  storage.setItem(ownKey,'personal backup');
  storage.setItem(sync.cacheKey('b',null),'other account backup');
  storage.setItem('pantry-table-v1','guest backup');
  storage.setItem(offlineSessionKey,JSON.stringify({accountId:user.id,kitchenId:'shared',expiresAt:Date.now()+60000}));
  sync.setShoppingCheck('shared-item',true);
  clearTimeout(sync.timer);
  await assert.rejects(sync.deleteAccount('example password','DELETE'),/password did not match/);
  assert.ok(storage.getItem(sharedKey));
  assert.ok(storage.getItem(offlineSessionKey));
  assert.equal(sync.changes().length,1);
  deleted=true;
  assert.deepEqual(await sync.deleteAccount('example password','DELETE'),{cleared:true});
  assert.equal(sync.user,null);
  assert.equal(storage.getItem(sharedKey),null);
  assert.equal(storage.getItem(ownKey),null);
  assert.equal(storage.getItem(offlineSessionKey),null);
  assert.equal(sync.changes(user.id,'shared').length,0);
  assert.equal(storage.getItem(sync.cacheKey('b',null)),'other account backup');
  assert.equal(storage.getItem('pantry-table-v1'),'guest backup');
});
