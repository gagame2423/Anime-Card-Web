/* Portal inventory, recoverable rewards and Storage-only setup controller. */
(function(host){
 'use strict';
 const KEY='anime_card_rng_portals_v1',MAIN='anime_card_rng_save_v1',R=host.PortalRules,U=host.OnlineUtils;
 const clone=value=>JSON.parse(JSON.stringify(value)),fresh=()=>({version:1,playerId:U.token(),portals:{},daily:{day:'',hosted:0},active:null,trialClears:0,receipts:{trial:'',result:''},pending:null});
 const safeId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id)&&!['__proto__','constructor','prototype'].includes(id);
 function validSave(value){return Boolean(value&&value.version===1&&safeId(value.playerId)&&value.portals&&typeof value.portals==='object'&&!Array.isArray(value.portals)&&Object.entries(value.portals).every(([id,p])=>safeId(id)&&p?.id===id&&R.validPortal(p))&&value.daily&&typeof value.daily.day==='string'&&Number.isInteger(value.daily.hosted)&&value.daily.hosted>=0&&value.daily.hosted<=10&&(value.trialClears===undefined||Number.isSafeInteger(value.trialClears)&&value.trialClears>=0&&value.trialClears<5)&&value.pending===null&&value.receipts&&['trial','result'].every(key=>value.receipts[key]===''||safeId(value.receipts[key]))&&(value.active===null||value.active&&safeId(value.active.id)&&typeof value.active.host==='boolean'&&typeof value.active.portalId==='string'&&Number.isSafeInteger(value.active.startedAt)&&R.validPortal(value.active.portal)));}
 let data,blocked=false,bridge={},ui=null,selectedPortal=null,selection=[],activeSlot=0,page=0,searchTimer=null,statusMessage='',setup=false,startingSolo=false;
 function read(){let saved;try{saved=JSON.parse(host.localStorage.getItem(KEY)||'null');if(saved?.pending){const journal=saved.pending;if(typeof journal.portalBefore!=='string'||typeof journal.itemsBefore!=='string'||typeof journal.mainBefore!=='string'||!validSave(JSON.parse(journal.portalBefore)))throw Error('Invalid Portal recovery.');host.localStorage.setItem(host.InventorySystem.KEY,journal.itemsBefore);host.localStorage.setItem(MAIN,journal.mainBefore);host.localStorage.setItem(KEY,journal.portalBefore);host.InventorySystem.reload();saved=JSON.parse(journal.portalBefore);}
  if(saved&&!validSave(saved))throw Error('Invalid Portal save.');return saved||fresh();}catch(error){blocked=true;host.GameStartup?.report('portal-storage','Portal save recovery is required; progress has been preserved.',error);return null;}}
 data=read();
 function persist(){if(blocked||!data)return false;try{host.localStorage.setItem(KEY,JSON.stringify(data));host.CloudSaveSystem?.markDirty();return true;}catch(error){host.console.warn('Portal save unavailable',error);return false;}}
 function transact(next,items,main){
  if(blocked||!data)return false;
  const portalBefore=JSON.stringify(data),itemsBefore=host.localStorage.getItem(host.InventorySystem.KEY),mainBefore=host.localStorage.getItem(MAIN)||'null';
  try{host.localStorage.setItem(KEY,JSON.stringify({...data,pending:{portalBefore,itemsBefore,mainBefore}}));host.localStorage.setItem(host.InventorySystem.KEY,JSON.stringify(items));if(main)host.localStorage.setItem(MAIN,main);host.localStorage.setItem(KEY,JSON.stringify(next));data=next;host.InventorySystem.reload();host.CloudSaveSystem?.markDirty();return true;}
  catch(error){try{host.localStorage.setItem(host.InventorySystem.KEY,itemsBefore);host.localStorage.setItem(MAIN,mainBefore);host.localStorage.setItem(KEY,portalBefore);host.InventorySystem.reload();}catch(recovery){blocked=true;host.GameStartup?.report('portal-storage','Reload to recover an unfinished Portal transaction.');}return false;}
 }
 function inventory(){if(!host.InventorySystem.flush())throw Error('Unable to save Storage.');return JSON.parse(host.localStorage.getItem(host.InventorySystem.KEY));}
 function syncItem(items,p){items.items[p.id]=R.item(p);}
 function removeItem(items,id){delete items.items[id];}
 function newPortal(next,items,tier=1,random=Math.random,type='namek'){const p=R.create('portal_'+type+'_'+U.token(10),tier,random,type);next.portals[p.id]=p;syncItem(items,p);return p;}
 function lose(next,items,id){const p=next.portals[id];if(!p)return;if(--p.attempts===0){delete next.portals[id];removeItem(items,id);}else syncItem(items,p);}
 function recoverInterrupted(){if(!data?.active)return;try{const next=clone(data),items=inventory();if(next.active.host)lose(next,items,next.active.portalId);next.active=null;if(!transact(next,items))blocked=true;}catch(error){blocked=true;}}
 recoverInterrupted();if(data&&!blocked)persist();
 const NAMEK_TRIAL_RATE=.20,SLIME_TRIAL_RATE=.80;
 function trialDropPreview(mode){
  const until=5-(data?.trialClears||0);
  if(!['time-trial','material-time-trial'].includes(mode))return [];
  const rows=mode==='time-trial'?[{kind:'portal',id:'namek',tier:1,chance:NAMEK_TRIAL_RATE,note:'Room victory'}]:[];
  for(const tier of [1,2])rows.push({kind:'portal',id:'slime',tier,chance:until===1?SLIME_TRIAL_RATE/2:0,note:until===1?'Fifth clear · one Tier 1/2 roll':until+' clears until next chance; 40% each on fifth clear'});
  return rows;
 }
 function dropTimeTrial(battle,won,random=Math.random){
  if(!won||!['time-trial','material-time-trial'].includes(battle?.mode)||battle.sandbox||!battle.trial?.id||battle.trial.completed!==true||blocked)return false;
  const receipt=battle.trial.id;if(data.receipts.trial===receipt)return false;
  const next=clone(data);next.receipts.trial=receipt;
  try{const items=inventory(),drops=[];
   if(battle.mode==='time-trial'&&random()<NAMEK_TRIAL_RATE)drops.push(newPortal(next,items,1,random));
   next.trialClears=((next.trialClears||0)+1)%5;
   if(next.trialClears===0&&random()<SLIME_TRIAL_RATE)drops.push(newPortal(next,items,R.integer(1,2,random),random,'slime'));
   if(!transact(next,items))throw Error('Portal drop could not be saved.');
   battle.trial.portalRewards=drops.map(p=>({id:p.id,type:p.type,tier:p.tier}));
   for(const p of drops)bridge.notify?.(R.definition(p).name+' '+R.tierName(p.tier)+' received! Open Storage → Portals.');return drops.length>0;}catch(error){host.console.warn(error.message);return false;}
 }
 function daily(){const day=new Date().toISOString().slice(0,10);return data.daily.day===day?{...data.daily}:{day,hosted:0};}
 function begin(id,portal,party=false,isHost=true,consumeOnEntry=false){
  const saved=JSON.parse(host.localStorage.getItem(KEY)||'null');if(!validSave(saved))throw Error('Portal save is busy or unavailable.');data=saved;
  if(blocked||!safeId(id)||data.active||!R.validPortal(portal)||isHost&&!data.portals[portal.id])throw Error('Portal is unavailable.');
  if(isHost&&U.stable(portal)!==U.stable(data.portals[portal.id]))throw Error('Portal details changed. Reopen this item from Storage.');
  if(party&&![4,5,'secret'].includes(portal.tier))throw Error('Party requires Tier 4, Tier 5 or Secret.');
  const next=clone(data),today=daily();if(party&&isHost){if(today.hosted>=10)throw Error('Daily limit: 10 hosted Portals (resets 00:00 UTC).');today.hosted++;next.daily=today;}
  const items=inventory();
  if(isHost&&host.InventorySystem.quantity(portal.id)<1)throw Error('Portal item is no longer in Storage.');
  if(isHost&&consumeOnEntry){delete next.portals[portal.id];removeItem(items,portal.id);}
  next.active={id,portalId:isHost?portal.id:'',host:isHost,consumedOnEntry:Boolean(isHost&&consumeOnEntry),startedAt:Date.now(),portal:clone(portal)};if(!transact(next,items))throw Error('Unable to save the Portal attempt.');
 }
 function finish(result,random=Math.random){
  if(blocked||!result||!safeId(result.id)||!data.active||data.active.id!==result.id)return null;
  if(data.receipts.result===result.id)return null;
  const attempt=data.active,next=clone(data),portal=attempt.host?(attempt.consumedOnEntry?attempt.portal:next.portals[attempt.portalId]):(attempt.portal||result.portal);
  if(!R.validPortal(portal))throw Error('Portal attempt no longer exists.');
  const def=R.definition(portal),chances=R.rewardChances(portal.tier,Boolean(result.party));
  const summary={foodId:def.food,foodName:def.foodName,portalType:portal.type,won:Boolean(result.won),beans:0,card:null,secretPortal:false,upgraded:false,remaining:portal.attempts,mvp:Boolean(result.mvp),guest:!attempt.host,consumed:Boolean(attempt.consumedOnEntry),consumedOnEntry:Boolean(attempt.consumedOnEntry)};
  const items=inventory();let main=null;
  if(result.won){
   const range=R.beanRange(portal.tier,portal.type),base=R.integer(range.min,range.max,random),factor=(attempt.host?1:.5)*(result.mvp?3:1)*host.InventorySystem.getDropMultiplier(result.battle),exact=base*factor;
   summary.beans=Math.floor(exact)+(random()<exact%1?1:0);
   items.items[def.food].quantity=Math.min(Number.MAX_SAFE_INTEGER,items.items[def.food].quantity+summary.beans);
   if(chances.card>0&&random()<chances.card){
    const mutationIds=bridge.rollMutations?.()||[];main=bridge.prepareCard?.(def.card,mutationIds);if(!main)throw Error('Unable to prepare Portal card reward.');summary.card=def.cardName;summary.mutationIds=mutationIds.map(m=>typeof m==='string'?m:m.id);summary.cardLabel=summary.mutationIds.map(id=>host.MUTATION_BY_ID[id]?.name||id).concat(def.cardName).join(' · ');
   }
   if(chances.secretPortal>0&&random()<chances.secretPortal){newPortal(next,items,'secret',random,portal.type);summary.secretPortal=1;}
   if(attempt.consumedOnEntry){
    summary.remaining=0;
    if(chances.upgrade>0&&random()<chances.upgrade){const upgraded=clone(portal);upgraded.tier++;next.portals[upgraded.id]=upgraded;syncItem(items,upgraded);summary.upgraded=true;}
   }
   else if(attempt.host&&portal.tier==='secret'){delete next.portals[attempt.portalId];removeItem(items,attempt.portalId);summary.consumed=true;summary.remaining=0;}
   else if(attempt.host){
    if(chances.upgrade>0&&random()<chances.upgrade){portal.tier++;summary.upgraded=true;}
    syncItem(items,portal);
   }
  }else if(attempt.host&&!attempt.consumedOnEntry){lose(next,items,attempt.portalId);summary.remaining=next.portals[attempt.portalId]?.attempts||0;}
  host.StatPotential.addTakedowns(items,result.worthiness);
  next.active=null;next.receipts.result=result.id;
  if(!transact(next,items,main))throw Error('Unable to save Portal result. The attempt remains pending.');
  bridge.onReward?.(summary);return summary;
 }
 function discard(ids){
  if(blocked||setup||data.active||host.PortalParty?.active||host.PortalCombatView?.active||!Array.isArray(ids)||!ids.length||ids.length>500||new Set(ids).size!==ids.length||ids.some(id=>!data.portals[id]))return false;
  const next=clone(data),items=inventory();for(const id of ids){delete next.portals[id];removeItem(items,id);}return transact(next,items);
 }
 function abort(){if(!data?.active)return;finish({id:data.active.id,portal:data.active.portal||data.portals[data.active.portalId],won:false});}
 const el=id=>host.document.getElementById(id),text=(id,value)=>U.text(el(id),value);
 function message(value){statusMessage=String(value||'');text('portalStatus',statusMessage);}
 function quota(){return host.PortalParty?.active?host.PortalParty.quota:4;}
 function owned(){return bridge.cards?.()||[];}
 function variants(id){return bridge.variants?.(id)||[];}
 function wire(slot){const card=owned().find(c=>c.id===slot.cardId),variant=variants(slot.cardId).find(v=>v.key===slot.variantKey);if(!card||!variant)throw Error('Selected card variant is no longer owned.');return{cardId:card.id,level:bridge.describe(card,variant).level,statPotential:host.StatPotential.snapshot(card.id),mutationIds:variant.mutations.map(m=>m.id),copy:slot.copy||0,relic:host.RelicSystem.snapshotFor(card.id,variant.key,slot.copy||0),artifact:host.ArtifactSystem.snapshotFor(card.id),...(card.id==='gumball'?{mimicPool:host.PassiveSystem.ownedMimicPool()}: {})};}
 function cardsReady(){try{return bridge.selection?.().length===quota()&&bridge.selection().every(Boolean);}catch(_){return false;}}
 function getWires(){const slots=bridge.selection?.()||[];if(slots.length!==quota()||!slots.every(Boolean))throw Error('Fill all team slots first.');return slots.map(wire);}
 function resetSelection(){bridge.selector?.(quota(),true);renderPicker();}
 function renderPicker(){if(!setup||host.PortalCombatView?.active)return;bridge.selector?.(quota(),false,Boolean(host.PortalParty?.locked));ui.ready.disabled=!host.PortalParty?.canReady;text('portalReady',host.PortalParty?.locked?'✓ Ready / Waiting':'Lock In / Ready');}
 function refreshTiming(){
  if(!setup||!selectedPortal||host.PortalCombatView?.active)return;
  if(host.PortalParty?.active&&!host.PortalParty.isHost){text('portalAttempts',selectedPortal.attempts+' / 5 attempts · Host controls combat pace');return;}
  const ms=R.turnMs(),value=selectedPortal.attempts+' / 5 attempts · '+ms/1000+'s turns · Speed Battle Potion: 1s';
  text('portalAttempts',value);
  if(ui&&!ui.builder.hidden&&!host.PortalParty?.active)text('battleStartButton','Start Portal · '+ms/1000+'s turns');
 }
 function inspector(portal){
  selectedPortal=clone(portal);R.renderIcon(el('portalInspectorImage'),portal);text('portalTitle',R.definition(portal).name+' · '+R.tierName(portal.tier));text('portalModifiers',`Enemy Element: ${portal.element} · ${portal.category} player cards: +${portal.bonus}% HP/ATK · Enemy scaling x${R.MULTIPLIERS[portal.tier]}`);
  refreshTiming();
  text('portalRewards','Victory rewards depend on Tier and Solo / Party entry. Item quantity modifiers apply separately.');
  host.RewardPreview?.render(el('portalDropPreview'),host.RewardPreview.portal(portal,host.PortalParty?.active?'party':null),{note:'Choose Solo or Party to see the corresponding card chance. Guests receive half item quantity; MVP bonus applies in 4-player Party.'});
  ui.party.disabled=![4,5,'secret'].includes(portal.tier)||daily().hosted>=10;ui.party.title='Tier 4, Tier 5 or Secret; maximum 10 hosted starts/day (UTC).';ui.solo.disabled=false;
 }
 function open(id){if(!mount()||blocked||!bridge.canEnter?.()||!data.portals[id])return false;setup=true;selectedPortal=clone(data.portals[id]);bridge.onEnter?.();bridge.open?.('portalModal');inspector(selectedPortal);ui.room.hidden=true;ui.builder.hidden=true;ui.choices.hidden=false;host.PortalCombatView.syncAuto();message('Inspect modifiers, then choose Solo or Party.');return true;}
 function join(){if(!mount()||blocked||!bridge.canEnter?.())return false;setup=true;selectedPortal=null;bridge.onEnter?.();bridge.open?.('portalModal');text('portalTitle','Join Portal Party');const art=el('portalInspectorImage');if(art){art.hidden=true;art.removeAttribute('src');}text('portalModifiers','Host must provide a Tier 4, Tier 5 or Secret Portal.');text('portalAttempts','Guests do not consume their own Portal attempts.');text('portalRewards','Guests earn 50% item quantity; 4-player MVP earns x3 item quantity.');host.RewardPreview?.render(el('portalDropPreview'),[]);ui.choices.hidden=true;ui.builder.hidden=true;ui.room.hidden=false;host.PortalParty.reset();message('Enter a Portal Room ID to join friends.');return true;}
 function partyChanged(info){host.PortalCombatView.syncAuto();if(info.portal)inspector(info.portal);ui.choices.hidden=true;ui.room.hidden=false;ui.builder.hidden=!info.connected;ui.ready.hidden=false;ui.hostStart.hidden=!info.isHost;ui.hostStart.disabled=!info.canStart;ui.create.disabled=info.busy||info.hasPeer;ui.join.disabled=info.busy||info.hasPeer;ui.size.disabled=info.hasPeer;ui.code.disabled=info.hasPeer;text('portalRoomCode',info.room||'No room');text('portalMembers',info.members.map((p,i)=>`${p.name}: ${R.slots(info.size,i)} cards ${p.ready?'✓ Ready':''}`).join(' · '));renderPicker();if(info.message)message(info.message);}
 function solo(){if(!ui||!selectedPortal)return;host.RewardPreview?.render(el('portalDropPreview'),host.RewardPreview.portal(selectedPortal,'solo'));ui.choices.hidden=true;ui.room.hidden=true;ui.builder.hidden=false;ui.ready.hidden=true;resetSelection();message('Choose four unique owned cards, then Start Portal.');}
 // Exact tier comparison deliberately keeps Secret separate from numeric tiers.
 function sameTierPortal(tier,type=selectedPortal?.type){return Object.values(data?.portals||{}).find(p=>p.tier===tier&&p.type===type&&host.InventorySystem.quantity(p.id)>0)||null;}
 function returnMain(note='No Portal of the same Tier remains. Auto Continue stopped.'){
  host.PortalCombatView.stopAuto();host.PortalCombatView.release();host.PortalParty?.exit();
  const current=data.portals[selectedPortal?.id];
  ui.root.classList.remove('hidden');ui.root.hidden=false;ui.room.hidden=true;ui.builder.hidden=true;ui.choices.hidden=false;
  if(current)inspector(current);else {ui.solo.disabled=true;ui.party.disabled=true;}
  message(note);return false;
 }
 function nextForAuto(previous,summary){
  const current=data.portals[previous?.id],valid=Object.values(data.portals).filter(p=>host.InventorySystem.quantity(p.id)>0);
  if(host.PortalCombatView.autoUp)return R.advanceTarget(previous,current&&host.InventorySystem.quantity(current.id)>0?current:null,valid,summary);
  return sameTierPortal(previous?.tier,previous?.type);
 }
 function continueMatch(auto=false,summary){
  if(host.PortalParty?.active)return host.PortalParty.continueMatch(auto,summary);
  const previous=selectedPortal,up=auto&&host.PortalCombatView.autoUp;
  const current=auto?nextForAuto(previous,summary):data.portals[previous?.id];
  if(!current)return auto?returnMain(up?'Auto Go Up paused — no safe Portal with at least two attempts remains.':undefined):false;
  host.PortalCombatView.release();selectedPortal=clone(current);inspector(selectedPortal);return startSolo(auto&&!up);
 }
 function startSolo(consumeOnEntry=false){if(startingSolo||data?.active||host.PortalCombatView?.active)return false;startingSolo=true;const button=el('battleStartButton');if(button)button.disabled=true;try{if(!selectedPortal||!data.portals[selectedPortal.id])throw Error('Portal item unavailable.');const id='portal_run_'+U.token(10),players=getWires().map(w=>R.unit(w,data.playerId));begin(id,selectedPortal,false,true,consumeOnEntry);host.PortalCombatView.start({id,portal:selectedPortal,players,seed:R.integer(1,0xffffffff),party:false,weather:bridge.weather?.()||[]});return true;}catch(error){returnMain(error.message);return false;}finally{startingSolo=false;if(!host.PortalCombatView?.active&&setup)renderPicker();}}
 function exit(){if(!setup&&!host.PortalCombatView?.active)return;host.PortalParty?.exit();host.PortalCombatView?.release();if(data?.active){try{abort();}catch(error){message(error.message);return false;}}setup=false;selection=[];selectedPortal=null;el('portalModal')?.classList.add('hidden');bridge.onExit?.();return true;}
 function showSummary(summary){const lines=[summary.won?'PORTAL CLEARED':'PORTAL ATTEMPT LOST',`${summary.foodName||'Senzu Beans'} +${summary.beans}${summary.guest?' · Guest 50%':''}${summary.mvp?' · MVP x3':''}`,summary.card?(summary.cardLabel||'Broly')+' received!':'',summary.upgraded?'Portal upgraded to the next Tier.':'',summary.secretPortal?`${summary.secretPortal} Secret ${R.definition(summary.portalType).name} received!`:'',summary.consumed?(summary.consumedOnEntry?'Portal consumed for Auto Continue.':'Secret Portal consumed after victory.'):summary.won?'The Portal item is retained.':summary.remaining?`${summary.remaining} / 5 attempts remain.`:'Portal destroyed after 5 losses.'].filter(Boolean);text('portalCombatResult',lines.join('\n'));}
 // Commit an intentional touch once even if the selected slot changes layout.
 function bindTouch(root){
  let touch=null,last=null;
  root.addEventListener('pointerdown',event=>{if(event.pointerType!=='touch')return;const button=event.target.closest('button');touch=button&&!button.disabled?{button,id:event.pointerId,x:event.clientX,y:event.clientY}:null;},{passive:true});
  root.addEventListener('pointermove',event=>{if(touch&&event.pointerId===touch.id&&Math.hypot(event.clientX-touch.x,event.clientY-touch.y)>10)touch=null;},{passive:true});
  root.addEventListener('pointercancel',()=>{touch=null;},{passive:true});
  root.addEventListener('pointerup',event=>{const tap=touch;touch=null;if(!tap||event.pointerId!==tap.id||!tap.button.isConnected||tap.button.disabled||Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>10)return;event.preventDefault();last={button:tap.button,at:Date.now()};tap.button.click();});
  root.addEventListener('click',event=>{if(event.isTrusted&&last&&Date.now()-last.at<600&&event.target.closest('button')===last.button){event.preventDefault();event.stopImmediatePropagation();}},true);
 }
 function mount(){if(ui)return true;const ids={root:'portalModal',choices:'portalChoices',solo:'portalSolo',party:'portalParty',room:'portalRoom',size:'portalPartySize',code:'portalJoinCode',create:'portalCreateRoom',join:'portalJoinRoom',builder:'portalBuilder',ready:'portalReady',hostStart:'portalHostStart'};const next=Object.fromEntries(Object.entries(ids).map(([k,id])=>[k,el(id)]));if(Object.values(next).some(n=>!n))return false;ui=next;
  bindTouch(ui.root);ui.solo.addEventListener('click',solo);ui.party.addEventListener('click',()=>{ui.choices.hidden=true;ui.room.hidden=false;ui.builder.hidden=true;host.PortalParty.reset();message('Choose 2–4 players and create a Party room.');});
  ui.create.addEventListener('click',()=>host.PortalParty.create(selectedPortal,Number(ui.size.value)));ui.join.addEventListener('click',()=>host.PortalParty.join(ui.code.value));ui.ready.addEventListener('click',()=>{try{host.PortalParty.ready(getWires());}catch(error){message(error.message);}});ui.hostStart.addEventListener('click',()=>host.PortalParty.start());
  el('portalClose')?.addEventListener('click',exit);el('portalJoinStorage')?.addEventListener('click',join);return true;}
 host.PortalsSystem=Object.freeze({KEY,validSave,trialDropPreview,dropTimeTrial,begin,finish,abort,discard,open,join,exit,startSolo,continueMatch,partyChanged,showSummary,getWires,message,sameTierPortal,nextForAuto,returnMain,refreshTiming,
  configure:options=>{bridge=options||{};mount();},get(id){return data?.portals[id]?clone(data.portals[id]):null;},get playerId(){return data?.playerId;},get selected(){return selectedPortal?clone(selectedPortal):null;},get weather(){return bridge.weather?.()||[];},get active(){return setup;},get blocked(){return blocked;},get hostedToday(){return data?daily().hosted:0;},get attempt(){return data?.active?clone(data.active):null;},
  name:()=>bridge.displayName?.()||'Player',flush:()=>!blocked&&persist(),reset:()=>{data=fresh();blocked=false;host.PortalCombatView?.stopAuto();persist();}});
})(window);
