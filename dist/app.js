import {parseRecipePages,maxRecipePages,maxRecipePageText,maxRecipeIngredients,maxRecipeSteps} from './recipe-scan.js';
import {parseReceipt,addReceiptItems,maxReceiptItems,maxReceiptText} from './receipt.js';
import {barcodeKey,barcodeCandidates,barcodeDefaults,barcodeProductValid,addBarcodeStock,removeBarcodeStock} from './barcodes.js';
import {recommendRecipes} from './recommendations.js';
import {base,shoppingList,monday,shiftWeek,normalize,dateKey} from './logic.js';
import {dinnerEntries,openDinnerDays,reviewDinners,suggestDinners} from './weekly-planner.js';
import {seed,photos} from './seed.js';
import {allUnits,packageUnits,measureUnits,unitLabels} from './units.js';
import {groceryAisles,aisleKeys,groceryAisle,groupedGroceries} from './grocery-aisles.js';
import {storageLocations,maxStockQuantity,purchaseLocation,putAwayPurchases} from './purchases.js';
import {KitchenSync,emptyKitchen} from './sync.js';
import {kitchenAccessEvent,offlineSession,offlineSessionKey,shoppingCheckPrefix} from './shopping-offline.js';
import {consumeIngredients,restorePantry,recordCooking,removeCooking,recipesLastCooked} from './cooking.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={home:'▦',pantry:'▤',planner:'▦',recipes:'▧',shopping:'♧',calendar:'▦'};
const units=allUnits,categories=['Produce','Grains','Dairy & eggs','Protein','Canned goods','Staples','Bakery','Frozen','Other'];
const uid=()=>crypto.randomUUID(),fmt=n=>Number(n.toFixed(2)).toString();

