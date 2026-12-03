/* Winter economy: seasonal clock, configurable loot, and progression.
   All durable balances, receipts, and milestones live in Inventory. */
(function (host) {
  'use strict';
  const HOUR = 3600000, ZONE = 'Asia/Bangkok', CANE_MS = 1200;
  const formatter = new Intl.DateTimeFormat('en', {timeZone:ZONE, month:'numeric'});
  const CANDY = 'candy_cane', CAPSULE = 'winter_capsule';
  const ITEMS = Object.freeze([
    Object.freeze({id:CANDY, type:'currency', tier:'rare', name:'Candy Cane', icon:'✧', image:'assets/items/candycane.png', description:'Earn in Winter Wonderland or by defeating enemies during December. Spend at the Winter Shop.'}),
    Object.freeze({id:CAPSULE, type:'capsule', tier:'epic', name:'Winter Capsule', icon:'❆', image:'assets/items/wintercapsule.png', description:'An aurora-sealed capsule. Open from Storage; you can keep opening from the reveal screen.'})
  ]);
  // Starter assortment. Adjust prices, quantities, or weights here; no UI changes needed.
  const WINTER_SHOP_CATALOG = Object.freeze([
    {id:CAPSULE, quantity:1, price:120, feature:'Aurora Vault'},
    {id:'lucky_potion', quantity:1, price:30, feature:'Summoner Supplies'},
    {id:'speed_battle_potion', quantity:1, price:40, feature:'Arena Supplies'},
    {id:'stat_cube', quantity:1, price:100, feature:'Stat Potential'},
    {id:'perfect_stat_cube', quantity:1, price:160, feature:'Stat Potential'}
  ].map(Object.freeze));
  // Each capsule grants one weighted reward. kind:'card' supports card IDs and
  // normal mutations; existing item grants can use fixed or inclusive ranges.
  const WINTER_CAPSULE_POOL = Object.freeze([
    {kind:'item', id:'lucky_potion', weight:30, min:2, max:3},
    {kind:'item', id:'exp_potion', weight:25, min:2, max:3},
    {kind:'item', id:'speed_battle_potion', weight:20, min:1, max:2},
    {kind:'item', id:'gems', weight:12, min:3, max:6},
    {kind:'item', id:'stat_cube', weight:10, min:2, max:4},
    {kind:'item', id:'perfect_stat_cube', weight:3, min:1, max:2}
  ].map(Object.freeze));
  const ids = Object.freeze(['silent-night','avalanche-surfer','snowball-blitz','north-pole-rush','sleigh-drop']);
  const keys = ['earned','runs','silentClears','avalancheBest','blitzKills','krampusKills','orders','chimneyBest'];
  const MAX = Number.MAX_SAFE_INTEGER, minimum = (v, m=MAX) => Number.isFinite(Number(v)) ? Math.min(m, Math.max(0, Math.floor(Number(v)))) : 0;
  let bridge = {}, override = null;
  function hash(v) {
    let x = Math.trunc(v) >>> 0;
    x = Math.imul(x ^ x >>> 16, 0x7feb352d);
    x = Math.imul(x ^ x >>> 15, 0x846ca68b);
    return (x ^ x >>> 16) >>> 0;
  }
  function isOpen(ms=Date.now()) { return host.FORCE_CHRISTMAS_EVENT === true || formatter.format(ms) === '12'; }
  function featured(ms=Date.now()) {
    const hour = Math.floor(ms/HOUR), block=Math.floor(hour/ids.length), at=((hour%ids.length)+ids.length)%ids.length;
    // A deterministic random bag selects once per clock hour. No repeats
    // inside a bag, or across its edge; all five get airtime every five hours.
    function bag(i) {
      const list=[...ids];let seed=hash(i);
      for(let j=list.length-1;j>0;j--){seed=hash(seed+1);const k=seed%(j+1);[list[j],list[k]]=[list[k],list[j]];}
      return list;
    }
    const modes=bag(block);
    if(modes[0]===bag(block-1).at(-1))[modes[0],modes[1]]=[modes[1],modes[0]];
    return {id:override || modes[at], override:Boolean(override), hour, nextAt:(hour+1)*HOUR, open:isOpen(ms)};
  }
  function setMode(value) {
    if(value==null || value==='auto'){override=null;bridge.changed?.();return featured().id;}
    const key=typeof value==='number'?ids[value]:ids.find(id=>id===String(value).toLowerCase());
    if(!key)return false;
    override=key;bridge.changed?.();return key;
  }
  function normalize(value) {
    const out=Object.fromEntries(keys.map(k=>[k,minimum(value?.[k])]));
    out.completed=minimum(value?.completed,31); out.combatRemainder=minimum(value?.combatRemainder,CANE_MS*100-1);
    return out;
  }
  function validProgress(value) {
    return value==null || (typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([k,v])=>[...keys,'completed','combatRemainder'].includes(k)&&Number.isSafeInteger(v)&&v>=0&&v===normalize({[k]:v})[k]));
  }
  const popCount = mask => ids.reduce((n,_,i)=>n+((mask>>i)&1),0);
  function achievementSource(progress) {
    const p=normalize(progress);
    return {winterAll:popCount(p.completed),winterRuns:p.runs,winterStealth:p.silentClears,winterAvalanche:p.avalancheBest,
      winterBlitzKills:p.blitzKills,winterKrampus:p.krampusKills,winterOrders:p.orders,winterChimney:p.chimneyBest,winterCane:p.earned};
  }
  const bonus = () => Math.round((host.AchievementSystem?.getCandyBonus(bridge.receipts?.())||0)*100);
  const add = (data,key,value) => {data[key]=Math.min(MAX,data[key]+minimum(value));};
  function bankRun(run,receipt) {
    if(!run||!ids.includes(run.id)||bridge.canCredit?.()===false)return {ok:false,amount:0};
    const I=host.InventorySystem;
    const amount=minimum((Number(run.candy)||0)*(100+bonus())/100+1e-8);
    return I.transactWinter((wallet,stats)=>{
      if(amount>MAX-wallet[CANDY].quantity)return false;
      wallet[CANDY].quantity+=amount;add(stats,'earned',amount);
      if(run.completed){add(stats,'runs',1);stats.completed|=1<<ids.indexOf(run.id);}
      switch(run.id){
        case 'silent-night': add(stats,'silentClears',run.clears);break;
        case 'avalanche-surfer': stats.avalancheBest=Math.max(stats.avalancheBest,minimum(run.score));break;
        case 'snowball-blitz': add(stats,'blitzKills',run.kills);add(stats,'krampusKills',run.bosses);break;
        case 'north-pole-rush': add(stats,'orders',run.orders);break;
        case 'sleigh-drop': stats.chimneyBest=Math.max(stats.chimneyBest,minimum(run.combo));break;
      }
      return true;
    },{stream:'winter_arcade',id:receipt}) ? {ok:true,amount} : {ok:false,amount:0};
  }
  function purchase(id, qty=1) {
    const offer=WINTER_SHOP_CATALOG.find(o=>o.id===id), I=host.InventorySystem;
    if(!offer||![1,5].includes(qty)||bridge.canSpend?.()!==true||(!isOpen()&&!I.quantity(CANDY)))return false;
    return I.transactItems(items=>{
      if(!items[id]||items[CANDY].quantity<offer.price*qty||items[id].quantity>MAX-offer.quantity*qty)return false;
      items[CANDY].quantity-=offer.price*qty;items[id].quantity+=offer.quantity*qty;return true;
    });
  }
  function giveCandyCanes(value=1000) {
    const I=host.InventorySystem,n=minimum(value);
    // Test grants do not count toward Candy Cane Tycoon.
    if(!n||bridge.canSpend?.()!==true)return false;
    if(!I.grant(CANDY,n))return false;
    bridge.changed?.();return I.quantity(CANDY);
  }
  function pool() {
    const I=host.InventorySystem;
    return WINTER_CAPSULE_POOL.filter(r=>r.weight>0&&(
      r.kind==='card'?host.ALL_CARDS.some(c=>c.id===r.id):
      r.kind==='item'&&r.id!==CAPSULE&&r.id!==CANDY&&I?.getItem(r.id)&&Number.isSafeInteger(r.min)&&r.min>0&&Number.isSafeInteger(r.max)&&r.max>=r.min));
  }
  function capsuleRows(quantity, rollMutations, random=Math.random) {
    const list=pool(), total=list.reduce((n,r)=>n+r.weight,0);
    if(!total)return [];
    return Array.from({length:quantity},()=>{
      let mark=random()*total;const r=list.find(row=>(mark-=row.weight)<0)||list.at(-1);
      return r.kind==='card'?{kind:'card',id:r.id,mutationIds:rollMutations()}:{kind:'item',id:r.id,quantity:r.min+Math.floor(random()*(1+r.max-r.min))};
    });
  }
  function validCapsuleRow(row, validMutations) {
    // Receipts must survive changes to odds, quantities, and pool membership.
    if(row?.kind==='card')return host.ALL_CARDS.some(c=>c.id===row.id)&&validMutations(row.mutationIds);
    if(row?.kind!=='item'||[CANDY,CAPSULE].includes(row.id)||!Number.isSafeInteger(row.quantity)||row.quantity<1)return false;
    const item=host.InventorySystem.getItem(row.id);return Boolean(item&&!['artifact','relic','portal'].includes(item.type));
  }
  const drops=new WeakMap(), reported=new WeakSet();
  const canCombat = () => bridge.canCredit?.()!==false && !host.SandboxSystem?.active;
  function creditElapsed(ms) {
    if(!(ms>0)||!isOpen()||!canCombat())return {ok:true,amount:0};
    let amount=0;
    const ok=host.InventorySystem.transactWinter((items,stats)=>{
      const points=stats.combatRemainder+minimum(ms,MAX/200)*(100+bonus());
      amount=Math.floor(points/(CANE_MS*100));stats.combatRemainder=points%(CANE_MS*100);
      if(amount>MAX-items[CANDY].quantity)return false;
      items[CANDY].quantity+=amount;add(stats,'earned',amount);return true;
    });
    return {ok,amount:ok?amount:0};
  }
  const paceBattle=bs=>bs&&!bs.sandbox&&!bs.pvp&&!['sandbox','training'].includes(bs.mode);
  function startCombat(bs) {
    if(!paceBattle(bs))return;
    drops.set(bs,{activeMs:0,seen:new WeakSet(),count:0,first:true});
  }
  function advanceCombat(bs,ms) {
    const d=drops.get(bs);
    if(d&&isOpen()&&canCombat())d.activeMs+=minimum(ms,15000);
  }
  function defeat(bs,victim,source) {
    const d=drops.get(bs);
    if(!d||!isOpen()||!canCombat()||!bs.enemyTeam.includes(victim)||!bs.playerTeam.includes(source)||
       victim.isClone||victim.isSummoned||victim.isTemporaryAlly||victim.companionOwner||d.seen.has(victim))return 0;
    // Battle-entry kills may precede the first scheduled turn; award one
    // tick in that case, once per encounter (not once per simultaneous kill).
    const result=creditElapsed(d.activeMs || (d.first?CANE_MS:0));
    if(!result.ok)return 0;
    d.activeMs=0;d.first=false;d.seen.add(victim);d.count+=result.amount;return result.amount;
  }
  function settleCombat(battle, elapsedSeconds, kills, receipt=null) {
    if(!battle||reported.has(battle)||!isOpen()||!canCombat()||!(elapsedSeconds>0)||!(kills>0))return 0;
    // Spatial modes call this only for a played, completed fight; simulations
    // and network-only previews never invoke it.
    let amount=0;
    const ok=host.InventorySystem.transactWinter((items,stats)=>{
      const pts=stats.combatRemainder+Math.max(CANE_MS,minimum(elapsedSeconds*1000,MAX/200))*(100+bonus());
      amount=Math.floor(pts/(CANE_MS*100));stats.combatRemainder=pts%(CANE_MS*100);
      if(amount>MAX-items[CANDY].quantity)return false;
      items[CANDY].quantity+=amount;add(stats,'earned',amount);return true;
    },receipt);
    if(ok)reported.add(battle);
    return ok?amount:0;
  }
  host.ChristmasEvent=Object.freeze({CANDY,CAPSULE,ITEMS,WINTER_SHOP_CATALOG,WINTER_CAPSULE_POOL,ids,isOpen,featured,setMode,normalize,validProgress,achievementSource,
    bankRun,purchase,pool,capsuleRows,validCapsuleRow,startCombat,advanceCombat,defeat,settleCombat,combatTotal:bs=>drops.get(bs)?.count||0,
    balance:()=>host.InventorySystem.quantity(CANDY), configure(options){bridge=options||{};}});
  host.setChristmasMinigame=setMode;
  host.giveCandyCanes=giveCandyCanes;
})(window);
