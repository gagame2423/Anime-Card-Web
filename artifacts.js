/* Account Artifact definitions, unique inventory instances and species slots.
   Combat receives only a validated snapshot: equipping never mutates a fight. */
(function(host){
 'use strict';
 const METEOR=Object.freeze({kind:'genkotsu_meteor',name:'Genkotsu Meteor',cardId:'prime-garp',target:'Prime Garp',image:'assets/artifact/genkotsumeteor.png',icon:'☄'});
 const DEFS=Object.freeze({[METEOR.kind]:METEOR});
 const idPattern=/^artifact_[a-f0-9]{32}$/;
 const int=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
 const sample=random=>Math.max(0,Math.min(1-Number.EPSILON,Number(random())||0));
 const pick=(random,min,max)=>min+Math.floor(sample(random)*(max-min+1));
 const defOf=value=>DEFS[value?.metadata?.artifact?.kind||value?.kind]||null;
 const ordinal=n=>n+((n%100>=11&&n%100<=13)?'th':({1:'st',2:'nd',3:'rd'})[n%10]||'th');
 let bridge={},revision=-1,bound=new Map(),items=[];
 function grade(roll){
  // Lower cadence is better. These cutoffs mirror the 1–30 quality scale:
  // D to 12.5, C to 21.2, B to 27.0, A above. All three stats contribute.
  const score=1+29*((roll.atkBonus-50)/50+(roll.critChance-30)/20+(12-roll.nthAttack)/5)/3;
  return score>=27.1?'A':score>=21.3?'B':score>=12.6?'C':'D';
 }
 function validRoll(r){
  return Boolean(r&&Object.hasOwn(DEFS,r.kind)&&int(r.atkBonus,50,100)&&int(r.critChance,30,50)&&int(r.nthAttack,7,12)&&grade(r)===r.grade);
 }
 function roll(kind=METEOR.kind,random=Math.random){
  if(!Object.hasOwn(DEFS,kind))throw Error('Unknown Artifact.');
  const r={kind,atkBonus:pick(random,50,100),critChance:pick(random,30,50),nthAttack:pick(random,7,12)};
  return {...r,grade:grade(r)};
 }
 function describe(r){
  if(!validRoll(r))return '';
  return 'Entry · +'+r.atkBonus+'% ATK and +'+r.critChance+'% Crit Chance for 5 turns.\n'
    + 'Galaxy Impact · Triggers every '+ordinal(r.nthAttack)+' attack. Stuns for 3 turns and disables passives for 5 turns.\n'
    + 'Pirate Buster · +50% damage against Pirate targets.';
 }
 function createItem(id,r,binding=null){
  if(!idPattern.test(id)||!validRoll(r))throw Error('Invalid Artifact.');
  const d=defOf(r);
  if(binding!==null&&binding?.cardId!==d.cardId)throw Error('Invalid Artifact slot.');
  return {id,name:d.name,type:'artifact',icon:d.icon,image:d.image,description:describe(r),quantity:1,metadata:{artifact:{kind:r.kind,atkBonus:r.atkBonus,critChance:r.critChance,nthAttack:r.nthAttack,grade:r.grade},binding:binding?{cardId:d.cardId}:null}};
 }
 function validItem(item,key=item?.id){
  const artifact=item?.type==='artifact'||typeof key==='string'&&key.startsWith('artifact_');
  if(!artifact)return true;
  return Boolean(item?.type==='artifact'&&item.id===key&&idPattern.test(key)&&item.quantity===1&&validRoll(item.metadata?.artifact)&&
   !Object.hasOwn(item,'tier')&&!Object.hasOwn(item.metadata.artifact,'rarity')&&
   (item.metadata.binding===null||item.metadata.binding?.cardId===defOf(item).cardId));
 }
 function validItems(record){
  const seen=new Set(),pairs=Array.isArray(record)?record.map(item=>[item?.id,item]):Object.entries(record||{});
  for(const [id,item] of pairs){
   if(!validItem(item,id))return false;
   if(item?.type!=='artifact'||!item.metadata.binding)continue;
   const key=item.metadata.binding.cardId;if(seen.has(key))return false;seen.add(key);
  }return true;
 }
 function compact(item){return {id:item.id,type:'artifact',quantity:1,metadata:item.metadata};}
 function hydrate(id,item){return validItem(item,id)&&item?.type==='artifact'?createItem(id,item.metadata.artifact,item.metadata.binding):null;}
 function compatible(card,value){return Boolean(defOf(value)?.cardId&&defOf(value).cardId===(card?.card?.id||card?.id||card));}
 function rebuild(){
  const I=host.InventorySystem;if(!I||revision===I.revision)return;
  revision=I.revision;items=I.list().filter(i=>i.type==='artifact'&&validItem(i));bound=new Map();
  for(const i of items)if(i.metadata.binding)bound.set(i.metadata.binding.cardId,i);
 }
 function list(){rebuild();return [...items];}
 function get(id){const i=host.InventorySystem?.getItem(id);return i?.type==='artifact'&&validItem(i)?i:null;}
 function equipped(cardId){rebuild();return bridge.owned?.(cardId)?bound.get(cardId)||null:null;}
 function snapshotFor(cardId){const i=equipped(cardId);return i?{...i.metadata.artifact}:null;}
 function bind(id,cardId){
  const item=get(id);
  if(!item||bridge.canAct?.()!==true||cardId!==null&&(!bridge.owned?.(cardId)||!compatible(cardId,item)))return false;
  const changed=host.InventorySystem.transactItems(draft=>{
   if(!draft[id]||!validItem(draft[id]))return false;
   for(const value of Object.values(draft))if(value.type==='artifact'&&cardId&&value.metadata.binding?.cardId===cardId)value.metadata.binding=null;
   draft[id].metadata.binding=cardId?{cardId}:null;return true;
  });
  if(changed){bridge.onChange?.();host.GameAudio?.play('card_equip','main');}
  return changed;
 }
 function ownershipChanged(){
  rebuild();const stale=[...bound.values()].filter(i=>bridge.owned?.(i.metadata.binding.cardId)===false);
  if(stale.length)host.InventorySystem.transactItems(draft=>{for(const i of stale)if(draft[i.id]?.metadata.binding&&!bridge.owned(i.metadata.binding.cardId))draft[i.id].metadata.binding=null;return true;});
 }
 function applyToUnit(unit,r){if(validRoll(r)&&compatible(unit,r))unit.artifact={...r};return unit;}
 function attachTeam(team){for(const unit of team||[])applyToUnit(unit,snapshotFor(unit.card?.id));return team;}
 function details(unit,remaining=0){
  const r=unit?.artifact,d=defOf(r);if(!validRoll(r)||!compatible(unit,r))return null;
  return {type:'artifact',name:d.name,image:d.image,grade:r.grade,description:describe(r)+'\nCompatible unit · '+d.target+(remaining>0?'\nEntry boost · '+remaining+' turns remaining.':'')};
 }
 function grant(rand=Math.random){
  if(bridge.canAct?.()!==true)return false;
  const item=createItem('artifact_'+host.OnlineUtils.token(),roll(METEOR.kind,rand));
  if(!host.InventorySystem.transactItems(draft=>{if(Object.hasOwn(draft,item.id))return false;draft[item.id]=item;return true;}))return false;
  bridge.onChange?.();return item;
 }
 host.ArtifactSystem=Object.freeze({METEOR,DEFS,defOf,ordinal,grade,roll,validRoll,validItem,validItems,compact,hydrate,createItem,describe,details,compatible,list,get,equipped,snapshotFor,bind,applyToUnit,attachTeam,ownershipChanged,grant,
  configure(options){bridge=options||{};revision=-1;ownershipChanged();}});
})(window);