const offlinePage=document.documentElement.hasAttribute('data-offline-shopping');
const params=new URLSearchParams(location.search);
const requestedKitchen=params.get('kitchen');
const kitchenId=/^[a-zA-Z0-9_-]{1,100}$/.test(requestedKitchen||'')?requestedKitchen:null;
function guestKitchen(){
  try{const guest=JSON.parse(localStorage.getItem('pantry-table-v1'));validateBackup(guest);validateIds(guest);return guest;}catch{return null;}
}
function demoKitchen(){
  const demo=seed();validateBackup(demo);return demo;
}
let guest=guestKitchen(),state=guest||demoKitchen(),hasAccountList=false;
let view=offlinePage||params.get('view')==='shopping'?'shopping':'home',week=monday(),search='',filter='All',audit=false,calendarMonth=monday().slice(0,7),lastCookedSort='newest';
const savedWeek=params.get('week')||'';
if(view==='shopping'&&/^\d{4}-\d{2}-\d{2}$/.test(savedWeek)){
  const parsed=new Date(savedWeek+'T12:00:00');
  if(Number.isFinite(parsed.getTime())&&monday(parsed)===savedWeek)week=savedWeek;
}
let cloud,stopBarcodeCamera,stopReceiptScan,offlineReady=false;
function savedOfflineSession(){
  const session=offlineSession(localStorage);
  return session&&session.expiresAt>Date.now()?session:null;
}
const hasOfflineList=()=>{
  if(!offlineReady)return false;
  if(!cloud?.user)return Boolean(guest);
  const session=savedOfflineSession();
  return session?.accountId===cloud.user.id&&session.kitchenId===cloud.kitchenId&&hasAccountList&&!cloud.storageFailed;
};
function save(){if(cloud?.user){cloud.setLocal(state);return;}try{localStorage.setItem('pantry-table-v1',JSON.stringify(state));guest=state;}catch{toast('Your browser could not save changes. Export a backup from Settings.');}}
const checkedKeys=()=>cloud?.checked(state.checked)??state.checked;
const backupState=()=>({...state,checked:checkedKeys()});
function replaceKitchen(data){
  for(const change of cloud.changes())cloud.setShoppingCheck(change.key,data.checked.includes(change.key));
  state=data;save();render();
}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');setTimeout(()=>$('#toast').classList.remove('show'),3600);}
const needs=()=>shoppingList(state.pantry,state.recipes,state.plan,week,state.history);
const date=d=>new Date(d+'T12:00:00');
function weekLabel(selectedWeek=week){const start=date(selectedWeek),end=date(week);end.setDate(end.getDate()+6);return start.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' – '+end.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});}
function rememberShoppingView(){
  const url=new URL(location.href);
  if(view==='shopping'){url.searchParams.set('view','shopping');url.searchParams.set('week',week);}
  else if(url.searchParams.get('view')==='shopping'){url.searchParams.delete('view');url.searchParams.delete('week');}
  if(url.href!==location.href)history.replaceState(history.state,'',url);
}
function goto(next){view=next;search='';filter='All';audit=false;rememberShoppingView();render();window.scrollTo(0,0);}
function badge(r){const missing=shoppingList(state.pantry,[r],[{week,recipeId:r.id,servings:r.servings}],week).length;return `<span class="availability ${missing?'':'ready'}">${missing?`${missing} ingredient${missing>1?'s':''} to shop`:'Everything in your pantry'}</span>`;}
function recipeCard(r,availability){return `<article class="recipe-card"><button class="image-button" data-recipe="${r.id}" aria-label="View ${esc(r.name)}"><img src="${esc(r.image||photos.salad)}" alt="" loading="lazy"><span class="photo-tag">${esc(r.category)}</span></button><div class="recipe-body"><div class="meta">◷ ${r.minutes} min <span>·</span> ${r.servings} servings</div><button class="text-button recipe-title" data-recipe="${r.id}">${esc(r.name)}</button>${availability??badge(r)}<button class="recipe-plan" data-plan="${r.id}">＋ Add to plan</button></div></article>`;}
function render(){if(offlinePage){renderOfflineShopping();return;}if(cloud?.kitchenId&&!hasAccountList){renderSharedLoading();return;}const missing=needs().length;$('#app').innerHTML=`<aside class="sidebar"><a class="brand" href="#" data-nav="home"><img src="/icon.svg" alt=""><span>stock<span class="amp"> & </span>simmer<small>A LITTLE MORE HOMEMADE</small></span></a><nav>${[['home','Overview'],['pantry','My pantry'],['planner','Meal planner'],['calendar','Calendar'],['recipes','Recipes'],['shopping','Shopping list']].map(([id,label])=>`<button class="nav-item ${((view==='recommend'? 'recipes':view)===id)?'active':''}" data-nav="${id}"><span class="nav-icon">${icons[id]}</span>${label}${id==='shopping'&&missing?`<span class="count">${missing}</span>`:''}</button>`).join('')}</nav><div class="sidebar-tip"><span class="sprout">♧</span><strong>Good food starts here.</strong><p>Use what you have.<br>Plan what you love.<br>Waste a little less.</p></div><button class="profile" id="settings"><span class="avatar">Y</span><span>Your kitchen<small id="profile-status">${esc(syncLabel())}</small></span><span>⚙</span></button></aside><div class="workspace"><header class="topbar"><div><span class="breadcrumb">${esc(cloud?.kitchenName||'Your kitchen')}</span><span class="divider">/</span>${{home:'Overview',pantry:'My pantry',planner:'Meal planner',recipes:'Recipes',recommend:'Use what I have',shopping:'Shopping list',calendar:'Calendar'}[view]}</div><div class="sync-controls" id="sync-controls">${authControls()}</div></header><main><div id="sync-notice">${syncNotice()}</div>${view==='home'?home():view==='pantry'?pantry():view==='planner'?planner():view==='recipes'?recipes():view==='recommend'?recommendations():view==='calendar'?calendar():shopping()}</main><footer>Made for real life. And really good food.<nav class="site-footer-links" aria-label="Site information"><a href="/privacy">Privacy &amp; Security</a><a href="/legal">Legal</a></nav></footer></div>`;bind();}
function title(kicker,heading,desc,actions=''){return `<div class="page-heading"><div><div class="eyebrow">${kicker}</div><h1>${heading}</h1><p>${desc}</p></div><div class="heading-actions">${actions}</div></div>`;}
function demoBanner(){return state.demo?`<div class="demo-banner"><span><strong>A taste of what’s possible.</strong> You’re exploring a sample kitchen. Make it yours whenever you’re ready.</span><button id="clear-demo">Start my kitchen</button></div>`:'';}
function home(){const planned=state.plan.filter(m=>m.week===week);return `${title('YOUR KITCHEN, CONNECTED','A good week starts here.','A little less “what’s for dinner?” A little more looking forward to it.',`<button class="button primary" data-nav="planner">＋ Plan a meal</button>`)}${demoBanner()}<section class="hero"><div class="hero-copy"><div class="eyebrow">FROM PANTRY TO PLATE</div><h2>Less guesswork.<br>More good food.</h2><p>Bring your pantry, recipes, and plans together.<br>We’ll take care of the shopping list.</p><button class="button light" id="suggest-dinners-home">Suggest dinners</button><div class="hero-foot">A plan that starts with what you already have.</div></div><div class="hero-image"><img src="${photos.salad}" alt="A colorful bowl of fresh vegetables"><span class="hero-label">A fresh start for your kitchen <span>✳</span></span></div></section><section class="stats"><button data-nav="pantry"><span class="stat-icon">▤</span><div><strong>${state.pantry.length}</strong><span>items in your pantry</span></div><span class="stat-link">View pantry</span></button><button data-nav="planner"><span class="stat-icon peach">▦</span><div><strong>${planned.length}</strong><span>meals planned this week</span></div><span class="stat-link">View plan</span></button><button data-nav="shopping"><span class="stat-icon yellow">♧</span><div><strong>${needs().length}</strong><span>ingredients to pick up</span></div><span class="stat-link">View list</span></button></section><section class="section"><div class="section-heading"><div><h2>On the menu this week</h2><p>${weekLabel()} <span class="tiny-pill">${planned.length} meals planned</span></p></div><button class="text-button" data-nav="planner">Open meal planner</button></div><div class="week-strip">${Array.from({length:7},(_,i)=>{const day=date(week);day.setDate(day.getDate()+i);const meals=planned.filter(m=>m.day===i);return `<button class="day-preview ${dateKey(day)===dateKey(new Date())?'today':''}" data-day="${i}"><div>${day.toLocaleDateString('en-US',{weekday:'short'})}<span>${day.getDate()}</span></div>${meals.length?meals.map(m=>{const r=state.recipes.find(r=>r.id===m.recipeId);return r?`<img src="${esc(r.image||photos.salad)}" alt=""><small>${esc(r.name)}</small>`:'';}).join(''):'<span class="day-add">＋</span><small class="muted">Something delicious?</small>'}</button>`;}).join('')}</div></section><section class="section"><div class="section-heading"><div><div class="eyebrow">A LITTLE INSPIRATION</div><h2>Good food, within reach</h2><p>Your recipes, ready for the week ahead.</p></div><button class="text-button" data-nav="recipes">Browse recipes</button></div><div class="recipe-grid">${state.recipes.slice(0,3).map(recipeCard).join('')||empty('Your recipe book starts here.','Add a recipe','recipes')}</div></section>`;}
function empty(text,label,nav){return `<div class="empty"><span>♧</span><h3>${text}</h3>${nav?`<button class="button" data-nav="${nav}">${label}</button>`:''}</div>`;}
function pantry(){const items=state.pantry.filter(p=>(filter==='All'||p.location===filter)&&normalize(p.name).includes(normalize(search)));return `${title('KNOW WHAT YOU HAVE','My pantry','Your shelves, fridge, and freezer. All in one place.',`<button class="button" data-nav="recommend">Use what I have</button><button class="button" id="audit">${audit?'Finish audit':'☷ Audit pantry'}</button><button class="button" id="scan-add">Scan to add</button><button class="button" id="scan-remove">Scan to remove</button><button class="button" id="scan-receipt">Scan Receipt</button><button class="button primary" id="add-item">＋ Add item</button>`)}${audit?'<div class="notice">Audit mode: count what you have and update each quantity. Changes save as you go.</div>':''}<div class="toolbar"><div class="tabs">${['All','Pantry','Fridge','Freezer','Counter'].map(t=>`<button data-filter="${t}" class="${filter===t?'selected':''}">${t}</button>`).join('')}</div><input class="search" id="search" type="search" placeholder="Search your pantry…" value="${esc(search)}" aria-label="Search pantry"></div><div class="panel inventory"><div class="table-head"><span>Ingredient</span><span>On hand</span><span>Location</span><span>Best before</span><span></span></div>${items.map(p=>`<div class="inventory-row"><div class="ingredient-name"><span class="ingredient-icon">${{'Produce':'♧','Grains':'▧','Dairy & eggs':'◉','Staples':'◈'}[p.category]||'▤'}</span><span><strong>${esc(p.name)}</strong><small>${esc(p.category)}${p.useSoon===true?' · Use soon':''}${p.packageQuantity?` · ${fmt(p.packageQuantity)} ${esc(p.packageUnit)} per ${esc(p.unit)}`:''}</small></span></div><div>${audit?`<input type="number" min="0" step="any" aria-label="Count ${esc(p.name)}" data-count="${p.id}" value="${p.quantity}">`:fmt(p.quantity)} <span class="muted">${esc(p.unit)}</span></div><span class="location">${esc(p.location)}</span><span class="${p.expiry&&p.expiry<dateKey(new Date())?'expired':'muted'}">${p.expiry?date(p.expiry).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'Not set'}</span><button class="button small" data-edit-item="${p.id}">Edit</button></div>`).join('')||empty('No ingredients here yet.')}<div class="table-footer">${items.length} items <span>Keep quantities current for a more accurate shopping list.</span></div></div><p class="help-text">Ingredient names connect your pantry and recipes. Use the same name in both, such as “Cherry tomatoes”.</p>`;}
function weekControl(){return `<div class="week-control"><button id="prev-week" aria-label="Previous week">‹</button><span>${weekLabel()}</span><button id="next-week" aria-label="Next week">›</button><button id="this-week">Today</button></div>`;}
function planner(){return `${title('MAKE ROOM FOR GOOD FOOD','Your week, on a plate.','Plan the meals. We’ll find what’s missing from your pantry.',`<button class="button" data-nav="shopping">View shopping list</button><button class="button" id="add-meal">＋ Plan a meal</button><button class="button primary" id="suggest-dinners">Suggest dinners</button>`)}<div class="toolbar">${weekControl()}<span class="muted">Plan for any day, any appetite.</span></div><div class="planner">${Array.from({length:7},(_,i)=>{const d=date(week);d.setDate(d.getDate()+i);return `<section class="plan-day"><div class="plan-date"><strong>${d.toLocaleDateString('en-US',{weekday:'long'})}</strong><span>${d.toLocaleDateString('en-US',{month:'short',day:'numeric'})}</span></div><div class="meal-slots">${['Breakfast','Lunch','Dinner'].map(slot=>{const m=state.plan.find(p=>p.week===week&&p.day===i&&p.slot===slot),r=m&&state.recipes.find(r=>r.id===m.recipeId);return `<div class="meal-slot"><span class="meal-label">${slot}</span>${r?`<div class="planned-meal"><button data-recipe="${r.id}" class="meal-detail"><img src="${esc(r.image||photos.salad)}" alt=""><span><strong>${esc(r.name)}</strong><small>${m.servings} servings · ${r.minutes} min</small></span></button><div class="meal-tools">${madeCheckbox(m)}<button data-edit-meal="${m.id}" aria-label="Edit ${esc(r.name)}">Edit</button><button data-remove-meal="${m.id}" aria-label="Remove ${esc(r.name)}">×</button></div></div>`:`<button class="add-slot" data-slot="${i}|${slot}">＋ Plan ${slot.toLowerCase()}</button>`}</div>`;}).join('')}</div></section>`;}).join('')}</div>`;}
function recipes(){const visible=state.recipes.filter(r=>(filter==='All'||r.category===filter)&&normalize(r.name).includes(normalize(search)));return `${title('KEEP THE KEEPERS','Your recipe book.','Weeknight favorites, slow Sunday staples, and everything in between.',`<button class="button primary" id="add-recipe">＋ Add recipe</button><button class="button" id="scan-recipe">Scan Recipe</button><button class="button" id="shared-recipes">Shared recipes</button><button class="button" data-nav="recommend">Use what I have</button>`)}<div class="toolbar"><div class="tabs">${['All',...new Set(state.recipes.map(r=>r.category))].map(t=>`<button data-filter="${esc(t)}" class="${filter===t?'selected':''}">${esc(t)}</button>`).join('')}</div><input class="search" id="search" type="search" placeholder="Find a recipe…" value="${esc(search)}" aria-label="Search recipes"></div><div class="recipe-grid library">${visible.map(recipeCard).join('')||empty('No recipes found.')}</div>`;}
function recommendations(){
  const {ready,almost}=recommendRecipes(state.pantry,state.recipes,dateKey(new Date()));
  const tiles=rows=>rows.map(({recipe,missing,useSoon})=>recipeCard(recipe,
    `<div class="recommend-stock"><span class="availability ${missing.length?'':'ready'}">${missing.length?`Still need: ${esc(missing.join(', '))}`:'Everything in your pantry'}</span>${useSoon.length?`<small>Uses items marked “Use soon”: ${esc(useSoon.join(', '))}</small>`:''}</div>`
  )).join('');
  const group=(heading,rows,message)=>`<section class="section"><div class="section-heading"><h2>${heading}</h2></div><div class="recipe-grid library">${rows.length?tiles(rows):empty(message)}</div></section>`;
  return `${title('COOK FROM YOUR PANTRY','Use what I have','Find meals for the ingredients you already bought.',`<button class="button" data-nav="recipes">Recipe book</button><button class="button" data-nav="pantry">Manage pantry</button>`)}
  <p class="help-text">Suggestions use each recipe’s listed servings and skip items past their best-before date. Mark items “Use soon” in your pantry to prioritize recipes that use them.</p>
  ${group('Ready to cook',ready,'No recipes have every ingredient on hand.')}
  ${group('Missing only 1 or 2 ingredients',almost,'No near matches in your recipe book.')}`;
}
function shoppingRows(){
  const all=[...needs(),...state.custom.filter(c=>c.week===week)],checked=new Set(checkedKeys());
  return `<div class="panel grocery-list"><div class="list-heading"><h2>The essentials</h2><span>${all.length} items · ${all.filter(n=>checked.has(week+'|'+n.key)).length} checked</span></div>${groupedGroceries(all,state.pantry).map(group=>`<section class="grocery-aisle"><h3>${esc(group.label)}</h3>${group.rows.map(n=>`<label class="grocery-item ${checked.has(week+'|'+n.key)?'checked':''}"><input type="checkbox" data-check="${esc(n.key)}" ${checked.has(week+'|'+n.key)?'checked':''}><span><strong>${esc(n.name)}</strong><small>${n.recipes?esc(n.recipes.join(' · ')):'Extra for your kitchen'}</small></span><strong>${fmt(n.quantity)} <span class="muted">${esc(n.unit)}</span></strong>${n.manual&&!offlinePage?`<button class="remove-extra" data-remove-extra="${n.id}" aria-label="Remove ${esc(n.name)}">×</button>`:''}</label>`).join('')}</section>`).join('')||(offlinePage?empty('You’re all stocked up.'):empty('You’re all stocked up.','Plan another meal','planner'))}</div>`;
}
function shopping(){return `${title('JUST WHAT YOU NEED','A smarter shopping list.','What you need for your meals, organized by grocery aisle.',`<button class="button" id="add-grocery">＋ Add extra</button><button class="button primary" id="purchase">Put checked items away</button>`)}<div class="toolbar">${weekControl()}<div class="shopping-tools"><span id="offline-ready" class="help-text"${hasOfflineList()?"":" hidden"}>Available offline on this device</span><button class="text-button" id="print">Print list</button></div></div><div class="shopping-layout">${shoppingRows()}<aside class="shopping-note"><div class="eyebrow">A LIST THAT KEEPS UP</div><h2>From your plan.<br>For your pantry.</h2><p>Ingredients are combined across your remaining meals this week, then compared with what you have.</p><hr><p>Check items as you shop. When you put them away, confirm what you bought and where it goes.</p><small>Different measurement types stay separate. For example, grams and cups need their own entries.</small></aside></div>`;}
function renderSharedLoading(){
  const status=cloud.status;
  const message=status==='revoked'?'You no longer have access to this kitchen.'
    :status==='guest'||status==='reauth'?'Sign in to open this shared kitchen.'
    :status==='offline'||status==='unavailable'?'Connect to the internet to open this kitchen.'
    :'Opening your shared kitchen…';
  $('#app').innerHTML=`<main class="offline-shop"><header class="offline-shop-header"><h1>Shared kitchen</h1><a class="button small" href="/">Open your kitchen</a></header>
    <p role="status">${message}</p>${status==='guest'||status==='reauth'?'<a class="button primary" href="/login">Sign in</a>':''}</main>`;
}
function offlineNotice(){
  if(cloud?.status==='revoked')return 'You no longer have access to this kitchen.';
  if(cloud?.status==='reauth')return 'Sign in again when connected to sync your saved check-offs.';
  if(cloud?.conflict)return 'Your kitchen changed on another device. Open your kitchen online to review the changes.';
  if(cloud?.status==='invalid')return 'Your changes are saved here. Open your kitchen online to review them.';
  if(!cloud?.user)return 'Guest list saved on this device.';
  if(cloud.hasUnsyncedChanges())return 'Check-offs saved on this device. They’ll sync when you’re back online.';
  if(cloud.status==='synced')return 'Your shopping list is up to date.';
  return 'You can check off items offline.';
}
function renderOfflineShopping(){
  const focused=document.activeElement?.dataset.check;
  const ready=cloud?.user?hasAccountList:!cloud?.kitchenId&&Boolean(guest);
  const checking=cloud?.status==='checking';
  $('#app').innerHTML=`<main class="offline-shop"><header class="offline-shop-header"><div><img src="/icon.svg" alt="" width="32" height="32"><h1>Shopping list</h1></div><a class="button small" href="${cloud?.status!=='revoked'&&cloud?.kitchenId?'/?kitchen='+encodeURIComponent(cloud.kitchenId):'/'}">Open kitchen</a></header>
     ${ready?`${cloud?.kitchenId?`<p class="help-text">${esc(cloud.kitchenName)}</p>`:''}<p id="offline-sync-note" role="status">${esc(offlineNotice())}</p><div class="toolbar">${weekControl()}</div>${shoppingRows()}`:`<p id="offline-sync-note" role="status">${checking?'Opening your saved list…':cloud?.status==='revoked'?offlineNotice():'Open Stock &amp; Simmer while connected to save a shopping list on this device.'}</p>`}
  </main>`;
  if(ready)bindShopping();
  if(focused)Array.from(document.querySelectorAll('[data-check]')).find(input=>input.dataset.check===focused)?.focus();
}
function bindShopping(){
  function selectWeek(next){week=next;if(view==='shopping')rememberShoppingView();render();}
  on('prev-week',()=>selectWeek(shiftWeek(week,-1)));
  on('next-week',()=>selectWeek(shiftWeek(week,1)));
  on('this-week',()=>selectWeek(monday()));
  document.querySelectorAll('[data-check]').forEach(input=>input.onchange=()=>{
    const key=week+'|'+input.dataset.check;
    if(cloud?.user){
      if(!cloud.setShoppingCheck(key,input.checked))toast('This browser could not save that check-off.');
    }else{
      state.checked=state.checked.filter(value=>value!==key);
      if(input.checked)state.checked.push(key);
      save();
    }
    render();
    Array.from(document.querySelectorAll('[data-check]')).find(replacement=>replacement.dataset.check===input.dataset.check)?.focus();
  });
}
function bind(){
bindSyncControls();
document.querySelectorAll('[data-edit-history]').forEach(b=>b.onclick=()=>{const h=state.history.find(h=>h.id===b.dataset.editHistory);cookForm(h.recipeId,null,h.date,h);});
document.querySelectorAll('[data-cook-meal]').forEach(e=>e.onclick=()=>{const m=state.plan.find(p=>p.id===e.dataset.cookMeal);cookForm(m.recipeId,m);});
$('#last-cooked-sort')?.addEventListener('change',event=>{lastCookedSort=event.target.value;render();$('#last-cooked-sort')?.focus();});
on('previous-month',()=>changeMonth(-1));on('following-month',()=>changeMonth(1));on('current-month',()=>{calendarMonth=dateKey(new Date()).slice(0,7);render();});on('log-cooking',()=>cookForm());
on('calendar-subscription',()=>calendarSubscription());
bindMadeControls();
document.querySelectorAll('[data-calendar-day]').forEach(e=>e.onclick=()=>dayDetails(e.dataset.calendarDay));
document.querySelectorAll('[data-nav]').forEach(e=>e.onclick=ev=>{ev.preventDefault();goto(e.dataset.nav);});document.querySelectorAll('[data-recipe]').forEach(e=>e.onclick=()=>showRecipe(e.dataset.recipe));document.querySelectorAll('[data-plan]').forEach(e=>e.onclick=()=>mealForm({recipeId:e.dataset.plan}));document.querySelectorAll('[data-day]').forEach(e=>e.onclick=()=>mealForm({day:Number(e.dataset.day)}));document.querySelectorAll('[data-filter]').forEach(e=>e.onclick=()=>{filter=e.dataset.filter;render();});$('#search')?.addEventListener('input',e=>{const pos=e.target.selectionStart;search=e.target.value;render();$('#search').focus();$('#search').setSelectionRange(pos,pos);});on('add-item',()=>itemForm());on('scan-add',()=>barcodeDialog('add'));on('scan-remove',()=>barcodeDialog('remove'));on('scan-receipt',receiptDialog);document.querySelectorAll('[data-edit-item]').forEach(e=>e.onclick=()=>itemForm(state.pantry.find(p=>p.id===e.dataset.editItem)));on('audit',()=>{audit=!audit;render();});document.querySelectorAll('[data-count]').forEach(e=>e.onchange=()=>{if(!e.validity.valid||e.value==='')return;state.pantry.find(p=>p.id===e.dataset.count).quantity=Number(e.value);save();});on('add-recipe',()=>recipeForm());on('scan-recipe',scanRecipeDialog);on('shared-recipes',recipeLibrary);on('add-meal',()=>mealForm());on('suggest-dinners',weeklyPlanning);on('suggest-dinners-home',()=>{goto('planner');weeklyPlanning();});document.querySelectorAll('[data-slot]').forEach(e=>e.onclick=()=>{const [day,slot]=e.dataset.slot.split('|');mealForm({day:Number(day),slot});});document.querySelectorAll('[data-edit-meal]').forEach(e=>e.onclick=()=>mealForm(state.plan.find(m=>m.id===e.dataset.editMeal)));document.querySelectorAll('[data-remove-meal]').forEach(e=>e.onclick=()=>{state.plan=state.plan.filter(m=>m.id!==e.dataset.removeMeal);save();render();toast('Meal removed. Shopping list updated.');});bindShopping();on('purchase',purchase);on('add-grocery',groceryForm);document.querySelectorAll('[data-remove-extra]').forEach(e=>e.onclick=ev=>{ev.preventDefault();state.custom=state.custom.filter(c=>c.id!==e.dataset.removeExtra);save();render();});on('print',()=>window.print());on('settings',settings);on('clear-demo',()=>confirmAction('Start your own kitchen?','This clears the sample pantry, recipes, and meal plans. Add your own ingredients and favorites next.',()=>{replaceKitchen(emptyKitchen());goto('pantry');toast('Your kitchen is ready. Add your first ingredient.');}));}
function on(id,fn){const e=document.getElementById(id);if(e)e.onclick=fn;}
function modal(title,body){stopReceiptScan?.();stopReceiptScan=null;stopBarcodeCamera?.();stopBarcodeCamera=null;const d=$('#modal');d.innerHTML=`<div class="modal-top"><h2 id="modal-title">${title}</h2><button id="close-modal" aria-label="Close dialog">×</button></div>${body}`;d.setAttribute('aria-labelledby','modal-title');on('close-modal',()=>d.close());if(!d.open)d.showModal();}
function options(values,current){return values.map(v=>`<option ${v===current?'selected':''} value="${esc(v)}">${esc(unitLabels[v]||v)}</option>`).join('');}
function field(label,input){return `<label class="field"><span>${label}</span>${input}</label>`;}
function actions(label,deleteId=''){return `<div class="form-actions">${deleteId?`<button type="button" class="text-button danger" id="${deleteId}">Delete</button>`:''}<button type="submit" class="button primary">${label}</button></div>`;}
function confirmAction(title,body,fn){modal(title,`<p>${body}</p><div class="form-actions"><button class="button" id="cancel">Cancel</button><button class="button primary" id="confirm">Confirm</button></div>`);on('cancel',()=>$('#modal').close());on('confirm',()=>{$('#modal').close();fn();});}
const barcodeFormatField=()=>`<div data-barcode-formats hidden>${field('Barcode format',`<select name="barcodeFormat"><option value="">Choose the format on the package</option><option value="EAN-8">EAN-8</option><option value="UPC-E">UPC-E (compact UPC)</option></select>`)}<p class="help-text">These digits could identify two products. Pick the format or use the camera to tell them apart.</p></div>`;
function bindBarcodeInput(form,fieldName,error){
  const input=form.elements[fieldName],select=form.elements.barcodeFormat,panel=form.querySelector('[data-barcode-formats]');
  function refresh(reset=false){
    const candidates=barcodeCandidates(input.value);
    if(reset){select.value='';error.textContent='';}
    panel.hidden=candidates.length!==2;select.disabled=panel.hidden;
    return candidates;
  }
  input.addEventListener('input',()=>refresh(true));
  select.addEventListener('change',()=>{error.textContent='';});
  refresh();
  return ()=>{
    const candidates=refresh();
    if(candidates.length===1)return candidates[0].code;
    if(candidates.length===2){
      const match=candidates.find(c=>c.format===select.value);
      if(match)return match.code;
      error.textContent='Choose EAN-8 or UPC-E to use this barcode.';
      select.focus();return null;
    }
    error.textContent='Check the digits under the UPC or EAN barcode and try again.';
    return null;
  };
}
function itemForm(item={},scan=false){
  modal(item.id?'Edit pantry item':scan?'Add scanned item':'Add to your pantry',`<form id="item-form">${field('Ingredient name',`<input name="name" required maxlength="100" value="${esc(item.name||'')}" placeholder="e.g. Chickpeas" list="ingredient-names">`)}<datalist id="ingredient-names">${[...new Set(state.recipes.flatMap(r=>r.ingredients.map(i=>i.name)))].map(n=>`<option value="${esc(n)}">`).join('')}</datalist>${scan?`<p class="help-text">Barcode ${esc(item.barcode)}. Confirm the quantity and location before saving.</p>`:field('Retail barcode (optional)',`<input name="barcode" type="text" inputmode="numeric" maxlength="25" value="${esc(item.barcode||'')}" placeholder="Digits under the barcode">`)+barcodeFormatField()}<p class="form-error" id="item-error" role="status"></p><div class="form-grid">${field('Quantity',`<input name="quantity" required type="number" min="${scan?0.000001:0}" max="1000000" step="any" value="${item.quantity??1}">`)}${field('Unit',`<select name="unit">${options(units,item.unit||'each')}</select>`)}</div><div id="package-fields" class="package-fields"><h3>Size of each package (optional)</h3><p class="help-text">For example, 400 grams per can. This lets recipes use the correct amount from your packages.</p><div class="form-grid">${field('Amount per package',`<input name="packageQuantity" type="number" min="0.001" max="1000000" step="any" placeholder="e.g. 400" value="${item.packageQuantity??''}">`)}${field('Package measurement',`<select name="packageUnit">${options(measureUnits,item.packageUnit||'g')}</select>`)}</div></div><div class="form-grid">${field('Category',`<select name="category">${options(categories,item.category||'Produce')}</select>`)}${field('Location',`<select name="location">${options(storageLocations,item.location||'Pantry')}</select>`)}</div>${field('Best before (optional)',`<input name="expiry" type="date" value="${esc(item.expiry||'')}">`)}<label class="made-check"><input type="checkbox" name="useSoon" ${item.useSoon===true?'checked':''}><span>Use soon</span></label><p class="help-text">Prioritize this ingredient in “Use what I have”.</p>${actions('Save item',item.id?'delete-item':'')}</form>`);
  const form=$('#item-form'),unitSelect=form.elements.unit;
  const readBarcode=scan?null:bindBarcodeInput(form,'barcode',$('#item-error'));
  function packageVisibility(){const visible=packageUnits.includes(unitSelect.value);$('#package-fields').hidden=!visible;for(const input of $('#package-fields').querySelectorAll('input,select'))input.disabled=!visible;}
  unitSelect.onchange=packageVisibility;packageVisibility();
  form.onsubmit=e=>{
    e.preventDefault();
    const f=Object.fromEntries(new FormData(form));f.name=f.name.trim();if(!f.name)return;
    const raw=scan?item.barcode:f.barcode.trim();
    f.barcode=raw?(scan?item.barcode:readBarcode()):null;
    delete f.barcodeFormat;
    if(raw&&!f.barcode)return;
    f.quantity=Number(f.quantity);f.id=item.id||uid();f.useSoon=f.useSoon==='on';
    f.packageQuantity=packageUnits.includes(f.unit)&&f.packageQuantity?Number(f.packageQuantity):null;f.packageUnit=f.packageQuantity?f.packageUnit:null;
    try{
      if(scan)state=addBarcodeStock(state,f);
      else{
        const {barcode,name,unit,category,location,packageQuantity,packageUnit}=f;
        let catalog=state.barcodeProducts||[];
        if(barcode){
          if(catalog.length>=1000&&!catalog.some(x=>x.id===barcode))throw Error('Your kitchen already remembers 1,000 barcodes.');
          catalog=[...catalog.filter(x=>x.id!==barcode),{id:barcode,name,unit,category,location,packageQuantity,packageUnit}];
        }
        state={...state,pantry:[...state.pantry.filter(p=>p.id!==f.id),f],barcodeProducts:catalog};
      }
    }catch(error){$('#item-error').textContent=error.message;return;}
    save();$('#modal').close();render();toast('Pantry saved. Shopping list updated.');
  };
  on('delete-item',()=>confirmAction('Delete this ingredient?',`Remove ${esc(item.name)} from your pantry?`,()=>{state.pantry=state.pantry.filter(p=>p.id!==item.id);save();render();}));
}


