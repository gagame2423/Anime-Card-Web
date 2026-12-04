/* The account and item slots share one atomic browser record. Other modes keep
   their original keys. Read access exposes decoded JSON to legacy transactions. */
(function(host){
 'use strict';
 const MAIN='anime_card_rng_save_v1', ITEMS='anime_card_rng_items_v1', KEY='anime_card_rng_local_data_v2';
 const TAB=KEY+'_tab', LEGACY='animeCardRngSave_v1', CACHE='anime_card_rng_ac_elo_cache_v1';
 const slot=Object.freeze({[MAIN]:'main',[ITEMS]:'items'});
 const largeStores=new Set([LEGACY,'anime_card_rng_cloud_restore_v1','anime_card_rng_food_v1','anime_card_rng_evolution_v1',
  'anime_card_rng_equipment_v1','anime_card_rng_portals_v1','anime_card_rng_shop_bulk_v1','anime_card_rng_infinity_weekly_v1',
  'anime_card_rng_autochess_v1','anime_card_rng_ac_pending_results_v1','anime_card_rng_sailing_sea_v1']);
 const C=host.CloudSaveCodec, nonce=Math.random().toString(36).slice(2);
 let sequence=0,cached=null,old=null,buffer=null,restored=false,emergencyAt=-Infinity;
 const decoded=new Map();
 const json=value=>typeof value==='string'?value:JSON.stringify(value);
 function unpack(raw){
  if(raw==null)return null;
  if(decoded.has(raw))return decoded.get(raw);
  const value=C.unpackLocal(raw);
  if(decoded.size>=4)decoded.delete(decoded.keys().next().value);
  decoded.set(raw,value);return value;
 }
 function valid(record){return record?.v===1&&typeof record.id==='string'&&['main','items'].every(k=>record[k]===null||typeof record[k]==='string');}
 function readDevice(key){return host.localStorage.getItem(key);}
 function disk(){
  let raw,main=null,items=null;
  try{raw=readDevice(KEY);if(raw===null){main=readDevice(MAIN);items=readDevice(ITEMS);}}catch(_){return {id:'unavailable',v:1,main:null,items:null};}
  if(raw!==null){
   if(cached?.raw===raw)return cached.record;
   const record=JSON.parse(raw);
   if(!valid(record))throw Error('Local account data could not be read.');
   cached={raw,record};return record;
  }
  // Comparing the old values when falling back to session storage prevents a
  // recovered tab from replaying older progress over somebody else's save.
  if(old?.main===main&&old?.items===items)return old;
  let h=2166136261;
  for(const s of [main,items]){for(let i=0;i<(s?.length||0);i++)h=Math.imul(h^s.charCodeAt(i),16777619);h=Math.imul(h^31,16777619);}
  old={v:1,id:'legacy:'+h.toString(36),main,items};return old;
 }
 function current(base=disk()){
  if(!restored){
   restored=true;
   try{
    const tab=JSON.parse(host.sessionStorage.getItem(TAB)||'null');
    if(tab?.base===base.id&&valid(tab.record))buffer={...tab,mode:'tab'};
    else if(tab)host.sessionStorage.removeItem(TAB);
   }catch(_){}
  }
  if(buffer&&buffer.base!==base.id)buffer=null;
  return buffer?.record||base;
 }
 function isQuota(error){return error?.name==='QuotaExceededError'||error?.name==='NS_ERROR_DOM_QUOTA_REACHED'||error?.code===22||error?.code===1014;}
 function compressAtRest(key){
  try{
   const raw=readDevice(key);if(!raw||C.isLocalPacked(raw)||raw.length<4096)return;
   const packed=C.packLocal(raw);
   if(packed.length<raw.length)host.localStorage.setItem(key,packed);
  }catch(_){}
 }
 function cleanup(emergency=false){
  // Evict only confirmed, regenerable data. Never delete a live voyage, an
  // unpaid match, a pending receipt, or an unrelated key from this origin.
  try{
   const raw=readDevice(CACHE);
   if(raw&&(emergency||raw.length>180000||!(JSON.parse(raw)?.at>Date.now()-86400000)))host.localStorage.removeItem(CACHE);
  }catch(_){try{host.localStorage.removeItem(CACHE);}catch(_){}}
  for(const key of [MAIN,ITEMS,...largeStores])compressAtRest(key);
 }
 function setDevice(key,value){
  const put=()=>value===null?host.localStorage.removeItem(key):host.localStorage.setItem(key,value);
  try{put();}catch(error){
   if(!isQuota(error)||Date.now()-emergencyAt<4000)throw error;
   emergencyAt=Date.now();cleanup(true);put();
  }
 }
 function read(key){
  if(Object.hasOwn(slot,key))return unpack(current()[slot[key]]);
  const raw=readDevice(key);return largeStores.has(key)?unpack(raw):raw;
 }
 function commit(changes, recover=false){
  const base=disk(),before=current(base),record={...before,id:nonce+':'+(++sequence)};
  if(base===old&&before===base)for(const k of Object.values(slot))if(record[k]!==null)record[k]=C.packLocal(record[k]);
  for(const [key,value] of Object.entries(changes)){
   if(!Object.hasOwn(slot,key))throw Error('Unknown local account slot.');
   record[slot[key]]=value===null?null:C.packLocal(json(value));
  }
  const raw=JSON.stringify(record);
  try{
   if(base.id!==before.id||base===old||Object.keys(slot).some(key=>before[slot[key]]!==record[slot[key]])){
    // Refuse to create a second full copy before the old keys have been
    // replaced with their lossless compressed forms.
    if(base===old){compressAtRest(MAIN);compressAtRest(ITEMS);}
    setDevice(KEY,raw);
    cached={raw,record};old=null;
    for(const key of [MAIN,ITEMS])try{host.localStorage.removeItem(key);}catch(_){}
   }
   buffer=null;try{host.sessionStorage.removeItem(TAB);}catch(_){}
   return 'device';
  }catch(error){
   // This also covers browsers that permit session storage but deny writes
   // to persistent storage. The entire opening survives a reload of this tab.
   const tab={base:disk().id,record};
   try{host.sessionStorage.setItem(TAB,JSON.stringify(tab));buffer={...tab,mode:'tab'};return 'tab';}catch(_){}
   // Only a PREVIOUSLY paid legacy opening may settle in RAM. Its original
   // disk receipt remains intact if both storage APIs deny writes.
   if(recover){buffer={...tab,mode:'memory'};return 'memory';}
   throw error;
  }
 }
 function write(key,value){
  if(Object.hasOwn(slot,key))return commit({[key]:value});
  const raw=value===null?null:largeStores.has(key)?C.packLocal(json(value)):json(value);
  if(readDevice(key)!==raw)setDevice(key,raw);return 'device';
 }
 function restore(records){
  const account={};
  for(const [key,value] of Object.entries(records)){
   if(Object.hasOwn(slot,key))account[key]=value;else write(key,value);
  }
  if(Object.keys(account).length)commit(account);
 }
 // Drop the obsolete secondary save only after a successful migration or
 // a verified equivalent primary; a different old legacy save stays readable.
 function retireLegacy(){try{host.localStorage.removeItem(LEGACY);}catch(_){}}
 cleanup();
 host.LocalSaveSystem=Object.freeze({MAIN,ITEMS,KEY,read,write,commit,restore,retireLegacy,get durability(){current();return buffer?.mode||'device';}});
})(window);
