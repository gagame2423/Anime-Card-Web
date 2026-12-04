/* Cached three-panel Storage UI and item source inspection. No reward writes. */
(function(host){
  'use strict';
  const LOADOUT_KEYS=Object.freeze(['preset1','preset2','preset3']);
  function normalizeTeamLoadouts(value){
    return Object.fromEntries(LOADOUT_KEYS.map((key,index)=>{const row=value?.[key];return[key,{name:typeof row?.name==='string'?row.name.slice(0,40):'Preset '+(index+1),slots:Array.from({length:4},(_,i)=>typeof row?.slots?.[i]==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(row.slots[i])?row.slots[i]:null),copyIndices:Array.from({length:4},(_,i)=>Number.isSafeInteger(row?.copyIndices?.[i])&&row.copyIndices[i]>=0?row.copyIndices[i]:0),variantKeys:Array.from({length:4},(_,i)=>typeof row?.variantKeys?.[i]==='string'?row.variantKeys[i].slice(0,250):null)}];}));
  }
  function validTeamLoadouts(value){return Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>LOADOUT_KEYS.includes(key))&&Object.values(value).every(row=>row&&typeof row.name==='string'&&row.name.length<=40&&Array.isArray(row.slots)&&row.slots.length===4&&Array.from(row.slots).every(id=>id===null||typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id))&&(!row.variantKeys||Array.isArray(row.variantKeys)&&row.variantKeys.length===4&&Array.from(row.variantKeys).every(key=>key===null||typeof key==='string'&&key.length<=250))));}
  function saveTeamLoadout(value,key,team){if(!LOADOUT_KEYS.includes(key))throw Error('Unknown team preset.');const next=normalizeTeamLoadouts(value);next[key].slots=Array.from({length:4},(_,i)=>team[i]?.cardId||null);next[key].copyIndices=Array.from({length:4},(_,i)=>team[i]?.copy||0);next[key].variantKeys=Array.from({length:4},(_,i)=>team[i]?.variantKey||null);return next;}
  function resolveTeamLoadout(value,key,resolve){const row=normalizeTeamLoadouts(value)[key];if(!row)return null;const used=new Map(),missing=[];const slots=row.slots.map((id,index)=>{if(!id)return null;const slot=resolve(id,row.variantKeys[index],used,row.copyIndices[index]);if(!slot){missing.push(index+1);return null;}used.set(slot.variantKey,(used.get(slot.variantKey)||0)+1);return slot;});return{slots,missing};}
  let bridge={},ui=null,tab='items' ,selected='',signature='',capsuleResult='';
  let packStatus='';
  let portalPage=0,fusionSnapshot=null;const marked=new Set();
  const slots=new Map();
  const text=(node,value)=>{if(node&&node.textContent!==String(value))node.textContent=String(value);};
  const make=(tag,className='',value)=>{const n=host.document.createElement(tag);n.className=className;if(value!==undefined)n.textContent=value;return n;};
  const format=value=>Number(value||0).toLocaleString('en-US');
  function category(item){if(item.type==='relic'||item.type==='artifact')return item.type;if(isCube(item))return 'items';if(item.type==='material')return 'material';return item.type==='exp_food'?'exp_food':item.type==='equipment'||item.type==='gear'?'equipment':['ticket','portal','key'].includes(item.type)?'portals':'items';}
  const isTreasure=item=>item?.id===host.InventorySystem.TREASURE_CHEST.id;
  const isCube=item=>Boolean(item&&Object.values(host.StatPotential?.CUBES||{}).some(cube=>cube.id===item.id));
  function visual(item){
    const root=make('div','storage-item-art'+(isTreasure(item)?' tc-item-art':'')),fallback=make('span','',item.name.split(/\s+/).map(s=>s[0]).slice(0,3).join(''));
    const winter=host.ChristmasEvent;
    if(winter.ITEMS.some(x=>x.id===item.id)){
      root.innerHTML=host.ChristmasView.icon(item.id,item.name);
      root.querySelector('img')?.addEventListener('error',e=>{e.target.hidden=true;},{once:true});
      return root;
    }
    const potion=host.InventorySystem.POTIONS[item.id];
    if(potion){fallback.className='potion-bottle'+(host.InventorySystem.SUPER_BASE[item.id]?' is-super':'');fallback.dataset.potionStat=potion.stat;fallback.textContent='';}
    root.append(fallback);
    const image=item.type==='portal'?host.PortalRules.image(item):item.image;
    if(image){const img=make('img');img.src=image;img.alt=item.name;img.loading='lazy';img.addEventListener('load',()=>{fallback.hidden=true;},{once:true});img.addEventListener('error',()=>img.remove(),{once:true});root.append(img);}
    return root;
  }
  function sources(id){
    const inventory=host.InventorySystem,result=[],equipment=host.EquipmentSystem.recipe(id),item=inventory.getItem(id);
    if(equipment){result.push('Crafting: '+equipment.cards.map(r=>{const card=host.ALL_CARDS.find(c=>c.id===r.cardId);const names=r.mutationIds.map(id=>host.MUTATION_BY_ID[id]?.name||id);return '1x '+(card?.name||r.cardId)+' ['+(names.length?names.join(' + ')+(r.match==='contains'?'; Double Mutation allowed':' ; exact pair'):'Normal only, no Mutations')+']';}).join(' + ')+' + '+format(equipment.cost)+' VNĐ.');}
    if(item?.type==='relic'){result.push('Crafting → Relics: '+host.RelicSystem.describe(item.metadata.relic,item.metadata.binding));const r=item.metadata.relic,from=r.unique?'legendary':r.rarity==='legendary'?'rare':r.rarity==='rare'?'common':null,rule=host.RelicSystem.FUSION_RULES[from];if(rule)result.push(`Relic Fusion: ${rule.required} same-type ${from} copies → ${r.rarity}${r.unique?' Unique':''}; ${(rule.successRate*100).toFixed(0)}% success. Failure consumes all selected copies.`);}
    if(isTreasure(item))result.push('Sailing Sea: finish a voyage to earn placement chests. Rank 1: 12–15; 2–3: 7–9; 4–6: 4–6; 7–10: 2–3; 11–15: 1; 16–20: 0–1 (consolation after a full day or a victory). '+(host.TreasureChestOpening?.unlocked?'Open chests from Storage.':'Chest opening is coming soon.'));
    if(id===host.ChristmasEvent.CANDY)result.push('Winter Wonderland · Seasonal combat drops and minigame scores. Spend Candy Canes at the Winter Shop.');
    if(id===host.ChristmasEvent.CAPSULE)result.push('Winter Shop · View the live reward odds and open one or five capsules without leaving the reveal screen.');
    if(isCube(item))result.push('Test item. Spend it in More → Stat Potential; select an owned card first.');
    if(host.MaterialSystem.get(id))result.push(host.MaterialSystem.get(id).description);
    if(inventory.SUPER_BASE[id])result.push('Crafting: 10x '+inventory.getItem(inventory.SUPER_BASE[id]).name+' → 1x '+item.name+'; 0 VNĐ.');
    if(inventory.BATTLE_DROP_IDS.includes(id))result.push('Regular / Tower battle victories: potion pool, 10% base + pity and Drop Chance stat, capped at 30%; one of 4 standard potions.');
    for(const offer of host.TowerSystem.SHOP_ITEMS)if(offer.id===id)result.push('Tower Shop: '+format(offer.cost)+' Tower Coins.');
    for(const offer of host.TimeTrialSystem.SHOP_ITEMS)if(offer.id===id)result.push('Time Trial Shop: '+format(offer.cost)+' Time Trial Shards.');
    for(const [type,def]of Object.entries(host.RaidSystem.TYPES))for(const offer of host.RaidSystem.offers(type))if(offer.id===id)result.push(def.name+' Shop: '+format(offer.cost)+' '+def.coinName+'.');
    if(id===host.RaidSystem.GRAIL_KEY.id)result.push('50% chance per Fate-category enemy defeated in regular 1v1 / 4v4 battles. Generated units and Sandbox excluded.');
    if(id===host.RaidSystem.SHIBUYA_KEY.id)result.push('Complete a Normal 1v1 or Normal 4v4 battle while Malevolent weather is active: 1 Key, win or loss. Online PvP, Sandbox and surrendered battles give no Key.');
    if(id==='equipment_cursed_finger')result.push('Shibuya Raid victory: 0.1% at difficulty 1, rising linearly to 1% at difficulty 1000.');
    if(id==='gojo_eye')result.push('Gomen Boss Event victory (active 12-hour rotation; no weather requirement): 0.8% at difficulty 1, rising linearly to 8% at difficulty 1000; evolves Lv.100+ Gojo Young.');
    if(id==='excalibur_sword')result.push('Holy Grail Raid victory: 0.8% at difficulty 1, rising linearly to 8% at difficulty 1000.');
    for(const [type,def]of Object.entries(host.BossEventSystem.TYPES))for(const offer of host.BossEventSystem.offers(type))if(offer.id===id)result.push(def.name+' Shop: '+format(offer.cost)+' '+def.coinName+'.');
    if(id===host.RaidSystem.KEY_ITEM.id)result.push('10% chance after a regular 1v1 or 4v4 victory. Not a Tower, Time Trial, Raid or Boss Event drop.');
    for(const source of host.SpookySystem?.sources(id)||[])result.push(source);
    for(const source of host.RiftSystem?.sources(id)||[])result.push(source);
    if(id===host.SpookySystem?.CAPSULE.id){
      result.push('Open 1 Capsule in Storage → Items to receive 1 card. Duplicates grant 10% of current level EXP requirement; no VNĐ or standard roll count.');
      const pool=host.SpookySystem.capsulePool();
      for(const row of pool){const card=host.ALL_CARDS.find(card=>card.id===row.cardId);result.push(`${card?.name||row.cardId}: weight ${row.weight} → ${(row.chance*100).toFixed(4)}%.`);}
      if(!pool.some(row=>row.cardId==='tower-champion-heavenly'))result.push('The Judgement locked: complete Heavenly Tower Floor 100. Eligible weights are normalized.');
    }
    const portal=host.PortalsSystem?.get(id);if(portal)result.push((portal.type==='slime'?'Every 5 Normal/Material room wins: 80% Tier 1–2; EXP Trial excluded.':'Normal Time Trial room clear: 20% Tier 1.')+' Portal victory: 50% upgrade through Tier 5. Tier 5 clear: 1% Secret Portal. Five defeats destroy this item. Party: Tier 4, Tier 5 or Secret only.');
    if(id==='slime_dessert')result.push('Slime Portal: 1–5 at Tier 1, 12–24 at Tier 5 / Secret. Feed for 3,000 base EXP or evolve Lv.100 Rimuru (81,208).');
    if(id==='senzu_bean')result.push('Namek Portal victory: 1–3 at Tier 1, 10–20 at Tier 5 / Secret. Feed for 2,500 base EXP or evolve Lv.100+ Gohan (8,500) / Frieza (7,690).');
    if(id==='star_orb')result.push('Infinity Mode: clear waves for 1–2 Orbs at Wave 1 up to 8–10 at Wave 100. Personal weekly reward: highest wave × 100 Star Orbs, claimed automatically on local startup; Google sync is optional.');
    if(id==='bread')result.push('Eligible Arena, Raid, Boss Event, Rift, Spooky Hunt, Time Trial and Ball victories: 1–3 base Bread. Sandbox excluded. Feed from an owned card’s details → Feed.');
    if(item?.type==='exp_food')result.push(`EXP gained = total base Food EXP × Player EXP Multiplier; capped at Lvl ${host.CardLevelSystem.MAX_LEVEL}. Feed from card details.`);
    const treasureRow=host.GodValleyRewards.TABLE.find(row=>row.id===id||item?.metadata?.artifact?.kind===row.id);
    if(treasureRow)result.push('Sailing Sea Treasure Chests · '+host.GodValleyRewards.percent(treasureRow)+'% per slot (5 independent slots).');
    if(isTreasure(item))result.push('Earned from Sailing Sea placements. Each chest gives five weighted rewards.');
    if(!result.length)result.push(item?.metadata?.source||'No acquisition source is currently registered for this item.');
    return result;
  }
  function inspectSource(id){
    const item=host.InventorySystem.getItem(id);if(!item)return;
    const title=host.document.getElementById('itemSourceTitle'),list=host.document.getElementById('itemSourceList');if(!title||!list)return;
    text(title,item.name+' · Sources');list.replaceChildren(...sources(id).map(source=>make('li','',source)));bridge.openSource?.();
  }
  function filtered(){const query=(ui.search.value||'').trim().toLowerCase();return host.InventorySystem.list().filter(item=>category(item)===tab&&(!host.RelicFusionSystem.active||host.RelicFusionSystem.matches(item))&&item.type!=='relic_recipe'&&(!['portal','relic'].includes(item.type)||item.quantity>0)&&`${item.name} ${item.description}`.toLowerCase().includes(query));}
  function details(){
    const item=host.InventorySystem.getItem(selected);ui.art.replaceChildren();
    const relic=host.RelicSystem.get(selected),artifact=host.ArtifactSystem.get(selected);
    ui.relic.hidden=!relic;
    ui.relic.closest('.storage-detail').classList.toggle('is-relic',!!relic);
    ui.relic.closest('.storage-detail').classList.toggle('is-treasure',isTreasure(item));
    ui.relic.innerHTML=relic?host.RelicInspection.markup(relic,{cards:host.RelicInspection.collection(),limit:8,binding:true,empty:'No matching cards owned'}):'';
    if(!item){ui.fuse.hidden=true;const sell=host.document.getElementById('storageSellSingle');if(sell)sell.hidden=true;text(ui.title,'Select an item');text(ui.type,'');text(ui.description,'Choose an item to inspect its details and sources.');text(ui.owned,'');ui.action.hidden=true;ui.info.disabled=true;ui.result.hidden=true;return;}
    if(!relic)ui.art.append(visual(item));text(ui.title,item.name);
    text(ui.type,artifact?'Artifact · '+host.ArtifactSystem.defOf(artifact).target:category(item)==='equipment'?'Equipment · exclusive slot':item.type==='pack'?'Instant Pack':item.type);
    if(artifact){const badge=make('b','gv-grade',artifact.metadata.artifact.grade);badge.dataset.grade=artifact.metadata.artifact.grade;ui.type.append(' · ',badge);}
    text(ui.description,item.description);ui.info.disabled=false;
    refreshDetails();
  }
  function refreshDetails(){
    const item=host.InventorySystem.getItem(selected);if(!item)return;
    text(ui.owned,'Owned: '+format(item.quantity));
    const equipped=host.EquipmentSystem.equipped===selected,isEquipment=host.EquipmentSystem.isEquipment(selected);
    const fusion=host.RelicFusionSystem;
    ui.fuse.hidden=tab!=='relic'||!host.RelicSystem.get(selected);
    text(ui.fuse,fusion.active?`Fuse · ${fusion.count}/${fusion.required}`:'Fuse');ui.fuse.classList.toggle('is-ready',fusion.active&&fusion.ready);
    ui.fuse.disabled=bridge.canAct?.()===false||(fusion.active?!fusion.ready:!host.RelicSystem.fusionRule(item));
    ui.info.disabled=fusion.active;
    const treasure=isTreasure(item),treasureUnlocked=treasure&&host.TreasureChestOpening?.unlocked;
    const pack=host.GodValleyRewards.pack(item.id), artifact=host.ArtifactSystem.get(item.id);
    const relic=item.type==='relic',winterCapsule=item.id===host.ChristmasEvent.CAPSULE,capsule=item.id===host.SpookySystem?.CAPSULE.id,portal=item.type==='portal'&&Boolean(host.PortalsSystem?.get(item.id));
    const status=capsule?capsuleResult:pack?packStatus:'';ui.result.hidden=!status;text(ui.result,status);
    ui.action.hidden=!treasure&&!item.usable&&!isEquipment&&!capsule&&!portal&&!relic&&!pack&&!artifact&&!winterCapsule;
    text(ui.action,treasure?(treasureUnlocked?'Inspect / Open Chest':'Unlocks in Upcoming Update'):pack?'Use · '+pack.quantity+' Rolls':artifact?(artifact.metadata.binding?'Manage Artifact':'Equip Artifact'):relic?(item.metadata.binding?'Change / Unequip Relic':'Equip Relic'):isEquipment?(equipped?'Unequip':'Equip · replaces current'):capsule?'Open Spooky Capsule':winterCapsule?'Open Winter Capsules':portal?'Inspect / Open Portal':'Use Potion');
    const previousOpening=(pack||treasure||winterCapsule)&&host.GodValleyRewards.hasPending(item.id);
    ui.action.disabled=(treasure&&!treasureUnlocked)||fusion.active||((isEquipment||capsule||portal||relic||winterCapsule)?bridge.canAct?.()===false:bridge.canUse?.()===false)||(isEquipment&&!equipped&&item.quantity<1)||(!isEquipment&&item.quantity<1&&!previousOpening);
    const single=host.document.getElementById('storageSellSingle');if(single){single.hidden=fusion.active||!host.StorageSales.canSell(item);single.disabled=bridge.canAct?.()===false;}
    const seconds=Math.ceil(item.remaining/1000);
    text(ui.timer,treasure?(treasureUnlocked?'READY TO INSPECT':'LOCKED · COMING SOON'):item.boostPaused&&seconds>0?'PAUSED · '+seconds+'s remaining':item.pausedRemaining?'PAUSED · '+Math.ceil(item.pausedRemaining/1000)+'s remaining':seconds>0?'ACTIVE · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):equipped||artifact?.metadata.binding?'EQUIPPED · bonuses active':'');
  }
  function showCapsuleResult(result){
    const drop=result?.cards?.[0],card=drop?host.ALL_CARDS.find(card=>card.id===drop.cardId):null;if(!card)return;
    const mutations=(drop.mutationIds||[]).map(id=>host.MUTATION_BY_ID[id]?.name||id).join(' + ');
    capsuleResult=`Capsule reward: ${mutations?'['+mutations+'] ':''}${card.name} · +1 owned · duplicates: +10% level EXP (until Lv.${host.CardLevelSystem.MAX_LEVEL}) · no VNĐ / roll count.`;
    if(ui)host.RollPerformanceSystem.schedule(refreshVisibleDetails);
  }
  function refreshVisibleDetails(){if(ui&&!ui.root.classList.contains('hidden'))refreshDetails();}
  function paintStorage(){if(ui)render(ui.root);}
  function render(root){
    if(!mount(root)||ui.root.classList.contains('hidden'))return;
    const wallet=host.document.getElementById('storageFootballTokens');if(wallet)wallet.textContent=(host.PenaltyStatsSystem?.snapshot().tokens||0).toLocaleString('en-US')+' Football Tokens';
    const fusion=host.RelicFusionSystem;fusion.sync();
    const join=host.document.getElementById('portalJoinStorage');if(join)join.hidden=tab!=='portals';
    const matches=filtered(),pageCount=Math.max(1,Math.ceil(matches.length/32));portalPage=Math.min(portalPage,pageCount-1);
    const pager=host.document.getElementById('storagePortalPagination');if(pager)pager.hidden=matches.length<=32;text(host.document.getElementById('storagePortalPage'),`${portalPage+1} / ${pageCount}`);const prev=host.document.getElementById('storagePortalPrev'),nextPage=host.document.getElementById('storagePortalNext');if(prev)prev.disabled=portalPage===0;if(nextPage)nextPage.disabled=portalPage===pageCount-1;
    const items=matches.slice(portalPage*32,portalPage*32+32),equipped=host.EquipmentSystem.current(),next=JSON.stringify([tab,ui.search.value,equipped?.id,fusion.signature,items.map(i=>[i.id,i.description,i.image])]);
    text(ui.equipped,equipped?'Equipped: '+equipped.name+' · 1 / 1 slot':'Equipment slot: empty · 0 / 1');
    if(!fusion.active&&!items.some(item=>item.id===selected))selected=items[0]?.id||'';
    if(next!==signature){signature=next;ui.grid.replaceChildren();slots.clear();const fragment=ui.grid.ownerDocument.createDocumentFragment();
      for(const item of items){
        const tile=make('article','storage-slot'+(selected===item.id?' is-selected':'')+(item.quantity<1?' is-unowned':''));tile.dataset.storageId=item.id;
        if(item.type==='artifact')tile.dataset.artifactGrade=item.metadata.artifact.grade;
        const button=make('button','storage-select');button.type='button';button.dataset.storageSelect=item.id;button.setAttribute('aria-pressed',String(selected===item.id));
        button.append(visual(item),make('span','storage-quantity',host.InventorySystem.formatQuantity(item.quantity)),make('strong','',item.name));
        if(item.type==='artifact'){const grade=make('small','gv-grade gv-card-grade',item.metadata.artifact.grade);grade.dataset.grade=item.metadata.artifact.grade;button.append(grade);}
        if(isTreasure(item))button.append(make('small','tc-storage-lock',host.TreasureChestOpening?.unlocked?'TREASURE':'LOCKED'));
        if(equipped?.id===item.id)button.append(make('small','storage-equipped-tag','EQUIPPED'));
        const info=make('button','storage-eye','◉');info.type='button';info.dataset.storageSource=item.id;info.setAttribute('aria-label','View sources for '+item.name);info.title='View item sources';
        if(fusion.active){const label=make('label','storage-multiselect storage-fusion-select'),check=make('input');check.type='checkbox';check.dataset.fusionItem=item.id;check.checked=fusion.selected(item.id);check.disabled=item.id===fusion.baseId||fusion.full&&!check.checked;check.setAttribute('aria-label','Select '+item.name+' for fusion');label.append(check,make('span','',item.id===fusion.baseId?'Base':'Fuse'));tile.append(label);info.hidden=true;}
        else if(host.StorageSales.canSell(item)){const label=make('label','storage-multiselect'),check=make('input');check.type='checkbox';check.dataset.storageMark=item.id;check.checked=marked.has(item.id);check.setAttribute('aria-label','Select '+item.name+' for selling');label.append(check,make('span','','Select'));tile.append(label);}
        tile.append(button,info);fragment.append(tile);slots.set(item.id,{tile,button,quantity:button.querySelector('.storage-quantity')});
      }
      ui.grid.append(fragment);
      if(!items.length)ui.grid.append(make('p','storage-empty','No items in this category match your search.'));
      details();
    }else refreshDetails();
    for(const item of items){const slot=slots.get(item.id);if(!slot)continue;text(slot.quantity,host.InventorySystem.formatQuantity(item.quantity));slot.tile.classList.toggle('is-unowned',item.quantity<1);slot.tile.classList.toggle('is-selected',selected===item.id);slot.button.setAttribute('aria-pressed',String(selected===item.id));}
    for(const check of ui.grid.querySelectorAll('[data-fusion-item]')){const id=check.dataset.fusionItem;check.checked=fusion.selected(id);check.disabled=id===fusion.baseId||fusion.full&&!check.checked;check.closest('.storage-slot')?.classList.toggle('is-fusion-selected',check.checked);}
    fusion.renderControls();renderSales();
    const inventory=host.InventorySystem;text(ui.status,'Item drops x'+inventory.getDropMultiplier().toFixed(3)+' · Equipment buffs apply once from the equipped slot.');
  }
  function mount(root){
    if(!root)return false;if(ui?.root===root)return true;
    const select=name=>root.querySelector('[data-storage-'+name+']');
    const next={root,search:root.querySelector('#inventorySearch'),grid:root.querySelector('#potionInventoryList'),title:select('title'),type:select('type'),art:select('art'),description:select('description'),relic:select('relic'),owned:select('owned'),timer:select('timer'),result:select('result'),action:select('action'),fuse:select('fuse'),info:select('info'),equipped:select('equipped'),status:root.querySelector('#dropChanceDisplay')};
    if(Object.values(next).some(n=>!n))return false;ui=next;
    root.addEventListener('click',event=>{
      const fusionMark=event.target.closest('[data-fusion-item]');if(fusionMark){host.RelicFusionSystem.toggle(fusionMark.dataset.fusionItem);return;}
      const mark=event.target.closest('[data-storage-mark]');if(mark){if(mark.checked&&marked.size<500)marked.add(mark.dataset.storageMark);else{marked.delete(mark.dataset.storageMark);mark.checked=false;}renderSales();return;}
      const categoryButton=event.target.closest('[data-storage-tab]');if(categoryButton){if(host.RelicFusionSystem.active)host.RelicFusionSystem.cancel();tab=categoryButton.dataset.storageTab;portalPage=0;marked.clear();signature='';for(const button of root.querySelectorAll('[data-storage-tab]')){const active=button===categoryButton;button.classList.toggle('is-active',active);button.setAttribute('aria-selected',String(active));}render(root);return;}
      const info=event.target.closest('[data-storage-source]');if(info){inspectSource(info.dataset.storageSource);return;}
      const button=event.target.closest('[data-storage-select]');if(button){if(host.RelicFusionSystem.active){host.RelicFusionSystem.toggle(button.dataset.storageSelect);return;}selected=button.dataset.storageSelect;packStatus='';for(const slot of ui.grid.querySelectorAll('[data-storage-id]')){slot.classList.toggle('is-selected',slot.dataset.storageId===selected);slot.querySelector('.storage-select')?.setAttribute('aria-pressed',String(slot.dataset.storageId===selected));}details();if(isTreasure(host.InventorySystem.getItem(selected)))host.TreasureChestOpening?.open();}
    });
    ui.search.addEventListener('input',()=>{portalPage=0;});
    for(const [id,delta]of [['storagePortalPrev',-1],['storagePortalNext',1]])host.document.getElementById(id)?.addEventListener('click',()=>{portalPage=Math.max(0,portalPage+delta);signature='';render(root);});
    ui.fuse.addEventListener('click',()=>host.RelicFusionSystem.press(selected));
    ui.info.addEventListener('click',()=>inspectSource(selected));
    ui.action.addEventListener('click',()=>{if(host.RelicFusionSystem.active)return;if(selected===host.ChristmasEvent.CAPSULE){if(bridge.canAct?.()!==false)host.WinterCapsule.open();return;}if(isTreasure(host.InventorySystem.getItem(selected))){host.TreasureChestOpening?.open();return;}if(host.GodValleyRewards.pack(selected)){const out=host.InstantPack.open(selected);packStatus=out.ok?'':out.message;refreshDetails();return;}if(host.ArtifactSystem.get(selected)){host.CardDetailsSystem.openGear(host.ArtifactSystem.defOf(host.ArtifactSystem.get(selected)).cardId,'artifact',selected);return;}if(host.RelicSystem.get(selected)){host.RelicSystem.open(selected);return;}if(host.PortalsSystem?.get(selected)){if(bridge.canAct?.()!==false)host.PortalsSystem.open(selected);return;}const equipment=host.EquipmentSystem.isEquipment(selected),capsule=selected===host.SpookySystem?.CAPSULE.id;if((equipment||capsule)?bridge.canAct?.()===false:bridge.canUse?.()===false)return;if(capsule){host.SpookySystem.openCapsule();host.RollPerformanceSystem.schedule(paintStorage);return;}if(equipment){if(host.EquipmentSystem.equip(host.EquipmentSystem.equipped===selected?null:selected)){render(root);}}else if(host.InventorySystem.use(selected)){bridge.onUse?.(selected);render(root);}});
    host.document.getElementById('storageSellSingle')?.addEventListener('click',()=>sellItems([selected]));
    host.document.getElementById('storageSellMarked')?.addEventListener('click',()=>sellItems([...marked]));
    host.document.getElementById('storageSelectPage')?.addEventListener('click',()=>{for(const item of filtered().slice(portalPage*32,portalPage*32+32))if(host.StorageSales.canSell(item)&&marked.size<500)marked.add(item.id);renderSales();});
    host.document.getElementById('storageClearMarked')?.addEventListener('click',()=>{marked.clear();renderSales();});
    return true;
  }
  function renderSales(){
    const root=host.document.getElementById('storageSalesControls');if(!root)return;root.hidden=host.RelicFusionSystem.active||!['relic','portals'].includes(tab);
    for(const id of [...marked])if(!host.StorageSales.canSell(host.InventorySystem.getItem(id)))marked.delete(id);
    text(host.document.getElementById('storageMarkedCount'),marked.size+' selected · Sale reward: 0');
    const button=host.document.getElementById('storageSellMarked');if(button)button.disabled=!marked.size||bridge.canAct?.()===false;
    for(const node of ui.grid.querySelectorAll('[data-storage-mark]'))node.checked=marked.has(node.dataset.storageMark);
  }
  function sellItems(ids){
    if(!ids.length||host.RelicFusionSystem.active||bridge.canAct?.()===false)return;
    if(!host.confirm('Permanently remove '+ids.length+' selected item(s)? No currency or rewards are granted.'))return;
    const result=host.StorageSales.sell(ids);host.ShopBulkSystem.notify(result.message);if(result.ok){for(const id of ids)marked.delete(id);signature='';render(ui.root);}
  }
  function beginFusion(baseId){
    fusionSnapshot={selected,query:ui.search.value,page:portalPage};selected=baseId;ui.search.value='';portalPage=0;marked.clear();signature='';render(ui.root);
  }
  function endFusion(resultId){
    if(!ui)return;
    if(resultId===null&&fusionSnapshot){selected=fusionSnapshot.selected;ui.search.value=fusionSnapshot.query;portalPage=fusionSnapshot.page;}
    else{selected=resultId||'';ui.search.value='';portalPage=0;if(resultId){const at=filtered().findIndex(item=>item.id===resultId);if(at>=0)portalPage=Math.floor(at/32);}}
    fusionSnapshot=null;signature='';render(ui.root);
  }
  host.StorageSystem=Object.freeze({LOADOUT_KEYS,normalizeTeamLoadouts,validTeamLoadouts,saveTeamLoadout,resolveTeamLoadout,render,mount,beginFusion,endFusion,refresh:()=>{if(ui)render(ui.root);},sources,inspectSource,showCapsuleResult,configure:options=>{bridge=options||{};}});
})(window);