function receiptDialog(){
  const identity=()=>JSON.stringify([cloud?.user?.id??null,cloud?.kitchenId??null]);
  const openedFor=identity();
  if(cloud?.user&&!hasAccountList){toast('Wait for your kitchen to finish loading.');return;}
  modal('Scan Receipt',`<p>Photograph or upload a grocery receipt. Text recognition runs on this device. Nothing is added until you review and confirm the items.</p>
    <div class="receipt-upload"><label class="button receipt-file">Take a photo<input id="receipt-camera" type="file" accept="image/*" capture="environment" aria-label="Take a receipt photo"></label>
    <label class="button receipt-file">Choose image<input id="receipt-upload" type="file" accept="image/*" aria-label="Choose a receipt image"></label></div>
    <p class="help-text" id="receipt-status" role="status" aria-live="polite">Use a clear, well-lit photo with the entire receipt visible. First scan downloads the local recognition files.</p>
    <button class="button" type="button" id="receipt-stop" hidden>Cancel scan</button>
    <label class="field"><span>Receipt text (editable, or paste text manually)</span><textarea id="receipt-text" rows="5" maxlength="${maxReceiptText}" placeholder="MILK 3.49&#10;BANANAS 1.25"></textarea></label>
    <button class="button" id="receipt-review" type="button">Review detected items</button>
    <form id="receipt-form" novalidate>
      <p class="help-text" id="receipt-summary">Verify names, quantities and storage locations before adding. Uncheck anything you don't want to include.</p>
      <datalist id="receipt-names">${[...new Set([...state.pantry.map(p=>p.name),...state.recipes.flatMap(r=>r.ingredients.map(i=>i.name))])].slice(0,1000).map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
      <div id="receipt-rows"></div>
      <div class="receipt-upload"><button class="button" type="button" id="receipt-manual">+ Add item manually</button><button class="button" type="button" id="receipt-uncheck" hidden>Uncheck all</button></div>
      <p class="form-error" id="receipt-error" role="alert"></p>
      <div class="form-actions"><button class="button" type="button" id="receipt-cancel">Cancel</button><button class="button primary" type="submit" id="receipt-save" disabled>Add selected to pantry</button></div>
    </form>`);
  const form=$('#receipt-form'),list=$('#receipt-rows'),status=$('#receipt-status'),text=$('#receipt-text'),error=$('#receipt-error'),saveButton=$('#receipt-save');
  const camera=$('#receipt-camera'),upload=$('#receipt-upload'),stop=$('#receipt-stop');
  let controller=null,saving=false;
  const active=()=>$('#modal').open&&form.isConnected&&identity()===openedFor;
  function setBusy(busy){camera.disabled=upload.disabled=busy;stop.hidden=!busy;$('#receipt-review').disabled=busy;$('#receipt-manual').disabled=busy;saveButton.disabled=busy||!list.querySelector('[name="include"]:checked');}
  function updateCount(){
    const count=list.querySelectorAll('[name="include"]:checked').length;
    $('#receipt-summary').textContent=count+' selected. Verify names, quantities and storage before adding.';
    saveButton.disabled=Boolean(controller)||saving||count===0;
    $('#receipt-uncheck').hidden=!list.children.length;
    $('#receipt-manual').disabled=Boolean(controller)||list.children.length>=maxReceiptItems;
  }
  function addRow(row={}){
    if(list.children.length>=maxReceiptItems)return;
    const {name='',quantity=1,unit='each',category='Other',location='Pantry',include=true,source=''}=row;
    const el=document.createElement('fieldset');el.className='receipt-row';
    el.innerHTML=`<legend><label class="receipt-select"><input type="checkbox" name="include" ${include?'checked':''}> Include item</label></legend>
      ${source?`<p class="help-text receipt-original">${esc(source)}</p>`:''}
      ${field('Ingredient name',`<input type="text" name="name" maxlength="100" value="${esc(name)}" list="receipt-names" placeholder="e.g. Milk" required>`)}
      <div class="form-grid">${field('Quantity purchased',`<input type="number" name="quantity" min="0.000001" max="${maxStockQuantity}" step="any" required value="${quantity}">`)}
      ${field('Unit',`<select name="unit">${options(units,unit)}</select>`)}</div>
      <div class="form-grid">${field('Category',`<select name="category">${options(categories,category)}</select>`)}
      ${field('Store in',`<select name="location">${options(storageLocations,location)}</select>`)}</div>
      <button class="text-button danger" type="button" data-remove-receipt>Remove row</button>`;
    const check=el.querySelector('[name="include"]');
    function toggle(){for(const input of el.querySelectorAll('input:not([name="include"]),select'))input.disabled=!check.checked;el.classList.toggle('receipt-excluded',!check.checked);updateCount();}
    check.onchange=toggle;
    el.querySelector('[data-remove-receipt]').onclick=()=>{el.remove();updateCount();};
    list.append(el);toggle();
  }
  function review(){
    if(!active())return;
    if(list.children.length&&!confirm('Replace the current review rows with the receipt text?'))return;
    list.replaceChildren();error.textContent='';
    const rows=parseReceipt(text.value,state.pantry);
    rows.forEach(addRow);updateCount();
    status.textContent=rows.length?'Review the items below. Abbreviations and quantities may need correction.':'No priced grocery items were recognized. Try a clearer image, edit the text, or add items manually.';
  }
  function cancelScan(){if(controller){controller.abort();controller=null;}if(active()){setBusy(false);updateCount();}}
  const cleanup=()=>{cancelScan();text.value='';list.replaceChildren();camera.value=upload.value='';window.removeEventListener('pagehide',cleanup);};
  stopReceiptScan=cleanup;window.addEventListener('pagehide',cleanup,{once:true});
  stop.onclick=()=>{cancelScan();status.textContent='Scan cancelled. You can select another image or paste text.';};
  async function scan(input){
    const file=input.files?.[0];input.value='';
    if(!file||!active()||controller)return;
    if(list.children.length&&!confirm('Scan a new receipt and replace the current review?'))return;
    const job=new AbortController();controller=job;setBusy(true);error.textContent='';status.textContent='Loading the on-device scanner…';
    try{
      const {recognizeReceipt}=await import('/ocr/receipt-ocr.js');
      if(job.signal.aborted||!active())return;
      const result=await recognizeReceipt(file,{signal:job.signal,onProgress:p=>{if(controller===job&&active())status.textContent=p;}});
      if(controller!==job||!active())return;
      text.value=result.slice(0,maxReceiptText);list.replaceChildren();
      review();
    }catch(err){if(controller===job&&active())status.textContent=err?.name==='AbortError'?'Scan cancelled.': 'Could not read this image. Try a clear JPEG or PNG, or paste the receipt text.';}
    finally{if(controller===job){controller=null;if(active()){setBusy(false);updateCount();}}}
  }
  camera.onchange=()=>scan(camera);upload.onchange=()=>scan(upload);
  on('receipt-review',review);
  on('receipt-manual',()=>{addRow();list.lastElementChild?.querySelector('[name="name"]')?.focus();updateCount();});
  on('receipt-uncheck',()=>{for(const box of list.querySelectorAll('[name="include"]')){box.checked=false;box.onchange();}});
  on('receipt-cancel',()=>$('#modal').close());
  form.onsubmit=event=>{
    event.preventDefault();if(saving||controller)return;
    if(!active()||(cloud?.user&&!hasAccountList)||cloud?.signingOut||cloud?.status==='revoked'){error.textContent='Your kitchen changed. Close and reopen Scan Receipt to avoid adding to the wrong kitchen.';return;}
    const rows=[];
    for(const el of list.children){
      if(!el.querySelector('[name="include"]').checked)continue;
      const get=name=>el.querySelector('[name="'+name+'"]');
      for(const input of el.querySelectorAll('input:not([name="include"]),select'))if(!input.reportValidity())return;
      rows.push({name:get('name').value,quantity:Number(get('quantity').value),unit:get('unit').value,category:get('category').value,location:get('location').value});
    }
    saving=true;saveButton.disabled=true;
    try{
      const next=addReceiptItems(state,rows,uid);validateBackup(next);validateIds(next);
      state=next;save();$('#modal').close();render();toast(rows.length+' receipt item'+(rows.length===1?'':'s')+' added to your pantry.');
    }catch(err){error.textContent=err?.message||'Check the selected items and try again.';saving=false;updateCount();}
  };
  updateCount();
}

function barcodeDialog(mode){
  const adding=mode==='add';
  modal(adding?'Scan to add':'Scan to remove',`<p>Point your camera at a product barcode, or type the digits below. Scanning alone won’t change your pantry.</p><div class="barcode-camera"><button type="button" class="button" id="start-barcode-camera">Start camera</button><button type="button" class="button" id="stop-barcode-camera" hidden>Stop camera</button><video id="barcode-preview" aria-label="Barcode camera preview" playsinline muted hidden></video><p class="help-text" id="camera-message" role="status"></p></div><form id="barcode-lookup">${field('Barcode digits',`<input name="code" inputmode="numeric" type="text" maxlength="25" autocomplete="off" required placeholder="e.g. 036000291452">`)}${barcodeFormatField()}<p id="barcode-lookup-error" role="status" class="form-error"></p>${actions('Find item')}</form>`);
  const form=$('#barcode-lookup'),video=$('#barcode-preview'),start=$('#start-barcode-camera'),stop=$('#stop-barcode-camera'),message=$('#camera-message');
  const proceed=code=>{
    if(!$('#modal').open||!form.isConnected)return;
    if(adding){
      const {name,unit,category,location,packageQuantity,packageUnit}=barcodeDefaults(state,code);
      itemForm({name,unit,category,location,packageQuantity,packageUnit,barcode:code,quantity:1},true);
    }else barcodeRemoval(code);
  };
  const readBarcode=bindBarcodeInput(form,'code',$('#barcode-lookup-error'));
  form.onsubmit=e=>{
    e.preventDefault();
    const code=readBarcode();
    if(code)proceed(code);
  };
  start.onclick=async()=>{
    let scan;
    const turnOff=()=>{
      scan?.stop();window.removeEventListener('pagehide',turnOff);document.removeEventListener('visibilitychange',onVisibility);
      stop.hidden=true;video.hidden=true;start.disabled=false;
      if(stopBarcodeCamera===turnOff)stopBarcodeCamera=null;
    };
    const onVisibility=()=>{if(document.hidden)turnOff();};
    stopBarcodeCamera=turnOff;
    window.addEventListener('pagehide',turnOff);
    document.addEventListener('visibilitychange',onVisibility);
    start.disabled=true;stop.hidden=false;message.textContent='Opening the camera…';
    try{
      const {scanRetailBarcode}=await import('/barcode-camera.js');
      if(stopBarcodeCamera!==turnOff||!form.isConnected)return;
      video.hidden=false;
      scan=scanRetailBarcode(video,proceed);
      await scan.started;
      if(stopBarcodeCamera===turnOff)message.textContent='Hold the barcode in view and move it closer until the lines are clear.';
    }catch(error){
      if(stopBarcodeCamera!==turnOff)return;
      turnOff();
      message.textContent=error.name==='NotAllowedError'?'Camera access was denied. You can still type the barcode.':'Camera could not start. You can still type the barcode.';
    }
  };
  stop.onclick=()=>{stopBarcodeCamera?.();message.textContent='Camera stopped.';};
}

