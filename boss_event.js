/* Boss Event availability, difficulty, coins, exclusive drops and durable rewards. */
(function(host) {
  'use strict';
  const KEY='anime_card_rng_boss_event_v1',MODE='boss-event',CARD_ID='boss-event-alucard';
  const TYPES=Object.freeze({
    alucard:Object.freeze({name:'Alucard Event',coinName:'Alucard Event Coins',bossHp:66666,bossAtk:6666,cardId:CARD_ID}),
    lucius:Object.freeze({name:'Lucius Event',coinName:'Lucius Event Coins',bossHp:100000,bossAtk:5000,cardId:'boss-event-lucius'}),
    gomen:Object.freeze({name:'Gomen Event',coinName:'Gomen Coins',bossHp:88888,bossAtk:8888,cardId:'gojo-revice',itemId:'gojo_eye'}),
    ragna:Object.freeze({name:'Ragna Event',coinName:'Ragna Event Coins',bossHp:150000,bossAtk:15000,cardId:'boss-event-ragna'}),
    pride:Object.freeze({name:'Pride Boss Event',coinName:'Pride Coins',bossHp:400000,bossAtk:20000,cardId:'escanor-the-one',dropCardId:'meliodas',itemId:'pride_sun'})
  });
  const offers=type=>type==='gomen'?[...SHOP,{id:'gojo_eye',cost:888888},{id:'equipment_infinity_eye',cost:888888},{id:'shibuya_raid_key',cost:10}]:type==='lucius'?[...SHOP,{id:'sea_valkyrie',cost:4000},{id:'spirit_crown',cost:4400}]:TYPES[type]?SHOP:[];
  const SHOP=Object.freeze(['rich_potion','exp_potion','lucky_potion','speed_potion','speed_battle_potion'].map(id=>Object.freeze({id,cost:id==='speed_battle_potion'?25:10})));
  const LEVEL_GROWTH=.075;
  const object=v=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
  const integer=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
  const difficulty=n=>Math.max(1,Math.min(1000,Math.floor(Number(n)||1)));
  const randomUnit=random=>Math.max(0,Math.min(1-Number.EPSILON,Number(random())||0));
  const fresh=()=>({version:1,sequence:0,events:Object.fromEntries(Object.keys(TYPES).map(type=>[type,{coins:0,difficulty:1,wins:0}])),activeAttempt:null,pendingReward:null});
  const coinRange=d=>host.RaidSystem.coinRange(d);
  const cardChance=(d,type='alucard')=>type==='gomen'?0:type==='pride'?.0001+.0099*(difficulty(d)-1)/999:type==='ragna'?.001+.009*(difficulty(d)-1)/999:(type==='lucius'?.005:.006)+(type==='lucius'?.045:.054)*(difficulty(d)-1)/999;
  const itemChance=(d,type='gomen')=>type==='pride'?.0001+.0299*(difficulty(d)-1)/999:.008+.072*(difficulty(d)-1)/999;
  const relicChance=(d,type='alucard')=>type==='alucard'?.01+.19*(difficulty(d)-1)/999:0;
  const dropChance=(d,type='alucard')=>TYPES[type]?.itemId?itemChance(d,type):cardChance(d,type);
  function dropTable(type,d){
    const def=TYPES[type];if(!def)return [];
    return [{kind:'card',id:def.dropCardId||def.cardId,chance:cardChance(d,type)},{kind:'item',id:def.itemId,chance:def.itemId?itemChance(d,type):0},{kind:'relic',id:'jackal_guns',chance:relicChance(d,type)}].filter(row=>row.id&&row.chance>0);
  }
  function validAttempt(a) {return object(a)&&typeof a.id==='string'&&/^\d+_\d+$/.test(a.id)&&Object.hasOwn(TYPES,a.type)&&integer(a.difficulty,1,1000)&&integer(a.startedAt);}
  function validSave(v) {
    if(!object(v)||v.version!==1||!integer(v.sequence)||!object(v.events)||!object(v.events.alucard)||Object.keys(v.events).some(type=>!Object.hasOwn(TYPES,type)))return false;
    if(v.gomenRaidMigrated!==undefined&&typeof v.gomenRaidMigrated!=='boolean')return false;
    for(const e of Object.values(v.events)) if(!object(e)||!integer(e.coins)||!integer(e.wins)||!integer(e.difficulty,1,1000))return false;
    if(v.activeAttempt!==null&&!validAttempt(v.activeAttempt))return false;
    const p=v.pendingReward;if(p===null)return true;
    if(!validAttempt(p)||!object(v.events[p.type])||!v.activeAttempt||p.id!==v.activeAttempt.id||p.type!==v.activeAttempt.type||p.startedAt!==v.activeAttempt.startedAt||p.difficulty!==v.activeAttempt.difficulty)return false;
    const range=coinRange(p.difficulty);
    if(!integer(p.baseCoins,range.min,range.max)||!Number.isFinite(p.dropMultiplier)||p.dropMultiplier<1||p.dropMultiplier>host.InventorySystem.MAX_KNOWN_DROP_MULTIPLIER)return false;
    const exact=Number((p.baseCoins*p.dropMultiplier).toFixed(8));
    if(!integer(p.coins,Math.floor(exact),Math.ceil(exact)))return false;
    if(p.item!==undefined&&p.item!==null&&(!TYPES[p.type].itemId||!object(p.item)||p.item.id!==TYPES[p.type].itemId||!integer(p.item.quantity,1,Math.ceil(host.InventorySystem.MAX_KNOWN_DROP_MULTIPLIER))))return false;
    if(p.relic!==undefined&&p.relic!==null&&(p.type!=='alucard'||!object(p.relic)||!/^relic_[a-f0-9]{32}$/.test(p.relic.id)||p.relic.roll?.kind!=='jackal_guns'||!host.RelicSystem?.validRoll(p.relic.roll)))return false;
    return p.card===null||(cardChance(p.difficulty,p.type)>0&&object(p.card)&&p.card.cardId===(TYPES[p.type].dropCardId||TYPES[p.type].cardId)&&Array.isArray(p.card.mutationIds)&&p.card.mutationIds.length<=2&&new Set(p.card.mutationIds).size===p.card.mutationIds.length&&p.card.mutationIds.every(id=>typeof id==='string'&&Object.hasOwn(host.MUTATION_BY_ID,id)));
  }
  function load(){try{const saved=JSON.parse(host.localStorage.getItem(KEY)||'null');return validSave(saved)?saved:fresh();}catch(_){return fresh();}}
  let data=load(),bridge={};
  // Legacy shared balance belongs entirely to Alucard. New types start empty.
  for(const type of Object.keys(TYPES)) data.events[type] ||= {coins:0,difficulty:1,wins:0};
  if(!data.pendingReward)data.activeAttempt=null;
  function persist(){try{host.localStorage.setItem(KEY,JSON.stringify(data));host.CloudSaveSystem?.markDirty();return true;}catch(_){return false;}}
  persist();
  function migrateGomen(){
    if(data.gomenRaidMigrated)return true;
    const legacy=host.RaidSystem.legacyGomenProgress();
    if(!legacy.ready)return false;
    const before=JSON.parse(JSON.stringify(data)),entry=data.events.gomen;
    // Wallet + one-time flag commit atomically in this store. Archived Raid data
    // stays readable for old .acrsave imports but cannot be spent or played.
    if(entry.coins>Number.MAX_SAFE_INTEGER-legacy.coins||entry.wins>Number.MAX_SAFE_INTEGER-legacy.wins)return false;
    entry.coins+=legacy.coins;entry.wins+=legacy.wins;
    if(before.events.gomen.wins===0&&before.events.gomen.coins===0)entry.difficulty=legacy.difficulty;
    data.gomenRaidMigrated=true;
    if(persist())return true;data=before;return false;
  }
  const rotation=now=>host.BossEventRotation.current(TYPES,now);
  const activeType=now=>rotation(now).type;
  function available(type=activeType()){return Boolean(TYPES[type]&&type===activeType()&&(type!=='gomen'||data.gomenRaidMigrated)&&!host.SandboxSystem?.active);}
  function canEnter(type=activeType()){return available(type)&&!data.pendingReward&&!data.activeAttempt&&data.sequence<Number.MAX_SAFE_INTEGER;}
  function setDifficulty(type,value){const e=data.events[type];if(!e||data.activeAttempt||data.pendingReward)return false;const before=e.difficulty;e.difficulty=difficulty(value);if(persist())return true;e.difficulty=before;return false;}
  function snapshot(type=activeType()){return {...data.events[type],available:available(type)};}
  function enemies(type=activeType(),d=data.events[type]?.difficulty){
    const definition=TYPES[type];if(!definition)return [];
    const native=host.ALL_CARDS.find(c=>c.id===definition.cardId);if(!native)throw Error('Thiếu thẻ Boss Event.');
    const level=difficulty(d),scale=1+(level-1)*LEVEL_GROWTH,stats={hp:Math.round(definition.bossHp*scale),atk:Math.round(definition.bossAtk*scale)};
    const card={...native,stats:{...stats}};
    return [{card,display:{name:`${native.name} • Event Boss`,image:native.image,...stats},mutations:[],hp:stats.hp,maxHp:stats.hp,atk:stats.atk,defeated:false,level,isBossEventEnemy:true}];
  }
  function start(battle,type=activeType()){
    if(battle?.mode!==MODE||battle.playerTeam?.length!==5||battle.enemyTeam?.length!==1||!canEnter(type))throw Error('Cần 5 thẻ và Boss Event đang mở trong chu kỳ 12 giờ hiện tại.');
    const before=JSON.parse(JSON.stringify(data));data.sequence++;
    const attempt={id:`${Date.now()}_${data.sequence}`,type,difficulty:data.events[type].difficulty,startedAt:Date.now(),rotationKey:rotation().key};
    data.activeAttempt=attempt;if(!persist()){data=before;throw Error('Không thể lưu lượt Boss Event.');}
    battle.bossEvent={...attempt,completed:false};return battle.bossEvent;
  }
  function rollCard(d,random=Math.random,type='alucard'){
    if(!TYPES[type]||cardChance(d,type)<=0)return null;
    if(randomUnit(random)>=cardChance(d,type))return null;
    // Unlike Raid secrets, Boss Event drops may grant another card/variant.
    return {cardId:TYPES[type].dropCardId||TYPES[type].cardId,mutationIds:(bridge.rollMutations?.()||[]).map(m=>typeof m==='string'?m:m.id)};
  }
  function commitPending(){
    const p=data.pendingReward;if(!p)return null;
    if(p.card&&bridge.grantCard?.(p.card,p.id)!==true)throw Error('Thẻ Boss Event đang chờ lưu; game sẽ thử khôi phục khi tải lại.');
    if(p.item&&!host.InventorySystem.grantOnce('boss_event_'+p.type,p.id,p.item.id,p.item.quantity))throw Error('Vật phẩm Boss Event đang chờ lưu; game sẽ thử khôi phục khi tải lại.');
    if(p.relic&&!host.RelicSystem.grantDropOnce(p.id,p.relic.id,p.relic.roll))throw Error('Jackal Guns reward is pending. Reload to retry saving.');
    const before=JSON.parse(JSON.stringify(data)),e=data.events[p.type],coins=Math.min(p.coins,Number.MAX_SAFE_INTEGER-e.coins);
    e.coins+=coins;e.wins=Math.min(Number.MAX_SAFE_INTEGER,e.wins+1);data.pendingReward=null;data.activeAttempt=null;
    if(!persist()){data=before;throw Error('Boss Event Coins đang chờ lưu; game sẽ thử khôi phục khi tải lại.');}
    return {won:true,type:p.type,difficulty:p.difficulty,coins,card:p.card,item:p.item||null,relic:p.relic||null,dropMultiplier:p.dropMultiplier};
  }
  function configure(options={}){bridge=options;if(data.pendingReward){try{commitPending();}catch(e){console.warn(e.message);}}if(!data.pendingReward&&!migrateGomen())console.warn('Gomen Coins đang chờ chuyển sang Boss Event; tải lại để khôi phục.');}
  function finish(battle,won,random=Math.random){
    const run=battle?.bossEvent;if(!run||run.completed)return null;
    if(won&&(!battle.enemyTeam?.some(u=>u.isBossEventEnemy&&u.card.id===TYPES[run.type]?.cardId)||battle.enemyTeam.some(u=>!u.defeated&&u.hp>0)))return null;
    if(data.pendingReward){if(data.pendingReward.id!==run.id)throw Error('Có phần thưởng Boss Event khác đang chờ lưu.');const result=commitPending();run.completed=true;return result;}
    if(!data.activeAttempt||data.activeAttempt.id!==run.id)return null;
    if(!won){const before=data.activeAttempt;data.activeAttempt=null;if(!persist()){data.activeAttempt=before;throw Error('Không thể lưu kết quả Boss Event.');}run.completed=true;return {won:false,type:run.type,difficulty:run.difficulty,coins:0,card:null,dropMultiplier:1};}
    const range=coinRange(run.difficulty),baseCoins=range.min+Math.floor(randomUnit(random)*(range.max-range.min+1));
    data.pendingReward={...data.activeAttempt,baseCoins,dropMultiplier:host.InventorySystem.getDropMultiplier(battle),coins:host.InventorySystem.scaleDrop(baseCoins,random,battle),card:rollCard(run.difficulty,random,run.type)};
    if(run.type==='alucard')data.pendingReward.relic=randomUnit(random)<relicChance(run.difficulty)?{id:'relic_'+host.OnlineUtils.token(),roll:host.RelicSystem.roll('jackal_guns',random)}:null;
    if(TYPES[run.type].itemId)data.pendingReward.item=randomUnit(random)<itemChance(run.difficulty,run.type)?{id:TYPES[run.type].itemId,quantity:1}:null;
    if(!persist()){data.pendingReward=null;throw Error('Không thể lưu phần thưởng Boss Event.');}
    const result=commitPending();run.completed=true;return result;
  }
  function abort(battle){if(battle?.bossEvent&&!battle.bossEvent.completed&&!data.pendingReward){try{finish(battle,false);}catch(e){console.warn(e.message);}}}
  function purchase(type,id,quantity=1){
    const e=data.events[type],offer=offers(type).find(o=>o.id===id);
    if(!e||!offer||(type==='gomen'&&!data.gomenRaidMigrated)||data.pendingReward)return false;
    return host.ShopBulkSystem.purchase({key:KEY,id,cost:offer.cost,balance:e.coins,count:quantity,
      setBalance:value=>{e.coins=value;return persist();}});
  }
  function renderShop(grid,type=activeType(),onChange=()=>{}){
    if(!grid||!TYPES[type])return;grid.replaceChildren();const doc=grid.ownerDocument;
    for(const offer of offers(type)){
      const item=host.InventorySystem.getItem(offer.id),box=doc.createElement('article');box.className='module-item';
      const name=doc.createElement('strong');name.textContent=`${item.icon} ${item.name}`;
      const text=doc.createElement('p');text.textContent=item.description;
      const button=doc.createElement('button');button.type='button';button.textContent=`${offer.cost} ${TYPES[type].coinName}`;button.disabled=host.ShopBulkSystem.blocked||Boolean(data.pendingReward)||(type==='gomen'&&!data.gomenRaidMigrated);
      button.addEventListener('click',()=>{if(purchase(type,offer.id,host.ShopBulkSystem.requested(grid)))onChange();else host.alert('Không thể mua vật phẩm Boss Event.');});if(item.image){const image=doc.createElement('img');image.src=item.image;image.alt=item.name;image.width=48;image.height=48;image.loading='lazy';box.append(image);}box.append(name,text,button);grid.append(box);
    }
  }
  function reset(){data={...fresh(),gomenRaidMigrated:true};persist();}
  host.BossEventSystem=Object.freeze({KEY,MODE,CARD_ID,TYPES,SHOP,offers,LEVEL_GROWTH,validSave,coinRange,cardChance,itemChance,relicChance,dropChance,dropTable,rotation,activeType,available,canEnter,setDifficulty,snapshot,enemies,start,rollCard,finish,abort,configure,purchase,renderShop,totalWins:()=>Object.values(data.events).reduce((sum,e)=>Math.min(Number.MAX_SAFE_INTEGER,sum+e.wins),0),reset,flush:persist});
})(window);
