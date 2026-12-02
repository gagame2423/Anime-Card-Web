/* God Valley skills. An instance belongs to one isolated combat engine; card
   definitions and rolled Artifacts never carry mutable battle state. */
(function(host){
 'use strict';
 const LICH='the-lich',ROCK='rock-xebec',ROGER='gold-roger',BEARD='prime-whitebeard',
       LINLIN='charlotte-linlin',SHIKI='shiki',GARLING='figarland-garling';
 const IDS=Object.freeze([LICH,ROCK,ROGER,BEARD,LINLIN,SHIKI,GARLING]);
 const HOMIES=['Tree','Mushroom','Flower','Ghost'];
 const MIND=new Set(['hypnosisTurns','hypothesisTurns','shibuyaHypnosis','sinsHypnosisTurns','tensuraHypnosis','deadlightsHypnosis','akatsukiHypnosis']);
 const HOSTILE=new Set([...MIND,'stunTurns','freezeTurns','snailTurns','hindredTurns','fearTurns','spookyFrogTurns','deadlightsFearTurn',
  'weakenAttackTurns','weakenAttackPct','noDodgeTurns','noDodgeAgainstUnit','incomingVulnerabilityTurns','incomingVulnerabilityPct',
  'passiveSuppressionTurns','passiveSuppressedUntilDeath','passiveDisabled','akatsukiMiss','akatsukiHealBlock',
  'timeDilationPending','burn','bleed','poison','akatsukiPoison','akatsukiVoodoo']);
 const safeRound=v=>Math.round(v*10000)/10000;
 host.createGodValleySkills=function(api){
  const {has,alive,team,enemies,category,atk,random,rate,power,clock,deadline,runtime}=api;
  const actions=new WeakMap(),lastHit=new WeakMap(),auras=new WeakMap(),reduction=new WeakMap(),timers=new WeakMap(),follow=new WeakMap(),draining=new WeakSet();
  const state=(u,id)=>(api.scopeState(u,id).godValley ||= Object.create(null))[id] ||= {};
  const get=(u,id)=>u?.passiveState?api.scopeState(u,id).godValley?.[id]:null;
  const names={[LICH]:'Doom Aura',[ROCK]:'Rock Pirate',[ROGER]:'Pirate King',[BEARD]:'World Shattered',[LINLIN]:'Soul Fruit',[SHIKI]:'Float Fruit',[GARLING]:'Celestial Dragon'};
  const label=u=>u.display?.name||u.card?.name||'Unit';
  const log=(bs,u,id,msg)=>api.log('[PASSIVE] '+(names[id]||id)+' · '+msg,'passive',u,bs);
  const poolFor=(map,key,make)=>{let row=map.get(key);if(!row){row=make();map.set(key,row);}return row;};
  const opposing=(bs,u,v)=>u&&v&&team(bs,u)!==team(bs,v);
  const active=(u,id)=>alive(u)&&has(u,id)&&get(u,id)?.entered===true;
  const applies=(bs,u,v)=>alive(u)&&alive(v)&&opposing(bs,u,v)&&api.allowed(bs,u,v);
  const artifact=u=>host.ArtifactSystem?.validRoll(u?.artifact)&&host.ArtifactSystem.compatible(u,u.artifact)?u.artifact:null;
  const turns=(end,bs)=>bs&&end>0?Math.max(0,Math.ceil(end-clock(bs)-1e-7)):0;
  const entryTurns=(bs,u)=>turns(u?.passiveState?.gvMeteorEnd,bs);
  const wardTurns=(bs,u)=>turns(u?.passiveState?.gvWardEnd,bs);
  function blocked(bs,u,key){
   if(!u)return false;
   return (MIND.has(key)&&has(u,LICH))||
    (key==='stunTurns'&&has(u,ROGER)&&get(u,ROGER)?.attacks>=10)||
    (HOSTILE.has(key)&&wardTurns(bs,u)>0);
  }
  function timerOwner(bs,u){poolFor(timers,bs,()=>new Set()).add(u);}
  function meteorEntry(bs,u){
   const item=artifact(u),r=u.passiveState;
   if(!item||!r||r.gvMeteorEntered)return;
   r.gvMeteorEntered=true;r.gvMeteorEnd=deadline(bs,5);timerOwner(bs,u);
   api.stat(u,'atk','artifact:meteor',item.atkBonus/100,false);
   log(bs,u,'Genkotsu Meteor',label(u)+' gained +'+item.atkBonus+'% ATK and +'+item.critChance+'% Crit Chance for 5 turns.');
  }
  const crit=(bs,u)=>entryTurns(bs,u)>0?(artifact(u)?.critChance||0)/100:0;
  function dropTimed(bs,u,dispel=false){
   const r=u?.passiveState;if(!r)return;
   if(r.gvMeteorEnd&&(dispel||!entryTurns(bs,u))){
    r.gvMeteorEnd=0;api.stat(u,'atk','artifact:meteor',0,false);
    log(bs,u,'Genkotsu Meteor','Entry boost '+(dispel?'dispelled.':'expired.'));
   }
   if(r.gvWardEnd&&(dispel||!wardTurns(bs,u)))r.gvWardEnd=0;
  }
  function dispelled(bs,u){
   dropTimed(bs,u,true);
   const g=has(u,GARLING)&&get(u,GARLING);if(g)g.attackBonus=0;
   const r=has(u,ROGER)&&get(u,ROGER);if(r)r.next=false;
  }
  function time(bs){
   const holders=timers.get(bs);if(!holders?.size)return;
   for(const u of holders){
    dropTimed(bs,u);if(!u.passiveState?.gvMeteorEnd&&!u.passiveState?.gvWardEnd)holders.delete(u);
   }
  }
  function locked(bs,source){
   if(!bs||!source)return false;
   return api.enemyLine(bs,source).some(u=>alive(u)&&has(u,SHIKI));
  }
  function moveBack(bs,u){
   const targetLine=api.enemyLine(bs,u),candidates=targetLine.filter(alive);
   if(candidates.length<2||locked(bs,u))return false;
   const strongest=candidates.reduce((a,b)=>api.strength(b)>api.strength(a)?b:a);
   const rear=api.back(bs,targetLine);
   if(!rear||rear===strongest)return false;
   if(bs.mode==='auto-chess'&&strongest.grid&&rear.grid){
    api.swapGrid(strongest,rear);
   }else if(bs.mode==='ball-arena'){
    bs.spatial?.moveBack?.(strongest,rear);
   }
   // Keep dead slots and the relative order of the other living units.
   const moved=candidates.filter(c=>c!==strongest);moved.push(strongest);
   let i=0;
   for(let j=0;j<targetLine.length;j++)if(alive(targetLine[j]))targetLine[j]=moved[i++];
   api.resetFront(bs,targetLine);
   log(bs,u,SHIKI,label(strongest)+' was moved to the rear.');
   return true;
  }
  function entry(bs,u){
   const id=api.id(u);
   if(id=== 'prime-garp')meteorEntry(bs,u);
   if(!IDS.includes(id)||!has(u,id))return;
   const row=state(u,id);if(row.entered)return;row.entered=true;
   // Avoid extra per-tick roster walks for fights without formation auras.
   if(id===ROCK||id===GARLING)poolFor(auras,bs,()=>({units:new Map()}));
   if(id===LINLIN){row.souls=Math.min(10,power(u,5));log(bs,u,id,label(u)+' entered with '+safeRound(row.souls)+' FSoul.');}
   if(id===SHIKI)moveBack(bs,u);
   if(id===LICH)api.watchStatus(bs,u,'mind',MIND);
   if(id===ROCK||id===GARLING)syncAuras(bs);
  }
  function syncAuras(bs){
   const record=auras.get(bs);
   if(!record)return;
   const old=record.units,next=new Map();
   function to(u){let n=next.get(u);if(!n){n={hp:0,atk:0,reduction:0};next.set(u,n);}return n;}
   for(const line of [bs.playerTeam,bs.enemyTeam]){
    for(const u of line){
     if(active(u,ROCK)){
      const pirates=line.filter(v=>v!==u&&alive(v)&&category(v,'Pirate'));
      const hp=power(u,.25),rd=power(u,.10);
      if(pirates.length){const own=to(u);own.hp+=hp*pirates.length;own.reduction+=rd*pirates.length;}
      for(const v of pirates){const bonus=to(v);bonus.hp+=hp;bonus.reduction+=rd;}
     }
     if(active(u,GARLING)){
      const pct=power(u,.25);
      for(const v of line)if(v!==u&&alive(v)){const n=to(v);n.hp+=pct;n.atk+=pct;}
     }
    }
   }
   for(const u of new Set([...old.keys(),...next.keys()])){
    const n=next.get(u);
    if((old.get(u)?.hp||0)!==(n?.hp||0))api.stat(u,'hp','valley:aura:hp',n?.hp||0,true);
    if((old.get(u)?.atk||0)!==(n?.atk||0))api.stat(u,'atk','valley:aura:atk',n?.atk||0,false);
    if(n?.reduction)reduction.set(u,n.reduction);else reduction.delete(u);
   }
   record.units=next;
  }
  const mitigation=u=>reduction.get(u)||0;
  function beginAttack(bs,u,target,options){
   if(options.isFollowUp||options.isCounter||options.followOwner||options.linkedAttack||options.passiveAttack||!IDS.some(id=>has(u,id)))return options;
   const a={target,bs,counts:[],done:false,attackId:api.id(u)};
   for(const id of IDS)if(has(u,id)){
    const c=state(u,id);
    if(!c.entered){const init=()=>entry(bs,u);api.scope(u,id,init);}
    c.attacks=(c.attacks||0)+1;
    a.counts.push([id,c.attacks]);
    if(id===ROGER){
     a.rogerNext=Boolean(c.next);c.next=false;
     if(lastHit.get(u)!==target){c.chain=0;lastHit.delete(u);}
    }
   }
   actions.set(u,a);return {...options,gvMain:true,gvNext:a.rogerNext===true};
  }
  function replacement(bs,u,target,options){
   if(!options.gvMain||!applies(bs,u,target))return null;
   const id=[api.id(u),ROCK,BEARD].find(key=>{
    if(key!==ROCK&&key!==BEARD||!has(u,key))return false;
    const count=get(u,key)?.attacks||0;
    return count>0&&count%(key===ROCK?3:5)===0;
   });
   if(id===ROCK){
    const others=enemies(bs,u).filter(v=>v!==target);
    const targets=api.area(bs,u,target,'cone',{label:'Rock Pirate',fullTeam:true},[target,...others.slice(0,1)]);
    const out={attacker:u,target,damage:0,killed:false,hit:false};
    log(bs,u,id,'Shield-piercing strike against '+targets.length+' '+(targets.length===1?'enemy.':'enemies.'));
    for(const v of targets)if(applies(bs,u,v)){
     const hit=api.primary(bs,u,v,atk(u)*2,{...options,specialAttack:true,ignoreShield:true,gvSkill:'rock'});
     out.damage+=hit.damage||0;out.hit ||= !!hit.hit;out.killed ||= !!hit.killed;out.critical ||= !!hit.critical;
    }
    return out;
   }
   if(id===BEARD){
    log(bs,u,id,'Quake Dispel · 120% ATK before bonuses.');
    return {...api.primary(bs,u,target,atk(u)*1.2,{...options,specialAttack:true,gvSkill:'dispel'}),attacker:u};
   }
   return null;
  }
  const nativeStrike=meta=>meta?.gvMain||meta?.gvFollow||meta?.gvSkill==='blast';
  function damage(bs,u,v,n,meta){
   if(!(n>0)||meta.dot||meta.gvCounter||meta.fateAbsorb||meta.championRedirect||meta.ballerRedirect||meta.grimoireReflection||!applies(bs,u,v))return {amount:n,through:0};
   const shield=Math.max(0,runtime(v).shield||0),gear=artifact(u);
   if(gear&&category(v,'Pirate')&&!meta.isCounter)n*=1.5; // equipment percentages stay exact
   if(!nativeStrike(meta))return {amount:n,through:0};
   if(has(u,ROGER)&&(meta.gvMain||meta.gvFollow)){
    const c=state(u,ROGER);
    if(shield>0)n*=1+power(u,1);
    if(meta.gvNext)n*=1+power(u,.50);
    c.chain=lastHit.get(u)===v?(c.chain||0)+1:0;lastHit.set(u,v);
    if(c.chain>0){
     const bonus=power(u,c.chain*.03);n*=1+bonus;
     log(bs,u,ROGER,label(v)+' · consecutive hit +'+safeRound(bonus*100)+'% damage.');
    }
   }
   if(has(u,BEARD)&&runtime(v).stunTurns>0)n*=1+power(u,.50);
   if(meta.gvSkill==='dispel'&&api.dispel(bs,u,v))log(bs,u,BEARD,'Removed buffs from '+label(v)+'.');
   if(meta.gvSkill==='blast'&&shield>0){api.cutShield(bs,u,v,shield);log(bs,u,BEARD,'Broke '+label(v)+'’s Shield.');}
   if(has(u,GARLING)&&meta.gvMain&&shield>0){
    const lost=api.cutShield(bs,u,v,shield*rate(u,.25));
    if(lost>0)log(bs,u,GARLING,label(v)+' lost '+Math.round(lost).toLocaleString('en-US')+' Shield.');
   }
   return {amount:n,through:has(u,ROCK)&&shield>0&&meta.gvMain?power(u,.20):0};
  }
  function shouldDefer(bs,u,v,meta){
   return Boolean(mitigation(v)>0||alive(v)&&has(v,LINLIN)||nativeStrike(meta)||
    (artifact(u)&&category(v,'Pirate')));
  }
  function landed(bs,u,v,meta){
   if(!nativeStrike(meta)||meta.gvSkill==='blast'||!applies(bs,u,v))return;
   if(has(u,LICH)&&random()<rate(u,.33))api.dot(v,'poison',3,atk(u)*.33,u);
   if(has(u,ROCK)&&random()<rate(u,.10))api.dot(v,'bleed',3,atk(u)*.60,u);
   if(has(u,ROGER))api.dot(v,'bleed',1,atk(u)*.50,u);
   if(has(u,BEARD)&&random()<rate(u,.10))api.status(v,'stunTurns',3,u);
   if(has(u,LINLIN)&&get(u,LINLIN)?.homie==='Tree'&&random()<rate(u,.40))api.status(v,'stunTurns',1,u);
  }
  function finishAttack(bs,u,out){
   const action=actions.get(u);if(!action||action.done||action.bs!==bs)return;
   action.done=true;if(!alive(u))return;
   for(const [id,count] of action.counts){
    if(!has(u,id))continue;
    if(id===ROCK&&count===10){
     log(bs,u,id,'Attack 10 · all enemies stunned for 10 turns.');
     for(const v of enemies(bs,u))api.status(v,'stunTurns',10,u);
    }else if(id===ROGER&&count===10){
     runtime(u).stunTurns=0;api.watchStatus(bs,u,'stun',['stunTurns']);log(bs,u,id,label(u)+' is now immune to Stun.');
    }else if(id===BEARD&&count%3===0){
     const victims=api.area(bs,u,out?.target||action.target,'blast',{label:'World Shattered',fullTeam:true},enemies(bs,u));
     if(!victims.length)continue;
     log(bs,u,id,'Quake Pulse · 55% ATK to all enemies.');
     for(const v of victims)if(applies(bs,u,v))api.primary(bs,u,v,atk(u)*.55,{specialAttack:true,gvSkill:'blast',ignoreShield:true});
    }else if(id===LINLIN&&get(u,LINLIN)?.homie==='Flower'){
     api.heal(u,u.maxHp*.01,'FLOWER',bs,u);
    }else if(id===GARLING){
     const c=state(u,id),old=c.attackBonus||0,bonus=Math.min(1,old+power(u,.01));
     if(bonus>old){c.attackBonus=bonus;api.stat(u,'atk','valley:garling:attacks',bonus,false);log(bs,u,id,'Stacked ATK: +'+safeRound(bonus*100)+'%.');}
    }
   }
  }
  function hurt(bs,victim,source,damage,meta){
   if(!(damage>0)||!opposing(bs,source,victim)||!alive(source)||meta?.dot||meta?.gvCounter||meta?.championRedirect||meta?.grimoireReflection||meta?.ballerRedirect||meta?.fateAbsorb)return;
   for(const u of team(bs,victim)){
    if(active(u,LINLIN)&&get(u,LINLIN)?.homie==='Mushroom'&&applies(bs,u,source)){
     api.dot(source,'poison',2,damage*.25,u);
    }
   }
  }
  function fatal(bs,u){
   if(!has(u,LINLIN)||u.godValleyReanimated||u.championPermanentDeath)return false;
   const c=state(u,LINLIN);
   if(!c.entered){c.entered=true;c.souls=Math.min(10,power(u,5));}
   if(!(c.souls>=1))return false;
   c.souls=Math.max(0,safeRound(c.souls-1));u.hp=1;u.defeated=false;
   if(c.ghost){api.removeCopy(bs,u,c.ghost);c.ghost=null;}
   c.homie=HOMIES[Math.min(3,Math.floor(random()*4))];
   if(c.homie==='Ghost'&&c.lastKill)c.ghost=api.copy(bs,u,c.lastKill);
   api.heal(u,u.maxHp*.25,'SOUL FRUIT',bs,u);
   log(bs,u,LINLIN,'Survived a fatal hit · '+c.homie+(c.homie==='Ghost'?(c.ghost?' copied '+c.lastKill+'.':' had no eligible passive to copy.'):' awakened.')+' FSoul: '+safeRound(c.souls)+'/10.');
   return true;
  }
  function kill(bs,u,victim){
   if(!alive(u)||!opposing(bs,u,victim))return;
   if(has(u,LINLIN)){
    const c=state(u,LINLIN);c.souls=Math.min(10,safeRound((c.souls||0)+power(u,1)));c.lastKill=api.originalPassive(victim);
    log(bs,u,LINLIN,'FSoul '+c.souls+'/10.');
   }
   if(has(u,LICH)&&category(victim,'Unhuman')&&api.canClone(victim)&&random()<rate(u,.66)){
    if(api.clone(bs,u,victim,power(u,.66))){
     syncAuras(bs);log(bs,u,LICH,'Cloned '+label(victim)+' with its original passive.');
    }
   }
  }
  function death(bs,victim){
   syncAuras(bs);
   const line=team(bs,victim);
   for(const g of line)if(g!==victim&&active(g,GARLING)){
    for(const u of line)if(alive(u)){
     const r=runtime(u);r.gvWardEnd=Math.max(r.gvWardEnd||0,deadline(bs,5));timerOwner(bs,u);api.watchStatus(bs,u,'ward',HOSTILE);
    }
    log(bs,g,GARLING,'Granted status immunity to living allies for 5 turns.');
   }
   if(!api.canRevive(victim))return false;
   const rear=api.back(bs,line);
   if(!rear||rear===victim||!active(rear,LICH)||rear.godValleyReanimated||api.generated(rear)||random()>=rate(rear,.33))return false;
   if(!api.reanimate(bs,rear,victim,power(rear,.66)))return false;
   syncAuras(bs);log(bs,rear,LICH,'Inevitability returned '+label(victim)+' with Doom Aura. They cannot revive or be cloned again.');
   return true;
  }
  function dodge(u){
   if(!alive(u))return 0;
   return Math.max(has(u,SHIKI)?.20:0,has(u,ROGER)&&(get(u,ROGER)?.attacks||0)<10?.40:0);
  }
  function dodged(bs,u,source,out={}){
   if(!alive(u)||!opposing(bs,u,source))return;
   if(has(u,ROGER)&&(get(u,ROGER)?.attacks||0)<10){
    state(u,ROGER).next=true;log(bs,u,ROGER,'Dodge primed the next attack.');
   }
   if(has(u,SHIKI)&&out.incomingDamage>0&&alive(source)&&!out.meta?.gvCounter){
    log(bs,u,SHIKI,'Countered the avoided strike.');
    api.counter(bs,u,source,out.incomingDamage*1.5);
   }
  }
  function shieldBroken(bs,u,v,meta){
   if(!bs||!applies(bs,u,v)||!has(u,ROGER)||!meta?.gvMain||meta.gvFollow||meta.dot||draining.has(bs))return;
   const queue=poolFor(follow,bs,()=>new Map()),targets=poolFor(queue,u,()=>new Set());targets.add(v);
  }
  function drain(bs){
   const queue=follow.get(bs);
   if(!queue?.size||draining.has(bs))return;
   draining.add(bs);
   try{
    const batch=[...queue];queue.clear();
    for(const [u,targets] of batch)for(const v of targets)if(applies(bs,u,v)&&has(u,ROGER)&&api.canFollow(u)){
     log(bs,u,ROGER,'Shield Break follow-up on '+label(v)+'.');
     api.primary(bs,u,v,atk(u)*.70,{isFollowUp:true,passiveAttack:true,specialAttack:false,gvFollow:true});
    }
   }finally{draining.delete(bs);}
  }
  function badges(bs,u){
   const rows=[],include=(id,icon,text,tone='passive')=>{if(has(u,id))rows.push({label:text,icon,tone});};
   const souls=get(u,LINLIN),count=id=>get(u,id)?.attacks||0;
   if(souls?.entered)include(LINLIN,'✽','FSOUL '+safeRound(souls.souls||0)+'/10'+(souls.homie?' · '+souls.homie.toUpperCase():''));
   include(ROGER,'♛',count(ROGER)>=10?'STUN IMMUNE':('PIRATE KING '+count(ROGER)+'/10'));
   if(get(u,ROGER)?.chain>0)include(ROGER,'↗','CONSECUTIVE +'+safeRound(power(u,get(u,ROGER).chain*.03)*100)+'%');
   include(ROCK,'⚔','ROCK STRIKE '+count(ROCK)%3+'/3');
   include(BEARD,'◆','QUAKE '+count(BEARD)%3+'/3 · DISPEL '+count(BEARD)%5+'/5');
   if(get(u,GARLING)?.attackBonus)include(GARLING,'✦','CELESTIAL +'+safeRound(get(u,GARLING).attackBonus*100)+'% ATK');
   if(u.godValleyReanimated)rows.push({icon:'☠',label:'DOOM AURA · NO SECOND REVIVAL',tone:'passive'});
   if(wardTurns(bs,u)>0)rows.push({icon:'◈',label:'STATUS IMMUNE · '+wardTurns(bs,u)+'T',tone:'buff'});
   if(entryTurns(bs,u)>0)rows.push({icon:'☄',label:'GENKOTSU METEOR · '+entryTurns(bs,u)+'T',tone:'buff'});
   return rows;
  }
  return Object.freeze({IDS,HOSTILE,entry,time,blocked,locked,artifact,entryTurns,wardTurns,crit,dispelled,syncAuras,mitigation,beginAttack,replacement,damage,shouldDefer,landed,finishAttack,hurt,fatal,kill,death,dodge,dodged,shieldBroken,drain,badges});
 };
})(window);
