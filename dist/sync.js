import {applyShoppingChecks,kitchenAccessEvent,offlineSession,offlineSessionKey,pendingShoppingChecks,sharedCachePrefix,shoppingCheckPrefix,storageKeys} from './shopping-offline.js';

export const emptyKitchen=()=>({version:1,demo:false,pantry:[],recipes:[],plan:[],history:[],custom:[],checked:[],barcodeProducts:[]});
const clone=value=>JSON.parse(JSON.stringify(value));
function stable(value){if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));return value;}
export const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const collections=['pantry','recipes','plan','history','custom','barcodeProducts'];

// Merge records changed independently on different devices. A changed/deleted record
// that was also edited elsewhere always requires an explicit choice.
export function mergeKitchen(base,local,remote){
  const merged=clone(remote),conflicts=[];
  // A cooking record and its pantry deductions form one change. Identical stock
  // totals from two different meals still conflict: merging would under-deduct.
  const effectChanges=state=>{
    const before=new Map(base.history.map(h=>[h.id,h])),after=new Map(state.history.map(h=>[h.id,h])),changed=[];
    for(const id of new Set([...before.keys(),...after.keys()])){
      const old=before.get(id),next=after.get(id);
      if(!equal(old?.pantryEffect,next?.pantryEffect))changed.push({id,effect:next?.pantryEffect,items:new Set([...(old?.pantryEffect?.deductions||[]),...(next?.pantryEffect?.deductions||[])].map(d=>d.item.id))});
    }
    return changed;
  };
  const hereEffects=effectChanges(local),thereEffects=effectChanges(remote);
  for(const here of hereEffects)for(const there of thereEffects){
    if(here.id===there.id&&equal(here.effect,there.effect))continue;
    if([...here.items].some(id=>there.items.has(id)))conflicts.push('Meals made on both devices used the same pantry stock.');
  }
  for(const collection of collections){
    const before=new Map((base[collection]||[]).map(r=>[r.id,r]));
    const here=new Map((local[collection]||[]).map(r=>[r.id,r]));
    const there=new Map((remote[collection]||[]).map(r=>[r.id,r]));
    const rows=[];
    for(const id of new Set([...there.keys(),...here.keys(),...before.keys()])){
      const b=before.get(id),l=here.get(id),r=there.get(id);
      const changedHere=!equal(b,l),changedThere=!equal(b,r);
      if(changedHere&&changedThere&&!equal(l,r))conflicts.push(`${collection}: ${l?.name||l?.recipeName||r?.name||r?.recipeName||id}`);
      const chosen=changedHere?l:r;if(chosen)rows.push(clone(chosen));
    }
    merged[collection]=rows;
  }
  const b=new Set(base.checked),l=new Set(local.checked),r=new Set(remote.checked);
  merged.checked=[...new Set([...b,...l,...r])].filter(k=>l.has(k)!==b.has(k)?l.has(k):r.has(k));
  merged.demo=local.demo!==base.demo?local.demo:remote.demo;
  const ids=new Set(merged.recipes.map(r=>r.id)),slots=new Set();
  for(const meal of merged.plan){if(!ids.has(meal.recipeId))conflicts.push('A planned recipe was removed on another device.');const slot=`${meal.week}|${meal.day}|${meal.slot}`;if(slots.has(slot))conflicts.push(`Two meals were added to ${meal.slot} on the same day.`);slots.add(slot);}
  const made=new Set();for(const record of merged.history){if(record.mealId){if(made.has(record.mealId))conflicts.push('The same planned meal was checked off on both devices.');made.add(record.mealId);}}
  return {state:merged,conflicts};
}