function barcodeRemoval(code){
  const rows=state.pantry.filter(p=>p.barcode===code&&p.quantity>0);
  if(!rows.length){
    modal('No matching stock',`<p>Nothing in your pantry is linked to this barcode. If the item is already in your pantry, open it with <strong>Edit</strong> and enter its retail barcode.</p><div class="form-actions"><button class="button" id="scan-again">Try another barcode</button></div>`);
    on('scan-again',()=>barcodeDialog('remove'));return;
  }
  modal('Remove from your pantry',`<form id="barcode-remove-form">${field('Which pantry entry?',`<select name="itemId">${rows.map(r=>`<option value="${r.id}">${esc(r.name)} · ${esc(r.location)} · ${fmt(r.quantity)} ${esc(r.unit)}${r.expiry?' · Best before '+esc(r.expiry):''}</option>`).join('')}</select>`)}${field('Amount to remove',`<input name="amount" type="number" min="0.000000001" step="any" required aria-describedby="removal-stock">`)}<p class="help-text" id="removal-stock"></p><p id="removal-error" class="form-error" role="status"></p>${actions('Confirm removal')}</form>`);
  const form=$('#barcode-remove-form'),amount=form.elements.amount;
  function showStock(){
    const row=rows.find(p=>p.id===form.elements.itemId.value);
    amount.max=row.quantity;amount.value=Math.min(1,row.quantity);
    $('#removal-stock').textContent=`${fmt(row.quantity)} ${row.unit} on hand. Enter the amount in ${unitLabels[row.unit]||row.unit}.`;
  }
  form.elements.itemId.onchange=showStock;showStock();
  form.onsubmit=e=>{
    e.preventDefault();
    try{state=removeBarcodeStock(state,code,form.elements.itemId.value,amount.valueAsNumber);}
    catch(error){$('#removal-error').textContent=error.message;return;}
    save();$('#modal').close();render();toast('Pantry quantity updated.');
  };
}

function scanRecipeDialog(){
  const openedFor=JSON.stringify([cloud?.user?.id??null,cloud?.kitchenId??null]);
  const sameKitchen=()=>openedFor===JSON.stringify([cloud?.user?.id??null,cloud?.kitchenId??null])&&(!cloud?.user||hasAccountList)&&!cloud?.signingOut&&cloud?.status!=='revoked';
  if(!sameKitchen()){toast('Wait for your kitchen to finish loading.');return;}
  modal('Scan Recipe','<p>Photograph each recipe page, or choose several images. Edit or reorder the text before reviewing. Images and recognition stay on this device.</p><div class="receipt-upload"><label class="button receipt-file">Take page photo<input id="recipe-camera" type="file" accept="image/*" capture="environment" aria-label="Take recipe page photo"></label><label class="button receipt-file">Choose page images<input id="recipe-upload" type="file" accept="image/*" multiple aria-label="Choose recipe page images"></label><button type="button" class="button" id="recipe-paste">+ Paste a page</button></div><p id="recipe-scan-status" class="help-text" role="status" aria-live="polite">Up to '+maxRecipePages+' pages. First scan downloads recognition files. Use clear photos of one page at a time.</p><button type="button" class="button" id="recipe-scan-stop" hidden>Stop scanning</button><div id="recipe-pages"></div><p id="recipe-scan-error" class="form-error" role="alert"></p><div class="form-actions"><button type="button" id="recipe-scan-cancel" class="button">Cancel</button><button type="button" id="recipe-scan-review" class="button primary" disabled>Review recipe</button></div>');
  const panel=$('#recipe-pages'),camera=$('#recipe-camera'),upload=$('#recipe-upload'),status=$('#recipe-scan-status'),error=$('#recipe-scan-error'),review=$('#recipe-scan-review'),paste=$('#recipe-paste'),stop=$('#recipe-scan-stop');
  let controller=null;
  const active=()=>$('#modal').open&&panel.isConnected&&sameKitchen();
  const update=()=>{
    if(!panel.isConnected)return;
    const busy=Boolean(controller),full=panel.children.length>=maxRecipePages;
    camera.disabled=upload.disabled=paste.disabled=busy||full;stop.hidden=!busy;
    review.disabled=busy||![...panel.querySelectorAll('textarea')].some(t=>t.value.trim());
    [...panel.children].forEach((el,i)=>{el.querySelector('legend').textContent='Page '+(i+1);el.querySelector('textarea').setAttribute('aria-label','Page '+(i+1)+' text');el.querySelector('[data-page-up]').disabled=busy||i===0;el.querySelector('[data-page-down]').disabled=busy||i===panel.children.length-1;el.querySelector('[data-page-remove]').disabled=busy;});
  };
  function addPage(value=''){
    if(panel.children.length>=maxRecipePages)return;
    const el=document.createElement('fieldset');el.className='receipt-row recipe-page';
    el.innerHTML='<legend>Page</legend><label class="field"><span>Recognized text (editable)</span><textarea rows="6" maxlength="'+maxRecipePageText+'" placeholder="Paste recipe text here"></textarea></label><div class="receipt-upload"><button type="button" class="button small" data-page-up>Move up</button><button type="button" class="button small" data-page-down>Move down</button><button type="button" class="text-button danger" data-page-remove>Remove page</button></div>';
    const t=el.querySelector('textarea');t.value=value;t.oninput=update;
    el.querySelector('[data-page-up]').onclick=()=>{if(el.previousElementSibling)panel.insertBefore(el,el.previousElementSibling);update();};
    el.querySelector('[data-page-down]').onclick=()=>{if(el.nextElementSibling)panel.insertBefore(el.nextElementSibling,el);update();};
    el.querySelector('[data-page-remove]').onclick=()=>{t.value='';el.remove();update();};
    panel.append(el);update();return t;
  }
  function cleanup(){controller?.abort();controller=null;for(const t of panel.querySelectorAll('textarea'))t.value='';panel.replaceChildren();camera.value=upload.value='';window.removeEventListener('pagehide',cleanup);}
  stopReceiptScan=cleanup;window.addEventListener('pagehide',cleanup,{once:true});
  stop.onclick=()=>{controller?.abort();status.textContent='Stopping scan. Completed pages will be kept.';};
  async function scan(input){
    const files=[...(input.files||[])];input.value='';
    if(!files.length||controller||!active())return;
    if(files.length+panel.children.length>maxRecipePages){error.textContent='Choose fewer images. Up to '+maxRecipePages+' pages per recipe.';return;}
    const job=new AbortController();controller=job;update();error.textContent='';
    let failed=0;
    try{
      const {recognizeReceipt}=await import('/ocr/receipt-ocr.js');
      for(let i=0;i<files.length;i++){
        if(job.signal.aborted||!active())break;
        try{
          const text=await recognizeReceipt(files[i],{signal:job.signal,recipe:true,onProgress:p=>{if(controller===job&&active())status.textContent='Image '+(i+1)+' of '+files.length+': '+p;}});
          if(job.signal.aborted||!active())break;
          if(!text.trim()||text.length>maxRecipePageText){failed++;continue;}
          addPage(text);
        }catch(e){if(job.signal.aborted)break;failed++;}
      }
      if(active())status.textContent=job.signal.aborted?'Scan stopped. Completed pages are kept.':failed?failed+' image(s) could not be read. Retry, or paste the missing page text.':'Pages added. Scan more pages or review the recipe.';
    }catch{if(active())status.textContent='Could not load the scanner. Check your connection, or paste a page.';}
    finally{if(controller===job){controller=null;update();}}
  }
  camera.onchange=()=>scan(camera);upload.onchange=()=>scan(upload);
  paste.onclick=()=>addPage()?.focus();
  on('recipe-scan-cancel',()=>$('#modal').close());
  review.onclick=()=>{
    if(!active()||controller)return;
    try{const draft=parseRecipePages([...panel.querySelectorAll('textarea')].map(t=>t.value));recipeForm(draft,{warnings:draft.warnings,guard:sameKitchen});}
    catch(e){error.textContent=e.message;}
  };
  update();
}

