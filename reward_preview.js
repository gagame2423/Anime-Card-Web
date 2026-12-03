/* Read-only reward previews. Rows reference the same registries and odds
   functions as the settlement modules; rendering never rolls or grants loot. */
(function(host){
 'use strict';
 const doc=host.document,I=()=>host.InventorySystem,R=()=>host.RaidSystem,B=()=>host.BossEventSystem;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const number=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:6});
 const percent=n=>Number.isFinite(n)?number(n*100)+'%':'';
 const rangeText=r=>r.min===r.max?number(r.min):number(r.min)+'–'+number(r.max);
 const card=id=>host.ALL_CARDS.find(c=>c.id===id);
 const currency=(id,chance=1,amount='',note='')=>({kind:'currency',id,chance,amount,note});
 const item=(id,chance=1,amount='',note='')=>({kind:'item',id,chance,amount,note});
 const bread=()=>item('bread',1,'1–3 base','Victory · quantity scales with Drop Multiplier');
 const rowsWith=(rows,extra)=>[...rows,...extra];
 const virtual={
  vnd:{name:'VNĐ',icon:'💵',tier:'rare',description:'Account currency earned according to the battle reward formula. Spend on upgrades and equipment.'},
  exp:{name:'Card EXP',icon:'✦',tier:'epic',description:'Applied to eligible card levels. Normal battles award EXP per unique original lineup card; training converts damage to EXP.'},
  tower_coins:{name:'Tower Coins',icon:'🪙',tier:'legendary',description:'Earned on a cleared Tower floor. Spend in Tower Shop.'},
  trial_shards:{name:'Time Trial Shards',icon:'◆',tier:'rare',description:'Earned per original defeated enemy in Normal Time Trial. Spend in Time Trial Shop.'},
  spooky_coins:{name:'Spooky Coins',icon:'🎃',tier:'legendary',description:'Earned per eligible kill and wave victory. Spend in Spooky Shop.'},
  elo:{name:'Elo',icon:'♜',tier:'legendary',description:'Ranked placement adjusts Elo; positive Online Multiplayer Elo gains use the current online bonus.'}
 };
 function describe(row){
  if(row.kind==='artifact'){const d=host.ArtifactSystem.defOf(row.roll);return d&&host.ArtifactSystem.validRoll(row.roll)?{...d,category:'Artifact',grade:row.roll.grade,description:host.ArtifactSystem.describe(row.roll)+'\nCompatible unit · '+d.target}:null;}
  if(row.kind==='card'){const c=card(row.id);return c?{...c,tier:c.rarity,categoryLabel:'Card',icon:'✦'}:null;}
  if(row.kind==='relic'){const d=host.RelicSystem.DEFINITIONS.find(r=>r.kind===row.id);return d?{...d,tier:row.roll?.rarity||'legendary',category:'Relic',icon:'◆',description:d.unique}:null;}
  if(row.kind==='portal'){const d=host.PortalRules.TYPES[row.id];return d?{name:d.name+(row.tier!=null?' · '+host.PortalRules.tierName(row.tier):''),image:d.image,tier:row.tier==='secret'?'secret':Number(row.tier)>=4?'mythic':'epic',icon:'🌀',category:'Portal',description:'Open from Storage → Portals. Five attempts; each failed hosted attempt uses one. Tier and modifiers determine enemies and rewards.'}:null;}
  if(row.kind==='currency'){
   let d=virtual[row.id];if(!d&&row.id.startsWith('raid:')){const type=R().TYPES[row.id.slice(5)];if(type)d={name:type.coinName,icon:'🪙',tier:'legendary',description:'Spend in the matching Raid Shop or upgrade that Raid team.'};}
   if(!d&&row.id.startsWith('boss:')){const type=B().TYPES[row.id.slice(5)];if(type)d={name:type.coinName,icon:'🪙',tier:'legendary',description:'Spend in the matching Boss Event Shop.'};}
   return d?{...d,category:'Currency'}:null;
  }
  const d=I().getItem(row.id);return d?{...d,category:d.type==='exp_food'?'EXP Food':d.type==='ticket'?'Entry Key / Ticket':d.type==='material'&&row.id==='gems'?'Currency':d.type.replace(/_/g,' ')}:null;
 }
 function rift(type,guaranteed=false){
  const current=host.RiftSystem.specialDrops(type,guaranteed),alternative=host.RiftSystem.specialDrops(type,!guaranteed);
  return [item('rift_shard',1,'1–5 base','Victory · quantity scales'),...current.map((row,i)=>({...row,note:guaranteed?'One weighted guaranteed special reward':'Independent natural victory roll',altChance:alternative[i].chance,altLabel:guaranteed?'Natural':'With Guarantee Shard'}))];
 }
 function portal(p,entry=null){
  if(!p||!host.PortalRules.validPortal(p))return [];
  const P=host.PortalRules,d=P.definition(p),range=P.beanRange(p.tier,p.type),rates=P.rewardChances(p.tier,entry==='party'),rows=[item(d.food,1,rangeText(range)+' base','On victory · Host/Guest and MVP quantity rules')];
  if(rates.card)rows.push({kind:'card',id:d.card,chance:rates.card,note:entry==='party'?'Per player in Party':entry==='solo'?'Solo clear':'Solo clear',...(entry===null?{altChance:P.rewardChances(p.tier,true).card,altLabel:'Party'}:{})});
  if(rates.upgrade&&!(entry==='party'&&host.PortalParty?.active&&!host.PortalParty.isHost))rows.push({kind:'portal',id:p.type,tier:Number(p.tier)+1,chance:rates.upgrade,note:'Upgrade the host’s portal on victory'});
  if(rates.secretPortal)rows.push({kind:'portal',id:p.type,tier:'secret',chance:rates.secretPortal,note:'On Tier 5 victory'});
  return rows;
 }
 function arena(ctx={}){
  const mode=ctx.mode||'4v4',type=ctx.type,d=ctx.difficulty||1,rows=[];
  if(mode==='raid')return rowsWith([currency('raid:'+type,1,rangeText(R().coinRange(d))+' base','Victory · quantity scales'),...R().dropTable(type,d)],[bread()]);
  if(mode==='boss-event')return rowsWith([currency('boss:'+type,1,rangeText(B().coinRange(d))+' base','Victory · quantity scales'),...B().dropTable(type,d)],[bread()]);
  if(mode==='rift')return [...rift(type,ctx.guaranteed),bread()];
  if(mode==='spooky-hunt'){
   const S=host.SpookySystem,w=ctx.wave||S.snapshot().wave;
   rows.push(currency('spooky_coins',1,rangeText(S.coinRange(w,true))+' base','Per eligible kill'),currency('spooky_coins',1,rangeText(S.coinRange(w))+' base','Wave victory'),bread());
   for(const row of S.dropTable(50))rows.push({...row,chance:w===50?row.chance:0,note:w===50?'Independent final-wave victory roll':percent(row.chance)+' on Wave 50 only'});
   return rows;
  }
  if(host.TimeTrialSystem.isMode(mode)){
   const T=host.TimeTrialSystem,room=ctx.room||T.currentRoom(mode);
   if(T.isExp(mode))rows.push(currency('exp',1,'Damage × 0.15','Complete the five-minute training attempt'));
   else if(mode==='material-time-trial')rows.push(...host.MaterialSystem.ITEMS.map(m=>item(m.id,m.chance,'1 base',m.element?'Per '+m.element+' enemy defeated':'Per original enemy defeated')));
   else rows.push(currency('trial_shards',1,rangeText(T.shardRange(room))+' base','Per minion defeated'),currency('trial_shards',1,rangeText(T.shardRange(room,true))+' base','Per boss defeated'));
   rows.push(...host.PortalsSystem.trialDropPreview(mode),item(R().AKATSUKI_KEY.id,ctx.ninja?R().AKATSUKI_KEY_RATE:0,'1 base',ctx.ninja?'Victory with a starting Ninja':'30% on victory with a starting Ninja'),bread());
   return rows;
  }
  if(mode==='tower'){
   const floor=ctx.floor||1,tower=host.TowerSystem;
   rows.push(currency('tower_coins',1,rangeText(tower.previewRewards(floor))+' base','Floor victory · quantity scales'),currency('vnd',1,'Damage / 10','Combined damage · money bonuses apply'));
   for(const c of tower.getFloorRewardCards(host.ALL_CARDS,ctx.towerType||'normal')){
    const target=c.towerFloor||100,eligible=floor>=target&&!ctx.claimed?.(c.id);
    rows.push({kind:'card',id:c.id,chance:eligible?1:0,note:eligible?'First clear / achievement reward':'One-time Floor '+target+' champion'});
   }
  }else if(['1v1','4v4'].includes(mode)){
   rows.push(currency('vnd',1,'Scaled','Victory'),currency('exp',1,'Scaled','Victory · eligible card levels'),
    item(R().KEY_ITEM.id,R().MARINE_KEY_RATE,'1 base','Victory'),item(R().GRAIL_KEY.id,R().FATE_KEY_RATE,'1 base','Per eligible Fate enemy defeated'),
    item(R().SHIBUYA_KEY.id,ctx.malevolent?1:0,'1 base',ctx.malevolent?'Malevolent active · win or loss':'100% if Malevolent at battle completion'));
  }else return [];
  return [...rows,...I().potionDropTable(ctx.dropStat||0),bread()];
 }
 function infinity(wave=1,best=0){return [item('star_orb',1,rangeText(host.InfinityRules.orbRange(wave))+' base','Every cleared wave · scales with Drop Multiplier'),{...item('star_orb',null,best?number(best*100):'Best wave × 100','Weekly reset · reward if previous-week best > 0'),badge:'WEEKLY'}];}
 function sailing(){return host.SailingRules.TREASURE_REWARDS.map(t=>({kind:'item',id:'treasure_chest',chance:null,badge:'RANK '+(t.min===t.max?t.min:t.min+'–'+t.max),amount:t.label,note:t.min>=16?'Consolation requires a full day or victory':'Placement payout at voyage completion'}));}
 function ball(ctx={}){return [item('gems',5/6,'0–5','Chance of at least 1 Gem · each quantity 0–5 equally likely'),...arena({...ctx,mode:ctx.mode||'4v4'})];}
 function autochess(){const table=host.AutoChessSystem.PLACEMENT_REWARDS,span=i=>rangeText({min:Math.min(...table.map(r=>r[i])),max:Math.max(...table.map(r=>r[i]))});return [currency('vnd',1,span(0)+' base','By rank · money multiplier'),item('star_orb',1,span(1)+' base','By rank · Drop Multiplier'),{...item('gems',null,span(2),'By rank · Online match doubles Gems'),badge:'BY RANK'}, {...currency('elo',null,'By rank','Ranked: positive Online Elo gains ×3'),badge:'BY RANK'}];}
 const rarity=value=>({common:'#a8b8c7',uncommon:'#68d6c2',rare:'#73b4ff',epic:'#b99bff',legendary:'#e8bc70',mythic:'#f08aab',secret:'#fff0be'})[String(value).toLowerCase()]||'#a8b8c7';
 function art(d,cls=''){
  if(host.ChristmasEvent?.ITEMS.some(item=>item.id===d.id))return '<span class="reward-art '+cls+'">'+host.ChristmasView.icon(d.id)+'</span>';
  const potion=I().POTIONS[d.id],fallback=potion?'<i class="potion-bottle'+(I().SUPER_BASE[d.id]?' is-super':'')+'" data-potion-stat="'+esc(potion.stat)+'"></i>':esc(d.icon||'◆');
  return '<span class="reward-art '+cls+'"><span class="reward-art-fallback"'+(d.image?' hidden':'')+'>'+fallback+'</span>'+(d.image?'<img src="'+esc(d.image)+'" alt="" loading="lazy" decoding="async">':'')+'</span>';
 }
 function rate(row){return row.badge||((row.quantity!==undefined)?'×'+number(row.quantity):Number.isFinite(row.chance)?percent(row.chance):'CONDITIONAL');}
 const views=new WeakMap(),bound=new WeakSet();
 function render(root,rows,options={}){
  if(!root)return;
  if(!bound.has(root)){bound.add(root);root.addEventListener('click',event=>{const button=event.target?.closest?.('[data-reward-index]');if(!button||!root.contains(button))return;const data=views.get(root)?.rows[Number(button.dataset.rewardIndex)];if(data)inspect(data.row,button);});
   root.addEventListener('error',fallback,true);}
  const resolved=(rows||[]).map(row=>({row,d:describe(row)})).filter(o=>o.d);
  const signature=JSON.stringify([resolved.map(({row,d})=>[row,d.name,d.image,d.tier]),options.title,options.note]);
  root.hidden=!resolved.length;
  const prior=views.get(root);if(prior?.signature===signature)return;
  if(!resolved.length){root.replaceChildren();views.set(root,{signature,rows:[]});return;}
  const title=options.title||'Potential Drops';
  root.innerHTML=`<header class="reward-preview-head"><div><span>REWARD INTELLIGENCE</span><h3>${esc(title)}</h3></div><small>Click to inspect</small></header>${options.note?'<p class="reward-preview-note">'+esc(options.note)+'</p>':''}<div class="reward-preview-grid">${resolved.map(({row,d},i)=>`<button type="button" class="reward-tile ${row.kind==='card'?'is-card':''}" data-reward-index="${i}" data-reward-id="${esc(row.id)}" aria-label="${esc(d.name+' · '+rate(row)+(row.note?' · '+row.note:''))}" style="--reward-rarity:${rarity(d.tier||d.rarity)}">
    <span class="reward-tile-art">${art(d)}<strong class="reward-rate">${esc(rate(row))}</strong></span><span class="reward-tile-name">${esc(d.name)}</span>${row.amount?'<small class="reward-amount">'+esc(row.amount)+'</small>':''}${row.altChance!==undefined?'<small class="reward-alt">'+esc(row.altLabel+': '+percent(row.altChance))+'</small>':''}${row.note?'<small class="reward-note">'+esc(row.note)+'</small>':''}</button>`).join('')}</div>`;

  views.set(root,{signature,rows:resolved});
 }
 function fallback(event){if(event.target?.tagName==='IMG'){event.target.hidden=true;const node=event.target.parentElement?.querySelector('.reward-art-fallback');if(node)node.hidden=false;}}
 const modal=doc.getElementById('rewardInspectModal');let returnFocus=null,wasInert=false;
 function evolutionRows(id){
  const recipes=host.EvolutionSystem.RECIPES.filter(r=>r.itemId===id);
  if(!recipes.length)return '';
  return '<section class="reward-inspect-section"><h3>Evolution Recipes</h3>'+recipes.map(r=>{const from=card(r.baseId),to=card(r.id);return !from||!to?'':`<div class="reward-evolution"><figure>${art({...from,icon:'✦'})}<figcaption>${esc(from.name)}<small>Lv. ${r.level}+</small></figcaption></figure><div class="reward-evolution-arrow">→<small>×${number(r.itemCount||1)}</small></div><figure>${art({...to,icon:'✦'})}<figcaption>${esc(to.name)}<small>Lv. ${r.resultLevel||1}</small></figcaption></figure></div>`;}).join('')+'<p>Selected mutations are preserved according to the evolution recipe.</p></section>';
 }
 function inspect(row,button){
  const d=describe(row);if(!d||!modal)return false;
  if(!modal.open){returnFocus=button||doc.activeElement;wasInert=modal.inert;modal.inert=false;}
  const cardInfo=row.kind==='card',relic=row.kind==='relic';
  const grade=d.grade?'<b class="gv-grade" data-grade="'+esc(d.grade)+'">'+esc(d.grade)+'</b>':'';
  const details=cardInfo?`<div class="reward-stat-row"><div><small>BASE HP</small><b>${number(d.stats.hp)}</b></div><div><small>BASE ATK</small><b>${number(d.stats.atk)}</b></div></div><div class="reward-traits">${(d.category instanceof Array?d.category:card(d.id)?.category||[]).map(c=>'<span>'+esc(c)+'</span>').join('')}</div><section class="reward-inspect-section"><span class="reward-inspect-kicker">PASSIVE SKILL</span><h3>${esc(d.passive?.name||'None')}</h3><p>${esc(d.passive?.description||'No passive effect.')}</p></section>`:relic?'<section class="reward-inspect-section">'+host.RelicInspection.markup(row.roll||host.RelicSystem.template(row.id),{header:false,cards:host.RelicInspection.collection(),limit:4})+'<p>Relic quality is rolled separately using the standard Relic rarity rules.</p></section>':`<section class="reward-inspect-section"><h3>Usage</h3><p class="reward-usage">${esc(d.description||'Stored account reward.')}</p></section>${row.kind==='item'?evolutionRows(row.id):''}`;
  const sources=row.kind==='item'?host.StorageSystem.sources(row.id):[];
  modal.innerHTML=`<article class="reward-inspect-shell" style="--reward-rarity:${rarity(d.tier||d.rarity)}"><header><div><span class="reward-inspect-kicker">DROP INSPECTION</span><h2 id="rewardInspectTitle">${esc(d.name)}</h2></div><button type="button" data-reward-close aria-label="Close drop details">×</button></header><div class="reward-inspect-layout"><div class="reward-inspect-portrait">${art(d,cardInfo?'reward-card-portrait':'reward-item-portrait')}<span>${grade||esc(d.rarity||d.tier||'')}</span><strong>${esc(rate(row))}</strong></div><div class="reward-inspect-details"><div class="reward-inspect-badges"><span>${esc(cardInfo?d.rarity:d.category)}</span>${cardInfo?'<span>'+esc(d.element)+'</span>':''}${row.amount?'<span>'+esc(row.amount)+'</span>':''}</div><p class="reward-inspect-condition">${esc(row.note||'Victory reward')}${row.altChance!==undefined?' · '+esc(row.altLabel+': '+percent(row.altChance)):''}</p>${details}${sources.length?'<section class="reward-inspect-section"><h3>Acquisition & Sources</h3><ul>'+sources.map(source=>'<li>'+esc(source)+'</li>').join('')+'</ul></section>':''}</div></div><footer><span>Base values and listed reward conditions</span><button type="button" data-reward-close>Back</button></footer></article>`;
  if(!modal.open)modal.showModal();modal.querySelector('[data-reward-close]')?.focus({preventScroll:true});return true;
 }
 function close(){if(!modal?.open)return false;modal.close();modal.inert=wasInert;modal.replaceChildren();returnFocus?.isConnected&&returnFocus.focus({preventScroll:true});returnFocus=null;return true;}
 if(modal){modal.addEventListener('click',event=>{if(event.target?.closest?.('[data-reward-close]'))close();});modal.addEventListener('error',fallback,true);modal.addEventListener('cancel',event=>{event.preventDefault();close();});host.addEventListener('keydown',event=>{if(!modal.open)return;if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();close();}else if(!['Tab','Enter',' '].includes(event.key))event.stopPropagation();},true);}
 host.RewardPreview=Object.freeze({describe,arena,rift,portal,infinity,sailing,ball,autochess,render,inspect,close,percent,get active(){return modal?.open===true;}});
})(window);
