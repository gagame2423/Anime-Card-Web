/* Pure Portal rules: no storage, UI or network writes. */
(function(host){
 'use strict';
 const MULTIPLIERS=Object.freeze({1:1,2:4,3:8.4,4:16,5:40,secret:200});
 const BASE=Object.freeze([{id:'tower-champion-sugar',hp:10000,atk:1420},{id:'android-21',hp:20000,atk:3000},{id:'golden-frieza',hp:55000,atk:5500},{id:'broly',hp:100000,atk:12450}].map(Object.freeze));
 const ELEMENTS=Object.freeze(['Fire','Water','Nature','Electric','Dark','Holy']),CATEGORIES=Object.freeze(['DragonWarrior','Hero']);
 const TYPES=Object.freeze({namek:Object.freeze({name:'Namek Portal',image:'assets/items/nportals.png',categories:CATEGORIES,maxBonus:100,food:'senzu_bean',foodName:'Senzu Beans',card:'broly',cardName:'Broly',base:BASE}),slime:Object.freeze({name:'Slime Portal',image:'assets/items/slportal.png',categories:['Swordman','Isekai','Magician','Hero'],maxBonus:200,food:'slime_dessert',foodName:'Slime Dessert',card:'yuuki-kagurazaka',cardName:'Yuuki Kagurazaka',base:[{id:'diablo',hp:20000,atk:1500},{id:'benimaru-jura',hp:35000,atk:4000},{id:'veldora',hp:70000,atk:7500},{id:'rimuru-demon-lord',hp:200000,atk:17500}]})});
 function typeOf(value){const type=typeof value==='string'?value:value?.metadata?.portal?.type||value?.portal?.type||value?.type;if(Object.hasOwn(TYPES,type))return type;return /^portal_slime_/.test(value?.id||'')||/^Slime Portal\b/i.test(value?.name||'')?'slime':'namek';}
 const definition=p=>TYPES[typeOf(p)];
 const image=value=>definition(value).image;
 function renderIcon(node,value){if(!node)return;node.hidden=false;node.src=image(value);node.alt=definition(value).name;}
 const clone=value=>JSON.parse(JSON.stringify(value));
 const tierName=tier=>tier==='secret'?'Secret':'Tier '+tier;
 const tierRank=tier=>tier==='secret'?6:Number(tier)||0;
 const turnMs=(at=Date.now())=>host.InventorySystem?.combatTurnMs?.(2000,at)===1000?1000:2000;
 // Tier progression always uses the same Portal type and retains attempts.
 function advanceTarget(previous,current,owned,summary={}){
  if(!previous||summary.won===false&&summary.remaining<=1)return null;
  if(current&&current.attempts<=1)return null;
  const next=(owned||[]).filter(p=>p.type===previous.type&&p.attempts>1&&tierRank(p.tier)>tierRank(previous.tier))
    .sort((a,b)=>tierRank(a.tier)-tierRank(b.tier)||Number(b.id===current?.id)-Number(a.id===current?.id)||b.attempts-a.attempts||a.id.localeCompare(b.id));
  if(summary.won!==false&&next.length)return next[0];
  return current&&current.attempts>1?current:null;
 }
 const pick=(rows,random)=>rows[Math.min(rows.length-1,Math.floor(random()*rows.length))];
 const integer=(min,max,random=Math.random)=>min+Math.floor(Math.max(0,Math.min(1-Number.EPSILON,random()))*(max-min+1));
 const validPortal=p=>Boolean(p&&Object.hasOwn(TYPES,p.type)&&Object.hasOwn(MULTIPLIERS,p.tier)&&Number.isInteger(p.attempts)&&p.attempts>=1&&p.attempts<=5&&ELEMENTS.includes(p.element)&&definition(p).categories.includes(p.category)&&Number.isInteger(p.bonus)&&p.bonus>=50&&p.bonus<=definition(p).maxBonus);
 function create(id,tier=1,random=Math.random,type='namek'){if(!Object.hasOwn(TYPES,type))throw Error('Unknown Portal type.');const d=TYPES[type];return {id,type,tier,attempts:5,element:pick(ELEMENTS,random),category:pick(d.categories,random),bonus:integer(50,d.maxBonus,random)};}
 function item(p){return {id:p.id,name:definition(p).name+' · '+tierName(p.tier),description:`${p.attempts}/5 attempts · Enemy Element: ${p.element} · ${p.category} cards gain +${p.bonus}% HP/ATK. Enemy stats x${MULTIPLIERS[p.tier]}. Open from Storage → Portals.`,type:'portal',tier:p.tier==='secret'?'secret':p.tier>=4?'mythic':p.tier>=2?'epic':'rare',icon:'🌀',image:definition(p).image,quantity:1,metadata:{portal:clone(p),source:p.type==='slime'?'Every 5 cleared Normal/Material Time Trial rooms (EXP excluded): 80% for Tier 1–2. Tier 5: 1% Secret.':'Normal Time Trial room victory: 20% for Tier 1. Tier 5 victory: 1% for a Secret Portal.'}};}
 function beanRange(tier,type='namek'){const depth=tier==='secret'?4:tier-1;return type==='slime'?{min:Math.round(1+depth*11/4),max:Math.round(5+depth*19/4)}:{min:Math.round(1+depth*9/4),max:Math.round(3+depth*17/4)};}
 function rewardChances(tier,party=false){const n=Number(tier);return {card:tier==='secret'?(party ? .10 : 1):0,upgrade:Number.isInteger(n)&&n>=1&&n<5 ? .50 : 0,secretPortal:n===5 ? .01 : 0};}
 function slots(size,index){if(![2,3,4].includes(size)||index<0||index>=size)return 0;return size===2?2:size===3&&index===0?2:1;}
 function unit(wire,owner){
  const card=host.ALL_CARDS.find(c=>c.id===wire?.cardId);
  if(!card||!Number.isInteger(wire.level)||wire.level<1||wire.level>1000||!Array.isArray(wire.mutationIds)||wire.mutationIds.length>2||new Set(wire.mutationIds).size!==wire.mutationIds.length||wire.mutationIds.some(id=>!host.MUTATION_BY_ID[id]))throw Error('Invalid Portal card selection.');
  const P=host.StatPotential,statPotential=wire.statPotential===undefined?P.ZERO_STATS:wire.statPotential;
  if(!P.validStats(statPotential))throw Error('Invalid Portal Stat Potential.');
  const level=host.CardLevelSystem.normalizeLevel(wire.level),scale=host.CardLevelSystem.statMultiplier(level);
  const stats=P.statsAt(card,scale,host.MutationSystem.factors(wire.mutationIds),statPotential),hp=Math.max(1,stats.hp),attack=Math.max(1,stats.atk);
  if(wire.relic!==undefined&&wire.relic!==null&&!host.RelicSystem.validRoll(wire.relic))throw Error('Invalid Portal Relic.');
  if(wire.mimicPool!==undefined&&(card.id!=='gumball'||!host.PassiveSystem.validMimicPool(wire.mimicPool)))throw Error('Invalid Portal mimic pool.');
  if(wire.artifact!=null&&(!host.ArtifactSystem.validRoll(wire.artifact)||!host.ArtifactSystem.compatible(card,wire.artifact)))throw Error('Invalid Portal Artifact.');
  return host.ArtifactSystem.applyToUnit(host.RelicSystem.applyToUnit({card:clone(card),progressCardId:card.id,statPotential:[...statPotential],display:{name:card.name,hp,atk:attack,image:card.image},level,mutations:wire.mutationIds.map(id=>host.MUTATION_BY_ID[id]),hp,maxHp:hp,atk:attack,defeated:false,portalOwnerId:owner,...(card.id==='gumball'?{mimicPool:wire.mimicPool||[]}: {})},wire.relic),wire.artifact);
 }
 function enemies(portal){if(!validPortal(portal))throw Error('Invalid Portal modifiers.');return definition(portal).base.map(row=>{const original=host.ALL_CARDS.find(c=>c.id===row.id);if(!original)throw Error('Missing Portal opponent.');const hp=Math.round(row.hp*MULTIPLIERS[portal.tier]),atk=Math.round(row.atk*MULTIPLIERS[portal.tier]);const card={...clone(original),element:portal.element};return {card,display:{name:card.name,image:card.image,hp,atk},level:1,mutations:[],hp,maxHp:hp,atk,defeated:false,isPortalEnemy:true};});}
 function generator(seed){let value=seed>>>0;return ()=>{value=(value+0x6D2B79F5)>>>0;let t=Math.imul(value^value>>>15,1|value);t^=t+Math.imul(t^t>>>7,61|t);return ((t^t>>>14)>>>0)/4294967296;};}
 function createCombat(players,portal,seed,options={}){
  const random=generator(seed),kills={},seen=new WeakSet(),worthiness=Object.create(null);
  function ownerOf(source){const visited=new Set();while(source&&!visited.has(source)){if(source.portalOwnerId)return source.portalOwnerId;visited.add(source);source=source.companionOwner||source.championOwner||source.expansionOwner||source.hermesOwner||source.questOwner||source.reaganOwner||source.shibuyaOwner||source.iskandarOwner;}return null;}
  let battle;
  const engine=host.PassiveSystem.createIsolated({random,getCardById:id=>host.ALL_CARDS.find(c=>c.id===id),isWeatherActive:name=>(options.weather||[]).includes(name),appendBattleLog:options.log,showBattleFloatingText:options.float,renderBattleStats:options.render,
   onTakedown:(bs,victim,source)=>{const credit=host.StatPotential.creditOriginal(bs,source,victim);if(!credit?.owner)return;const tally=worthiness[credit.owner] ||= Object.create(null);tally[credit.id]=(tally[credit.id]||0)+1;},
   onUnitDefeated:(bs,victim,source)=>{if(!bs.enemyTeam.includes(victim)||seen.has(victim))return;seen.add(victim);const owner=ownerOf(source);if(owner)kills[owner]=(kills[owner]||0)+1;}});
  battle={mode:'portal',portal:clone(portal),playerTeam:players,enemyTeam:enemies(portal),playerIndex:0,enemyIndex:0,turn:'player',finished:false,isBattling:true,championChoices:{aqua:'hp'}};
  // The modifier is part of the starting stat base and is applied once, before passive buffs.
  for(const u of players)if(host.CategorySystem.has(u,portal.category)){u.hp=u.maxHp=Math.round(u.maxHp*(1+portal.bonus/100));u.atk=Math.round(u.atk*(1+portal.bonus/100));Object.assign(u.display,{hp:u.maxHp,atk:u.atk});}
  options.prepare?.(battle,engine);engine.beginBattle(battle);
  const finish=winner=>{if(winner){battle.finished=true;battle.isBattling=false;battle.portalWinner=winner;}return winner;};
  finish(engine.checkBattleWinner(battle));
  function step(){if(battle.finished)return battle.portalWinner;const result=engine.resolveTurn(battle);return finish(result.winner||engine.checkBattleWinner(battle));}
  function digest(){return host.OnlineUtils.stable({turn:battle.turn,count:battle.turnCount||0,winner:battle.portalWinner||'',kills,teams:[battle.playerTeam,battle.enemyTeam].map(line=>line.map(u=>({id:u.card.id,hp:u.hp,maxHp:u.maxHp,atk:u.atk,dead:Boolean(u.defeated),potential:u.statPotential||null,artifact:u.artifact||null,shield:u.passiveState?.shield||0,attacks:u.passiveState?.ownAttackCount||0,status:[u.passiveState?.stunTurns||0,u.passiveState?.freezeTurns||0]})))});}
  return Object.freeze({battle,engine,kills,worthiness,step,digest});
 }
 host.PortalRules=Object.freeze({MULTIPLIERS,BASE,ELEMENTS,CATEGORIES,TYPES,definition,typeOf,image,renderIcon,integer,tierName,tierRank,turnMs,advanceTarget,validPortal,create,item,beanRange,rewardChances,slots,unit,enemies,generator,createCombat});
})(window);
