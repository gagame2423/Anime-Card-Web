/* Treasure, Instant Packs and Winter Capsules share one atomic commit.
   A legacy paid opening can be replayed from its original receipt. */
(function(host){
 'use strict';
 const PACK_ART='assets/items/instantpack.png',CHEST='treasure_chest';
 const PACKS=Object.freeze([5,10,25].map(size=>Object.freeze({id:'instant_pack_'+size,name:'Instant Pack x'+size,quantity:size,type:'pack',tier:size===25?'legendary':size===10?'epic':'rare',icon:'✦',image:PACK_ART,description:'Use for '+size+' standard rolls at your current Luck and Weather, with normal Mutations.'})));
 const Winter=host.ChristmasEvent;
 const byPack=new Map(PACKS.map(x=>[x.id,x])),cards=new Map((host.ALL_CARDS||[]).map(x=>[x.id,x]));
 // Integer tickets retain the exact relative weights. Each slot draws once.
 const TABLE=Object.freeze([
  ['card','figarland-garling',10],['card','gold-roger',15],['card','charlotte-linlin',25],['card','rock-xebec',30],
  ['item','bisento',50],['artifact','genkotsu_meteor',100],['card','shiki',1000],
  ['item','instant_pack_25',5000],['item','instant_pack_10',25000],['item','instant_pack_5',50000],
  ['item','stat_cube',60000,3,10],['item','perfect_stat_cube',45000,2,5]
 ].map(([kind,id,weight,min=1,max=1])=>Object.freeze({kind,id,weight,min,max})));
 const TOTAL=TABLE.reduce((sum,r)=>sum+r.weight,0),maxPicks=5;
 const sample=random=>Math.max(0,Math.min(1-Number.EPSILON,Number(random())||0));
 const byLootKey=new Map(TABLE.map(r=>[r.kind+':'+r.id,r]));
 const pack=id=>byPack.get(id)||null;
 const percent=row=>Number((row.weight/TOTAL*100).toFixed(5));
 const isItem=id=>byLootKey.has('item:'+id);
 const validIds=ids=>Array.isArray(ids)&&ids.length<=2&&new Set(ids).size===ids.length&&Array.from(ids).every(x=>typeof x==='string'&&Object.hasOwn(host.MUTATION_BY_ID||{},x));
 let bridge={},busy=false;
 function pickSlot(random=Math.random){
  let m=Math.floor(sample(random)*TOTAL);
  for(const row of TABLE){if(m<row.weight)return row;m-=row.weight;}
  return TABLE.at(-1);
 }
 function rawPlan(source,count=1,random=Math.random){
  const startedAt=Date.now(),weatherIds=bridge.weather?.()||[],rows=[];
  if(source===Winter.CAPSULE)rows.push(...Winter.capsuleRows(count,bridge.mutations,random));
  else if(source===CHEST){
   for(let i=0;i<maxPicks;i++){
    const r=pickSlot(random);
    if(r.kind==='card')rows.push({kind:'card',id:r.id,mutationIds:bridge.mutations()});
    else if(r.kind==='artifact')rows.push({kind:'artifact',id:'artifact_'+host.OnlineUtils.token(),roll:host.ArtifactSystem.roll(r.id,random)});
    else rows.push({kind:'item',id:r.id,quantity:r.min===r.max?r.min:r.min+Math.floor(sample(random)*(r.max-r.min+1))});
   }
  }else{
   const p=pack(source);if(!p)throw Error('Unknown Instant Pack.');
   for(let i=0;i<p.quantity;i++){
    const result=bridge.roll();
    rows.push(result.card?{kind:'card',id:result.card.id,mutationIds:bridge.mutations()}:{kind:'miss'});
   }
  }
  return {id:host.OnlineUtils.token(),source,rows,startedAt,weatherIds};
 }
 function validPlan(plan){
  if(!plan||!/^[a-f0-9]{32}$/.test(plan.id)||!Number.isSafeInteger(plan.startedAt)||plan.startedAt<0||!Array.isArray(plan.weatherIds)||plan.weatherIds.length>40||
   !Array.from(plan.weatherIds).every(id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,50}$/.test(id))||!Array.isArray(plan.rows))return false;
  if(plan.source===Winter.CAPSULE)return [1,5].includes(plan.rows.length)&&Array.from(plan.rows).every(r=>Winter.validCapsuleRow(r,validIds));
  const chest=plan.source===CHEST,count=chest?maxPicks:pack(plan.source)?.quantity;
  if(plan.rows.length!==count)return false;
  const unique=new Set();
  return Array.from(plan.rows).every(r=>{
   if(r?.kind==='card')return cards.has(r.id)&&validIds(r.mutationIds)&&(chest?byLootKey.has('card:'+r.id):!cards.get(r.id).treasureOnly&&!cards.get(r.id).evolutionOnly);
   if(!chest)return r?.kind==='miss';
   if(r?.kind==='artifact'){
    if(!/^artifact_[a-f0-9]{32}$/.test(r.id)||unique.has(r.id)||!host.ArtifactSystem.validRoll(r.roll)||!byLootKey.has('artifact:'+r.roll.kind))return false;
    unique.add(r.id);return true;
   }
   const pool=r?.kind==='item'&&byLootKey.get('item:'+r.id);
   return Boolean(pool&&Number.isInteger(r.quantity)&&r.quantity>=pool.min&&r.quantity<=pool.max);
  });
 }
 function settle(plan,paid){
  if(!validPlan(plan))return {ok:false,message:paid?'This previous opening needs a compatible game version. Its original data was kept.':'This loot pool could not be read. No item was used.'};
  const S=host.LocalSaveSystem,I=host.InventorySystem;
  const items=I.draftGodValley(plan,paid),cards=bridge.prepareCards?.(plan);
  if(!items||!cards)return {ok:false,message:'Reward storage is full. No new item was used.'};
  let durability;
  try{durability=S.commit({[S.MAIN]:cards.record,[I.KEY]:I.localRecord(items)},paid);}
  catch(_){return {ok:false,message:'This browser could not save the opening. No item was used.'};}
  I.commitGodValley(items);
  try{cards.apply();}catch(error){host.console.warn('Opening delivered; a bonus display could not update.',error);}
  host.CloudSaveSystem?.markDirty();
  try{bridge.changed?.();}catch(error){host.console.warn('Opening delivered; display refresh failed.',error);}
  const message=durability==='tab'?'Rewards are in Storage and saved in this tab. Keep it open until device saving is available.':
    durability==='memory'?'Previous rewards are available for this visit. The original opening is kept until device saving is available.':'';
  return {ok:true,plan,durability,message};
 }
 function recover(){
  const pending=host.InventorySystem.pendingGodValley();
  if(!pending)return {ok:true,plan:null};
  try{return settle(pending,true);}
  catch(_){return {ok:false,message:'A previous opening could not be read. Its original data was kept.'};}
 }
 function hasPending(source){return host.InventorySystem.pendingGodValley()?.source===source;}
 function open(source,count=1){
  if(busy)return {ok:false,message:'An opening is already in progress.'};
  busy=true;
  try{
   const pending=host.InventorySystem.pendingGodValley();
   // Recover an already paid opening without spending again. The UI can
   // present that result only when the requested container matches it.
   if(pending){
    const result=settle(pending,true);
    if(!result.ok||pending.source===source)return result;
    return {ok:false,message:'Previous rewards recovered. Press Open again to use this item.'};
   }
   if(bridge.canOpen?.()!==true)return {ok:false,message:'Finish the current activity before opening loot.'};
   const cost=source===Winter.CAPSULE?count:1;
   if(![1,5].includes(cost)||host.InventorySystem.quantity(source)<cost)return {ok:false,message:'Not enough items for this opening.'};
   if(bridge.prepare?.()===false)return {ok:false,message:'Unable to save progress. No item was used.'};
   const plan=rawPlan(source,cost);
   return settle(plan,false);
  }catch(error){host.console.warn('Opening could not be completed.',error);return {ok:false,message:'Unable to open this item. Check Storage and try again.'};}
  finally{busy=false;}
 }
 function display(slot){
  if(slot.kind==='card'){
   const card=cards.get(slot.id);if(!card)return null;
   const mutations=slot.mutationIds.map(id=>host.MUTATION_BY_ID[id]).filter(Boolean);
   return {kind:'card',id:card.id,title:card.name,subtitle:card.rarity,rarity:card.rarity,chance:card.chance,image:host.CardSkinSystem?.art(card)||card.image,mutations,quantity:1};
  }
  if(slot.kind==='artifact'){
   const d=host.ArtifactSystem.defOf(slot.roll);
   return {kind:'artifact',id:slot.id,title:d.name,image:d.image,grade:slot.roll.grade,description:host.ArtifactSystem.describe(slot.roll),subtitle:d.target,quantity:1};
  }
  if(slot.kind==='item'){
   const item=host.InventorySystem.getItem(slot.id);
   return item?{kind:'item',id:item.id,title:item.name,image:item.image,subtitle:item.id==='bisento'?'Evolution Material':item.type==='pack'?'Instant Pack':item.type==='capsule'?'Capsule':item.type==='potion'?'Potion':item.type==='currency'?'Currency':'Material',quantity:slot.quantity}:null;
  }
  return {kind:'miss',title:'No Card',subtitle:'Standard roll missed',quantity:1};
 }
 host.GodValleyRewards=Object.freeze({CHEST,PACK_ART,PACKS,TABLE,TOTAL,pack,percent,isItem,pickSlot,validPlan,hasPending,recover,open,display,
  configure(options){bridge=options||{};}});
})(window);