export class KitchenSync {
  constructor({fetcher=globalThis.fetch.bind(globalThis),storage=globalThis.localStorage,kitchenId=null,onState=()=>{},onStatus=()=>{},onUser=()=>{}}={}){
    Object.assign(this,{fetcher,storage,kitchenId,onState,onStatus,onUser});
    this.kitchenName='Your kitchen';this.sharedVerified=false;
    this.user=null;this.configured=false;this.recovery=false;this.status='checking';this.local=emptyKitchen();this.base=emptyKitchen();this.revision=0;this.dirty=false;this.busy=false;this.generation=0;this.conflict=null;this.signingOut=false;
  }
  notify(status){this.status=status;this.onStatus(status,this);}
  cacheKey(accountId=this.user.id,kitchenId=this.kitchenId){
    return kitchenId?sharedCachePrefix(accountId)+encodeURIComponent(kitchenId):'pantry-table-account-'+accountId;
  }
  kitchenHeaders(accountId=this.user.id){
    return {'X-Kitchen-Account':accountId,...(this.kitchenId?{'X-Kitchen-Id':this.kitchenId}:{})};
  }
  persist(){if(!this.user)return;try{this.storage.setItem(this.cacheKey(),JSON.stringify({state:this.local,base:this.base,revision:this.revision,kitchenName:this.kitchenName}));}catch{this.storageFailed=true;}}
  async request(url,options={}){return this.fetcher(url,{...options,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)});}
  changes(accountId=this.user?.id,kitchenId=this.kitchenId){return accountId?pendingShoppingChecks(this.storage,accountId,kitchenId):[];}
  checked(checked){return applyShoppingChecks(checked,this.changes());}
  setShoppingCheck(key,checked){
    if(!this.user||this.signingOut||this.status==='revoked')return false;
    try{
      const previous=this.changes().filter(change=>change.key===key);
      const order=Math.max(Date.now(),(previous.at(-1)?.order??0)+1);
      // A new storage key prevents an older request from deleting a newer toggle.
      this.storage.setItem(shoppingCheckPrefix(this.user.id,this.kitchenId)+crypto.randomUUID(),JSON.stringify({key,checked,order}));
      this.acknowledge(previous);
    }catch{return false;}
    this.notify(this.conflict?'conflict':this.status==='offline'?'offline':'pending');
    clearTimeout(this.timer);this.timer=setTimeout(()=>this.sync(),500);
    return true;
  }
  rememberSession(session){
    this.sessionExpiresAt=Date.parse(session.session?.expiresAt);
    if(!this.kitchenId)this.markOfflineSession(session.user.id);
  }
  markOfflineSession(accountId){
    const expiresAt=this.sessionExpiresAt,kitchenId=this.kitchenId;
    if(!Number.isFinite(expiresAt))return;
    try{
      const prior=offlineSession(this.storage);
      if(prior?.accountId!==accountId||prior.expiresAt!==expiresAt||prior.kitchenId!==kitchenId){
        this.storage.setItem(offlineSessionKey,JSON.stringify({accountId,expiresAt,kitchenId}));
      }
    }catch{}
  }
  forgetSession(accountId){
    try{
      if(!accountId||offlineSession(this.storage)?.accountId===accountId)this.storage.removeItem(offlineSessionKey);
      return true;
    }catch{return false;}
  }
  readCache(accountId,kitchenId=this.kitchenId){
    try{
      const cached=JSON.parse(this.storage.getItem(this.cacheKey(accountId,kitchenId)));
      if(cached?.state?.version===1&&cached?.base?.version===1&&Number.isInteger(cached.revision))return cached;
    }catch{}
    return null;
  }
  useAccount(user,cached,show=true){
    this.user=user;this.storageFailed=false;this.conflict=null;
    this.base=cached?.base??emptyKitchen();this.local=cached?.state??emptyKitchen();this.revision=cached?.revision??0;
    this.dirty=!equal(this.local,this.base);this.onUser(user);if(show)this.onState(clone(this.local));
  }
  restoreOffline(){
    const session=offlineSession(this.storage);
    if(!session||session.expiresAt<=Date.now())return false;
    if(this.kitchenId&&this.kitchenId!==session.kitchenId)return false;
    const cached=this.readCache(session.accountId,session.kitchenId);
    if(!cached)return false;
    this.kitchenId=session.kitchenId;this.kitchenName=cached.kitchenName??'Your kitchen';
    this.sessionExpiresAt=session.expiresAt;this.cachedSession=true;
    this.useAccount({id:session.accountId},cached);
    this.notify('offline');
    return true;
  }
  async start({allowOffline=false}={}){
    if(this.signingOut)return;
    const generation=++this.generation;
    try{
      const setupResponse=await this.request('/api/setup');if(!setupResponse.ok)throw Error();
      const setup=await setupResponse.json();if(generation!==this.generation)return;
      this.configured=setup.configured;this.recovery=setup.recovery;this.verification=setup.verification;
      if(!setup.configured){this.notify('setup');return;}
      const response=await this.request('/api/auth/get-session');if(!response.ok)throw Error();
      const session=await response.json();if(generation!==this.generation)return;
      if(!session?.user){this.forgetSession();this.leaveAccount();return;}
      this.cachedSession=false;this.sharedVerified=false;this.rememberSession(session);
      this.useAccount(session.user,this.readCache(session.user.id),!this.kitchenId);this.notify('loading');
      await this.sync();
    }catch{
      if(generation!==this.generation)return;
      if(allowOffline&&!this.user&&this.restoreOffline())return;
      this.notify(this.user?'offline':'unavailable');
    }
  }
  setLocal(state){
    if(!this.user||this.signingOut)return;
    this.local=clone(state);this.dirty=!equal(this.local,this.base);this.persist();
    if(this.conflict){this.notify('conflict');return;}
    this.notify(this.dirty||this.changes().length?'pending':'synced');
    clearTimeout(this.timer);this.timer=setTimeout(()=>this.sync(),500);
  }
  acknowledge(changes){
    for(const {entry} of changes){
      try{this.storage.removeItem(entry);}catch{}
    }
  }
  reconcile(remote,base=this.base,acknowledged=[]){
    const result=mergeKitchen(base,this.local,remote.state);
    if(result.conflicts.length){this.acknowledge(acknowledged);this.conflict={remote,conflicts:result.conflicts};this.onState(clone(this.local));this.notify('conflict');return false;}
    this.local=result.state;this.base=clone(remote.state);this.revision=remote.revision;this.dirty=!equal(this.local,this.base);
    this.persist();this.acknowledge(acknowledged);this.onState(clone(this.local));return true;
  }
  async sync(){
    if(!this.user||this.busy||this.conflict||this.signingOut||this.status==='revoked')return;
    this.busy=true;const generation=this.generation;let retry=false;
    try{
      const before=clone(this.local),accountId=this.user.id,changes=this.changes(accountId);
      const sent={...before,checked:applyShoppingChecks(before.checked,changes)};
      const wasDirty=this.dirty||changes.length>0;
      this.notify('syncing');
      const headers=this.kitchenHeaders(accountId);
      const response=await this.request('/api/kitchen',wasDirty?{
        method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({revision:this.revision,state:sent}),
      }:{headers});
      if(generation!==this.generation)return;
      if(response.status===401){this.forgetSession(accountId);this.leaveAccount();this.notify('reauth');return;}
      if(response.status===412){this.forgetSession(accountId);this.leaveAccount();await this.start();return;}
      if(response.status===403&&this.kitchenId){this.revokeAccess(accountId);return;}
      if(response.status===400||response.status===413){this.notify('invalid');return;}
      if(!response.ok&&response.status!==409)throw Error();
      const remote=await response.json();if(generation!==this.generation)return;
      if(!remote.state||!Number.isInteger(remote.revision)||this.kitchenId&&remote.householdId!==this.kitchenId)throw Error();
      if(this.kitchenId){this.sharedVerified=true;this.kitchenName=remote.name||'Shared kitchen';this.markOfflineSession(accountId);}
      const saved=wasDirty&&response.ok;
      // The checkbox queue is overlaid only on the request, so concurrent local
      // edits are compared with the in-memory snapshot from before the overlay.
      if(!this.reconcile(remote,saved?before:this.base,saved?changes:[]))return;
      retry=this.dirty||this.changes().length>0;
      this.notify(retry?'pending':'synced');
    }catch{if(generation===this.generation)this.notify('offline');}
    finally{this.busy=false;if(retry||generation!==this.generation&&this.user){clearTimeout(this.timer);this.timer=setTimeout(()=>this.sync(),500);}}
  }
  resolveConflict(choice){
    if(!this.conflict)return;
    const {remote}=this.conflict;
    // Both complete versions stay available for export before choosing.
    if(choice==='cloud')this.local=clone(remote.state);
    this.base=clone(remote.state);this.revision=remote.revision;this.conflict=null;this.dirty=!equal(this.local,this.base);
    this.persist();this.onState(clone(this.local));this.notify(this.dirty?'pending':'synced');this.sync();
  }
  revokeAccess(accountId,announce=true){
    const kitchenId=this.kitchenId;
    if(!kitchenId)return;
    const cached=offlineSession(this.storage);
    if(cached?.accountId===accountId&&cached.kitchenId===kitchenId)this.forgetSession(accountId);
    this.acknowledge(this.changes(accountId,kitchenId));
    try{
      this.storage.removeItem(this.cacheKey(accountId,kitchenId));
      if(announce)this.storage.setItem(kitchenAccessEvent,JSON.stringify({accountId,kitchenId,when:Date.now()}));
    }catch{}
    ++this.generation;clearTimeout(this.timer);
    this.sharedVerified=false;this.local=emptyKitchen();this.base=emptyKitchen();
    this.revision=0;this.conflict=null;this.dirty=false;this.cachedSession=false;
    this.onUser(this.user);this.notify('revoked');
  }
  leaveAccount(){
    ++this.generation;clearTimeout(this.timer);
    this.user=null;this.cachedSession=false;this.sharedVerified=false;this.conflict=null;this.local=emptyKitchen();this.base=emptyKitchen();this.revision=0;this.dirty=false;this.storageFailed=false;
    this.onUser(null);this.notify('guest');
  }
  accountCacheKeys(accountId){
    return storageKeys(this.storage).filter(key=>key.startsWith(sharedCachePrefix(accountId))||key.startsWith(shoppingCheckPrefix(accountId)));
  }
  hasUnsyncedChanges({allKitchens=false}={}){
    if(this.dirty||this.conflict||this.storageFailed||this.changes().length)return true;
    if(!this.user)return false;
    const accountId=this.user.id;
    try{
      const keys=allKitchens?[this.cacheKey(accountId,null),...this.accountCacheKeys(accountId)]:[this.cacheKey()];
      return keys.some(key=>{
        if(key.startsWith(shoppingCheckPrefix(accountId)))return true;
        const cached=JSON.parse(this.storage.getItem(key));
        return Boolean(cached&&!equal(cached.state,cached.base));
      });
    }catch{return true;}
  }
  async personalBackup(){
    const accountId=this.user?.id;
    if(!accountId)throw new Error('Sign in to download your personal kitchen.');
    let response;
    try{response=await this.request('/api/kitchen',{headers:{'X-Kitchen-Account':accountId}});}catch{}
    if(this.user?.id!==accountId||response?.status===401||response?.status===412){
      throw new Error('Sign in again to download your personal kitchen.');
    }
    const remote=response?.ok?await response.json():null;
    if(this.user?.id!==accountId)throw new Error('Your signed-in account changed. Try again.');
    const cached=!this.kitchenId&&this.storageFailed?{state:this.local,base:this.base}:this.readCache(accountId,null);
    const changes=this.changes(accountId,null);
    function backup(state){return {...state,checked:applyShoppingChecks(state.checked,changes)};}
    if(!remote?.state){
      if(!cached)throw new Error('Connect to the internet to download your personal kitchen.');
      return {state:backup(cached.state),deviceOnly:true};
    }
    if(!cached)return {state:backup(remote.state)};
    const merged=mergeKitchen(cached.base,cached.state,remote.state);
    if(merged.conflicts.length)return {state:backup(cached.state),cloud:remote.state};
    return {state:backup(merged.state)};
  }
  finishSignOut(accountId,{clearDevice=false,deleted=false}={}){
    let cleared=this.forgetSession(accountId);
    if(clearDevice||deleted){
      try{
        const caches=[this.cacheKey(accountId,null),...this.accountCacheKeys(accountId)];
        if(clearDevice)caches.push('pantry-table-v1');
        for(const cache of caches)try{this.storage.removeItem(cache);}catch{cleared=false;}
      }catch{cleared=false;}
    }
    // Other tabs must drop the old account and any in-flight updates.
    try{this.storage.setItem('pantry-table-session-event',JSON.stringify({accountId,clearDevice,deleted,when:Date.now()}));}catch{cleared=false;}
    if(this.user?.id===accountId)this.leaveAccount();
    return {cleared};
  }
  async deleteAccount(password,confirmation){
    const accountId=this.user?.id;
    if(!accountId)throw new Error('Sign in again to delete your account.');
    if(this.signingOut)throw new Error('Wait for the current account request to finish.');
    this.signingOut=true;
    try{
      let response;
      try{
        response=await this.request('/api/auth/delete-kitchen-account',{
          method:'POST',headers:{'Content-Type':'application/json','X-Kitchen-Account':accountId},
          body:JSON.stringify({password,confirmation}),
        });
      }catch{throw new Error('Could not confirm deletion. Check your connection and sign in again if the account still exists.');}
      const result=await response.json().catch(()=>null);
      if(response.status===429)throw new Error('Too many attempts. Wait a minute and try again.');
      if(response.status===401)throw new Error('Sign in again to delete your account.');
      if(result?.code==='INVALID_PASSWORD')throw new Error('The current password did not match.');
      if(!response.ok||result?.deleted!==true)throw new Error('Could not delete your account. Try again shortly.');
      return this.finishSignOut(accountId,{deleted:true});
    }finally{this.signingOut=false;}
  }
  async signOut({clearDevice=false,discardUnsynced=false}={}){
    if(this.signingOut||this.busy)throw new Error('Wait for syncing to finish, then try again.');
    if(this.hasUnsyncedChanges({allKitchens:true})&&!(clearDevice&&discardUnsynced))throw new Error('Changes have not synced. Wait for sync, or back up your kitchen before clearing this device.');
    const accountId=this.user?.id;
    if(!accountId)throw new Error('You are already signed out.');
    this.signingOut=true;
    try{
      const response=await this.request('/api/auth/sign-out',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      if(!response.ok)throw new Error('Could not sign out. Please try again.');
      const {cleared}=this.finishSignOut(accountId,{clearDevice});
      return {cleared:clearDevice&&cleared};
    }finally{this.signingOut=false;}
  }
}
