/* General-purpose item storage. Compatible with file:// and legacy potion saves. */
(function (host) {
  'use strict';
  const KEY = 'anime_card_rng_items_v1', Potential=host.StatPotential,S=host.LocalSaveSystem;
  // Two quest effects per period can overlap when claimed across a reset boundary.
  // Achievements (1 + .45 + .90 + .06 Spooky + .20 Winter), quests (2*.10 + 2*.25), one equipped Cursed Finger (.66).
  const MAX_KNOWN_DROP_MULTIPLIER = 3.97 * 12 + 1e-8; // Nami x2, Hakari x2, Aqua x1.5, final-blow Osiris x2.
  const DURATION_MS = 600000;
  const SUPER_DURATION_MS = 300000;
  const SUPER_BASE = Object.freeze({super_luck_potion:'lucky_potion',super_rich_potion:'rich_potion',super_exp_potion:'exp_potion',super_speed_potion:'speed_potion'});
  const SUPER_FOR = Object.freeze(Object.fromEntries(Object.entries(SUPER_BASE).map(([a,b])=>[b,a])));
  const POTIONS = Object.freeze(Object.fromEntries(Object.entries({
    lucky_potion: { name: 'Lucky Potion', icon: '🍀', description: '+25% Luck for 10 minutes', stat: 'luck', bonus: .25 },
    speed_potion: { name: 'Speed Potion', icon: '⚡', description: '+10% Roll Speed for 10 minutes', stat: 'speed', bonus: .10 },
    rich_potion: { name: 'Rich Potion', icon: '💵', description: '+25% VNĐ earned for 10 minutes', stat: 'rich', bonus: .25 },
    exp_potion: { name: 'EXP Potion', icon: '✨', description: '+25% EXP earned for 10 minutes', stat: 'exp', bonus: .25 },
    super_luck_potion: { name:'Super Luck Potion',icon:'🍀',description:'+50% Luck for 5 minutes; pauses regular Lucky Potion.',stat:'luck',bonus:.50,tier:'epic',source:'craft' },
    super_rich_potion: { name:'Super Rich Potion',icon:'💎',description:'+50% VNĐ for 5 minutes; pauses regular Rich Potion.',stat:'rich',bonus:.50,tier:'epic',source:'craft' },
    super_exp_potion: { name:'Super EXP Potion',icon:'🌟',description:'+50% EXP for 5 minutes; pauses regular EXP Potion.',stat:'exp',bonus:.50,tier:'epic',source:'craft' },
    super_speed_potion: { name:'Super Speed Potion',icon:'🌪',description:'+15% Roll Speed for 5 minutes; pauses regular Speed Potion.',stat:'speed',bonus:.15,tier:'epic',source:'craft' },
    speed_battle_potion: { name: 'Speed Battle Potion', icon: '⏱️', description: '1-second combat turns for 10 minutes. Normal / Material Time Trial: 1s turns and a 90s limit while active. Portal: 1s turns (Party pace follows the Host). EXP Time Trial and Spooky Hunt keep their own speed rules. Tower / Time Trial / Raid shops only.', stat: 'battleSpeed', bonus: 0, tier: 'epic', source: 'shop' }
  }).map(([id, item]) => [id, Object.freeze({ id, type: 'potion', tier: 'rare', ...item })])));
  // Preserve the original four-potion battle pool; exclusive items never enter it.
  const POTION_BY_STAT = new Map(Object.entries(POTIONS).filter(([id])=>!SUPER_BASE[id]).map(([id,potion])=>[potion.stat,id]));
  const BATTLE_DROP_IDS = Object.freeze(['lucky_potion', 'speed_potion', 'rich_potion', 'exp_potion']);
  const TREASURE_CHEST=Object.freeze({
    id:'treasure_chest',name:'Treasure Chest',type:'chest',tier:'legendary',icon:'✦',
    image:'assets/items/treasurechest.png',
    description:'Ancient pirate chest overflowing with hidden riches from the Grand Line.'
  });
  const cubeEntries=Object.values(Potential?.CUBES||{}).map(cube=>[cube.id,cube]);
  const packEntries=host.GodValleyRewards.PACKS.map(pack=>[pack.id,pack]);
  const definitions = new Map([...Object.entries(POTIONS),[TREASURE_CHEST.id,TREASURE_CHEST],...cubeEntries,...packEntries]);
  const Winter=host.ChristmasEvent;
  for(const item of Winter.ITEMS)definitions.set(item.id,item);
  const catalogIds = new Set(definitions.keys());
  const hasOwn = (object, id) => Object.prototype.hasOwnProperty.call(object, id);
  // Retired IDs must not reappear through generic items or older imports.
  const isRetired = id => typeof id === 'string' && id.toLowerCase() === 'vnd_potion';
  const safeId = id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id) && !isRetired(id);
  function sanitizeSave(saved) {
    if (!saved || typeof saved !== 'object') return saved;
    const items = Array.isArray(saved.items)
      ? saved.items.filter(item => !isRetired(item?.id))
      : Object.fromEntries(Object.entries(saved.items || {}).filter(([id, item]) => !isRetired(id) && !isRetired(item?.id)));
    const buffs = Object.fromEntries(Object.entries(saved.buffs || {}).filter(([id]) => !isRetired(id)));
    return host.CloudSaveCodec.compactInventory({ ...saved, items, buffs });
  }
  const countOf = n => Number.isFinite(Number(n)) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(Number(n)))) : 0;
  let bridge = {};
  function getDropMultiplier(battle = null) {
    const value = Number(bridge.getDropMultiplier?.());
    const base=Number.isFinite(value)?Math.max(1,value):1;
    return Math.min(MAX_KNOWN_DROP_MULTIPLIER,base*(battle?host.PassiveSystem?.rewardMultiplier(battle)||1:1));
  }
  function scaleDrop(amount, random = Math.random, battle = null) {
    const exact = Number(Math.min(Number.MAX_SAFE_INTEGER, countOf(amount) * getDropMultiplier(battle)).toFixed(8));
    const whole = Math.floor(exact), fraction = Number((exact - whole).toFixed(8));
    // Stochastic rounding preserves small bonuses for a base drop of 1.
    // No extra RNG call at x1 or when the scaled amount is already integral.
    return whole + (fraction > 0 && Math.max(0, Math.min(1, Number(random()) || 0)) < fraction ? 1 : 0);
  }
  function normalizeItem(id, raw = {}) {
    const entry = raw && typeof raw === 'object' ? raw : {}, base = definitions.get(id) || {};
    return { id, name: String(base.name ?? entry.name ?? id), description: String(base.description ?? entry.description ?? ''),
      type: String(base.type ?? entry.type ?? 'material').trim().toLowerCase() || 'material',
      icon: String(base.icon ?? entry.icon ?? '📦'), image: String(({gems:'assets/items/gem.png',rift_shard:'assets/items/rshard.png'})[id] ?? base.image ?? entry.image ?? ''),
      tier: String(base.tier ?? entry.tier ?? 'common').trim().toLowerCase(),
      quantity: countOf(typeof raw === 'number' || typeof raw === 'string' ? raw : entry.quantity ?? entry.count),
      metadata: entry.metadata && typeof entry.metadata === 'object' ? entry.metadata : {} };
  }
  const VISUAL_FIELDS=['name','description','type','icon','image','tier'];
  const CATALOG_FIELDS=new Set(['id','quantity','metadata',...VISUAL_FIELDS]);
  function relicVisual(id,row) {
    if(row?.type!=='relic'||row.id!==id||!host.RelicSystem?.validItem(row))return null;
    const {relic,binding}=row.metadata,display=host.RelicSystem.createItem(id,relic);
    display.description=host.RelicSystem.describe(relic,binding);
    return display;
  }
  function compactForCloud(saved,keepIds=[]) {
    const record=sanitizeSave(saved);
    if(!record?.items||Array.isArray(record.items))return record;
    const items=[],keep=new Set(keepIds);
    for(const [id,row] of Object.entries(record.items)){
      if(row?.type==='artifact'&&host.ArtifactSystem.validItem(row,id)){items.push([id,host.ArtifactSystem.compact(row)]);continue;}
      // Preserve unknown items and custom fields, including zero-count rows.
      if(!row||typeof row!=='object'){items.push([id,row]);continue;}
      if(catalogIds.has(id)&&safeId(id)){
        const canonical=normalizeItem(id,0);
        const standard=row.id===id&&Number.isSafeInteger(row.quantity)&&row.quantity>=0&&
          Object.keys(row).every(key=>CATALOG_FIELDS.has(key))&&VISUAL_FIELDS.every(key=>!hasOwn(row,key)||row[key]===canonical[key])&&
          (!hasOwn(row,'metadata')||row.metadata&&typeof row.metadata==='object'&&!Array.isArray(row.metadata)&&!Object.keys(row.metadata).length);
        if(standard){if(row.quantity||keep.has(id))items.push([id,row.quantity]);continue;}
      }
      const visual=relicVisual(id,row);
      if(visual){
        const slim={...row};
        for(const field of VISUAL_FIELDS)if(field!=='type'&&row[field]===visual[field])delete slim[field];
        items.push([id,slim]);
      }else items.push([id,row]);
    }
    const compact={...record,items:Object.fromEntries(items)};
    for(const key of ['buffs','paused','receipts'])if(compact[key]&&!Object.keys(compact[key]).length)delete compact[key];
    if(compact.misses===0)delete compact.misses;
    if(compact.hextechPending===null)delete compact.hextechPending;
    if(compact.treasureChests===0)delete compact.treasureChests;
    return compact;
  }
  function restoreCloudItems(saved) {
    const record=sanitizeSave(saved);
    const hydrate=(id,row)=>{
      if(row?.type==='artifact')return host.ArtifactSystem.hydrate(id,row)||row;
      const visual=relicVisual(id,row);if(!visual)return row;
      const restored={...row};
      for(const field of VISUAL_FIELDS)if(!hasOwn(restored,field))restored[field]=visual[field];
      return restored;
    };
    if(Array.isArray(record.items))return {...record,items:record.items.map(row=>hydrate(row?.id,row))};
    return {...record,items:Object.fromEntries(Object.entries(record.items).map(([id,row])=>[id,hydrate(id,row)]))};
  }
  function blank() { return { version: 3, hextechPending:null, godValleyPending:null, winter:Winter.normalize(), receipts: {}, paused: {}, statPotential: {}, items: Object.fromEntries([...Object.keys(POTIONS),TREASURE_CHEST.id,...cubeEntries.map(([id])=>id),...packEntries.map(([id])=>id),...Winter.ITEMS.map(item=>item.id)].map(id => [id, normalizeItem(id)])), buffs: {}, misses: 0 }; }
  function read() {
    let saved;
    try { saved = sanitizeSave(JSON.parse(S.read(KEY) || 'null')); } catch (_) { saved = null; }
    const result = blank();
    if (saved && typeof saved === 'object') {
      const entries = Array.isArray(saved.items) ? saved.items.map(item => [item?.id, item]) : Object.entries(saved.items || {});
      const artifactBinds=new Set();
      for (const [id, raw] of entries) if (safeId(id)){
        if(raw?.type==='artifact'||id.startsWith('artifact_')){
          const item=host.ArtifactSystem.hydrate(id,raw);if(!item)continue;
          const slot=item.metadata.binding?.cardId;
          if(slot&&artifactBinds.has(slot))item.metadata.binding=null;
          if(item.metadata.binding)artifactBinds.add(slot);
          result.items[id]=item;
        }else result.items[id]=normalizeItem(id,raw);
      }
      result.winter=Winter.normalize(saved.winter);
      result.godValleyPending=saved.godValleyPending&&typeof saved.godValleyPending==='object'?saved.godValleyPending:null;
      result.items[TREASURE_CHEST.id]=normalizeItem(TREASURE_CHEST.id,saved.treasureChests);
      for (const id of Object.keys(POTIONS)) {
        const until = Number(saved.buffs?.[id]) || 0;
        if (Number.isSafeInteger(until) && until > 0) result.buffs[id] = until;
      }
      for(const id of Object.values(SUPER_BASE)) { const ms=Number(saved.paused?.[id]); if(Number.isSafeInteger(ms)&&ms>0)result.paused[id]=ms; }
      for(const [stream,receipt]of Object.entries(saved.receipts||{}))if(/^[a-z0-9_]{1,40}$/.test(stream)&&typeof receipt==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(receipt))result.receipts[stream]=receipt;
      result.misses = Math.min(10, countOf(saved.misses));
      result.statPotential=Potential?.normalize(saved.statPotential)||{};
      result.hextechPending = saved.hextechPending && typeof saved.hextechPending==='object' ? saved.hextechPending : null;
    }
    return result;
  }
  let data = read();
  const boostNow=at=>host.BoostClockSystem?.now(at)??at,boostPaused=()=>host.BoostClockSystem?.paused===true;
  function settle(at=Date.now()){
    at=boostNow(at);
    let changed=false;
    for(const [superId,baseId]of Object.entries(SUPER_BASE)){
      const until=data.buffs[superId];
      if(until&&until<=at){
        if(data.paused[baseId])data.buffs[baseId]=until+data.paused[baseId];
        delete data.paused[baseId];delete data.buffs[superId];changed=true;
      }
    }
    for(const[id,until]of Object.entries(data.buffs))if(until<=at){delete data.buffs[id];changed=true;}
    return changed;
  }
  settle();
  function localRecord(source=data){
    const record=host.CloudSaveCodec.compactInventory(source);
    // Keep the object shape used by feeding, evolution and portal transactions.
    // Catalog names/icons/etc. are reconstructed by registerItem on launch.
    for(const [id,item] of Object.entries(record.items)){
      if(item.type==='artifact'&&host.ArtifactSystem.validItem(item,id))record.items[id]=host.ArtifactSystem.compact(item);
      else if(catalogIds.has(id)&&!Object.keys(item.metadata||{}).length)record.items[id]={id,quantity:item.quantity};
    }
    for(const key of ['buffs','paused','receipts'])if(!Object.keys(record[key]||{}).length)delete record[key];
    if(!record.misses)delete record.misses;
    if(!record.hextechPending)delete record.hextechPending;
    return record;
  }
  function persist() { try { S.write(KEY,localRecord()); host.CloudSaveSystem?.markDirty(); return true; } catch (_) { return false; } }
  persist(); // Migrate in place; card and tower saves are never rewritten here.
  function getItem(id, at = Date.now()) {
    if (!safeId(id) || !hasOwn(data.items, id)) return null;
    const entry = data.items[id];
    return { ...entry, ...(entry.type==='portal'&&host.PortalRules?{image:host.PortalRules.image(entry)}:{}), metadata: { ...entry.metadata }, ...POTIONS[id], quantity: entry.quantity, until: boostPaused()?0:(host.BoostClockSystem?.wallDeadline(data.buffs[id]||0,at)??(data.buffs[id]||0)), remaining: Math.max(0, (data.buffs[id] || 0) - boostNow(at)), boostPaused:boostPaused(), pausedRemaining: data.paused[id] || 0, usable: hasOwn(POTIONS, id) };
  }
  function renderAmount(node,id,amount,label=null){if(!node)return;const item=getItem(id),image=host.document.createElement('img');image.className='hx-item-icon';image.src=item?.image||'';image.alt='';image.width=19;image.height=19;image.addEventListener('error',()=>image.remove(),{once:true});node.replaceChildren(...(item?.image?[image]:[]),host.document.createTextNode(' '+Number(amount||0).toLocaleString('en-US')+(label===null?' '+(item?.name||id):label?' '+label:'')));}
  function list() { return Object.keys(data.items).map(id => getItem(id)); }
  // Pure HUD snapshot: expired Super timers can be resolved without writing a save in Sandbox.
  function activeEffects(at=Date.now()) {
    const wall=at;at=boostNow(at);const paused=boostPaused(),result=[];
    for(const [id,potion] of Object.entries(POTIONS)) {
      let until=Number(data.buffs[id])||0;
      const superId=SUPER_FOR[id],superUntil=superId?(Number(data.buffs[superId])||0):0;
      if(superUntil>at)continue;
      if(superId && superUntil && data.paused[id])until=superUntil+data.paused[id];
      if(until<=at)continue;
      const baseId=SUPER_BASE[id];
      result.push({id,name:potion.name,icon:potion.icon,image:data.items[id]?.image||'',stat:potion.stat,bonus:potion.bonus,
        super:Boolean(baseId),paused,until:paused?0:(host.BoostClockSystem?.wallDeadline(until,wall)??until),remaining:until-at,pausedRemaining:baseId?(data.paused[baseId]||0):0});
    }
    return result;
  }

  function quantity(id) { return safeId(id) && hasOwn(data.items, id) ? data.items[id].quantity || 0 : 0; }
  function registerItem(item, staticCatalog=true) {
    if (!item || !safeId(item.id) || hasOwn(POTIONS, item.id) || item.id===TREASURE_CHEST.id) return false;
    definitions.set(item.id, { ...item });
    if(staticCatalog)catalogIds.add(item.id);else catalogIds.delete(item.id);
    data.items[item.id] = normalizeItem(item.id, { ...data.items[item.id], ...item, quantity: quantity(item.id) });
    persist(); return true;
  }
  function grant(id, count = 1, definition) {
    if (!safeId(id) || !Number.isFinite(Number(count)) || Number(count) < 1) return false;
    if (definition && !hasOwn(POTIONS, id)) registerItem({ ...definition, id },false);
    if (!hasOwn(data.items, id)) data.items[id] = normalizeItem(id);
    const before = quantity(id);
    data.items[id].quantity = Math.min(Number.MAX_SAFE_INTEGER, before + countOf(count));
    if (persist()) return true;
    data.items[id].quantity = before; return false;
  }
  // Bounded per-source receipt: item count and receipt commit in the same store.
  function grantOnce(stream,receipt,id,count=1){
    if(!/^[a-z0-9_]{1,40}$/.test(stream)||typeof receipt!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(receipt)||!safeId(id)||!Number.isSafeInteger(count)||count<1)return false;
    if(data.receipts[stream]===receipt)return true;
    const before=JSON.stringify(data);
    if(!hasOwn(data.items,id))data.items[id]=normalizeItem(id);
    data.items[id].quantity=Math.min(Number.MAX_SAFE_INTEGER,quantity(id)+count);
    data.receipts[stream]=receipt;
    if(persist())return true;data=JSON.parse(before);return false;
  }
  // Event item costs and grants share one atomic receipt and one write.
  function transactOnce(stream,receipt,grants=[],costs=[]){
    if(!/^[a-z0-9_]{1,40}$/.test(stream)||typeof receipt!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(receipt)||![grants,costs].every(list=>Array.isArray(list)&&list.length<=8&&list.every(row=>row&&typeof row==='object'&&safeId(row.id)&&Number.isSafeInteger(row.quantity)&&row.quantity>0)))return false;
    if(data.receipts[stream]===receipt)return true;
    const before=JSON.stringify(data);
    for(const row of costs)if(quantity(row.id)<row.quantity)return false;
    for(const row of costs)data.items[row.id].quantity-=row.quantity;
    for(const row of grants){if(!hasOwn(data.items,row.id))data.items[row.id]=normalizeItem(row.id);data.items[row.id].quantity=Math.min(Number.MAX_SAFE_INTEGER,quantity(row.id)+row.quantity);}
    data.receipts[stream]=receipt;
    if(persist())return true;data=JSON.parse(before);return false;
  }
  // Debit and pre-rolled reward commit together. The main save owns the matching
  // reward receipt, so recovering a paid chest cannot grant the same reward twice.
  function buyHextech(plan){
    if(!host.HextechSystem?.validPlan(plan)||data.hextechPending||quantity('gems')<500)return false;
    const before=JSON.stringify(data);data.items.gems.quantity-=500;
    if(plan.duplicate)data.items.gems.quantity+=150;
    data.hextechPending=JSON.parse(JSON.stringify(plan));
    if(persist()){revision++;return true;}data=JSON.parse(before);return false;
  }
  function settleHextech(id){if(data.hextechPending?.id!==id)return false;const before=data.hextechPending;data.hextechPending=null;if(persist()){revision++;return true;}data.hextechPending=before;return false;}
  // Material costs, Relic metadata and unique instances commit together.
  let revision=0;
  function transactItems(change,receipt=null,opening=null,winter=null){
    if(receipt&&(!/^[a-z0-9_]{1,40}$/.test(receipt.stream)||typeof receipt.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(receipt.id)))return false;
    if(receipt&&data.receipts[receipt.stream]===receipt.id)return true;
    const before=data.items,beforeReceipts=data.receipts,beforeOpening=data.godValleyPending,beforeWinter=data.winter,draft=JSON.parse(JSON.stringify(before));
    try{
      if(change(draft)!==true)return false;
      if(Object.entries(draft).some(([id,item])=>!safeId(id)||!item||item.id!==id||!Number.isSafeInteger(item.quantity)||item.quantity<0||host.RelicSystem?.validItem?.(item)===false))return false;
      if(host.RelicSystem?.validItems(draft)===false||!host.ArtifactSystem.validItems(draft))return false;
      data.items=draft;if(receipt)data.receipts={...beforeReceipts,[receipt.stream]:receipt.id};
      if(opening)data.godValleyPending=opening;
      if(winter)data.winter=winter;
      if(persist()){revision++;return true;}
      data.items=before;data.receipts=beforeReceipts;data.godValleyPending=beforeOpening;data.winter=beforeWinter;return false;
    }catch(error){data.items=before;data.receipts=beforeReceipts;data.godValleyPending=beforeOpening;data.winter=beforeWinter;console.warn('Item transaction aborted:',error.message);return false;}
  }

  // The balance, achievement totals and payout receipt commit in one save.
  function transactWinter(change,receipt=null){
    const stats={...data.winter};
    return transactItems(items=>change(items,stats)===true&&Winter.validProgress(stats),receipt,null,stats);
  }
  function draftGodValley(plan,paid){
    if(paid)return data.godValleyPending?.id===plan.id?{...data,godValleyPending:null}:null;
    const cost=plan.source===Winter.CAPSULE?plan.rows?.length:1;
    if(data.godValleyPending!=null||quantity(plan.source)<cost)return null;
    const items={...data.items,[plan.source]:{...data.items[plan.source],quantity:quantity(plan.source)-cost}};
    for(const reward of plan.rows){
      if(reward.kind==='artifact'){
        if(Object.hasOwn(items,reward.id))return null;
        items[reward.id]=host.ArtifactSystem.createItem(reward.id,reward.roll);
      }else if(reward.kind==='item'){
        if(!items[reward.id]||items[reward.id].quantity>Number.MAX_SAFE_INTEGER-reward.quantity)return null;
        items[reward.id]={...items[reward.id],quantity:items[reward.id].quantity+reward.quantity};
      }
    }
    return {...data,items};
  }
  function getStatPotential(id) { return [...(Potential?.known(id)&&data.statPotential[id]||Potential?.ZERO||[0,0,0,0])]; }
  function rerollPotential(id,which,confirmed=false,random=Math.random) {
    if(!Potential?.known(id)||bridge.canRerollPotential?.(id)===false||which!=='all'&&!Potential.STATS.includes(which))return {ok:false,message:'Select an owned card and stat.'};
    const current=getStatPotential(id),cube=Potential.cubeFor(which);
    if(!quantity(cube.id))return {ok:false,message:'You need one '+cube.name+'.'};
    if(Potential.high(current,which)&&confirmed!==true)return {ok:false,confirm:true};
    const next=Potential.roll(current,which,random),previous=data.statPotential;
    data.statPotential={...previous};
    if(next.some(Boolean))data.statPotential[id]=next;else delete data.statPotential[id];
    data.items[cube.id].quantity--;
    if(!persist()){data.items[cube.id].quantity++;data.statPotential=previous;return {ok:false,message:'Could not save the reroll. Your cube and stats were kept.'};}
    revision++;
    return {ok:true,row:[...next],guaranteed:current[3]===Potential.MAX_WORTH};
  }
  function creditWorthiness(tally) {
    const before=data.statPotential;
    if(!Potential?.addTakedowns(data,tally))return true;
    if(!persist()){data.statPotential=before;return false;}
    revision++;return true;
  }
  function remove(id, count = 1) {
    const amount = countOf(count);
    if (amount < 1 || quantity(id) < amount) return false;
    data.items[id].quantity -= amount;
    if (persist()) return true;
    data.items[id].quantity += amount; return false;
  }
  function use(id, at=Date.now()) {
    if (host.SandboxSystem?.active || !hasOwn(POTIONS,id) || quantity(id)<1) return false;
    const before=JSON.stringify(data);settle(at);at=boostNow(at);
    data.items[id].quantity--;
    if(SUPER_BASE[id]){
      const base=SUPER_BASE[id],remaining=Math.max(0,(data.buffs[base]||0)-at);
      if(remaining)data.paused[base]=(data.paused[base]||0)+remaining;
      delete data.buffs[base];data.buffs[id]=Math.max(at,data.buffs[id]||0)+SUPER_DURATION_MS;
    }else if(SUPER_FOR[id] && data.buffs[SUPER_FOR[id]]>at){
      data.paused[id]=(data.paused[id]||0)+DURATION_MS;
    }else data.buffs[id]=Math.max(at,data.buffs[id]||0)+DURATION_MS;
    if(persist())return true;data=JSON.parse(before);return false;
  }
  function multiplier(stat,at=Date.now()) {
    if(settle(at))persist();if(boostPaused())return 1;at=boostNow(at);
    const base=POTION_BY_STAT.get(stat),superId=SUPER_FOR[base];
    const id=superId&&data.buffs[superId]>at?superId:base;
    return id&&data.buffs[id]>at?1+POTIONS[id].bonus:1;
  }
  function craft(id){
    const base=SUPER_BASE[id];
    if(host.SandboxSystem?.active||!base||quantity(base)<10||quantity(id)>=Number.MAX_SAFE_INTEGER)return false;
    data.items[base].quantity-=10;data.items[id].quantity++;
    if(persist())return true;data.items[base].quantity+=10;data.items[id].quantity--;return false;
  }
  function combatTurnMs(defaultMs=3000,at=Date.now()){return !boostPaused()&&Number(data.buffs.speed_battle_potion)>boostNow(at)?1000:defaultMs;}
  function tick(at=Date.now()){const expired=settle(at);if(expired)persist();return expired;}
  function dropChance(dropChancePercent = 0) {
    const playerStat = Math.max(0, Math.min(20, Number(dropChancePercent) || 0));
    return Math.min(.30, (.10 + data.misses * .02) + playerStat / 100);
  }
  function potionDropTable(dropChancePercent=0){const chance=dropChance(dropChancePercent)/BATTLE_DROP_IDS.length;return BATTLE_DROP_IDS.map(id=>({kind:'item',id,chance,note:'One shared potion roll · quantity scales with Drop Multiplier'}));}
  // Pity and potion quantity commit together. Never announce a drop if its
  // inventory write failed, and do not spend the player's pity on failure.
  function rollVictoryDrop(dropChancePercent = 0, random = Math.random, battle = null) {
    const chance=dropChance(dropChancePercent),before=JSON.stringify(data);
    const sample=()=>Math.max(0,Math.min(1-Number.EPSILON,Number(random())||0));
    let result={dropped:false,id:null,chance,pity:Math.min(10,data.misses+1)};
    if(sample()<chance){
      const id=BATTLE_DROP_IDS[Math.floor(sample()*BATTLE_DROP_IDS.length)],amount=scaleDrop(1,random,battle),granted=Math.min(amount,Number.MAX_SAFE_INTEGER-quantity(id));
      if(granted<1)return {...result,pity:data.misses,error:'Potion storage is full.'};
      data.items[id].quantity+=granted;data.misses=0;result={dropped:true,id,name:POTIONS[id].name,quantity:granted,chance,pity:0};
    }else data.misses=result.pity;
    if(persist())return result;
    data=JSON.parse(before);return {dropped:false,id:null,chance,pity:data.misses,error:'Unable to save potion reward. Pity preserved.'};
  }
  function formatQuantity(n) {
    const amount = countOf(n);
    for (const [threshold, suffix] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (amount >= threshold) return `x${(Math.floor(amount / threshold * 100) / 100).toFixed(2).replace(/\.?0+$/, '')}${suffix}`;
    return `x${amount}`;
  }
  const renderStates = new WeakMap();
  const allowedTiers = new Set(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic']);
  function renderGrid(grid, { search = '', category = 'all', onUse = () => {} } = {}) {
    if (!grid) return;
    const query = String(search).trim().toLowerCase();
    const items = list().filter(item => (category === 'all' || item.type === category) && `${item.name} ${item.description} ${item.id}`.toLowerCase().includes(query));
    const signature = JSON.stringify(items.map(({ remaining, until, pausedRemaining, ...item }) => item));
    const prior = renderStates.get(grid);
    if (!prior || prior.signature !== signature) {
      const doc = grid.ownerDocument, timers = new Map(); grid.replaceChildren();
      for (const item of items) {
        const card = doc.createElement('article'); card.className = `inventory-slot tier-${allowedTiers.has(item.tier) ? item.tier : 'common'}`; card.dataset.itemId = item.id;
        const visual = doc.createElement('div'); visual.className = 'inventory-slot-visual';
        const icon = doc.createElement('span'); icon.className = 'inventory-slot-icon'; icon.textContent = item.icon; visual.append(icon);
        if (item.image && /^(https?:\/\/|data:image\/(png|jpe?g|webp|gif);base64,|\.?\.?\/|[a-zA-Z0-9_-]+[/.])/.test(item.image)) {
          const img = doc.createElement('img'); img.src = item.image; img.alt = item.name; img.loading = 'lazy';
          img.addEventListener('load', () => { icon.hidden = true; }); img.addEventListener('error', () => { img.remove(); icon.hidden = false; }); visual.append(img);
        }
        const badge = doc.createElement('span'); badge.className = 'inventory-quantity'; badge.textContent = formatQuantity(item.quantity); badge.title = `${item.quantity.toLocaleString('en-US')} owned`; visual.append(badge);
        const type = doc.createElement('small'); type.className = 'inventory-item-type'; type.textContent = `${item.type} • ${item.tier}`;
        const name = doc.createElement('strong'); name.textContent = item.name;
        const description = doc.createElement('p'); description.textContent = item.description || 'Stored for future use.';
        const timer = doc.createElement('small'); timer.className = 'inventory-buff-timer'; timers.set(item.id, timer);
        card.append(visual, type, name, description, timer);
        if(item.id===TREASURE_CHEST.id){
          const button=doc.createElement('button');button.type='button';button.textContent='Inspect Treasure Chest';
          button.addEventListener('click',()=>host.TreasureChestOpening?.open());card.append(button);
        }else if (item.usable) {
          const button = doc.createElement('button'); button.type = 'button'; button.textContent = 'Use Potion'; button.disabled = item.quantity < 1;
          button.addEventListener('click', () => { if (use(item.id)) onUse(item.id); }); card.append(button);
        } else {
          const label = doc.createElement('span'); label.className = 'inventory-stored-label'; label.textContent = 'Stored item'; card.append(label);
        }
        grid.append(card);
      }
      if (!items.length) { const empty = doc.createElement('p'); empty.className = 'inventory-empty'; empty.textContent = 'No items match your search.'; grid.append(empty); }
      renderStates.set(grid, { signature, timers });
    }
    for (const item of items) {
      const timer = renderStates.get(grid).timers.get(item.id); if (!timer) continue;
      const seconds = Math.ceil(item.remaining / 1000);
      timer.textContent = item.boostPaused&&seconds>0?`PAUSED • ${seconds}s remaining`:item.pausedRemaining > 0 ? `PAUSED • ${Math.ceil(item.pausedRemaining/1000)}s remaining (Super active)` : seconds > 0 ? `ACTIVE • ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : item.usable ? 'Not active' : 'Ready in storage';
      timer.classList.toggle('is-active', seconds > 0&&!item.boostPaused);
    }
  }
  function reset() { definitions.clear(); catalogIds.clear(); for(const [id,cube] of [...cubeEntries,...packEntries]){definitions.set(id,cube);catalogIds.add(id);} for(const id of Object.keys(POTIONS))catalogIds.add(id); catalogIds.add(TREASURE_CHEST.id); for (const [id, item] of Object.entries(POTIONS)) definitions.set(id, item); definitions.set(TREASURE_CHEST.id,TREASURE_CHEST); data = blank(); revision++; persist(); }
  host.InventorySystem = Object.freeze({ KEY, TREASURE_CHEST, renderAmount,transactWinter,winterProgress:()=>({...data.winter}),draftGodValley,commitGodValley:draft=>{data=draft;revision++;},localRecord,get hasGodValleyReceipt(){return data.godValleyPending!=null;},pendingGodValley:()=>data.godValleyPending==null?null:JSON.parse(JSON.stringify(data.godValleyPending)),getStatPotential,rerollPotential,creditWorthiness,buyHextech,settleHextech,pendingHextech:()=>data.hextechPending?JSON.parse(JSON.stringify(data.hextechPending)):null, transactItems, get revision(){return revision;}, flush: persist, reload: () => { data = read(); revision++; settle(); }, configure: options => { bridge = options || {}; }, getDropMultiplier, MAX_KNOWN_DROP_MULTIPLIER, scaleDrop, sanitizeSave, compactForCloud, restoreCloudItems, POTIONS, BATTLE_DROP_IDS, DURATION_MS, SUPER_DURATION_MS, SUPER_BASE, craft, list, activeEffects, getItem, registerItem, quantity, grant, grantOnce, transactOnce, remove, use, multiplier, combatTurnMs, tick, dropChance, potionDropTable, rollVictoryDrop, formatQuantity, renderGrid, reset, getPity: () => data.misses });
})(window);
