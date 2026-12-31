// Run against a running loopback app backed by a disposable, migrated PostgreSQL database.
// This creates throwaway accounts and never accepts a production app URL.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const origin=new URL(process.env.PANTRY_TEST_ORIGIN||'http://127.0.0.1:3001');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.protocol==='http:','Use a disposable loopback app.');
const request=(path,{cookie,account,household,body,method=body===undefined?'GET':'POST'}={})=>fetch(new URL(path,origin),{
  method,redirect:'manual',headers:{origin:origin.origin,...(cookie?{cookie}:{}),...(account?{'X-Kitchen-Account':account}:{}),...(household?{'X-Kitchen-Id':household}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),
});
const setup=await (await request('/api/setup')).json();
assert.equal(setup.configured,true,'Start a test app with its disposable database configured.');
assert.equal(setup.recovery,false,'Disable email delivery when creating test accounts.');
async function create(name){
  const email=`${name}-${randomUUID()}@example.test`,password=randomUUID();
  const result=await request('/api/auth/sign-up/email',{body:{name,email,password}});
  assert.ok(result.ok,'A test account should be created.');
  const cookie=result.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  const {user}=await result.json();
  return {cookie,account:user.id,email,password};
}
const [a,b]=await Promise.all([create('kitchen-one'),create('kitchen-two')]);
assert.notEqual(a.account,b.account);
const kitchen='/api/kitchen';
const initial=await (await request(kitchen,a)).json();
const barcode='00036000291452';
const product={id:barcode,name:'Test lentils',unit:'each',category:'Other',location:'Pantry'};
const extra={id:'isolated-extra',key:'extra-isolated',week:'2026-12-21',name:'Test cream',unit:'each',quantity:1,category:'Dairy & eggs',manual:true};
const state={...initial.state,barcodeProducts:[product],pantry:[{...product,id:'isolation-item',barcode,quantity:2,expiry:''}],custom:[extra]};
assert.equal((await request(kitchen,{...a,method:'PUT',body:{revision:initial.revision,state}})).status,200);
const privateKitchen=await (await request(kitchen,a)).json();
assert.equal(privateKitchen.state.pantry[0].name,'Test lentils');
assert.equal(privateKitchen.state.pantry[0].barcode,barcode);
assert.deepEqual(privateKitchen.state.barcodeProducts,[product]);
assert.equal(privateKitchen.state.custom[0].category,'Dairy & eggs');
const other=await (await request(kitchen,b)).json();
assert.notEqual(privateKitchen.householdId,other.householdId);
assert.deepEqual(other.state.pantry,[]);
assert.deepEqual(other.state.barcodeProducts,[]);
assert.deepEqual(other.state.custom,[]);
assert.equal((await request(kitchen,{...b,account:a.account})).status,412);
assert.equal((await request(kitchen,{...b,account:a.account,method:'PUT',body:{revision:other.revision,state}})).status,412);
assert.deepEqual((await (await request(kitchen,b)).json()).state.pantry,[]);
const subscription='/api/calendar/subscription';
assert.equal((await request(subscription,{...a,method:'POST',body:{}})).status,200);
const link=(await (await request(subscription,a)).json()).url;
assert.ok(link);assert.equal((await fetch(link,{redirect:'manual'})).status,200);
assert.equal((await (await request(subscription,b)).json()).url,null);
assert.equal((await request(subscription,{...b,account:a.account,method:'DELETE'})).status,412);
assert.equal((await fetch(link,{redirect:'manual'})).status,200);
assert.equal((await request(subscription,{...a,method:'DELETE'})).status,200);
assert.equal((await fetch(link,{redirect:'manual'})).status,404);

const sharing='/api/kitchens';
const shared={...b,household:privateKitchen.householdId};
assert.equal((await request(kitchen,shared)).status,403);
const invitation=await request(sharing,{...a,body:{action:'invite'}});
assert.equal(invitation.status,201);
const token=new URL((await invitation.json()).url).hash.slice(1);
assert.equal((await request(sharing,{...a,body:{action:'join',token}})).status,409);
assert.equal((await request(sharing,{...b,body:{action:'join',token}})).status,200);
const sharedKitchen=await (await request(kitchen,shared)).json();
assert.equal(sharedKitchen.state.pantry[0].name,'Test lentils');
assert.equal((await request(subscription,shared)).status,403);
sharedKitchen.state.checked=[extra.week+'|'+extra.key];
assert.equal((await request(kitchen,{...shared,method:'PUT',body:{revision:sharedKitchen.revision,state:sharedKitchen.state}})).status,200);
assert.deepEqual((await (await request(kitchen,a)).json()).state.checked,sharedKitchen.state.checked);
assert.deepEqual((await (await request(kitchen,b)).json()).state.checked,[]);
assert.equal((await request(sharing,{...a,method:'DELETE',body:{action:'remove-member',id:b.account}})).status,200);
assert.equal((await request(kitchen,shared)).status,403);
assert.equal((await request(kitchen,{...shared,method:'PUT',body:{revision:sharedKitchen.revision,state:sharedKitchen.state}})).status,403);
assert.equal((await request(sharing,{...b,body:{action:'join',token}})).status,404);

assert.equal((await request('/api/auth/sign-out',{...a,body:{}})).status,200);
assert.equal((await request(kitchen,a)).status,401,'Revoked session must not read its kitchen.');
assert.equal((await request(kitchen,b)).status,200,'Signing out must not affect another account.');
console.log('Account isolation, invite acceptance, shared editing, access removal, calendar revocation, and sign-out passed.');

async function signIn({email,password,account}){
  const result=await request('/api/auth/sign-in/email',{body:{email,password}});
  assert.equal(result.status,200);
  return {cookie:result.headers.getSetCookie().map(value=>value.split(';')[0]).join('; '),account};
}
const aAgain=await signIn(a),aOtherSession=await signIn(a);
const stay=(await (await request(kitchen,b)).json()).state;
const stayLink=(await (await request(subscription,{...b,body:{}})).json()).url;
const deletedLink=(await (await request(subscription,{...aAgain,body:{}})).json()).url;
const bInvite=await request(sharing,{...b,body:{action:'invite'}});
assert.equal(bInvite.status,201);
const bToken=new URL((await bInvite.json()).url).hash.slice(1);
assert.equal((await request(sharing,{...aAgain,body:{action:'join',token:bToken}})).status,200);
const deletion='/api/auth/delete-kitchen-account';
assert.equal((await request(deletion,{...aAgain,body:{password:'wrong-password',confirmation:'DELETE'}})).status,400);
assert.equal((await request(deletion,{...aAgain,body:{password:a.password,confirmation:'DELETE'}})).status,200);
assert.equal((await request(kitchen,aAgain)).status,401);
assert.equal((await request(kitchen,aOtherSession)).status,401);
assert.equal((await fetch(deletedLink,{redirect:'manual'})).status,404);
assert.equal((await fetch(stayLink,{redirect:'manual'})).status,200);
assert.deepEqual((await (await request(kitchen,b)).json()).state,stay);
assert.deepEqual((await (await request(sharing,b)).json()).members,[]);
console.log('Account deletion revoked both sessions and the personal calendar, and preserved the joined kitchen.');