function sharedRecipeRequest(method='GET',query='',data){
  const accountId=cloud?.user?.id;if(!accountId)throw Error('Sign in to use the shared recipe library.');
  return cloud.request('/api/shared-recipes'+query,{method,headers:{'X-Kitchen-Account':accountId,...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});
}
function recipeSharingSignIn(){
  modal('Shared recipes','<p>Sign in to browse recipes shared by other Stock &amp; Simmer users. Your own recipes remain private unless you explicitly publish one.</p><div class="form-actions"><button class="button primary" id="shared-signin">Sign in</button></div>');
  on('shared-signin',authForm);
}
function recipeLibrary(){
  if(!cloud?.user){recipeSharingSignIn();return;}
  const account=cloud.user.id,kitchen=cloud.kitchenId;
  modal('Shared recipe library','<p>Recipes voluntarily shared by other users. Copy any recipe into your own book to use in meal planning.</p><form id="shared-search-form"><label class="field"><span>Search recipes</span><input type="search" id="shared-search" maxlength="100" placeholder="Recipe name"></label><label class="made-check"><input type="checkbox" id="shared-mine"><span>My published recipes</span></label><button class="button" type="submit">Search</button></form><p id="shared-status" class="help-text" role="status"></p><div id="shared-results"></div><button type="button" class="button" id="shared-more" hidden>Load more</button>');
  const panel=$('#shared-results'),status=$('#shared-status'),search=$('#shared-search'),mine=$('#shared-mine'),more=$('#shared-more');
  const active=()=>panel.isConnected&&$('#modal').open&&cloud?.user?.id===account&&cloud?.kitchenId===kitchen;
  let cursor=null,serial=0;
  async function load(append=false){
    const request=++serial;more.disabled=true;
    if(!append){panel.replaceChildren();cursor=null;more.hidden=true;}
    status.textContent='Loading recipes...';
    try{
      const query=new URLSearchParams({q:search.value.trim()});if(mine.checked)query.set('mine','1');if(append&&cursor)query.set('cursor',cursor);
      const response=await sharedRecipeRequest('GET','?'+query);
      if(!response.ok)throw Error('Could not load the library.');
      const data=await response.json();if(!active()||serial!==request)return;
      cursor=data.nextCursor;more.hidden=!cursor;status.textContent=data.recipes.length?'Select a recipe to view ingredients and instructions.':append?'No more recipes.':'No matching shared recipes yet.';
      for(const r of data.recipes){
        const row=document.createElement('div');row.className='shared-recipe-row';
        row.innerHTML='<div><strong>'+esc(r.name)+'</strong><small>'+esc(r.minutes)+' min · '+esc(r.servings)+' servings'+(r.owned?' · Published by you':'')+'</small></div><button class="button small" type="button">View</button>';
        row.querySelector('button').onclick=()=>sharedRecipeDetail(r);panel.append(row);
      }
    }catch{if(active()&&serial===request)status.textContent='Could not load shared recipes. Check your connection and sign-in.';}
    finally{if(active()&&serial===request)more.disabled=false;}
  }
  $('#shared-search-form').onsubmit=e=>{e.preventDefault();load();};mine.onchange=()=>load();more.onclick=()=>load(true);load();
}
function sharedRecipeDetail(r){
  const account=cloud?.user?.id,kitchen=cloud?.kitchenId;
  const guard=()=>Boolean(account)&&cloud?.user?.id===account&&cloud?.kitchenId===kitchen&&hasAccountList&&!cloud?.signingOut&&cloud?.status!=='revoked';
  modal(esc(r.name),'<p>'+esc(r.description)+'</p><p class="help-text">'+esc(r.minutes)+' min · '+esc(r.servings)+' servings</p><h3>Ingredients</h3><ul class="ingredients">'+r.ingredients.map(i=>'<li><span>'+esc(i.name)+'</span><strong>'+esc(fmt(i.quantity))+' '+esc(i.unit)+'</strong></li>').join('')+'</ul><h3>Cooking instructions</h3><ol class="steps">'+r.steps.split('\n').filter(Boolean).map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol><p class="form-error" id="shared-detail-error" role="alert"></p><div class="form-actions"><button class="button" id="shared-back">Back to library</button>'+(r.owned?'<button class="button" id="shared-unpublish">Unpublish</button>':'')+'<button class="button primary" id="shared-copy">Copy to recipe book</button></div>');
  on('shared-back',recipeLibrary);
  on('shared-copy',()=>{if(!guard()){toast('Wait for your kitchen to finish loading.');return;}const {id,owned,...draft}=r;recipeForm(draft,{guard,warnings:['This is a copy of a shared recipe. Review it and save it to the current kitchen.']});});
  on('shared-unpublish',()=>{
    if(!confirm('Remove this recipe from the shared library? Copies already saved by other users will remain.'))return;
    const btn=$('#shared-unpublish'),error=$('#shared-detail-error');btn.disabled=true;
    sharedRecipeRequest('DELETE','',{id:r.id}).then(res=>{if(!res.ok)throw Error();if(btn.isConnected){recipeLibrary();toast('Recipe removed from shared library.');}}).catch(()=>{if(btn.isConnected){error.textContent='Could not remove this recipe. Try again.';btn.disabled=false;}});
  });
}
function publishRecipe(r){
  if(cloud?.kitchenId){toast('Publish from your personal kitchen, not a shared kitchen.');return;}
  if(!cloud?.user){recipeSharingSignIn();return;}
  const account=cloud.user.id,kitchen=cloud.kitchenId;
  modal('Publish '+esc(r.name),'<p>Share a copy of this recipe with all signed-in Stock &amp; Simmer users. Your private kitchen, photos of scanned pages, grocery lists, and account details are not shared. Other users may keep their saved copies even if you unpublish.</p><label class="made-check"><input type="checkbox" id="publish-rights"><span>I own this recipe or have permission to share its text and instructions.</span></label><p class="form-error" id="publish-error" role="alert"></p><div class="form-actions"><button class="button" id="publish-cancel">Cancel</button><button class="button primary" id="publish-confirm" disabled>Publish recipe</button></div>');
  const check=$('#publish-rights'),btn=$('#publish-confirm'),error=$('#publish-error');
  check.onchange=()=>btn.disabled=!check.checked;on('publish-cancel',()=>showRecipe(r.id));
  btn.onclick=async()=>{
    if(!check.checked||cloud?.user?.id!==account||cloud?.kitchenId!==kitchen||!hasAccountList||cloud?.signingOut||cloud?.status==='revoked')return;
    btn.disabled=true;check.disabled=true;
    try{
      const {name,description,category,minutes,servings,image,steps,ingredients}=r;
      const response=await sharedRecipeRequest('POST','',{recipe:{name,description,category,minutes,servings,image,steps,ingredients}});
      if(!response.ok){const data=await response.json().catch(()=>null);throw Error(data?.message||'Could not publish this recipe. Check your connection and try again.');}
      if(btn.isConnected){recipeLibrary();toast('Recipe published to the shared library.');}
    }catch(e){if(btn.isConnected){error.textContent=e.message;btn.disabled=false;check.disabled=false;}}
  };
}

function showRecipe(id){const r=state.recipes.find(r=>r.id===id);modal(esc(r.name),`<img class="recipe-modal-image" src="${esc(r.image||photos.salad)}" alt=""><div class="recipe-modal-meta">${esc(r.category)} · ${r.minutes} min · ${r.servings} servings</div><p>${esc(r.description)}</p><p class="last-made">${lastMade(r.id)}</p><h3>Ingredients</h3><ul class="ingredients">${r.ingredients.map(i=>`<li><span>${esc(i.name)}</span><strong>${fmt(i.quantity)} ${esc(i.unit)}</strong></li>`).join('')}</ul><h3>Let’s make it</h3><ol class="steps">${r.steps.split('\n').filter(Boolean).map(s=>`<li>${esc(s)}</li>`).join('')}</ol><div class="form-actions"><button class="button" id="log-recipe">Mark as cooked</button><button class="button" id="edit-recipe">Edit recipe</button>${cloud?.kitchenId?'':'<button class="button" id="publish-recipe">Share recipe</button>'}<button class="button primary" id="plan-recipe">＋ Add to plan</button></div>`);on('log-recipe',()=>cookForm(r.id));on('edit-recipe',()=>recipeForm(r));on('publish-recipe',()=>publishRecipe(r));on('plan-recipe',()=>mealForm({recipeId:r.id}));}
function ingredientRow(i={}){return `<div class="ingredient-edit ${i.uncertain?'uncertain-ingredient':''}" ${i.uncertain?'title="Check this ingredient measurement"':''}><input aria-label="Ingredient name" placeholder="Ingredient name" class="ing-name" value="${esc(i.name||'')}" required maxlength="100"><input aria-label="Ingredient quantity" class="ing-quantity" type="number" min="0.001" max="1000000" step="any" value="${i.quantity||1}" required><select aria-label="Ingredient unit" class="ing-unit">${options(units,i.unit||'each')}</select><button type="button" class="remove-ingredient" aria-label="Remove ingredient">×</button></div>`;}
function recipeForm(r={},review={}){modal(r.id?'Edit recipe':review.warnings?'Review recipe':'A new kitchen favorite',`<form id="recipe-form">${review.warnings?.length?`<div class="notice"><strong>Review before saving</strong><ul>${review.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></div>`:''}${!r.id&&!review.warnings?'<button type="button" class="button" id="scan-from-recipe">Scan Recipe</button>':''}${field('Recipe name',`<input name="name" required maxlength="100" value="${esc(r.name||'')}">`)}${field('A little about it',`<input name="description" maxlength="300" value="${esc(r.description||'')}">`)}<div class="form-grid">${field('Prep + cook time (minutes)',`<input name="minutes" type="number" min="1" max="1440" value="${r.minutes||30}" required>`)}${field('Servings',`<input name="servings" type="number" min="1" max="100" value="${r.servings||2}" required>`)}</div>${field('Category',`<select name="category">${options(['Vegetarian','Plant-based','Breakfast','Chicken','Seafood','Beef','Other'],r.category||'Other')}</select>`)}<h3>Ingredients</h3><p class="help-text">Match pantry names to let us find what you already have.</p><div id="ingredient-rows">${(r.ingredients?.length?r.ingredients:[{}]).map(ingredientRow).join('')}</div><button type="button" class="text-button" id="add-ingredient">＋ Another ingredient</button>${field('Instructions (one step per line)',`<textarea name="steps" rows="5" maxlength="${maxRecipeSteps}" required>${esc(r.steps||'')}</textarea>`)}${'<p class="form-error" id="recipe-error" role="alert"></p>'}${actions('Save recipe',r.id?'delete-recipe':'')}</form>`);const wire=()=>document.querySelectorAll('.remove-ingredient').forEach(b=>b.onclick=()=>{if(document.querySelectorAll('.ingredient-edit').length>1)b.parentElement.remove();else toast('A recipe needs at least one ingredient.');});wire();on('scan-from-recipe',()=>{if(confirm('Open Scan Recipe? Any unsaved recipe form entries will be discarded.'))scanRecipeDialog();});on('add-ingredient',()=>{if(document.querySelectorAll('.ingredient-edit').length>=maxRecipeIngredients){toast('A recipe can contain up to 100 ingredients.');return;}$('#ingredient-rows').insertAdjacentHTML('beforeend',ingredientRow());wire();});$('#recipe-form').onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));f.name=f.name.trim();if(!f.name){$('#recipe-error').textContent='Enter a recipe name.';return;}if(review.guard&&!review.guard()){$('#recipe-error').textContent='Your kitchen changed. Reopen the recipe before saving.';return;}f.ingredients=[...document.querySelectorAll('.ingredient-edit')].map(row=>({name:row.querySelector('.ing-name').value.trim(),quantity:Number(row.querySelector('.ing-quantity').value),unit:row.querySelector('.ing-unit').value}));if(f.ingredients.some(i=>!i.name)||!f.steps.trim()){$('#recipe-error').textContent='Enter ingredient names and cooking instructions.';return;}if(!r.id&&state.recipes.length>=500){$('#recipe-error').textContent='Your recipe book has reached 500 recipes.';return;}f.minutes=Number(f.minutes);f.servings=Number(f.servings);f.id=r.id||uid();f.image=r.image||photos.salad;state.recipes=state.recipes.filter(x=>x.id!==f.id);state.recipes.push(f);save();$('#modal').close();render();toast('Recipe saved to your book.');};on('delete-recipe',()=>confirmAction('Delete this recipe?','This also removes this recipe from all meal plans.',()=>{state.recipes=state.recipes.filter(x=>x.id!==r.id);state.plan=state.plan.filter(m=>m.recipeId!==r.id);save();render();}));}
function mealForm(m={}){if(!state.recipes.length){goto('recipes');recipeForm();toast('Add your first recipe, then plan a meal.');return;}modal(m.id?'Edit planned meal':'Something good on the menu',`<form id="meal-form"><p class="help-text">${weekLabel()}</p>${field('Recipe',`<select name="recipeId">${state.recipes.map(r=>`<option value="${r.id}" ${r.id===m.recipeId?'selected':''}>${esc(r.name)}</option>`).join('')}</select>`)}<div class="form-grid">${field('Day',`<select name="day">${['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map((d,i)=>`<option value="${i}" ${i===(m.day??0)?'selected':''}>${d}</option>`).join('')}</select>`)}${field('Meal',`<select name="slot">${options(['Breakfast','Lunch','Dinner'],m.slot||'Dinner')}</select>`)}</div>${field('How many servings?',`<input name="servings" type="number" min="1" max="100" value="${m.servings||state.recipes.find(r=>r.id===m.recipeId)?.servings||2}" required>`)}<p class="help-text">One recipe per meal slot. Saving replaces any meal already in that slot.</p>${actions('Save to meal plan')}</form>`);$('#meal-form').onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));f.day=Number(f.day);f.servings=Number(f.servings);f.week=week;f.id=m.id||uid();state.plan=state.plan.filter(p=>p.id!==f.id&&!(p.week===week&&p.day===f.day&&p.slot===f.slot));state.plan.push(f);save();$('#modal').close();render();toast('Meal planned. Shopping list updated.');};}
function groceryForm(){modal('A little something extra',`<form id="extra-form">${field('Item',`<input name="name" required maxlength="100" placeholder="e.g. Coffee">`)}<div class="form-grid">${field('Quantity','<input name="quantity" type="number" min="0.001" max="1000000" step="any" value="1" required>')}${field('Unit',`<select name="unit">${options(units,'each')}</select>`)}</div>${field('Grocery aisle',`<select name="category"><option value="">Choose automatically</option>${groceryAisles.map(([key,label])=>`<option value="${esc(key)}">${esc(label)}</option>`).join('')}</select>`)}${actions('Add to list')}</form>`);$('#extra-form').onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));f.name=f.name.trim();if(!f.name)return;f.id=uid();f.key='extra-'+f.id;f.manual=true;f.category=f.category||null;f.quantity=Number(f.quantity);f.week=week;state.custom.push(f);save();$('#modal').close();render();};}

function weeklyPlanning(){
  const planWeek=week,today=dateKey(new Date());
  const account=cloud?.user?.id,kitchen=cloud?.kitchenId;
  const choices=suggestDinners(state,planWeek,today);
  if(!choices.length){
    let message='No saved recipes use the remaining Use Soon ingredients this week.';
    let destination='recipes';
    if(!openDinnerDays(state.plan,planWeek,today).length){
      message='There are no upcoming, open dinner slots in this week.';
      destination='';
    }else if(!state.recipes.length){
      message='Add a recipe so we can suggest dinners from your recipe book.';
    }else if(!state.pantry.some(item=>item.useSoon&&item.quantity>0&&(!item.expiry||item.expiry>=today))){
      message='Mark an ingredient Use Soon in My pantry to get dinner suggestions.';
      destination='pantry';
    }
    modal('Suggest dinners',`<p>${message}</p><div class="form-actions">${destination?'<button class="button primary" id="weekly-open">Open '+(destination==='pantry'?'pantry':'recipe book')+'</button>':'<button class="button" id="weekly-open">Back to meal planner</button>'}</div>`);
    on('weekly-open',()=>{$('#modal').close();if(destination)goto(destination);});
    return;
  }

  modal('Suggest dinners',`<p class="help-text">Pick dinners for ${esc(weekLabel(planWeek))}. Suggestions start with pantry items marked Use Soon.</p>
    <form id="weekly-plan-form">
      <div id="weekly-dinners" class="weekly-dinners"></div>
      <p id="weekly-groceries" class="help-text" role="status"></p>
      <p id="weekly-error" class="form-error" role="alert"></p>
      <div class="form-actions weekly-plan-actions">
        <button type="button" class="button" id="weekly-cancel">Cancel</button>
        <button type="button" class="button" id="weekly-refresh" hidden>Get new suggestions</button>
        <button type="submit" class="button primary" id="weekly-apply"></button>
      </div>
    </form>`);
  const form=$('#weekly-plan-form'),list=$('#weekly-dinners'),apply=$('#weekly-apply'),error=$('#weekly-error');
  const option=(row,choice)=>`<option value="${esc(row.recipe.id)}" ${row.recipe.id===choice.recipeId?'selected':''}>${esc(row.recipe.name)}</option>`;
  function draw(){
    const rows=reviewDinners(state,planWeek,today,choices);
    list.innerHTML=rows.map(row=>{
      const weekday=date(row.date).toLocaleDateString('en-US',{weekday:'long'});
      const heading=date(row.date).toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'});
      const marked=row.options.filter(choice=>choice.useSoon.length);
      const others=row.options.filter(choice=>!choice.useSoon.length);
      return `<fieldset class="weekly-dinner">
        <legend>${esc(heading)}</legend>
        <div class="weekly-dinner-top">
          <div><strong>${esc(row.selected?.recipe.name||'Recipe no longer available')}</strong>
          ${row.selected?`<small>${row.selected.recipe.servings} servings · ${row.selected.recipe.minutes} min</small>`:''}</div>
          <label class="made-check"><input type="checkbox" data-weekly-include="${row.day}" aria-label="Include ${esc(weekday)} dinner" ${row.included?'checked':''}>Include</label>
        </div>
        ${row.selected?.useSoon.length?`<p class="weekly-use-soon">Use Soon: ${esc(row.selected.useSoon.join(', '))}</p>`:row.selected?`<p class="help-text">Uses no remaining Use Soon stock.</p>`:''}
        ${row.options.length>1||!row.selected?field('Swap '+esc(weekday)+' dinner',`<select data-weekly-recipe="${row.day}">
          ${!row.selected?'<option value="" selected disabled>Choose a recipe</option>':''}
          ${marked.length?`<optgroup label="Uses Use Soon ingredients">${marked.map(choice=>option(choice,row)).join('')}</optgroup>`:''}
          ${others.length?`<optgroup label="Other saved recipes">${others.map(choice=>option(choice,row)).join('')}</optgroup>`:''}
        </select>`):''}
      </fieldset>`;
    }).join('');
    const meals=dinnerEntries(state,planWeek,today,choices);
    const count=choices.filter(choice=>choice.included).length;
    apply.disabled=!count;
    apply.textContent=count===1?'Add 1 dinner':`Add ${count} dinners`;
    const groceries=$('#weekly-groceries');
    if(!meals?.length){groceries.textContent='';return;}
    const listBefore=shoppingList(state.pantry,state.recipes,state.plan,planWeek,state.history);
    const listAfter=shoppingList(state.pantry,state.recipes,[...state.plan,...meals],planWeek,state.history);
    const quantities=new Map(listBefore.map(item=>[item.key,base(item.quantity,item.unit).quantity]));
    const increased=[...new Set(listAfter.filter(item=>base(item.quantity,item.unit).quantity>(quantities.get(item.key)??0)+1e-8).map(item=>item.name))];
    const visible=increased.slice(0,5).join(', ');
    groceries.textContent=increased.length
      ? 'Shopping list additions or increases: '+visible+(increased.length>5?` and ${increased.length-5} more.`:'.')
      : 'No extra groceries for the selected dinners.';
  }

  list.onchange=event=>{
    const {target}=event;
    const recipe=target.hasAttribute('data-weekly-recipe');
    const attribute=recipe?'data-weekly-recipe':'data-weekly-include';
    const day=target.getAttribute(attribute);
    const choice=choices.find(row=>row.day===Number(day));
    if(!choice||day===null)return;
    if(recipe)choice.recipeId=target.value;
    else choice.included=target.checked;
    draw();
    list.querySelector(`[${attribute}="${day}"]`)?.focus({preventScroll:true});
  };
  on('weekly-cancel',()=>$('#modal').close());
  on('weekly-refresh',weeklyPlanning);
  form.onsubmit=event=>{
    event.preventDefault();
    if(account!==cloud?.user?.id||kitchen!==cloud?.kitchenId||week!==planWeek){
      error.textContent='Your kitchen or selected week changed. Get new suggestions to continue.';
      $('#weekly-refresh').hidden=false;
      return;
    }
    const entries=dinnerEntries(state,planWeek,dateKey(new Date()),choices);
    if(!entries){
      error.textContent='A selected dinner slot or recipe changed. Get new suggestions to review the current plan.';
      $('#weekly-refresh').hidden=false;
      return;
    }
    if(!entries.length)return;
    state.plan=[...state.plan,...entries.map(entry=>({id:uid(),...entry}))];
    save();$('#modal').close();render();
    $('#suggest-dinners')?.focus({preventScroll:true});
    toast(entries.length===1?'Dinner added. Shopping list updated.':`${entries.length} dinners added. Shopping list updated.`);
  };
  draw();
}

function checkedPurchases(){
  const checked=new Set(checkedKeys());
  return [...needs(),...state.custom.filter(row=>row.week===week)].filter(row=>checked.has(week+'|'+row.key)).map(row=>({...row,category:groceryAisle(row,state.pantry)}));
}
function purchase(){
  const rows=checkedPurchases();
  if(!rows.length){toast('Check the items you bought first.');return;}
  const purchaseWeek=week,owner=cloud?.user?.id;
  const snapshot=JSON.stringify(rows);
  modal('Put away checked items',`<form id="purchase-form">
    <p>Enter how much you actually bought and where you’ll store it.</p>
    ${rows.map((row,i)=>`<fieldset class="purchase-row">
      <legend>${esc(row.name)}</legend>
      <p class="help-text">On your list: ${fmt(row.quantity)} ${esc(row.unit)}</p>
      <div class="form-grid">
        ${field('Bought ('+esc(row.unit)+')',`<input name="quantity-${i}" type="number" inputmode="decimal" min="0" max="${maxStockQuantity}" step="any" required value="${Math.min(row.quantity,maxStockQuantity)}">`)}
        ${field('Store in',`<select name="location-${i}">${options(storageLocations,purchaseLocation(state.pantry,row))}</select>`)}
      </div></fieldset>`).join('')}
    <p id="purchase-error" class="purchase-error" role="alert" hidden></p>
    <div class="form-actions purchase-actions"><button type="button" class="button" id="cancel-purchase">Cancel</button><button type="submit" class="button primary">Add to pantry</button></div>
  </form>`);
  on('cancel-purchase',()=>$('#modal').close());
  const form=$('#purchase-form'),error=$('#purchase-error');
  form.onsubmit=e=>{
    e.preventDefault();
    if(week!==purchaseWeek||owner!==cloud?.user?.id||JSON.stringify(checkedPurchases())!==snapshot){
      $('#modal').close();render();toast('Your shopping list changed. Review it before putting items away.');return;
    }
    const data=new FormData(form);
    const entries=rows.map((row,i)=>({...row,quantity:Number(data.get('quantity-'+i)),location:data.get('location-'+i)}));
    const result=putAwayPurchases(state,purchaseWeek,entries);
    if(result.error){error.hidden=false;error.textContent=result.error;return;}
    const purchased=new Set(rows.map(row=>purchaseWeek+'|'+row.key));
    for(const change of cloud.changes()){
      if(purchased.has(change.key))cloud.setShoppingCheck(change.key,false);
    }
    state=result.state;
    save();$('#modal').close();render();
    $('#purchase')?.focus();
    toast(`${rows.length} ${rows.length===1?'item':'items'} added to your pantry.`);
  };
}

function settings(){
modal('Your kitchen, your data',`<p>${cloud?.user?'Signed in as '+esc(cloud.user.email)+'. Your kitchen syncs through your account.':'Explore on this device, or sign in to keep your kitchen in sync across devices.'}</p>${cloud?.user&&cloud.verification?(cloud.user.emailVerified?'<p class="help-text">Email verified.</p>':'<p class="help-text">Email not verified. <button class="text-button" id="send-verification">Send a verification link</button></p><p id="verification-message" role="status"></p>'):''}<div class="settings-actions">${cloud?.user?'<button class="button" id="manage-kitchens">Kitchens</button><button class="button" id="account-signout">Sign out</button><button class="button" id="account-clear-device">Sign out and clear this device</button><button class="text-button danger" id="account-delete">Delete account</button>'+(cloud.kitchenId?'':'<button class="button" id="import-device">Import this device’s kitchen</button>')+'':'<button class="button primary" id="account-signin">Sign in & sync</button>'}<button class="button" id="export">Download backup</button>${cloud?.kitchenId?'':'<button class="button" id="import">Restore backup</button><input id="import-file" type="file" accept="application/json" hidden>'}</div><p class="help-text">Pantry stock updates when you edit it, put shopping away, or check off a meal as made.</p>`);
on('manage-kitchens',()=>manageKitchens());on('account-delete',beginAccountDeletion);on('export',()=>downloadKitchen(backupState()));on('account-signin',()=>authForm());on('account-signout',()=>logout());on('account-clear-device',confirmClearDevice);on('send-verification',sendVerification);
on('import-device',()=>{let saved;try{saved=JSON.parse(localStorage.getItem('pantry-table-v1'));validateBackup(saved);validateIds(saved);}catch{toast('There is no saved guest kitchen to import on this device.');return;}confirmAction('Import this device’s kitchen?','This replaces your account’s kitchen with the guest kitchen saved in this browser. Export your current kitchen first if you want to keep a backup.',()=>replaceKitchen(saved));});
const importFile=$('#import-file');
on('import',()=>importFile?.click());if(importFile)importFile.onchange=async e=>{try{const file=e.target.files[0];if(file.size>4000000)throw Error();const data=JSON.parse(await file.text());validateBackup(data);validateIds(data);confirmAction('Restore this backup?','This replaces the current kitchen, including its synced copy when signed in.',()=>{replaceKitchen(data);toast('Kitchen restored.');});}catch{toast('That backup is not a valid Stock & Simmer file.');}};
}
function validateBackup(d){d.history ||= [];d.barcodeProducts??=[];if(!Array.isArray(d.barcodeProducts)||d.barcodeProducts.length>1000||new Set(d.barcodeProducts.map(p=>p?.id)).size!==d.barcodeProducts.length||d.barcodeProducts.some(p=>!barcodeProductValid(p)))throw Error();if(!Array.isArray(d.history)||d.history.some(h=>typeof h.id!=='string'||typeof h.recipeId!=='string'||typeof h.recipeName!=='string'||typeof h.notes!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(h.date)||!Number.isFinite(h.servings)||h.servings<=0))throw Error();if(d.version!==1||!['pantry','recipes','plan','checked','custom'].every(k=>Array.isArray(d[k])))throw Error();const s=x=>typeof x==='string',positive=n=>Number.isFinite(n)&&n>0;for(const p of d.pantry)if(!s(p.id)||!s(p.name)||!Number.isFinite(p.quantity)||p.quantity<0||!units.includes(p.unit)||!s(p.location)||!s(p.category)||!s(p.expiry)||(p.useSoon!==undefined&&typeof p.useSoon!=='boolean'))throw Error();for(const r of d.recipes)if(!s(r.id)||!s(r.name)||!s(r.steps)||!s(r.category)||!positive(r.servings)||!positive(r.minutes)||!Array.isArray(r.ingredients)||!r.ingredients.length||r.ingredients.some(i=>!s(i.name)||!positive(i.quantity)||!units.includes(i.unit))||r.image&&!/^https:\/\/images\.unsplash\.com\//.test(r.image))throw Error();for(const m of d.plan)if(!s(m.id)||!/^\d{4}-\d{2}-\d{2}$/.test(m.week)||!Number.isInteger(m.day)||m.day<0||m.day>6||!['Breakfast','Lunch','Dinner'].includes(m.slot)||!positive(m.servings)||!d.recipes.some(r=>r.id===m.recipeId))throw Error();for(const c of d.custom)if(!s(c.id)||!s(c.name)||!s(c.key)||!s(c.week)||!positive(c.quantity)||!units.includes(c.unit)||c.category!=null&&!aisleKeys.includes(c.category))throw Error();if(d.checked.some(k=>!s(k)))throw Error();}

function kitchenSharingRequest(method='GET',data){
  return cloud.request('/api/kitchens',{
    method,
    headers:{'X-Kitchen-Account':cloud.user.id,...(data?{'Content-Type':'application/json'}:{})},
    ...(data?{body:JSON.stringify(data)}:{}),
  });
}

const inviteDate=value=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});

async function manageKitchens(created=null){
  if(!cloud?.user)return;
  const accountId=cloud.user.id;
  modal('Kitchens','<div id="kitchen-sharing"><p role="status">Loading your kitchens…</p></div>');
  const panel=$('#kitchen-sharing');
  try{
    const response=await kitchenSharingRequest();
    if(!response.ok)throw Error();
    const data=await response.json();
    if(!panel.isConnected||cloud.user?.id!==accountId)return;
    panel.innerHTML=`
      <ul class="kitchen-access-list">${data.kitchens.map(kitchen=>{
        const active=kitchen.own?!cloud.kitchenId:kitchen.id===cloud.kitchenId;
        const href=kitchen.own?'/':'/?kitchen='+encodeURIComponent(kitchen.id);
        return `<li><span>${esc(kitchen.name)}</span>${active?'<span class="muted">Current kitchen</span>':`<a class="button small" href="${href}">Open</a>`}</li>`;
      }).join('')}</ul>
      ${cloud.kitchenId?'<p class="help-text">Only the kitchen owner can invite or remove people.</p>':`
      <h3>Share your kitchen</h3>
      <p class="help-text">Members can view and edit your pantry, recipes, meal plan, cooking history, and grocery list.</p>
      <button class="button primary small" id="create-invite">Create invite link</button>
      ${created?`<div class="kitchen-invite-link"><label class="field"><span>Invite link</span><input id="created-invite" value="${esc(created.url)}" readonly autocomplete="off"></label>
      <button class="button small" id="copy-invite">Copy link</button></div>
      <p class="help-text">Send this link directly to the person you want to invite. The first signed-in account that accepts it can join.</p>`:''}
      <h3>Members</h3>
      ${data.members.length?`<ul class="kitchen-access-list">${data.members.map(member=>`<li><span><strong>${esc(member.name)}</strong><small>${esc(member.email)}</small></span><button class="button small" data-remove-member="${esc(member.id)}">Remove access</button></li>`).join('')}</ul>`:'<p class="help-text">Only you have access.</p>'}
      ${data.invites.length?`<h3>Pending invites</h3><ul class="kitchen-access-list">${data.invites.map(invite=>`<li><span>Created ${esc(inviteDate(invite.createdAt))}<small>Expires ${esc(inviteDate(invite.expiresAt))}</small></span><button class="button small" data-cancel-invite="${esc(invite.id)}">Cancel invite</button></li>`).join('')}</ul>`:''}
      `}
      <p id="sharing-status" role="status"></p>`;
    on('copy-invite',async()=>{
      try{await navigator.clipboard.writeText(created.url);if($('#sharing-status'))$('#sharing-status').textContent='Invite link copied.';}
      catch{$('#created-invite')?.select();}
    });
    on('create-invite',async()=>{
      const button=$('#create-invite');button.disabled=true;
      try{
        const result=await kitchenSharingRequest('POST',{action:'invite'});
        if(result.status===409){$('#sharing-status').textContent='Cancel a pending invite before creating another.';return;}
        if(!result.ok)throw Error();
        const invite=await result.json();
        if(panel.isConnected)manageKitchens(invite);
      }catch{if($('#sharing-status'))$('#sharing-status').textContent='Could not create an invite. Try again.';}
      finally{button.disabled=false;}
    });
    for(const button of panel.querySelectorAll('[data-remove-member]')){
      const member=data.members.find(entry=>entry.id===button.dataset.removeMember);
      button.onclick=()=>confirmAction('Remove kitchen access?',`Remove ${esc(member.name)} from your kitchen? They can no longer view or change synced information.`,
        ()=>changeKitchenAccess({action:'remove-member',id:member.id},'Access removed.'));
    }
    for(const button of panel.querySelectorAll('[data-cancel-invite]')){
      button.onclick=()=>changeKitchenAccess({action:'cancel-invite',id:button.dataset.cancelInvite},'Invite canceled.');
    }
  }catch{if(panel.isConnected)panel.innerHTML='<p role="alert">Could not load your kitchens. Check your connection and try again.</p>';}
}

async function changeKitchenAccess(change,message){
  try{
    const response=await kitchenSharingRequest('DELETE',change);
    if(!response.ok)throw Error();
    await manageKitchens();
    toast(message);
  }catch{toast('Could not update kitchen access. Try again.');}
}

cloud=new KitchenSync({
  kitchenId,
  onState:data=>{
    try{validateBackup(data);validateIds(data);}catch{cloud.notify('invalid');return;}
    state=data;hasAccountList=true;
    if(!$('#modal').open&&!audit)render();
  },
  onStatus:status=>{
    if(status==='revoked'){
      if($('#modal').open)$('#modal').close();
      hasAccountList=false;state=emptyKitchen();render();
    }else if(offlinePage&&status==='reauth'){hasAccountList=false;render();}
    else if(!offlinePage&&cloud.kitchenId&&!hasAccountList)render();
    paintSyncUI();
  },
  onUser:user=>{
    hasAccountList=false;
    if(!user){
      if($('#modal').open)$('#modal').close();
      guest=guestKitchen();state=guest||demoKitchen();render();
    }
  },
});
if(offlinePage){
  if(!cloud.restoreOffline())render();
  if(navigator.onLine)cloud.start({allowOffline:true});
  else if(!cloud.user)cloud.notify('unavailable');
}else{
  render();cloud.start();
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('/service-worker.js').then(()=>navigator.serviceWorker.ready).then(()=>{
      offlineReady=true;
      const notice=$('#offline-ready');if(notice)notice.hidden=!hasOfflineList();
    }).catch(()=>{});
  }
}
window.addEventListener('storage',event=>{
  if(offlinePage&&event.key===offlineSessionKey&&cloud.user&&savedOfflineSession()?.accountId!==cloud.user.id){
    cloud.leaveAccount();
  }
  if(event.key===kitchenAccessEvent&&event.newValue&&cloud.user){
    try{
      const revoked=JSON.parse(event.newValue);
      if(revoked.accountId===cloud.user.id&&revoked.kitchenId===cloud.kitchenId)cloud.revokeAccess(cloud.user.id,false);
    }catch{}
  }
  const checkPrefix=cloud.user&&shoppingCheckPrefix(cloud.user.id,cloud.kitchenId);
  if(checkPrefix&&event.key?.startsWith(checkPrefix)&&!event.key.slice(checkPrefix.length).includes(':')){
    if(view==='shopping'&&!$('#modal').open)render();
    if(!event.newValue&&navigator.onLine)retrySync();
  }
  if(event.key!=='pantry-table-session-event'||!event.newValue)return;
  try{
    const change=JSON.parse(event.newValue);
    if(change.accountId===cloud.user?.id||(!cloud.user&&change.clearDevice))cloud.leaveAccount();
  }catch{}
});
function retrySync(){
  if(offlinePage&&cloud.user&&cloud.status!=='revoked'&&savedOfflineSession()?.accountId!==cloud.user.id)cloud.leaveAccount();
  if(offlinePage&&cloud.status!=='revoked'&&(!cloud.user||cloud.cachedSession)){
    if(navigator.onLine&&!cloud.busy&&cloud.status!=='loading')cloud.start({allowOffline:true});
  }else cloud.sync();
}
setInterval(()=>{if(document.visibilityState==='visible')retrySync();},15000);
window.addEventListener('online',retrySync);
window.addEventListener('focus',retrySync);
if(offlinePage)window.addEventListener('pageshow',event=>{if(event.persisted)retrySync();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')retrySync();});
window.addEventListener('beforeunload',e=>{if(cloud.dirty||cloud.conflict){e.preventDefault();e.returnValue='';}});
$('#modal').addEventListener('close',()=>{stopReceiptScan?.();stopReceiptScan=null;stopBarcodeCamera?.();stopBarcodeCamera=null;render();});
if(new URL(location.href).searchParams.has('reset-password'))location.replace('/login'+location.search);
function lastMade(recipeId){const entries=state.history.filter(h=>h.recipeId===recipeId).sort((a,b)=>b.date.localeCompare(a.date));return entries.length?`Last made ${date(entries[0].date).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'})} · Made ${entries.length} time${entries.length===1?'':'s'}`:'Not made yet. A new favorite waiting to happen.';}
function changeMonth(amount){const d=date(calendarMonth+'-01');d.setMonth(d.getMonth()+amount);calendarMonth=dateKey(d).slice(0,7);render();}
function plannedOn(day){return state.plan.filter(m=>{const d=date(m.week);d.setDate(d.getDate()+m.day);return dateKey(d)===day;});}
function lastCookedList(){
  const rows=recipesLastCooked(state.history,lastCookedSort);
  return `<section class="section" aria-labelledby="last-cooked-heading"><div class="section-heading"><div><h2 id="last-cooked-heading">Meals you’ve cooked</h2><p>See the last time you made each recipe.</p></div><label class="history-sort">Sort by date <select id="last-cooked-sort"><option value="newest" ${lastCookedSort==='newest'?'selected':''}>Newest first</option><option value="oldest" ${lastCookedSort==='oldest'?'selected':''}>Oldest first</option></select></label></div><div class="panel history-list" id="last-cooked-list">${rows.map(({latest,count})=>`<div class="history-row"><span class="history-check" aria-hidden="true">✓</span><div><strong>${esc(state.recipes.find(r=>r.id===latest.recipeId)?.name||latest.recipeName)}</strong><small>Cooked ${count} time${count===1?'':'s'}</small></div><time datetime="${esc(latest.date)}">${date(latest.date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</time><button class="button small" data-edit-history="${latest.id}" aria-label="Edit last cook for ${esc(latest.recipeName)}">Edit</button></div>`).join('')||empty('Mark a meal as cooked and it will appear here.')}</div></section>`;
}
function calendar(){const first=date(calendarMonth+'-01'),offset=(first.getDay()+6)%7,start=new Date(first);start.setDate(start.getDate()-offset);const count=Math.ceil((offset+new Date(first.getFullYear(),first.getMonth()+1,0).getDate())/7)*7;const history=[...state.history].sort((a,b)=>b.date.localeCompare(a.date));return `${title('A RHYTHM FOR YOUR KITCHEN','Your kitchen calendar.','See what’s coming up, and remember the meals you made.',`<button class="button" data-nav="planner">Weekly planner</button>${cloud?.kitchenId?'':'<button class="button" id="calendar-subscription">Connect a calendar</button>'}<button class="button primary" id="log-cooking">＋ Log a cooked meal</button>`)}${lastCookedList()}<div class="toolbar"><div class="week-control"><button id="previous-month" aria-label="Previous month">‹</button><strong>${first.toLocaleDateString('en-US',{month:'long',year:'numeric'})}</strong><button id="following-month" aria-label="Next month">›</button><button id="current-month">This month</button></div><div class="calendar-legend"><span>◌ Planned</span><span>✓ Made</span></div></div><section class="panel month-calendar"><div class="calendar-weekdays">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>`<span>${d}</span>`).join('')}</div><div class="calendar-grid">${Array.from({length:count},(_,i)=>{const d=new Date(start);d.setDate(d.getDate()+i);const key=dateKey(d),planned=plannedOn(key),made=state.history.filter(h=>h.date===key);return `<button class="calendar-cell ${key.slice(0,7)!==calendarMonth?'other-month':''} ${key===dateKey(new Date())?'calendar-today':''}" data-calendar-day="${key}" aria-label="${d.toLocaleDateString('en-US',{month:'long',day:'numeric'})}, ${planned.length} planned, ${made.length} made"><span class="calendar-number">${d.getDate()}</span>${planned.map(m=>{const r=state.recipes.find(r=>r.id===m.recipeId);return r?`<span class="calendar-event"><span>◌ ${esc(m.slot)}</span>${esc(r.name)}</span>`:'';}).join('')}${made.map(h=>`<span class="calendar-event cooked"><span>✓ Made</span>${esc(h.recipeName)}</span>`).join('')}</button>`;}).join('')}</div></section><section class="section"><div class="section-heading"><div><h2>Around your table</h2><p>Your cooking history · ${history.length} meal${history.length===1?'':'s'} made</p></div></div><div class="panel history-list">${history.slice(0,30).map(h=>`<div class="history-row"><span class="history-check">✓</span><div><strong>${esc(h.recipeName)}</strong><small>${esc(h.notes||'A homemade moment.')} · ${h.servings} servings</small></div><span>${date(h.date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</span><button class="button small" data-edit-history="${h.id}">Edit</button></div>`).join('')||empty('Your homemade memories start here.')}</div>${history.length>30?'<p class="help-text">Showing your 30 most recent meals. All entries remain visible on their calendar dates.</p>':''}</section>`;}
function dayDetails(day){const planned=plannedOn(day),made=state.history.filter(h=>h.date===day);modal(date(day).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'}),`<h3>On the menu</h3>${planned.map(m=>{const r=state.recipes.find(r=>r.id===m.recipeId);return r?`<div class="day-meal"><span><strong>${esc(r.name)}</strong><small>${m.slot} · ${m.servings} servings</small></span>${madeCheckbox(m)}</div>`:'';}).join('')||'<p>No meals planned for this day.</p>'}<h3>Made this day</h3>${made.map(h=>`<div class="day-meal"><span><strong>✓ ${esc(h.recipeName)}</strong><small>${esc(h.notes)} · ${h.servings} servings</small></span><button class="button small" data-day-history="${h.id}">Edit</button></div>`).join('')||'<p>No cooking recorded yet.</p>'}<div class="form-actions"><button class="button" id="plan-day">Plan a meal</button><button class="button primary" id="log-day">Log a cooked meal</button></div>`);bindMadeControls();document.querySelectorAll('[data-day-cook]').forEach(b=>b.onclick=()=>{const m=state.plan.find(p=>p.id===b.dataset.dayCook);cookForm(m.recipeId,m,day);});document.querySelectorAll('[data-day-history]').forEach(b=>b.onclick=()=>{const h=state.history.find(h=>h.id===b.dataset.dayHistory);cookForm(h.recipeId,null,h.date,h);});on('plan-day',()=>{week=monday(date(day));mealForm({day:(date(day).getDay()+6)%7});});on('log-day',()=>cookForm(undefined,null,day));}
function madeCheckbox(meal){const made=state.history.some(h=>h.mealId===meal.id);return `<label class="made-check ${made?'is-made':''}"><input type="checkbox" data-made-meal="${meal.id}" aria-label="Mark meal as cooked: ${esc(state.recipes.find(r=>r.id===meal.recipeId)?.name||'planned meal')}" ${made?'checked':''}><span>${made?'Meal cooked':'Mark as cooked'}</span></label>`;}
function bindMadeControls(){document.querySelectorAll('[data-made-meal]').forEach(input=>input.onchange=()=>{const meal=state.plan.find(m=>m.id===input.dataset.madeMeal);if(!meal)return;const entry=state.history.find(h=>h.mealId===meal.id);input.checked=Boolean(entry);if(entry){confirmAction('Undo cooked meal?','This removes the cooking record and returns the quantities deducted for this meal to your pantry.',()=>{state=removeCooking(state,entry.id);save();render();toast('Meal unchecked. Ingredients returned to your pantry.');});}else cookForm(meal.recipeId,meal);});}
function cookForm(recipeId,meal=null,day=dateKey(new Date()),entry=null){
  if(!entry&&meal){entry=state.history.find(h=>h.mealId===meal.id);if(entry)day=entry.date;}
  const today=dateKey(new Date());if(day>today&&!entry)day=today;
  if(!state.recipes.length&&!entry){goto('recipes');recipeForm();toast('Add a recipe to start your cooking history.');return;}
  modal(entry?'Edit cooked meal':'Mark meal as cooked',`<form id="cook-form">${field('Recipe',`<select name="recipeId" ${meal?'disabled':''}>${entry&&!state.recipes.some(r=>r.id===entry.recipeId)?`<option value="${esc(entry.recipeId)}">${esc(entry.recipeName)} (archived)</option>`:''}${state.recipes.map(r=>`<option value="${r.id}" ${r.id===(entry?.recipeId||recipeId)?'selected':''}>${esc(r.name)}</option>`).join('')}</select>`)}<div class="form-grid">${field('Date cooked',`<input name="date" type="date" required max="${dateKey(new Date())}" value="${entry?.date||day}">`)}${field('Servings cooked',`<input name="servings" type="number" min="1" max="100" required value="${entry?.servings||meal?.servings||state.recipes.find(r=>r.id===recipeId)?.servings||2}">`)}</div>${field('Kitchen notes (optional)',`<textarea name="notes" rows="3" maxlength="500" placeholder="A family favorite? Something to change next time?">${esc(entry?.notes||'')}</textarea>`)}${entry&&!entry.pantryEffect?'<label class="made-check legacy-deduction"><input type="checkbox" id="apply-pantry"><span>Deduct ingredients for this older record</span></label><p class="help-text">This record was saved before automatic pantry updates. Leave unchecked if you already adjusted the pantry.</p>':''}${entry?.pantryEffect?'<label class="made-check"><input type="checkbox" id="correct-ingredients"><span>Correct ingredient amounts</span></label>':''}<fieldset id="cooking-ingredients" class="cooking-ingredients" hidden></fieldset><div id="cooking-preview" aria-live="polite"></div>${actions(entry?'Save cooking record':'Mark cooked & update pantry',entry?'delete-history':'')}</form>`);
  const form=$('#cook-form');
  function selection(){const data=Object.fromEntries(new FormData(form));data.recipeId=meal?.recipeId||data.recipeId;data.servings=Number(data.servings);return data;}
  const ingredientFields=$('#cooking-ingredients');
  function ingredientSource({recipeId,servings}){
    if(entry&&!entry.pantryEffect&&!$('#apply-pantry')?.checked)return null;
    if(entry?.pantryEffect&&entry.recipeId===recipeId&&entry.servings===servings&&!$('#correct-ingredients')?.checked)return null;
    const recipe=state.recipes.find(r=>r.id===recipeId),saved=entry?.recipeId===recipeId?entry?.pantryEffect:null;
    if((!recipe&&!saved)||!Number.isInteger(servings)||servings<1||servings>100)return null;
    return {items:saved?.ingredients||recipe.ingredients,baseServings:saved?.recipeServings||recipe.servings};
  }
  function renderIngredients(){
    const selected=selection(),source=ingredientSource(selected);
    ingredientFields.hidden=!source;
    ingredientFields.innerHTML=source?`<legend>Ingredients actually used</legend><p class="help-text">Confirm or edit the amounts. Enter 0 for anything you skipped.</p>${source.items.map((item,i)=>`<label class="cooking-ingredient"><span>${esc(item.name)}</span><input type="number" name="used-${i}" min="0" max="1000000" step="any" required value="${Number((item.quantity*selected.servings/source.baseServings).toFixed(9))}"><span>${esc(item.unit)}</span></label>`).join('')}`:'';
  }
  function actualIngredients(){
    return ingredientFields.hidden?undefined:[...ingredientFields.querySelectorAll('input')].map(input=>input.valueAsNumber);
  }
  function preview(){
    const selected=selection(),{servings}=selected,source=ingredientSource(selected),out=$('#cooking-preview');
    if(!source){
      out.innerHTML=entry?.pantryEffect?'<p class="help-text">Changing the date or notes won’t deduct ingredients again.</p>':'<p class="help-text">No pantry changes will be applied.</p>';return;
    }
    try{
      const actual=actualIngredients();
      if(actual.some(quantity=>!Number.isFinite(quantity)||quantity<0||quantity>1000000))throw Error();
      const result=consumeIngredients(restorePantry(state.pantry,entry?.pantryEffect),source.items.map((item,i)=>({...item,quantity:actual[i]})),servings,servings);
      out.innerHTML=`<section class="cooking-summary"><h3>Pantry update</h3><p>Only the matching stock below will be deducted.</p><ul>${result.deductions.map(d=>`<li><span>${esc(d.item.name)} · ${esc(d.item.location)}</span><strong>−${fmt(d.quantity)} ${esc(d.item.unit)}</strong></li>`).join('')||'<li>No amounts will be deducted.</li>'}</ul>${result.shortages.length?`<p class="cooking-shortage">Not enough matching stock recorded: ${result.shortages.map(i=>`${esc(i.name)} (${fmt(i.quantity)} ${esc(i.unit)} short)`).join(', ')}. Your meal will still be recorded.</p>`:''}</section>`;
    }catch{out.innerHTML='<p class="help-text">Enter valid ingredient amounts to preview the pantry update.</p>';}
  }
  form.addEventListener('input',event=>{if(event.target.name==='servings')renderIngredients();preview();});
  form.addEventListener('change',event=>{
    if(event.target.name==='recipeId'&&!meal){form.elements.servings.value=state.recipes.find(r=>r.id===event.target.value)?.servings||form.elements.servings.value;}
    if(['recipeId','apply-pantry','correct-ingredients'].includes(event.target.name||event.target.id))renderIngredients();
    preview();
  });
  renderIngredients();preview();
  form.onsubmit=e=>{
    e.preventDefault();const data=selection(),recipe=state.recipes.find(r=>r.id===data.recipeId);
    const record={recipeId:data.recipeId,date:data.date,servings:data.servings,notes:data.notes,id:entry?.id||uid(),recipeName:recipe?.name||entry?.recipeName,mealId:meal?.id||entry?.mealId||null};
    let shortages=[];
    try{
      if(entry&&!entry.pantryEffect&&!$('#apply-pantry')?.checked){state={...state,history:state.history.map(h=>h.id===entry.id?{...h,...record}:h)};}
      else {const result=recordCooking(state,record,actualIngredients());state=result.state;shortages=result.shortages;}
    }catch(error){toast(error.message);return;}
    save();$('#modal').close();render();toast(shortages.length?'Meal made. Available stock deducted; some ingredients were short.':'Meal saved. Pantry and shopping list updated.');
  };
  on('delete-history',()=>confirmAction('Undo this cooking record?','This removes the record and returns any ingredients deducted for this meal to the pantry.',()=>{state=removeCooking(state,entry.id);save();render();toast('Cooking record removed. Pantry updated.');}));
}

function validateIds(data){
  const safeId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value),positive=value=>Number.isFinite(value)&&value>0&&value<=1000000;
  for(const item of [...data.pantry,...data.history.flatMap(h=>h.pantryEffect?.deductions?.map(d=>d.item)||[])]){if(item.barcode!=null&&(typeof item.barcode!=='string'||barcodeKey(item.barcode)!==item.barcode))throw Error();if(item.packageQuantity!=null||item.packageUnit!=null){if(!packageUnits.includes(item.unit)||!positive(item.packageQuantity)||!measureUnits.includes(item.packageUnit))throw Error();}}
  for(const group of ['pantry','recipes','plan','history','custom'])for(const row of data[group])if(!safeId(row.id))throw Error();
  for(const row of data.history){const effect=row.pantryEffect;if(effect==null)continue;
    if(!Number.isInteger(effect.recipeServings)||effect.recipeServings<1||effect.recipeServings>100||!Array.isArray(effect.ingredients)||!effect.ingredients.length||effect.ingredients.length>100||effect.ingredients.some(i=>typeof i.name!=='string'||!i.name.trim()||!Number.isFinite(i.quantity)||i.quantity<0||i.quantity>1000000||!units.includes(i.unit))||!Array.isArray(effect.deductions)||effect.deductions.length>1000)throw Error();
    const seen=new Set();for(const d of effect.deductions){const p=d.item;if(!p||!safeId(p.id)||seen.has(p.id)||typeof p.name!=='string'||!p.name.trim()||typeof p.category!=='string'||!units.includes(p.unit)||!['Pantry','Fridge','Freezer','Counter'].includes(p.location)||typeof p.expiry!=='string'||!Number.isFinite(p.quantity)||p.quantity<0||!positive(d.quantity)||d.quantity>p.quantity+1e-8)throw Error();seen.add(p.id);}
  }
}
async function calendarSubscription(method='GET',rotate=false){
  if(cloud?.kitchenId)return;
  if(!cloud.user){modal('Meals on your calendar',`<p>Sign in to create your personal meal-calendar subscription for Google Calendar, Apple Calendar, and other calendar apps.</p><button class="button primary" id="calendar-login">Sign in & sync</button>`);on('calendar-login',()=>location.assign('/login'));return;}
  const account=cloud.user.id;
  modal('Connect your meal calendar','<p>Loading your calendar subscription…</p>');
  try{
    const response=await cloud.request('/api/calendar/subscription',{method,headers:{'X-Kitchen-Account':account,...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify({rotate})}:{})});
    if(!response.ok)throw Error();const data=await response.json();
    if(!$('#modal').open||cloud.user?.id!==account)return;
    const local=data.url&&['localhost','127.0.0.1'].includes(new URL(data.url).hostname);
    modal('Connect your meal calendar',`<p>Subscribe once to see your planned meals in Google Calendar or Apple Calendar. Changes appear when your calendar app refreshes its subscription.</p>${data.enabled?`${local?'<div class="notice">This is a local preview link. Open the deployed app to create a link Google and Apple can reach.</div>':''}${field('Your private calendar URL',`<input id="calendar-feed-url" value="${esc(data.url)}" readonly autocomplete="off">`)}<div class="settings-actions"><button class="button primary" id="copy-calendar-link">Copy subscription link</button><a class="button" href="${esc(data.url.replace(/^https?:/, 'webcal:'))}">Open in calendar app</a></div><h3>Google Calendar</h3><ol class="steps"><li>Open <a href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer">Google Calendar in a browser</a>.</li><li>Next to Other calendars, choose ＋, then From URL.</li><li>Paste this link and select Add calendar. Your Google Calendar apps will show the subscription too.</li></ol><h3>Apple Calendar</h3><p class="help-text">Choose Add Subscription Calendar in Calendar settings, then paste this link. You can also try Open in calendar app above.</p><p class="help-text">Meals appear as all-day events labeled Breakfast, Lunch, or Dinner. Edit them in Stock & Simmer. Anyone with this link can read the meal names, dates, servings, and made status. Keep the link private.</p><div class="settings-actions"><button class="text-button" id="rotate-calendar">Replace private link</button><button class="text-button danger" id="disable-calendar">Disable subscription link</button></div><p class="help-text">Disabling stops future updates. Remove the subscription in your calendar app to remove events already downloaded.</p>`:'<p>The subscription shares only planned meal names, dates, servings, and made status. Pantry inventory and private cooking notes stay in this app.</p><button class="button primary" id="enable-calendar">Create private subscription link</button>'}`);
    on('enable-calendar',()=>calendarSubscription('POST'));
    on('copy-calendar-link',async()=>{try{await navigator.clipboard.writeText(data.url);toast('Calendar link copied. Paste it into your calendar’s subscription settings.');}catch{$('#calendar-feed-url').select();toast('Select and copy the private calendar link.');}});
    on('rotate-calendar',()=>confirmAction('Replace your calendar link?','Existing subscriptions will stop updating. Add the new link to each calendar app afterward.',()=>calendarSubscription('POST',true)));
    on('disable-calendar',()=>confirmAction('Disable calendar subscriptions?','The current link will stop working. Previously downloaded events may remain until you remove the subscription in your calendar app.',()=>calendarSubscription('DELETE')));
  }catch{if($('#modal').open)modal('Calendar connection unavailable','<p>Your calendar subscription could not be loaded. Check your connection and try again.</p>');}
}
function syncLabel(){if(!cloud)return 'Checking sync…';return {checking:'Checking sync…',setup:'Saved on this device',guest:'Saved on this device',loading:'Loading your kitchen…',syncing:'Syncing…',synced:'Up to date',pending:'Changes waiting to sync',offline:'Offline · saved here',unavailable:'Sync unavailable',reauth:'Sign in to resume syncing',invalid:'Changes need attention',conflict:'Review changes'}[cloud.status]||'Saved on this device';}
function authControls(){return `<span class="sync-label" role="status">${esc(syncLabel())}</span><button class="button small ${cloud?.user?'':'primary'}" id="cloud-auth">${cloud?.user?esc(cloud.user.name||'Your account'):'Sign in & sync'}</button>`;}
function syncNotice(){
  if(!cloud)return '';
  if(cloud.conflict)return '<div class="sync-banner attention"><span>Another device changed the same kitchen items. Review both versions before syncing.</span><button class="button small" id="review-conflict">Review changes</button></div>';
  if(cloud.status==='reauth')return '<div class="sync-banner attention"><span>Your session expired. Changes are saved here until you sign in again.</span><button class="button small" id="resume-signin">Sign in</button></div>';
  if(cloud.status==='invalid'||cloud.storageFailed)return '<div class="sync-banner attention"><span>We could not save all your changes. Download a backup to keep a copy.</span><button class="button small" id="save-sync-backup">Download backup</button></div>';
  if(cloud.status==='offline')return '<div class="sync-banner"><span>Cloud sync is unavailable. Your changes are saved on this device and will retry when connected.</span><button class="button small" id="retry-sync">Retry</button></div>';
  if(cloud.status==='setup')return '<div class="sync-banner"><span>Your local kitchen is ready. Sync between devices will be available once cloud setup is complete.</span></div>';
  if(cloud.status==='unavailable')return '<div class="sync-banner"><span>Account services could not be reached. Your local kitchen is still available.</span><button class="button small" id="retry-sync">Retry</button></div>';
  return '';
}
function bindSyncControls(){on('cloud-auth',()=>cloud?.user?settings():location.assign('/login'));on('review-conflict',reviewConflict);on('resume-signin',()=>authForm());on('save-sync-backup',()=>downloadKitchen(backupState()));on('retry-sync',()=>cloud.user?cloud.sync():cloud.start());}
function paintSyncUI(){if(offlinePage){if($('#offline-sync-note'))$('#offline-sync-note').textContent=cloud.user||guest?offlineNotice():cloud.status==='reauth'?'Sign in again when connected to open this list.':'Open Stock & Simmer while connected to save a shopping list on this device.';return;}if($('#sync-controls'))$('#sync-controls').innerHTML=authControls();if($('#sync-notice'))$('#sync-notice').innerHTML=syncNotice();if($('#profile-status'))$('#profile-status').textContent=syncLabel();bindSyncControls();}
function downloadKitchen(data,filename='stock-and-simmer-backup.json'){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function reviewConflict(){if(!cloud.conflict)return;modal('Choose which kitchen to keep',`<p>These items changed on both devices:</p><ul class="conflict-list">${cloud.conflict.conflicts.map(c=>`<li>${esc(c)}</li>`).join('')}</ul><p>Changes are paused. Choosing a version replaces the whole kitchen with that version. Download both backups before choosing if you want to keep a copy.</p><div class="settings-actions"><button class="button" id="backup-here">Download this device</button><button class="button" id="backup-there">Download cloud version</button></div><div class="form-actions"><button class="button" id="use-cloud">Keep cloud kitchen</button><button class="button primary" id="use-local">Keep this device’s kitchen</button></div>`);on('backup-here',()=>downloadKitchen(cloud.local,'stock-and-simmer-this-device.json'));on('backup-there',()=>downloadKitchen(cloud.conflict.remote.state,'stock-and-simmer-cloud.json'));on('use-cloud',()=>{$('#modal').close();cloud.resolveConflict('cloud');});on('use-local',()=>{$('#modal').close();cloud.resolveConflict('local');});}
function confirmClearDevice(){
  const unsynced=cloud.hasUnsyncedChanges({allKitchens:true});
  modal('Sign out and clear this device?',`<p>This removes this account’s personal and shared kitchen caches and the guest kitchen from this browser. Your synced data stays in your account.</p>${unsynced?'<p class="form-error">You have changes that haven’t synced. Download a backup or cancel and sync first. Clearing this device discards those changes.</p>':''}<div class="form-actions"><button class="button" id="cancel-device-clear">Cancel</button><button class="button" id="backup-before-clear">Download backup</button><button class="button primary" id="confirm-device-clear">${unsynced?'Discard changes, clear and sign out':'Clear and sign out'}</button></div>`);
  on('cancel-device-clear',settings);
  on('backup-before-clear',()=>downloadKitchen(backupState()));
  on('confirm-device-clear',()=>logout({clearDevice:true,discardUnsynced:unsynced}));
}
async function logout(options={}){
  try{
    const {cleared}=await cloud.signOut(options);
    toast(options.clearDevice?(cleared?'Signed out. Your kitchen was cleared from this device.':'Signed out, but the browser could not clear all saved kitchen data.'):'Signed out. This device’s guest kitchen is open.');
  }catch(e){toast(e.message);}
}

function beginAccountDeletion(){
  if(!cloud.user)return;
  modal('Delete your account',`
    <p>Download a backup of your personal kitchen before deleting your account.</p>
    <p>Deleting your account permanently removes your personal kitchen, closes its calendar links, and signs you out on every device. Kitchens you joined and the edits saved in them stay with their owners.</p>
    ${cloud.hasUnsyncedChanges({allKitchens:true})?'<p class="form-error">This device has unsynced changes. Sync any shared kitchen edits you want to keep before deleting.</p>':''}
    <div class="settings-actions">
      <button class="button" id="deletion-backup">Download personal kitchen backup</button>
      <button class="button" id="deletion-cloud-backup" hidden>Download cloud copy</button>
    </div>
    <p id="deletion-backup-status" class="help-text" role="status"></p>
    <div class="form-actions"><button class="button" id="cancel-account-deletion">Cancel</button><button class="button primary" id="continue-account-deletion">Continue to deletion</button></div>`);
  on('cancel-account-deletion',settings);
  on('continue-account-deletion',confirmAccountDeletion);
  on('deletion-backup',async()=>{
    const button=$('#deletion-backup'),status=$('#deletion-backup-status'),cloudCopy=$('#deletion-cloud-backup');
    button.disabled=true;
    status.textContent='Preparing your backup…';
    try{
      const backup=await cloud.personalBackup();
      if(!button.isConnected)return;
      downloadKitchen(backup.state,'stock-and-simmer-personal-kitchen.json');
      cloudCopy.hidden=!backup.cloud;
      cloudCopy.onclick=backup.cloud?()=>downloadKitchen(backup.cloud,'stock-and-simmer-personal-kitchen-cloud.json'):null;
      status.textContent=backup.cloud?'This device’s copy is ready. Download the cloud copy as well to keep both versions.'
        :backup.deviceOnly?'The copy saved on this device is ready. It may be missing changes from other devices.'
        :'Your personal kitchen backup is ready.';
    }catch(error){if(button.isConnected)status.textContent=error.message;}
    finally{button.disabled=false;}
  });
}

function confirmAccountDeletion(){
  const account=cloud.user;
  if(!account)return;
  modal('Confirm account deletion',`
    <form id="delete-account-form">
      <p>Permanently delete the account <strong>${esc(account.email)}</strong> and its personal kitchen?</p>
      ${field('Current password','<input name="password" type="password" autocomplete="current-password" maxlength="128" required>')}
      ${field('Type DELETE to confirm','<input name="confirmation" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" pattern="DELETE" required>')}
      <p id="delete-account-error" class="form-error" role="alert"></p>
      <div class="form-actions">
        <button type="button" class="button" id="back-to-delete-backup">Back to backup</button>
        <button class="button danger-button" type="submit">Delete account permanently</button>
      </div>
    </form>`);
  on('back-to-delete-backup',beginAccountDeletion);
  const form=$('#delete-account-form'),error=$('#delete-account-error'),button=form.querySelector('[type=submit]');
  form.onsubmit=async event=>{
    event.preventDefault();
    if(button.disabled||cloud.user?.id!==account.id)return;
    const fields=new FormData(form);
    button.disabled=true;
    error.textContent='';
    try{
      const {cleared}=await cloud.deleteAccount(String(fields.get('password')),String(fields.get('confirmation')));
      if(!cloud.user){
        cloud.kitchenId=null;
        cloud.kitchenName='Your kitchen';
        view='home';
        const url=new URL(location.href);
        url.searchParams.delete('kitchen');
        url.searchParams.delete('view');
        url.searchParams.delete('week');
        history.replaceState(history.state,'',url);
        render();
      }
      toast(cleared?'Your account and personal kitchen were deleted.':'Your account was deleted. This browser could not clear all saved data.');
    }catch(failure){if(form.isConnected)error.textContent=failure.message;}
    finally{button.disabled=false;}
  };
}

function authForm(){location.assign('/login');}
async function sendVerification(){
  const account=cloud.user,button=$('#send-verification');
  if(!account||account.emailVerified||!button)return;
  button.disabled=true;
  const report=message=>{if(cloud.user?.id===account.id&&$('#verification-message'))$('#verification-message').textContent=message;};
  try{
    const response=await cloud.request('/api/auth/send-verification-email',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:account.email,callbackURL:location.origin+'/'})});
    report(response.ok?'Check your inbox for a verification link.':response.status===429?'Too many requests. Try again in a minute.':'Could not request a verification link. Try again shortly.');
  }catch{report('Could not connect. Try again shortly.');}
  finally{button.disabled=false;}
}
