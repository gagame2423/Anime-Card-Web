
// ============================================================
// ANIME CARD RNG - PASSIVE SYSTEM
// Source of truth:
//   - Card/passive names + descriptions remain in cards.js.
//   - This module owns runtime passive state, combat hooks,
//     critical hits, dodge, status effects, follow-ups, and
//     passive-only reward modifiers.
//
// Loaded BEFORE app.js. Runtime host callbacks are configured by
// app.js after its DOM/state functions exist.
// ============================================================

(() => {
 if(window.PassiveSystem?.hookVersion==='20261202-god-valley-1')return;
 function createPassiveRuntime(initialHost = {}) {
  const Math = initialHost.random ? Object.assign(Object.create(globalThis.Math), {random:initialHost.random}) : globalThis.Math;
  const elementRates=initialHost.elementRates||null;
  const elementDamage=(source,target,amount)=>window.ElementSystem.damage(source,target,amount,elementRates);
  const elementMultiplier=(source,target)=>window.ElementSystem.multiplier(source,target,elementRates);
  const BASE_CRIT_CHANCE = 0.05;
  const BASE_CRIT_MULTIPLIER = 1.5;
  const MAX_CHAIN_ATTACKS = 24;
  const MAX_SLASHES = 16;
  const AMAZING='gumball',AMAZING_LIVES=9;
  const mimicProtected=u=>u?.card?.id===AMAZING;
  const copyChanges=new Set(['effectivePassiveId','stolenPassiveId','spookyStolenPassives']);
  const passiveLocks=new Set(['passiveDisabled','passiveSuppressionTurns','passiveSuppressedUntilDeath','suppressionAppliedTurn','timeDilationPending']);
  const amazingStates=new WeakMap(),amazingBattles=new WeakMap();

  let host = { ...initialHost };
  // Potency is attributed to the passive's caster. Keep the raw ledger
  // for Relics, equipment, and other effects unrelated to card passives.
  const potentialRate=(u,n)=>window.StatPotential?.rate(u,n)??n;
  const potential=(u,n)=>window.StatPotential?.amount(u,n)??n;
  const potentialFactor=(u,n)=>window.StatPotential?.relative(u,n)??n;
  const directPotential=(u,n,meta)=>meta?.potentialDamageApplied||meta?.externalPower?n:potential(meta?.followOwner||u,n);
  const attackSkillFactor=(u,options)=>{
    const n=Math.max(0,Number(options.damageMultiplier)||1);
    return options.isFollowUp||options.isCounter||options.passiveAttack||options.linkedAttack?directPotential(u,n,options):potentialFactor(u,n);
  };
  const statLedger = window.createCombatStats({allow:(u,stat,delta,key,value=delta)=>(value>=0||!content?.debuffImmune(u)&&!(activeCombat&&statusSource&&statusSource!==u&&teamOf(activeCombat,statusSource)!==teamOf(activeCombat,u)&&!sourcePassiveAllowed(u,statusSource)))&&!(value<0&&activeCombat&&statusSource&&statusSource!==u&&teamOf(activeCombat,statusSource)!==teamOf(activeCombat,u)&&godValley?.blocked(activeCombat,u,'statDebuff'))&&sins?.allowStat(u,stat,delta,key)!==false&&tensura?.allowGain(activeCombat,u,delta)!==false,lease:()=>passiveScopes.get(statusSource)?.copy?.yuukiLease||null,onChange:(u,stat,old,next)=>{
    if(!journal?.active(activeCombat)||activeCombat.finished)return;
    const owner=logActor||u,field=stat==='hp'?'max HP':'ATK';
    safeLog('[BUFF] '+(logActor&&logActor!==u?(owner.display?.name||owner.card?.name||'Unit')+' · '+journalSkill(owner)+': ':'')+(u.display?.name||u.card?.name||'Unit')+' '+field+' '+Math.round(old).toLocaleString('en-US')+' → '+Math.round(next).toLocaleString('en-US')+'.',next<old?'debuff':'buff',owner,activeCombat);
  }});
  const combatStats={
    ...statLedger,
    add:(u,stat,pct,fill,owner=logActor||statusSource||u)=>statLedger.add(u,stat,potential(owner,pct),fill),
    set:(u,stat,key,pct,fill,owner=logActor||statusSource||u)=>statLedger.set(u,stat,key,potential(owner,pct),fill),
    flat:(u,stat,value,fill,owner=logActor||statusSource||u)=>statLedger.flat(u,stat,potential(owner,value),fill),
    setFlat:(u,stat,key,value,fill,owner=logActor||statusSource||u)=>statLedger.setFlat(u,stat,key,potential(owner,value),fill)
  };
  const phases=window.createTurnPhases();
  let passiveLogSequence = 0;
  const passiveScopes = new WeakMap();
  let phaseUnit = null, activeCombat = null, tower200 = null, statusSource = null, ragna = null, enten = null, mourner = null, akatsuki = null, titan = null, baller = null, sins = null, tensura = null, bleach = null, content = null, godValley = null;
  const compositeChains = new WeakSet(), runtimeViews = new WeakMap();
  // One plain descriptor registry per runtime state. No stacked Proxy/Reflect traps.
  const runtimeObservers=new WeakMap(),ensuringRuntime=new WeakSet(),copyRuntimeViews=new WeakSet();
  function observeRuntime(bs,u,object,label,fields,handler,read=null){
    if(!object||copyRuntimeViews.has(object))return object;
    let record=runtimeObservers.get(object);
    if(!record){record={slots:new Map(),hooks:new Map(),reads:new Map(),writing:new Set(),depth:0};runtimeObservers.set(object,record);}
    if(record.hooks.has(label))return object;
    const watched=new Set(fields);record.hooks.set(label,{watched,handler});if(read)record.reads.set(label,read);
    for(const key of watched){
      if(record.slots.has(key))continue;
      const descriptor=Object.getOwnPropertyDescriptor(object,key);if(descriptor&&!descriptor.configurable)continue;
      record.slots.set(key,object[key]);
      Object.defineProperty(object,key,{enumerable:true,configurable:true,get(){
        let value=record.slots.get(key);for(const fn of record.reads.values())value=fn(object,key,value);return value;
      },set(value){
        if(record.writing.has(key)||record.depth>2){record.slots.set(key,value);return;}
        record.writing.add(key);record.depth++;
        try{const after=[];for(const hook of record.hooks.values())if(hook.watched.has(key)){
          const result=hook.handler(object,key,value,record.slots.get(key));if(result?.block)return;
          if(result&&Object.prototype.hasOwnProperty.call(result,'value'))value=result.value;
          if(result?.after)after.push(result.after);
        }const before=record.slots.get(key);
        // Covers direct shield writes from every native passive as well as traits.
        if(key==='shield'&&Number(value)>Number(before||0)&&activeCombat?.mode==='auto-chess'){const factor=activeCombat.tactical?.shieldFactor?.(u)??1;if(!factor)value=before||0;else if(!shieldScaleBypass)value=Number(before||0)+(Number(value)-Number(before||0))*(activeCombat.tactical?.sustainFactor??1)*factor;}
        record.slots.set(key,value);if(key==='shield'&&Number(value)>Number(before||0)&&activeCombat?.mode==='auto-chess')host.onCombatShield?.(activeCombat,statusSource||phaseUnit||u,u,Number(value)-Number(before||0));for(const fn of after)fn();
        }finally{record.depth--;record.writing.delete(key);}
      }});
    }return object;
  }
  let damageRecursionDepth=0,hitRecursionDepth=0,currentDamageMeta=null,shieldScaleBypass=0;
  const activeDamageSources=new Set(),activeHitSources=new Set();
  const stoppedChain=()=>({damage:0,killed:false,hit:false,skipped:true,recursionGuard:true});
  const SHARED_PASSIVE_FIELDS = new Set(('attackCount ownAttackCount ownTurnCount baseAtkAtBattleStart displayAtkBonusPct displayHpBonusPct flatAtkBonusDisplay atkBonusPct maxHpBonusPct damageReductionPct damageReductionTurns critChanceBonus critDamageBonus stunTurns freezeTurns fearTurns poison sawContractMiss incomingImmuneTurns weakenAttackTurns weakenAttackPct snailTurns hypnosisTurns burn bleed shield shieldKind invincibleTurns hakariInvincible jackpotBoost passiveImmune noDodgeTurns noDodgeAgainstUnit incomingVulnerabilityTurns incomingVulnerabilityPct passiveSuppressionTurns passiveSuppressedUntilDeath suppressionAppliedTurn activeTags lastCrit lastDodge lastPassiveTrigger lastActionLabel lastFacingEnemy initialLineupIndex brotherSoul grimoireShield yunoShields shibuyaHypnosis hindredTurns hindredAppliedTurn spookyFrogTurns spookyFrogAppliedTurn spookyStolenPassives successfulHits followUpHits sinsHypnosisTurns sinsHypnosisApplied sinsHypnosisOwner tensuraHypnosis hypothesisTurns deadlightsHypnosis deadlightsFearTurn deadlightsFearSource akatsukiPuppets akatsukiPaper akatsukiPaperOwner akatsukiPoison akatsukiVoodoo akatsukiMiss akatsukiHypnosis akatsukiHealBlock akatsukiHealApplied akatsukiDeathHandled lastAttacker titanShieldCapacity titanStunPenalty').split(' '));

  // Passive definitions are derived directly from the loaded cards.js database.
  // No duplicate passive descriptions or balance values are maintained here.
  const SOURCE_CARDS = Array.isArray(window.CARDS) ? window.CARDS : (Array.isArray(window.ALL_CARDS) ? window.ALL_CARDS : []);
  // Passives that rewrite identity, borrow other passives, spend a life on
  // entry, or replace a fight's rules cannot be borrowed as a temporary copy.
  const unsafeMimics=new Set([AMAZING,'reigen','kr-decade','oingo','weather-heavenly-seraph','yuuki-kagurazaka','jason-13th','jason','pochita',
    'konan','deidara','sasori','zetsu','orochimaru','yamamoto','saber-knight','sukuna-shibuya','tower-champion-reaper','tower-champion-shadow-200','boss-event-alucard',
    'dante-limbus','speed-wizard','julius','boss-event-lucius','lucius-zogratis','tower-champion-normal-200','weather-snowing','weather-reaper']);
  const mimicDefinitions=new Map(SOURCE_CARDS.filter(c=>c.passive?.name&&!c.passive.uncopyable&&!unsafeMimics.has(c.id)&&
    !/\b(copy|copies|steal|steals|stealing|borrow|borrows|borrowed)\b[^.\n]{0,50}\bpassives?\b|clone (?:an |the )?opponent[^.\n]*passive/i.test(c.passive.description||'')).map(c=>[c.id,c]));
  function normalizeMimicPool(ids){
    if(!Array.isArray(ids))return [];
    return [...new Set(ids.filter(id=>mimicDefinitions.has(id)))].sort();
  }
  function validMimicPool(ids){
    if(!Array.isArray(ids)||ids.length>mimicDefinitions.size)return false;
    for(let i=0;i<ids.length;i++)if(!mimicDefinitions.has(ids[i])||i>0&&ids[i-1]>=ids[i])return false;
    return true;
  }
  function ownedMimicPool(){return normalizeMimicPool(host.ownedPassiveIds?.());}
  const PASSIVE_DEFINITIONS = Object.freeze(
    Object.fromEntries(
      SOURCE_CARDS
        .filter(card => card?.id && card?.passive?.name)
        .map(card => [
          String(card.id),
          Object.freeze({
            name: String(card.passive.name),
            description: String(card.passive.description || '')
          })
        ])
    )
  );

  const journalCards=new Map(SOURCE_CARDS.map(card=>[card.id,card])),journalModules=new Map();
  const journal=window.createPassiveJournal?.({card:id=>journalCards.get(id),moduleOwns:(key,id)=>!journalModules.has(key)||journalModules.get(key).has(id),emit:(message,tone,source,bs)=>safeLog(message,tone,source,bs)});
  const traced=(bs,u,fn)=>journal?journal.trace(bs,u,fn):fn();
  const journalSkill=u=>PASSIVE_DEFINITIONS[getEffectivePassiveCardId(u)]?.name||u?.card?.passive?.name||'Passive';
  const skillHitMeta=m=>m&&(m.passiveAttack||m.specialAttack||m.isFollowUp||m.championCounter||m.raidCounter||m.grimoireReflection||m.fateSupport||m.requiemSupport||m.fateAbsorb||m.entenReflect||m.akatsukiReflect||m.spookyPrimary||m.contentCounter||m.hextechCounter||m.isCounter);
  const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, Number(value) || 0));

  function configureHost(nextHost = {}) {
    host = { ...host, ...nextHost };
  }

  let logActor = null;
  const logSides = new WeakMap();
  function withLogActor(unit, fn, ...args) {
    const previous = logActor;logActor = unit || previous;
    try { return fn(...args); } finally { logActor = previous; }
  }
  function safeLog(message, tone = '', source = null, battle = activeCombat) {
    try {
      passiveLogSequence += 1;
      const unit=source || logActor || statusSource || phaseUnit;
      const side=typeof source==='string'?source:battle?.playerTeam?.includes(unit)?'player':
        battle?.enemyTeam?.includes(unit)?'enemy':(unit&&logSides.get(unit)) || battle?.turn;
      journal?.record(battle,message,tone,unit);
      host.appendBattleLog?.(String(message), tone, side);
    } catch (error) {
      console.warn('[PASSIVE] Battle log failed safely:', error);
    }
  }

  function cardOf(unit) {
    return unit?.card || null;
  }

  function cardIdOf(unit) {
    return String(unit?.card?.id ?? '').trim();
  }

  // Eligibility must inspect the stored state, not the status presentation
  // getters. Last Hero Standing masks debuffs through the latter and calls
  // hasPassive() to check eligibility; reading those getters here recurses.
  function rawRuntimeField(record,key){
    const slots=record&&runtimeObservers.get(record)?.slots;
    return slots?.has(key)?slots.get(key):record?.[key];
  }
  function passiveSuppressed(unit) {
    const r = unit?.passiveState;
    if(mimicProtected(unit))return Boolean(tensura?.inactive(activeCombat,unit));
    const stolen=rawRuntimeField(r,'spookyStolenPassives');
    return Boolean(tensura?.inactive(activeCombat,unit)||rawRuntimeField(r,'passiveSuppressedUntilDeath')||rawRuntimeField(r,'passiveSuppressionTurns')>0||(stolen?.[r.effectivePassiveId||cardIdOf(unit)]&&!(r.grimoire?.copies||[]).some(copy=>!copy.expired&&!stolen[copy.id])));
  }
  function getEffectivePassiveCardId(unit) {
    if (passiveSuppressed(unit)) return '';
    const scope=passiveScopes.get(unit);if(scope?.copy&&(scope.copy.expired||!unit.passiveState?.grimoire?.copies?.includes(scope.copy)))return '';
    const value=String(scope?.id || unit?.passiveState?.effectivePassiveId || cardIdOf(unit)).trim();
    return unit?.passiveState?.spookyStolenPassives?.[value]?'':value;
  }

  function getPassiveCard(unit) {
    const effectiveId = getEffectivePassiveCardId(unit);
    if(!effectiveId&&unit?.passiveState?.spookyStolenPassives?.[unit.passiveState.effectivePassiveId||cardIdOf(unit)])return {id:'borrowed-passive',passive:{name:'Passive Borrowed',description:'Jason 13th has borrowed this passive until he dies.'}};
    if(effectiveId==='grimoire-empty-backup')return {id:effectiveId,passive:{name:'No Passive',description:'The stored backup had no passive.'}};
    return host.getCardById?.(effectiveId) || cardOf(unit);
  }

  function getPassive(unit) {
    const card = getPassiveCard(unit);
    const value = card?.passives || card?.passive;
    if(unit?.godValleyReanimated&&card?.id==='the-lich'&&value?.description)return {...value,description:value.description.split(' Inevitability:')[0]};
    if (Array.isArray(value)) return { name: value.map(section => section.name || 'Passive').join(' + '), description: value.map(section => `${section.name || ''}\n${section.description || ''}`).join('\n\n') };
    return value && typeof value === 'object'
      ? value
      : { name: 'Unknown Passive', description: '' };
  }

  function getPassiveName(unit) {
    return String(getPassive(unit)?.name || 'Passive').trim();
  }

  function ensureRuntime(unit) {
    if(!unit)return null;if(ensuringRuntime.has(unit))return passiveScopes.get(unit)?.copy?.view||unit.passiveState;
    ensuringRuntime.add(unit);try{
    // Copies created by enemy summons/conversions also inherit the event element.
    if(unit?.card&&activeCombat?.mode==='rift'&&activeCombat.enemyTeam?.includes(unit)&&activeCombat.rift?.type){const element=window.RiftSystem?.definition(activeCombat.rift.type).element;if(element&&unit.card.element!==element)unit.card={...unit.card,element};}
    if(unit?.card&&activeCombat?.mode==='spooky-hunt'&&activeCombat.enemyTeam?.includes(unit)&&unit.card.element!=='Fire')unit.card={...unit.card,element:'Fire'};
    if(unit?.card&&activeCombat?.mode==='portal'&&activeCombat.enemyTeam?.includes(unit)&&unit.card.element!==activeCombat.portal.element)unit.card={...unit.card,element:activeCombat.portal.element};
    if(unit?.card&&activeCombat?.mode==='infinity'&&activeCombat.enemyTeam?.includes(unit)&&unit.card.element!==activeCombat.infinity.element)unit.card={...unit.card,element:activeCombat.infinity.element};
    if (!unit) return null;
    combatStats.ensure(unit);
    if (!unit.passiveState || typeof unit.passiveState !== 'object') {
      unit.passiveState = {
        attackCount: 0,
        ownAttackCount: 0,
        baseAtkAtBattleStart: Math.max(1, Number(unit?.atk) || 1),
        displayAtkBonusPct: 0,
        displayHpBonusPct: 0,
        flatAtkBonusDisplay: 0,
        hitsTaken: 0,
        kills: 0,
        dodgeStreak: 0,
        nextAttackMultiplier: 1,
        nextAttackBonus: 0,
        atkBonusPct: 0,
        maxHpBonusPct: 0,
        damageReductionPct: 0,
        critChanceBonus: 0,
        critDamageBonus: 0,
        stunTurns: 0,
        freezeTurns: 0,
        incomingImmuneTurns: 0,
        weakenAttackTurns: 0,
        weakenAttackPct: 0,
        snailTurns: 0,
        burn: [],
        bleed: [],
        shield: 0,
        shieldKind: '',
        invincibleTurns: 0,
        passiveImmune: false,
        noDodgeAgainstUnit: false,
        effectivePassiveId: null,
        activeTags: [],
        auraStacks: 0,
        slimePoints: 0,
        berserker: false,
        kuugaForm: '',
        formCycle: 0,
        hamonActive: false,
        atkBoostTurns: 0,
        damageReductionTurns: 0,
        storedAtk: 0,
        buffStacks: 0,
        soul: 0,
        builderTowerAtk: 0,
        waterShield: 0,
        weatherShield: 0,
        magicMode: '',
        magicModeTurn: -1,
        lastHitReceived: 0,
        facingTurns: 0,
        noDodgeTurns: 0,
        nextAttackIsBuffed: false,
        firstFatalityUsed: false,
        repeatReviveCount: 0,
        reviveCount: 0,
        stringArmyUsed: false,
        cloneCount: 0,
        domainTurns: 0,
        passiveDisabled: false,
        stolenPassiveId: null,
        lastTurnAttacked: false,
        lastHp: unit.hp,
        lastDamageTaken: 0,
        temporaryStatsTurns: 0,
        absorbedAttack: 0,
        ignoreDodge: false,
        reflectPct: 0,
        capitanBuffApplied: false,
        hakariInvincible: 0,
        jackpotBoost: '',
        nextAttackCritGuaranteed: false,
        lastCrit: false,
        lastDodge: false,
        postReviveDodgeBonus: 0,
        nextEnemyDoubleStrike: false,
        garpKillTriggerUsed: false,
        temporaryAtkBonusPct: 0,
        temporaryMaxHpBonusPct: 0,
        temporaryAtkDelta: 0,
        temporaryMaxHpDelta: 0,
        stormAtkDelta: 0,
        stormTurns: 0,
        weatherShieldExpiresAt: 0,
        sunnyBuffAnnounced: false,
        thresholdBuffAnnounced: false,
        lastPassiveTrigger: '',
        lastActionLabel: ''
      };
    }
    // cardState is the explicit per-card runtime state. Keep passiveState as a
    // backwards-compatible alias so older code/data cannot drift.
    unit.cardState = unit.passiveState;
    const view=passiveScopes.get(unit)?.copy?.view || unit.passiveState;
    if(ragna?.immune(unit,'freezeTurns'))view.freezeTurns=0;
    let observed=runtimeViews.get(view);
    if(!observed){observed=tower200?tower200.observe(activeCombat,unit,view):view;observed=sins?.observe(activeCombat,unit,observed)||observed;observed=tensura?.observe(activeCombat,unit,observed)||observed;observed=bleach?.observe(activeCombat,unit,observed)||observed;
      if(mimicProtected(unit)&&view===unit.passiveState)observeRuntime(activeCombat,unit,observed,'amazing-world',[...copyChanges,...passiveLocks],
        ()=>({block:true}),(_,key,value)=>copyChanges.has(key)?key==='spookyStolenPassives'?{}:null:passiveLocks.has(key)?0:value);
      runtimeViews.set(view,observed);runtimeViews.set(observed,observed);}
    if(view===unit.passiveState){unit.passiveState=observed;unit.cardState=observed;}
    return observed;
  }finally{ensuringRuntime.delete(unit);}
  }

  function ensureCardState(unit) {
    return ensureRuntime(unit);
  }

  const jackpotTimers=new WeakMap();
  function clearJackpot(bs,u,reason='expired'){
    const r=u?.passiveState;if(!r||r.jackpotBoost!=='invincible')return;
    r.hakariInvincible=0;r.jackpotBoost='';delete r.jackpotEndsAt;
    r.activeTags=(r.activeTags||[]).filter(tag=>!String(tag).startsWith('JACKPOT 7-TURN'));
    if(String(r.lastPassiveTrigger||'').startsWith('JACKPOT 7-TURN'))r.lastPassiveTrigger='';
    jackpotTimers.get(bs)?.delete(u);
    safeLog('[PASSIVE] '+(u.display?.name||u.card?.name||'Unit')+' JACKPOT invincibility '+reason+'.','passive',u,bs);
  }
  function jackpotTurns(u,bs=activeCombat){
    const r=u?.passiveState;if(!r||!bs)return 0;if(r.jackpotBoost!=='invincible'){jackpotTimers.get(bs)?.delete(u);return 0;}
    if(!(r.hakariInvincible>0)){clearJackpot(bs,u,'was dispelled');return 0;}
    const owns=passiveIds(u,true).includes('hakari-jackpot');
    if(!owns||!isAlive(u)){clearJackpot(bs,u,'ended');return 0;}
    const remaining=Math.max(0,Math.ceil((Number(r.jackpotEndsAt)||0)-phases.combatClock(bs)-1e-8));
    if(!remaining){clearJackpot(bs,u);return 0;}
    r.hakariInvincible=remaining;return hasPassive(u,'hakari-jackpot')?remaining:0;
  }
  function advanceTimedEffects(bs){const holders=jackpotTimers.get(bs);if(holders)for(const u of holders)jackpotTurns(u,bs);godValley?.time(bs);}
  function startJackpot(bs,u){
    const r=u.passiveState;if(r.jackpotEntryUsed)return;r.jackpotEntryUsed=true;
    if((r.initialLineupIndex??teamOf(bs,u).indexOf(u))===0){
      r.jackpotEndsAt=phases.durationEnd(bs,7);r.hakariInvincible=7;r.jackpotBoost='invincible';
      let holders=jackpotTimers.get(bs);if(!holders)jackpotTimers.set(bs,holders=new Set());holders.add(u);
      addActiveTag(u,'JACKPOT 7-TURN INVINCIBLE');
      safeLog('[PASSIVE] '+(u.display?.name||u.card?.name||'Unit')+' gained JACKPOT invincibility for 7 combat turns.','passive',u,bs);
    }else{const hp=Math.random()<.5;r.jackpotBoost=hp?'hp':'atk';if(hp)multiplyMaxHp(u,1.77,true);else applyPermanentAtkBonus(u,.77,'JACKPOT +77% ATK');safeLog('[PASSIVE] '+(u.display?.name||u.card?.name||'Unit')+' gained JACKPOT +77% '+(hp?'HP.':'ATK.'),'passive',u,bs);}
  }

  function getCardAttackCount(unit) {
    const scope=passiveScopes.get(unit)?.copy;return scope?Math.max(0,Number(scope.view.ownAttackCount)||0):passiveAttackCountFor(unit,getEffectivePassiveCardId(unit));
  }

  function physicalAttackCount(unit){return Math.max(0,Number(unit?.passiveState?.ownAttackCount)||0);}
  function passiveAttackCountFor(unit,id){const r=unit?.passiveState,copy=r?.grimoire?.copies?.find(c=>!c.expired&&c.id===id);return Math.max(0,physicalAttackCount(unit)-(copy?.attackOffset??(r?.effectivePassiveId===id?r.effectiveAttackOffset||0:0)));}
  function passiveOwnTurns(bs,unit,id=getEffectivePassiveCardId(unit)){const r=unit?.passiveState,copy=r?.grimoire?.copies?.find(c=>!c.expired&&c.id===id);return Math.max(0,phases.ownTurns(bs,unit)-(copy?.turnOffset??(r?.effectivePassiveId===id?r.effectiveTurnOffset||0:0)));}
  function allUnits(battleState) {
    return [
      ...(Array.isArray(battleState?.playerTeam) ? battleState.playerTeam : []),
      ...(Array.isArray(battleState?.enemyTeam) ? battleState.enemyTeam : []),
      ...(battleState?.mode === 'infinity' ? battleState.infinity.retiredEnemies || [] : [])
    ].filter(Boolean);
  }

  function phaseUnits(bs) { return phaseUnit ? [phaseUnit] : allUnits(bs); }

  function isAlive(unit) {
    return Boolean(unit && !unit.defeated && Number(unit.hp) > 0);
  }

  function isGeneratedUnit(unit) {
    return Boolean(unit && (unit.isClone || unit.isSummoned || unit.isTemporaryAlly || unit.championSummonType));
  }

  // Every hostile lineup permutation goes through the same check before it
  // can change array order, active indices or tactical positions.
  function floatFruitHolder(targetTeam) {
    return targetTeam?.find(unit=>isAlive(unit)&&hasPassive(unit,'shiki'))||null;
  }
  function canEnemyChangeTeamOrder(targetTeam) { return !floatFruitHolder(targetTeam); }
  function changeEnemyTeamOrder(bs,source,order,skill='') {
    const targetTeam=enemyTeamOf(bs,source);
    const living=aliveUnits(targetTeam);
    if(living.length<2)return false;
    if(!canEnemyChangeTeamOrder(targetTeam)){
      const holder=floatFruitHolder(targetTeam);
      safeLog("[PASSIVE] "+(holder.display?.name||holder.card?.name||'Shiki')+"’s Float Fruit prevented "+(source.display?.name||source.card?.name||skill||'the enemy')+" from changing team positions.",'passive',holder,bs);
      return false;
    }
    const physical=bs.mode==='auto-chess'&&living.every(u=>u.grid);
    if(physical){
      const direction=targetTeam===bs.playerTeam?1:-1;
      living.sort((a,b)=>(a.grid.y-b.grid.y)*direction||a.grid.x-b.grid.x);
    }
    const start=[...living],next=order(living);
    if(!Array.isArray(next)||next.length!==start.length||new Set(next).size!==start.length||next.some(unit=>!start.includes(unit)))return false;
    if(physical){
      const slots=start.map(({grid:{x,y,renderX,renderY,frontline}})=>({x,y,renderX,renderY,frontline}));
      next.forEach((u,i)=>Object.assign(u.grid,slots[i]));
    }else if(bs.mode==='ball-arena')bs.spatial?.reorder?.(start,next);
    let i=0;
    for(let j=0;j<targetTeam.length;j++)if(isAlive(targetTeam[j]))targetTeam[j]=next[i++];
    bs[targetTeam===bs.playerTeam?'playerIndex':'enemyIndex']=Math.max(0,targetTeam.findIndex(isAlive));
    ensureCurrentIndices(bs);
    return true;
  }

  function canCreateCompanion(unit) {
    return Boolean(unit && !isGeneratedUnit(unit) && !(['auto-chess','ball-arena'].includes(activeCombat?.mode)&&allUnits(activeCombat).filter(isAlive).length>=48));
  }

  function aliveUnits(team) {
    return Array.isArray(team) ? team.filter(isAlive) : [];
  }

  function teamOf(battleState, unit) {
    if (battleState?.playerTeam?.includes(unit)) return battleState.playerTeam;
    if (battleState?.enemyTeam?.includes(unit)) return battleState.enemyTeam;
    if (unit?.side === 'player') return battleState.playerTeam || [];
    return battleState?.enemyTeam || [];
  }

  function enemyTeamOf(battleState, unit) {
    if (battleState?.playerTeam?.includes(unit)) return battleState.enemyTeam || [];
    return battleState?.playerTeam || [];
  }

  function alliesOf(battleState, unit, includeSelf = true) {
    const team = teamOf(battleState, unit);
    const result=aliveUnits(team).filter(candidate => includeSelf || candidate !== unit);if(battleState?.mode==='auto-chess')result.sort((a,b)=>tacticalDistance(unit,a)-tacticalDistance(unit,b));return tensura?tensura.allies(battleState,unit,result):result;
  }

  function enemiesOf(battleState, unit) {
    const result=aliveUnits(enemyTeamOf(battleState, unit));if(battleState?.mode==='auto-chess')result.sort((a,b)=>tacticalDistance(unit,a)-tacticalDistance(unit,b));return tensura?tensura.opponents(battleState,unit,result):result;
  }

  function spatialTargets(bs,u,target,kind,options={},rows=enemiesOf(bs,u)){
    return window.SpatialCombat?.targets(bs,u,target,kind,options,rows)||rows;
  }
  function tacticalDistance(a,b){return a?.grid&&b?.grid?Math.max(Math.abs(a.grid.x-b.grid.x),Math.abs(a.grid.y-b.grid.y)):99;}

  function firstLiving(team, preferredIndex = 0) {
    if (!Array.isArray(team) || !team.length) return null;
    for (let i = 0; i < team.length; i += 1) {
      const index = (preferredIndex + i) % team.length;
      if (isAlive(team[index])) return team[index];
    }
    return null;
  }

  function activeDefender(battleState, unit) {
    const enemyTeam = enemyTeamOf(battleState, unit);
    const index = battleState?.playerTeam?.includes(unit)
      ? Number(battleState.enemyIndex || 0)
      : Number(battleState.playerIndex || 0);
    return firstLiving(enemyTeam, index) || enemyTeam[0] || null;
  }

  function ensureCurrentIndices(battleState) {
    if (!battleState) return;
    const playerTeam = battleState.playerTeam || [];
    const enemyTeam = battleState.enemyTeam || [];
    if(battleState.mode==='infinity'&&battleState.infinity?.element)for(const unit of enemyTeam)if(unit.card?.element!==battleState.infinity.element)unit.card={...unit.card,element:battleState.infinity.element};
    if(battleState.mode==='spooky-hunt')for(const unit of enemyTeam)if(unit.card?.element!=='Fire')unit.card={...unit.card,element:'Fire'};
    if (battleState.mode === 'tower') enemyTeam.forEach(unit => window.TowerSystem?.protectEnemyUnit?.(unit));
    const duel=tensura?.duel(battleState),locked=team=>duel?team.find(u=>(u===duel.a||u===duel.b)&&isAlive(u)):null;
    const nextPlayer = locked(playerTeam)||firstLiving(playerTeam, Number(battleState.playerIndex || 0));
    const nextEnemy = locked(enemyTeam)||firstLiving(enemyTeam, Number(battleState.enemyIndex || 0));
    if (nextPlayer) battleState.playerIndex = Math.max(0, playerTeam.indexOf(nextPlayer));
    if (nextEnemy) battleState.enemyIndex = Math.max(0, enemyTeam.indexOf(nextEnemy));
    battleState.player = nextPlayer;
    battleState.enemy = nextEnemy;
    if(battleState.mode!=='ball-arena'||battleState.ballImpactActor)reagan.frontline(battleState);bleach?.fronts(battleState);godValley?.syncAuras(battleState);
  }


  const companions=window.createCompanionRules({team:teamOf,alive:isAlive,has:hasPassive,created(bs,owner,unit){const lease=passiveScopes.get(owner)?.copy?.yuukiLease;if(lease)unit.yuukiLease=lease;else{const ownerLease=owner?.passiveState?.tensura?.copy?.yuukiLease;if(ownerLease)unit.yuukiLease=ownerLease;}sins?.created(bs,owner,unit);window.QuestSystem?.trackCombat('summon',bs,owner);},revived:recordRevival,inherit(owner,unit,sources){if(!sources?.noRelic)window.RelicSystem.inherit(owner,unit,sources);combatStats.reset(unit);ensureRuntime(unit).baseAtkAtBattleStart=unit.atk;}});

  // Champion hooks are keyed independently from legacy card/passive switches.
  const champions = (() => {
    const prefix = 'tower-champion-';
    const id = unit => {
      if (passiveSuppressed(unit)) return '';
      const native = unit?.passiveState?.spookyStolenPassives?.[cardIdOf(unit)]?'':cardIdOf(unit);
      const effective = getEffectivePassiveCardId(unit);
      if (native === prefix + 'shadow' && effective.startsWith(prefix) && effective !== native) return effective.slice(prefix.length);
      if(passiveScopes.get(unit)?.copy)return effective.startsWith(prefix)?effective.slice(prefix.length):'';
      return native.startsWith(prefix) ? native.slice(prefix.length) : effective.startsWith(prefix) ? effective.slice(prefix.length) : '';
    };
    const state = unit => ensureRuntime(unit).champion ||= { attacks: 0, modeAttacks: 0, candies: 0, form: 1, reverting: 0, positive: 50, negative: 50, locked: false, clones: [], initialized: false };
    const atk = unit => computeWeakenedAtk(unit);
    const pick = list => list[Math.min(list.length - 1, Math.floor(Math.random() * list.length))];
    const rand = (min, max) => min + Math.min(max - min, Math.floor(Math.random() * (max - min + 1)));
    const uncloneable = unit => unit?.godValleyReanimated || mimicProtected(unit) || content?.forbidden(unit) || bleach?.forbidden(unit) || unit?.isTitanCrystal || akatsuki?.uncloneable(unit) || ([prefix + 'normal',prefix + 'reaper','boss-event-alucard','tower-champion-shadow-200'].includes(cardIdOf(unit)) || ['normal','reaper'].includes(id(unit)) || getEffectivePassiveCardId(unit) === 'boss-event-alucard') || Boolean(unit?.championPermanentDeath || unit?.grimoireRevived) || hasPassive(unit,prefix+'normal') || hasPassive(unit,prefix+'reaper') || hasPassive(unit,'boss-event-alucard') || hasPassive(unit,'tower-champion-shadow-200') || Boolean(unit?.spookyMyersDoomed) || cardIdOf(unit)==='saber-knight' || hasPassive(unit,'saber-knight') || cardIdOf(unit)==='sukuna-shibuya' || hasPassive(unit,'sukuna-shibuya');
    const noExternalRevive = unit => unit?.godValleyReanimated || mimicProtected(unit) || content?.forbidden(unit) || bleach?.forbidden(unit) || unit?.isTitanCrystal || akatsuki?.noExternalRevive(unit) || ([prefix + 'normal',prefix + 'reaper', prefix + 'snowing', 'alexander-anderson', 'tower-champion-shadow-200'].includes(cardIdOf(unit)) || ensureRuntime(unit).effectivePassiveId === 'alexander-anderson' || ['normal','reaper', 'snowing'].includes(id(unit))) || Boolean(unit?.championPermanentDeath || unit?.grimoireRevived) || [prefix+'normal',prefix+'reaper',prefix+'snowing','alexander-anderson','tower-champion-shadow-200'].some(key=>hasPassive(unit,key)) || Boolean(unit?.spookyMyersDoomed) || cardIdOf(unit)==='saber-knight' || hasPassive(unit,'saber-knight') || cardIdOf(unit)==='sukuna-shibuya' || hasPassive(unit,'sukuna-shibuya');
    function log(unit, text) { ensureRuntime(unit).lastPassiveTrigger = text; safeLog(`[CHAMPION] ${unit.display?.name || unit.card?.name}: ${text}`, 'passive', unit); }
    function describe(unit) {
      if (!unit) return null;
      const stolen = cardIdOf(unit) === prefix + 'shadow' && getEffectivePassiveCardId(unit) !== cardIdOf(unit);
      const crown = Boolean(state(unit).iceCrown);
      if (!stolen && !crown) return null;
      const passive = getPassive(unit);
      const result = stolen
        ? { name: `${unit.card.passive.name} + ${passive.name}`, description: `${unit.card.passive.description}\n\nStolen passive: ${passive.name}\n${passive.description}` }
        : { name: passive.name, description: passive.description };
      if (crown) {
        result.name += ' + Ice King Crown';
        result.description += '\n\nIce King Crown\n10% chance on a successful primary attack to freeze its target for 3 turns.';
      }
      return result;
    }
    function summon(bs, owner, hp, attack, kind, victim = null) {
      if ((owner?.grimoireRevived && kind==='duo') || !canCreateCompanion(owner) || (victim && (isGeneratedUnit(victim) || uncloneable(victim) || (!isAlive(victim) && noExternalRevive(victim))))) return null;
      const summonKind=kind==='converted'?'dark_aurora':kind;
      if(!companions.canSpawn(bs,owner,summonKind))return null;
      const card = victim?.card || { id: `champion-${kind}-summon`, name: kind === 'ghost' ? 'Ghost' : 'Naruto Clone', element: owner.card?.element, passive: null, stats: { hp, atk: attack }, image: owner.card?.image };
      const unit = { card, mutations: [...(owner.mutations || [])], display: { name: victim ? `${victim.display?.name || card.name} • Dark Aurora` : card.name, hp, atk: attack }, hp: Math.max(1, Math.floor(hp)), maxHp: Math.max(1, Math.floor(hp)), atk: Math.max(1, Math.floor(attack)), defeated: false, isClone: kind !== 'converted', isSummoned: true, isTemporaryAlly: true, championSummonType: kind, championOwner: owner, level: owner.level || 1 };
      if (bs.mode === 'tower' && bs.enemyTeam.includes(owner)) window.TowerSystem?.protectEnemyUnit(unit);
      ensureRuntime(unit).effectivePassiveId = victim ? getEffectivePassiveCardId(victim) : null;
      if(!companions.admit(bs,owner,unit,summonKind,kind==='ghost'?{hpSource:null,atkSource:owner}:undefined))return null;
      teamOf(bs, owner).push(unit); refreshUnitDisplay(unit); return unit;
    }
    function hit(bs, source, target, damage, options = {}) {
      if(hitRecursionDepth>2||source&&activeHitSources.has(source))return stoppedChain();
      options=attackOptions(options);
      hitRecursionDepth++;if(source)activeHitSources.add(source);try{
      if((options.isFollowUp||options.fateSupport||options.requiemSupport||options.followOwner)&&(!spooky.canFollow(source)||!spooky.canFollow(options.followOwner)))return {damage:0,killed:false,hit:false,skipped:true,hindered:true};
      if (!isAlive(target) || !(damage > 0)) return { damage: 0, killed: false };
      ({target,options}=stretchTarget(bs,source,target,options));
      recordFollowUp(bs,source,options);
      markAttackTarget(bs,source,target,options);if(attackMisses(bs,source,options))return{hit:false,damage:0,killed:false,missed:true};options={...options,specialAttack:options.specialAttack!==false,fearChecked:true};
      damage=directPotential(source,damage,options);
      const amount = options.akatsukiRawDamage?Math.max(0,damage):elementDamage(source, target, Math.max(1, Math.floor(damage * (state(source).heresy > 0 ? 0.91 : 1) * yuno.offensive(source,target))));
      if (raidSecrets.block(bs, source, target, options)) return { damage: 0, killed: false, raidBlocked: true };
      if (options.passiveAttack!==false && !options.championCounter && shouldReflectPassiveAttack(target, source, { passiveAttack: true })) {
        const reflected = damageUnit(bs, target, source, Math.max(1, Math.floor(getBaseAtk(source) * .50)), { passiveAttack: true, championCounter: true });
        if (reflected.killed) { onKill(bs, target, source); onTeammateDeath(bs, source); }
        return { damage: 0, killed: false, reflected: true };
      }
      if (!options.stretchyScale&&!options.adventureSword && !hasPassive(source,'the-mourner') && amount >= target.hp && tower200.offensive(bs,source,target)===1 && relic.attackMultiplier(source,{championSkill:true,...options})===1 && !deferFatality(bs, target) && !godValley.shouldDefer(bs,source,target,options) && onFatalityAttempt(bs, target, source, amount, options)) return { damage: 0, killed: false };
      const result = damageUnit(bs, source, target, amount, { passiveAttack: true, championSkill: true, ...options, potentialDamageApplied:true, raidBlockChecked: true, elementApplied: true, yunoDamageApplied:true });
      if(result.absorbed||result.dodged||result.immune||result.invincible||result.reflected||result.raidBlocked||result.missed||result.skipped)return {...result,hit:false};
      onHitTaken(bs, target, source, { hit: true, damage: result.damage, championCounter: options.championCounter });
      if (result.killed) { onKill(bs, source, target); onTeammateDeath(bs, target); }
      return result;
      }finally{hitRecursionDepth--;if(source)activeHitSources.delete(source);}
    }
    function area(bs, unit, targets, damage, options = {}) {
      const foes=[...new Set(targets)].filter(isAlive),geometry={label:options.areaLabel||'Area Burst'};
      if(options.fullTeam&&bs.spatial){
        // Size the telegraph to the actual farthest enemy. A full-team native
        // passive must not be silently downgraded to the usual local AoE radius.
        const origin=bs.spatial.point(unit),scale=bs.spatial.scale||1;
        if(origin)geometry.radius=Math.max(2.35,...foes.map(v=>{const p=bs.spatial.point(v);return p?(Math.hypot(p.x-origin.x,p.y-origin.y)+(bs.spatial.radius?.(v)||0))/scale+.02:0;}));
      }
      const spatial=spatialTargets(bs,unit,activeDefender(bs,unit),'blast',geometry,foes);
      for(const target of options.fullTeam?foes:spatial)hit(bs,unit,target,typeof damage==='function'?damage(target):damage,options);
    }
    function execute(bs, unit, target) {
      if (!isAlive(target) || !sourcePassiveAllowed(target, unit)) return;
      const before = target.hp;
      if (onFatalityAttempt(bs, target, unit, before) || fatal(bs, target)) return;
      target.hp = 0; target.defeated = true;
      recordBattleDamage(bs, unit, target, before);
      death(bs, target, unit); onKill(bs, unit, target); onTeammateDeath(bs, target);
      refreshUnitDisplay(target);
    }
    function form(unit) {
      const c = state(unit); if (c.reverting > 0) return;
      const next = c.candies >= 100 ? 6 : c.candies >= 76 ? 5 : c.candies >= 51 ? 4 : c.candies >= 26 ? 3 : c.candies >= 11 ? 2 : 1;
      if (c.form === next) return;
      const previousForm=c.form;
      if (c.form === 2 && c.formHp) {
        combatStats.set(unit,'hp','candy-form',0); c.formHp = 0;
        const runtime = ensureRuntime(unit);
        runtime.maxHpBonusPct = Math.max(0, runtime.maxHpBonusPct - .50);
        runtime.displayHpBonusPct = Math.max(0, runtime.displayHpBonusPct - .50);
      }
      c.form = next;
      if (next === 2) { c.formHp = combatStats.set(unit,'hp','candy-form',.50,!isBleeding(unit)); ensureRuntime(unit).displayHpBonusPct += .50; }
      watch.change(unit,previousForm,next);refreshUnitDisplay(unit); log(unit, `Candy Form ${next} • ${c.candies} candies`);
    }
    function duo(bs, unit, target) {
      const c = state(unit); if (!target || c.enemy === target) return;
      // EXP Monsters form one continuous training encounter. Replacing a dummy
      // must not reroll Naruto into Sasuke and dismiss newly created clones.
      if (bs.mode === 'exp-time-trial' && target.isExpMonster && c.enemy?.isExpMonster && c.mode) { c.enemy = target; return; }
      const previousMode=c.mode;
      c.enemy = target; c.mode = Math.random() < 0.5 ? 'naruto' : 'sasuke'; c.modeAttacks ??= c.attacks;
      if (c.mode === 'sasuke') { for (const clone of c.clones) { clone.championDismissed = true; clone.hp = 0; clone.defeated = true; } c.clones = []; }
      else if (ensureRuntime(unit).shieldKind === 'sasuke') { yuno.clearLegacyShield(unit); ensureRuntime(unit).shieldKind = ''; c.shieldTurns = 0; }
      if(previousMode)watch.change(unit,previousMode,c.mode);
      log(unit, `Datebayo • ${c.mode.toUpperCase()}`);
    }
    function protect(bs, unit) {
      const c = state(unit); if (!isAlive(c.protected)) c.protected = pick(alliesOf(bs, unit, false)) || null;
    }
    function entry(bs, unit) {
      if(bs.mode==='ball-arena'&&!ballEntered.get(bs)?.has(unit))return;
      const code = id(unit); if (!code) return;
      const c = state(unit); if (c.activeCode === code) return; c.initialized = true; c.activeCode = code;
      if (code === 'raining') {
        c.aqua = bs.playerTeam.includes(unit) ? bs.championChoices?.aqua || 'hp' : Math.random() < 0.5 ? 'hp' : 'rewards';
        const side = bs.playerTeam.includes(unit) ? 'player' : 'enemy'; bs.championAquaHpApplied ||= {};
        if (c.aqua === 'hp' && !bs.championAquaHpApplied[side]) { bs.championAquaHpApplied[side] = true; for (const ally of alliesOf(bs, unit)) applyMaxHpBonus(ally, 0.50); }
        log(unit, c.aqua === 'hp' ? 'Aqua • team HP +50%' : 'Aqua • reward bonus +50%');
      }
      if (code === 'eclipse') protect(bs, unit);
      if (code === 'tsukuyomi'&&phases.own(bs,unit)) duo(bs, unit, activeDefender(bs, unit));
    }
    function meter(bs, unit, positive) {
      const c = state(unit); if (c.locked || !isAlive(unit)) return;
      const gain = watch.resource(unit,rand(10, 20)); c.positive = clamp(c.positive + (positive ? gain : -gain), 0, 100); c.negative = 100 - c.positive;
      if(bs.mode==='ball-arena')safeLog('[CHAMPION] '+(unit.display?.name||unit.card.name)+' Emotional Meter +'+Number(c.positive.toFixed(2))+'% / −'+Number(c.negative.toFixed(2))+'%.','passive',unit,bs);
      if (c.positive >= 100) {
        c.locked = true; for (const ally of alliesOf(bs, unit)) { applyMaxHpBonus(ally, 1); applyPermanentAtkBonus(ally, .25); } log(unit, 'Emotional Meter • POSITIVE LOCK');
      } else if (c.negative >= 100) {
        c.locked = true; const damage = atk(unit) * 25; area(bs, unit, enemiesOf(bs, unit), damage,{fullTeam:true,areaLabel:'Emotional Burst'});
        unit.championPermanentDeath = true; unit.hp = 0; unit.defeated = true; death(bs, unit, null); log(unit, 'Emotional Meter • NEGATIVE • permanent death');
      }
    }
    function beforeAttack(bs, unit, target, options) {
      if (options.isFollowUp || options.isCounter) return;
      const c = state(unit); c.attacks++;
      if (id(unit) === 'normal') meter(bs, unit, true);
      if (id(unit) === 'tsukuyomi') { duo(bs, unit, target); c.modeAttacks = c.attacks; }
      if (id(unit) === 'sugar' && c.reverting <= 0 && c.form !== 6) { c.candies = Math.min(100, c.candies + watch.resource(unit,rand(1, 3) + (c.form === 1 ? 1 : 0))); form(unit); }
    }
    function incoming(bs, target) { if (id(target) === 'normal') meter(bs, target, false); }
    function multiplier(unit, target, options) {
      if (options.isFollowUp) return 1;
      const c = state(unit), code = id(unit);
      if (code === 'sunny' && options.critical && c.solarFirstCritLanded) return potentialFactor(unit,3);
      if (code === 'sugar' && c.form === 1 && !c.reverting) return potentialFactor(unit,1.25);
      if (code === 'tsukuyomi' && c.mode === 'naruto' && c.modeAttacks % 3 === 0) return potentialFactor(unit,3);
      if (code === 'snowing' && ensureRuntime(target).freezeTurns > 0) return potentialFactor(unit,1.5);
      return 1;
    }
    function dodgeChance(unit) { const c = state(unit); return id(unit) === 'sugar' && c.form === 4 ? .76 : id(unit) === 'tsukuyomi' && c.mode === 'sasuke' ? .20 : 0; }
    function dodge(bs, unit, attacker, outcome) {
      const c = state(unit);
      if (id(unit) === 'sugar' && c.form === 4) { c.candies = Math.min(100, c.candies + watch.resource(unit,5)); heal(unit, unit.maxHp * .076, 'CANDY DODGE', bs, unit); ensureRuntime(unit).stunTurns = Math.max(1, ensureRuntime(unit).stunTurns); form(unit); }
      if (id(unit) === 'tsukuyomi' && c.mode === 'sasuke') {
        if (sourcePassiveAllowed(attacker, unit)) {
        addDot(attacker, 'burn', 5, Math.max(1, Math.floor(atk(unit) * .25)), unit);
        const burns = ensureRuntime(attacker).burn; if (burns.length) burns[burns.length - 1].championEndStun = true;
        }
        addShield(unit, Math.max(1, Math.floor(outcome.incomingDamage || attacker.atk)), 'sasuke'); c.shieldTurns = 3; c.shieldCreatedAt = bs.turnCount;
      }
    }
    function afterAttack(bs, unit, target, outcome, options) {
      const c = state(unit), code = id(unit);
      if (code === 'sunny' && outcome.critical && outcome.hit && outcome.damage > 0 && !c.solarFirstCritLanded) {
        c.solarFirstCritLanded = true;
        if (isAlive(target) && sourcePassiveAllowed(target, unit)) addDot(target, 'burn', 3, Math.max(1, Math.floor(atk(unit) * .33)), unit);
      }
      if (options.isFollowUp || options.isCounter || !isAlive(unit)) return;
      if (c.iceCrown && outcome.hit && Math.random() < potentialRate(c.iceCrownOwner||unit,.10) && isAlive(target) && sourcePassiveAllowed(target, unit)) setStatus(target, 'freezeTurns', 3, unit);
      if (code === 'sugar') {
        if (c.form === 3 && outcome.damage > 0) summon(bs, unit, outcome.damage, atk(unit) * .10, 'ghost');
        if (c.form === 5 && c.attacks % 3 === 0) {
          const pool = enemiesOf(bs, unit), chosen = []; while (pool.length && chosen.length < 3) { const v = pick(pool); pool.splice(pool.indexOf(v), 1); chosen.push(v); } area(bs, unit, chosen, atk(unit) * .50,{fullTeam:bs.mode==='ball-arena'});
        }
        if (c.form === 6) { area(bs, unit, enemiesOf(bs, unit).filter(v => v !== target), atk(unit),{fullTeam:bs.mode==='ball-arena'}); c.candies = Math.max(0, c.candies - 1); if (!c.candies) { c.form = 1; watch.change(unit,6,1); c.reverting = 5; ensureRuntime(unit).stunTurns = 5; log(unit, 'Candy reversion • stunned 5 turns'); } }
      }
      if (code === 'reaper' && c.attacks % 2 === 0) area(bs, unit, enemiesOf(bs, unit), v => atk(v) * .60,{fullTeam:bs.mode==='ball-arena'});
      if (code === 'tsukuyomi') {
        if (c.mode === 'naruto') {
          if (c.modeAttacks % 3 === 0) { const clone = summon(bs, unit, unit.maxHp * .10, atk(unit) * .10, 'duo'); if (clone) c.clones.push(clone); }
          c.clones = c.clones.filter(isAlive);
          for (const clone of c.clones) {
            const enemy = isAlive(target) ? target : activeDefender(bs, unit);
            if (isAlive(enemy)) hit(bs, clone, enemy, atk(clone),{isFollowUp:true,followOwner:unit});
            else if (bs.mode === 'exp-time-trial' && bs.trial) (bs.trialCompanionActions ||= []).push({owner:unit,clone,duoState:c});
          }
        } else if (c.modeAttacks % 2 === 0) area(bs, unit, enemiesOf(bs, unit), atk(unit) * .50,{fullTeam:bs.mode==='ball-arena'});
      }
      if (code === 'heavenly' && c.attacks % 2 === 0) {
        const zealous = enemiesOf(bs, unit).some(v => state(v).heresy > 0);
        if (Math.random() < potentialRate(unit,(zealous ? .66 : .33))) {
          for (const enemy of enemiesOf(bs, unit)) { const result = hit(bs, unit, enemy, atk(unit) * (zealous ? .66 : .50)); if (result.damage > 0 && Math.random() < potentialRate(unit,(zealous ? .33 : .66)) && sourcePassiveAllowed(enemy, unit)) state(enemy).heresy = rand(1, 3); }
          log(unit, zealous ? 'Divine Light • ZEALOUS' : 'Divine Light');
        }
      }
    }
    function hitTaken(bs, unit, attacker, outcome) {
      const c = state(unit), code = id(unit);
      if (code === 'sugar' && c.form === 2 && c.candies > 0 && isAlive(unit)) { c.candies=Math.max(0,c.candies-1); heal(unit, unit.maxHp * .03, 'CANDY EATER', bs, unit); form(unit); }
      if (code === 'malevolent' && isAlive(unit) && Math.random() < potentialRate(unit,.66)) { heal(unit, unit.maxHp * .06, 'MALEVOLENT KITCHEN', bs, unit); applyPermanentAtkBonus(unit, watch.gain(unit,.09)); }
      if (code === 'reaper' && outcome.damage > 0 && !outcome.championCounter && isAlive(unit) && isAlive(attacker) && Math.random() < potentialRate(unit,.06)) hit(bs, unit, attacker, outcome.damage * .50, { championCounter: true });
      if (code === 'snowing' && Math.random() < potentialRate(unit,.20) && isAlive(attacker) && sourcePassiveAllowed(attacker, unit)) setStatus(attacker, 'freezeTurns', 2, unit);
    }
    function fatal(bs, unit, source = null) {
      if(mimicProtected(unit))return false;
      const code = id(unit), c = state(unit);
      if (cardIdOf(unit)==='saber-knight'||hasPassive(unit,'saber-knight'))return false;
      if (unit.championPermanentDeath || cardIdOf(unit)==='tower-champion-shadow-200' || hasPassive(unit,'tower-champion-shadow-200')) return false;
      if(akatsuki.noLife(unit))return false;
      if(titan.fatal(bs,unit)||akatsuki.fatal(bs,unit,source||ensureRuntime(unit).lastAttacker))return true;
      if (enten.fatal(bs, unit)) return true;
      if (ragna.fatal(bs, unit)) return true;
      if (requiem.fatal(bs, unit)) return true;
      if (grimoire.fatal(bs, unit)) return true;
      if (raidSecrets.rescue(bs, unit, {fatal:true})) return true;
      if (code === 'snowing' && c.iceTurns > 0) { unit.hp = Math.min(unit.hp, 1); unit.defeated = false; return true; }
      if(spooky.revive(bs,unit))return true;
      if (isBleeding(unit)) return false;
      if(fate.fatal(bs,unit))return true;
      if (expansion.fatal(bs, unit)) return true;
      if (code === 'reaper' && !c.revived) { c.revived = true; unit.hp = unit.maxHp; unit.defeated = false; applyPermanentAtkBonus(unit, 1.00); log(unit, 'Aizen • full revival +100% ATK for the match'); return true; }
      if (code === 'snowing' && !c.revived) { c.revived = true; unit.hp = unit.maxHp; unit.defeated = false; c.iceTurns = 5; c.iceStartedAt = bs.turnCount || 0; log(unit, 'Ice King • 5-turn afterlife'); return true; }
      return false;
    }
    function death(bs, unit, attacker) {
      if(window.TrainingDummySystem?.isTarget(bs,unit)){window.TrainingDummySystem.restore(unit);return false;}
      if (isAlive(unit)) return false;
      if(cardIdOf(unit)===prefix+'normal'||hasPassive(unit,prefix+'normal'))unit.championPermanentDeath=true;
      if(mimicProtected(unit)){
        if(surviveAmazingHit(bs,unit))return true;
        // No borrowed or external revival may restart the nine-life counter.
        unit.championPermanentDeath=true;
        discardAmazingCopy(bs,unit);
        return permanentDeath(bs,unit,attacker);
      }
      if(unit.ballerExecuted)return permanentDeath(bs,unit,attacker);
      if(unit.akatsukiSealed){if(!state(unit).deathHandled){state(unit).deathHandled=true;host.onUnitDefeated?.(bs,unit,attacker);}return false;}
      if(state(unit).akatsukiPermanentHandled)return false;
      if(bleach?.forbidden(unit)||akatsuki.noLife(unit)){requiem.death(bs,unit);spooky.death(bs,unit);raidSecrets.death(bs,unit);return permanentDeath(bs,unit,attacker);}
      if(titan.fatal(bs,unit)||akatsuki.fatal(bs,unit,attacker))return true;
      if(enten.fatal(bs,unit))return true;
      if(ragna.fatal(bs,unit))return true;
      if(spooky.revive(bs,unit))return true;
      const borrowedReviveForbidden=noExternalRevive(unit);
      requiem.death(bs,unit);
      if (!state(unit).deathHandled && raidSecrets.rescue(bs, unit, {fatal:true})) return true;
      const hermesRevived=!unit.championPermanentDeath&&cardIdOf(unit)!=='saber-knight'&&!hasPassive(unit,'saber-knight')&&alucard.revive(bs,unit);
      spooky.death(bs,unit);
      if(hermesRevived)return true;
      raidSecrets.death(bs, unit);
      const c = state(unit); if (c.deathHandled) return false; c.deathHandled = true;
      const owner = unit.championOwner;
      if (!unit.championDismissed && unit.championSummonType === 'duo' && isAlive(owner)) heal(owner, owner.maxHp * .10, 'NARUTO CLONE', bs, owner);
      const reviver = !isGeneratedUnit(unit) && !borrowedReviveForbidden && !noExternalRevive(unit) && !isBleeding(unit) && (c.darkRevives || 0) < 2
        ? alliesOf(bs, unit, false).find(ally => canCreateCompanion(ally) && companions.canRevive(bs,ally,unit,'dark_revive') && (!passiveSuppressed(ally) && (cardIdOf(ally) === prefix + 'shadow' || hasPassive(ally,prefix+'shadow')))) : null;
      if (reviver && companions.admitRevive(bs,reviver,unit,'dark_revive')) {
        const team = teamOf(bs, unit), key = team === bs.playerTeam ? 'playerIndex' : 'enemyIndex';
        // Capture the next living fighter before reviving/moving the victim.
        const active = firstLiving(team, Number(bs[key]) || 0);
        c.darkRevives = (c.darkRevives || 0) + 1; unit.maxHp = reviver.maxHp; unit.hp = unit.maxHp; unit.atk = reviver.atk; window.RelicSystem.rebase(unit,reviver); combatStats.reset(unit); unit.defeated = false; c.deathHandled = false;
        const at = team.indexOf(unit); if (at >= 0) team.splice(at, 1); team.push(unit);
        bs[key] = Math.max(0, team.indexOf(active || unit));
        ensureRuntime(unit).passiveSuppressedUntilDeath = false;
        refreshUnitDisplay(unit); log(reviver, `Dark Aurora • original teammate reserve revival ${c.darkRevives}/2`); return true;
      }
      return permanentDeath(bs,unit,attacker);
    }
    function permanentDeath(bs,unit,attacker){
      const c=state(unit);
      if(state(unit).akatsukiPermanentHandled)return false;
      if(!mimicProtected(unit)&&!unit.ballerExecuted&&akatsuki.reviveAlly(bs,unit))return true;
      state(unit).deathHandled=true;state(unit).akatsukiPermanentHandled=true;
      akatsuki.died(bs,unit,attacker);titan.died(bs,unit);
      shibuya.death(bs,unit,attacker);
      fate.death(bs,unit);
      expansion.death(bs, unit, attacker);
      grimoire.death(bs, unit);
      spooky.defeated(bs,unit);
      gomen.defeated(bs,unit);
      mourner.corpse(bs,unit);
      host.onUnitDefeated?.(bs, unit, attacker);
      questSkills.turn(bs);
      if (id(unit) === 'snowing') {
        unit.championPermanentDeath = true;
        if (!c.crownGiven) { c.crownGiven = true; if (Math.random() < potentialRate(unit,.58)) { const recipient = pick(alliesOf(bs, unit, false)); if (recipient) { state(recipient).iceCrown = true; state(recipient).iceCrownOwner = unit; log(recipient, 'ICE KING CROWN • 10% freeze for 3 turns'); } } }
      }
      if (id(unit) === 'eclipse' && c.protected && isAlive(attacker) && Math.random() < potentialRate(unit,.08)) execute(bs, unit, attacker);
      ensureRuntime(unit).passiveSuppressedUntilDeath = false;
      return false;
    }
    function kill(bs, unit, victim) {
      const c = state(unit);
      for (const ally of alliesOf(bs, unit)) if (!passiveScopes.get(unit)?.copy && hasPassive(ally,prefix+'eclipse') && passiveRuntimeFor(ally,prefix+'eclipse').champion?.protected === unit) heal(ally, ally.maxHp * .80, 'CALAMITY', bs, ally);
      if (canCreateCompanion(unit) && !passiveSuppressed(unit) && !isGeneratedUnit(victim) && (id(unit) === 'shadow' || (cardIdOf(unit) === prefix + 'shadow'&&!unit.passiveState?.spookyStolenPassives?.[prefix+'shadow'])) && isAlive(unit) && companions.canSpawn(bs,unit,'dark_aurora') && Math.random() < akatsuki.cloneChance(unit,.29) && !uncloneable(victim) && !noExternalRevive(victim)) {
        const stolen = getEffectivePassiveCardId(victim), converted = summon(bs, unit, unit.maxHp, unit.atk, 'converted', victim);
        if (converted) {
          if (c.formHp) {
            combatStats.set(unit,'hp','candy-form',0);
            ensureRuntime(unit).maxHpBonusPct = Math.max(0, ensureRuntime(unit).maxHpBonusPct - .50);
            ensureRuntime(unit).displayHpBonusPct = Math.max(0, ensureRuntime(unit).displayHpBonusPct - .50);
          }
          for (const summon of c.clones) { summon.championDismissed = true; summon.hp = 0; summon.defeated = true; }
          replaceIdentity(bs,unit,stolen,false);
          if (ensureRuntime(unit).shieldKind === 'sasuke') {
            yuno.clearLegacyShield(unit); ensureRuntime(unit).shieldKind = '';
            removeActiveTag(unit, 'sasuke-shield');
          }
          const retainedEffects = { attacks: c.attacks, modeAttacks: c.modeAttacks, heresy: c.heresy || 0, iceCrown: Boolean(c.iceCrown), darkRevives: c.darkRevives || 0 };
          delete ensureRuntime(unit).champion;
          Object.assign(state(unit), retainedEffects);
          const team = teamOf(bs, unit), at = team.indexOf(unit);
          const key = team === bs.playerTeam ? 'playerIndex' : 'enemyIndex', active = team[Number(bs[key]) || 0];
          team.splice(team.indexOf(converted), 1); team.splice(at, 0, converted);
          // A frontline conversion takes its owner's place; reserve kills do
          // not displace a different fighter that is already active.
          bs[key] = active === unit ? at : Math.max(0, team.indexOf(active));
          runOnEntry(bs, converted); entry(bs, converted);
          runOnEntry(bs, unit); entry(bs, unit);
          log(unit, 'DARK AURORA • converted frontline + stolen passive');
        }
      }
    }
    function guardianFor(bs, target) {
      return alliesOf(bs, target, false).find(v => hasPassive(v,prefix+'eclipse') && passiveRuntimeFor(v,prefix+'eclipse').champion?.protected === target) || null;
    }
    function redirect(bs, target, attacker, amount, meta) {
      if (meta.championRedirect || amount <= 0) return amount;
      const guardian = guardianFor(bs, target);
      if (!guardian) return amount;
      // Split damage in place: neither target selection nor lineup indices change.
      // Keep the odd point on the protected unit so integer damage is conserved.
      const redirected = Math.floor(amount * potentialRate(guardian,.50));
      if (!redirected) return amount;
      const reflected = Math.random() < potentialRate(guardian,.08);
      const receiver = reflected ? attacker : guardian;
      const source = reflected ? guardian : attacker;
      if (isAlive(receiver)) {
        const before = receiver.hp;
        const prevented = redirected >= before && onFatalityAttempt(bs, receiver, source, redirected, meta);
        if (prevented) recordBattleDamage(bs, source, receiver, before);
        else {
          const result = damageUnit(bs, source, receiver, redirected, { championRedirect: true, championCounter: true, passiveAttack: true, elementApplied: true });
          onHitTaken(bs, receiver, source, { hit: true, damage: result.damage, championCounter: true });
          host.showBattleFloatingText?.(receiver, `-${result.damage}`, 'damage');
          if (result.killed) { onKill(bs, source, receiver); onTeammateDeath(bs, receiver); }
        }
      }
      log(guardian, reflected ? 'Calamity reflected the shared damage; positions unchanged' : 'Calamity absorbed half the damage; positions unchanged');
      return amount - redirected;
    }
    function turn(bs, attacker) {
      for (const unit of phaseUnits(bs).filter(isAlive)) {
        entry(bs, unit); const code = id(unit), c = state(unit);
        if (code === 'eclipse') protect(bs, unit);
        if (code === 'tsukuyomi'&&phases.own(bs,unit)) duo(bs, unit, activeDefender(bs, unit));
        if (code === 'malevolent' && c.attacks >= 5 && phases.own(bs,unit)) area(bs, unit, enemiesOf(bs, unit), atk(unit) * .25,{fullTeam:bs.mode==='ball-arena'});
        if (code === 'raining' && unit !== attacker && teamOf(bs, unit).includes(attacker) && isAlive(attacker)) { heal(attacker, attacker.maxHp * .10, 'AQUA SUPPORT', bs, unit); applyPermanentAtkBonus(attacker, .022); }
      }
    }
    function endTurn(bs, attacker) {
      if (attacker) { const c = state(attacker); if (c.heresy > 0) c.heresy--; if (c.reverting > 0) c.reverting--; }
      for (const unit of phaseUnits(bs)) {
        const c = state(unit);
        if (id(unit) === 'tsukuyomi' && isAlive(unit)&&phases.own(bs,unit)) duo(bs, unit, activeDefender(bs, unit));
        if (phases.own(bs,unit)&&c.shieldTurns > 0 && bs.turnCount > c.shieldCreatedAt) { c.shieldTurns--; if (!c.shieldTurns && ensureRuntime(unit).shieldKind === 'sasuke') { yuno.clearLegacyShield(unit); ensureRuntime(unit).shieldKind = ''; } }
        if (phases.own(bs,unit)&&c.iceTurns > 0 && bs.turnCount > c.iceStartedAt && isAlive(unit)) { c.iceTurns--; if (!c.iceTurns) { unit.championPermanentDeath = true; unit.hp = 0; unit.defeated = true; death(bs, unit, null); log(unit, 'Ice King afterlife ended'); } }
      }
    }
    function rewards(bs, profile) {
      const aqua = (bs.playerTeam || []).some(unit => hasPassive(unit,prefix+'raining') && passiveRuntimeFor(unit,prefix+'raining').champion?.aqua === 'rewards');
      if (aqua) { profile.reward = Math.floor(profile.reward * 1.5); profile.experience = Math.floor(profile.experience * 1.5); profile.dropRateBonus = Number((profile.dropRateBonus * 1.5).toFixed(2)); profile.passiveMultiplier *= 1.5; }
      return profile;
    }
    function badges(unit) {
      const c = state(unit), rows = [];
      const add = label => rows.push({ icon: '✦', label, tone: 'passive' });
      if (id(unit) === 'sugar') add(`FORM ${c.form} • CANDY ${c.candies}/100`);
      if (id(unit) === 'tsukuyomi') add(`DATEBAYO ${c.mode || '—'} • CLONES ${c.clones.filter(isAlive).length}`);
      if(id(unit)==='normal'){const positive=Number(c.positive.toFixed(2)),negative=Number(c.negative.toFixed(2));rows.push({key:'emotion',name:'Emotional Meter',icon:'✦',label:'EMOTION +'+positive+'% / −'+negative+'%'+(c.locked?' LOCKED':''),tone:'passive',category:'passive',meter:{positive,negative,locked:!!c.locked}});}
      if (c.heresy) add(`HERESY ${c.heresy}t`); if (c.iceCrown) add('ICE KING CROWN'); if (c.iceTurns) add(`AFTERLIFE ${c.iceTurns}t`);
      return rows;
    }
    return { id, state, hit, area, entry, beforeAttack, incoming, multiplier, dodgeChance, dodge, afterAttack, hitTaken, fatal, death, kill, guardianFor, redirect, turn, endTurn, rewards, badges, uncloneable, noExternalRevive, describe };
  })();

  // Raid-exclusive hooks are also available to legitimately inherited passives.
  const raidSecrets = (() => {
    const id = unit => getEffectivePassiveCardId(unit);
    const state = unit => ensureRuntime(unit).raidSecret ||= {};
    const atk = unit => computeWeakenedAtk(unit);
    function burn(bs, unit, target, outcome) {
      if (!outcome.hit || !(outcome.damage > 0) || !isAlive(target) || !sourcePassiveAllowed(target, unit)) return;
      if (id(unit) === 'raid-secret-ace' && Math.random() < potentialRate(unit,.10)) addDot(target, 'burn', 3, Math.max(1, Math.floor(atk(unit))), unit);
      if (!passiveScopes.get(unit)?.copy && ensureRuntime(unit).brotherSoul && Math.random() < potentialRate(ensureRuntime(unit).brotherSoulOwner||unit,.10)) addDot(target, 'burn', 1, Math.max(1, Math.floor(atk(unit))), unit,{potentialOwner:ensureRuntime(unit).brotherSoulOwner||unit});
    }
    function hit(bs, source, target, amount, options = {}) {
      if (!isAlive(source) || !isAlive(target) || !(amount > 0)) return { damage: 0, killed: false };
      if (block(bs, source, target, options)) return { damage: 0, killed: false, raidBlocked: true };
      const heresyFactor = options.raidCounter && champions.state(source).heresy > 0 ? .91 : 1;
      const value = elementDamage(source, target, Math.max(1, Math.floor(directPotential(source,amount,options) * heresyFactor * yuno.offensive(source,target)))), before = target.hp;
      if (!options.raidCounter && shouldReflectPassiveAttack(target, source, { passiveAttack: true })) return hit(bs, target, source, getBaseAtk(source) * .50, { raidCounter: true });
      if (value >= before && tower200.offensive(bs,source,target)===1 && relic.attackMultiplier(source,{raidSkill:true,...options})===1 && !deferFatality(bs, target) && !godValley.shouldDefer(bs,source,target,options) && onFatalityAttempt(bs, target, source, value, options)) { recordBattleDamage(bs, source, target, before); return { damage: 0, killed: false }; }
      const result = damageUnit(bs, source, target, value, { passiveAttack: true, raidSkill: true, ...options, potentialDamageApplied:true, raidBlockChecked: true, elementApplied: true, yunoDamageApplied:true });
      if(result.raidBlocked||result.absorbed||result.dodged||result.immune||result.invincible||result.reflected||result.missed||result.skipped)return {...result,hit:false};
      onHitTaken(bs, target, source, { hit: true, damage: result.damage, championCounter: Boolean(options.raidCounter) });
      burn(bs, source, target, { ...result, hit: true });
      if (result.killed) { onKill(bs, source, target); onTeammateDeath(bs, target); }
      return result;
    }
    function block(bs, attacker, target, meta) {
      if (meta.raidBlockChecked || meta.raidCounter || meta.championRedirect || !isAlive(attacker)) return false;
      const marco = alliesOf(bs, target, false).find(unit => hasPassive(unit,'raid-secret-marco'));
      if (!marco || Math.random() >= potentialRate(marco,.10)) return false;
      safeLog(`[PASSIVE] ${marco.display?.name || 'Marco'} blocked the teammate's attack and counters for 200% ATK.`, 'passive', marco, bs);
      hit(bs, marco, attacker, atk(marco) * 2, { raidCounter: true });
      return true;
    }
    function rescuer(bs, target) {
      if (!target || target.championPermanentDeath || target.grimoireRevived || target.spookyMyersDoomed || cardIdOf(target)==='saber-knight'||hasPassive(target,'saber-knight')) return null;
      return alliesOf(bs, target, false).find(unit => hasPassive(unit,'raid-secret-marco') && !passiveRuntimeFor(unit,'raid-secret-marco').raidSecret?.rescued) || null;
    }
    function canRescue(bs, target) { return Boolean(rescuer(bs, target)); }
    function rescue(bs, target, options = {}) {
      if (!target || (!options.fatal && (!isAlive(target) || target.hp >= target.maxHp * .10))) return false;
      const marco = rescuer(bs, target); if (!marco) return false;
      const team = teamOf(bs, target), at = team.indexOf(target), from = team.indexOf(marco);
      if (at < 0 || from < 0) return false;
      // Claim before any heal/counter hook. Fatal rescue prevents death rather
      // than invoking the defeated unit's revival/death/kill handlers.
      (passiveRuntimeFor(marco,'raid-secret-marco').raidSecret ||= {}).rescued = true;
      target.hp = Math.max(1, target.hp); target.defeated = false;
      [team[at], team[from]] = [team[from], team[at]];
      heal(target, Math.max(0, target.maxHp - target.hp), 'PHOENIX RESCUE', bs, marco);
      refreshUnitDisplay(target); ensureCurrentIndices(bs);
      safeLog(`[PASSIVE] Marco prevented an ally's defeat or low-HP danger, swapped positions, and restored HP once this match.`, 'passive');
      return true;
    }
    function dodge(bs, unit, attacker) {
      if (id(unit) === 'raid-secret-mihawk') hit(bs, unit, attacker, atk(unit) * 5, { raidCounter: true });
      if (id(unit) === 'raid-secret-marco') for (const ally of alliesOf(bs, unit)) applyMaxHpBonus(ally, .10);
    }
    function afterAttack(bs, unit, target, outcome, options) {
      burn(bs, unit, target, outcome);
      if (id(unit) !== 'raid-secret-mihawk' || options.isFollowUp || options.isCounter || !(outcome.attackDamage > 0)) return;
      let offset = outcome.hit && outcome.damage > 0 ? 1 : 0;
      for (const enemy of enemiesOf(bs, unit).filter(enemy => enemy !== target)) {
        const result = hit(bs, unit, enemy, outcome.attackDamage * Math.pow(.75, offset));
        if (result.damage > 0) offset++;
      }
    }
    function death(bs, unit) {
      if (id(unit) !== 'raid-secret-ace' || isAlive(unit) || state(unit).soulGranted) return;
      state(unit).soulGranted = true;
      for (const ally of alliesOf(bs, unit, false)) { ensureRuntime(ally).brotherSoul = true; ensureRuntime(ally).brotherSoulOwner = unit; addActiveTag(ally, 'BROTHER SOUL'); }
      safeLog('[PASSIVE] Ace granted Brother Soul: 10% Burn chance, 1 turn, 100% ally ATK.', 'passive');
    }
    function turn(bs) {
      for (const unit of phaseUnits(bs).filter(isAlive)) {
        rescue(bs, unit);
        if (id(unit) !== 'raid-secret-mihawk' || !phases.own(bs,unit) || Math.random() >= potentialRate(unit,.25)) continue;
        const c = state(unit), runtime = ensureRuntime(unit);
        if (!c.hakiTurns) { watch.change(unit,'base','haki'); combatStats.set(unit,'atk','hawkeye-haki',2.50); runtime.displayAtkBonusPct += 2.50; }
        c.hakiTurns = 2; runtime.raidHakiReduction = .25; addActiveTag(unit, 'HAKI +250% ATK / 25% REDUCTION');
      }
    }
    function endTurn(bs) {
      for (const unit of phaseUnits(bs)) {
        const c = state(unit), runtime = ensureRuntime(unit);
        if (phases.own(bs,unit)&&c.hakiTurns > 0 && --c.hakiTurns === 0) {
          combatStats.set(unit,'atk','hawkeye-haki',0); runtime.displayAtkBonusPct = Math.max(0, runtime.displayAtkBonusPct - 2.50);
          runtime.raidHakiReduction = 0;watch.change(unit,'haki','base'); removeActiveTag(unit, 'HAKI +250% ATK / 25% REDUCTION');
        }
        rescue(bs, unit);
      }
    }
    function dodgeChance(unit) { return id(unit) === 'raid-secret-mihawk' ? .50 : id(unit) === 'raid-secret-marco' ? .10 : 0; }
    return { block, canRescue, rescue, dodge, afterAttack, death, turn, endTurn, dodgeChance };
  })();

  // New weather/evolution skills share the same damage, status and death pipeline.
  const expansion = (() => {
    const ids = new Set(['funny-valentine','dio-the-world','joseph-joestar','jolyne-joestar','tohth','emmu','josuke','akaza','awakened-doflamingo','prime-garp']);
    const id = unit => getEffectivePassiveCardId(unit);
    const state = unit => ensureRuntime(unit).expansion ||= { attacks: 0, clones: [] };
    const atk = unit => computeWeakenedAtk(unit);
    const pick = list => list.length ? list[Math.min(list.length - 1, Math.floor(Math.random() * list.length))] : null;
    function suppress(target, turns, permanent = false) {
      if (!target||godValley?.blocked(activeCombat,target,permanent?'passiveSuppressedUntilDeath':'passiveSuppressionTurns')) return;
      const r = ensureRuntime(target);
      if (permanent) r.passiveSuppressedUntilDeath = true;
      else r.passiveSuppressionTurns = Math.max(r.passiveSuppressionTurns || 0, turns);
    }
    function entry(bs, unit) {
      if(bs.mode==='ball-arena'&&!ballEntered.get(bs)?.has(unit))return;
      const code = id(unit), c = state(unit);
      if (!ids.has(code) || c.enteredCodes?.includes(code)) return;
      (c.enteredCodes ||= []).push(code);
      const timers = ensureRuntime(unit).cooldowns ||= {};
      if (code === 'dio-the-world') timers.theWorld = 5;
      if (code === 'awakened-doflamingo') timers.itoClone = 3;
      const team = teamOf(bs, unit), index = ensureRuntime(unit).initialLineupIndex ?? team.indexOf(unit);
      c.first = index === 0;
      if (code === 'tohth' && !c.first) c.marked = pick(enemiesOf(bs, unit));
      if (code === 'akaza' && !c.first) {
        const at = team.indexOf(unit); [team[0], team[at]] = [team[at], team[0]];
        applyPermanentAtkBonus(unit, .50); applyMaxHpBonus(unit, .25);
        bs[team === bs.playerTeam ? 'playerIndex' : 'enemyIndex'] = 0;
      }
    }
    function target(bs, unit, fallback, options) {
      if (options.isFollowUp || options.isCounter || teamOf(bs,unit).includes(fallback)) return fallback;
      const enemies = enemiesOf(bs, unit);
      if (id(unit) === 'jolyne-joestar') return enemies.sort((a,b) => a.hp - b.hp)[0] || fallback;
      if (id(unit) === 'akaza') return selectStrongestEnemy(bs, unit) || fallback;
      return fallback;
    }
    function cleanse(unit) {
      const r = ensureRuntime(unit);
      for (const key of ['stunTurns','freezeTurns','snailTurns','weakenAttackTurns','weakenAttackPct','noDodgeTurns','passiveSuppressionTurns','hypnosisTurns','incomingVulnerabilityTurns','incomingVulnerabilityPct']) r[key] = 0;
      delete r.shibuyaHypnosis; r.noDodgeAgainstUnit = false; r.burn = []; r.bleed = []; akatsuki.cleanse(unit); r.timeDilationPending = false;
      if (r.champion) r.champion.heresy = 0;
      // Cooldown timers are distinct from attack counters and buff durations.
      for (const key of Object.keys(r)) if (/cooldown(?:Turns)?$/i.test(key) && Number.isFinite(r[key])) r[key] = Math.max(0, r[key] - 4);
      if (r.cooldowns && typeof r.cooldowns === 'object') for (const key of Object.keys(r.cooldowns)) if (Number.isFinite(r.cooldowns[key])) r.cooldowns[key] = Math.max(0, r.cooldowns[key] - 4);
    }
    function beforeAttack(bs, unit, victim, options) {
      if (options.isFollowUp || options.isCounter || !ids.has(id(unit))) return;
      const c = state(unit); c.attacks++;
      if (id(unit) !== 'josuke') return;
      for (const ally of alliesOf(bs, unit)) cleanse(ally);
      if (!c.revived && canCreateCompanion(unit)) {
        const dead = teamOf(bs, unit).find(ally => ally !== unit && !isAlive(ally) && !isGeneratedUnit(ally) && !champions.noExternalRevive(ally) && !isBleeding(ally));
        if (dead && companions.admitRevive(bs,unit,dead,'josuke_revive')) {
          c.revived = true; dead.maxHp = unit.maxHp; dead.hp = dead.maxHp; dead.atk = atk(unit); window.RelicSystem.rebase(dead,unit); combatStats.reset(dead); dead.defeated = false;
          ensureRuntime(dead).passiveSuppressedUntilDeath = false;
          champions.state(dead).deathHandled = false; state(dead).deathNotified = false; cleanse(dead); refreshUnitDisplay(dead);
          safeLog('[PASSIVE] Crazy Diamond revived ' + dead.card.name, 'passive');
        }
      }
    }
    function multiplier(unit, victim, bs) {
      if (id(unit) === 'dio-the-world' && ensureRuntime(victim).freezeTurns > 0) return potentialFactor(unit,2);
      return id(unit) === 'akaza' && (!bs || victim === selectStrongestEnemy(bs,unit)) ? potentialFactor(unit,1.5) : 1;
    }
    function summon(bs, unit, ratio, kind) {
      if (unit.grimoireRevived || !canCreateCompanion(unit)) return null;
      const c = state(unit); c.clones = c.clones.filter(isAlive);
      if (!companions.canSpawn(bs,unit,kind)) return null;
      const hp = Math.max(1, Math.floor(unit.maxHp * potential(unit,ratio))), attack = Math.max(1, Math.floor(atk(unit) * potential(unit,ratio)));
      const clone = { card: { id: kind + '-clone', name: unit.card.name + ' Clone', element: unit.card.element, image: unit.card.image, stats: {hp, atk:attack}, passive: null }, display: { name: unit.card.name + ' Clone', hp, atk: attack }, hp, maxHp: hp, atk: attack, mutations: [...(unit.mutations || [])], defeated: false, isClone: true, isSummoned: true, isTemporaryAlly: true, expansionCloneType: kind, expansionOwner: unit };
      if (bs.mode === 'tower' && bs.enemyTeam.includes(unit)) window.TowerSystem.protectEnemyUnit(clone);
      if(!companions.admit(bs,unit,clone,kind))return null;
      teamOf(bs, unit).push(clone); c.clones.push(clone); ensureRuntime(clone); return clone;
    }
    function afterAttack(bs, unit, victim, outcome, options) {
      if (options.isFollowUp || options.isCounter || !isAlive(unit)) return;
      const code = id(unit), c = state(unit);
      const timers = ensureRuntime(unit).cooldowns ||= {};
      if (code === 'dio-the-world') timers.theWorld = Math.max(0,(timers.theWorld ?? 5)-1);
      if (code === 'awakened-doflamingo') timers.itoClone = Math.max(0,(timers.itoClone ?? 3)-1);
      if (code === 'funny-valentine') {
        if (Math.random() < akatsuki.cloneChance(unit,.14)) summon(bs, unit, .10, 'd4c');
        for (const clone of c.clones.filter(isAlive)) { const enemy = isAlive(victim) ? victim : activeDefender(bs, unit); if (enemy) champions.hit(bs, clone, enemy, atk(clone),{isFollowUp:true,followOwner:unit}); }
      }
      if (code === 'dio-the-world' && timers.theWorld === 0) {
        timers.theWorld = 5;
        if (Math.random() < potentialRate(unit,.5)) for (const enemy of enemiesOf(bs, unit)) { if (sourcePassiveAllowed(enemy, unit)) setStatus(enemy, 'freezeTurns', 2, unit); }
        else for (const enemy of enemiesOf(bs, unit).slice(0,3)) { const hit = champions.hit(bs, unit, enemy, atk(unit) * 3 * multiplier(unit,enemy,bs)); if (hit.damage > 0 && isAlive(enemy) && sourcePassiveAllowed(enemy,unit)) addDot(enemy,'bleed',3,atk(unit)*.66,unit); }
      }
      if (code === 'emmu' && outcome.hit && isAlive(victim) && Math.random() < potentialRate(unit,.17) && sourcePassiveAllowed(victim,unit)) {
        if (Math.random() < .5) setStatus(victim, 'stunTurns', 1, unit); else {ensureRuntime(victim).hypnosisTurns=1;window.StatPotential?.rememberStatus(victim,'hypnosisTurns',unit);}
      }
      if (code === 'akaza' && c.first) { const other = enemiesOf(bs, unit).find(v => v !== victim); if (other) champions.hit(bs, unit, other, atk(unit)); }
      if (code === 'awakened-doflamingo') {
        if (timers.itoClone === 0) { timers.itoClone = 3; if (Math.random() < akatsuki.cloneChance(unit,.60)) summon(bs, unit, .60, 'ito'); }
        if (c.attacks === 5 && !c.sealUsed && isAlive(victim) && sourcePassiveAllowed(victim,unit)) { c.sealUsed = true; suppress(victim, 0, true); }
      }
      if (code === 'prime-garp') {
        const item=godValley.artifact(unit),turns=item?5:3;
        if(c.attacks>0&&(item?c.attacks%item.nthAttack===0:c.attacks===7)){
          safeLog('[PASSIVE] Galaxy Impact · attack '+c.attacks+' · 3-turn Stun and '+turns+'-turn passive disable.','passive',unit,bs);
          for(const enemy of enemiesOf(bs,unit)){
            champions.hit(bs,unit,enemy,atk(unit)*10);
            if(isAlive(enemy)&&sourcePassiveAllowed(enemy,unit)){setStatus(enemy,'stunTurns',3,unit);suppress(enemy,turns);}
          }
        }
      }
    }
    function incoming(bs, victim, attacker) {
      if (id(victim) !== 'jolyne-joestar' || !isAlive(attacker)) return;
      const c = state(victim);
      if (!c.stunUsed && attacker.hp < victim.hp && sourcePassiveAllowed(attacker,victim)) { c.stunUsed = true; setStatus(attacker,'stunTurns',6,victim); }
    }
    function dodge(bs, unit, attacker) {
      if (id(unit) !== 'joseph-joestar' || !sourcePassiveAllowed(attacker,unit)) return;
      suppress(attacker, 1); const r = ensureRuntime(attacker); r.incomingVulnerabilityTurns = 1; r.incomingVulnerabilityPct = potential(unit,.75);
      // A dodge occurs inside this attacker's turn; the debuff lasts its NEXT turn.
      r.suppressionAppliedTurn = bs.turnCount;
    }
    function dodgeChance(unit) { return id(unit) === 'joseph-joestar' ? Math.floor(Math.max(0,1-unit.hp/unit.maxHp)*10 + 1e-9)*.05 : 0; }
    function fatal(bs, unit) {
      if (unit.championPermanentDeath || isBleeding(unit)) return false;
      const code = id(unit), c = state(unit);
      const timers = ensureRuntime(unit).cooldowns ||= {};
      if (code === 'dio-the-world') timers.theWorld = Math.max(0,(timers.theWorld ?? 5)-1);
      if (code === 'awakened-doflamingo') timers.itoClone = Math.max(0,(timers.itoClone ?? 3)-1);
      if (code === 'funny-valentine') {
        const clone = c.clones.find(isAlive); if (!clone) return false;
        clone.expansionSacrificed = true; clone.hp = 0; clone.defeated = true; unit.hp = Math.max(1,Math.floor(unit.maxHp*potentialRate(unit,.10))); unit.defeated = false; return true;
      }
      if (code === 'akaza' && !unit.akazaSurvivalUsed) { unit.akazaSurvivalUsed = true; c.akazaSurvivalUsed = true; unit.hp = 1; unit.defeated = false; applyPermanentAtkBonus(unit,.10); return true; }
      return false;
    }
    function kill(bs, unit) {
      if (id(unit) === 'emmu') applyPermanentAtkBonus(unit,.70);
      if (id(unit) === 'akaza') applyPermanentAtkBonus(unit,.10);
    }
    function death(bs, victim, attacker) {
      if (isAlive(victim) || state(victim).deathNotified) return;
      state(victim).deathNotified = true;
      if (victim.expansionCloneType === 'ito' && !victim.expansionSacrificed && isAlive(attacker) && sourcePassiveAllowed(attacker,victim)) setStatus(attacker,'stunTurns',2,victim);
      for (const observer of allUnits(bs).filter(isAlive)) {
        const observed=passiveRuntimeFor(observer,'tohth').expansion;
        if (hasPassive(observer,'tohth') && observed?.marked === victim && !observed.markPaid) {
          observed.markPaid = true;
          for (const ally of alliesOf(bs,observer)) applyPermanentAtkBonus(ally,.189);
        }
      }
    }
    function turn(bs) {
      for (const unit of phaseUnits(bs).filter(isAlive)) {
        const c = state(unit);
        if (id(unit) === 'awakened-doflamingo' && c.first && !c.turn10Used && phases.own(bs,unit)&&passiveOwnTurns(bs,unit)>=10) {
          c.turn10Used = true; champions.area(bs,unit,enemiesOf(bs,unit),atk(unit)*10,{fullTeam:bs.mode==='ball-arena'});
        }
      }
    }
    function endTurn(bs, actor) {
      if (!actor) return;
      const r = ensureRuntime(actor);
      if (r.suppressionAppliedTurn !== bs.turnCount) {
        if (r.passiveSuppressionTurns > 0) r.passiveSuppressionTurns--;
        if (r.incomingVulnerabilityTurns > 0 && --r.incomingVulnerabilityTurns === 0) r.incomingVulnerabilityPct = 0;
      }
      if (r.hypnosisTurns > 0) r.hypnosisTurns--;
    }
    function hypnosisTarget(bs, actor, fallback) {
      return ensureRuntime(actor).hypnosisTurns > 0 && Math.random() < (window.StatPotential?.statusRate(actor,'hypnosisTurns',.80)??.80) ? pick(alliesOf(bs,actor,false)) || fallback : fallback;
    }
    function reduction(unit) { return id(unit) === 'prime-garp' && unit.hp < unit.maxHp*.50 ? .25 : 0; }
    return { ids, cleanse, entry, target, beforeAttack, multiplier, afterAttack, incoming, dodge, dodgeChance, fatal, kill, death, turn, endTurn, hypnosisTarget, reduction };
  })();

  // Alucard uses an iterative follow-up chain: no recursive depth/count cap.
  const alucard = (() => {
    const ID='boss-event-alucard',chains=new WeakMap();
    const active=unit=>getEffectivePassiveCardId(unit)===ID;
    const state=unit=>ensureRuntime(unit).hermes ||= {revived:false,clones:[],streak:0};
    function linked(bs,unit,options){return Boolean(options.hermesToken&&chains.get(unit)===options.hermesToken&&hasPassive(unit,ID)&&teamOf(bs,unit)===(bs.turn==='player'?bs.playerTeam:bs.enemyTeam));}
    function applyBleed(bs,unit,target,result){
      if(active(unit)&&getCardAttackCount(unit)%2===0&&result.hit&&!result.reflected&&result.damage>0&&isAlive(target)&&sourcePassiveAllowed(target,unit))addDot(target,'bleed',1,computeWeakenedAtk(unit)*.66,unit);
    }
    function clone(bs,unit){
      if(!canCreateCompanion(unit))return;
      const c=state(unit);c.clones=c.clones.filter(isAlive);if(!companions.canSpawn(bs,unit,'hermes'))return;
      const pool=alliesOf(bs,unit,false).filter(ally=>!isGeneratedUnit(ally)&&!champions.uncloneable(ally));if(!pool.length)return;
      const victim=pool[Math.min(pool.length-1,Math.floor(Math.random()*pool.length))];
      const summon=cloneAsTemporaryAlly(victim,unit,bs,1,'hermes');if(!summon)return;
      ensureRuntime(summon).effectivePassiveId=getEffectivePassiveCardId(victim);
      summon.display.name=`${victim.display?.name || victim.card.name} • Hermes Clone`;
      summon.hermesOwner=unit;
      const team=teamOf(bs,unit),indexKey=team===bs.playerTeam?'playerIndex':'enemyIndex',front=team[Number(bs[indexKey])||0];
      const at=team.indexOf(unit);team.splice(at,0,summon);bs[indexKey]=front===unit?at:Math.max(0,team.indexOf(front));c.clones.push(summon);refreshUnitDisplay(summon);
      safeLog(`[PASSIVE] Bird of Hermes summoned ${summon.display.name} directly in front of Alucard (${c.clones.length}/3 living Clones).`,'passive');
    }
    function attack(bs,unit,target,options){
      const token={},c=state(unit);chains.set(unit,token);c.streak=0;
      try{
        const first=options.grimoireInitialResult || performAttack(bs,unit,target,{...options,hermesToken:token});
        if(first.skipped||first.outOfTurn||(!first.hit&&!first.dodged&&!first.missed)||getCardAttackCount(unit)<6)return first;
        let chainHits=0;
        let passiveLoopGuard0=0;while((!['auto-chess','ball-arena'].includes(bs?.mode)||passiveLoopGuard0++<24)&&(isAlive(unit)&&active(unit)&&enemiesOf(bs,unit).length&&Math.random()<fate.followChance(bs,unit,.66,chainHits>0))){
          chainHits++;
          const enemy=isAlive(target)?target:activeDefender(bs,unit);if(!enemy)break;
          const result=performAttack(bs,unit,enemy,{isFollowUp:true,passiveAttack:true,damageMultiplier:.33,chainDepth:0,hermesToken:token,grimoireDriver:options.grimoireDriver});
          if(result.skipped||result.outOfTurn)break;
          heal(unit,unit.maxHp*.03,'BIRD OF HERMES',bs,unit);
          if(result.hit&&!result.reflected&&result.damage>0){c.streak++;if(c.streak===6){clone(bs,unit);c.streak=0;}}
          else c.streak=0;
          target=enemy;
        }
        return first;
      }finally{chains.delete(unit);c.streak=0;ensureCurrentIndices(bs);}
    }
    function revive(bs,unit){
      if(!active(unit)||unit.championPermanentDeath||isAlive(unit)||isBleeding(unit)||state(unit).revived)return false;
      const c=state(unit);c.revived=true;
      const team=teamOf(bs,unit),key=team===bs.playerTeam?'playerIndex':'enemyIndex',next=firstLiving(team,Number(bs[key])||0);
      unit.hp=Math.max(1,Math.round(unit.maxHp*potentialRate(unit,.66)));unit.defeated=false;
      const at=team.indexOf(unit);if(at>=0)team.splice(at,1);team.push(unit);bs[key]=Math.max(0,team.indexOf(next||unit));
      champions.state(unit).deathHandled=false;ensureRuntime(unit).passiveSuppressedUntilDeath=false;refreshUnitDisplay(unit);
      safeLog('[PASSIVE] Bird of Hermes revived at the back with 66% max HP.','passive');return true;
    }
    function bleedMultiplier(bs,source){
      if(!source)return 1;
      const actor=bs.turn==='player'?bs.player:bs.enemy;
      return alliesOf(bs,source,false).some(ally=>hasPassive(ally,ID)&&ally!==actor)?1.5:1;
    }
    return {ID,active,state,linked,attack,applyBleed,revive,bleedMultiplier};
  })();

  // Isolated hooks for the Floor 200 reward and accepted-quest cards.
  const questSkills = (() => {
    const ids = new Set(['madara-lubu','sung-jin-woo','frieren','alexander-anderson']);
    const id = unit => getEffectivePassiveCardId(unit);
    const state = unit => ensureRuntime(unit).questSkill ||= { mana:0, lowHpUsed:false, clones:[], bonus:'', hpDelta:0 };
    const pick = list => list.length ? list[Math.min(list.length-1,Math.floor(Math.random()*list.length))] : null;
    const chains = new WeakMap();
    const isMadara = unit => id(unit)==='madara-lubu';
    const activeChain = unit => isMadara(unit)||id(unit)==='alexander-anderson';
    function suppress(bs,target,turns) {
      const r=ensureRuntime(target); r.passiveSuppressionTurns=Math.max(r.passiveSuppressionTurns||0,turns); r.suppressionAppliedTurn=bs.turnCount;
    }
    function dodge(bs,unit,source) { if(isMadara(unit)&&isAlive(source)&&sourcePassiveAllowed(source,unit)) suppress(bs,source,5); }
    function passiveDodge(bs,unit,source,meta) {
      if(!isMadara(unit)||!meta.passiveAttack||meta.dodgeChecked||meta.championRedirect||!isAlive(source))return false;
      if(Math.random()>=getDodgeChance(unit,source,bs,meta))return false;
      onDodge(bs,unit,source,{incomingDamage:0});safeLog('[PASSIVE] Divine Steed dodged a passive attack.','dodge');return true;
    }
    function rerollBonus(bs,unit) {
      const c=state(unit),r=ensureRuntime(unit);
      if(c.bonus==='atk'){combatStats.set(unit,'atk','systems-atk',0);r.displayAtkBonusPct-=.15;}
      if(c.bonus==='hp'){combatStats.set(unit,'hp','systems-hp',0);r.displayHpBonusPct-=.20;c.hpDelta=0;}
      const previous=c.bonus;
      c.bonus=pick(['atk','hp','heal']);
      if(c.bonus==='atk'){combatStats.set(unit,'atk','systems-atk',.15);r.displayAtkBonusPct+=.15;}
      if(c.bonus==='hp'){c.hpDelta=combatStats.set(unit,'hp','systems-hp',.20,!isBleeding(unit));r.displayHpBonusPct+=.20;}
      if(previous)watch.change(unit,previous,c.bonus);
      refreshUnitDisplay(unit);
    }
    function entry(bs,unit) {
      if(bs.mode==='ball-arena'&&!ballEntered.get(bs)?.has(unit))return; if(id(unit)==='sung-jin-woo'&&!state(unit).bonus)rerollBonus(bs,unit); }
    function summon(bs,owner,hp,attack,name,passiveId=null,shield=0,statsSource=owner) {
      const summonKind=name==='Divine Steed Clone'?'divine_steed':'shadow';
      if(!canCreateCompanion(owner)||!companions.canSpawn(bs,owner,summonKind))return null;
      hp=Math.max(1,Math.round(hp));attack=Math.max(1,Math.round(attack));
      const card={id:`quest-summon-${name}`,name,element:owner.card.element,image:owner.card.image,stats:{hp,atk:attack},passive:null};
      const unit={card,display:{name,hp,atk:attack},hp,maxHp:hp,atk:attack,mutations:[],defeated:false,isClone:true,isSummoned:true,isTemporaryAlly:true,questOwner:owner};
      ensureRuntime(unit).effectivePassiveId=passiveId;
      if(shield>0)addShield(unit,shield,'divine-steed');
      if(bs.mode==='tower'&&bs.enemyTeam.includes(owner))window.TowerSystem.protectEnemyUnit(unit);
      if(!companions.admit(bs,owner,unit,summonKind,{hpSource:statsSource,atkSource:statsSource}))return null;
      teamOf(bs,owner).push(unit);state(owner).clones.push(unit);
      if(passiveId){runOnEntry(bs,unit);champions.entry(bs,unit);}
      refreshUnitDisplay(unit);return unit;
    }
    function lastStanding(bs,unit) {
      const c=state(unit);
      if(!isMadara(unit)||unit.grimoireRevived||c.lastStandUsed||!isAlive(unit)||!canCreateCompanion(unit)||alliesOf(bs,unit,false).length)return;
      c.lastStandUsed=true;
      const dead=teamOf(bs,unit).filter(v=>v!==unit&&!isAlive(v)&&!isGeneratedUnit(v)&&!champions.uncloneable(v));
      const hp=unit.maxHp*.5,attack=computeWeakenedAtk(unit)*.5,shield=unit.maxHp*.5;
      let created=0;for(let i=0;i<3;i++){const victim=pick(dead);if(summon(bs,unit,hp,attack,'Divine Steed Clone',victim?(ensureRuntime(victim).effectivePassiveId||cardIdOf(victim)):null,shield))created++;}
      safeLog(`[PASSIVE] Divine Steed summoned ${created} Clones with 50% stats and 50% Madara max HP shields.`,'passive');
    }
    function turn(bs) { for(const unit of [...phaseUnits(bs)].filter(isAlive))lastStanding(bs,unit); }
    function kill(bs,unit,victim) {
      if(id(unit)!=='sung-jin-woo'||isAlive(victim))return;
      if(!isGeneratedUnit(victim)&&!champions.uncloneable(victim))summon(bs,unit,victim.maxHp*.5,computeWeakenedAtk(victim)*.5,'Shadow',null,0,victim);
      rerollBonus(bs,unit);
    }
    function multiplier(unit,target) {
      const code=id(unit),c=state(unit);
      if(code==='frieren')return 1+potential(unit,c.mana*.005);
      if(code==='alexander-anderson'&&c.lowHpUsed)return potentialFactor(unit,4)*(window.ElementSystem.of(target)==='Dark'?potentialFactor(unit,2.5):1);
      return 1;
    }
    function zoltraak(bs,unit,bonus=multiplier(unit,null)) {
      const target=activeDefender(bs,unit);
      if(isAlive(target))champions.hit(bs,unit,target,computeWeakenedAtk(unit)*1.75*bonus);
      safeLog('[PASSIVE] Endless Mana • Zoltraak (175% ATK).','passive');
    }
    function manaBurst(bs,unit) {
      const c=state(unit);if(c.mana<100||c.casting||!isAlive(unit))return;
      c.casting=true;const bonus=1+c.mana*.005;c.mana=0;
      try {heal(unit,unit.maxHp*.35,'ENDLESS MANA',bs,unit);zoltraak(bs,unit,bonus);} finally {c.casting=false;}
    }
    function damaged(bs,unit,damage) {
      if(!(damage>0)||!isAlive(unit))return;
      const code=id(unit),c=state(unit);
      if(code==='frieren') {
        const lowHpTrigger=unit.hp<unit.maxHp*.25&&!c.lowHpUsed;
        if(lowHpTrigger)c.lowHpUsed=true;
        c.mana=Math.min(100,c.mana+watch.resource(unit,3.5));manaBurst(bs,unit);
        if(lowHpTrigger){zoltraak(bs,unit);c.mana=Math.min(100,c.mana+watch.resource(unit,30));manaBurst(bs,unit);}
      }
      if(code==='alexander-anderson'&&unit.hp<unit.maxHp*.07&&!c.lowHpUsed){
        c.lowHpUsed=true;heal(unit,Math.max(0,unit.maxHp*.77-unit.hp),'PRAY TO GOD',bs,unit);watch.change(unit,'base','crucifix');
        addActiveTag(unit,'CRUCIFIX • +300% DAMAGE');
      }
    }
    function spell(bs,unit,target,options) {
      if(id(unit)!=='frieren')return null;
      const choice=Math.floor(Math.random()*3),attack=computeWeakenedAtk(unit)*multiplier(unit,target);
      if(choice===0)champions.area(bs,unit,enemiesOf(bs,unit),attack*.4);
      else if(choice===1){for(const enemy of enemiesOf(bs,unit))if(sourcePassiveAllowed(enemy,unit)){
        setStatus(enemy,'stunTurns',1,unit);
        if(ensureRuntime(enemy).stunTurns>0)ensureRuntime(enemy).timeDilationPending=true;else suppress(bs,enemy,1);
      }}
      if(choice===2)for(const ally of alliesOf(bs,unit))heal(ally,ally.maxHp*.25,'HEALING',bs,unit);
      safeLog(`[PASSIVE] Endless Mana • ${['Vollzanbel','Time Dilation','Healing'][choice]}.`,'passive');
      ensureCurrentIndices(bs);return {hit:true,damage:0,killed:!isAlive(target),spell:true,target,attacker:unit};
    }
    function attackOptions(unit,options) {
      if(id(unit)!=='sung-jin-woo')return options;
      const action=pick(['hunter','shadow','fang']);return {...options,questAction:action,damageMultiplier:(options.damageMultiplier||1)*(action==='hunter'?1.2:action==='fang'?.6:1)};
    }
    function afterAttack(bs,unit,target,result,options) {
      if(!isAlive(unit))return;
      const code=id(unit),c=state(unit);
      if(code==='sung-jin-woo'){
        if(c.bonus==='heal')heal(unit,unit.maxHp*.015,'SYSTEMS STATS',bs,unit);
        if(options.questAction==='fang'){const other=enemiesOf(bs,unit).find(v=>v!==target);if(other)champions.hit(bs,unit,other,computeWeakenedAtk(unit)*.6);}
        if(options.questAction==='shadow')callAlly(bs,unit);
      }
      if(code==='madara-lubu'&&Math.random()<potentialRate(unit,.20))callAlly(bs,unit);
    }
    function callAlly(bs,unit) {
      const team=teamOf(bs,unit),at=team.indexOf(unit);
      const pool=alliesOf(bs,unit,false).filter(v=>!isUnitStunned(v)&&(id(unit)!=='sung-jin-woo'||v.questOwner===unit||team.indexOf(v)>at));
      const ally=pick(pool);if(!ally)return;
      const queue=bs.questSupportQueue ||= [];queue.push({owner:unit,ally});
      if(bs.questSupportDraining)return;
      bs.questSupportDraining=true;
      try {
        // Linked support chains use a queue rather than recursive JS calls.
        let passiveLoopGuard1=0;while((!['auto-chess','ball-arena'].includes(bs?.mode)||passiveLoopGuard1++<64)&&(queue.length)){
          const job=queue.shift(),target=activeDefender(bs,job.ally);
          if(!isAlive(job.owner)||!isAlive(job.ally)||!target)continue;
          performAttack(bs,job.ally,target,{isFollowUp:true,passiveAttack:true,chainDepth:0,questCalled:true,followOwner:job.owner});
        }
      } finally {bs.questSupportDraining=false;queue.length=0;}
    }
    function attack(bs,unit,target,options) {
      const token={};chains.set(unit,token);
      try {
        const first=options.grimoireInitialResult || performAttack(bs,unit,target,{...options,questChainToken:token});
        if(first.skipped||first.outOfTurn||(!first.hit&&!first.dodged&&!first.missed))return first;
        let count=0;
        let passiveLoopGuard2=0;while((!['auto-chess','ball-arena'].includes(bs?.mode)||passiveLoopGuard2++<24)&&(isAlive(unit)&&activeChain(unit)&&enemiesOf(bs,unit).length)){
          const madara=isMadara(unit);
          if(madara?getCardAttackCount(unit)<5:state(unit).lowHpUsed)break;
          if(Math.random()>=fate.followChance(bs,unit,madara?.5:.77,count>0))break;
          const enemy=isAlive(target)?target:activeDefender(bs,unit);if(!enemy)break;
          count++;
          const result=performAttack(bs,unit,enemy,{isFollowUp:true,passiveAttack:true,damageMultiplier:madara?1:.77,chainDepth:0,questChainToken:token,questCalled:options.questCalled,grimoireDriver:options.grimoireDriver});
          if(result.skipped||result.outOfTurn)break;
          if(result.hit&&!result.reflected&&result.damage>0&&isAlive(enemy)&&sourcePassiveAllowed(enemy,unit))addDot(enemy,'bleed',madara?3:count,computeWeakenedAtk(unit)*(madara?.25:.07),unit);
          target=enemy;
        }
        return first;
      }finally{chains.delete(unit);ensureCurrentIndices(bs);}
    }
    function linked(bs,unit,options){return Boolean(options.questChainToken&&chains.get(unit)===options.questChainToken);}
    function endTurn(bs,actor) {
      if(!actor)return;
      const r=ensureRuntime(actor);
      if(r.timeDilationPending&&r.stunTurns===0){r.timeDilationPending=false;suppress(bs,actor,1);}
    }
    return {ids,state,id,entry,isMadara,activeChain,linked,attack,dodge,passiveDodge,turn,kill,multiplier,damaged,spell,attackOptions,afterAttack,endTurn};
  })();


  function passiveIds(unit, includeSuppressed = false) {
    const root = unit?.passiveState;
    if (!includeSuppressed && passiveSuppressed(unit)) return [];
    return [...new Set([root?.effectivePassiveId || cardIdOf(unit), ...(root?.grimoire?.copies || []).filter(copy=>!copy.expired).map(copy => copy.id)].filter(key=>key&&!root?.spookyStolenPassives?.[key]))];
  }
  function stealablePassiveIds(unit,includeSuppressed=false){return mimicProtected(unit)?[]:passiveIds(unit,includeSuppressed).filter(id=>SOURCE_CARDS.some(card=>card.id===id&&card.passive?.name&&!card.passive.uncopyable));}
  function hasPassive(unit,key) {
    if(!unit||passiveSuppressed(unit)||rawRuntimeField(unit.passiveState,'spookyStolenPassives')?.[key])return false;
    const root=unit.passiveState;
    return (root?.effectivePassiveId||cardIdOf(unit))===key || Boolean(root?.grimoire?.copies?.some(copy=>copy.id===key&&!copy.expired));
  }
  function passiveRuntimeFor(unit,key) { const root=unit?.passiveState || ensureRuntime(unit); return root.grimoire?.copies?.find(copy=>copy.id===key&&!copy.expired)?.view || root; }
  function skillState(unit,key) {
    const root=unit?.passiveState || ensureRuntime(unit);
    const copy=root.grimoire?.copies?.find(copy=>copy.id===key&&!copy.expired);
    const holder=copy?copy.state:root;
    return holder.grimoire ||= {copies:[],initialized:false,streak:0,followChance:.05};
  }
  const AMAZING_COPY=Symbol('Amazing World'),copyHistory=new WeakMap(),nativeEntryHistory=new WeakMap();
  const liveCopies=u=>(u?.passiveState?.grimoire?.copies||[]).filter(c=>!c.expired&&!rawRuntimeField(u.passiveState,'spookyStolenPassives')?.[c.id]);
  function copyScope(u,id,fn){const copy=liveCopies(u).find(c=>c.id===id);return copy?withPassive(u,copy,fn):fn();}
  function addPassiveCopy(unit, key, limit = 4, authority=null) {
    if(key===AMAZING||mimicProtected(unit)&&authority!==AMAZING_COPY||passiveScopes.get(unit)?.copy?.oingoBorrowed)return null;
    if (!key || (unit.passiveState?.effectivePassiveId||cardIdOf(unit))===key || (unit.passiveState?.grimoire?.copies||[]).some(c=>!c.expired&&c.id===key)) return null;
    const root = unit.passiveState || ensureRuntime(unit);
    if ((root.grimoire?.copies?.length || 0) >= limit) return null;
    const definition=SOURCE_CARDS.find(card=>card.id===key);
    if(!definition?.passive?.name||definition.passive.uncopyable)return null;
    if(definition?.passive?.name && [root.effectivePassiveId||cardIdOf(unit),...(root.grimoire?.copies||[]).filter(c=>!c.expired).map(c=>c.id)].some(id=>SOURCE_CARDS.find(card=>card.id===id)?.passive?.name===definition.passive.name))return null;
    const previous=copyHistory.get(unit)?.get(key),copy={id:key,state:previous?.state||ensureRuntime({card:unit.card,hp:unit.hp,atk:unit.atk}),view:null,entryInitialized:!!previous?.entryInitialized,
      attackOffset:physicalAttackCount(unit)-(previous?.attacks||0),turnOffset:(Number(root.ownTurnCount)||0)-(previous?.turns||0)};
    copy.view = new Proxy(root, {
      get(target, field) { if(field==='ownAttackCount'||field==='attackCount')return Math.max(0,(Number(target[field])||0)-copy.attackOffset);if(field==='ownTurnCount')return Math.max(0,(Number(target[field])||0)-copy.turnOffset);return field === 'effectivePassiveId' ? copy.id : SHARED_PASSIVE_FIELDS.has(field) ? target[field] : copy.state[field]; },
      set(target, field, value) {
        if(copy.expired || (copy.amazing && (copyChanges.has(field)||passiveLocks.has(field))))return true;
        if (field==='effectivePassiveId' && value && value!==copy.id) {
          const gained=addPassiveCopy(unit,value);
          if(gained&&activeCombat)activateCopy(activeCombat,unit,gained);
        }
        if(field==='ownAttackCount'||field==='attackCount')target[field]=copy.attackOffset+(Number(value)||0);else if(field==='ownTurnCount')target[field]=copy.turnOffset+(Number(value)||0);else if (SHARED_PASSIVE_FIELDS.has(field)) target[field] = value; else copy.state[field] = value; return true;
      },
      deleteProperty(target,field) {if(copy.expired||copy.amazing&&(copyChanges.has(field)||passiveLocks.has(field)))return true;return SHARED_PASSIVE_FIELDS.has(field)?delete target[field]:delete copy.state[field];}
    });
    copyRuntimeViews.add(copy.view);
    const parent=passiveScopes.get(unit)?.copy;
    if(parent?.firstHumanLease)copy.firstHumanLease=parent.firstHumanLease;
    copy.parentCopy=parent||null;copy.yuukiLease={id:'copy-'+(++yuukiLeaseSerial),units:new Set(),runtime:[],expired:false};
    (root.grimoire ||= {copies:[]}).copies.push(copy);
    if(activeCombat&&tower200?.IDS.includes(key))activeCombat.tower200Enabled=true;
    return copy;
  }
  function withPassive(unit, copy, callback) {
    const previous = passiveScopes.get(unit),previousSource=statusSource;statusSource=unit;
    passiveScopes.set(unit, { id:copy?.id || unit.passiveState?.effectivePassiveId || cardIdOf(unit), copy });
    try { return callback(); } finally { if (previous) passiveScopes.set(unit,previous); else passiveScopes.delete(unit);statusSource=previousSource; }
  }
  function activateCopy(bs,unit,copy) { withPassive(unit,copy,()=>{runOnEntry(bs,unit);champions.entry(bs,unit);expansion.entry(bs,unit);}); }
  const grimoire = window.createGrimoireSkills({chainChance:(u,n,secondary)=>relic.chainChance(u,n,secondary),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),
    runtime:ensureRuntime,id:getEffectivePassiveCardId,alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,
    atk:computeWeakenedAtk,hit:(...args)=>champions.hit(...args),shield:addShield,status:setStatus,refresh:refreshUnitDisplay,
    log:safeLog,random:()=>Math.random(),hasPassive,passiveIds:stealablePassiveIds,skillState,passiveRuntimeFor,scope:copyScope,attackCount:passiveAttackCountFor,canFutureRevive:(bs,target)=>!champions.noExternalRevive(target)&&alliesOf(bs,target,false).some(unit=>!unit.passiveState?.passiveSuppressedUntilDeath&&((passiveIds(unit,true).includes('dante-limbus')&&(passiveRuntimeFor(unit,'dante-limbus').reviveCount||0)<1)||(passiveIds(unit,true).includes('josuke')&&!passiveRuntimeFor(unit,'josuke').expansion?.revived))),addCopy:addPassiveCopy,replaceCopies:(unit,ids)=>{if(mimicProtected(unit))return;for(const c of [...(unit.passiveState.grimoire?.copies||[])])expireYuukiCopy(activeCombat,unit,c);for(const key of ids){const c=addPassiveCopy(unit,key);if(c)activateCopy(activeCombat,unit,c);}},card:key=>host.getCardById?.(key)||SOURCE_CARDS.find(card=>card.id===key),
    frontline:(bs,unit)=>firstLiving(teamOf(bs,unit),bs.playerTeam.includes(unit)?bs.playerIndex:bs.enemyIndex),
    enemyFront:activeDefender,attack:(...args)=>performAttack(...args),hpBonus:applyMaxHpBonus,atkBonus:applyPermanentAtkBonus,
    relicFactors:unit=>window.RelicSystem.factors(unit),resetStats:(unit,factors)=>{window.RelicSystem.rebase(unit,factors);combatStats.reset(unit);},
    copyEntry:activateCopy,
    reflectHit(bs,source,target,amount,meta) { const result=damageUnit(bs,source,target,amount,meta); if(result.killed){onKill(bs,source,target);onTeammateDeath(bs,target);} return result; }
  });

  const yuno = window.createYunoSkills({
    runtime:ensureRuntime,id:getEffectivePassiveCardId,has:hasPassive,passiveRuntimeFor,alive:isAlive,lease:()=>passiveScopes.get(statusSource)?.copy?.yuukiLease||null,shieldAmount:(u,n,owner)=>{n=potential((owner===u?(statusSource||logActor):null)||owner,n);return tensura?.allowGain(activeCombat,u,n)===false?0:(sins?sins.shieldAmount(activeCombat,u,n):n)*(activeCombat?.mode==='auto-chess'?(1+(u.grid?.traits?.shield||0))*(activeCombat.tactical?.sustainFactor??1)*(activeCombat.tactical?.shieldFactor?.(u)??1):1);},writeShield:(u,fn)=>{shieldScaleBypass++;try{return sins?sins.writeShield(u,fn):fn();}finally{shieldScaleBypass--;}},onShield:(u,before)=>{
      const gained=Math.max(0,ensureRuntime(u).shield-before);
      if(activeCombat&&activeCombat.mode!=='auto-chess'&&gained>0)
        safeLog(`[SHIELD] ${u.display?.name||cardOf(u)?.name||'Unit'} gained ${gained.toLocaleString('en-US')} Shield.`,'shield',logActor||statusSource||u);
      titan?.shieldGranted(u,before);akatsuki?.shieldGranted(u);
    },
    all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,enemyTeam:enemyTeamOf,
    atk:computeWeakenedAtk,random:()=>Math.random(),refresh:refreshUnitDisplay,log:safeLog,
    indices:ensureCurrentIndices,changeEnemyTeamOrder,hit:(...args)=>champions.hit(...args)
  });

  const requiem=window.createRequiemSkills({canFollow:unit=>spooky.canFollow(unit),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),owns:(u,key)=>(u?.passiveState?.effectivePassiveId||cardIdOf(u))===key||Boolean(u?.passiveState?.grimoire?.copies?.some(copy=>copy.id===key)),runtime:ensureRuntime,id:getEffectivePassiveCardId,rawId:cardIdOf,has:hasPassive,passiveRuntimeFor,alive:isAlive,
    allies:alliesOf,enemies:enemiesOf,team:teamOf,all:allUnits,atk:computeWeakenedAtk,random:()=>Math.random(),hit:(...args)=>champions.hit(...args),
    status:setStatus,dot:addDot,refresh:refreshUnitDisplay,log:safeLog,enemyFront:activeDefender,stunned:isUnitStunned,
    flatHp:(u,n)=>combatStats.flat(u,'hp',n,!isBleeding(u)),
    hpBonus:applyMaxHpBonus,atkBonus:applyPermanentAtkBonus,attack:(...args)=>performAttack(...args)});

  const reagan=window.createReaganSkills({runtime:ensureRuntime,passiveRuntimeFor,alive:isAlive,all:allUnits,
    allies:alliesOf,enemies:enemiesOf,spatial:spatialTargets,team:teamOf,has:hasPassive,atk:computeWeakenedAtk,hit:(...args)=>champions.hit(...args),
    heal,refresh:refreshUnitDisplay,random:()=>Math.random(),log:safeLog,atkBonus:applyPermanentAtkBonus,
    generated:isGeneratedUnit,suppressed:passiveSuppressed,indices:ensureCurrentIndices,canSpawn:companions.canSpawn,admitSpawn:companions.admit,
    front:(bs,lineup)=>firstLiving(lineup,lineup===bs.playerTeam?bs.playerIndex:bs.enemyIndex),
    death:(bs,unit)=>onTeammateDeath(bs,unit)});

  // Only explicit passive resource gains and transitions use this bridge.
  const watch=Object.freeze({
    gain:(u,n)=>relic.stackGain(u,n),
    resource:(u,n)=>potential(u,relic.stackGain(u,n)),
    change:(u,previous,next)=>withLogActor(u,relic.modeChanged,activeCombat,u,previous,next)
  });
  const fate=window.createFateSkills({watch,canFollow:unit=>spooky.canFollow(unit),followBonus:(bs,u,n)=>shibuya.followBonus(bs,u,n),relicFollowBonus:u=>relic.followBonus(u),relicChainChance:(u,n,secondary)=>relic.chainChance(u,n,secondary),hasExtraFollowUp:unit=>hasPassive(unit,'true-mahito')||hasPassive(unit,'todo')||hasPassive(unit,'the-legion')||hasPassive(unit,'the-clown')||hasPassive(unit,'toji')||hasPassive(unit,'woltekamui')||(unit.relic?.kind==='enten_blade'&&window.RelicSystem.hasFollowUp(unit)),currentBattle:()=>activeCombat,runtime:ensureRuntime,passiveRuntimeFor,has:hasPassive,passiveIds,
    alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,atk:computeWeakenedAtk,
    random:()=>Math.random(),hit:(...args)=>champions.hit(...args),heal,refresh:refreshUnitDisplay,
    status:setStatus,shield:(...args)=>yuno.addLayer(...args),generated:isGeneratedUnit,canSummon:canCreateCompanion,
    uncloneable:unit=>champions.uncloneable(unit),stunned:isUnitStunned,
    front:(bs,lineup)=>firstLiving(lineup,lineup===bs.playerTeam?bs.playerIndex:bs.enemyIndex),
    countedFollowUp(bs,unit,target){const r=ensureRuntime(unit);r.ownAttackCount=(r.ownAttackCount||0)+1;r.attackCount=r.ownAttackCount;grimoire.countedAttack(bs,unit);reagan.countedAttack(bs,unit,{isFollowUp:true});spooky.counted(bs,unit,target,{isFollowUp:true});gomen.counted(bs,unit,{isFollowUp:true});shibuya.counted(bs,unit,{isFollowUp:true});dragon.counted(bs,unit,{isFollowUp:true});tower200.counted(bs,unit,{isFollowUp:true});ragna.counted(bs,unit,{isFollowUp:true});},
    primary:primarySkillHit,
    absorb(bs,source,target,amount,meta){const result=damageUnit(bs,source,target,amount,meta);if(result.killed){onKill(bs,source,target);onTeammateDeath(bs,target);}return result;},
    convert(bs,owner,victim,hp,attack){
      if(!companions.canSpawn(bs,owner,'iskandar'))return null;
      const card={...victim.card,stats:{hp,atk:attack}},unit={card,display:{name:card.name+' • Hetairoi',hp,atk:attack},hp,maxHp:hp,atk:attack,
        level:victim.level||1,mutations:[...(victim.mutations||[])],defeated:false,isSummoned:true,isTemporaryAlly:true,iskandarOwner:owner};
      if(!companions.admit(bs,owner,unit,'iskandar',{hpSource:victim,atkSource:victim}))return null;
      ensureRuntime(unit);teamOf(bs,owner).push(unit);refreshUnitDisplay(unit);runOnEntry(bs,unit);champions.entry(bs,unit);ensureCurrentIndices(bs);return unit;
    }});

  const spooky=window.createSpookySkills({statusBlocked:(bs,u,key)=>godValley?.blocked(bs,u,key),watch,ownTurn:(bs,u,o)=>phases.own(bs,u,o),ownTurns:phases.ownTurns,once:phases.once,onStatus:(bs,target,source)=>tower200?.statusApplied(bs,target,source),currentBattle:()=>activeCombat,setAtkBonus:(u,key,pct)=>combatStats.set(u,'atk',key,pct),runtime:ensureRuntime,passiveRuntimeFor,has:hasPassive,id:getEffectivePassiveCardId,
    alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,enemyTeam:enemyTeamOf,atk:computeWeakenedAtk,
    random:()=>Math.random(),hit:(...args)=>champions.hit(...args),status:setStatus,dot:addDot,heal,refresh:refreshUnitDisplay,log:safeLog,
    allowed:sourcePassiveAllowed,passiveIds:stealablePassiveIds,addCopy:addPassiveCopy,activateCopy,
    removeCopy(unit,copy){expireYuukiCopy(activeCombat,unit,copy);},
    primary(bs,source,target,amount,options={}){
      options=attackOptions(options);
      if(!options.ignoreDodge&&Math.random()<getDodgeChance(target,source,bs,options)){onDodge(bs,target,source,{incomingDamage:amount,meta:options});if(journal?.active(bs))safeLog('[DODGE] '+target.card.name+' dodged '+source.card.name+'’s Ki ki ma ma strike.','dodge',target,bs);return {hit:false,damage:0,killed:false,dodged:true,target};}
      const stats=getCritStats(source),critical=!options.noCritical&&Math.random()<stats.chance;
      const result=champions.hit(bs,source,target,amount*(critical?stats.multiplier:1),{...options,spookyPrimary:true,specialAttack:true,passiveAttack:false,dodgeChecked:true,...(bs.mode==='ball-arena'?{ballCritical:critical}:{})});
      const outcome={...result,target,hit:!result.dodged&&!result.reflected&&!result.skipped&&!result.immune&&!result.missed&&!result.absorbed&&!result.invincible&&!result.raidBlocked,critical};ragna.critical(bs,source,target,outcome);return outcome;
    },
    execute:(bs,source,target)=>champions.execute?champions.execute(bs,source,target):executeSpookyTarget(bs,source,target),
    death:(bs,unit)=>onTeammateDeath(bs,unit),indices:ensureCurrentIndices,attack:(...args)=>performAttack(...args),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),
    setHpBonus:(u,key,pct)=>combatStats.set(u,'hp',key,pct,!isBleeding(u)),
    atkBonus:applyPermanentAtkBonus,hpBonus:applyMaxHpBonus});
  const gomen=window.createGomenSkills({watch,ownTurn:(bs,u,o)=>phases.own(bs,u,o),ownTurns:phases.ownTurns,once:phases.once,chainChance:(u,n,secondary)=>relic.chainChance(u,potentialRate(u,n),secondary),runtime:ensureRuntime,passiveRuntimeFor,has:hasPassive,id:getEffectivePassiveCardId,alive:isAlive,all:allUnits,enemies:enemiesOf,enemyTeam:enemyTeamOf,atk:computeWeakenedAtk,random:()=>Math.random(),refresh:refreshUnitDisplay,allowed:sourcePassiveAllowed,status:setStatus,dot:addDot,canFollow:unit=>spooky.canFollow(unit),attack:(...args)=>performAttack(...args),indices:ensureCurrentIndices,primary:primarySkillHit,followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap)});
  const shibuya=window.createShibuyaSkills({watch,runtime:ensureRuntime,passiveRuntimeFor,has:hasPassive,alive:isAlive,all:allUnits,
    allies:alliesOf,enemies:enemiesOf,team:teamOf,atk:computeWeakenedAtk,random:()=>Math.random(),refresh:refreshUnitDisplay,
    primary:primarySkillHit,hit:(...args)=>champions.hit(...args),status:setStatus,dot:addDot,heal,atkBonus:applyPermanentAtkBonus,
    shield:(...args)=>yuno.addLayer(...args),indices:ensureCurrentIndices,allowed:sourcePassiveAllowed,stunned:isUnitStunned,
    front:(bs,lineup)=>firstLiving(lineup,lineup===bs.playerTeam?bs.playerIndex:bs.enemyIndex),
    canFollow:u=>spooky.canFollow(u),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),hasFollowUp:u=>fate.hasFollowUp(u),
    canSummon:canCreateCompanion,canSpawn:companions.canSpawn,canClone:u=>!isGeneratedUnit(u)&&!champions.uncloneable(u)&&!champions.noExternalRevive(u),
    countFollow(bs,u,target){const r=ensureRuntime(u);r.ownAttackCount=(r.ownAttackCount||0)+1;r.attackCount=r.ownAttackCount;grimoire.countedAttack(bs,u);fate.counted(bs,u,{isFollowUp:true});reagan.countedAttack(bs,u,{isFollowUp:true});spooky.counted(bs,u,target,{isFollowUp:true});gomen.counted(bs,u,{isFollowUp:true});shibuya.counted(bs,u,{isFollowUp:true});dragon.counted(bs,u,{isFollowUp:true});tower200.counted(bs,u,{isFollowUp:true});ragna.counted(bs,u,{isFollowUp:true});},
    enter(bs,u){runOnEntry(bs,u);champions.entry(bs,u);expansion.entry(bs,u);},
    summon(bs,owner,victim,hp,attack,kind,customCard){
      const base=customCard||victim?.card;if(!base||!companions.canSpawn(bs,owner,kind))return null;
      const card={...base,stats:{hp,atk:attack}},unit={card,hp,maxHp:hp,atk:attack,defeated:false,level:victim?.level||owner.level||1,
        mutations:[...(victim?.mutations||owner.mutations||[])],display:{name:card.name+' • '+(kind==='puppet'?'Puppet':kind==='dagon'?'Companion':'Transfigured'),hp,atk:attack},
        isClone:true,isSummoned:true,isTemporaryAlly:true,shibuyaOwner:owner,shibuyaKind:kind};
      const r=ensureRuntime(unit);if(victim){r.effectivePassiveId=getEffectivePassiveCardId(victim)||null;for(const key of passiveIds(victim))if(key!==r.effectivePassiveId)addPassiveCopy(unit,key);}
      if(bs.mode==='tower'&&bs.enemyTeam.includes(owner))window.TowerSystem?.protectEnemyUnit(unit);
      if(!companions.admit(bs,owner,unit,kind,kind==='puppet'?{hpSource:victim,atkSource:victim}:undefined))return null;
      const line=teamOf(bs,owner),indexKey=line===bs.playerTeam?'playerIndex':'enemyIndex';line.unshift(unit);bs[indexKey]=0;refreshUnitDisplay(unit);return unit;
    }});
  const relic=window.createRelicSkills({ownTurns:phases.ownTurns,hasHpFactor:combatStats.hasHpFactor,
    hpFactor(u,key,n){const previous=statusSource;statusSource=u;try{if(!combatStats.setHpFactor(u,key,n))return false;refreshUnitDisplay(u);return true;}finally{statusSource=previous;}},
    percent:(u,key,n)=>{const previous=statusSource;statusSource=null;try{statLedger.set(u,'atk',key,n);refreshUnitDisplay(u);}finally{statusSource=previous;}},runtime:ensureRuntime,addCopy:addPassiveCopy,log:safeLog,attackBonus:(unit,bonus)=>{const runtime=ensureRuntime(unit),before=computeWeakenedAtk(unit),previous=runtime.atkBonusPct;try{runtime.atkBonusPct=(Number(previous)||0)+bonus;return before>0?computeWeakenedAtk(unit)/before:1;}finally{runtime.atkBonusPct=previous;}}});
  const dragon=window.createDragonSkills({watch,has:hasPassive,passiveRuntimeFor,runtime:ensureRuntime,alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,atk:computeWeakenedAtk,random:()=>Math.random(),
    front:(bs,line)=>firstLiving(line,line===bs.playerTeam?bs.playerIndex:bs.enemyIndex),
    setAtk:(u,key,pct)=>combatStats.set(u,'atk',key,pct),setHp:(u,key,pct)=>combatStats.set(u,'hp',key,pct,!isBleeding(u)),
    heal,stunned:isUnitStunned,canFollow:u=>spooky.canFollow(u),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),
    hit:(...args)=>champions.hit(...args),primary:primarySkillHit,attack:(...args)=>performAttack(...args),indices:ensureCurrentIndices});
  tower200=window.createTower200Skills({watch,observeRuntime,currentBattle:()=>activeCombat,has:hasPassive,passiveRuntimeFor,runtime:ensureRuntime,alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,atk:computeWeakenedAtk,random:()=>Math.random(),
    currentSource:()=>statusSource,log:safeLog,stunned:isUnitStunned,canFollow:u=>spooky.canFollow(u),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),
    allowed:sourcePassiveAllowed,dot:addDot,hit:(...args)=>champions.hit(...args),primary:primarySkillHit,attack:(...args)=>performAttack(...args),heal,
    bleedFactor:(bs,u)=>alucard.bleedMultiplier(bs,u),addAtk:(u,pct)=>applyPermanentAtkBonus(u,pct),flat:(u,stat,n)=>{combatStats.flat(u,stat,n,stat==='hp'&&!isBleeding(u));refreshUnitDisplay(u);}});
  ragna=window.createRagnaSkills({watch,has:hasPassive,passiveRuntimeFor,runtime:ensureRuntime,alive:isAlive,allies:alliesOf,enemies:enemiesOf,team:teamOf,atk:computeWeakenedAtk,random:()=>Math.random(),
    allowed:sourcePassiveAllowed,status:setStatus,dot:addDot,attack:(...args)=>performAttack(...args),heal,indices:ensureCurrentIndices,refresh:refreshUnitDisplay,log:safeLog,
    canFollow:u=>spooky.canFollow(u),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),addAtk:applyPermanentAtkBonus,
    reviveForbidden:u=>Boolean(u?.championPermanentDeath||u?.grimoireRevived||['saber-knight','tower-champion-normal','tower-champion-shadow-200','sukuna-shibuya','alexander-anderson'].some(id=>cardIdOf(u)===id||hasPassive(u,id)))});
  enten=window.createEntenSkills({watch,ownTurn:(bs,u,o)=>phases.own(bs,u,o),ownTurns:phases.ownTurns,once:phases.once,id:getEffectivePassiveCardId,has:hasPassive,passiveRuntimeFor,runtime:ensureRuntime,alive:isAlive,enemies:enemiesOf,atk:computeWeakenedAtk,
    primary:primarySkillHit,shield:(...args)=>yuno.addLayer(...args),dot:addDot,allowed:sourcePassiveAllowed,refresh:refreshUnitDisplay,log:safeLog,
    reflectHit(bs,source,target,amount){const result=damageUnit(bs,source,target,amount,{passiveAttack:true,entenReflect:true,grimoireReflection:true,elementApplied:true,yunoDamageApplied:true});if(result.killed){onKill(bs,source,target);onTeammateDeath(bs,target);}return result;}});
  mourner=window.createMournerSkills({watch,ownTurn:(bs,u,o)=>phases.own(bs,u,o),ownTurns:phases.ownTurns,once:phases.once,has:hasPassive,id:getEffectivePassiveCardId,passiveRuntimeFor,runtime:ensureRuntime,alive:isAlive,team:teamOf,all:allUnits,enemies:enemiesOf,atk:computeWeakenedAtk,
    random:()=>Math.random(),currentBattle:()=>activeCombat,primary:primarySkillHit,allowed:sourcePassiveAllowed,dot:addDot,heal,indices:ensureCurrentIndices,refresh:refreshUnitDisplay,log:safeLog,generated:isGeneratedUnit,
    setAtk:(u,key,pct)=>combatStats.set(u,'atk',key,pct),revival:recordRevival,
    unrevivable:u=>champions.noExternalRevive(u)||u.championPermanentDeath||u.mournerExpired,

  });
  let akatsukiSerial=0;
  akatsuki=window.createAkatsukiSkills({watch,scope:copyScope,ownTurn:(bs,u,o)=>phases.own(bs,u,o),ownTurns:phases.ownTurns,once:phases.once,has:hasPassive,id:getEffectivePassiveCardId,passiveRuntimeFor,passiveIds:stealablePassiveIds,runtime:ensureRuntime,alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,
    atk:computeWeakenedAtk,random:()=>Math.random(),refresh:refreshUnitDisplay,log:safeLog,allowed:sourcePassiveAllowed,status:setStatus,dot:addDot,blocked:(bs,u,key)=>godValley?.blocked(bs,u,key),heal,primary(bs,u,target,amount,options={}){
      if(u.passiveState?.grimoire?.copies?.length&&!options.akatsukiRawDamage)amount*=passiveAttackMultiplier(u,target,bs,options)*champions.multiplier(u,target,options)*expansion.multiplier(u,target,bs)*questSkills.multiplier(u,target);
      return primarySkillHit(bs,u,target,amount,options);
    },
    hit:(...args)=>champions.hit(...args),shield:(...args)=>yuno.addLayer(...args),indices:ensureCurrentIndices,generated:isGeneratedUnit,
    front:(bs,u)=>firstLiving(teamOf(bs,u),bs.playerTeam.includes(u)?bs.playerIndex:bs.enemyIndex),token:prefix=>prefix+'_'+(++akatsukiSerial),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),
    base:u=>({...combatStats.ensure(u).base}),percent:(u,s,k,n,h=false,owner=logActor||statusSource||u)=>{combatStats.set(u,s,k,n,h&&!isBleeding(u),owner);refreshUnitDisplay(u);},
    add:(u,s,n,h=false)=>{combatStats.add(u,s,n,h&&!isBleeding(u));refreshUnitDisplay(u);},flat:(u,s,n,h=false)=>{combatStats.flat(u,s,n,h&&!isBleeding(u));refreshUnitDisplay(u);},
    copy(bs,u,id){const copy=addPassiveCopy(u,id,SOURCE_CARDS.length);if(copy)activateCopy(bs,u,copy);return copy;},
    removeCopy(u,id){const copy=u.passiveState?.grimoire?.copies?.find(c=>c.id===id);if(copy)expireYuukiCopy(activeCombat,u,copy);},
    canRevive:(bs,owner,target,kind)=>!champions.noExternalRevive(target)&&companions.canRevive(bs,owner,target,kind),admitRevive:(bs,owner,target,kind)=>!champions.noExternalRevive(target)&&companions.admitRevive(bs,owner,target,kind),
    back(bs,u){const line=teamOf(bs,u),key=line===bs.playerTeam?'playerIndex':'enemyIndex',active=firstLiving(line,bs[key]);const at=line.indexOf(u);if(at>=0){line.splice(at,1);line.push(u);bs[key]=Math.max(0,line.indexOf(active===u?firstLiving(line,0):active));}ensureCurrentIndices(bs);},
    replaceStats(u,hp,attack,source){u.maxHp=Math.max(1,Math.round(hp));u.hp=u.maxHp;u.atk=Math.max(1,Math.round(attack));window.RelicSystem.rebase(u,source);combatStats.reset(u);const r=ensureRuntime(u);r.atkBonusPct=0;r.displayAtkBonusPct=0;r.displayHpBonusPct=0;r.baseAtkAtBattleStart=u.atk;refreshUnitDisplay(u);},
    cleanse:u=>{expansion.cleanse(u);const r=ensureRuntime(u);for(const key of ['hindredTurns','spookyFrogTurns','passiveSuppressedUntilDeath'])r[key]=0;delete r.deadlightsHypnosis;},
    baseAttack(u){combatStats.clear(u,'atk');const r=ensureRuntime(u);r.atkBonusPct=0;r.weakenAttackTurns=0;r.weakenAttackPct=0;r.displayAtkBonusPct=0;refreshUnitDisplay(u);},
    clearBuffs(u){if(!u)return;clearJackpot(activeCombat,u,'was dispelled');for(const stat of ['hp','atk'])combatStats.clear(u,stat,true);const r=ensureRuntime(u);for(const key of ['atkBonusPct','critChanceBonus','critDamageBonus','postReviveDodgeBonus','damageReductionPct','damageReductionTurns','invincibleTurns','incomingImmuneTurns','hakariInvincible'])r[key]=0;r.shield=0;r.shieldKind='';r.yunoShields=[];r.activeTags=[];refreshUnitDisplay(u);},
    breakShield(u,source){absorbShieldDamage(u,ensureRuntime(u).shield,activeCombat,source);},
    disable(u,turns,bs,source){if(sourcePassiveAllowed(u,source)){const r=ensureRuntime(u);r.passiveSuppressionTurns=Math.max(r.passiveSuppressionTurns||0,turns);r.suppressionAppliedTurn=bs.turnCount;}},
    assist(bs,u,target,amount,owner){return primarySkillHit(bs,u,target,amount,{isFollowUp:true,followOwner:owner,linkedAttack:true,specialAttack:false});},
    reflect(bs,u,target,amount){const result=damageUnit(bs,u,target,amount,{passiveAttack:true,akatsukiReflect:true,akatsukiRawDamage:true,grimoireReflection:true,elementApplied:true,yunoDamageApplied:true,dodgeChecked:true});if(result.killed){onKill(bs,u,target);onTeammateDeath(bs,target);}return result;},
    poisonDamage(bs,u,target,amount){
      if(!isAlive(target)||content?.debuffImmune(target))return;
      const before=target.hp;target.hp=Math.max(1,target.hp-akatsukiPoisonDamage(bs,target,amount));
      const dealt=before-target.hp;
      recordBattleDamage(bs,u,target,before,{dot:'poison'});
      if(dealt>0)safeLog(`[STATUS] ${target.display?.name||cardOf(target)?.name||'Unit'} takes ${dealt.toLocaleString('en-US')} POISON damage.`,'status',u||target,bs);
      akatsuki.damaged(bs,target,u,dealt,{dot:true});refreshUnitDisplay(target);
    },
    forceDeath(bs,source,target){if(!isAlive(target))return;const before=target.hp;target.hp=0;target.defeated=true;recordBattleDamage(bs,source,target,before);champions.death(bs,target,source);if(!isAlive(target)){onKill(bs,source,target);onTeammateDeath(bs,target);}refreshUnitDisplay(target);},
    seal(bs,source,target){if(!isAlive(target))return;target.akatsukiSealed=true;target.championPermanentDeath=true;const before=target.hp;target.hp=0;target.defeated=true;recordBattleDamage(bs,source,target,before);champions.death(bs,target,source);onKill(bs,source,target);onTeammateDeath(bs,target);ensureCurrentIndices(bs);},
    summon(bs,owner,kind,hpScale,atkScale,label){if(!canCreateCompanion(owner)||!companions.canSpawn(bs,owner,kind))return null;
      const native=cardOf(owner),hp=Math.max(1,Math.round(owner.maxHp*potential(owner,hpScale))),attack=Math.max(1,Math.round(computeWeakenedAtk(owner)*potential(owner,atkScale)));
      const card={...native,id:kind==='crow'?'akatsuki-crow':'akatsuki-path-'+label.toLowerCase(),name:label,stats:{hp,atk:attack},passive:{name:label,description:kind==='crow'?'30% dodge; death blast for 200% clone ATK.':'Rinnegan · '+label+' Path'}};
      const unit={card,display:{name:label,hp,atk:attack},level:owner.level,hp,maxHp:hp,atk:attack,mutations:[...(owner.mutations||[])],isClone:true,isSummoned:true,defeated:false};
      ensureRuntime(unit);if(!companions.admit(bs,owner,unit,kind))return null;const line=teamOf(bs,owner),key=line===bs.playerTeam?'playerIndex':'enemyIndex',active=firstLiving(line,bs[key]);if(kind==='crow'){line.splice(line.indexOf(owner),0,unit);bs[key]=line.indexOf(unit);}else{line.push(unit);bs[key]=Math.max(0,line.indexOf(active));}refreshUnitDisplay(unit);return unit;
    }
  });
  titan=window.createTitanSkills({watch,scope:copyScope,ownTurn:(bs,u,o)=>phases.own(bs,u,o),ownTurns:phases.ownTurns,once:phases.once,has:hasPassive,id:getEffectivePassiveCardId,passiveRuntimeFor,passiveIds:stealablePassiveIds,runtime:ensureRuntime,alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,
    atk:computeWeakenedAtk,random:()=>Math.random(),refresh:refreshUnitDisplay,log:safeLog,allowed:sourcePassiveAllowed,status:setStatus,heal,primary:primarySkillHit,
    shield:(...args)=>yuno.addLayer(...args),generated:isGeneratedUnit,acting:(bs,u)=>statusSource===u,
    add:(u,s,n)=>{combatStats.add(u,s,n);refreshUnitDisplay(u);},flat:(u,s,n)=>{combatStats.flat(u,s,n);refreshUnitDisplay(u);},
    copy(bs,u,id){const copy=addPassiveCopy(u,id,SOURCE_CARDS.length);if(copy)activateCopy(bs,u,copy);return copy;},
    canCrystal:(bs,u)=>canCreateCompanion(u)&&companions.canSpawn(bs,u,'war_crystal'),
    sacrifice(bs,owner,u){u.championPermanentDeath=true;u.hp=0;u.defeated=true;const r=ensureRuntime(u);r.champion ||= {};r.champion.deathHandled=true;r.champion.akatsukiPermanentHandled=true;refreshUnitDisplay(u);},
    crystal(bs,owner,hp){
      const card={id:'titan-crystal',name:'Crystal',element:owner.card.element,rarity:'Common',category:[],stats:{hp,atk:0},image:owner.card.image,passive:{name:'Crystal Heart',description:'Cannot attack, clone or revive. Stores the sacrificed team max HP.'}};
      const unit={card,display:{name:'Crystal',hp,atk:0},hp,maxHp:hp,atk:0,level:1,mutations:[],defeated:false,isTitanCrystal:true,isClone:true,isSummoned:true,sandboxAllowZeroAttack:true};
      ensureRuntime(unit);if(!companions.admit(bs,owner,unit,'war_crystal'))return null;
      // Crystal HP is the exact sacrificed maximum; Relic snapshot still follows summon rules.
      unit.hp=unit.maxHp=hp;unit.atk=0;combatStats.reset(unit);teamOf(bs,owner).push(unit);refreshUnitDisplay(unit);return unit;
    }
  });
  baller=window.createBallerSkills({watch,has:hasPassive,id:getEffectivePassiveCardId,passiveRuntimeFor,runtime:ensureRuntime,alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,
    atk:computeWeakenedAtk,random:()=>Math.random(),refresh:refreshUnitDisplay,log:safeLog,primary:primarySkillHit,heal,
    ownTurn:(bs,u,o)=>phases.own(bs,u,o),ownTurns:phases.ownTurns,once:phases.once,attackToken:phases.attackToken,
    addAtk:(u,n)=>{combatStats.add(u,'atk',n);refreshUnitDisplay(u);},
    take(bs,source,target,amount,meta){const out=damageUnit(bs,source,target,amount,meta);if(out.killed){onKill(bs,source,target);onTeammateDeath(bs,target);}return out;},
    execute(bs,source,target){
      if(window.TrainingDummySystem?.isTarget(bs,target)||!isAlive(target))return false;
      const before=target.hp;target.ballerExecuted=true;target.championPermanentDeath=true;target.hp=0;target.defeated=true;
      recordBattleDamage(bs,source,target,before);champions.death(bs,target,source);onKill(bs,source,target);onTeammateDeath(bs,target);refreshUnitDisplay(target);return true;
    }
  });
  sins=window.createSinsSkills({watch,observeRuntime,
    currentBattle:()=>activeCombat,has:hasPassive,alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,runtime:ensureRuntime,passiveRuntimeFor,
    allowed:sourcePassiveAllowed,category:(u,key)=>window.CategorySystem.has(u,key),atk:computeWeakenedAtk,random:()=>Math.random(),refresh:refreshUnitDisplay,
    ownTurn:phases.own,ownTurns:phases.ownTurns,attackToken:phases.attackToken,generated:isGeneratedUnit,uncloneable:champions.uncloneable,
    percent:(u,stat,key,pct,heal=false)=>{const id=key==='sins:the-one'?'escanor-the-one':String(key).startsWith('sins:snatch:')?'ban':null,copy=id&&u.passiveState?.grimoire?.copies?.find(c=>c.id===id&&c.yuukiLease);const apply=()=>combatStats.set(u,stat,key,pct,heal&&!isBleeding(u));const delta=copy?withPassive(u,copy,apply):apply();refreshUnitDisplay(u);return delta;},
    add:(u,stat,pct,heal=false)=>combatStats.add(u,stat,pct,heal&&!isBleeding(u)),
    clearAtkDebuffs(u){const record=combatStats.ensure(u);record.percent.atk=Math.max(0,record.percent.atk);record.flat.atk=Math.max(0,record.flat.atk);for(const [key,n]of record.named.atk)if(n<0)record.named.atk.delete(key);},
    buffChoices(u){const r=combatStats.ensure(u),choices=[];for(const stat of ['hp','atk']){if(r.percent[stat]>0)choices.push({stat,value:r.percent[stat]});for(const [key,value]of r.named[stat])if(value>0)choices.push({stat,key,value});}for(const field of ['atkBonusPct','critChanceBonus','critDamageBonus','damageReductionPct','postReviveDodgeBonus'])if(ensureRuntime(u)[field]>0)choices.push({field,value:ensureRuntime(u)[field]});return choices;},
    reduceBuff(u,buff,n){if(buff.stat){if(buff.key)statLedger.set(u,buff.stat,buff.key,buff.value-n);else statLedger.add(u,buff.stat,-n);}else ensureRuntime(u)[buff.field]=Math.max(0,ensureRuntime(u)[buff.field]-n);refreshUnitDisplay(u);return true;},
    shield:(u,n)=>yuno.addLayer(u,n),status:setStatus,dot:addDot,breakShield:(bs,source,u)=>{absorbShieldDamage(u,ensureRuntime(u).shield,bs,source);},revived:recordRevival,
    take(bs,source,u,n,meta){const result=damageUnit(bs,source,u,n,meta);if(result.killed){onKill(bs,source,u);onTeammateDeath(bs,u);}return result;},
    canClone:(bs,u)=>companions.canSpawn(bs,u,'diane'),
    clone(bs,owner,target){
      if(!companions.canSpawn(bs,owner,'diane')||champions.uncloneable(target))return null;
      const hp=Math.max(1,Math.round(owner.maxHp*.50)),atk=Math.max(1,Math.round(computeWeakenedAtk(owner)*.50));
      const card={...target.card,stats:{hp,atk}},unit={card,display:{name:card.name+' · Envy Clone',image:card.image,hp,atk},hp,maxHp:hp,atk,level:owner.level,mutations:[...(owner.mutations||[])],isClone:true,isSummoned:true,defeated:false};
      ensureRuntime(unit);if(!companions.admit(bs,owner,unit,'diane'))return null;
      const line=teamOf(bs,owner);ensureRuntime(unit).initialLineupIndex=line.length;line.push(unit);runOnEntry(bs,unit);champions.entry(bs,unit);refreshUnitDisplay(unit);return unit;
    }
  });
  let yuukiLeaseSerial=0;
  function rememberCopy(u,copy){
    let history=copyHistory.get(u);if(!history){history=new Map();copyHistory.set(u,history);}
    const attacks=Math.max(0,physicalAttackCount(u)-copy.attackOffset),turns=Math.max(0,(Number(u.passiveState?.ownTurnCount)||0)-copy.turnOffset);
    // Keep native counters, consumed lives and once-per-battle gates; active
    // timed effects/queues belong to the removed lease and cannot reappear.
    const seen=new WeakSet();function clearTimed(record,depth=0){if(!record||typeof record!=='object'||Array.isArray(record)||record.card||record.view||depth>3||seen.has(record))return;seen.add(record);for(const [key,val]of Object.entries(record)){if(typeof val==='number'&&/^(?:.*Turns|countdown)$/.test(key)&&key!=='ownTurnCount'&&!/cooldown/i.test(key))record[key]=0;else if(['copy','borrowed','pendingMoves','pendingDouble','chaining','meteorPending'].includes(key))record[key]=key==='pendingMoves'?[]:null;else if(val&&typeof val==='object'&&!Array.isArray(val)&&Object.getPrototypeOf(val)===Object.prototype)clearTimed(val,depth+1);}}
    clearTimed(copy.state);history.set(copy.id,{state:copy.state,entryInitialized:copy.entryInitialized,attacks,turns});
  }
  function expireYuukiCopy(bs,u,copy){
    if(!copy||copy.expired)return;const copies=u.passiveState?.grimoire?.copies||[],belongs=c=>{for(let parent=c;parent;parent=parent.parentCopy)if(parent===copy)return true;return false;},ending=copies.filter(belongs);
    for(const c of ending){
      const borrowed=c.state.spooky?.borrowed;
      if(borrowed?.donor){const donor=borrowed.donor.passiveState;if(donor?.spookyStolenPassives?.[borrowed.key]===u){delete donor.spookyStolenPassives[borrowed.key];refreshUnitDisplay(borrowed.donor);safeLog('[PASSIVE] Ki ki ma ma returned '+borrowed.donor.card.name+'’s borrowed passive.','passive',u,bs);}c.state.spooky.borrowed=null;}
      if(bs)withPassive(u,c,()=>bleach?.cleanup(bs,u,c));rememberCopy(u,c);c.expired=true;
    }
    u.passiveState.grimoire.copies=copies.filter(c=>!ending.includes(c));
    if(ending.some(c=>c.id==='hakari-jackpot')){clearJackpot(bs,u,'ended when the copied passive was lost');if(!hasPassive(u,'hakari-jackpot'))u.passiveState.jackpotBoost='';}
    if(bs?.passiveDomain?.owner===u&&ending.some(c=>c.id==='kaguya')){bs.passiveDomain=null;removeActiveTag(u,'dimensional-domain');}
    for(const c of ending){const lease=c.yuukiLease;if(!lease||lease.expired)continue;
      const touched=[...lease.units].map(unit=>({unit,atk:combatStats.percent(unit,'atk'),hp:combatStats.percent(unit,'hp')}));combatStats.expireLease(lease);
      for(const row of touched){const r=row.unit.passiveState;if(!r)continue;r.displayAtkBonusPct=Math.max(0,(Number(r.displayAtkBonusPct)||0)-(row.atk-combatStats.percent(row.unit,'atk')));r.displayHpBonusPct=Math.max(0,(Number(r.displayHpBonusPct)||0)-(row.hp-combatStats.percent(row.unit,'hp')));}
      for(const change of lease.runtime){const r=change.target;if(r[change.key]===change.after)r[change.key]=change.before;}
      if(bs){for(const unit of allUnits(bs)){const r=unit.passiveState;if(!r)continue;for(const key of ['burn','bleed','poison'])r[key]=(r[key]||[]).filter(e=>{if(e.yuukiLease===lease){e.turns=0;return false;}return true;});let removed=0;r.yunoShields=(r.yunoShields||[]).filter(layer=>{if(layer.yuukiLease===lease){removed+=layer.amount;return false;}return true;});r.shield=Math.max(0,r.shield-removed);}for(const line of [bs.playerTeam,bs.enemyTeam])for(let i=line.length-1;i>=0;i--)if(line[i].yuukiLease===lease){line[i].hp=0;line[i].defeated=true;line.splice(i,1);}}
      lease.runtime.length=0;lease.expired=true;
    }
    if(bs)ensureCurrentIndices(bs);refreshUnitDisplay(u);
  }
  function captureMimicPools(bs){
    const own=bs.mimicPools?.player??(bs.playerTeam.some(mimicProtected)?ownedMimicPool():[]);
    const rules={player:normalizeMimicPool(own),enemy:normalizeMimicPool(bs.mimicPools?.enemy),pending:new Set()};
    amazingBattles.set(bs,rules);return rules;
  }
  function discardAmazingCopy(bs,u){
    const a=amazingStates.get(u);
    if(!a?.copy)return;
    const old=a.copy;a.copy=null;
    if(!old.expired)expireYuukiCopy(bs,u,old);
  }
  function rollAmazingCopy(bs,u,a){
    const prior=a.copy?.id;
    discardAmazingCopy(bs,u);
    if(!a.pool.length)return;
    const candidates=a.pool.length>1&&prior?a.pool.filter(id=>id!==prior):a.pool;
    const copy=addPassiveCopy(u,candidates[Math.floor(Math.random()*candidates.length)],1,AMAZING_COPY);
    if(!copy)return;
    a.copy=copy;copy.amazing=true;
    
    activateCopy(bs,u,copy);
    safeLog('[PASSIVE] Amazing World copied '+mimicDefinitions.get(copy.id).passive.name+'.','passive');
  }
  function enterAmazingWorld(bs,u){
    if(amazingStates.get(u)?.battle===bs)return amazingStates.get(u);
    const rules=amazingBattles.get(bs)||captureMimicPools(bs);
    const a={battle:bs,pool:u.mimicPool??(bs.playerTeam.includes(u)?rules.player:rules.enemy),copy:null,
      used:bs.mode==='auto-chess'?Math.round(clamp(u.cartoonProgress?.livesUsed,0,AMAZING_LIVES)):0,kills:0,lifeRerolls:0,lifeHp:0};
    amazingStates.set(u,a);rollAmazingCopy(bs,u,a);return a;
  }
  function queueAmazingKill(bs,u){
    const a=amazingStates.get(u);if(!a||a.battle!==bs)return;
    a.kills++;amazingBattles.get(bs).pending.add(u);
  }
  function flushAmazingWorld(bs){
    const pending=amazingBattles.get(bs)?.pending;
    if(!pending?.size||attackResolutionDepth||damageRecursionDepth||hitRecursionDepth)return;
    for(const unit of [...pending]){
      const a=amazingStates.get(unit);
      pending.delete(unit);
      if(!a||!isAlive(unit))continue;
      const {kills,lifeRerolls,lifeHp}=a;a.kills=0;a.lifeRerolls=0;
      const hpSinceSurvival=unit.hp-lifeHp;
      for(let i=0;i<kills+lifeRerolls&&isAlive(unit);i++)rollAmazingCopy(bs,unit,a);
      // Keep any damage dealt after a reflected lethal hit during the action.
      if(lifeRerolls&&isAlive(unit))unit.hp=Math.max(1,Math.min(unit.maxHp,Math.round(unit.maxHp*potentialRate(unit,.30))+hpSinceSurvival));
      refreshUnitDisplay(unit);
    }
  }
  function surviveAmazingHit(bs,u){
    if(!bs||u.hp>0)return false;
    const a=enterAmazingWorld(bs,u);
    if(a.used>=AMAZING_LIVES)return false;
    a.used++;
    (u.cartoonProgress ||= {}).livesUsed=a.used;
    u.championPermanentDeath=false;u.akatsukiSealed=false;u.ballerExecuted=false;u.spookyMyersDoomed=false;
    u.defeated=false;u.hp=Math.max(1,Math.round(u.maxHp*potentialRate(u,.30)));
    if(passiveScopes.has(u)){
      a.lifeRerolls++;a.lifeHp=u.hp;amazingBattles.get(bs).pending.add(u);
    }else{
      rollAmazingCopy(bs,u,a);
      u.hp=Math.max(1,Math.round(u.maxHp*potentialRate(u,.30)));
    }
    recordFatal(bs,u);
    safeLog('[PASSIVE] Amazing World survived a lethal hit. '+(AMAZING_LIVES-a.used)+' lives left.','passive');
    host.showBattleFloatingText?.(u,(AMAZING_LIVES-a.used)+' LIVES LEFT','heal');
    refreshUnitDisplay(u);return true;
  }
  tensura=window.createTensuraSkills({watch,observeRuntime,
    currentBattle:()=>activeCombat,scope:copyScope,has:hasPassive,owns:(u,id)=>(u?.passiveState?.effectivePassiveId||cardIdOf(u))===id||u?.passiveState?.grimoire?.copies?.some(c=>c.id===id),passiveRuntimeFor,passiveIds,runtime:ensureRuntime,
    alive:isAlive,all:allUnits,enemies:enemiesOf,atk:computeWeakenedAtk,random:()=>Math.random(),heal,
    category:(u,key)=>window.CategorySystem.has(u,key),currentSource:()=>statusSource,
    inBattle:(bs,u)=>bs.playerTeam.includes(u)||bs.enemyTeam.includes(u),allowed:sourcePassiveAllowed,status:setStatus,dot:addDot,
    canFollow:u=>spooky.canFollow(u),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),
    hit:(...args)=>champions.hit(...args),follow(bs,u,target,n,meta){recordFollowUp(bs,u,meta);return primarySkillHit(bs,u,target,n,meta);},
    revived:recordRevival,dummy:(bs,u)=>window.TrainingDummySystem?.isTarget(bs,u),log:safeLog,cards:()=>SOURCE_CARDS.filter(c=>c.id!==AMAZING&&!c.passive?.uncopyable),
    disable(u,n,bs,source){const r=ensureRuntime(u);if(sourcePassiveAllowed(u,source)&&!tensura.onStatusInflicted(u,'passive suppression')){r.passiveSuppressionTurns=Math.max(r.passiveSuppressionTurns||0,n);r.suppressionAppliedTurn=bs.turnCount;}},
    copy(bs,u,id){const copy=addPassiveCopy(u,id,SOURCE_CARDS.length);if(copy){activateCopy(bs,u,copy);}return copy;},
    removeCopy:expireYuukiCopy,enter(bs,u){if(bs.mode==='ball-arena')return;runOnEntry(bs,u);champions.entry(bs,u);expansion.entry(bs,u);},
    currentLease:()=>passiveScopes.get(statusSource)?.copy?.yuukiLease||null
  });
  let bleachSerial=0;
  bleach=window.createBleachSkills({watch,observeRuntime,
    has:hasPassive,id:getEffectivePassiveCardId,passiveRuntimeFor,runtime:ensureRuntime,alive:isAlive,all:allUnits,allies:alliesOf,enemies:enemiesOf,team:teamOf,
    owns:(u,id)=>(u?.passiveState?.effectivePassiveId||cardIdOf(u))===id||u?.passiveState?.grimoire?.copies?.some(c=>c.id===id),
    scope(u,id,fn){const copy=u.passiveState?.grimoire?.copies?.find(c=>c.id===id),previous=statusSource;statusSource=u;try{return withLogActor(u,()=>copy?withPassive(u,copy,fn):fn());}finally{statusSource=previous;}},
    lease(u,id){const copy=u.passiveState?.grimoire?.copies?.find(c=>c.id===id);return copy?.yuukiLease||copy||null;},
    atk:computeWeakenedAtk,random:()=>Math.random(),refresh:refreshUnitDisplay,log:safeLog,ownTurn:phases.own,ownTurns:phases.ownTurns,once:phases.once,attackToken:phases.attackToken,
    currentBattle:()=>activeCombat,currentSource:()=>statusSource,assistance:(bs,u,v)=>tensura.effectAllowed(bs,u,v),
    allowed:sourcePassiveAllowed,status:setStatus,dot:addDot,heal,primary:primarySkillHit,hit:(...args)=>champions.hit(...args),
    percent(u,stat,key,pct){combatStats.set(u,stat,key,pct);refreshUnitDisplay(u);},
    add(u,stat,pct,fill=false){combatStats.add(u,stat,pct,fill&&!isBleeding(u));refreshUnitDisplay(u);},
    take(bs,u,target,amount,meta){const out=damageUnit(bs,u,target,amount,meta);if(out.killed){onKill(bs,u,target);onTeammateDeath(bs,target);}return out;},
    canFollow:u=>spooky.canFollow(u),followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),
    follow(bs,u,target,factor,meta={}){return performAttack(bs,u,target,{...meta,isFollowUp:true,passiveAttack:true,specialAttack:false,damageMultiplier:factor,chainDepth:1});},
    assist:(bs,wolf,target,owner)=>primarySkillHit(bs,wolf,target,computeWeakenedAtk(wolf),{isFollowUp:true,followOwner:owner,linkedAttack:true,specialAttack:false,bleachWolf:true}),
    shield(u,n,tag){const before=ensureRuntime(u).shield;yuno.addLayer(u,n,null,tag);return Math.max(0,ensureRuntime(u).shield-before);},
    shieldValue:(u,tag)=>(ensureRuntime(u).yunoShields||[]).filter(l=>l.tag===tag).reduce((n,l)=>n+l.amount,0),
    clearShield(u,tag){const r=ensureRuntime(u);let n=0;r.yunoShields=(r.yunoShields||[]).filter(l=>{if(l.tag===tag){n+=l.amount;return false;}return true;});r.shield=Math.max(0,r.shield-n);refreshUnitDisplay(u);},
    breakShield:(bs,u,target)=>{absorbShieldDamage(target,ensureRuntime(target).shield,bs,u);},
    deadEnemies:(bs,u)=>enemyTeamOf(bs,u).filter(v=>!isAlive(v)&&!isGeneratedUnit(v)),uncloneable:champions.uncloneable,
    wolves:(bs,u)=>alliesOf(bs,u,false).filter(v=>v.bleachWolf&&v.companionOwner===u),
    life:u=>revivalReceipts.get(u)||0,indices:ensureCurrentIndices,token:prefix=>prefix+'_'+(++bleachSerial),side:(bs,u)=>bs.playerTeam.includes(u)?'player':'enemy',enemyFront:activeDefender,
    forceDeath(bs,owner,u){if(!isAlive(u))return;u.championPermanentDeath=true;u.hp=0;u.defeated=true;champions.death(bs,u,owner);onTeammateDeath(bs,u);refreshUnitDisplay(u);},
    summon(bs,owner,kind,victim,hpFactor,atkFactor,name){
      if(!canCreateCompanion(owner)||!companions.canSpawn(bs,owner,kind)||victim&&champions.uncloneable(victim))return null;
      const hp=Math.max(1,Math.round(owner.maxHp*potential(owner,hpFactor))),attack=Math.max(1,Math.round(computeWeakenedAtk(owner)*potential(owner,atkFactor)));
      const card=kind==='bleach_wolf'?{id:'bleach-wolf',name:'Wolf',element:owner.card.element,rarity:'Common',category:['Animal','Bleach','Unhuman'],stats:{hp,atk:attack},image:owner.card.image,passive:{name:'No Passive',description:'10% Starrk stats; cannot clone or revive.'}}:{...victim.card,stats:{hp,atk:attack}};
      const unit={card,display:{name,image:card.image,hp,atk:attack},hp,maxHp:hp,atk:attack,level:owner.level||1,mutations:[...(owner.mutations||[])],defeated:false,isSummoned:true,isClone:kind!=='bleach_wolf',bleachWolf:kind==='bleach_wolf'};
      ensureRuntime(unit);if(!companions.admit(bs,owner,unit,kind))return null;
      const line=teamOf(bs,owner),index=line.indexOf(owner),key=line===bs.playerTeam?'playerIndex':'enemyIndex',front=firstLiving(line,bs[key]);
      if(kind==='bleach_south'){unit.bleachExpiresAt=(bs.turnCount||0)+3;line.splice(index,0,unit);bs[key]=line.indexOf(unit);}else{line.push(unit);bs[key]=Math.max(0,line.indexOf(front));}
      ensureRuntime(unit).initialLineupIndex=line.indexOf(unit);runOnEntry(bs,unit);champions.entry(bs,unit);refreshUnitDisplay(unit);return unit;
    }
  });
  function markAttackTarget(bs,u,target,meta={}){sins?.target(bs,u,target,meta);spooky.attackTarget(bs,u,target);}
  content=window.createContentSkills({watch,
    id:getEffectivePassiveCardId,has:hasPassive,passiveRuntimeFor,runtime:ensureRuntime,alive:isAlive,all:allUnits,enemies:enemiesOf,spatial:spatialTargets,team:teamOf,atk:computeWeakenedAtk,random:()=>Math.random(),
    owns:(u,id)=>passiveIds(u,true).includes(id),canAct:u=>!isUnitStunned(u)&&spooky.canFollow(u),
    frontline:(u,bs)=>!isGeneratedUnit(u)&&(bs.mode==='auto-chess'?u.grid?.frontline===true:ensureRuntime(u).initialLineupIndex===0),
    cleanseDebuffs:cleanLastHero,dispel:dispelCombatBuffs,
    intercept(jake,ally){safeLog('[PASSIVE] Stretchy Bodyguard: Jake intercepted the hit aimed at '+ally.card.name+'.','support');host.showBattleFloatingText?.(jake,'INTERCEPT','support');},
    category:(u,key)=>window.CategorySystem.has(u,key),allowed:(bs,u,v)=>tensura.effectAllowed(bs,u,v),attackToken:phases.attackToken,ownTurns:phases.ownTurns,attackCount:getCardAttackCount,
    scope(u,id,fn){const copy=u.passiveState?.grimoire?.copies?.find(c=>c.id===id),previous=statusSource;statusSource=u;try{return withLogActor(u,()=>copy?withPassive(u,copy,fn):fn());}finally{statusSource=previous;}},
    percent(u,stat,key,n,fill=false){if(n<0&&statusSource&&!sourcePassiveAllowed(u,statusSource))return;combatStats.set(u,stat,key,n,fill&&!isBleeding(u));refreshUnitDisplay(u);},
    flat(u,stat,key,n){combatStats.setFlat(u,stat,key,n);refreshUnitDisplay(u);},
    heal:(bs,source,u,n,reason)=>heal(u,n,reason,bs,source),
    breakShield(bs,u,source){absorbShieldDamage(u,Math.max(0,ensureRuntime(u).shield),bs,source);refreshUnitDisplay(u);},
    shield:(u,n,tag)=>yuno.addLayer(u,n,null,tag),shieldValue:(u,tag)=>(ensureRuntime(u).yunoShields||[]).filter(l=>l.tag===tag).reduce((n,l)=>n+l.amount,0),
    clearShield(u,tag){const r=ensureRuntime(u);let removed=0;r.yunoShields=(r.yunoShields||[]).filter(l=>{if(l.tag===tag){removed+=l.amount;return false;}return true;});r.shield=Math.max(0,r.shield-removed);refreshUnitDisplay(u);},
    status:setStatus,dot:addDot,primary:primarySkillHit,hit:(...args)=>champions.hit(...args),canFollow:u=>spooky.canFollow(u),
    followChance:(bs,u,n,secondary=false,cap=1)=>fate.followChance(bs,u,n,secondary,cap),
    follow:(bs,u,v,n,options)=>performAttack(bs,u,v,{...options,isFollowUp:true,passiveAttack:true,specialAttack:false,damageMultiplier:n,chainDepth:1}),
    sacrifice(bs,u){u.hp=0;u.defeated=true;onTeammateDeath(bs,u);refreshUnitDisplay(u);},
    passiveId:u=>stealablePassiveIds(u,true)[0]||'',copyBlocked:u=>!!passiveScopes.get(u)?.copy,
    amazingEnter:enterAmazingWorld,amazingKill:queueAmazingKill,
    amazingStatus:u=>{const a=amazingStates.get(u);return a?{used:a.used,name:mimicDefinitions.get(a.copy?.id)?.passive.name}:null;},
    seriousBuff(u){
      combatStats.set(u,'atk','regular:serious',.50);
      combatStats.setFlat(u,'hp','regular:serious',u.maxHp*.25,true);refreshUnitDisplay(u);
    },
    copy(bs,u,id){const copy=addPassiveCopy(u,id,SOURCE_CARDS.length);if(copy){copy.oingoBorrowed=true;activateCopy(bs,u,copy);}return copy;},
    removeCopy:expireYuukiCopy,life:u=>revivalReceipts.get(u)||0,side:(bs,u)=>bs.playerTeam.includes(u)?'player':'enemy',log:safeLog
  });
  godValley=window.createGodValleySkills({
    has:hasPassive,id:getEffectivePassiveCardId,scopeState:passiveRuntimeFor,scope:copyScope,alive:isAlive,
    runtime:ensureRuntime,team:teamOf,enemies:enemiesOf,category:(u,k)=>window.CategorySystem.has(u,k),
    atk:computeWeakenedAtk,power:potential,rate:potentialRate,random:()=>Math.random(),
    clock:phases.combatClock,deadline:phases.durationEnd,area:spatialTargets,allowed:tensura.effectAllowed,
    heal,log:safeLog,dot:addDot,status:setStatus,dispel:dispelCombatBuffs,primary:primarySkillHit,
    stat(u,stat,key,value,fill){statLedger.set(u,stat,key,value,fill&&!isBleeding(u));refreshUnitDisplay(u);},
    changeEnemyTeamOrder,
    watchStatus(bs,u,mode,keys){
      if(!u?.passiveState)return;
      const signed=new Set(['atkBonusPct','maxHpBonusPct','critChanceBonus','critDamageBonus']);
      observeRuntime(bs,u,u.passiveState,'god-valley:'+mode,keys,(_,key,value,before)=>{
        if(!godValley.blocked(activeCombat||bs,u,key))return null;
        if(signed.has(key))return Number(value)<Math.min(0,Number(before)||0)?{block:true}:null;
        if(typeof value==='number'?value>Number(before||0):Array.isArray(value)?value.length>(before?.length||0):Boolean(value)&&value!==before)return {block:true};
        return null;
      });
      if(mode==='ward')observeRuntime(bs,u,champions.state(u),'god-valley:heresy',['heresy'],(_,key,value,before)=>
        Number(value)>Number(before||0)&&godValley.blocked(activeCombat||bs,u,key)?{block:true}:null);
    },
    strength:u=>statLedger.ensure(u).base.hp+statLedger.ensure(u).base.atk*2,
    back(bs,line){
      const active=line.filter(isAlive);if(!active.length)return null;
      if(bs.mode!=='auto-chess')return active.at(-1);
      const player=line===bs.playerTeam,depth=u=>u.grid?(player?u.grid.y:7-u.grid.y):-1;
      return active.reduce((a,b)=>depth(b)>=depth(a)?b:a);
    },
    originalPassive:u=>{const c=SOURCE_CARDS.find(row=>row.id===cardIdOf(u));return c?.passive?.name&&!c.passive.uncopyable?c.id:null;},
    canClone:u=>!isGeneratedUnit(u)&&!champions.uncloneable(u)&&!champions.noExternalRevive(u),
    canRevive:u=>!isGeneratedUnit(u)&&!champions.noExternalRevive(u)&&!u.championPermanentDeath,
    generated:isGeneratedUnit,
    clone(bs,owner,victim,ratio){
      if(!canCreateCompanion(owner)||!companions.canSpawn(bs,owner,'doom_clone'))return null;
      const native=SOURCE_CARDS.find(c=>c.id===cardIdOf(victim))||victim.card;
      if(!native?.id)return null;
      const stats=statLedger.ensure(victim).base,hp=Math.max(1,Math.floor(stats.hp*ratio)),atk=Math.max(1,Math.floor(stats.atk*ratio));
      const card={...native,stats:{hp,atk}},name=native.name+' · Doom Echo';
      const copy={card,display:{name,hp,atk,image:card.image},hp,maxHp:hp,atk,level:victim.level||1,mutations:[],side:owner.side,isClone:true,isSummoned:true,isTemporaryAlly:true};
      if(!companions.admit(bs,owner,copy,'doom_clone',{noRelic:true}))return null;
      const line=teamOf(bs,owner),at=line.indexOf(owner);line.splice(at,0,copy);
      const indexKey=line===bs.playerTeam?'playerIndex':'enemyIndex';
      if((bs[indexKey]||0)>=at)bs[indexKey]++;
      ensureRuntime(copy);runOnEntry(bs,copy);champions.entry(bs,copy);expansion.entry(bs,copy);
      refreshUnitDisplay(copy);ensureCurrentIndices(bs);return copy;
    },
    reanimate(bs,owner,u,ratio){
      if(!companions.admitRevive(bs,owner,u,'doom_revive'))return false;
      const r=u.passiveState;
      for(const copy of [...(r?.grimoire?.copies||[])])expireYuukiCopy(bs,u,copy);
      const stats=statLedger.ensure(u).base,attacks=physicalAttackCount(u),turns=r?.ownTurnCount||0;
      u.godValleyReanimated=true;u.defeated=false;u.hp=u.maxHp=Math.max(1,Math.floor(stats.hp*ratio));u.atk=Math.max(1,Math.floor(stats.atk*ratio));
      u.passiveState=null;combatStats.reset(u);
      const next=ensureRuntime(u);next.effectivePassiveId='the-lich';next.effectiveAttackOffset=attacks;next.ownAttackCount=next.attackCount=attacks;next.ownTurnCount=turns;next.baseAtkAtBattleStart=u.atk;
      godValley.entry(bs,u);refreshUnitDisplay(u);ensureCurrentIndices(bs);return true;
    },
    copy(bs,u,id){const copy=addPassiveCopy(u,id);if(copy)activateCopy(bs,u,copy);return copy;},
    removeCopy:expireYuukiCopy,canFollow:u=>spooky.canFollow(u)&&!isUnitStunned(u),
    cutShield(bs,u,v,n){const r=ensureRuntime(v),before=r.shield;
      if(n>0&&before>0)absorbShieldDamage(v,n,bs,u);
      return Math.max(0,before-r.shield);
    },
    counter(bs,u,v,n){
      const r=damageUnit(bs,u,v,n,{gvCounter:true,isCounter:true,passiveAttack:true,elementApplied:true,dodgeChecked:true});
      if(r.killed){onKill(bs,u,v);onTeammateDeath(bs,v);}
      return r;
    }
  });
  function attackMisses(bs,u,options={}){return content.misses(bs,u,options)||spooky.misses(bs,u,options)||akatsuki.misses(bs,u,options);}
  const revivalReceipts=new WeakMap(),fatalReceipts=new WeakMap(),killReceipts=new WeakMap(),teamDeathReceipts=new WeakMap();
  function recordRevival(bs,u){const r=ensureRuntime(u);if(r.champion)r.champion.akatsukiPermanentHandled=false;r.akatsukiDeathHandled=false;revivalReceipts.set(u,(revivalReceipts.get(u)||0)+1);window.QuestSystem?.trackCombat('summon',bs,u);relic.survived(u,currentDamageMeta||{});}
  function recordFatal(bs,u,revived=false){fatalReceipts.set(u,(fatalReceipts.get(u)||0)+1);window.QuestSystem?.trackCombat('fatal',bs,u);if(!revived)relic.survived(u,currentDamageMeta||{});}
  const HERO_DEBUFFS=['stunTurns','freezeTurns','fearTurns','snailTurns','hindredTurns','hypnosisTurns','shibuyaHypnosis','sinsHypnosisTurns','sinsHypnosisOwner','tensuraHypnosis','deadlightsHypnosis','spookyFrogTurns','spookyStolenPassives','weakenAttackTurns','weakenAttackPct','noDodgeTurns','noDodgeAgainstUnit','incomingVulnerabilityTurns','incomingVulnerabilityPct','passiveSuppressionTurns','passiveSuppressedUntilDeath','passiveDisabled','timeDilationPending','akatsukiPoison','akatsukiVoodoo','akatsukiMiss','akatsukiHypnosis','akatsukiHealBlock','burn','bleed','poison','atkBonusPct','maxHpBonusPct','critChanceBonus','critDamageBonus'];
  const DEBUFF_ARRAYS=new Set(['burn','bleed','poison','akatsukiPoison','akatsukiVoodoo']);
  const SIGNED_BONUSES=new Set(['atkBonusPct','maxHpBonusPct','critChanceBonus','critDamageBonus']);
  const POSITIVE_STATUS=new Set(['invincibleTurns','immuneTurns','incomingImmuneTurns','hakariInvincible']);
  function cleanLastHero(bs,u){
    const r=ensureRuntime(u),paper=r.akatsukiPaper;akatsuki.cleanse(u,true);if(paper)r.akatsukiPaper=paper;
    for(const k of HERO_DEBUFFS){if(k==='spookyStolenPassives')r[k]={};else if(DEBUFF_ARRAYS.has(k))r[k]=[];else if(SIGNED_BONUSES.has(k))r[k]=Math.max(0,Number(r[k])||0);else r[k]=0;}
    const champion=champions.state(u);champion.heresy=0;
    observeRuntime(bs,u,champion,'last-hero-heresy',['heresy'],()=>content.debuffImmune(u)?{value:0}:null);
    combatStats.clearNegative(u,'atk');combatStats.clearNegative(u,'hp');
    // Copies and direct legacy writes still share this status record. Return
    // fresh empty collections so in-place pushes cannot persist a debuff.
    const empty=(k,value)=>DEBUFF_ARRAYS.has(k)?[]:k==='spookyStolenPassives'?{}:value;
    observeRuntime(bs,u,r,'last-hero',HERO_DEBUFFS,(_,k,value)=>content.debuffImmune(u)?{value:empty(k,SIGNED_BONUSES.has(k)?Math.max(0,Number(value)||0):0)}:null,(_,k,value)=>content.debuffImmune(u)?empty(k,value):value);
    refreshUnitDisplay(u);
  }
  function dispelCombatBuffs(bs,source,target){
    if(!isAlive(target)||teamOf(bs,source)===teamOf(bs,target)||content.debuffImmune(target)||!tensura.effectAllowed(bs,source,target))return false;
    // A dispel removes gained buffs, not the unit's base/equipment or team build.
    clearJackpot(bs,target,'was dispelled');godValley?.dispelled(bs,target);const retain=key=>/^(synergy|augment|chess|valley:aura):/.test(key);
    for(const stat of ['hp','atk'])combatStats.clear(target,stat,true,retain);
    const r=ensureRuntime(target);
    for(const k of ['atkBonusPct','maxHpBonusPct','critChanceBonus','critDamageBonus','postReviveDodgeBonus','damageReductionPct','damageReductionTurns','invincibleTurns','incomingImmuneTurns','immuneTurns','hakariInvincible','auraStacks','atkBoostTurns','raidHakiReduction','absorbedAttack','builderTowerAtk','nextAttackBonus','shield','waterShield','weatherShield','weatherShieldExpiresAt'])r[k]=Math.min(0,Number(r[k])||0);
    r.nextAttackMultiplier=Math.min(1,r.nextAttackMultiplier||1);r.nextAttackCritGuaranteed=false;r.nextAttackIsBuffed=false;r.jackpotBoost='';r.yunoShields=[];r.shieldKind='';r.fateBoon=null;
    r.grimoireShield=null;r.titanShieldCapacity=0;
    for(const k of ['displayAtkBonusPct','displayHpBonusPct','flatAtkBonusDisplay','temporaryStatsTurns','temporaryAtkBonusPct','temporaryMaxHpBonusPct','temporaryAtkDelta','temporaryMaxHpDelta','stormAtkDelta','stormTurns'])r[k]=0;
    r.hamonActive=false;r.buffStacks=0;r.activeTags=[];akatsuki.clearBuffs(target);content.dispel(target);refreshUnitDisplay(target);return true;
  }
  function attackOptions(value){return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}
  function stretchTarget(bs,source,target,options){
    if(!bs||!source||!isAlive(target)||options.stretchyChecked||options.dot||options.isCounter||options.championCounter||options.championRedirect||options.ballerRedirect||options.fateAbsorb||options.grimoireReflection||options.entenReflect||options.akatsukiReflect)return {target,options};
    const guard=content?.guard(bs,source,target);
    return {target:guard?.target||target,options:{...options,stretchyChecked:true,...(guard?{stretchyScale:guard.scale}:{})}};
  }
  function primarySkillHit(bs,source,target,amount,options={}){
    options=attackOptions(options);
    if(options.countedNativeAttack&&spooky.jasonReady(source)){
      if(!spooky.canFollow(source)||attackMisses(bs,source,options))return {hit:false,damage:0,killed:false,missed:true};
      const armed=spooky.jasonAttack(bs,source,target);
      if(armed){spooky.after(bs,source,target,armed,options);return armed;}
    }
    ({target,options}=stretchTarget(bs,source,target,attackOptions(options)));
    sins?.prepare(bs,source,target,options);
    baller?.attacking(bs,source,target,options);
    markAttackTarget(bs,source,target,options);if(attackMisses(bs,source,options))return{hit:false,damage:0,killed:false,missed:true};options={...options,specialAttack:options.specialAttack!==false,fearChecked:true};
    if(options.isFollowUp&&!spooky.canFollow(source))return {hit:false,damage:0,killed:false,skipped:true};
    if(!options.ignoreDodge&&Math.random()<getDodgeChance(target,source,bs,options)*potentialFactor(source,options.enemyDodgeMultiplier??1)){onDodge(bs,target,source,{incomingDamage:amount*(options.stretchyScale??1),meta:options});return {hit:false,damage:0,killed:false,dodged:true,target};}
    const stats=getCritStats(source),critical=!options.noCritical&&Math.random()<Math.min(1,stats.chance+potential(source,options.adventureCrit||0));
    if(options.adventureSword)ensureRuntime(source).lastCrit=critical;
    const result=champions.hit(bs,source,target,amount*(Number(options.damageMultiplier)||1)*(critical?stats.multiplier:1),{...options,passiveAttack:Boolean(options.passiveAttack),dodgeChecked:true,...(bs.mode==='ball-arena'?{ballCritical:critical}:{})});
    const blocked=result.raidBlocked||result.absorbed||result.invincible;
    const outcome={...result,target,hit:!blocked&&!result.dodged&&!result.reflected&&!result.skipped&&!result.immune&&!result.missed,critical};dragon.critical(bs,source,target,outcome,options);ragna.critical(bs,source,target,outcome);sins?.after(bs,source,target,outcome,options);return outcome;
  }
  function recordFollowUp(battle,source,meta={}){
    if(!source||meta.questFollowTracked||!(meta.isFollowUp||meta.fateSupport||meta.requiemSupport))return;
    meta.questFollowTracked=true;window.QuestSystem?.trackFollowUp(battle,source);
    if(journal?.active(battle))safeLog('[FOLLOW-UP] '+(source.display?.name||source.card?.name||'Unit')+' · '+journalSkill(source)+' launched a follow-up attack.','special',source,battle);
  }
  function recordCombatHit(source,meta={}){
    if(!source||meta.dot||meta.fateAbsorb||meta.championRedirect||meta.ballerRedirect)return;
    const r=ensureRuntime(source);r.successfulHits=(r.successfulHits||0)+1;
    if(meta.isFollowUp||meta.fateSupport||meta.requiemSupport)r.followUpHits=(r.followUpHits||0)+1;
  }
  function executeSpookyTarget(bs,source,target){
    if(!isAlive(target)||!sourcePassiveAllowed(target,source))return;
    const before=target.hp;if(onFatalityAttempt(bs,target,source,before)||champions.fatal(bs,target))return;
    target.hp=0;target.defeated=true;recordBattleDamage(bs,source,target,before);champions.death(bs,target,source);
    if(!isAlive(target)){onKill(bs,source,target);onTeammateDeath(bs,target);}refreshUnitDisplay(target);
  }

  // Multiplex hooks only for units that own copied passives. Each copy keeps
  // private counters/forms; HP, shields, debuffs and combat buffs stay shared.
  function multiplex(fn, index, combine='last') {
    return function(...args) {
      const unit=args[index], copies=unit?.passiveState?.grimoire?.copies;
      if (!copies?.length || passiveScopes.has(unit) || passiveSuppressed(unit)) return index===1&&unit?withLogActor(unit,fn,...args):fn(...args);
      const views=[null,...copies]; let result;
      for(const copy of views) {
        if(copy&&!liveCopies(unit).includes(copy))continue;
        const value=withPassive(unit,copy,()=>withLogActor(unit,fn,...args));
        if(combine==='some' && value) return value;
        if(combine==='product') result=(result??1)*(value??1);
        else if(combine==='max') result=Math.max(result||0,value||0);
        else if(combine==='crit') result=result?{chance:Math.max(result.chance,value.chance),multiplier:Math.max(result.multiplier,value.multiplier)}:value;
        else if(value!==undefined) result=value;
      }
      return result;
    };
  }
  function multiplexPhase(fn, actorIndex=-1) {
    return function(bs,...rest) {
      if(phaseUnit)return fn(bs,...rest);
      const units=allUnits(bs), result=fn(bs,...rest);
      for(const unit of units) for(const copy of [...(unit.passiveState?.grimoire?.copies||[])]) {
        if(passiveSuppressed(unit)||!liveCopies(unit).includes(copy))continue;
        const previous=phaseUnit,previousSource=statusSource;phaseUnit=unit;statusSource=unit;
        try { withPassive(unit,copy,()=>withLogActor(unit,()=>{const args=[...rest];if(actorIndex>=0)args[actorIndex]=rest[actorIndex]===unit?unit:null;fn(bs,...args);})); }
        finally {phaseUnit=previous;statusSource=previousSource;}
      }
      return result;
    };
  }

  function isTeamDefeated(team, includeReserves = false) {
    // Tower's queue includes every spawned fighter, including passive clones.
    // Retain the existing Arena rule for temporary allies outside Tower.
    return !aliveUnits(team).some(unit => includeReserves || !unit.isClone || Boolean(unit.reaganOwner || unit.shibuyaOwner));
  }

  function appendTeamUnit(team, unit) {
    if (!Array.isArray(team) || !unit) return;
    team.push(unit);
  }

  function refreshUnitDisplay(unit) {
    if (!unit) return;
    if (unit.isTowerEnemy) window.TowerSystem?.protectEnemyUnit?.(unit);
    unit.maxHp = Math.max(1, Number(unit.maxHp) || Number(unit.hp) || 1);
    unit.hp = Math.max(0, Number(unit.hp) || 0);
    unit.atk = Math.max(unit.sandboxAllowZeroAttack ? 0 : 1, Number(unit.atk) || 0);
    if (!unit.display || typeof unit.display !== 'object') unit.display = {};
    unit.display.hp = unit.maxHp;
    unit.display.atk = unit.atk;
    akatsuki?.restoreBurn(unit);
  }

  function applyMaxHpBonus(unit, percent, healToNewMax = true) {
    if (!unit) return 0;
    const pct = potential(logActor||statusSource||unit,Number(percent) || 0);
    if(pct<0&&content?.debuffImmune(unit))return 0;
    const bonus = statLedger.add(unit, 'hp', pct, healToNewMax && !isBleeding(unit));
    const runtime = ensureRuntime(unit);
    runtime.maxHpBonusPct += pct;
    runtime.displayHpBonusPct += pct;
    refreshUnitDisplay(unit);
    return bonus;
  }

  function applyRuntimeLevelGrowth(unit, factor) {
    if (!unit || !Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    const runtime = ensureRuntime(unit);
    combatStats.scale(unit, factor, !isBleeding(unit));
    for (const key of ['baseAtkAtBattleStart', 'temporaryAtkDelta', 'temporaryMaxHpDelta', 'stormAtkDelta']) {
      if (Number(runtime[key]) > 0) runtime[key] = Math.round(runtime[key] * factor);
    }
    if (runtime.champion?.formHp) runtime.champion.formHp *= factor;
    refreshUnitDisplay(unit);
  }

  function multiplyMaxHp(unit, factor, healToNewMax = true) {
    if (!unit) return 0;
    return applyMaxHpBonus(unit, Math.max(0.01, Number(factor) || 1) - 1, healToNewMax);
  }

  function isBleeding(unit) { return Array.isArray(ensureRuntime(unit)?.bleed) && ensureRuntime(unit).bleed.some(effect => Number(effect?.turns) > 0); }

  function heal(unit, amount, reason = '', state = null, source = null) {
    if (!unit || !isAlive(unit)) return 0;
    if(sins?.blocksExternal(unit)&&source!==unit)return 0;
    if(reason!=='Trait')amount=potential(source||logActor||statusSource||unit,Number(amount)||0);
    if(!tensura.allowGain(state||activeCombat,unit,amount,source))return 0;
    if(akatsuki.interceptHeal(state||activeCombat,unit,Math.max(0,Number(amount)||0)))return 0;
    if (isBleeding(unit)) {
      if (Number(amount) > 0) { safeLog(`[ANTI-HEAL] ${unit.display?.name || cardOf(unit)?.name || 'Unit'} cannot heal while BLEED is active${reason ? ` • ${reason}` : ''}.`, 'debuff', source || unit, state); host.showBattleFloatingText?.(unit, '🩸 HEAL BLOCKED', 'debuff'); }
      return 0;
    }
    const runtime = ensureRuntime(unit);
    const before = Math.max(0, Number(unit.hp) || 0);
    const external=source!==unit&&mourner.condition(unit)?.10:1;
    const context=state||activeCombat,sustain=context?.mode==='auto-chess'?(context.tactical?.sustainFactor??1):1;
    const delta = Math.max(0, Math.floor((Number(amount) || 0)*dragon.healFactor(context,unit)*external*sustain));
    if (delta <= 0) return 0;
    unit.hp = Math.min(Math.max(1, Number(unit.maxHp) || 1), before + delta);
    const gained = unit.hp - before;
    if((state||activeCombat)?.mode==='auto-chess'&&gained>0)(state||activeCombat).tactical?.onHeal?.(unit,gained,source);
    if(['auto-chess','ball-arena'].includes((state||activeCombat)?.mode)&&gained>0)host.onCombatHeal?.(state||activeCombat,source||unit,unit,gained);
    if (gained > 0) {
      if (state && before < (Number(unit.maxHp) || 1) * 0.60 && unit.hp >= (Number(unit.maxHp) || 1) * 0.60) {
        // Real support owner only. Previously any healed ally could impersonate
        // Homura and freeze a target repeatedly without Homura on the team.
        const homura = aliveUnits(teamOf(state, unit)).find(ally => getEffectivePassiveCardId(ally) === 'homura-akemi');
        if (homura && !ensureRuntime(homura).homuraFreezeUsed) {
          ensureRuntime(homura).homuraFreezeUsed = true;
          triggerId(state, 'homura-akemi', 'onHealThreshold', homura, { source, amount: gained, support: true, allowForeignOwner: true, sourceCardId: cardIdOf(source) });
        }
      }
      safeLog(`[PASSIVE] ${unit.display?.name || cardOf(unit)?.name || 'Unit'} healed ${gained.toLocaleString('en-US')} HP${reason ? ` • ${reason}` : ''}.`, 'passive', source || unit, state);
    }
    runtime.lastHp = unit.hp;
    return gained;
  }

  function applyAtkMultiplier(unit, multiplier, turns = 0, tag = '') {
    if (!unit) return;
    const safeMultiplier = potentialFactor(logActor||statusSource||unit,Math.max(0, Number(multiplier) || 1));
    const runtime = ensureRuntime(unit);
    runtime.atkBonusPct += Math.max(0, safeMultiplier - 1);
    runtime.displayAtkBonusPct += Math.max(0, safeMultiplier - 1);
    if (turns > 0) {
      runtime.atkBoostTurns = Math.max(runtime.atkBoostTurns, turns);
    }
    if (tag) {
      runtime.activeTags.push(tag);
      runtime.lastPassiveTrigger = tag;
    }
    refreshUnitDisplay(unit);
  }

  function applyPermanentAtkBonus(unit, pct, tag = '') {
    const safePct = potential(logActor||statusSource||unit,Number(pct)||0);
    if (!unit || safePct === 0) return;
    statLedger.add(unit, 'atk', safePct);
    const runtime = ensureRuntime(unit);
    runtime.displayAtkBonusPct += safePct;
    if (tag) runtime.activeTags.push(tag);
    if (tag) runtime.lastPassiveTrigger = tag;
    refreshUnitDisplay(unit);
  }

  function applyDamageReduction(unit, pct, turns = 0, tag = '') {
    const runtime = ensureRuntime(unit);
    runtime.damageReductionPct = Math.max(runtime.damageReductionPct, clamp(pct, 0, 0.99));
    runtime.damageReductionTurns = Math.max(runtime.damageReductionTurns, Math.max(0, Math.floor(Number(turns) || 0)));
    if (tag) runtime.activeTags.push(tag);
  }

  function setStatus(unit, key, turns, source = null) {
    if(!unit||godValley.blocked(activeCombat,unit,key))return false;
    if(source&&source!==unit&&activeCombat&&teamOf(activeCombat,source)!==teamOf(activeCombat,unit)&&!POSITIVE_STATUS.has(key)&&!sourcePassiveAllowed(unit,source)){
      if(journal?.active(activeCombat))safeLog('[PASSIVE] '+(unit.display?.name||unit.card?.name||'Target')+' resisted '+key.replace(/Turns$/,'')+' from '+(source.display?.name||source.card?.name||'Unit')+'.','passive',unit);
      return false;
    }
    if(mimicProtected(unit)&&(passiveLocks.has(key)||copyChanges.has(key)))return false;
    if(content?.debuffImmune(unit)&&!POSITIVE_STATUS.has(key)||content?.immune(unit)&&source||content?.status(activeCombat,unit,key))return false;
    if(bleach?.status(activeCombat,unit,key,source))return false;
    if(baller?.immune(unit,key)||sins?.immune(unit,key)||tensura.onStatusInflicted(unit,key))return false;
    if (!unit || ragna.immune(unit,key) || tower200.blocked(activeCombat,unit,key) || shibuya.immuneStatus(unit,key) || (source&&hasPassive(unit,'hanami')&&ensureRuntime(unit).shield>0) || mourner.status(activeCombat,unit,key)) return;
    const runtime = ensureRuntime(unit);
    if (key === 'stunTurns' && questSkills.isMadara(unit) && Math.random() < potentialRate(unit,.5)) { safeLog('[PASSIVE] Divine Steed resisted Stun.', 'dodge',unit); return; }
    const safeTurns = Math.max(1, Math.floor(Number(turns) || 0));
    if (safeTurns <= 0) return;
    const beforeTurns = Math.max(0, Number(runtime[key]) || 0);
    runtime[key] = Math.max(beforeTurns, safeTurns);
    if(safeTurns>=beforeTurns&&(key==='hypnosisTurns'||key==='fearTurns'))window.StatPotential?.rememberStatus(unit,key,source);
    requiem.afflicted(activeCombat,unit,key,source);
    tower200.statusApplied(activeCombat,unit,source);
    refreshUnitDisplay(unit);

    const labels = { stunTurns: 'STUN', freezeTurns: 'FREEZE', snailTurns: 'SNAIL', hypnosisTurns:'HYPNOSIS', hindredTurns:'HINDRED', fearTurns:'FEAR', invincibleTurns: 'INVINCIBLE', immuneTurns: 'IMMUNE' };
    const label = labels[key] || String(key).toUpperCase();
    const positive=POSITIVE_STATUS.has(key),tone=positive?'buff':'debuff';
    const sourceName = source?.display?.name || cardOf(source)?.name || 'Passive';
    if (runtime[key] > beforeTurns && labels[key]) {
      host.showBattleFloatingText?.(unit, `${label} ${runtime[key]}t${source ? ` • ${sourceName}` : ''}`, tone);
      safeLog(`[${positive?'BUFF':'Debuff'}] ${unit.display?.name || cardOf(unit)?.name || 'Target'} gained ${label} for ${runtime[key]} turns${source ? ` from ${sourceName}` : ''}.`, tone, source || unit);
    }
    if(journal?.active(activeCombat)&&runtime[key]>=safeTurns&&runtime[key]===beforeTurns&&labels[key])
      safeLog('[STATUS] '+(unit.display?.name||cardOf(unit)?.name||'Target')+' received '+label+' again ('+runtime[key]+' turns remaining)'+(source?' from '+sourceName:'')+'.','status',source||unit);
    return runtime[key]>=safeTurns;
  }

  function addDot(unit, kind, turns, damagePerTurn, source, options = {}) {
    if(!unit||godValley.blocked(activeCombat,unit,kind))return;
    if(source&&source!==unit&&activeCombat&&teamOf(activeCombat,source)!==teamOf(activeCombat,unit)&&!sourcePassiveAllowed(unit,source)){
      if(journal?.active(activeCombat))safeLog('[PASSIVE] '+(unit.display?.name||unit.card?.name||'Target')+' resisted '+String(kind).toUpperCase()+' from '+(source.display?.name||source.card?.name||'Unit')+'.','passive',unit);
      return;
    }
    if(content?.debuffImmune(unit)||source&&content?.immune(unit))return;
    if (!unit || tensura.onStatusInflicted(unit,kind,options.uncleansable) || tower200.blocked(activeCombat,unit,kind) || (source&&hasPassive(unit,'hanami')&&ensureRuntime(unit).shield>0) || (!options.uncleansable&&shibuya.dot(activeCombat,unit,kind,turns,damagePerTurn,source,options))) return;
    const runtime = ensureRuntime(unit);
    const list = Array.isArray(runtime[kind]) ? runtime[kind] : [];
    const safeTurns = Math.max(1, Math.floor(kind==='burn'?relic.burnTurns(source,Number(turns)||1):Number(turns)||1));
    const safeDamage = Math.max(0, Math.floor((options.autochessSynergy?Number(damagePerTurn)||0:potential(options.potentialOwner||source,Number(damagePerTurn)||0))+(kind==='bleed'?bleach.bleedBonus(activeCombat,source):0)));
    const incoming={turns:safeTurns,damage:safeDamage,source};
    if(bleach.status(activeCombat,unit,kind,source,{uncleansable:options.uncleansable,effects:[...list,incoming]}))return;
    const lease=passiveScopes.get(statusSource)?.copy?.yuukiLease;
    const effect={turns:safeTurns,damage:safeDamage,source:source||null,...(lease?{yuukiLease:lease}:{}),...(options.tensuraSuppression?{tensuraSuppression:true}:{}),...(options.adventureSword===2?{adventureSword:2}:{}),...(options.uncleansable?{uncleansable:true}:{})};
    list.push(effect);if(options.uncleansable)akatsuki.rememberBurn(unit,effect);
    runtime[kind] = list;
    tower200.statusApplied(activeCombat,unit,source);

    const sourceName = source?.display?.name || cardOf(source)?.name || 'Passive';
    const label = kind === 'bleed' ? 'BLEED' : kind === 'burn' ? 'BURN' : String(kind).toUpperCase();
    host.showBattleFloatingText?.(unit, `${kind === 'bleed' ? '🩸' : kind === 'burn' ? '🔥' : '☠'} ${label} ${safeTurns}t`, 'debuff');
    safeLog(`[Debuff] ${unit.display?.name || cardOf(unit)?.name || 'Target'} gained ${label} for ${safeTurns} turns from ${sourceName} (${safeDamage.toLocaleString('en-US')} raw damage per turn).`, 'debuff', source || unit);
    refreshUnitDisplay(unit);
  }

  function passiveImmuneToSource(target, source) {
    const targetRuntime = ensureRuntime(target);
    if(!tensura.effectAllowed(activeCombat,source,target))return true;
    if (content?.immune(target) || shibuya.immune(target,{passiveAttack:true}) || akatsuki.immune(target,{passiveAttack:true})) return true;
    if (hasPassive(target,'starter-secret')) return true;
    const targetHp = Math.max(0, Number(target?.hp) || 0);
    const targetMax = Math.max(1, Number(target?.maxHp) || 1);
    if (hasPassive(target,'erza') && targetHp < targetMax * 0.50) return true;
    return false;
  }

  function sourcePassiveAllowed(target, source) {
    if (!source || !target) return true;
    return !passiveImmuneToSource(target, source);
  }

  function getWeatherActive(name) {
    try {
      return Boolean(host.isWeatherActive?.(name));
    } catch {
      return false;
    }
  }

  function addActiveTag(unit, tag) {
    const runtime = ensureRuntime(unit);
    if (!runtime.activeTags.includes(tag)) runtime.activeTags.push(tag);
    runtime.lastPassiveTrigger = tag;
  }

  function removeActiveTag(unit, tag) {
    const runtime = ensureRuntime(unit);
    runtime.activeTags = runtime.activeTags.filter(item => item !== tag);
  }

  function triggerId(battleState, id, event, unit, context = {}) {
    const ids = [id, getEffectivePassiveCardId(unit)].filter(Boolean);
    for (const passiveId of [...new Set(ids)]) {
      try {
        return runPassiveEvent(passiveId, event, battleState, unit, context);
      } catch (error) {
        console.warn(`[PASSIVE] ${passiveId} ${event} failed safely:`, error);
      }
    }
    return undefined;
  }

  function getCritStats(attacker) {
    const runtime = ensureRuntime(attacker);
    let chance = (champions.id(attacker) === 'sunny' ? potentialRate(attacker,.33) : BASE_CRIT_CHANCE) + potential(attacker,Number(runtime.critChanceBonus)||0);
    let multiplier = BASE_CRIT_MULTIPLIER + potential(attacker,Number(runtime.critDamageBonus)||0);
    const contentCrit=content.crit(attacker);chance+=potential(attacker,contentCrit.chance);multiplier+=potential(attacker,contentCrit.damage);
    const relicCrit=relic.crit(attacker);if(activeCombat?.mode==='auto-chess')chance+=attacker.grid?.traits?.crit||0;chance+=relicCrit.chance;multiplier+=relicCrit.damage;
    const sinsCrit=sins.crit(activeCombat,attacker);chance+=potential(attacker,sinsCrit.chance);multiplier+=potential(attacker,sinsCrit.damage);
    const fateCrit=fate.crit(activeCombat,attacker),shibuyaCrit=shibuya.crit(attacker);chance+=fateCrit.chance+potential(attacker,shibuyaCrit.chance)+dragon.crit(activeCombat,attacker);multiplier+=fateCrit.multiplier+potential(attacker,shibuyaCrit.multiplier);
    chance += godValley.crit(activeCombat,attacker);
    if (runtime.nextAttackCritGuaranteed) chance = 1;
    if (runtime.kuugaForm === 'blue') chance += potential(attacker,.20);
    if (runtime.kuugaForm === 'green') multiplier += potential(attacker,.50);
    if (runtime.auraStacks > 0) multiplier += potential(attacker,runtime.auraStacks*.10);
    return {
      chance: clamp(chance, 0, 1),
      multiplier: Math.max(1, multiplier)
    };
  }

  function getDisplayDodgeChance(unit) {
    if (!unit) return 0;
    const runtime = ensureRuntime(unit);
    if(gomen.isGojo(unit))return runtime.noDodgeTurns>0||runtime.noDodgeAgainstUnit?0:potentialRate(unit,.88)*100;
    if (runtime.invincibleTurns > 0 || jackpotTurns(unit) > 0) return 100;
    let chance = 0;
    switch (getEffectivePassiveCardId(unit)) {
      case 'starter-rare': chance = 0.05; break;
      case 'buggy': chance = 0.33; break;
      case 'kakashi': chance = 0.22; break;
      case 'the-flash': chance = 0.60; break;
      case 'katakuri': chance = 0.07; break;
      case 'shanks': chance = 0.30; break;
      case 'light-admiral': chance = 0.20; break;
      case 'weather-tsukuyomi-eye': chance = 0.35; break;
      case 'diavolo': chance = 0.35; break;
      default: break;
    }
    chance = Math.max(chance, champions.dodgeChance(unit), raidSecrets.dodgeChance(unit), expansion.dodgeChance(unit), questSkills.isMadara(unit) ? .10 : 0, grimoire.dodgeChance(unit),yuno.dodgeChance(unit),fate.dodgeChance(unit),spooky.dodgeChance(unit),ragna.dodgeChance(unit),akatsuki.dodgeChance(unit));
    chance = Math.max(chance,bleach.dodge(unit),content.dodge(unit),godValley.dodge(unit));
    chance += content.dodgeBonus(unit)+enten.dodgeBonus(unit)+sins.dodge(unit);
    chance += Math.max(0, Number(runtime.postReviveDodgeBonus) || 0) + spooky.eventBonus(activeCombat,unit,'dodge');
    chance = potential(unit,chance)+(activeCombat?.mode==='auto-chess'?unit.grid?.traits?.dodge||0:0);
    if (getEffectivePassiveCardId(unit) === 'arlong') chance = Math.max(chance, potentialRate(unit,.24));
    chance += relic.dodge(unit,chance);
    if (runtime.noDodgeTurns > 0 || runtime.noDodgeAgainstUnit) chance = 0;
    return clamp(chance, 0, 0.99) * 100;
  }

  function getCombatStatusSummary(unit, battleState = activeCombat) {
    if (!unit) return { shield:0, shieldPct:0, effects:[] };
    const r=ensureRuntime(unit), effects=[];
    const maxHp=Math.max(1, Number(unit.maxHp)||1),currentHp=Math.max(0,Number(unit.hp)||0);
    const shield=Math.max(0,Number(r.shield)||0);
    const base=combatStats.ensure(unit).base,baseAtk=Math.max(1,base.atk),effectiveAtk=computeWeakenedAtk(unit);
    const atkMultiplierPct=(effectiveAtk/baseAtk-1)*100, hpBonusPct=combatStats.percent(unit,'hp')*100;
    const dodgePct=getDisplayDodgeChance(unit);
    const damageReductionPct=clamp(potential(unit,(Number(r.damageReductionPct)||0)+(Number(r.raidHakiReduction)||0)+spooky.reduction(battleState,unit)+requiem.reduction(battleState,unit)+reagan.reduction(unit)),0,.95)*100;
    const fmt=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:4});
    const time=n=>n>0?`${n} ${n===1?'turn':'turns'} remaining`:'';
    const push=(key,name,type,icon,tone,detail,turns,extra={})=>{
      effects.push({ key, name, type, icon, tone, detail, turns, label:name.toUpperCase()+(turns>0?' ('+turns+'t)':''),...extra });
    };
    for(const [key,name,icon,tone] of [['bleed','Bleed','◆','bleed'],['burn','Burn','♨','burn'],['black-flame','Black Flame','♨','black-flame'],['poison','Poison','☠','poison']]){
      const stackOf=(e,amount,source=e.source,nonlethal=false)=>({turns:e.turns,amount,source:source?.display?.name||source?.card?.name||'Unattributed',nonlethal});
      const effectKind=key==='black-flame'?'burn':key;
      const stacks=(r[effectKind]||[]).filter(e=>e?.turns>0&&(effectKind!=='burn'||Boolean(e.uncleansable)===(key==='black-flame'))).map(e=>stackOf(e,dotDamage(battleState,unit,effectKind,e)));
      if(key==='poison')for(const e of r.akatsukiPoison||[])if(e.turns>0)stacks.push(stackOf(e,akatsukiPoisonDamage(battleState,unit,e.damage),e.owner,true));
      if(!stacks.length)continue;
      const turns=stacks.reduce((max,row)=>Math.max(max,row.turns),0),total=stacks.reduce((n,row)=>n+row.amount,0);
      const groups=new Map();
      for(const row of stacks){const k=JSON.stringify(row),group=groups.get(k);if(group)group.count++;else groups.set(k,{...row,count:1});}
      const detail=(key==='bleed'?'Blocks all incoming healing from every source. ':key==='black-flame'?'Uncleansable Burn. ':'')+
        `${fmt(total)} damage per turn with all current stacks, before shields and redirects. Each stack expires separately.`;
      push(key,name,'Debuff',icon,tone,detail,turns,{
        label:`${name.toUpperCase()} x${stacks.length} (${turns}t)`, stacks:stacks.length,
        facts:[...groups.values()].map(row=>`${row.count>1?row.count+' × ':''}${fmt(row.amount)} damage per turn · ${time(row.turns)} · ${row.source}${row.nonlethal?' (nonlethal)':''}`)
      });
    }
    const timed=(key,name,icon,tone,turns,detail,type='Debuff')=>{
      if(turns>0)push(key,name,type,icon,tone,detail,turns);
    };
    timed('stun','Stun','✚','stun',r.stunTurns,hasPassive(unit,'jaw-titan')?'Jaw Titan can still attack, but deals 30% less damage.':'Prevents the fighter from acting on its turn.');
    timed('valley-ward','Celestial Ward','◈','buff',godValley.wardTurns(battleState,unit),'Prevents new harmful status effects. Existing effects keep their own timers.','Buff');
    timed('genkotsu-meteor','Genkotsu Meteor','☄','buff',godValley.entryTurns(battleState,unit),window.ArtifactSystem?.describe(unit.artifact)||'Entry ATK and Crit Chance boost.','Buff');
    timed('freeze','Freeze','❄','freeze',r.freezeTurns,'Prevents the fighter from acting on its turn.');
    timed('hindred','Hindred','⛓','hindred',r.hindredTurns,'Prevents follow-up attacks.');
    timed('fear','Fear','◉','fear',Math.max(r.fearTurns||0,r.deadlightsFearTurn!==undefined&&r.deadlightsFearTurn===battleState?.turnCount?1:0),'Gives eligible attacks a 15% chance to miss.');
    timed('snail','Snail','◒','debuff',r.snailTurns,'Prevents the fighter from acting while transformed.');
    timed('hypnosis','Hypnosis','◉','hypnosis',Math.max(r.hypnosisTurns||0,r.shibuyaHypnosis?.turns||0,r.sinsHypnosisTurns||0,r.deadlightsHypnosis?.turns||0,r.akatsukiHypnosis?.turns||0),'Attempts to redirect the attack to an eligible ally (80% chance).');
    timed('hypnosis-skip','Hypnosis · Skip','◉','hypnosis',r.tensuraHypnosis,'Skips the affected fighter’s attack.');
    timed('immune','Immune','✦','shield',r.immuneTurns,'Grants damage immunity while active.','Buff');
    timed('incoming-immune','Incoming Damage Immunity','✦','shield',r.incomingImmuneTurns,'Prevents incoming attack damage while active.','Buff');
    timed('invincible','Invincible','◆','invincible',Math.max(r.invincibleTurns||0,jackpotTurns(unit)),'Prevents normal attack damage while active. Existing damage-over-time effects are tracked separately.','Buff');
    timed('no-dodge','Dodge Disabled','⊘','debuff',r.noDodgeTurns,'Reduces Dodge Chance to 0%.');
    if(r.passiveSuppressedUntilDeath||r.passiveDisabled||r.passiveSuppressionTurns>0)push('passive-off','Passive Disabled','Debuff','⊘','debuff','Prevents the passive from activating. Basic attacks are still available.',r.passiveSuppressionTurns,{duration:r.passiveSuppressedUntilDeath?'Until defeated':undefined});
    if(r.weakenAttackTurns>0&&r.weakenAttackPct>0){
      const pct=clamp(r.weakenAttackPct,0,.95)*100;
      push('atk-down','ATK Down','Debuff','↘','debuff',`Reduces attack by ${fmt(pct)}%. Current effective ATK: ${fmt(effectiveAtk)}.`,r.weakenAttackTurns,{label:`ATK −${fmt(pct)}% (${r.weakenAttackTurns}t)`});
    }
    if(Math.abs(atkMultiplierPct)>.0001&&!(atkMultiplierPct<0&&r.weakenAttackTurns>0)){
      const up=atkMultiplierPct>0;
      push('effective-atk',up?'ATK Up':'ATK Down',up?'Buff':'Debuff',up?'↗':'↘',up?'buff':'debuff',
        `Current effective ATK: ${fmt(effectiveAtk)}. Starting ATK: ${fmt(baseAtk)}. This shows the combined effect of active modifiers.`,undefined,
        {label:`ATK ${up?'+':'−'}${fmt(Math.abs(atkMultiplierPct))}%`,duration:'While the modifiers are active'});
    }
    const hpChange=(maxHp/Math.max(1,base.hp)-1)*100;
    if(Math.abs(hpChange)>.0001){
      const up=hpChange>0;
      push('effective-hp',up?'Max HP Up':'Max HP Down',up?'Buff':'Debuff','♥',up?'buff':'debuff',
        `Current maximum HP: ${fmt(maxHp)}. Starting maximum HP: ${fmt(base.hp)}. This shows the combined effect of active modifiers.`,undefined,
        {label:`MAX HP ${up?'+':'−'}${fmt(Math.abs(hpChange))}%`,duration:'While the modifiers are active'});
    }
    if(r.akatsukiHealBlock>0)timed('heal-block','Healing Disabled','⊘','debuff',r.akatsukiHealBlock,'Blocks all incoming healing while active.');
    if(r.noDodgeAgainstUnit&&!r.noDodgeTurns)push('dodge-restricted','Dodge Restricted','Debuff','⊘','debuff','Dodge chance against the attacker that applied this effect is 0%.',undefined,{duration:'While active'});
    if(damageReductionPct>0)push('damage-reduction','Damage Reduction','Buff','⛨','guard',
      `Current listed damage reduction: ${fmt(damageReductionPct)}%. Situational reductions can still depend on the attacker.`,
      r.damageReductionTurns,{label:`${fmt(damageReductionPct)}% Damage Reduction`});
    const watch=relic.watchTurns(battleState,unit);
    if(watch>0)push('alien-watch','Alien Watch','Buff','◆','buff',`Raises current and maximum HP proportionally by ${fmt((unit.relic?.modeHp||0)*100)}%.`,watch);
    if(shield>0){
      const layers=(r.yunoShields||[]).filter(layer=>layer.amount>0);
      const layerFacts=layers.map(layer=>{
        const turns=Number.isFinite(layer.expiresAt)?Math.max(0,layer.expiresAt-(battleState?.turnCount||0)):0;
        return fmt(layer.amount)+' Shield · '+(Number.isFinite(layer.expiresAt)?(time(turns)||'Expires at the end of this turn'):'Until spent or removed');
      });
      if(r.weatherShield>0&&r.weatherShieldExpiresAt>0){
        const turns=Math.max(0,r.weatherShieldExpiresAt-(battleState?.turnCount||0));
        layerFacts.push(fmt(r.weatherShield)+' Weather Shield · '+(time(turns)||'Expires at the end of this turn'));
      }
      push('shield','Shield','Buff','⬡','shield',`Absorbs up to ${fmt(shield)} damage before HP is lost. Shield-piercing effects can bypass it.`,undefined,
        {label:`Shield ${fmt(shield)}`,duration:layerFacts.length?'Duration varies by layer':'Until spent or removed',facts:layerFacts});
    }
    if(unit.relic){
      const def=window.RelicSystem.DEFINITIONS.find(d=>d.kind===unit.relic.kind);
      push('relic',def?.name||'Relic','Buff','◆','buff',window.RelicSystem.describe(unit.relic).replace(/ Unbound[.]$/,''),undefined,
        {label:(def?.name||'Relic')+(unit.relic.unique?' · Unique':''),duration:'While equipped'});
    }
    if(unit.isVegito)push('potara','Potara Fusion','Buff','◆','buff','Goku SSJ3 and Vegeta SSJ2 are fused for this battle. Dodge grants +25% ATK on the next attack.',undefined,{duration:'For this battle'});
    return {atkMultiplierPct,hpBonusPct,hpPct:(currentHp/maxHp)*100,currentHp,maxHp,dodgePct,damageReductionPct,shield,shieldPct:Math.min(100,shield/maxHp*100),effects};
  }

  function getPassiveTooltipData(unit) {
    const runtime = ensureRuntime(unit);
    const passive = champions.describe(unit) || getPassive(unit);
    const copied = (unit?.passiveState?.grimoire?.copies || []).filter(copy=>!unit.passiveState?.spookyStolenPassives?.[copy.id]).map(copy => host.getCardById?.(copy.id)?.passive).filter(Boolean);
    return {
      name: [passive?.name || 'Passive', ...copied.map(p=>p.name)].join(' + '),
      description: [passive?.description || '', ...copied.map(p=>p.name+'\n'+p.description)].join('\n\n'),
      status: runtime.lastPassiveTrigger ? `Triggered: ${runtime.lastPassiveTrigger}` : 'Active'
    };
  }

  function getDodgeChance(target, attacker, battleState, options = {}) {
    if (!target || !attacker) return 0;
    const runtime = ensureRuntime(target);
    if(gomen.isGojo(target))return options.passiveAttack||runtime.noDodgeTurns>0||runtime.noDodgeAgainstUnit?0:potentialRate(target,.88);
    if (runtime.noDodgeAgainstUnit) return 0;
    // Quake Dispel can remove timed invulnerability on contact, while
    // natural Dodge still rolls normally. Do not convert the buff to a Dodge.
    if (options.gvSkill!=='dispel'&&(runtime.invincibleTurns > 0 || jackpotTurns(target,battleState) > 0)) return 1;
    if (options.passiveAttack && getEffectivePassiveCardId(target) === 'gojo-young') return clamp(spooky.eventBonus(battleState,target,'dodge'),0,.99);
    if (getEffectivePassiveCardId(target) === 'gojo-young') return clamp(potentialRate(target,.88)+spooky.eventBonus(battleState,target,'dodge'),0,.99);

    let chance = 0;
    switch (getEffectivePassiveCardId(target)) {
      case 'starter-rare': chance = 0.05; break;
      case 'buggy': chance = 0.33; break;
      case 'kakashi': chance = 0.22; break;
      case 'the-flash': chance = 0.60; break;
      case 'katakuri': chance = 0.07; break;
      case 'doppio': chance = 0; break;
      case 'shanks': chance = 0.30; break;
      case 'light-admiral': chance = 0.20; break;
      case 'weather-tsukuyomi-eye': chance = 0.35; break;
      case 'diavolo': chance = 0.35; break;
      default: break;
    }
    chance = Math.max(chance, champions.dodgeChance(target), raidSecrets.dodgeChance(target), expansion.dodgeChance(target), questSkills.isMadara(target) ? .10 : 0, grimoire.dodgeChance(target),yuno.dodgeChance(target),fate.dodgeChance(target),spooky.dodgeChance(target),ragna.dodgeChance(target),akatsuki.dodgeChance(target));
    chance = Math.max(chance,bleach.dodge(target),content.dodge(target),godValley.dodge(target));
    chance += content.dodgeBonus(target)+enten.dodgeBonus(target)+sins.dodge(target);
    chance += Math.max(0, Number(runtime.postReviveDodgeBonus) || 0) + spooky.eventBonus(battleState,target,'dodge');
    chance = potential(target,chance)+(battleState?.mode==='auto-chess'?target.grid?.traits?.dodge||0:0);
    if (getEffectivePassiveCardId(target) === 'arlong') chance = Math.max(chance, potentialRate(target,.24));
    chance += relic.dodge(target,chance);
    if (runtime.noDodgeTurns > 0) chance = 0;
    return clamp(chance, 0, 0.99);
  }

  function isUnitStunned(unit) {
    if(mourner.condition(unit))return ensureRuntime(unit).snailTurns>0;
    const runtime = ensureRuntime(unit);
    // Disabling a passive (Reigen's solo form) never disables basic attacks.
    return (runtime.stunTurns > 0&&!hasPassive(unit,'jaw-titan')) || runtime.freezeTurns > 0 || runtime.snailTurns > 0;
  }

  function akatsukiPoisonDamage(bs,unit,amount) {
    return content.debuffImmune(unit)?0:Math.max(0,Math.floor(amount*sins.dotFactor(bs)*(1-clamp(godValley.mitigation(unit),0,.95))));
  }

  function dotDamage(battleState, unit, kind, effect) {
    return content.debuffImmune(unit)||effect.source&&teamOf(battleState,effect.source)!==teamOf(battleState,unit)&&!sourcePassiveAllowed(unit,effect.source)||!tensura.effectAllowed(battleState,effect.source,unit)||tensura.passiveImmune(unit,{dot:true})?0:Math.max(0, Math.floor(elementDamage(effect?.source, unit, (Number(effect?.damage) || 0) * (battleState?.mode==='auto-chess'?1+(effect?.source?.grid?.traits?.dot||0):1) * (kind === "bleed" ? alucard.bleedMultiplier(battleState,effect?.source) : tower200.dotFactor(battleState,effect?.source,kind))) * yuno.offensive(effect?.source,unit) * yuno.defensive(effect?.source,unit)*ragna.dotFactor(unit,kind)*mourner.incoming(unit)*mourner.outgoing(effect?.source)*sins.dotFactor(battleState)*(1-potentialRate(unit,sins.reduction(unit)))*(1-clamp(godValley.mitigation(unit),0,.95))));
  }

  function tickStatusEffects(battleState, unit) {
    if (!unit || !isAlive(unit)) return { skipped: false };
    const runtime = ensureRuntime(unit);
    akatsuki.restoreBurn(unit);
    let skipped = false;
    const reasons=[];

    for (const kind of ['burn', 'bleed', 'poison']) {
      const list = Array.isArray(runtime[kind]) ? runtime[kind] : [];
      const remaining = [];
      for (const effect of list) {
        const dmg = dotDamage(battleState, unit, kind, effect);
        if (dmg > 0 && isAlive(unit)) {
          const before = unit.hp;
          let absorbed = absorbShieldDamage(unit, dmg, battleState, effect.source);
          absorbed=baller.redirect(battleState,effect.source,unit,absorbed,{dot:true});
          if(absorbed>=before&&bleach.forbidden(unit))unit.championPermanentDeath=true;
          const execute=tensura.execute(battleState,effect.source,unit,absorbed)||kind==='burn'&&effect.uncleansable&&absorbed>=before&&sins.blackExecute(battleState,effect.source);
          if(execute)unit.championPermanentDeath=true;
          if(!execute&&sins.protect(battleState,unit,effect.source,absorbed,{dot:true}))absorbed=0;
          const marcoPending = !execute&&!mimicProtected(unit)&&absorbed > 0 && before - absorbed < unit.maxHp * .10 && raidSecrets.canRescue(battleState, unit);
          const prevented = !execute&&!unit.godValleyReanimated&&!mimicProtected(unit)&&!marcoPending && absorbed >= before && (tensura.onFatalHit(battleState,unit)||sins.fatal(battleState,unit)||godValley.fatal(battleState,unit)||champions.fatal(battleState, unit,effect.source));
          const dummy=window.TrainingDummySystem?.isTarget(battleState,unit);
          if (!prevented&&!dummy) unit.hp = Math.max(marcoPending ? 1 : 0, unit.hp - absorbed);
          const actualDamage = dummy?window.TrainingDummySystem.hit(battleState,effect.source,unit,absorbed):Math.max(0, before - unit.hp);
          if(!dummy)recordBattleDamage(battleState, effect.source, unit, before,{dot:kind});
          if (marcoPending) raidSecrets.rescue(battleState, unit);
          if(kind==='bleed')tower200.bled(battleState,unit,actualDamage);
          baller.damaged(battleState,unit,effect.source,actualDamage);content.damaged(battleState,unit);
          questSkills.damaged(battleState, unit, actualDamage);
          runtime.lastDamageTaken = actualDamage;
          if(battleState.mode==='auto-chess')battleState.tactical?.onDamage?.(effect.source,unit,actualDamage,{dot:true},{damage:actualDamage});
          safeLog(`[STATUS] ${unit.display?.name || cardOf(unit)?.name || 'Unit'} takes ${actualDamage.toLocaleString('en-US')} ${kind==='burn'&&effect.uncleansable?'BLACK FLAME':kind.toUpperCase()} damage.`, 'status', effect.source || unit, battleState);
          if (unit.hp <= 0) {
            unit.defeated = true;
            champions.death(battleState, unit, effect.source);
            if(!isAlive(unit)){
              unit.hpBeforeDeath=before;
              if(effect.source&&effect.source!==unit&&teamOf(battleState,effect.source)!==teamOf(battleState,unit))onKill(battleState,effect.source,unit,{...effect,dot:kind,fatality:false});
              else tower200.killed(battleState,unit);
              onTeammateDeath(battleState,unit);
            }
            break;
          }
        }
        const turns = Math.max(0, Math.floor(Number(effect?.turns) || 0) - 1);
        if(effect.uncleansable)effect.turns=turns;
        if (turns > 0) remaining.push(effect.uncleansable?effect:{ ...effect, turns });
        else if (effect.championEndStun && isAlive(unit)) setStatus(unit, 'stunTurns', 1, effect.source);
      }
      runtime[kind] = remaining;
      if (!isAlive(unit)) break;
    }

    const jawStunned=hasPassive(unit,'jaw-titan')&&runtime.stunTurns>0&&runtime.freezeTurns<=0;
    titan.jawTurn(unit,jawStunned);
    if ((runtime.stunTurns > 0 && !hasPassive(unit,'jaw-titan')) || runtime.freezeTurns > 0) {
      skipped = true;
      if(runtime.stunTurns>0&&!hasPassive(unit,'jaw-titan'))reasons.push('Stun');
      if(runtime.freezeTurns>0)reasons.push('Freeze');
      runtime.stunTurns = Math.max(0, runtime.stunTurns - 1);
      runtime.freezeTurns = Math.max(0, runtime.freezeTurns - 1);
      safeLog(`[STATUS] ${unit.display?.name || cardOf(unit)?.name || 'Unit'} is unable to attack this turn.`, 'status',unit,battleState);
    }

    if(jawStunned)runtime.stunTurns--;
    if (runtime.snailTurns > 0) {
      // Standard turns consume the last transformation turn before attacking.
      // Capture that restriction first; live arenas retain their own clock.
      if(phases.standard(battleState)){
        if(!skipped)safeLog('[STATUS] '+(unit.display?.name||unit.card?.name||'Fighter')+' is unable to attack while transformed into a snail.','status',unit,battleState);
        skipped=true;reasons.push('Snail transformation');
      }
      runtime.snailTurns -= 1;
    }
    if (runtime.incomingImmuneTurns > 0) runtime.incomingImmuneTurns -= 1;
    if (runtime.noDodgeTurns > 0) runtime.noDodgeTurns -= 1;
    if (runtime.noDodgeTurns === 0) runtime.noDodgeAgainstUnit = false;
    if (runtime.invincibleTurns > 0) runtime.invincibleTurns -= 1;

    if (runtime.atkBoostTurns > 0) {
      runtime.atkBoostTurns -= 1;
    }
    if (runtime.damageReductionTurns > 0) {
      runtime.damageReductionTurns -= 1;
      if (runtime.damageReductionTurns <= 0) runtime.damageReductionPct = 0;
    }
    tickPrivateStats(battleState,unit,runtime);
    for(const copy of [...(unit.passiveState?.grimoire?.copies||[])])if(!copy.expired)withPassive(unit,copy,()=>tickPrivateStats(battleState,unit,copy.view));

    return { skipped, reasons };
  }

  function tickPrivateStats(battleState,unit,runtime){
    if (runtime.stormTurns > 0) {
      runtime.stormTurns -= 1;
      if (runtime.stormTurns <= 0) {
        combatStats.set(unit,'atk','storm-susano',0);
        runtime.stormAtkDelta = 0;
        runtime.displayAtkBonusPct = Math.max(0, Number(runtime.displayAtkBonusPct) || 0) - 0.60;
        refreshUnitDisplay(unit);
        safeLog(`[PASSIVE] ${unit.display?.name || 'Uchiha Sasuke'} Storm Susano boost expired.`, 'passive');
      }
    }
    if (runtime.temporaryStatsTurns > 0) {
      runtime.temporaryStatsTurns -= 1;
      if (runtime.temporaryStatsTurns <= 0 && (runtime.temporaryAtkBonusPct > 0 || runtime.temporaryMaxHpBonusPct > 0)) {
        if (runtime.temporaryAtkBonusPct > 0) {
          combatStats.set(unit,'atk','sweet-destruction',0);
        }
        if (runtime.temporaryMaxHpBonusPct > 0) {
          combatStats.set(unit,'hp','sweet-destruction',0);
          unit.hp = Math.min(unit.maxHp, Math.max(1, Number(unit.hp) || 1));
        }
        runtime.temporaryAtkDelta = 0;
        runtime.temporaryMaxHpDelta = 0;
        runtime.temporaryAtkBonusPct = 0;
        runtime.temporaryMaxHpBonusPct = 0;
        refreshUnitDisplay(unit);
        safeLog(`[PASSIVE] ${unit.display?.name || 'Android 21'} temporary stat boost expired.`, 'passive');
      }
    }

  }

  function healAllies(battleState, unit, pct) {
    for (const ally of alliesOf(battleState, unit, true)) {
      heal(ally, (Number(ally.maxHp) || 0) * pct, '', battleState, unit);
    }
  }

  function addShield(unit, amount, kind = 'shield', owner = logActor||statusSource||unit) {
    const runtime = ensureRuntime(unit);
    const sustain=activeCombat?.mode==='auto-chess'?(activeCombat.tactical?.sustainFactor??1)*(activeCombat.tactical?.shieldFactor?.(unit)??1):1;
    const value = Math.max(0, Math.floor(potential(owner,Number(amount)||0)*sustain));
    const previousShield=runtime.shield,layers=yuno.layerTotal(unit);
    shieldScaleBypass++;try{runtime.shield = layers + Math.max(0,runtime.shield-layers,value);}finally{shieldScaleBypass--;}
    runtime.shieldKind = kind;
    addActiveTag(unit, `${kind}-shield`);
    if(value>0){
      if(journal?.active(activeCombat)&&runtime.shield>previousShield)safeLog('[SHIELD] '+(unit.display?.name||unit.card?.name||'Unit')+' gained '+Math.round(runtime.shield-previousShield).toLocaleString('en-US')+' Shield ('+kind+').','shield',statusSource||unit,activeCombat);
      titan?.shieldGranted(unit,previousShield);akatsuki?.shieldGranted(unit);
    }
  }

  function absorbShieldDamage(unit, amount, battleState, source) {
    const runtime = ensureRuntime(unit);
    let remaining = Math.max(0, Number(amount) || 0);
    if (runtime.shield <= 0) return remaining;
    const beforeShield=runtime.shield,capacity=Math.max(runtime.titanShieldCapacity||0,runtime.shield);
    const blocked = Math.min(runtime.shield, remaining);
    yuno.consumeLayers(unit,blocked);
    runtime.shield -= blocked;
    if(runtime.shieldKind==='weather')runtime.weatherShield=Math.max(0,runtime.shield-yuno.layerTotal(unit));
    if(runtime.shieldKind==='water')runtime.waterShield=Math.max(0,runtime.shield-yuno.layerTotal(unit));
    remaining -= blocked;
    if(blocked>0){
      host.onCombatShieldImpact?.(battleState,source,unit,blocked,runtime.shield<=0);
      if(runtime.shield<=0)godValley.shieldBroken(battleState,source,unit,currentDamageMeta);
      if(journal?.active(battleState))safeLog('[SHIELD] '+(unit.display?.name||unit.card?.name||'Unit')+' absorbed '+Math.round(blocked).toLocaleString('en-US')+' damage'+(runtime.shield<=0?' · Shield broken.':' · '+Math.round(runtime.shield).toLocaleString('en-US')+' shield remaining.'),'shield',unit,battleState);
    }
    content.shieldHit(battleState,unit,source,beforeShield);
    if (runtime.shield <= 0) {
      const kind = runtime.shieldKind;
      runtime.shieldKind = '';
      removeActiveTag(unit, `${kind}-shield`);
      akatsuki.shieldBroken(unit);
      titan.shieldBroken(battleState,unit,source,capacity);
      grimoire.shieldBroken(battleState, unit, kind);
      if (kind === 'weather') {
        const sourceUnit = source;
        if (sourceUnit && sourcePassiveAllowed(unit, sourceUnit) && cardIdOf(unit) !== cardIdOf(sourceUnit)) {
          const ownerIsWeatherReport = getEffectivePassiveCardId(unit) === 'weather-report';
          if (ownerIsWeatherReport) {
            setStatus(sourceUnit, 'snailTurns', 2, unit);
            safeLog(`[PASSIVE] ${unit.display?.name || 'Weather Report'} transformed ${sourceUnit.display?.name || 'the attacker'} into a snail for 2 turns.`, 'passive');
          } else {
            setStatus(sourceUnit, 'stunTurns', 2, unit);
            safeLog(`[PASSIVE] Weather shield shattered and stunned ${sourceUnit.display?.name || 'the attacker'} for 2 turns.`, 'passive');
          }
        }
      }
    }
    // A shield consumes the whole hit; overflow never reaches HP.
    return 0;
  }

  function calculateBaseDamage(attacker) {
    const base = Math.max(1, Number(attacker?.atk) || Number(attacker?.display?.atk) || 1);
    const runtime = ensureRuntime(attacker);
    const attack = combatStats.value(attacker, 'atk', potential(attacker,Number(runtime.atkBonusPct)||0) + potential(attacker,content.attackBonus(activeCombat,attacker))+relic.dynamicAtk(activeCombat,attacker));
    return window.TowerSystem?.limitEnemyAttack?.(attacker, attack) ?? attack;
  }

  // Observe actual HP loss without changing damage, shields or passive hooks.
  function recordBattleDamage(battleState, source, target, previousHp, meta=currentDamageMeta||{}) {
    if (!battleState || !target) return;
    if(window.TrainingDummySystem?.isTarget(battleState,target)){window.TrainingDummySystem.observe(battleState,source,target,previousHp);return;}
    const damage = Math.max(0, Number(previousHp) - Math.max(0, Number(target.hp) || 0));
    if (!(damage > 0)) return;
    if(journal?.active(battleState)&&source&&!meta.dot&&skillHitMeta(meta)){
      const skill=meta.spookyPrimary?'Ki ki ma ma':journalSkill(source),kind=meta.isFollowUp||meta.fateSupport||meta.requiemSupport?'FOLLOW-UP':meta.isCounter||meta.championCounter||meta.raidCounter||meta.grimoireReflection||meta.entenReflect||meta.akatsukiReflect?'COUNTER':'SPECIAL';
      safeLog('['+kind+'] '+(source.display?.name||source.card?.name||'Unit')+' · '+skill+' dealt '+Math.round(damage).toLocaleString('en-US')+' damage to '+(target.display?.name||target.card?.name||'Target')+'.','special',source,battleState);
    }
    godValley.hurt(battleState,target,source,damage,meta);
    content?.damageDealt(battleState,source,target,damage);
    if(['auto-chess','ball-arena'].includes(battleState.mode))host.onCombatDamage?.(battleState,source,target,damage,meta);
    const side = battleState.playerTeam?.includes(source) ? 'player'
      : battleState.enemyTeam?.includes(source) ? 'enemy'
      : battleState.playerTeam?.includes(target) ? 'enemy'
      : battleState.enemyTeam?.includes(target) ? 'player' : null;
    if (!side) return;
    battleState.damageTotals ||= { player: 0, enemy: 0 };
    const limit = Number.MAX_VALUE / 1024;
    battleState.damageTotals[side] = Math.min(limit, Math.max(0, Number(battleState.damageTotals[side]) || 0) + damage);
  }

  function deferFatality(battleState, target) {
    return Boolean(godValley.shouldDefer(battleState,null,target,{})||ensureRuntime(target).invincibleTurns>0||jackpotTurns(target,battleState)>0||ensureRuntime(target).incomingImmuneTurns>0||hasPassive(target,'starter-secret')||hasPassive(target,'erza')&&target.hp<target.maxHp*.5||tensura?.IDS.some(id=>hasPassive(target,id))||hasPassive(battleState?.player,'rimuru-demon-lord')||hasPassive(battleState?.enemy,'rimuru-demon-lord')||tensura?.duel(battleState)||sins?.present(battleState)||baller?.present(battleState)||titan.hasLife(target)||akatsuki.hasLife(target)||akatsuki.paperReduction(target)>0||mourner.incoming(target)!==1||hasPassive(target,'pennywise')||shibuya.canProtect(battleState,target)||shibuya.immune(target,{passiveAttack:true})||spooky.reduction(battleState,target)||spooky.eventBonus(battleState,target,'dodge')||spooky.dodgeChance(target)||fate.guardian(battleState,target) || hasPassive(target,'medea') || fate.dodgeChance(target) || reagan.reduction(target) || yuno.canAbsorb(target) || grimoire.reflectors(battleState, target).length || ensureRuntime(target).shield > 0 || raidSecrets.canRescue(battleState, target) || questSkills.isMadara(target) || champions.guardianFor(battleState, target) || Number(ensureRuntime(target).raidHakiReduction) > 0||Number(ensureRuntime(target).damageReductionPct)>0);
  }

  function borrowFirstHumanPassive(bs,unit,source,meta,amount) {
    if(!bs||!source||mimicProtected(source)||source===unit||!(amount>0)||!meta.passiveAttack||meta.dot||!hasPassive(unit,'weather-heavenly-seraph'))return;
    const root=unit.passiveState,lease=root.firstHumanLease;
    if(lease?.copy||(lease?.readyAtOwn??lease?.readyAt??0)>phases.ownTurns(bs,unit))return;
    const key=getEffectivePassiveCardId(source);
    if(!key||key==='weather-heavenly-seraph')return;
    const copy=addPassiveCopy(unit,key);if(!copy)return;
    copy.firstHumanLease=copy;
    root.firstHumanLease={copy,expiresAtOwn:phases.ownTurns(bs,unit)+3,readyAtOwn:phases.ownTurns(bs,unit)+8};
    activateCopy(bs,unit,copy);
    safeLog('[PASSIVE] Ascension borrowed '+getPassiveName(source)+' for 3 turns.','passive');
  }
  function expireFirstHumanCopies(bs,phaseEnd=false){
    for(const unit of allUnits(bs)){
      const root=unit.passiveState,lease=root?.firstHumanLease;
      if(lease?.copy&&phases.own(bs,unit)&&(phases.ownTurns(bs,unit)>(lease.expiresAtOwn??lease.expiresAt)||phaseEnd&&phases.ownTurns(bs,unit)>=(lease.expiresAtOwn??lease.expiresAt))){
        expireYuukiCopy(bs,unit,lease.copy);
        lease.copy=null;refreshUnitDisplay(unit);
      }
    }
  }

  function damageUnit(battleState, attacker, target, amount, meta = {}) {
    if (!target || !isAlive(target)) return { damage: 0, killed: false, reflected: false };
    if(!tensura.effectAllowed(battleState,attacker,target))return {damage:0,killed:false,immune:true};
    if(attacker&&!meta.dot&&!meta.fateAbsorb&&!meta.championRedirect&&attackMisses(battleState,attacker,meta))return{damage:0,killed:false,missed:true};
    baller.attacking(battleState,attacker,target,meta);
    recordFollowUp(battleState,attacker,meta);
    borrowFirstHumanPassive(battleState,target,attacker,meta,amount);
    if(meta.passiveAttack&&attacker&&teamOf(battleState,attacker)!==teamOf(battleState,target)&&(hasPassive(target,'starter-secret')||hasPassive(target,'erza')&&target.hp<target.maxHp*.5)){
      if(journal?.active(battleState))safeLog('[PASSIVE] '+(target.display?.name||target.card?.name||'Target')+' · '+journalSkill(target)+' negated incoming passive damage.','passive',target,battleState);
      return {damage:0,killed:false,immune:true};
    }
    if(meta.passiveAttack&&content.immune(target)||tensura.passiveImmune(target,meta)||shibuya.immune(target,meta)||akatsuki.immune(target,meta))return {damage:0,killed:false,immune:true};
    if(!(gomen.isGojo(target)&&meta.passiveAttack)&&fate.passiveDodge(battleState,target,attacker,meta))return {damage:0,killed:false,dodged:true};
    if (amount > 0 && raidSecrets.block(battleState, attacker, target, meta)) return { damage: 0, killed: false, raidBlocked: true };
    if (!(gomen.isGojo(target)&&meta.passiveAttack) && !grimoire.dodgeChance(target) && !yuno.dodgeChance(target) && questSkills.passiveDodge(battleState, target, attacker, meta)) return { damage: 0, killed: false, dodged: true };
    if (grimoire.reflect(battleState, attacker, target, amount, meta)) return {damage:0,killed:false,reflected:true};
    if (meta.passiveAttack && !meta.dodgeChecked && (grimoire.dodgeChance(target)||yuno.dodgeChance(target)||fate.dodgeChance(target)||spooky.dodgeChance(target)||spooky.eventBonus(battleState,target,'dodge')||relic.hasDodge(target)||ragna.dodgeChance(target)||enten.dodgeBonus(target)||sins.dodge(target)||bleach.dodge(target)||content.dodge(target)||content.dodgeBonus(target)||godValley.dodge(target)||akatsuki.dodgeChance(target)||(battleState?.mode==='auto-chess'&&target.grid?.traits?.dodge)) && Math.random() < getDodgeChance(target,attacker,battleState,meta)) { onDodge(battleState,target,attacker,{incomingDamage:amount,meta}); return {damage:0,killed:false,dodged:true}; }
    const targetRuntime = ensureRuntime(target);
    content.attacked(battleState,target,attacker,meta);
    targetRuntime.lastAttacker=attacker;
    const fatalityDeferred = meta.stretchyScale||meta.adventureSword||meta.mournerUnreducedDamage>0 || hasPassive(attacker,'the-mourner') || mourner.incoming(target)!==1 || relic.attackMultiplier(attacker,meta)!==1 || godValley.shouldDefer(battleState,attacker,target,meta)||deferFatality(battleState, target) || yuno.offensive(attacker,target)!==1 || tower200.offensive(battleState,attacker,target)!==1;
    const source = attacker || null;
    godValley.dispelOnHit(battleState,source,target,meta);

    if (targetRuntime.invincibleTurns > 0 || jackpotTurns(target,battleState) > 0) {
      safeLog(`[PASSIVE] ${target.display?.name || 'Target'} is INVINCIBLE and takes no damage.`, 'passive');
      return { damage: 0, killed: false, reflected: false, invincible: true };
    }

    if (targetRuntime.incomingImmuneTurns > 0 && !meta.passiveBypass) {
      safeLog(`[PASSIVE] ${target.display?.name || 'Target'} is immune to incoming attacks this turn.`, 'passive');
      return { damage: 0, killed: false, reflected: false, immune: true };
    }

    if(sins.counter(battleState,attacker,target,amount,meta))return {damage:0,killed:!isAlive(target),reflected:true};
    akatsuki.incoming(battleState,attacker,target,meta);
    expansion.incoming(battleState, target, attacker);
    champions.incoming(battleState, target);
    if (!isAlive(target)) return { damage: 0, killed: true };
    amount=tensura.beforeDamageTaken(battleState,attacker,target,amount,meta);
    let remaining = meta.elementApplied ? Math.max(0, Number(amount) || 0) : elementDamage(source, target, amount);
    remaining=baller.transform(battleState,source,target,remaining,meta);
    remaining=sins.damageBonus(battleState,source,target,remaining,meta)*bleach.multiplier(source,target,meta);
    const contentReduction=potentialRate(target,content.reduction(target,source,meta));
    remaining*=1-contentReduction;
    if(journal?.active(battleState)&&contentReduction>0)safeLog('[PASSIVE] '+(target.display?.name||target.card?.name||'Target')+' · '+journalSkill(target)+' reduced incoming damage by '+Math.round(contentReduction*100)+'%.','passive',target,battleState);
    const relicFactor=meta.akatsukiRawDamage?1:relic.attackMultiplier(attacker,meta);remaining*=relicFactor;
    if(relicFactor!==1&&Math.abs(remaining-Math.round(remaining))<1e-8)remaining=Math.round(remaining);
    meta.entenBonusApplied=true;
    if(!meta.akatsukiRawDamage&&!meta.fateAbsorb&&!meta.entenReflect)remaining*=fate.damageAura(battleState,attacker);
    if (targetRuntime.incomingVulnerabilityTurns > 0) remaining *= 1 + targetRuntime.incomingVulnerabilityPct;
    if(!meta.akatsukiRawDamage)remaining*=mourner.outgoing(source)*mourner.incoming(target)*titan.outgoing(source);
    if(!meta.akatsukiRawDamage)remaining *= (meta.yunoDamageApplied?1:yuno.offensive(source,target)) * yuno.defensive(source,target) * (meta.entenReflect?1:tower200.offensive(battleState,source,target));
    const divine=godValley.damage(battleState,source,target,remaining,meta);
    remaining=divine.amount;
    const valleyBonus=remaining*divine.through;
    if(!isAlive(target))return {damage:0,killed:true};
    const shielded = !meta.ignoreShield && remaining > 0 && targetRuntime.shield > 0;
    if(remaining>0){mourner.hitTaken(battleState,target,meta);recordCombatHit(source,meta);gomen.incoming(battleState,source,target,meta);baller.incoming(battleState,target,source,meta);}
    let tacticalTrueShare=0;
    if(battleState?.mode==='auto-chess'&&meta.autochessTrueDamage>0&&!meta.dot){
      const part=meta.autochessTrueDamage,normal=remaining*(1-part),pure=remaining*part/Math.max(.01,elementMultiplier(source,target));
      remaining=normal+pure;tacticalTrueShare=remaining>0?pure/remaining:0;
    }
    const reduction = meta.ignoreReduction ? 0 : clamp(
      (battleState?.mode==='auto-chess'?target.grid?.traits?.reduction||0:0)+godValley.mitigation(target)+potential(target,sins.reduction(target))+baller.reduction(battleState,source,target,meta) + potential(target,titan.reduction(target) + shibuya.reduction(target) + spooky.reduction(battleState,target) + reagan.reduction(target) + requiem.reduction(battleState,target) + Number(targetRuntime.damageReductionPct) + (Number(targetRuntime.raidHakiReduction) || 0) + expansion.reduction(target))-akatsuki.paperReduction(target) +
      (hasPassive(target,'aquaman') && host.isWeatherActive?.('Raining') ? potential(target,.50) : 0),
      0,
      0.95
    )*(1-clamp(meta.ignoreReductionFraction))*(1-tacticalTrueShare);
    // Phần sát thương xuyên giảm sát thương vẫn cùng một đòn: khiên chặn cả đòn.
    const unreduced=Math.max(0,Number(meta.mournerUnreducedDamage)||0);
    if(unreduced)remaining=remaining*(1-reduction)+unreduced;
    const afterReduction=unreduced?remaining:remaining*(1-reduction);
    if(journal?.active(battleState)&&reduction>0&&remaining>0)safeLog('[PASSIVE] '+(target.display?.name||target.card?.name||'Target')+' mitigated '+Math.round(reduction*10000)/100+'% incoming damage.','passive',target,battleState);
    akatsuki.reflect(battleState,target,source,afterReduction,meta);
    enten.reflect(battleState,target,source,afterReduction,meta);
    if(!isAlive(target))return {damage:0,killed:true};
    if(yuno.absorb(battleState,source,target,afterReduction,meta))return {damage:0,killed:false,absorbed:true,reflected:false};
    if(!meta.ignoreShield){
      if(meta.shatterShield&&targetRuntime.shield>0){absorbShieldDamage(target,targetRuntime.shield,battleState,source);remaining=0;}
      else{const through=remaining*Math.max(0,Math.min(1,Number(meta.shieldPierceFraction)||0));remaining=through+absorbShieldDamage(target,remaining-through,battleState,source);}
    }
    remaining+=unreduced?valleyBonus*(1-reduction):valleyBonus;
    if(!unreduced)remaining *= (1 - reduction);
    sins.consumeHit(target,meta);
    if(!tensura.duel(battleState))remaining=baller.redirect(battleState,source,target,remaining,meta);
    if(!tensura.duel(battleState))remaining=fate.redirect(battleState,source,target,remaining,meta);
    const calamityProtected = !meta.championRedirect && Boolean(champions.guardianFor(battleState, target));
    if(!tensura.duel(battleState))remaining = champions.redirect(battleState, target, attacker, remaining, meta);

    targetRuntime.lastDamageTaken = remaining;
    targetRuntime.lastHitReceived = remaining;
    if(window.TrainingDummySystem?.isTarget(battleState,target)){const damage=window.TrainingDummySystem.hit(battleState,attacker,target,remaining);return{damage,killed:false,reflected:false,shielded};}

    const before = Math.max(0, Number(target.hp) || 0);
    if(remaining>=before&&remaining>0&&bleach.forbidden(target))target.championPermanentDeath=true;
    if(tensura.execute(battleState,source,target,remaining)){
      target.hp=0;target.defeated=true;recordBattleDamage(battleState,source,target,before);champions.death(battleState,target,source);return{damage:before,killed:!isAlive(target),executed:true};
    }
    if(!target.godValleyReanimated&&!mimicProtected(target)&&remaining>=before&&remaining>0&&tensura.onFatalHit(battleState,target))return{damage:0,killed:false,preventedFatality:true};
    if(!tensura.duel(battleState)&&sins.protect(battleState,target,source,remaining,meta))return {damage:0,killed:false,preventedFatality:true};
    if(!target.godValleyReanimated&&!mimicProtected(target)&&remaining>=before&&remaining>0&&sins.fatal(battleState,target))return {damage:0,killed:false,preventedFatality:true};
    if(!tensura.duel(battleState)&&dragon.protect(battleState,target,remaining,meta))return {damage:0,killed:false,preventedFatality:true};
    if(!tensura.duel(battleState)&&shibuya.protect(battleState,target,attacker,remaining,meta))return {damage:0,killed:false,preventedFatality:true,todoProtected:true};
    if(!target.godValleyReanimated&&!mimicProtected(target)&&remaining>=before&&remaining>0&&shibuya.fatal(battleState,target))return {damage:0,killed:false,preventedFatality:true};
    const marcoPending = !mimicProtected(target)&&!tensura.duel(battleState)&&remaining > 0 && before - Math.floor(remaining) < target.maxHp * .10 && raidSecrets.canRescue(battleState, target);
    // A protected ally's survival/clone triggers see only its own damage share.
    if (!marcoPending && (fatalityDeferred || calamityProtected || questSkills.isMadara(target) || Number(targetRuntime.raidHakiReduction) > 0) && remaining >= before && onFatalityAttempt(battleState, target, attacker, remaining, meta)) {
      recordBattleDamage(battleState, attacker, target, before);
      if(isAlive(target))godValley.landed(battleState,source,target,meta);
      return { damage: 0, killed: false, preventedFatality: true };
    }
    if (!marcoPending && remaining >= before && (!isBleeding(target)||hasPassive(target,requiem.SPR)) && champions.fatal(battleState, target)) {
      if(hasPassive(target,requiem.SPR)){recordBattleDamage(battleState,attacker,target,before);return{damage:Math.max(0,before-target.hp),killed:false,preventedFatality:true};}
      return { damage: 0, killed: false, preventedFatality: true };
    }
    target.hp = Math.max(marcoPending ? 1 : 0, before - Math.floor(remaining));
    recordBattleDamage(battleState, attacker, target, before);
    const damage = Math.max(0, before - target.hp);
    if(isAlive(target))godValley.landed(battleState,source,target,meta);
    const marcoRescued = marcoPending && raidSecrets.rescue(battleState, target);
    spooky.onHit(battleState,source,target,damage,meta);
    akatsuki.damaged(battleState,target,attacker,damage,meta);
    questSkills.damaged(battleState, target, damage);
    shibuya.damaged(battleState,target,damage);
    baller.damaged(battleState,target,source,damage);content.damaged(battleState,target);
    baller.afterDamage(battleState,source,target,damage,meta);
    let revived = false;
    if (target.hp <= 0) { target.defeated = true; revived = champions.death(battleState, target, attacker); }
    else raidSecrets.rescue(battleState, target);
    refreshUnitDisplay(target);

    return {
      damage: revived || marcoRescued || questSkills.ids.has(getEffectivePassiveCardId(target)) ? damage : Math.max(0, before - target.hp),
      shielded, marcoRescued,
      killed: !isAlive(target),
      reflected: false
    };
  }

  function shouldReflectPassiveAttack(target, attacker, options = {}) {
    if (!target || !attacker || !options.passiveAttack) return false;
    if (passiveImmuneToSource(target, attacker)) return false;
    return Math.random() < potentialRate(target,0.50) && hasPassive(target,'asta');
  }

  function selectStrongestEnemy(battleState, unit) {
    return enemiesOf(battleState, unit)
      .slice()
      .sort((a, b) => (Number(b?.atk) || 0) - (Number(a?.atk) || 0))[0] || null;
  }

  function selectWeakestEnemyByAtk(battleState, unit) {
    return enemiesOf(battleState, unit)
      .slice()
      .sort((a, b) => (Number(a?.atk) || 0) - (Number(b?.atk) || 0))[0] || null;
  }

  function markAttackTag(unit, tag) {
    const runtime = ensureRuntime(unit);
    addActiveTag(unit, tag);
    runtime.lastActionLabel = tag;
  }

  function replaceIdentity(bs,u,id,enter=true){
    if(!id||id===AMAZING||id===getEffectivePassiveCardId(u)||SOURCE_CARDS.find(c=>c.id===id)?.passive?.uncopyable)return false;
    const scoped=passiveScopes.get(u)?.copy,r=u.passiveState;
    if(scoped){const copy=addPassiveCopy(u,id);if(copy&&enter)activateCopy(bs,u,copy);return !!copy;}
    if(nativeEntryHistory.get(u)?.has(id)&&['reigen','kr-decade'].includes(id))return false;
    r.stolenPassiveId=id;r.effectivePassiveId=id;r.effectiveAttackOffset=physicalAttackCount(u);r.effectiveTurnOffset=phases.ownTurns(bs,u);
    if(enter){const previous=passiveScopes.get(u);passiveScopes.delete(u);try{runOnEntry(bs,u);champions.entry(bs,u);expansion.entry(bs,u);}finally{if(previous)passiveScopes.set(u,previous);}}
    return true;
  }

  function runOnEntry(battleState, unit) {
    if(battleState.mode==='ball-arena'&&!ballEntered.get(battleState)?.has(unit))return;
    if(tensura.inactive(battleState,unit))return;
    const copy=passiveScopes.get(unit)?.copy,id=getEffectivePassiveCardId(unit);if(!id)return;
    if(copy){if(copy.entryInitialized)return;copy.entryInitialized=true;}else{let entered=nativeEntryHistory.get(unit);if(!entered){entered=new Set();nativeEntryHistory.set(unit,entered);}if(entered.has(id))return;entered.add(id);}
    const runtime = ensureRuntime(unit);
    godValley.entry(battleState,unit);
    const team = teamOf(battleState, unit);
    const enemyTeam = enemyTeamOf(battleState, unit);
    const aliveTeammates = aliveUnits(team);
    const enemies = aliveUnits(enemyTeam);

    switch (id) {
      case 'tanjiro':
        if (sourcePassiveAllowed(unit, unit)) {
          applyMaxHpBonus(unit, 0.25);
          safeLog(`[PASSIVE] ${unit.display?.name || 'Tanjiro'} gained +25% HP at battle start.`, 'passive');
        }
        break;
      case 'six-seven': {
        const target = (battleState.mode==='ball-arena'&&isAlive(battleState.ballImpactTarget)?battleState.ballImpactTarget:firstLiving(enemyTeam, 0));
        if (target && sourcePassiveAllowed(target, unit)) {
          setStatus(target, 'stunTurns', 3, unit);
          safeLog(`[PASSIVE] ${unit.display?.name || 'Six Seven'} stunned the enemy for 3 turns on entry.`, 'passive');
        }
        break;
      }
      case 'the-trapper': {
        const target = (battleState.mode==='ball-arena'&&isAlive(battleState.ballImpactTarget)?battleState.ballImpactTarget:firstLiving(enemyTeam, 0));
        if (target && Math.random() < potentialRate(unit,0.50) && sourcePassiveAllowed(target, unit)) {
          const result = damageUnit(battleState, unit, target, calculateBaseDamage(unit) * 5, { specialAttack: true, passiveBypass: true, passiveAttack: true });
          safeLog(`[PASSIVE] ${unit.display?.name || 'The Trapper'} sprung a x5 ATK trap${result.killed ? ' and defeated the target' : ''}.`, 'passive');
        }
        break;
      }
      case 'erwin':
        if (battleState.playerTeam?.includes(unit) || battleState.enemyTeam?.includes(unit)) {
          const index = team.indexOf(unit);
          if (index === 0 && !runtime.capitanBuffApplied) {
            for (const ally of aliveTeammates) applyPermanentAtkBonus(ally, 1.00, 'CAPTAIN +100% ATK');
            runtime.capitanBuffApplied = true;
            safeLog(`[PASSIVE] ${unit.display?.name || 'Erwin'} buffed all teammates +100% ATK.`, 'passive');
          }
        }
        break;
      case 'reigen': {
        const others = aliveTeammates.filter(ally => ally !== unit && !mimicProtected(ally));
        if (!others.length) {
          applyPermanentAtkBonus(unit, 2.00, 'SCAM +200% ATK');
          applyMaxHpBonus(unit, 1.00);
          runtime.passiveDisabled = true;
          safeLog(`[PASSIVE] ${unit.display?.name || 'Reigen'} is last alive: +200% ATK, +100% HP, passive disabled.`, 'passive');
        } else {
          const chosen = others[Math.floor(Math.random() * others.length)];
          const picked=stealablePassiveIds(chosen)[0];if(picked){safeLog(`[PASSIVE] ${unit.display?.name || 'Reigen'} copied ${getPassiveName(chosen)}.`, 'passive');replaceIdentity(battleState,unit,picked);return;}
        }
        break;
      }
      case 'frieza': {
        if(changeEnemyTeamOrder(battleState,unit,targets=>targets.sort((a,b)=>(Number(a.atk)||0)-(Number(b.atk)||0)),'Frieza')){
          safeLog(`[PASSIVE] ${unit.display?.name || 'Frieza'} sorted the opponent by ATK and faces the weakest first.`, 'passive');
        }
        break;
      }
      case 'kr-decade': {
        const target = (battleState.mode==='ball-arena'&&isAlive(battleState.ballImpactTarget)?battleState.ballImpactTarget:firstLiving(enemyTeam, 0));
        if (target?.card?.id && !mimicProtected(target)) {
          const picked=stealablePassiveIds(target)[0];if(picked){safeLog(`[PASSIVE] ${unit.display?.name || 'Kamen Rider Decade'} shape-shifted into ${getPassiveName(target)} while keeping own stats.`, 'passive');replaceIdentity(battleState,unit,picked);return;}
        }
        break;
      }
      case 'wish':
        for (const ally of aliveTeammates) {
          multiplyMaxHp(ally, 2.50, true);
        }
        safeLog(`[PASSIVE] ${unit.display?.name || 'Wish'} boosted all allies' maximum HP by 150%.`, 'passive');
        break;
      case 'weather-eclipse-harvester': {
        const sacrifices = aliveTeammates.filter(ally => ally !== unit).length;
        if (sacrifices > 0) {
          for (const ally of aliveTeammates) {
            if (ally === unit) continue;
            ally.hp = 0;
            ally.defeated = true;
            refreshUnitDisplay(ally);
          }
          const baseAtk = Math.max(1, Number(runtime.baseAtkAtBattleStart) || Number(unit.atk) || 1);
          const bonusPct = sacrifices;
          const bonusAtk = Math.max(0, Math.round(baseAtk * bonusPct));
          combatStats.set(unit,'atk','eclipse-sacrifice',bonusPct);
          runtime.displayAtkBonusPct = Math.max(runtime.displayAtkBonusPct, bonusPct);
          runtime.activeTags.push(`ECLIPSED +${sacrifices * 100}% ATK (+${bonusAtk.toLocaleString('en-US')})`);
          refreshUnitDisplay(unit);
          safeLog(`[PASSIVE] ${unit.display?.name || 'Griffith'} [ECLIPSED] triggered: Sacrificed ${sacrifices} allies -> +${sacrifices * 100}% ATK (+${bonusAtk.toLocaleString('en-US')} ATK).`, 'passive');
        }
        break;
      }
      case 'noelle-silva': {
        let kills = 0;
        for (const target of spatialTargets(battleState,unit,activeDefender(battleState,unit),'blast',{label:'Entry Blast',fullTeam:battleState.mode==='ball-arena'},enemies.slice())) {
          if (!sourcePassiveAllowed(target, unit)) continue;
          const result = damageUnit(battleState, unit, target, calculateBaseDamage(unit), { specialAttack: true, passiveAttack: true, passiveBypass: true });
          if (result.killed) kills += 1;
        }
        if (kills > 0) {
          runtime.waterShield = Math.max(runtime.waterShield, Math.max(1, Number(unit.maxHp) || 1));
          addShield(unit, runtime.waterShield, 'water');
        }
        safeLog(`[PASSIVE] ${unit.display?.name || 'Noelle Silva'} summoned a tsunami for ${Math.round(calculateBaseDamage(unit)).toLocaleString('en-US')} damage.`, 'passive');
        break;
      }
      case 'kaguya':
        runtime.domainTurns = 3;
        addActiveTag(unit, 'dimensional-domain');
        battleState.passiveDomain = { owner: unit, turns: 3, skipAttacksRemaining: 2,
          ...(battleState.mode==='ball-arena'?{skipAttacksRemaining:0,ballLockUntil:(battleState.spatial?.time||0)+(window.SpatialCombat?.TURN_SECONDS||1.35),lastTick:battleState.turnCount}:{} ) };
        safeLog(`[PASSIVE] ${unit.display?.name || 'Kaguya'} created a 3-turn dimensional domain.`, 'passive');
        break;
      case 'hakari-jackpot':
        startJackpot(battleState,unit);
        break;
      case 'weather-heavenly-seraph':
        // Ascension is triggered by incoming passive attacks, not battle entry.
        break;
      case 'starter-secret':
        addActiveTag(unit, 'OMNISCIENCE');
        break;
      default:
        break;
    }

    // Entry-time state defaults.
    if (cardIdOf(unit) === 'the-flash') runtime.dodgeStreak = 0;
    if (cardIdOf(unit) === 'subaru') runtime.repeatReviveCount = 0;
    if (cardIdOf(unit) === 'yuta-okkotsu') runtime.firstFatalityUsed = false;
    expansion.entry(battleState,unit);
    questSkills.entry(battleState,unit);
    grimoire.entry(battleState,unit);
    yuno.entry(battleState,unit);
    fate.entry(battleState,unit);
    tower200.entry(battleState,unit);
    dragon.entry(battleState,unit);
    spooky.entry(battleState,unit);
    gomen.entry(battleState,unit);
    shibuya.entry(battleState,unit);
    content.entry(battleState,unit);
    akatsuki.entry(battleState,unit);titan.entry(battleState,unit);sins.entry(battleState,unit);tensura.onEntry(battleState,unit);bleach.entry(battleState,unit);
  }

  function beforeAttack(battleState, attacker, target, options = {}) {
    const cardState = ensureCardState(attacker);
    if (!attacker || !target || !isAlive(attacker)) return;
    const runtime = cardState;
    runtime.lastTurnAttacked = true;

    const attackCount = getCardAttackCount(attacker);
    const id = getEffectivePassiveCardId(attacker);
    const hpRatio = (Number(attacker.hp) || 0) / Math.max(1, Number(attacker.maxHp) || 1);

    // Low-health conditional boosts belong strictly to this attacker. The
    // runtime ATK bonus is reset when the unit is no longer below 25% HP.
    if (id === 'vegeta' || id === 'polnareff') {
      const active = hpRatio < 0.25;
      const before=runtime.lowHpBonus||0;runtime.lowHpBonus=active?1:0;
      combatStats.set(attacker,'atk','low-hp:'+id,runtime.lowHpBonus);
      runtime.displayAtkBonusPct += runtime.lowHpBonus-before;
      if (active && !runtime.thresholdBuffAnnounced) {
        runtime.thresholdBuffAnnounced = true;
        safeLog(`[Self-Passive] ${attacker.display?.name || 'Unit'} activated +100% ATK because this unit's HP fell below 25%.`, 'passive');
        host.showBattleFloatingText?.(attacker, '+100% ATK • LOW HP', 'buff');
      }
      if (!active) runtime.thresholdBuffAnnounced = false;
    }

    if (id === 'jonathan-joestar' && attackCount === 9 && !runtime.hamonActive) {
      runtime.hamonActive = true;watch.change(attacker,false,true);
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Jonathan Joestar'} activated HAMONNN: +900% ATK for the rest of the match.`, 'passive');
    }

    if (id === 'kr-kuuga' && phases.once(battleState, attacker, 'kuuga-form', options)) {
      runtime.kuugaOwnAttacks = (runtime.kuugaOwnAttacks || 0) + 1;
      if (runtime.kuugaOwnAttacks % 3 === 0) {
        const previousForm=runtime.kuugaForm;
        const previous = previousForm === 'purple' ? .30 : 0;
        runtime.formCycle = (runtime.formCycle % 3) + 1;
        runtime.kuugaForm = ['blue', 'green', 'purple'][runtime.formCycle - 1];
        const bonus = runtime.kuugaForm === 'purple' ? .30 : 0;
        combatStats.set(attacker, 'hp', 'kuuga-purple', bonus, bonus > previous && !isBleeding(attacker));
        runtime.displayHpBonusPct += bonus - previous;
        refreshUnitDisplay(attacker);
        watch.change(attacker,previousForm,runtime.kuugaForm);
        addActiveTag(attacker, `KUUGA ${runtime.kuugaForm.toUpperCase()}`);
        safeLog(`[PASSIVE] ${attacker.display?.name || 'Kamen Rider Kuuga'} changed form: ${runtime.kuugaForm.toUpperCase()}.`, 'passive');
      }
    }

    if (id === 'giyu-tomioka' && attackCount === 5) {
      setStatus(target, 'stunTurns', 1, attacker);
      runtime.incomingImmuneTurns = Math.max(runtime.incomingImmuneTurns, 3);
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Giyu Tomioka'} stunned the enemy and became immune to incoming attacks for 3 turns.`, 'passive');
    }

    // Basic attack-count passives.
    if (id === 'starter-common') {
      const previous=runtime.firstStrikeBonus||0;runtime.firstStrikeBonus=Math.min(1,previous+watch.gain(attacker,.10));
      combatStats.set(attacker,'atk','first-strike',runtime.firstStrikeBonus);
      runtime.displayAtkBonusPct += runtime.firstStrikeBonus-previous;
      addActiveTag(attacker, `FIRST STRIKE ${Math.round(runtime.firstStrikeBonus * 100)}%`);
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Naruto Kid'} [First Strike] gained +10% ATK (current stack ${Math.round(runtime.firstStrikeBonus * 100)}%).`, 'passive');
    }

    if (id === 'sasuke-kid' && attackCount === 3) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 2.5);
    }

    if (id === 'gon-kid' && attackCount === 1 && Math.random() < potentialRate(attacker,0.33)) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 2);
    }

    if (id === 'starter-epic' && attackCount % 2 === 0) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 1.50);
    }

    if (id === 'hakari' && attackCount === 7 && Math.random() < potentialRate(attacker,0.07)) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 77);
      markAttackTag(attacker, 'LUCKY TRAIN x77');
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Hakari'} triggered Lucky Train on attack #7 -> 7% chance for 7700% total damage.`, 'passive');
    }

    if (id === 'saber' && attackCount === 8) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 8);
      markAttackTag(attacker, 'EXCALIBUR 8TH STRIKE');
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Saber'} [EXCALIBUR!!!] triggered on 8th personal attack -> 800% total strike damage.`, 'passive');
    }

    if (id === 'kaneki-ghoul' && attackCount % 3 === 0 && sourcePassiveAllowed(target, attacker)) {
      const blood = Math.max(0, Math.floor((Number(target.hp) || 0) * 0.25));
      if (blood > 0) {
        heal(attacker, blood, 'GHOUL 25% enemy current HP', battleState, attacker);
        safeLog(`[PASSIVE] ${attacker.display?.name || 'Kaneki'} drained ${blood.toLocaleString('en-US')} HP from the target.`, 'passive');
      }
    }

    if (id === 'yuji-itadori' && Math.random() < potentialRate(attacker,0.33)) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 3);
    }

    if (id === 'viltrumite' && attackCount % 3 === 0 && Math.random() < potentialRate(attacker,0.33)) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 3.22);
    }

    if (id === 'whitebeard' && attackCount === 4) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 3);
    }

    if (id === 'whitebeard' && attackCount === 4) {
      runtime.quakeHermit = true;
    }

    if (id === 'grimmjaw' && attackCount === 5) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 2);
    }

    if (id === 'cid-shadow' && attackCount % 10 === 0) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 100);
    }

    if (id === 'adult-gon') {
      const chance = hpRatio < 0.10 ? 0.50 : 0.25;
      if (Math.random() < potentialRate(attacker,chance)) {
        runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, hpRatio < 0.10 ? 6 : 4);
      }
    }

    if (id === 'garp' && attackCount === 3) {
      setStatus(target, 'stunTurns', 2, attacker);
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Garp'} triggered Fist of Love on attack #3 -> STUN 2 turns.`, 'passive');
    }

    if (id === 'gohan') {
      const strongest = selectStrongestEnemy(battleState, attacker);
      if (strongest) {
        runtime.overrideTarget = strongest;
        runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 2);
        safeLog(`[PASSIVE] ${attacker.display?.name || 'Gohan'} [MASENKO] locked the strongest enemy and deals 200% ATK (${Math.round((Number(attacker.atk) || 0) * 2).toLocaleString('en-US')} base damage before mitigation).`, 'passive');
      }
    }

    if (id === 'toshiro' && runtime.toshiroBuff && Math.random() < potentialRate(attacker,0.50) && sourcePassiveAllowed(target, attacker)) {
      setStatus(target, 'stunTurns', 1, attacker);
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Toshiro'} [Absolute Zero] triggered: 50% stun chance succeeded -> 1 turn STUN.`, 'passive');
    }

    if (id === 'starter-legendary' && attackCount % 5 === 0 && battleState.mode!=='ball-arena') {
      addDot(target, 'burn', 10, Math.max(1, Math.floor(getBaseAtk(attacker) * 0.10)), attacker);
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Son Goku'} applied Kamehameha damage for 10 turns.`, 'passive');
    }

    if (id === 'jotaro-kujo' || id === 'denji' || id === 'kamen-rider-kabuto' || id === 'uchiha-sasuke') {
      // Follow-up chance is handled in applyHitEffects.
    }

    if (id === 'guts' && !runtime.berserker && Math.random() < potentialRate(attacker,0.33)) {
      runtime.berserker = true;watch.change(attacker,false,true);
      addActiveTag(attacker, 'BERSERKER');
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Guts'} entered Berserker mode.`, 'passive');
    }

    if (id === 'asta-demon' && phases.once(battleState, attacker, 'asta-mode', options)) {
      const turnKey = battleState.mode==='ball-arena'?getCardAttackCount(attacker):Number(battleState?.turnCount ?? battleState?.turnCounter) || 0;
      if (runtime.magicModeTurn !== turnKey) {
        runtime.magicModeTurn = turnKey;
        const previousMode=runtime.magicMode;
        runtime.magicMode = Math.random() < 0.5 ? 'Demon Slayer' : 'Demon Dweller';
        runtime.damageReductionPct = runtime.magicMode === 'Demon Dweller' ? 0.15 : 0;
        watch.change(attacker,previousMode,runtime.magicMode);
        addActiveTag(attacker, runtime.magicMode);
        safeLog(`[PASSIVE] ${attacker.display?.name || 'Demon Asta'} selected ${runtime.magicMode} for turn ${turnKey}.`, 'passive');
      }
    }

    if (id === 'weather-malevolent-king' && attackCount === 5) {
      runtime.malevolentKitchen = true;
    }

    if (id === 'weather-solar-deity' && getWeatherActive('Sunny') && !runtime.sunnyBuffAnnounced) {
      runtime.sunnyBuffAnnounced = true;
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Escanor'} doubled attack damage while Sunny is active.`, 'passive');
    }
    if (id === 'weather-solar-deity' && !getWeatherActive('Sunny')) {
      runtime.sunnyBuffAnnounced = false;
    }

    if (id === 'aatrox') {
      heal(attacker, (Number(attacker.maxHp) || 0) * 0.05, 'WORLD ENDER', battleState, attacker);
    }

    // Peashooter heals once per global turn in resolvePassiveTurnEffects,
    // not once per attack.
    if (id === 'shanks' && runtime.nextAttackBonus > 0) {
      runtime.nextAttackMultiplier = Math.max(runtime.nextAttackMultiplier, 1 + runtime.nextAttackBonus);
      runtime.nextAttackBonus = 0;
    }

    if (id === 'uchiha-sasuke' && hpRatio < 0.40 && !runtime.sasukeLowHpTriggered) {
      runtime.sasukeLowHpTriggered = true;
      const beforeAtk = Number(attacker.atk) || 1;
      runtime.stormAtkDelta = Math.max(1, Math.round(beforeAtk * 0.60));
      runtime.stormAtkDelta=combatStats.set(attacker,'atk','storm-susano',.60);
      if (attacker.isTowerEnemy) runtime.stormAtkDelta = Math.max(0, attacker.atk - beforeAtk);
      runtime.displayAtkBonusPct = Math.max(runtime.displayAtkBonusPct, 0.60);
      runtime.stormTurns = 6;
      applyDamageReduction(attacker, 0.30, 6, 'STORM SUSANO');
      safeLog(`[PASSIVE] ${attacker.display?.name || 'Uchiha Sasuke'} activated low-HP Storm Susano: +60% ATK and 30% damage reduction for 6 turns.`, 'passive');
    }

    if (id === 'weather-reaper-hollow') runtime.lastCriticalFinisher = false;

    // Aura Farmer loses one stack each time Piccolo attacks.
    if (id === 'piccolo' && runtime.buffStacks > 0) {
      runtime.buffStacks = Math.max(0, runtime.buffStacks - 1);
    }

    // First target restriction from Sweet Destruction.
    if (id === 'android-21' && target) {
      if (runtime.lastFacingTarget && runtime.lastFacingTarget !== target) {
        runtime.facingTurns = 0;
      }
      runtime.lastFacingTarget = target;
      runtime.facingTurns += 1;
      if (runtime.facingTurns > 3 && !runtime.absorbedAttack) {
        runtime.absorbedAttack = Math.max(0, getBaseAtk(target) * 0.50);
        combatStats.flat(attacker,'atk',Math.max(1, Math.floor(runtime.absorbedAttack)));
        refreshUnitDisplay(attacker);
        ensureRuntime(target).noDodgeAgainstUnit = true;
        safeLog(`[PASSIVE] ${attacker.display?.name || 'Android 21'} absorbed 50% of the target's base ATK; the target can no longer dodge this attacker.`, 'passive');
      }
    }

    if (id === 'asta-demon') {
      // impossible alias guard
    }
  }

  function passiveAttackMultiplier(attacker, target, battleState, options = {}) {
    const runtime = ensureRuntime(attacker);
    const id = getEffectivePassiveCardId(attacker);
    let multiplier = potentialFactor(attacker,Math.max(0.01,Number(runtime.nextAttackMultiplier)||1));

    if (runtime.stolenPassiveId && runtime.effectivePassiveId === runtime.stolenPassiveId && id !== cardIdOf(attacker)) {
      // no-op; handler dispatch already follows effective passive id
    }

    if (id === 'boa-hancock' && ensureRuntime(target).freezeTurns > 0) multiplier *= potentialFactor(attacker,1.5);
    if (id === 'luffy-nightmare' && runtime.absorbedAttack > 0) multiplier *= 1 + potential(attacker,runtime.absorbedAttack);
    if (id === 'guts' && runtime.berserker) {
      // Berserker's damage is normal ATK; only bleed is added.
    }
    if (id === 'erwin' && runtime.capitanBuffApplied) { /* applied directly */ }
    if (runtime.nextAttackIsBuffed) {
      multiplier *= 1+(runtime.nextAttackIsBuffed===true?.30:runtime.nextAttackIsBuffed);
      runtime.nextAttackIsBuffed = false;
    }
    if (runtime.nextAttackBonus > 0) {
      multiplier *= 1 + potential(attacker,runtime.nextAttackBonus);
      runtime.nextAttackBonus = 0;
    }
    if (runtime.nextEnemyDoubleStrike) {
      multiplier *= potentialFactor(attacker,2);
      runtime.nextEnemyDoubleStrike = false;
    }
    if (runtime.magicMode === 'Demon Slayer') multiplier *= potentialFactor(attacker,1.65);
    if (runtime.magicMode === 'Demon Dweller') {
      multiplier *= potentialFactor(attacker,1.50);
      const lastHit = Math.max(0, Number(runtime.lastHitReceived) || 0);
      if (lastHit > 0) multiplier += (potential(attacker,.35) * lastHit) / Math.max(1, Number(attacker.atk) || 1);
    }
    if (id === 'weather-malevolent-king' && runtime.malevolentKitchen && (Number(target.hp) || 0) > (Number(target.maxHp) || 1) * 0.50) multiplier *= 1.0;

    runtime.nextAttackMultiplier = 1;
    return multiplier;
  }

  function applyHitEffects(battleState, attacker, target, outcome) {
    const runtime = ensureRuntime(attacker);
    const targetRuntime = ensureRuntime(target);
    const id = getEffectivePassiveCardId(attacker);

    if (!outcome || !outcome.hit || !target) return;

    if (outcome.critical) onCritical(battleState, attacker, target, { ...outcome, sourceCardId: cardIdOf(attacker) });

    switch (id) {
      case 'deku-mc':
        if (Math.random() < potentialRate(attacker,0.20)) {
          heal(attacker, (Number(attacker.maxHp) || 0) * 0.20, 'What can i get you sir', battleState, attacker);
        }
        break;

      case 'jotaro-kujo':
        if (Math.random() < fate.followChance(battleState,attacker,0.50) && outcome.chainDepth < 8 && isAlive(attacker) && isAlive(target)) {
          const first = performAttack(battleState, attacker, target, {
            isFollowUp: true, passiveAttack: true, damageMultiplier: 0.40, chainDepth: outcome.chainDepth + 1
          });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Jotaro Kujo'} [Ora Ora] follow-up triggered: 40% ATK (${Math.max(0, Number(first?.damage) || 0).toLocaleString('en-US')} damage).`, 'passive');
          if (Math.random() < fate.followChance(battleState,attacker,0.25,true) && isAlive(attacker) && isAlive(target) && outcome.chainDepth < 7) {
            const second = performAttack(battleState, attacker, target, {
              isFollowUp: true, passiveAttack: true, damageMultiplier: 0.40, chainDepth: outcome.chainDepth + 2
            });
            safeLog(`[PASSIVE] ${attacker.display?.name || 'Jotaro Kujo'} [Ora Ora] second follow-up triggered: 40% ATK (${Math.max(0, Number(second?.damage) || 0).toLocaleString('en-US')} damage).`, 'passive');
          }
        }
        break;

      case 'denji':
        if (Math.random() < fate.followChance(battleState,attacker,0.33) && outcome.chainDepth < 8 && isAlive(attacker) && isAlive(target)) {
          const follow = performAttack(battleState, attacker, target, {
            isFollowUp: true, passiveAttack: true, damageMultiplier: 1, chainDepth: outcome.chainDepth + 1
          });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Denji'} [POCHITA] follow-up triggered: 100% ATK (${Math.max(0, Number(follow?.damage) || 0).toLocaleString('en-US')} damage).`, 'passive');
        }
        break;

      case 'kamen-rider-kabuto':
        if (isUnitStunned(target)) {
          heal(attacker, (Number(attacker.maxHp) || 0) * 0.05, 'CLOCK UP stun heal', battleState, attacker);
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Kamen Rider Kabuto'} healed 5% MAX HP while attacking a stunned target.`, 'passive');
        }
        if (Math.random() < fate.followChance(battleState,attacker,0.10) && outcome.chainDepth < 8 && isAlive(target)) {
          setStatus(target, 'stunTurns', 1, attacker);
          const follow = performAttack(battleState, attacker, target, {
            isFollowUp: true, passiveAttack: true, damageMultiplier: 1, chainDepth: outcome.chainDepth + 1
          });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Kamen Rider Kabuto'} [CLOCK UP] follow-up triggered: 100% ATK (${Math.max(0, Number(follow?.damage) || 0).toLocaleString('en-US')} damage) + 1 turn STUN.`, 'passive');
        }
        break;

      case 'uchiha-itachi':
        if (Math.random() < fate.followChance(battleState,attacker,0.30) && sourcePassiveAllowed(target, attacker)) {
          addDot(target, 'burn', 3, Math.max(1, Math.floor(getBaseAtk(attacker) * 0.05)), attacker);
          performAttack(battleState, attacker, target, {
            isFollowUp: true, passiveAttack: true, damageMultiplier: 1, chainDepth: outcome.chainDepth + 1
          });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Uchiha Itachi'} inflicted Burn for 3 turns.`, 'passive');
        }
        break;

      case 'uchiha-sasuke':
        if (Math.random() < fate.followChance(battleState,attacker,0.15) && outcome.chainDepth < 8 && isAlive(target)) {
          addDot(target, 'burn', 3, Math.max(1, Math.floor(getBaseAtk(attacker) * 0.25)), attacker);
          performAttack(battleState, attacker, target, {
            isFollowUp: true, passiveAttack: true, damageMultiplier: 1, chainDepth: outcome.chainDepth + 1
          });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Uchiha Sasuke'} chained a follow-up Burn attack.`, 'passive');
        }
        break;

      case 'weather-shadow-monarch':
        if (Math.random() < fate.followChance(battleState,attacker,0.30) && outcome.chainDepth < 8) {
          const ally = alliesOf(battleState, attacker, false)
            .filter(candidate => candidate !== attacker)[0];
          if (ally) {
            performAttack(battleState, ally, target, {
              isFollowUp: true, passiveAttack: true, outOfTurnPassive: true, damageMultiplier: 1, chainDepth: outcome.chainDepth + 1
            });
            safeLog(`[Support] ${attacker.display?.name || 'Igris'} called a teammate follow-up attack.`, 'support');
          }
        }
        break;


      case 'guts':
        if (runtime.berserker && sourcePassiveAllowed(target, attacker)) {
          addDot(target, 'bleed', 2, Math.max(1, Math.floor(getBaseAtk(attacker) * 0.10)), attacker);
        }
        break;

      case 'nezuko':
        if (sourcePassiveAllowed(target, attacker)) {
          addDot(target, 'bleed', 2, Math.max(1, Math.floor(getBaseAtk(attacker) * 0.05)), attacker);
        }
        break;

      case 'dio-brando':
        if (Math.random() < potentialRate(attacker,0.20) && sourcePassiveAllowed(target, attacker)) {
          setStatus(target, 'freezeTurns', 2, attacker);
          heal(attacker, (Number(attacker.maxHp) || 0) * 0.20, 'WGRYYYY freeze heal', battleState, attacker);
        }
        break;

      case 'rukia':
        if (Math.random() < potentialRate(attacker,0.10) && sourcePassiveAllowed(target, attacker)) {
          setStatus(target, 'freezeTurns', 1, attacker);
          const bonus = Math.max(1, Math.floor(getBaseAtk(attacker) * 0.35));
          const extra = damageUnit(battleState, attacker, target, bonus, { specialAttack: true, passiveAttack: true, passiveBypass: true });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Rukia'} froze the target and dealt +35% ATK bonus damage.`, 'passive');
          if (extra.killed) onKill(battleState, attacker, target);
        }
        break;

      case 'boa-hancock':
        if (getCardAttackCount(attacker) % 2 === 0 && Math.random() < potentialRate(attacker,0.69) && sourcePassiveAllowed(target, attacker)) {
          setStatus(target, 'freezeTurns', 1, attacker);
          const bonus = Math.max(1, Math.floor(getBaseAtk(attacker) * 0.50));
          const extra = damageUnit(battleState, attacker, target, bonus, { specialAttack: true, passiveAttack: true, passiveBypass: true });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Boa Hancock'} froze the target and dealt +50% ATK bonus damage.`, 'passive');
          if (extra.killed) onKill(battleState, attacker, target);
        }
        break;

      case 'madness-doctor':
        if (getCardAttackCount(attacker) % 2 === 0 && Math.random() < potentialRate(attacker,0.40) && sourcePassiveAllowed(target, attacker)) {
          const beforeDoctorPct = targetRuntime.weakenAttackPct;
          targetRuntime.weakenAttackTurns = Math.max(targetRuntime.weakenAttackTurns, 2);
          targetRuntime.weakenAttackPct = Math.max(targetRuntime.weakenAttackPct, potential(attacker,.05));
          if (targetRuntime.weakenAttackPct > beforeDoctorPct) {
            safeLog(`[Debuff] ${target.display?.name || 'Enemy'} ATK reduced by 5% by ${attacker.display?.name || 'Madness Doctor'} for 2 turns.`, 'debuff');
            host.showBattleFloatingText?.(target, '-5% ATK • Doctor', 'debuff');
          }
        }
        break;

      case 'katakuri':
        if (Math.random() < potentialRate(attacker,0.27) && sourcePassiveAllowed(target, attacker)) {
          const beforeKatakuriPct = targetRuntime.weakenAttackPct;
          targetRuntime.weakenAttackTurns = Math.max(targetRuntime.weakenAttackTurns, 2);
          targetRuntime.weakenAttackPct = Math.max(targetRuntime.weakenAttackPct, potential(attacker,.10));
          if (targetRuntime.weakenAttackPct > beforeKatakuriPct) {
            safeLog(`[Debuff] ${target.display?.name || 'Enemy'} ATK reduced by 10% by ${attacker.display?.name || 'Katakuri'} for 2 turns.`, 'debuff');
            host.showBattleFloatingText?.(target, '-10% ATK • Katakuri', 'debuff');
          }
          heal(attacker, (Number(attacker.maxHp) || 0) * 0.10, 'MOCHI self-heal', battleState, attacker);
        }
        break;

      case 'adam-francis':
        if (Math.random() < potentialRate(attacker,0.20) && sourcePassiveAllowed(target, attacker)) {
          setStatus(target, 'stunTurns', 1, attacker);
          const beforeAdamPct = targetRuntime.weakenAttackPct;
          targetRuntime.weakenAttackTurns = Math.max(targetRuntime.weakenAttackTurns, 3);
          targetRuntime.weakenAttackPct = Math.max(targetRuntime.weakenAttackPct, potential(attacker,.18));
          if (targetRuntime.weakenAttackPct > beforeAdamPct) {
            safeLog(`[Debuff] ${target.display?.name || 'Enemy'} ATK reduced by 18% by ${attacker.display?.name || 'Adam Francis'} for 3 turns.`, 'debuff');
            host.showBattleFloatingText?.(target, '-18% ATK • Adam Francis', 'debuff');
          }
        }
        break;

      case 'giyu-tomioka':
        // Exact fifth-attack behavior is set before the attack.
        break;

      case 'weather-reaper-hollow':
        // Critical finisher is handled by onCritical.
        break;

      case 'weather-malevolent-king':
        if (runtime.malevolentKitchen && !outcome.isFollowUp && isAlive(target)) {
          let slashes = 0;
          while (isAlive(target) &&
                 target.hp > (Number(target.maxHp) || 1) * 0.50 &&
                 slashes < MAX_SLASHES &&
                 outcome.chainDepth < MAX_CHAIN_ATTACKS) {
            const slash = performAttack(battleState, attacker, target, {
              isFollowUp: true, passiveAttack: true, damageMultiplier: 1, chainDepth: outcome.chainDepth + 1
            });
            slashes += 1;
            if (slash.killed) break;
          }
          if (slashes) safeLog(`[PASSIVE] ${attacker.display?.name || 'Malevolent King'} unleashed ${slashes} additional slashes.`, 'passive');
        }
        break;

      case 'starter-epic':
        // The x1.5 punch is folded into the current attack multiplier every second attack.
        break;

      case 'whitebeard':
        if (getCardAttackCount(attacker) === 4) {
          const targets = enemiesOf(battleState, attacker);
          const closestTwo = targets.slice(0, 2);
          const results = applyAreaAttack(battleState, attacker, closestTwo, 3, { chainDepth: outcome.chainDepth });
          setStatus(target, 'stunTurns', 2, attacker);
          for (const result of results) {
            const hitTarget = result?.target;
            if (hitTarget && sourcePassiveAllowed(hitTarget, attacker)) setStatus(hitTarget, 'stunTurns', 2, attacker);
          }
          safeLog(`[PASSIVE] ${attacker.display?.name || 'WhiteBeard'} struck the two closest enemies for x3 ATK and stunned them.`, 'passive');
        }
        break;

      case 'grimmjaw':
        if (getCardAttackCount(attacker) === 5) {
          const targets = enemiesOf(battleState, attacker);
          applyAreaAttack(battleState, attacker, targets, 2, { chainDepth: outcome.chainDepth });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Grimmjaw'} blasted all enemies for x2 ATK.`, 'passive');
        }
        break;

      case 'cid-shadow':
        if (getCardAttackCount(attacker) % 10 === 0) {
          const targets = enemiesOf(battleState, attacker);
          applyAreaAttack(battleState, attacker, targets, 100, { chainDepth: outcome.chainDepth });
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Cid Atomic'} struck all enemies for x100 ATK.`, 'passive');
        }
        break;

      case 'yuno':
        if (Math.random() < Math.min(1,potentialRate(attacker,.45)+relic.followBonus(attacker)) && isAlive(target)) {
          const enemies = enemiesOf(battleState, attacker);
          const index = enemies.indexOf(target);
          const next = enemies[index + 1];
          if (next) {
            performAttack(battleState, attacker, next, {
              isFollowUp: true, passiveAttack: true, damageMultiplier: 1, chainDepth: outcome.chainDepth + 1
            });
            if (Math.random() < relic.chainChance(attacker,Math.min(1,potentialRate(attacker,.15)+relic.followBonus(attacker)),true)) {
              const nextNext = enemies[index + 2];
              if (nextNext) {
                performAttack(battleState, attacker, nextNext, {
                  isFollowUp: true, passiveAttack: true, damageMultiplier: 1, chainDepth: outcome.chainDepth + 2
                });
              }
            }
          }
        }
        break;

      case 'asta-demon':
        // Demon Slayer reflection is resolved in onHitTaken so it sees the
        // actual incoming hit exactly once.
        break;

      case 'weather-shadow-monarch':
        break;

      case 'luffy-nightmare':
        // Reflection occurs in onHitTaken.
        break;

      case 'weather-tsukuyomi-eye':
      case 'diavolo':
        break;

      case 'doflamingo':
        break;

      case 'hutao':
        if (sourcePassiveAllowed(target, attacker)) {
          addDot(target, 'burn', 2, Math.max(1, Math.floor(getBaseAtk(attacker) * 0.50)), attacker);
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Hutao'} applied a heavy Burn.`, 'passive');
        }
        break;

      case 'weather-solar-deity':
        break;

      case 'starter-common':
        break;

      case 'peashooter':
        break;

      case 'jotaro-kujo':
        break;

      case 'kaneki-ghoul':
        break;

      case 'bounty-hunter':
        break;

      case 'saber':
        break;

      case 'jonathan-joestar':
        break;

      case 'viltrumite':
        break;

      case 'yuji-itadori':
        break;

      case 'hakari':
        break;

      default:
        break;
    }

    // Passive-specific debuff cleanup for Mahito.
    if (getEffectivePassiveCardId(target) === 'mahito') {
      applyMahitoDebuffClearIfNeeded(battleState, target);
    }
  }

  function onCritical(battleState, attacker, target, outcome) {
    if (!attacker || !target || !outcome?.critical) return;
    if (outcome.sourceCardId && String(outcome.sourceCardId) !== String(cardIdOf(attacker))) return;
    const id = getEffectivePassiveCardId(attacker);

    switch (id) {
      case 'ice-admiral':
      case 'weather-frost-sovereign': {
        const chance = id === 'ice-admiral' ? 0.33 : 0.67;
        if (Math.random() < potentialRate(attacker,chance) && sourcePassiveAllowed(target, attacker)) {
          setStatus(target, 'freezeTurns', 1, attacker);
          safeLog(`[PASSIVE] ${getPassiveName(attacker)} froze the target after a critical hit.`, 'passive');
        }
        break;
      }
      case 'weather-reaper-hollow':
        // One initiating hit cannot kill a Champion twice: the ordinary
        // damage may already have consumed its self-revival for this hit.
        if (outcome.preventedFatality && ['reaper', 'snowing'].includes(champions.id(target))) break;
        if (sourcePassiveAllowed(target, attacker) && isAlive(target)) {
          const before = target.hp;
          if (champions.fatal(battleState, target)) break;
          target.hp = 0;
          recordBattleDamage(battleState, attacker, target, before);
          target.defeated = true;
          champions.death(battleState, target, attacker);
          safeLog(`[PASSIVE] ${attacker.display?.name || 'Vasto Lord'} finished the target with a spectral silver edge.`, 'passive');
        }
        break;
      default:
        break;
    }
    ensureRuntime(attacker).lastCrit = true;
  }

  function onDodge(battleState, defender, attacker, outcome = {}) {
    if (!defender || !attacker) return;
    const id = getEffectivePassiveCardId(defender);
    relic.onDodge(defender);
    ragna.dodged(battleState,defender);
    champions.dodge(battleState, defender, attacker, outcome);
    expansion.dodge(battleState, defender, attacker);
    questSkills.dodge(battleState, defender, attacker);
    grimoire.dodge(battleState, defender);
    yuno.dodge(battleState, defender);
    fate.dodge(battleState,defender,attacker);
    spooky.dodge(battleState,defender,attacker);
    raidSecrets.dodge(battleState, defender, attacker);
    const runtime = ensureRuntime(defender);
    runtime.dodgeStreak += 1;
    runtime.lastDodge = true;

    switch (id) {
      case 'buggy':
        safeLog(`[Self-Passive] ${defender.display?.name || 'Buggy'} dodged the incoming attack. Counter-attacks are disabled for non-support cards.`, 'passive');
        host.showBattleFloatingText?.(defender, 'DODGE', 'dodge');
        break;
      case 'kakashi':
        safeLog(`[Self-Passive] ${defender.display?.name || 'Kakashi'} dodged the incoming attack. Counter-attacks are disabled for non-support cards.`, 'passive');
        host.showBattleFloatingText?.(defender, 'DODGE', 'dodge');
        break;
      case 'the-flash':
        if (runtime.dodgeStreak > 3) {
          defender.hp = 0;
          defender.defeated = true;
          safeLog(`[PASSIVE] ${defender.display?.name || 'The Flash'} suffered a heart attack after 4 consecutive dodges.`, 'passive');
        }
        break;
      case 'shanks':
        runtime.nextAttackBonus = Math.min(2.00, (runtime.nextAttackBonus || 0) + 0.25);
        safeLog(`[PASSIVE] ${defender.display?.name || 'Shanks'} gained +25% ATK on the next attack.`, 'passive');
        break;
      case 'light-admiral':
        setStatus(attacker, 'stunTurns', 1, defender);
        break;
      case 'weather-tsukuyomi-eye':
      case 'diavolo':
        setStatus(attacker, 'stunTurns', 3, defender);
        break;
      case 'subaru':
        // The +20% ATK bonus is granted on revival, not on dodge.
        runtime.postReviveDodgeBonus = Math.max(runtime.postReviveDodgeBonus, 0.15);
        break;
      default:
        break;
    }
  }

  function onHitTaken(battleState, defender, attacker, outcome) {
    requiem.taken(battleState,defender);
    if (!defender || !attacker || !outcome?.hit) return;
    const runtime = ensureRuntime(defender);
    const id = getEffectivePassiveCardId(defender);
    champions.hitTaken(battleState, defender, attacker, outcome);
    dragon.taken(battleState,defender,outcome);

    runtime.hitsTaken += 1;
    runtime.lastDamageTaken = Math.max(0, Number(outcome.damage) || 0);
    runtime.lastHitReceived = Math.max(0, Number(outcome.damage) || 0);

    switch (id) {
      case 'meruem':
        runtime.auraStacks = Math.min(5, runtime.auraStacks + watch.resource(defender,1));
        addActiveTag(defender, `AURA ${runtime.auraStacks}/5`);
        if (runtime.auraStacks === 5 && !runtime.auraHealTriggered) {
          runtime.auraHealTriggered = true;
          heal(defender, (Number(defender.maxHp) || 0) * 0.05, 'AURA SYNTHESIS (5/5 stacks)', battleState, defender);
          safeLog(`[Self-Passive] ${defender.display?.name || 'Meruem'} reached 5/5 Aura stacks: 5% MAX HP heal attempted.`, 'passive');
        }
        break;

      case 'doppio':
        if (Math.random() < potentialRate(defender,0.20)) {
          runtime.buffStacks = Math.min(100, runtime.buffStacks + watch.resource(defender,1));
          safeLog(`[PASSIVE] ${defender.display?.name || 'Doppio'} gained +20% ATK stack (${runtime.buffStacks * 20}% / 2000%).`, 'passive');
        }
        break;

      case 'luffy-nightmare':
        if (outcome.damage > 0) {
          const reflect = Math.max(0, Math.floor(outcome.damage * 0.50));
          if (reflect > 0 && isAlive(attacker)) {
            const reflected = damageUnit(battleState, defender, attacker, reflect, { passiveAttack: true, passiveBypass: true });
            safeLog(`[PASSIVE] ${defender.display?.name || 'Luffy Nightmare'} reflected ${reflect.toLocaleString('en-US')} damage.`, 'passive');
            if (reflected.killed) onKill(battleState, defender, attacker);
          }
        }
        break;

      case 'mahoraga':
        if (Math.random() < potentialRate(defender,0.25)) {
          runtime.damageReductionPct = Math.max(runtime.damageReductionPct, 0.25);
          addActiveTag(defender, 'ADAPTED 25% REDUCTION');
          safeLog(`[PASSIVE] ${defender.display?.name || 'Mahoraga'} adapted and gained 25% incoming damage reduction.`, 'passive');
        }
        break;

      case 'asta-demon':
        if (runtime.magicMode === 'Demon Slayer' && Math.random() < potentialRate(defender,0.25) && isAlive(attacker)) {
          const reflected = Math.max(1, Math.floor((Number(outcome.damage) || 0) * 0.50));
          const result = damageUnit(battleState, defender, attacker, reflected, { passiveAttack: true, passiveBypass: true });
          safeLog(`[PASSIVE] ${defender.display?.name || 'Demon Asta'} reflected 50% of the incoming damage.`, 'passive');
          if (result.killed) onKill(battleState, defender, attacker);
        }
        break;

      case 'adaption':
        // Legacy alias guard.
        break;

      default:
        break;
    }

    // Doppio/FROG stacks carry between enemies in the same battle.
    if (id === 'doppio') addActiveTag(defender, `FROG ${runtime.buffStacks * 20}%`);

    // Mahito consumes one Soul to clear the first debuff actually applied to him.
    if (id === 'mahito' && runtime.soul > 0) {
      applyMahitoDebuffClearIfNeeded(battleState, defender);
    }
  }

  function onTeammateDeath(battleState, victim) {
    if (!battleState || !victim) return;
    if (champions.death(battleState, victim, null) || isAlive(victim)) return;
    const life=revivalReceipts.get(victim)||0,previous=teamDeathReceipts.get(victim);if(previous?.battle===battleState&&previous.life===life)return;
    teamDeathReceipts.set(victim,{battle:battleState,life});
    if(journal?.active(battleState))safeLog('[KO] '+(victim.display?.name||victim.card?.name||'Unit')+' was defeated.','status',victim,battleState);
    const yuuki=passiveRuntimeFor(victim,'yuuki-kagurazaka').tensura;if(yuuki?.copy){expireYuukiCopy(battleState,victim,yuuki.copy);yuuki.copy=null;}
    if(godValley.death(battleState,victim))return;
    tower200.died(battleState,victim);
    requiem.checkLastStand(battleState);
    const team = teamOf(battleState, victim);
    if(champions.uncloneable(victim)||isGeneratedUnit(victim)){content.lastHero(battleState,team);return;}
    const jinUnits = aliveUnits(team).filter(unit => canCreateCompanion(unit) && hasPassive(unit,'jin-mori'));
    for (const jin of jinUnits) {
      createJinMoriCloneForDeadTeammate(battleState, jin, victim);
    }
    content.lastHero(battleState,team);
  }

  function onKill(battleState, killer, victim, context = {}) {
    if(!killer||!victim||isAlive(victim))return;
    if(window.TrainingDummySystem?.isTarget(battleState,victim)){window.TrainingDummySystem.restore(victim);return;}
    const rootHook=!passiveScopes.get(killer)?.copy;
    if(rootHook){
    if(battleState?.mode==='auto-chess')host.onCombatKill?.(battleState,killer,victim);
    godValley.kill(battleState,killer,victim);
    content.killed(battleState,killer,victim,context);
    bleach.killed(battleState,killer,victim,context);tensura.onKill(battleState,killer,victim);akatsuki.killed(battleState,killer,victim);titan.killed(battleState,killer,victim);baller.killed(battleState,killer,victim);
    tower200.killed(battleState,victim);
    shibuya.kill(battleState,killer,victim);
    spooky.killed(battleState,killer,victim);
    fate.kill(battleState,killer,victim);
    reagan.kill(battleState,killer,victim);
    }
    requiem.kill(battleState,killer,victim);
    champions.kill(battleState, killer, victim);
    expansion.kill(battleState, killer, victim);
    questSkills.kill(battleState, killer, victim);
    const runtime = ensureRuntime(killer);
    if(rootHook)runtime.kills += 1;
    const id = getEffectivePassiveCardId(killer);

    switch (id) {
      case 'normal-demon':
        applyMaxHpBonus(killer, 0.10);
        safeLog(`[PASSIVE] ${killer.display?.name || 'Normal Demon'} gained +10% HP after a kill.`, 'passive');
        break;

      case 'bounty-hunter': {
        const bounty = Math.max(0, Math.floor(Number(victim.hpBeforeDeath) || Number(victim.maxHp) || 0));
        if(battleState.mode==='auto-chess')host.onCombatGold?.(battleState,killer,1);else battleState.passiveCashBonus = Math.max(0, Number(battleState.passiveCashBonus) || 0) + bounty;
        safeLog(`[PASSIVE] ${killer.display?.name || 'Bounty Hunter'} earned ${bounty.toLocaleString('en-US')} VNĐ bounty.`, 'passive');
        break;
      }

      case 'blackbeard': {
        const bonus = Math.max(0, Math.floor((Number(victim.atk) || 0) * 0.25));
        const beforeAtk = Math.max(1, Number(killer.atk) || 1);
        combatStats.flat(killer,'atk',bonus);
        runtime.flatAtkBonusDisplay = Math.max(0, Number(runtime.flatAtkBonusDisplay) || 0) + bonus;
        runtime.activeTags.push(`LIBERATION +${bonus.toLocaleString('en-US')} ATK`);
        refreshUnitDisplay(killer);
        safeLog(`[PASSIVE] ${killer.display?.name || 'BlackBeard'} [Liberation] triggered: +${bonus.toLocaleString('en-US')} ATK (25% of defeated enemy ATK).`, 'passive');
        break;
      }

      case 'android-21': {
        heal(killer, (Number(victim.maxHp) || 0) * 0.30, 'SWEET DESTRUCTION', battleState, killer);

        // Named bonuses refresh instead of compounding or erasing other sources.
        runtime.temporaryAtkDelta=combatStats.set(killer,'atk','sweet-destruction',.20);
        runtime.temporaryMaxHpDelta=combatStats.set(killer,'hp','sweet-destruction',.20,!isBleeding(killer));
        runtime.temporaryAtkBonusPct = 0.20;
        runtime.temporaryMaxHpBonusPct = 0.20;
        runtime.temporaryStatsTurns = 2;
        refreshUnitDisplay(killer);
        safeLog(`[PASSIVE] ${killer.display?.name || 'Android 21'} gained +20% ATK/HP for 2 turns.`, 'passive');
        break;
      }

      case 'mahito':
        if ((Number(victim.hpBeforeDeath) || 0) < (Number(victim.maxHp) || 1) * 0.10) {
          runtime.soul += 1;
          safeLog(`[PASSIVE] ${killer.display?.name || 'Mahito'} gained 1 Soul (${runtime.soul}).`, 'passive');
        }
        break;

      case 'rimuru':
        runtime.slimePoints += watch.resource(killer,1);
        applyPermanentAtkBonus(killer, 0.30, 'SLIME +30% ATK');
        applyMaxHpBonus(killer, 0.20);
        safeLog(`[PASSIVE] ${killer.display?.name || 'Rimuru'} Slime Points: ${runtime.slimePoints}.`, 'passive');
        break;


      case 'garp':
        if (getCardAttackCount(killer) < 3 && !runtime.garpKillTriggerUsed) {
          runtime.garpKillTriggerUsed = true;
          runtime.nextEnemyDoubleStrike = true;
          safeLog(`[PASSIVE] ${killer.display?.name || 'Garp'} triggered Fist of Love follow-up rule -> next enemy takes 200% ATK.`, 'passive');
        }
        break;

      case 'builderman': {
        const builder = aliveUnits(teamOf(battleState, killer))
          .find(candidate => hasPassive(candidate,'builderman'));
        if (builder) {
          const builderRuntime = ensureRuntime(builder);
          const saved = Math.max(0, Number(builderRuntime.builderTowerAtk) || 0);
          if (saved > 0) {
            heal(builder, saved, 'DEVELOPER tower conversion', battleState, builder);
            builderRuntime.builderTowerAtk = 0;
            safeLog(`[PASSIVE] Builderman converted ${Math.floor(saved).toLocaleString('en-US')} tower power into HP.`, 'passive');
          }
        }
        break;
      }

      case 'mahoraga':
        heal(killer, (Number(killer.maxHp) || 0) * 0.50, 'ADAPTION kill heal', battleState, killer);
        runtime.damageReductionPct = 0;
        runtime.absorbedOpponentId = null;
        break;

      case 'doflamingo':
        if (canCreateCompanion(killer) && !isGeneratedUnit(victim) && Math.random() < akatsuki.cloneChance(killer,.30)) {
          const clone = cloneAsTemporaryAlly(victim, killer, battleState, 1,'igris');
          if (clone) {
            // The transformed enemy joins as a temporary reserve fighter.
            appendTeamUnit(teamOf(battleState, killer), clone);
            safeLog(`[PASSIVE] ${killer.display?.name || 'Doflamingo'} turned the defeated enemy into a temporary teammate.`, 'passive');
          }
        }
        break;

      case 'dante-limbus':
        if (context.fatality === true || !context.dot&&!isAlive(victim)) reviveTeammateAsDante(battleState, killer);
        break;

      case 'jin-mori':
        // Jin Mori clones are created when one of his teammates dies;
        // the teammate-death hook below supplies the correct victim passive.
        break;

      default:
        break;
    }

    // Builderman converts saved tower power when any allied unit secures a kill.
    if (id !== 'builderman') {
      const builder = aliveUnits(teamOf(battleState, killer)).find(candidate => hasPassive(candidate,'builderman'));
      if (builder) {
        const builderRuntime = ensureRuntime(builder);
        const saved = Math.max(0, Number(builderRuntime.builderTowerAtk) || 0);
        if (saved > 0) {
          heal(builder, saved, 'DEVELOPER tower conversion', battleState, builder);
          builderRuntime.builderTowerAtk = 0;
          safeLog(`[PASSIVE] ${builder.display?.name || 'Builderman'} converted ${Math.floor(saved).toLocaleString('en-US')} saved ATK into HP after a team kill.`, 'passive');
        }
      }
    }

    // Souls immediately clear one debuff when Mahito has accumulated them.
    if (id === 'mahito') applyMahitoDebuffClearIfNeeded(battleState, killer);
  }

  function onFatalityAttempt(battleState, target, attacker, incomingDamage, context = {}) {
    if(target?.godValleyReanimated||bleach?.forbidden(target))return false;
    if(cardIdOf(target)==='saber-knight'||hasPassive(target,'saber-knight'))return false;
    if (!target || !attacker) return false;
    if (target.championPermanentDeath || cardIdOf(target)==='tower-champion-shadow-200' || hasPassive(target,'tower-champion-shadow-200')) return false;
    if(bleach.forbidden(target)||akatsuki.noLife(target))return false;
    if(tensura.onFatalHit(battleState,target)||sins.fatal(battleState,target))return true;
    if(titan.fatal(battleState,target)||akatsuki.fatal(battleState,target,attacker))return true;
    if(enten.fatal(battleState,target))return true;
    if(ragna.fatal(battleState,target))return true;
    if(spooky.revive(battleState,target))return true;
    if (grimoire.fatal(battleState, target)) return true;
    if (raidSecrets.rescue(battleState, target, {fatal:true})) return true;
    if(godValley.fatal(battleState,target))return true;
    const runtime = ensureRuntime(target);
    const id = getEffectivePassiveCardId(target);
    // Bleeding prohibits revival-HP restoration as well as ordinary heals.
    if (isBleeding(target)) return false;
    if (runtime.invincibleTurns > 0 || jackpotTurns(target,battleState) > 0) return true;

    if (id === 'rimuru' && runtime.slimePoints >= 1) {
      runtime.slimePoints -= 1;
      target.hp = 1;
      safeLog(`[PASSIVE] ${target.display?.name || 'Rimuru'} survived fatality using 1 Slime Point (${runtime.slimePoints} remaining).`, 'passive');
      return true;
    }

    if (id === 'yuta-okkotsu' && !runtime.firstFatalityUsed) {
      runtime.firstFatalityUsed = true;
      target.hp = Math.max(1, Math.round((Number(target.maxHp) || 1) * potentialRate(target,.50)));
      heal(target, (Number(target.maxHp) || 0) * 0.25, 'CURSED LOVE', battleState, target);
      applyPermanentAtkBonus(target, 0.50, 'CURSED LOVE +50% ATK');
      safeLog(`[PASSIVE] ${target.display?.name || 'Yuta Okkotsu'} survived a fatality and gained +50% ATK.`, 'passive');
      return true;
    }

    if (id === 'enderman' && !runtime.firstFatalityUsed) {
      runtime.firstFatalityUsed = true;
      target.hp = 1;
      safeLog(`[PASSIVE] ${target.display?.name || 'Enderman'} survived a fatality with 1 HP.`, 'passive');
      return true;
    }

    if (id === 'subaru') {
      if (!runtime.firstFatalityUsed) {
        runtime.firstFatalityUsed = true;
        runtime.reviveCount += 1;
        target.hp = Math.max(1, Math.round((Number(target.maxHp) || 1) * potentialRate(target,.90)));
        applyPermanentAtkBonus(target, 0.20, 'RETURN BY DEATH +20% ATK');
        ensureRuntime(target).postReviveDodgeBonus = Math.max(ensureRuntime(target).postReviveDodgeBonus, 0.15);
        safeLog(`[PASSIVE] ${target.display?.name || 'Subaru'} returned by death at 90% HP.`, 'passive');
        return true;
      }
      if (Math.random() < potentialRate(target,0.65)) {
        runtime.reviveCount += 1;
        target.hp = Math.max(1, Math.round((Number(target.maxHp) || 1) * potentialRate(target,.50)));
        applyPermanentAtkBonus(target, 0.20, 'RETURN BY DEATH +20% ATK');
        runtime.postReviveDodgeBonus = Math.max(runtime.postReviveDodgeBonus, 0.15);
        safeLog(`[PASSIVE] ${target.display?.name || 'Subaru'} triggered another Return By Death revival.`, 'passive');
        return true;
      }
    }

    if (id === 'the-flash' && runtime.slimePoints > 0) return false;

    // Metal Cooler: if a teammate is about to die, create a 50%-stat clone
    // with the defeated teammate's passive. The clone does not count as a
    // teammate for subsequent triggers.
    const metalCooler = aliveUnits(teamOf(battleState, target))
      .find(ally => canCreateCompanion(ally) && hasPassive(ally,'metal-cooler'));
    if (metalCooler && target !== metalCooler && !isGeneratedUnit(target) && !champions.uncloneable(target) && incomingDamage >= Math.max(1, Number(target.hp) || 0)) {
      const mr = ensureRuntime(metalCooler);
      if (canCreateCompanion(metalCooler)) {
        const clone = cloneAsTemporaryAlly(target, metalCooler, battleState, 0.50,'metal_cooler');
        if (clone) {
          clone.side = target.side;
          const team = teamOf(battleState, metalCooler);
          const insertIndex = Math.max(0, team.indexOf(metalCooler) + 1);
          const indexKey = team === battleState.playerTeam ? 'playerIndex' : 'enemyIndex';
          const frontline = team[Number(battleState[indexKey]) || 0];
          team.splice(Math.min(team.length, insertIndex), 0, clone);
          // Preserve the active fighter when an insertion shifts its position.
          // Promotion after its death still follows the lineup's queue order.
          if (frontline) battleState[indexKey] = team.indexOf(frontline);
          mr.cloneCount += 1;
          safeLog(`[PASSIVE] ${metalCooler.display?.name || 'Metal Cooler'} created a 50% stat clone of ${target.display?.name || 'the fallen teammate'} before the fatal blow.`, 'passive');
        }
      }
    }
    return false;
  }

  function maybeRedirectTarget(battleState, attacker, defender) {
    if (!attacker || !defender || !isAlive(defender)) return defender;
    const team = teamOf(battleState, defender);
    const seaBeast = aliveUnits(team).find(candidate => candidate !== defender && hasPassive(candidate,'sea-beast'));
    const activeDefenderUnit = activeDefender(battleState, attacker);
    const canIntercept = seaBeast && defender === activeDefenderUnit && sourcePassiveAllowed(seaBeast, attacker);
    if (canIntercept) {
      safeLog(`[Support] ${seaBeast.display?.name || 'Sea Beast'} intercepts incoming damage for teammate.`, 'passive');
      host.showBattleFloatingText?.(seaBeast, 'INTERCEPT', 'support');
      return seaBeast;
    }
    return defender;
  }

  function computeWeakenedAtk(attacker) {
    if (attacker?.isExpMonster || (attacker?.sandboxAllowZeroAttack && Number(attacker.atk) === 0)) return 0;
    const runtime = ensureRuntime(attacker);
    const reduction = runtime.weakenAttackTurns > 0 ? clamp(runtime.weakenAttackPct, 0, 0.95) : 0;
    // All persistent and temporary stat bonuses share the same starting ATK.
    let extra = potential(attacker,Number(runtime.atkBonusPct)||0) + fate.atkAura(activeCombat,attacker)-1 + potentialFactor(attacker,spooky.atkFactor(attacker))-1 + potentialFactor(attacker,gomen.damageFactor(attacker))-1;
    for (const key of passiveIds(attacker)) {
      const r=passiveRuntimeFor(attacker,key);
      if(key==='piccolo')extra+=potential(attacker,(r.buffStacks||0)*.10);
      if(key==='doppio')extra+=potential(attacker,(r.buffStacks||0)*.20);
      if(key==='jonathan-joestar'&&r.hamonActive)extra+=potential(attacker,9);
      if(key==='weather-solar-deity'&&getWeatherActive('Sunny'))extra+=potential(attacker,1);
    }
    extra+=potential(attacker,content.attackBonus(activeCombat,attacker))+relic.dynamicAtk(activeCombat,attacker);
    extra+=sins.stolenBonus(attacker,'atkBonusPct');
    const attack = combatStats.value(attacker,'atk',extra);
    const bounded = window.TowerSystem?.limitEnemyAttack?.(attacker, attack) ?? attack;
    const value=bounded*(1-reduction),integer=Math.round(value);
    // A whole-number Artifact result (e.g. 1000 × 1.84) must not be
    // rounded down one point when represented just below the integer.
    return attacker.artifact&&Math.abs(value-integer)<1e-8?integer:value;
  }


  function applyAreaAttack(battleState, attacker, targets, multiplier, options = {}) {
    const results = [];
    const uniqueTargets = [...new Set((targets || []).filter(isAlive))].slice(0, 8);
    for (const target of uniqueTargets) {
      results.push(performAttack(battleState, attacker, target, {
        ...options,
        passiveAttack: true,
        passiveBypass: Boolean(options.passiveBypass),
        damageMultiplier: multiplier,
        chainDepth: Number(options.chainDepth) || 0,
        linkedAttack: true
      }));
    }
    return results;
  }

  function getBaseAtk(unit) {
    if (unit?.isExpMonster || (unit?.sandboxAllowZeroAttack && Number(unit.atk) === 0)) return 0;
    return Math.max(1, Number(unit?.card?.stats?.atk) || Number(unit?.display?.atk) || Number(unit?.atk) || 1);
  }

  function isScheduledTurnAttacker(battleState, attacker) {
    if (!battleState || !attacker) return false;
    const side = battleState.turn === 'enemy' ? 'enemyTeam' : 'playerTeam';
    const team = Array.isArray(battleState?.[side]) ? battleState[side] : [];
    return team.includes(attacker);
  }

  function grantBuilderTowerOnTurn(battleState, builder) {
    const runtime = ensureRuntime(builder);
    const enemy = activeDefender(battleState,builder);
    if (!isAlive(enemy)) return;
    const gained=watch.gain(builder,Math.max(0,computeWeakenedAtk(enemy)*.10));
    runtime.builderTowerAtk += gained;
    addActiveTag(builder, `TOWER ${Math.floor(runtime.builderTowerAtk).toLocaleString('en-US')}`);
    if(journal?.active(battleState)&&gained>0)safeLog('[PASSIVE] '+(builder.display?.name||'Builderman')+' · DEVELOPER gained '+Number(gained.toFixed(2)).toLocaleString('en-US')+' Tower Power (total '+Number(runtime.builderTowerAtk.toFixed(2)).toLocaleString('en-US')+').','passive',builder,battleState);
  }

  const OUT_OF_TURN_SUPPORT_IDS = Object.freeze(new Set([
    'sea-beast',
    'weather-shadow-monarch'
  ]));

  // One tactical action shares a finite budget across copies, support and follow-ups.
  // Per-loop caps alone do not bound nested loops (for example 16 slashes x 16).
  let tacticalAttackDepth=0,tacticalAttacksRemaining=64,attackResolutionDepth=0;
  function performAttack(battleState,attacker,requestedTarget,options={}) {
    options=attackOptions(options);
    const tactical=['auto-chess','ball-arena'].includes(battleState?.mode);
    if(tactical){if(tacticalAttackDepth===0)tacticalAttacksRemaining=64;if(tacticalAttacksRemaining--<=0)return {...stoppedChain(),skipped:true};tacticalAttackDepth++;}
    attackResolutionDepth++;
    try{return traced(battleState,attacker,()=>phases.withAction(battleState,attacker,options,()=>relic.withAction(attacker,options,()=>performAttackScoped(battleState,attacker,requestedTarget,options))));}
    finally{if(tactical)tacticalAttackDepth--;attackResolutionDepth--;flushAmazingWorld(battleState);}
  }
  function sailingBasicAttack(bs,u,target,options){
    if(!isAlive(u)||options.isFollowUp||options.isCounter||options.grimoireDriver||options.linkedAttack||options.outOfTurnPassive||!isScheduledTurnAttacker(bs,u)||isUnitStunned(u))return {hit:false,skipped:true,damage:0,killed:false};
    target=target||activeDefender(bs,u);if(!isAlive(target))return {hit:false,damage:0,killed:false};
    if(!teamOf(bs,u).includes(target))target=maybeRedirectTarget(bs,u,target);
    const r=ensureRuntime(u);r.lastCrit=false;r.lastDodge=false;
    r.ownAttackCount=(Number(r.ownAttackCount)||0)+1;r.attackCount=r.ownAttackCount;
    const meta={sailingBasic:true,passiveAttack:false,dodgeChecked:true};
    markAttackTarget(bs,u,target,meta);
    if(attackMisses(bs,u,options)){safeLog('[EXHAUSTED] '+(u.display?.name||'Unit')+' missed a basic attack.','status',u,bs);return {hit:false,damage:0,killed:false,missed:true};}
    const crit=getCritStats(u),base=computeWeakenedAtk(u)*.75;
    if(Math.random()<getDodgeChance(target,u,bs,meta)){
      onDodge(bs,target,u,{incomingDamage:elementDamage(u,target,base),meta});
      safeLog('[EXHAUSTED] '+(u.display?.name||'Unit')+' had a basic attack dodged.','status',u,bs);
      return {hit:false,damage:0,killed:false,dodged:true};
    }
    const critical=Math.random()<crit.chance; r.lastCrit=critical;
    const result=damageUnit(bs,u,target,base*(critical?crit.multiplier:1),meta);
    const hit=!result.dodged&&!result.reflected&&!result.immune&&!result.invincible&&!result.raidBlocked;
    if(hit){ensureRuntime(target).dodgeStreak=0;onHitTaken(bs,target,u,{hit:true,damage:result.damage,critical,options:meta});}
    if(result.killed){onKill(bs,u,target);onTeammateDeath(bs,target);}
    safeLog('[EXHAUSTED] '+(u.display?.name||cardOf(u)?.name||'Unit')+' dealt '+Math.round(result.damage||0)+' damage with a basic attack.','status',u,bs);
    return {...result,attacker:u,target,hit,critical};
  }
  function performAttackScoped(battleState,attacker,requestedTarget,options={}) {
    if(battleState?.tactical?.sailing&&attacker?.grid&&attacker.grid.stamina<=0&&!attacker.grid.sailingFunded)return sailingBasicAttack(battleState,attacker,requestedTarget,options);
    const mimic=amazingStates.get(attacker)?.copy;
    if(mimic&&!mimic.expired&&!passiveScopes.has(attacker)&&!passiveSuppressed(attacker))return withPassive(attacker,mimic,()=>performAttackScoped(battleState,attacker,requestedTarget,options));
    if(options.isFollowUp&&(!spooky.canFollow(attacker)||!spooky.canFollow(options.followOwner)))return {hit:false,damage:0,killed:false,skipped:true,hindered:true};
    options={...options};
    const before=attacker?physicalAttackCount(attacker):0;
    const target=requestedTarget||(battleState&&attacker?activeDefender(battleState,attacker):null);
    const previousSource=statusSource;statusSource=attacker;
    let result;try{
      result=withLogActor(attacker,performAttackBase,battleState,attacker,requestedTarget,options);
      if(physicalAttackCount(attacker)>before)godValley.finishAttack(battleState,attacker,result);
      if(!damageRecursionDepth&&!hitRecursionDepth)godValley.drain(battleState);
    }finally{statusSource=previousSource;}
    if(attacker&&physicalAttackCount(attacker)>before)akatsuki.observeAttack(battleState,attacker,result,options);
    if(attacker&&physicalAttackCount(attacker)>before&&!result.spookyProcessed){result.spookyProcessed=true;spooky.after(battleState,attacker,result.target||target,result,options);}
    if(attacker&&physicalAttackCount(attacker)>before&&!result.fateProcessed){
      result.fateProcessed=true;
      fate.after(battleState,attacker,result.target||target,result,options);
      fate.supportAttack(battleState,attacker,result,options);
      ensureCurrentIndices(battleState);
    }
    if(attacker&&physicalAttackCount(attacker)>before&&!result.shibuyaProcessed){result.shibuyaProcessed=true;shibuya.after(battleState,attacker,result.target||target,result,options);ensureCurrentIndices(battleState);}
    if(attacker&&physicalAttackCount(attacker)>before)dragon.after(battleState,attacker,result.target||target,result,options);
    if(attacker&&physicalAttackCount(attacker)>before)tower200.after(battleState,attacker,result.target||target,result,options);
    if(attacker&&physicalAttackCount(attacker)>before&&!result.ragnaProcessed){result.ragnaProcessed=true;ragna.after(battleState,attacker,result.target||target,result,options);}
    sins.after(battleState,attacker,result.target||target,result,options);
    if(attacker&&physicalAttackCount(attacker)>before)bleach.afterAttack(battleState,attacker,result.target||target,result,options);
    if(attacker&&physicalAttackCount(attacker)>before)tensura.afterAttack(battleState,attacker,result.target||target,result,options);
    if(attacker&&physicalAttackCount(attacker)>before)content.afterAttack(battleState,attacker,result.target||target,result,options);
    return result;
  }
  function performAttackBase(battleState, attacker, requestedTarget, options = {}) {
    const driverScope = options.grimoireDriver && passiveScopes.get(attacker);
    if (driverScope) {
      passiveScopes.delete(attacker);
      try { return performAttack(battleState,attacker,requestedTarget,options); }
      finally { passiveScopes.set(attacker,driverScope); }
    }
    const copies = attacker?.passiveState?.grimoire?.copies;
    if (copies?.length && !compositeChains.has(attacker) && !passiveScopes.has(attacker)) {
      compositeChains.add(attacker);
      try {
        const first=performAttack(battleState,attacker,requestedTarget,options);
        if (first.skipped || first.outOfTurn || options.isFollowUp) return first;
        for (const copy of [...copies]) {
          if (!liveCopies(attacker).includes(copy))continue;
          if (!isAlive(attacker) || passiveSuppressed(attacker) || !enemiesOf(battleState,attacker).length) break;
          withPassive(attacker,copy,()=>{
            const driverOptions={...options,grimoireInitialResult:first,grimoireDriver:true};
            if(gomen.canChain(attacker))gomen.chain(battleState,attacker,requestedTarget,driverOptions);
            else if(spooky.canChain(attacker))spooky.chain(battleState,attacker,requestedTarget,driverOptions);
            else if (questSkills.activeChain(attacker)) questSkills.attack(battleState,attacker,requestedTarget,driverOptions);
            else if (alucard.active(attacker)) alucard.attack(battleState,attacker,requestedTarget,driverOptions);
            else if (getEffectivePassiveCardId(attacker)===requiem.SPR) requiem.chain(battleState,attacker,requestedTarget,driverOptions);
            else if (getEffectivePassiveCardId(attacker)==='speed-wizard') grimoire.attack(battleState,attacker,requestedTarget,driverOptions);
            else if(baller.IDS.includes(getEffectivePassiveCardId(attacker))){const pending=baller.prepare(battleState,attacker,requestedTarget,driverOptions);if(!pending)baller.attack(battleState,attacker,requestedTarget,driverOptions);}
            else if(titan.IDS.includes(getEffectivePassiveCardId(attacker)))titan.attack(battleState,attacker,requestedTarget,driverOptions);
            else if(bleach.IDS.includes(getEffectivePassiveCardId(attacker)))bleach.attack(battleState,attacker,requestedTarget,driverOptions);
            else if(akatsuki.IDS.includes(getEffectivePassiveCardId(attacker)))akatsuki.attack(battleState,attacker,requestedTarget,driverOptions);
          });
        }
        return first;
      } finally { compositeChains.delete(attacker); ensureCurrentIndices(battleState); }
    }
    if (!battleState || !attacker || !isAlive(attacker)) return { hit: false, killed: false, damage: 0 };
    if (attacker.isExpMonster) return { hit: false, killed: false, damage: 0, trainingDummy: true };
    ensureRuntime(attacker);
    if(gomen.canChain(attacker)&&!options.gomenToken&&!options.grimoireDriver)return gomen.chain(battleState,attacker,requestedTarget,options);
    if(spooky.canChain(attacker)&&!options.spookyChainToken&&!options.grimoireDriver)return spooky.chain(battleState,attacker,requestedTarget,options);
    if(getEffectivePassiveCardId(attacker)===requiem.SPR&&!options.requiemChain)return requiem.chain(battleState,attacker,requestedTarget,options);
    if (getEffectivePassiveCardId(attacker)==='speed-wizard' && !options.godspeedToken && !options.grimoireDriver) return grimoire.attack(battleState,attacker,requestedTarget,options);
    if (questSkills.activeChain(attacker) && !options.questChainToken) return questSkills.attack(battleState,attacker,requestedTarget,options);
    if (alucard.active(attacker) && !options.hermesToken) return alucard.attack(battleState,attacker,requestedTarget,options);

    // Root attacks must belong to the scheduled frontline. Follow-ups remain
    // inside the same initiating turn; explicit support/interceptor attacks
    // are the only other legal out-of-turn combat actions.
    const passiveId = getEffectivePassiveCardId(attacker);
    const isLinkedFollowUp = Boolean(options.isFollowUp) && (isScheduledTurnAttacker(battleState, attacker) || alucard.linked(battleState,attacker,options) || questSkills.linked(battleState,attacker,options) || grimoire.linked(attacker,options) || spooky.linked(battleState,attacker,options) || gomen.linked(attacker,options));
    const isExplicitSupportAction = Boolean(options.outOfTurnPassive || options.linkedAttack) && OUT_OF_TURN_SUPPORT_IDS.has(passiveId) ||
      options.adventureAssist===true&&attacker.card?.id==='jake-the-dog'&&hasPassive(options.followOwner,'finn-the-human')&&teamOf(battleState,attacker).includes(options.followOwner);
    const isRootAttack = (Number(options.chainDepth) || 0) === 0 && !options.isFollowUp && !options.isCounter;
    const isCounter = Boolean(options.isCounter);

    if (isCounter || (isRootAttack && !isScheduledTurnAttacker(battleState, attacker) && !isExplicitSupportAction) ||
        (options.isFollowUp && !isLinkedFollowUp && !isExplicitSupportAction)) {
      safeLog(`[PASSIVE] ${getPassiveName(attacker)} out-of-turn attack suppressed; only the active frontline or explicit support/interceptor may act.`, 'passive');
      return { hit: false, skipped: true, outOfTurn: true, killed: false, damage: 0 };
    }

    let target = dragon.target(battleState,attacker,requestedTarget || activeDefender(battleState, attacker),options);
    if (!target || !isAlive(target)) return { hit: false, killed: false, damage: 0 };

    if (options.chainDepth >= MAX_CHAIN_ATTACKS) return { hit: false, killed: false, damage: 0 };
    ensureRuntime(attacker).lastCrit = false;
    ensureRuntime(attacker).lastDodge = false;
    if (isUnitStunned(attacker)) {
      safeLog(`[STATUS] ${attacker.display?.name || cardOf(attacker)?.name || 'Unit'} could not attack.`, 'status');
      return { hit: false, skipped: true, killed: false, damage: 0, turnReason:'Incapacitated' };
    }

    if(content.skipAttack(battleState,attacker,options))return {hit:false,skipped:true,killed:false,damage:0,turnReason:'Rigby is resting and healing'};
    bleach.beforeAttack(battleState,attacker,target,options);tensura.beforeAttack(battleState,attacker,target,options);
    sins.prepare(battleState,attacker,target,options);
    const ballerPreparation=baller.prepare(battleState,attacker,target,options);if(ballerPreparation)return ballerPreparation;
    options=content.prepare(battleState,attacker,target,relic.prepare(attacker,options));
    recordFollowUp(battleState,attacker,options);
    // Count the legal attack once on its owner, independent of target/passive state.
    const attackState = ensureRuntime(attacker);
    attackState.ownAttackCount = Math.max(0, Number(attackState.ownAttackCount) || 0) + 1;
    attackState.attackCount = attackState.ownAttackCount;
    grimoire.countedAttack(battleState, attacker);
    reagan.countedAttack(battleState,attacker,options);
    fate.counted(battleState,attacker,options);
    spooky.counted(battleState,attacker,target,options);
    gomen.counted(battleState,attacker,options);
    shibuya.counted(battleState,attacker,options);
    dragon.counted(battleState,attacker,options);
    tower200.counted(battleState,attacker,options);
    ragna.counted(battleState,attacker,options);
    enten.counted(battleState,attacker,options);
    akatsuki.counted(battleState,attacker,options);titan.counted(battleState,attacker,options);tensura.onAttack(battleState,attacker,target,options);bleach.counted(battleState,attacker,target,options);
    baller.attacking(battleState,attacker,target,options);
    if (!isAlive(attacker)) return {hit:false,damage:0,killed:false};
    if (!isAlive(target)) { target=activeDefender(battleState,attacker); if(!isAlive(target))return {hit:false,damage:0,killed:true}; }

    options=godValley.beginAttack(battleState,attacker,target,options);
    if(attackMisses(battleState,attacker,options)){markAttackTarget(battleState,attacker,target,options);return {hit:false,damage:0,killed:false,missed:true};}
    options={...options,fearChecked:true};
    const jasonAttack=spooky.jasonAttack(battleState,attacker,target);
    if(jasonAttack)return jasonAttack;
    if(baller.IDS.includes(getEffectivePassiveCardId(attacker))||titan.IDS.includes(getEffectivePassiveCardId(attacker))||attacker.isTitanCrystal||akatsuki.IDS.includes(getEffectivePassiveCardId(attacker))||attacker.akatsukiPath||attacker.akatsukiCrow){
      beforeAttack(battleState,attacker,target,options);champions.beforeAttack(battleState,attacker,target,options);expansion.beforeAttack(battleState,attacker,target,options);
      if(!isAlive(attacker))return {hit:false,damage:0,killed:false,attacker,target};
      const out=baller.attack(battleState,attacker,target,options)||titan.attack(battleState,attacker,target,options)||akatsuki.attack(battleState,attacker,target,options);
      if(out&&!out.skipped){out.chainDepth=Number(options.chainDepth)||0;if(out.hit){applyHitEffects(battleState,attacker,target,out);if(out.critical)onCritical(battleState,attacker,target,out);}champions.afterAttack(battleState,attacker,target,out,options);expansion.afterAttack(battleState,attacker,target,out,options);questSkills.afterAttack(battleState,attacker,target,out,options);}
      if(out)return out;
    }
    if(battleState.mode==='ball-arena'&&hasPassive(attacker,'starter-legendary')&&getCardAttackCount(attacker)%5===0){
      const out={hit:false,damage:0,killed:false,critical:false,attacker,target};
      const damage=computeWeakenedAtk(attacker)*.10;
      safeLog('[PASSIVE] Kamehameha: ten rapid strikes at 10% ATK each.','passive',attacker,battleState);
      for(let i=0;i<10&&isAlive(attacker)&&isAlive(target);i++){
        const hit=primarySkillHit(battleState,attacker,target,damage,{...options,specialAttack:true});
        out.hit ||= !!hit.hit;out.killed ||= !!hit.killed;out.critical ||= !!hit.critical;out.damage+=hit.damage||0;
      }
      return out;
    }
    if(battleState.mode==='ball-arena'){
      const attackCount=getCardAttackCount(attacker),key=getEffectivePassiveCardId(attacker);
      const rule=key==='whitebeard'&&attackCount===4?{mult:3,limit:2,label:'Quake'}:key==='grimmjaw'&&attackCount===5?{mult:2,label:'Desgarron'}:key==='cid-shadow'&&attackCount%10===0?{mult:100,label:'Atomic'}:null;
      if(rule){
        const origin=battleState.spatial?.point(attacker),foes=enemiesOf(battleState,attacker);
        if(origin&&rule.limit)foes.sort((a,b)=>{const pa=battleState.spatial.point(a),pb=battleState.spatial.point(b);return (pa?Math.hypot(pa.x-origin.x,pa.y-origin.y):Infinity)-(pb?Math.hypot(pb.x-origin.x,pb.y-origin.y):Infinity);});
        const targets=spatialTargets(battleState,attacker,target,'blast',{label:rule.label,fullTeam:true},foes.slice(0,rule.limit??foes.length));
        const out={hit:false,damage:0,killed:false,critical:false,attacker,target};
        const damage=computeWeakenedAtk(attacker)*rule.mult;
        safeLog('[PASSIVE] '+rule.label+' hit '+targets.length+' enemies at '+rule.mult+'x ATK.','passive',attacker,battleState);
        for(const victim of targets){
          if(!isAlive(attacker)||!isAlive(victim))continue;
          const hit=primarySkillHit(battleState,attacker,victim,damage,{...options,specialAttack:true});
          out.hit ||= !!hit.hit;out.killed ||= !!hit.killed;out.critical ||= !!hit.critical;out.damage+=hit.damage||0;
          if(key==='whitebeard'&&hit.hit&&isAlive(hit.target||victim))setStatus(hit.target||victim,'stunTurns',2,attacker);
        }
        return out;
      }
    }
    const valleyAttack=godValley.replacement(battleState,attacker,target,options);if(valleyAttack)return valleyAttack;
    const contentAttack=content.attack(battleState,attacker,target,options);if(contentAttack)return contentAttack;
    const bleachAttack=bleach.attack(battleState,attacker,target,options);if(bleachAttack)return bleachAttack;
    const mournerAttack=mourner.attack(battleState,attacker,target,options);if(mournerAttack)return mournerAttack;
    const entenAttack=enten.attack(battleState,attacker,target,options);if(entenAttack)return entenAttack;
    const towerAttack=tower200.replacement(battleState,attacker,target,options);if(towerAttack)return towerAttack;
    options=dragon.prepare(battleState,attacker,options);
    const dragonAttack=dragon.replacement(battleState,attacker,target,options);if(dragonAttack)return dragonAttack;
    options=shibuya.prepare(battleState,attacker,target,options);
    const shibuyaAttack=shibuya.attack(battleState,attacker,target,options);if(shibuyaAttack)return shibuyaAttack;
    options=gomen.prepare(battleState,attacker,target,options);
    const gomenAttack=gomen.attack(battleState,attacker,target,options);if(gomenAttack)return gomenAttack;
    const spookyAttack=spooky.replacement(battleState,attacker,target);
    if(spookyAttack)return spookyAttack;
    const fateAttack=fate.attack(battleState,attacker,target,options);
    if(fateAttack)return {...fateAttack,target,attacker};
    const fateMultiplier=fate.multiplier(attacker);
    options={...options,damageMultiplier:(Number(options.damageMultiplier)||1)*fateMultiplier,...(fateMultiplier>1?{specialAttack:true}:{})};
    const robotAttack=reagan.attack(battleState,attacker);
    if(robotAttack)return robotAttack;
    options=requiem.prepare(battleState,attacker,target,options);
    options = questSkills.attackOptions(attacker, options);
    const spell = questSkills.spell(battleState, attacker, target, options);
    if (spell) return spell;
    target = expansion.target(battleState, attacker, target, options);
    const friendlyFire = teamOf(battleState,attacker).includes(target);
    if (!friendlyFire) target = maybeRedirectTarget(battleState, attacker, target);
    expansion.incoming(battleState, target, attacker);
    ensureRuntime(attacker).lastFacingEnemy = target;

    triggerId(battleState, getEffectivePassiveCardId(attacker), 'beforeAttack', attacker, { target, attacker, sourceCardId: cardIdOf(attacker), options });

    const effectiveTarget = ensureRuntime(attacker).overrideTarget && isAlive(ensureRuntime(attacker).overrideTarget)
      ? ensureRuntime(attacker).overrideTarget
      : target;
    ensureRuntime(attacker).overrideTarget = null;
    target = effectiveTarget;
    ({target,options}=stretchTarget(battleState,attacker,target,options));

    markAttackTarget(battleState,attacker,target,options);
    champions.beforeAttack(battleState, attacker, target, options);
    expansion.beforeAttack(battleState, attacker, target, options);
    if(champions.id(attacker)==='tsukuyomi'&&champions.state(attacker).mode==='naruto'&&champions.state(attacker).modeAttacks%3===0)options={...options,specialAttack:true};
    if (!isAlive(attacker)) return { hit: false, killed: false, damage: 0 };
    if(ensureRuntime(attacker).nextAttackMultiplier>1||ensureRuntime(attacker).magicMode||options.questAction)options={...options,specialAttack:true};
    const dodgeChance = getDodgeChance(target, attacker, battleState, options);
    const dodgeRoll = Math.random();
    if (dodgeChance > 0 && dodgeRoll < dodgeChance) {
      ensureRuntime(attacker).lastCrit = false;
      ensureRuntime(attacker).lastDodge = false;
      safeLog(`[DODGE] ${target.display?.name || cardOf(target)?.name || 'Enemy'} dodged ${attacker.display?.name || 'the attack'} (${Math.round(dodgeChance * 100)}%).`, 'dodge', target, battleState);
      // Preview the avoided hit without consuming the attacker's one-shot
      // modifiers. Dodge happens before the critical roll, so this is the
      // pending non-critical damage, including skill and runtime multipliers.
      const preview = { ...attacker, passiveState: { ...ensureRuntime(attacker) } };
      preview.cardState = preview.passiveState;
      let incomingDamage = computeWeakenedAtk(attacker) * passiveAttackMultiplier(preview, target, battleState, options);
      incomingDamage *= questSkills.multiplier(attacker, target) * expansion.multiplier(attacker, target, battleState) * champions.multiplier(attacker, target, options) * attackSkillFactor(attacker,options);
      if (champions.state(attacker).heresy > 0) incomingDamage *= .91;
      incomingDamage = elementDamage(attacker, target, (incomingDamage+yuno.nextDamage(attacker,false))*yuno.offensive(attacker,target));
      onDodge(battleState, target, attacker, { chainDepth: options.chainDepth || 0, incomingDamage:incomingDamage*(options.stretchyScale??1), meta:options });
      champions.afterAttack(battleState, attacker, target, { damage: 0, critical: false, hit: false }, options);
      expansion.afterAttack(battleState, attacker, target, { damage: 0, critical: false, hit: false }, options);
      raidSecrets.afterAttack(battleState, attacker, target, { damage: 0, critical: false, hit: false, attackDamage: incomingDamage }, options);
      questSkills.afterAttack(battleState, attacker, target, {damage:0,hit:false}, options);
      yuno.afterAttack(battleState,attacker,target,{damage:0,hit:false},options);
      requiem.after(battleState,attacker,target,{damage:0,hit:false},options);
      return { hit: false, dodged: true, killed: false, damage: 0 };
    }

    if (shouldReflectPassiveAttack(target, attacker, options)) {
      const reflected = Math.max(1, Math.floor((Number(attacker.atk) || 1) * 0.50));
      const result = damageUnit(battleState, target, attacker, reflected, { passiveAttack: true, passiveBypass: true });
      safeLog(`[PASSIVE] ${target.display?.name || 'Asta'} reflected a passive attack for ${reflected.toLocaleString('en-US')} damage.`, 'passive', target, battleState);
      questSkills.afterAttack(battleState, attacker, target, {...result,hit:true,reflected:true}, options);
      yuno.afterAttack(battleState,attacker,target,{...result,hit:false,reflected:true},options);
      requiem.after(battleState,attacker,target,{...result,hit:false},options);
      return { hit: true, reflected: true, critical: false, killed: result.killed, damage: result.damage };
    }

    if (champions.state(attacker).heresy > 0 && Math.random() < .03) {
      expansion.afterAttack(battleState,attacker,target,{hit:false,damage:0},options);
      questSkills.afterAttack(battleState,attacker,target,{hit:false,damage:0},options);
      yuno.afterAttack(battleState,attacker,target,{hit:false,damage:0},options);
      requiem.after(battleState,attacker,target,{hit:false,damage:0},options);
      return { hit:false,missed:true,damage:0 };
    }
    const critStats = getCritStats(attacker);
    const critical = options.forceCritical || Math.random() < critStats.chance;
    const baseAttack = computeWeakenedAtk(attacker);
    let multiplier = passiveAttackMultiplier(attacker, target, battleState, options) * requiem.multiplier(attacker);
    multiplier *= attackSkillFactor(attacker,options);
    if (critical) multiplier *= critStats.multiplier;

    if (options.isFollowUp && getEffectivePassiveCardId(attacker) === 'kamen-rider-kabuto') {
      setStatus(target, 'stunTurns', 1, attacker);
    }

    multiplier *= champions.multiplier(attacker, target, { ...options, critical }) * expansion.multiplier(attacker, target, battleState) * questSkills.multiplier(attacker, target);
    if (champions.state(attacker).heresy > 0) multiplier *= .91;
    const passiveFactor=critical?multiplier/critStats.multiplier:multiplier;
    if(journal?.active(battleState)&&Math.abs(passiveFactor-1)>1e-9)safeLog('[PASSIVE] '+(attacker.display?.name||attacker.card?.name||'Unit')+' · '+journalSkill(attacker)+' attack modifier ×'+Number(passiveFactor.toFixed(3))+' (before element and defense).','passive',attacker,battleState);
    let rawDamage = Math.max(attacker.sandboxAllowZeroAttack ? 0 : 1, Math.floor(baseAttack * multiplier + yuno.nextDamage(attacker)));
    const attackDamage = rawDamage;
    rawDamage=Math.floor(rawDamage*yuno.offensive(attacker,target));
    rawDamage = elementDamage(attacker, target, rawDamage);
    // damageUnit is the single authoritative damage-reduction pass.
    rawDamage = Math.max(attacker.sandboxAllowZeroAttack ? 0 : 1, Math.floor(rawDamage));

    const previousHp = Math.max(0, Number(target.hp) || 0);
    target.hpBeforeDeath = previousHp;

    let result = { damage: 0, killed: false };
    if (raidSecrets.block(battleState, attacker, target, options)) { requiem.after(battleState,attacker,target,{hit:false,damage:0},options); expansion.afterAttack(battleState,attacker,target,{hit:false,damage:0},options); questSkills.afterAttack(battleState,attacker,target,{hit:false,damage:0},options); ensureCurrentIndices(battleState); return { hit: false, damage: 0, killed: false, raidBlocked: true, target, attacker }; }
    const fatalityPrevented = !options.stretchyScale && previousHp > 0 && rawDamage >= previousHp && tower200.offensive(battleState,attacker,target)===1 && relic.attackMultiplier(attacker,options)===1 && !deferFatality(battleState, target)&&!godValley.shouldDefer(battleState,attacker,target,options)
      ? onFatalityAttempt(battleState, target, attacker, rawDamage, options)
      : false;

    if (!fatalityPrevented) {
      result = damageUnit(battleState, attacker, target, rawDamage, { ...options, potentialDamageApplied:true, passiveAttack: Boolean(options.passiveAttack), passiveBypass: Boolean(options.passiveBypass), raidBlockChecked: true, elementApplied: true, dodgeChecked: true, yunoDamageApplied:true, ...(battleState.mode==='ball-arena'?{ballCritical:critical}:{}) });
      result.critical = critical;
      result.hit = true;
    } else {
      // Some survival passives leave the target at lower HP without using
      // damageUnit(). Count that actual loss once, never the prevented hit.
      recordBattleDamage(battleState, attacker, target, previousHp,battleState.mode==='ball-arena'?{...(currentDamageMeta||{}),ballCritical:critical}:currentDamageMeta||{});
      result = { damage: 0, killed: false, preventedFatality: true, critical, hit: true };
    }

    if (result.absorbed) {
      const outcome={hit:false,damage:0,absorbed:true};
      champions.afterAttack(battleState,attacker,target,outcome,options);
      expansion.afterAttack(battleState,attacker,target,outcome,options);
      raidSecrets.afterAttack(battleState,attacker,target,{...outcome,attackDamage},options);
      questSkills.afterAttack(battleState,attacker,target,outcome,options);
      yuno.afterAttack(battleState,attacker,target,outcome,options);
      requiem.after(battleState,attacker,target,outcome,options);
      ensureCurrentIndices(battleState);return {...result,hit:false,target,attacker};
    }
    if (result.reflected || result.dodged) { requiem.after(battleState,attacker,target,{...result,hit:false},options); yuno.afterAttack(battleState,attacker,target,{...result,hit:false},options);ensureCurrentIndices(battleState); return {...result,hit:false,target,attacker}; }
    if (result.raidBlocked||result.immune||result.invincible||result.missed||result.skipped) { requiem.after(battleState,attacker,target,{hit:false,damage:0},options); questSkills.afterAttack(battleState,attacker,target,{hit:false,damage:0},options); ensureCurrentIndices(battleState); return { ...result, hit: false, target, attacker }; }

    ensureRuntime(attacker).lastCrit = critical;

    const displayedDamage = Math.max(0, result.damage);
    if (critical) {
      safeLog(`[CRITICAL HIT!] ${attacker.display?.name || cardOf(attacker)?.name || 'Unit'} dealt ${displayedDamage.toLocaleString('en-US')} damage.`, 'critical');
    } else {
      safeLog(`${attacker.display?.name || cardOf(attacker)?.name || 'Unit'} dealt ${displayedDamage.toLocaleString('en-US')} damage.`, options.isCounter ? 'passive' : '');
    }
    host.showBattleFloatingText?.(target, `${critical ? '✦ CRIT ' : ''}-${displayedDamage.toLocaleString('en-US')}`, 'damage');

    // A successful hit breaks consecutive-dodge streaks (The Flash).
    ensureRuntime(target).dodgeStreak = 0;
    onHitTaken(battleState, target, attacker, { hit: true, damage: champions.id(target) || result.shielded || questSkills.ids.has(getEffectivePassiveCardId(target)) ? result.damage : result.damage || rawDamage, critical, options });
    const livingBeforeHitEffects = isAlive(target);
    applyHitEffects(battleState, attacker, target, { ...result, critical, hit: true, isFollowUp: Boolean(options.isFollowUp), chainDepth: Number(options.chainDepth) || 0 });
    if (livingBeforeHitEffects && !isAlive(target)) result.killed = true;
    dragon.critical(battleState,attacker,target,{...result,critical,hit:true},options);
    ragna.critical(battleState,attacker,target,{...result,critical,hit:true});
    champions.afterAttack(battleState, attacker, target, { ...result, critical, hit: true }, options);
    expansion.afterAttack(battleState, attacker, target, { ...result, critical, hit: true }, options);
    raidSecrets.afterAttack(battleState, attacker, target, { ...result, critical, hit: true, attackDamage }, options);

    if (result.killed) {
      onKill(battleState, attacker, target, { fatality: previousHp > 0 && rawDamage >= previousHp });
      onTeammateDeath(battleState, target);
      // Mahito clears one debuff if it kills an enemy below 10%.
      if (getEffectivePassiveCardId(attacker) === 'mahito' && (Number(target.hpBeforeDeath) || 0) < (Number(target.maxHp) || 1) * 0.10) {
        const ar = ensureRuntime(attacker);
        ar.soul = Math.max(0, ar.soul);
      }
    }

    questSkills.afterAttack(battleState,attacker,target,result,options);
    alucard.applyBleed(battleState,attacker,target,{...result,hit:true});
    yuno.afterAttack(battleState,attacker,target,{...result,hit:true},options);
    requiem.after(battleState,attacker,target,result,options);

    // Build/refresh dynamic indices after AOE or clone/revive actions.
    ensureCurrentIndices(battleState);

    return {
      ...result,
      critical,
      hit: true,
      target,
      attacker
    };
  }

  function resolveActiveTurnControl(battleState, attacker) {
    ensureCurrentIndices(battleState);

    // Domain disables one full attack cycle for both sides.
    if (battleState?.passiveDomain?.skipAttacksRemaining > 0) {
      battleState.passiveDomain.skipAttacksRemaining -= 1;
      const status=(battleState.mode==='ball-arena'||phases.standard(battleState))?tickStatusEffects(battleState,attacker):null;
      safeLog(`[PASSIVE] Dimensional Domain disables attacks for this turn.`, 'passive');
      return { skipped: true, reasons:['Dimensional Domain',...(status?.reasons||[])] };
    }

    requiem.cleanse(battleState,attacker);
    const skipTensura=tensura.beforeControl(battleState,attacker);
    const skipAkatsuki = akatsuki.skipTurn(battleState,attacker);
    const skipGodspeed = grimoire.skipTurn(attacker);
    const actorStatus = tickStatusEffects(battleState, attacker);
    if(skipTensura||skipAkatsuki||skipGodspeed){
      if(skipGodspeed)safeLog('[PASSIVE] Godspeed skips this attack turn after dodging.', 'status',attacker,battleState);
      return {skipped:true,reasons:[...(actorStatus.reasons||[]),...(skipTensura?['Hypnosis']:[]),...(skipAkatsuki?['Technique cooldown']:[]),...(skipGodspeed?['Godspeed recovery']:[])]};
    }
    return actorStatus;
  }

  function resolvePassiveTurnEffects(battleState, attacker) {
    const all = phaseUnits(battleState);
    for (const unit of all) {
      if (!isAlive(unit)) continue;
      const isAttacker = unit === attacker;
      const id = getEffectivePassiveCardId(unit);
      const runtime = ensureRuntime(unit);
      runtime.lastTurnAttacked = isAttacker;

      if (!isAttacker) {
        const allyTurn=battleState.mode!=='ball-arena'||teamOf(battleState,unit).includes(attacker);
        if (allyTurn && id === 'bulma' && Math.random() < potentialRate(unit,0.10) && sourcePassiveAllowed(attacker, unit)) {
          ensureRuntime(attacker).nextAttackIsBuffed = potential(unit,.30);
          safeLog(`[PASSIVE] ${unit.display?.name || 'Bulma'} buffed the next attacking ally by 30%.`, 'passive');
        }

        if (allyTurn && id === 'senku') {
          for (const ally of alliesOf(battleState, unit, true)) {
            heal(ally, (Number(ally.maxHp) || 0) * 0.025, 'CHEMISTRY (2.5% MAX HP)', battleState, unit);
          }
        }

        if (id === 'piccolo' && battleState.mode!=='ball-arena') {
          runtime.buffStacks += watch.resource(unit,1);
          addActiveTag(unit, `AURA FARMER x${runtime.buffStacks}`);
        }
      }

      if(battleState.mode==='ball-arena'&&id==='piccolo'&&runtime.lastAuraTick!==battleState.turnCount){
        const count=getCardAttackCount(unit);
        if(count===(runtime.lastAuraAttacks||0))runtime.buffStacks+=watch.resource(unit,1);
        runtime.lastAuraTick=battleState.turnCount;runtime.lastAuraAttacks=count;
        addActiveTag(unit,'AURA FARMER x'+runtime.buffStacks);
      }

      // Passive effects that are evaluated every combat turn.
      if (id === 'peashooter' && isAttacker) {
        const hpRatio = (Number(unit.hp) || 0) / Math.max(1, Number(unit.maxHp) || 1);
        if (hpRatio < 0.30) {
          heal(unit, (Number(unit.maxHp) || 0) * 0.05, 'PLANT', battleState, unit);
        }
      }

      if (id === 'builderman' && isAttacker) {
        grantBuilderTowerOnTurn(battleState, unit);
      }

      if (id === 'weather-report' && isAttacker && passiveOwnTurns(battleState,unit)>0&&passiveOwnTurns(battleState,unit)%3===0) {
        const shield = Math.max(1, Math.floor((Number(unit.maxHp) || 1) * 0.30));
        runtime.weatherShield = shield;
        runtime.weatherShieldExpiresAt = passiveOwnTurns(battleState,unit)+1;
        addShield(unit, shield, 'weather');
        safeLog(`[PASSIVE] ${unit.display?.name || 'Weather Report'} created a weather shield for 1 turn.`, 'passive');
      }
      if (isAttacker && runtime.weatherShield > 0 && runtime.weatherShieldExpiresAt > 0 && passiveOwnTurns(battleState,unit)>=runtime.weatherShieldExpiresAt) {
        runtime.weatherShield = 0;
        if (runtime.shieldKind === 'weather') {
          yuno.clearLegacyShield(unit);
          runtime.shieldKind = '';
          removeActiveTag(unit, 'weather-shield');
          safeLog(`[PASSIVE] ${unit.display?.name || 'Weather Report'} weather shield expired.`, 'passive');
        }
        runtime.weatherShieldExpiresAt = 0;
      }

      if (id === 'kaguya' && battleState.passiveDomain?.owner === unit && battleState.passiveDomain.turns > 0 &&
        (battleState.mode!=='ball-arena'||battleState.passiveDomain.lastTick!==battleState.turnCount)) {
        if(battleState.mode==='ball-arena')battleState.passiveDomain.lastTick=battleState.turnCount;
        const enemies = enemiesOf(battleState, unit);
        for (const enemy of enemies) {
          damageUnit(battleState, unit, enemy, getBaseAtk(unit), { specialAttack: true, passiveAttack: true, passiveBypass: true, outOfTurnPassive: true });
        }
        if (battleState.mode!=='ball-arena'&&battleState.passiveDomain.turns === 3) {
          battleState.passiveDomain.skipAttacksRemaining = 2;
        }
        battleState.passiveDomain.turns -= 1;
        if (battleState.passiveDomain.turns <= 0) {
          battleState.passiveDomain = null;
          removeActiveTag(unit, 'dimensional-domain');
        }
      }

      if (id === 'toshiro' && isAttacker && passiveOwnTurns(battleState,unit)>=5 && !runtime.toshiroBuff) {
        runtime.toshiroBuff = true;
        applyPermanentAtkBonus(unit, 0.50, 'TOSHIRO +50% ATK');
        safeLog(`[PASSIVE] ${unit.display?.name || 'Toshiro'} gained +50% ATK from its fifth own turn onward.`, 'passive');
      }

      if (id === 'homura-akemi' && isAttacker && runtime.homuraPending) {
        runtime.homuraPending = 0;
        const enemy = firstLiving(enemyTeamOf(battleState, unit), 0);
        if (enemy && sourcePassiveAllowed(enemy, unit)) {
          setStatus(enemy, 'freezeTurns', 5, unit);
          safeLog(`[PASSIVE] ${unit.display?.name || 'Homura Akemi'} froze the enemy for 5 turns after healing through 60% HP.`, 'passive');
        }
      }

      if (id === 'asta-demon' && isAttacker && runtime.magicMode === 'Demon Dweller') {
        runtime.damageReductionPct = 0.15;
      }

      if (id === 'mahoraga' && runtime.lastFacingEnemy && runtime.lastFacingEnemy !== firstLiving(enemyTeamOf(battleState, unit), 0)) {
        runtime.damageReductionPct = 0;
        runtime.absorbedOpponentId = null;
      }

      if (id === 'doppio') {
        addActiveTag(unit, `FROG ${runtime.buffStacks * 20}%`);
      }

      // Clear one-turn/short debuffs after their duration naturally expires.
      if (isAttacker&&!passiveScopes.get(unit)?.copy && runtime.weakenAttackTurns > 0) {
        runtime.weakenAttackTurns -= 1;
        if (runtime.weakenAttackTurns <= 0) runtime.weakenAttackPct = 0;
      }

      // Active passive-state labels.
      if (runtime.stunTurns > 0) addActiveTag(unit, `STUN ${runtime.stunTurns}`);
      else removeActiveTag(unit, 'STUN');
      if (runtime.freezeTurns > 0) addActiveTag(unit, `FREEZE ${runtime.freezeTurns}`);
      else removeActiveTag(unit, 'FREEZE');
    }
  }

  function advanceSideIndex(battleState, side) {
    const teamKey = side === 'player' ? 'playerTeam' : 'enemyTeam';
    const indexKey = side === 'player' ? 'playerIndex' : 'enemyIndex';
    const team = battleState?.[teamKey] || [];
    if (!team.length) return null;
    const current = Number(battleState[indexKey] || 0);
    for (let offset = 1; offset <= team.length; offset += 1) {
      const index = (current + offset) % team.length;
      if (isAlive(team[index])) {
        battleState[indexKey] = index;
        return team[index];
      }
    }
    const fallback = firstLiving(team, 0);
    if (fallback) battleState[indexKey] = team.indexOf(fallback);
    return fallback;
  }

  function checkBattleWinner(battleState) {
    const includeReserves = battleState?.sandbox === true || battleState?.mode === 'sandbox' || battleState?.mode === 'tower' || battleState?.mode === 'rift' || battleState?.mode === 'raid' || battleState?.mode === 'boss-event' || battleState?.mode === 'spooky-hunt' || battleState?.mode === 'infinity' || battleState?.mode === 'portal' || Boolean(window.TimeTrialSystem?.isMode(battleState?.mode));
    if (isTeamDefeated(battleState?.enemyTeam, includeReserves)) return 'player';
    if (isTeamDefeated(battleState?.playerTeam, includeReserves)) return 'enemy';
    return null;
  }

  function startActorTurn(battleState,attacker){
    godValley.syncAuras(battleState);
    content.turnStart(battleState,attacker);bleach.startTurn(battleState);sins.startTurn(battleState,attacker);
    baller.ownStart(battleState,attacker);gomen.ownStart(battleState,attacker);
    akatsuki.startTurn(battleState,attacker);titan.turn(battleState,attacker);
    mourner.turn(battleState,attacker);
    enten.startTurn(battleState,attacker);
    tower200.startTurn(battleState,attacker);
    dragon.startTurn(battleState,attacker);
    shibuya.startTurn(battleState,attacker,battleState.turn);
    if(!isAlive(attacker))return {skipped:true,reasons:['Defeated before the attack']};
    spooky.startTurn(battleState,attacker,battleState.turn);
    fate.startTurn(battleState,attacker,battleState.turn);
    requiem.turn(battleState);
    questSkills.turn(battleState);
    expansion.turn(battleState);
    champions.turn(battleState, attacker);
    raidSecrets.turn(battleState);
    resolvePassiveTurnEffects(battleState, attacker);
    const control = resolveActiveTurnControl(battleState, attacker);
    return control;
  }

  function resolveHypnosis(bs,u,v){
    if(godValley.blocked(bs,u,'hypnosisTurns'))return v;
    v=sins.hypnosisTarget(bs,u,v);v=akatsuki.hypnosisTarget(bs,u,v);v=spooky.hypnosisTarget(bs,u,v);
    return shibuya.hypnosisTarget(bs,u,expansion.hypnosisTarget(bs,u,v));
  }
  function resolveBaseTurn(battleState) {
    if (!battleState || battleState.finished) return { ended: true, winner: null };

    ensureCurrentIndices(battleState);
    battleState.turnCount = battleState.mode==='auto-chess'?Math.max(Number(battleState.turnCount)||0,Math.floor((battleState.tactical?.time||0)/(window.SpatialCombat?.TURN_SECONDS||1.35))+1):Math.max(0, Number(battleState.turnCount ?? battleState.turnCounter) || 0) + 1;
    battleState.turnCounter = battleState.turnCount;

    const attacker = battleState.turn === 'player'
      ? firstLiving(battleState.playerTeam, battleState.playerIndex)
      : firstLiving(battleState.enemyTeam, battleState.enemyIndex);
    if (!attacker) {
      const winner = checkBattleWinner(battleState);
      return { ended: Boolean(winner), winner };
    }

    if (battleState.turn === 'player') {
      battleState.playerIndex = battleState.playerTeam.indexOf(attacker);
    } else {
      battleState.enemyIndex = battleState.enemyTeam.indexOf(attacker);
    }

    const actingSide=battleState.turn;
    const control=startActorTurn(battleState,attacker);
    if(control.skipped||!isAlive(attacker)){
      phases.record(battleState,attacker,actingSide,'skipped',control.reasons?.length?control.reasons:[!isAlive(attacker)?'Defeated before the attack':'Incapacitated']);
      battleState.turn=actingSide==='player'?'enemy':'player';
      if(battleState.mode==='infinity')battleState.infinity.turnAdvanced=true;
      const winner=checkBattleWinner(battleState);
      return {ended:Boolean(winner),winner};
    }

    let target = battleState.turn === 'player'
      ? firstLiving(battleState.enemyTeam, battleState.enemyIndex)
      : firstLiving(battleState.playerTeam, battleState.playerIndex);
    if (!target) {
      const winner = checkBattleWinner(battleState);
      return { ended: Boolean(winner), winner };
    }

    const previousPlayer = battleState.player;
    const previousEnemy = battleState.enemy;
    const previousPlayerIndex = Number(battleState.playerIndex) || 0;
    const previousEnemyIndex = Number(battleState.enemyIndex) || 0;

    target = resolveHypnosis(battleState,attacker,target);
    if(battleState.tactical?.sailing)battleState.tactical.onAction?.(attacker);
    const attack=performAttack(battleState, attacker, target, { chainDepth: 0 });
    if(phases.standard(battleState)){
      const kind=attack?.charging?'charging':attack?.trainingDummy?'waiting':attack?.skipped?'skipped':attack?.missed||attack?.dodged?'missed':'acted';
      const reasons=attack?.turnReason?[attack.turnReason]:attack?.charging?['Charging a passive skill']:attack?.trainingDummy?['Training target has no attack']:attack?.skipped?['Incapacitated or passive recovery']:attack?.dodged?['Target dodged']:attack?.missed?['Attack missed']:[];
      phases.record(battleState,attacker,actingSide,kind,reasons);
    }

    let winner = checkBattleWinner(battleState);
    if (winner) return { ended: true, winner };

    // Sequential gauntlet: keep the current frontline in place until that
    // exact unit dies. Only then promote the next living lineup position.
    ensureCurrentIndices(battleState);
    const currentPlayerIndex = Number(battleState.playerIndex) || 0;
    const currentEnemyIndex = Number(battleState.enemyIndex) || 0;
    if (currentPlayerIndex !== previousPlayerIndex && !isAlive(previousPlayer)) {
      safeLog(`[GAUNTLET] Player position ${previousPlayerIndex + 1} was defeated. Position ${currentPlayerIndex + 1} enters the arena.`, 'status', 'player');
    }
    if (currentEnemyIndex !== previousEnemyIndex && !isAlive(previousEnemy)) {
      safeLog(`[GAUNTLET] Enemy position ${previousEnemyIndex + 1} was defeated. Position ${currentEnemyIndex + 1} enters the arena.`, 'status', 'enemy');
    }

    battleState.turn = battleState.requiemExtraSide || (battleState.turn === 'player' ? 'enemy' : 'player');
    delete battleState.requiemExtraSide;
    if(battleState.mode==='infinity')battleState.infinity.turnAdvanced=true;
    ensureCurrentIndices(battleState);

    winner = checkBattleWinner(battleState);
    return { ended: Boolean(winner), winner };
  }

  function endActorTurn(battleState,actor,actedSide){
    champions.endTurn(battleState, actor);
    raidSecrets.endTurn(battleState);
    expansion.endTurn(battleState, actor);
    questSkills.endTurn(battleState, actor);
    grimoire.endTurn(battleState);
    yuno.endTurn(battleState);
    reagan.endTurn(battleState,actor,actedSide);
    spooky.endTurn(battleState,actor);
    gomen.endTurn(battleState,actor);
    shibuya.endTurn(battleState,actor);
    akatsuki.endTurn(battleState,actor);titan.endTurn(actor);
    mourner.endTurn(battleState);baller.ownEnd(battleState,actor);sins.endTurn(battleState,actor);tensura.onTurnEnd(battleState,actor);bleach.endTurn(battleState,actor);content.turnEnd(battleState,actor);relic.turnEnd(battleState,actor);
  }

  function resolveTurnBody(battleState) {
    if (!battleState || battleState.finished) return { ended: true, winner: null };
    if(battleState.mode==='infinity')battleState.infinity.turnAdvanced=false;
    expireFirstHumanCopies(battleState);
    ensureCurrentIndices(battleState);
    const actedSide=battleState.turn;
    const actor = actedSide === 'player' ? battleState.player : battleState.enemy;
    const resolution = resolveBaseTurn(battleState);
    endActorTurn(battleState,actor,actedSide);
    expireFirstHumanCopies(battleState,true);
    flushAmazingWorld(battleState);
    ensureCurrentIndices(battleState);
    const winner = checkBattleWinner(battleState);
    return winner ? { ended: true, winner } : { ended: false, winner: null };
  }

  function resolveTurn(battleState){
    if(!battleState||battleState.finished)return {ended:true,winner:null};
    ensureCurrentIndices(battleState);const actor=battleState.turn==='enemy'?battleState.enemy:battleState.player;
    if(!actor){const winner=checkBattleWinner(battleState);return {ended:Boolean(winner),winner};}
    content.lastHero(battleState,teamOf(battleState,actor));
    const previous=statusSource;statusSource=actor;try{return traced(battleState,actor,()=>phases.withTurn(battleState,actor,()=>resolveTurnBody(battleState)));}finally{statusSource=previous;advanceTimedEffects(battleState);}
  }
  function getPassiveStatusBadges(unit, options = {}) {
    if (!unit) return [];
    const runtime = ensureRuntime(unit);
    const passive = getPassive(unit);
    const badges = [...champions.badges(unit),...spooky.badges(unit),...gomen.badges(unit),...shibuya.badges(unit),...ragna.badges(unit),...enten.badges(unit),...mourner.badges(unit),...akatsuki.badges(unit),...titan.badges(unit),...baller.badges(activeCombat,unit),...sins.badges(activeCombat,unit),...tensura.badges(unit),...bleach.badges(unit),...content.badges(unit),...godValley.badges(activeCombat,unit)];
    if (questSkills.id(unit) === 'frieren') badges.push({icon:'✦',label:`MANA ${questSkills.state(unit).mana}%`,tone:'passive',category:'passive'});
    if (questSkills.id(unit) === 'sung-jin-woo') badges.push({icon:'✦',label:`SYSTEMS ${questSkills.state(unit).bonus.toUpperCase()} • ${questSkills.state(unit).clones.filter(isAlive).length} Shadows`,tone:'passive',category:'passive'});
    if (questSkills.id(unit) === 'alexander-anderson' && questSkills.state(unit).lowHpUsed) badges.push({icon:'✦',label:'CRUCIFIX',tone:'passive',category:'passive'});
    if(!mimicProtected(unit)&&runtime.grimoire?.copies?.length){
      const copies=runtime.grimoire.copies.filter(c=>!c.expired&&!runtime.spookyStolenPassives?.[c.id]);
      if(hasPassive(unit,'boss-event-lucius'))badges.push({icon:'✦',label:`ALL GRIMOIRE ${1+copies.length}/5`,tone:'passive',category:'passive'});
      else if(copies.length)badges.push({icon:'♢',label:'BORROWED: '+copies.map(c=>PASSIVE_DEFINITIONS[c.id]?.name||c.id).join(' + '),tone:'stolen',category:'passive'});
    }
    if (alucard.active(unit)) badges.push({icon:"🩸",label:`HERMES • ${getCardAttackCount(unit)} attacks • ${alucard.state(unit).clones.filter(isAlive).length}/3 Clones`,tone:"passive",category:"passive"});
    if (isBleeding(unit)) badges.push({ icon: '🩸', label: 'BLEED • HEAL BLOCKED', tone: 'bleed', category: 'status', status: 'Anti-heal' });
    const atkDisplayPct = Math.round((Math.max(0, Number(runtime.displayAtkBonusPct) || 0) + Math.max(0, Number(runtime.temporaryAtkBonusPct) || 0)) * 100);
    const hpDisplayPct = Math.round((Math.max(0, Number(runtime.displayHpBonusPct) || 0) + Math.max(0, Number(runtime.temporaryMaxHpBonusPct) || 0) + spooky.hpBonus(unit)) * 100);
    const flatAtkDisplay = Math.max(0, Math.round(Number(runtime.flatAtkBonusDisplay) || 0));
    if (atkDisplayPct > 0) badges.push({ icon: '⚔', label: `+${atkDisplayPct}% ATK`, tone: 'buff', category: 'buff', status: 'Active' });
    if (flatAtkDisplay > 0) badges.push({ icon: '⚔', label: `+${flatAtkDisplay.toLocaleString('en-US')} ATK`, tone: 'buff', category: 'buff', status: 'Active' });
    if (hpDisplayPct > 0) badges.push({ icon: '❤', label: `+${hpDisplayPct}% MAX HP`, tone: 'buff', category: 'buff', status: 'Active' });
    if (runtime.nextAttackMultiplier > 1) badges.push({ icon: '⚡', label: `NEXT x${Number(runtime.nextAttackMultiplier).toFixed(2)}`, tone: 'buff', category: 'buff', status: 'Triggered' });
    if (runtime.nextAttackIsBuffed) badges.push({ icon: '✦', label: 'NEXT +'+Math.round((runtime.nextAttackIsBuffed===true?.30:runtime.nextAttackIsBuffed)*1000)/10+'% ATK', tone: 'buff', category: 'buff', status: 'Active' });
    if (runtime.nextAttackBonus > 0) badges.push({ icon: '✦', label: `NEXT +${Math.round(runtime.nextAttackBonus * 100)}%`, tone: 'buff', category: 'buff', status: 'Active' });

    if (runtime.lastCrit) badges.push({ icon: '✦', label: 'CRIT', tone: 'crit' });
    const watchRemaining=relic.watchTurns(activeCombat,unit);
    if(watchRemaining>0)badges.push({icon:'◆',label:`ALIEN WATCH · ${watchRemaining}t`,tone:'buff'});
    if (runtime.berserker) badges.push({ icon: '⚡', label: 'BERSERKER', tone: 'rage' });
    if (runtime.kuugaForm) badges.push({ icon: '◈', label: `KUUGA ${runtime.kuugaForm.toUpperCase()}`, tone: 'form' });
    if (runtime.auraStacks) badges.push({ icon: '◎', label: `AURA ${runtime.auraStacks}/5`, tone: 'aura' });
    if (runtime.slimePoints) badges.push({ icon: '●', label: `SLIME ${runtime.slimePoints}`, tone: 'slime' });
    const burnList = Array.isArray(runtime.burn) ? runtime.burn : [];
    if (burnList.length) {
      const turns = burnList.reduce((max, effect) => Math.max(max, Math.floor(Number(effect?.turns) || 0)), 0);
      badges.push({ icon: '🔥', label: `BURN x${burnList.length}${turns ? ` (${turns}t)` : ''}`, tone: 'burn', category: 'status', status: 'Active' });
    }
    const bleedList = Array.isArray(runtime.bleed) ? runtime.bleed : [];
    if (bleedList.length) {
      const turns = bleedList.reduce((max, effect) => Math.max(max, Math.floor(Number(effect?.turns) || 0)), 0);
      badges.push({ icon: '🩸', label: `BLEED x${bleedList.length}${turns ? ` (${turns}t)` : ''}`, tone: 'bleed', category: 'status', status: 'Active' });
    }
    if (runtime.shield > 0) badges.push({ icon: '⬡', label: `${runtime.shieldKind || 'SHIELD'} ${Math.round(runtime.shield).toLocaleString('en-US')}`, tone: 'shield', category: 'status', status: 'Active' });
    if (runtime.invincibleTurns > 0 || jackpotTurns(unit) > 0) badges.push({ icon: '◆', label: 'INVINCIBLE', tone: 'invincible', category: 'status', status: 'Active' });
    if (runtime.immuneTurns > 0) badges.push({ icon: '✦', label: `IMMUNE ${runtime.immuneTurns}`, tone: 'shield', category: 'status', status: 'Active' });
    if (runtime.passiveDisabled) badges.push({ icon: '⊘', label: 'PASSIVE OFF', tone: 'debuff', category: 'status', status: 'Disabled' });
    if (runtime.freezeTurns > 0) badges.push({ icon: '❄', label: `FREEZE ${runtime.freezeTurns}`, tone: 'freeze', category: 'status', status: 'Active' });
    if (runtime.stunTurns > 0) badges.push({ icon: '✚', label: `STUN ${runtime.stunTurns}`, tone: 'stun', category: 'status', status: 'Active' });
    if (runtime.snailTurns > 0) badges.push({ icon: '🐌', label: `SNAIL ${runtime.snailTurns}`, tone: 'freeze', category: 'status', status: 'Active' });
    if (runtime.damageReductionPct > 0) {
      const turns = Math.max(0, Math.floor(Number(runtime.damageReductionTurns) || 0));
      badges.push({ icon: '⛨', label: `${Math.round(potential(unit,runtime.damageReductionPct) * 100)}% REDUCE${turns ? ` (${turns}t)` : ''}`, tone: 'guard', category: 'status', status: 'Active' });
    }
    if (runtime.weakenAttackTurns > 0 && runtime.weakenAttackPct > 0) badges.push({ icon: '↘', label: `-${Math.round(runtime.weakenAttackPct * 100)}% ATK`, tone: 'debuff', category: 'status', status: `Debuffed ${runtime.weakenAttackTurns}t` });
    if (runtime.magicMode) badges.push({ icon: '☯', label: runtime.magicMode.toUpperCase(), tone: 'mode' });
    const jackpot=jackpotTurns(unit);if(jackpot>0)badges.push({icon:'7',label:`JACKPOT · ${jackpot}t`,tone:'jackpot',status:'Invincible'});else if(['atk','hp'].includes(runtime.jackpotBoost)&&hasPassive(unit,'hakari-jackpot'))badges.push({icon:'7',label:`JACKPOT +77% ${runtime.jackpotBoost.toUpperCase()}`,tone:'jackpot'});
    if (runtime.effectivePassiveId && runtime.effectivePassiveId !== cardIdOf(unit)) {
      const copied = host.getCardById?.(runtime.effectivePassiveId);
      if (copied?.passive?.name) badges.push({ icon: '♢', label: `STOLEN: ${copied.passive.name}`, tone: 'stolen' });
    }
    if (runtime.lastPassiveTrigger && !badges.some(b => b.label === runtime.lastPassiveTrigger)) {
      badges.push({ icon: '★', label: runtime.lastPassiveTrigger, tone: 'passive', presentationRole:'history' });
    }
    if (!badges.length && passive?.name) badges.push({ icon: '◇', label: passive.name, tone: 'passive', presentationRole:'identity' });
    return options.all===true?badges:badges.slice(0, 5);
  }

  // Arena mode/readout adapter. A choice shown here is the one already made
  // by the native passive, except Aqua's actual pre-battle radio selection.
  function getArenaPassiveStatusBadges(unit,bs=activeCombat){
    if(!unit)return [];
    const raw=getPassiveStatusBadges(unit,{all:true}),rows=[],r=ensureRuntime(unit);
    const nameOf=u=>u?.display?.name||u?.card?.name||'';
    const add=(key,label,detail,facts=[],tone='passive')=>rows.push({key,name:label,label,icon:'✦',tone,category:'passive',detail,facts});
    function mode(key,title,selected,options,detail,replace,facts=[]){
      if(replace)for(let i=raw.length-1;i>=0;i--)if(replace(raw[i]))raw.splice(i,1);
      const choices=Object.entries(options).map(([id,label])=>({id,label,selected:id===String(selected??'')}));
      const current=choices.find(c=>c.selected)?.label||'Awaiting activation';
      rows.push({key,name:title,label:title+' · '+current,icon:'◈',tone:'form',category:'passive',detail,
        choices,choiceLabel:current,facts:[...facts, 'Selected: '+current]});
    }
    const use=id=>hasPassive(unit,id)?passiveRuntimeFor(unit,id):null;
    let v=use('tower-champion-tsukuyomi');
    if(v){
      const c=v.champion||{};
      mode('datebayo','Datebayo',c.mode,{naruto:'Naruto',sasuke:'Sasuke'},
        'The mode is rolled automatically (50/50) for each new active enemy. Naruto summons clones on every third attack; Sasuke blasts the enemy team on every second attack and can dodge.',
        b=>/^DATEBAYO\b/.test(b.label),['Living clones: '+(c.clones||[]).filter(isAlive).length,'Main attacks: '+(c.attacks||0),'Target: '+(nameOf(c.enemy)||'Awaiting opponent')]);
    }
    v=use('tower-champion-raining');
    if(v)mode('aqua-choice','Aqua',v.champion?.aqua,{hp:'Team HP',rewards:'Rewards'},bs?.enemyTeam?.includes(unit)?'The opposing Aqua rolls one bonus automatically on entry.':'Select Aqua’s bonus before starting the battle. The recorded selection remains active for this match.',null);
    v=use('sung-jin-woo');
    if(v)mode('systems-mode','Systems',v.questSkill?.bonus,{atk:'ATK +15%',hp:'HP +20%',heal:'Heal 1.5%'},'One non-stacking bonus is rolled automatically on entry and after each kill.',b=>/^SYSTEMS\b/.test(b.label),['Living shadows: '+(v.questSkill?.clones||[]).filter(isAlive).length]);
    v=use('toji');
    if(v)mode('toji-mode','Heavenly Restriction',v.gomen?.mode,{spear:'Inverted Spear',katana:'SS Katana',cloud:'Playful Cloud',chains:'Thousand Chains'},'The native passive selects a weapon mode at entry and when an enemy is defeated.',b=>/^(INVERTED SPEAR|SS KATANA|PLAYFUL CLOUD|THOUSAND CHAINS|HEAVENLY RESTRICTION)$/.test(b.label));
    v=use('the-clown');
    if(v)mode('clown-mode','The Clown',v.spooky?.mode,{haste:'Haste',hindred:'Hindred'},'The mode changes automatically on entry and when an enemy is defeated.',b=>/^(HASTE|HINDRED|AWAITING IMPACT)$/.test(b.label));
    v=use('kr-kuuga');
    if(v)mode('kuuga-mode','Kuuga',v.kuugaForm,{blue:'Blue',green:'Green',purple:'Purple'},'Form rotates every third primary attack. Follow-up attacks do not advance the rotation.',b=>/^KUUGA\b/.test(b.label),['Primary attacks: '+(v.kuugaOwnAttacks||0)]);
    v=use('asta-demon');
    if(v)mode('asta-mode','Demon Asta',v.magicMode,{'Demon Slayer':'Demon Slayer','Demon Dweller':'Demon Dweller'},'Each primary attack turn rolls a sword mode automatically; follow-ups retain the current mode.',b=>/^(DEMON SLAYER|DEMON DWELLER)$/.test(b.label));
    v=use('war-hammer-titan');
    if(v)mode('war-hammer-mode','War Hammer',v.titan?.mode||'base',{base:'Base',hammer:'Hammer',spear:'Spear'},'Every fifth main attack selects the next weapon mode automatically.');
    v=use('finn-the-human');
    if(v)mode('finn-sword','Adventure Sword',v.contentSkills?.['finn-the-human']?.stance||0,{0:'Golden Sword',1:'Grass Sword',2:'Demon Blood Sword'},'Finn begins with Golden Sword and rolls his next sword after each attack.',b=>/^(Golden Sword|Grass Sword|Demon Blood Sword) · NEXT$/i.test(b.label));
    v=use('zetsu')||(cardIdOf(unit)==='zetsu'?r:null);
    if(v?.akatsuki?.stance)mode('zetsu-stance','Zetsu',v.akatsuki.stance,{White:'White',Black:'Black'},'Entry rolls one form automatically. White copies enemy stats; Black sacrifices itself to empower allies.');
    v=use('pain');
    if(v||unit.akatsukiPath){const c=unit.akatsukiPath?r.akatsukiPathState:v?.akatsuki;mode('pain-path','Rinnegan',c?.path||unit.akatsukiPath,{Deva:'Deva',Asura:'Asura',Animal:'Animal',Preta:'Preta',Human:'Human',Naraka:'Naraka'},'The current Path is selected by the native passive. Deva charges for three attack turns.',b=>/^RINNEGAN\b/.test(b.label),c?.path==='Deva'?['Charge: '+(c.charge||0)+'/3']:[]);}
    v=use('mordecai-rigby');
    if(v){const c=v.contentSkills?.['mordecai-rigby']||{};mode('regular-show-mode','Regular Show',c.serious?'Serious':c.mode,{Mordecai:'Mordecai',Rigby:'Rigby',Serious:'Serious mode'},'Entry and eligible kills roll the mode automatically. Below the threshold, Serious Mode is permanent.',b=>/^(MORDECAI|RIGBY|SERIOUS MODE)\b/.test(b.label));}
    v=use('sasori');if(v)add('sasori-puppet','Puppet · '+(nameOf(v.akatsuki?.puppet)||'No eligible ally'),'The native passive prefers the living frontline ally, then chooses a replacement automatically.');
    v=use('tower-champion-eclipse');if(v)add('calamity-target','Protected · '+(nameOf(v.champion?.protected)||'No eligible ally'),'Calamity splits damage with its selected living ally. The passive chooses a replacement if required.');
    v=use('tohth');if(v?.expansion?.marked)add('tohth-mark','Marked · '+nameOf(v.expansion.marked),'The native passive marks an enemy at battle entry.');
    if(bs?.passiveDomain?.owner===unit)add('dimensional-domain','Dimensional Domain · '+bs.passiveDomain.turns+'t','The domain is activated by the passive, not by a manual button.',['Attack skips remaining: '+(bs.passiveDomain.skipAttacksRemaining||0)]);
    v=use('jogo');if(v?.shibuya?.domain)add('jogo-domain','Domain active','Jogo’s HP threshold activated the domain.');
    v=use('sukuna-shibuya');if(v?.shibuya?.domainTurns>0)add('sukuna-domain','Domain · '+v.shibuya.domainTurns+'t','The domain was activated by revival and consumes its native turns.');
    v=use('kisame-hoshigaki');if(v?.akatsuki?.domainUntil>(bs?.turnCount||0))add('kisame-domain','Water Domain · '+(v.akatsuki.domainUntil-(bs?.turnCount||0))+'t','The entry domain is active.');
    return [...rows,...raw];
  }

  // Display only actual native combat state. These counters never drive damage,
  // consume stacks, roll RNG, or run a second passive implementation.
  const BALL_ATTACK_PROGRESS=Object.freeze({
    'sasuke-kid':[3,false,'Chidori'],'gon-kid':[1,false,'First attack'],'starter-epic':[2,true,'Gum-Gum'],'kaneki-ghoul':[3,true,'Ghoul'],
    'hakari':[7,false,'Lucky Train'],'saber':[8,false,'Excalibur'],'jonathan-joestar':[9,false,'Hamon'],'starter-legendary':[5,true,'Kamehameha'],
    'madness-doctor':[2,true,'Weakening'],'viltrumite':[3,true,'Power strike'],'garp':[3,false,'Fist of Love'],'boa-hancock':[2,true,'Petrify'],
    'grimmjaw':[5,false,'Desgarron'],'whitebeard':[4,false,'Quake'],'giyu-tomioka':[5,false,'Immunity strike'],'cid-shadow':[10,true,'Atomic'],
    'weather-malevolent-king':[5,false,'Malevolent Kitchen'],'madara-lubu':[5,false,'Follow-up unlocked'],
    'boss-event-alucard':[6,false,'Hermes unlocked'],'boss-event-lucius':[5,true,'All Grimoire'],'tower-champion-wind':[2,true,'Fuuto Wind']
  });
  function getBallPassiveProgress(bs,unit){
    if(!unit)return [];
    const r=ensureRuntime(unit),rows=[],seen=new Set();
    const simple=(v)=>typeof v==='number'&&Number.isFinite(v)?Number(v.toFixed(4)):v;
    const n=v=>Number.isFinite(v)?Math.max(0,v):0;
    const add=(key,label,tone='passive',extra={})=>{
      if(!label||seen.has(key))return;seen.add(key);rows.push({key,name:extra.name||label,label:String(label),icon:extra.icon||'✦',tone,category:'passive',...extra});
    };
    const resource=(key,label,value,max,extra={})=>{
      const v=n(value);add(key,label+' '+simple(v)+(max?'/'+max:''),'passive',{name:label,detail:label+': '+simple(v)+(max?' / '+max:'')+'.',...extra});
    };
    const attacks=(key,label,value,max,repeat=true)=>{
      const count=n(value),progress=repeat?count%max:Math.min(count,max);
      resource(key,label,progress,max,{detail:repeat?'Progress toward the next '+label+' trigger. Native attack count: '+simple(count)+'.':label+' at '+max+' attacks; '+(count>=max?'threshold reached.':'native attack count: '+simple(count)+'.')});
    };
    const life=(key,label,used,max=1)=>resource(key,label,Math.max(0,max-n(used)),max,{detail:Math.max(0,max-n(used))+' of '+max+' native survival or rescue charges remaining. Conditions still apply.'});
    const timed=(key,label,value)=>{if(n(value)>0)add(key,label+' '+simple(value)+'t','form',{name:label,turns:value,detail:label+' has '+simple(value)+' native turns remaining.'});};
    // Native module badges are shared with the main arena. Keep persistent
    // custom resources, while regular statuses use getCombatStatusSummary.
    const statuses=new Set(['bleed','burn','freeze','stun','poison','fear','hypnosis','shield','hindred','invincible','guard','crit']);
    for(const b of getPassiveStatusBadges(unit,{all:true})){
      if(!b.label?.trim()||b.label===getPassiveName(unit)||statuses.has(b.tone)&&b.category==='status'||/^(BLEED|BURN|BLACK FLAME|POISON|HYPNOSIS|HYPNOTIZED|FEAR|HINDRED|CRIT|INVINCIBLE|STUN|FREEZE|SHIELD)\b/i.test(b.label)||/^[+−-]\d.*\b(?:ATK|MAX HP)\b/i.test(b.label))continue;
      if(b.label===r.lastPassiveTrigger&&!b.meter)continue;
      const key=b.key||'native:'+b.label.split(/(?:\s+[+\-−]?\d|\s*·|\s*•|\s*\/)/)[0].toLowerCase().replace(/[^a-z]+/g,'-');
      add(key,b.label,b.tone,{...b,name:b.name||b.label});
    }
    if(unit.card?.id==='tower-champion-normal'&&!seen.has('emotion')){
      const c=r.champion||{positive:50,negative:50,locked:false};
      add('emotion','EMOTION +'+simple(c.positive)+'% / −'+simple(c.negative)+'%'+(c.locked?' LOCKED':''),'passive',{name:'Emotional Meter',meter:{positive:c.positive,negative:c.negative,locked:!!c.locked}});
    }
    for(const id of new Set(passiveIds(unit))){
      const s=passiveRuntimeFor(unit,id),a=BALL_ATTACK_PROGRESS[id],c=s.champion||{},e=s.expansion||{},f=s.fate||{},sp=s.spooky||{},sh=s.shibuya||{},t=s.tower200||{},dr=s.dragon||{},ac=s.akatsuki||{},b=s.bleach||{},te=s.tensura||{},ct=s.contentSkills?.[id]||{},x=s.hextechSkills?.[id]||{},q=s.requiem||{};
      const turn=passiveOwnTurns(bs,unit,id),count=passiveAttackCountFor(unit,id);
      const progress=(label,value,max,repeat=true)=>attacks(id+':'+label,label,value,max,repeat);
      const val=(label,value,max)=>resource(id+':'+label,label,value,max);
      const timer=(label,value)=>timed(id+':'+label,label,value);
      const remaining=(label,used,max=1)=>life(id+':'+label,label,used,max);
      if(a)progress(a[2],count,a[0],a[1]);
      switch(id){
        case 'starter-common':val('First Strike %',(s.firstStrikeBonus||0)*100,100);break;
        case 'kr-kuuga':progress('Form shift',s.kuugaOwnAttacks,3);add(id+':form','FORM '+(s.kuugaForm||'BASE').toUpperCase(),'form');break;
        case 'the-flash':val('Dodge streak',s.dodgeStreak,4);break;
        case 'rimuru':val('Slime points',s.slimePoints);break;
        case 'mahito':val('Souls',s.soul);break;
        case 'meruem':val('Aura',s.auraStacks,5);break;
        case 'doppio':val('Frog stacks',s.buffStacks,100);break;
        case 'piccolo':val('Aura stacks',s.buffStacks);break;
        case 'weather-report':progress('Weather shield',turn,3);timer('Shield',Math.max(0,(s.weatherShieldExpiresAt||0)-turn));break;
        case 'builderman':val('Tower power',s.builderTowerAtk);break;
        case 'toshiro':progress('Absolute Zero',turn,5,false);break;
        case 'android-21':val('Facing attacks',s.facingTurns);timer('Sweet Destruction',s.temporaryStatsTurns);break;
        case 'yuta-okkotsu':case 'enderman':remaining('Fatal survival',s.firstFatalityUsed?1:0);break;
        case 'subaru':val('Revives',s.reviveCount);break;
        case 'dante-limbus':remaining('Ally revive',s.reviveCount);break;
        case 'uchiha-sasuke':timer('Storm Susano',s.stormTurns);break;
        case 'weather-heavenly-seraph':{const l=r.firstHumanLease;if(l?.copy)timer('Ascension copy',Math.max(0,l.expiresAtOwn-turn));else timer('Ascension cooldown',Math.max(0,(l?.readyAtOwn||0)-turn));break;}
        case 'kaguya':if(bs.passiveDomain?.owner===unit)timer('Dimensional Domain',bs.passiveDomain.turns);break;
        case 'hakari-jackpot':timer('Jackpot',jackpotTurns(unit,bs));break;
        case 'tower-champion-sugar':val('Candy',c.candies,100);timer('Reversion',c.reverting);break;
        case 'tower-champion-reaper':progress('Aizen burst',c.attacks,2);remaining('Revival',c.revived?1:0);break;
        case 'tower-champion-snowing':remaining('Revival',c.revived?1:0);timer('Afterlife',c.iceTurns);break;
        case 'tower-champion-malevolent':progress('Kitchen',c.attacks,5,false);break;
        case 'tower-champion-tsukuyomi':progress(c.mode==='sasuke'?'Sasuke blast':'Naruto clone',c.modeAttacks,c.mode==='sasuke'?2:3);break;
        case 'tower-champion-heavenly':progress('Divine Light',c.attacks,2);break;
        case 'raid-secret-mihawk':timer('Haki',s.raidSecret?.hakiTurns);break;
        case 'raid-secret-marco':remaining('Phoenix rescue',s.raidSecret?.rescued?1:0);break;
        case 'funny-valentine':val('Living clones',(e.clones||[]).filter(isAlive).length,10);break;
        case 'dio-the-world':val('The World attacks',5-n(s.cooldowns?.theWorld??5),5);break;
        case 'awakened-doflamingo':progress('Seal',e.attacks,5,false);progress('Clone',e.attacks,3);if(e.first)progress('Tenth turn',turn,10,false);break;
        case 'prime-garp':{const cadence=godValley.artifact(unit)?.nthAttack||7;progress('Impact',e.attacks,cadence,!!godValley.artifact(unit));break;}
        case 'akaza':remaining('Fatal survival',unit.akazaSurvivalUsed?1:0);break;
        case 'julius':val('Reflect streak',skillState(unit,'julius').streak,2);break;
        case 'speed-wizard':val('Follow-up %',(skillState(unit,'speed-wizard').followChance??.05)*100);break;
        case 'tower-champion-normal-200':progress('Robot deploy',s.reagan?.supportTurns,3);break;
        case 'shirou':case 'cu-chalinn':remaining('Revival',f.revived?1:0);if(f.revived&&id==='cu-chalinn')progress('Post-revive strike',f.postRevive,5,false);break;
        case 'gilgamesh':progress('Gate of Babylon',f.attacks,10,false);break;
        case 'saber-knight':val('Excalibur',f.excalibur);break;
        case 'iskandar':val('Conversions',f.conversions,3);progress('Ally strike',f.attacks,6,false);break;
        case 'merlin':progress('Support shield',f.supportTurns,3);break;
        case 'medea':progress('Hex',f.attacks,2);break;
        case 'tower-champion-heavenly-200':progress('Support follow-up',f.attacks,8,false);break;
        case 'the-legion':progress('Frenzy',sp.attacks,4);break;
        case 'the-oni':timer('Entry boost',sp.entryTurns);break;
        case 'jason-13th':progress('Special attack',sp.attacks,5);if(sp.pendingMoves?.length)add(id+':prepared','NEXT: '+sp.pendingMoves[0].move.toUpperCase());break;
        case 'myers':val('Stored ATK %',(sp.stalkAtk||0)*100);val('Stored HP %',(sp.stalkHp||0)*100);break;
        case 'gojo-revice':val('Dodge streak',s.gomen?.streak,4);break;
        case 'geto-young':progress('Curse strike',s.gomen?.attacks,3);break;
        case 'jogo':val('Meteor',sh.meteor);timer('Meteor countdown',sh.countdown);break;
        case 'choso':timer('Bleed reflection cooldown',sh.cleanseCooldown);break;
        case 'dagon':progress('Companion',sh.attacks,3);break;
        case 'hanami':progress('Hypnosis',sh.attacks,3);break;
        case 'shibuya-fish':remaining('Fatal survival',sh.survived,3);break;
        case 'sukuna-shibuya':val('Fuga',sh.fuga);timer('Domain',sh.domainTurns);remaining('Revival',sh.revived?1:0);break;
        case 'goku-ssj3':val('Next attack bonus %',(dr.next||0)*100);break;
        case 'vegeta-ssj2':progress('Final Flash',dr.attacks,10,false);val('Saiyan Prince %',(dr.bonus||0)*100,100);val('Bulma Rage %',(dr.bulmaBonus||0)*100,100);break;
        case 'broly':val('Scaling ATK %',(dr.bonus||0)*100);break;
        case 'tower-champion-raining-200':progress('Floral chain',t.attacks,3);break;
        case 'deidara':progress('Blast',ac.attacks,3);break;
        case 'kisame-hoshigaki':timer('Water Domain',Math.max(0,(ac.domainUntil||0)-(bs.turnCount||0)));break;
        case 'war-hammer-titan':progress('Weapon switch',s.titan?.attacks,5);break;
        case 'tower-champion-bizare':case 'tower-champion-shadow-200':timer('Cleanse cooldown',Math.max(0,(q.readyAt||0)-(q.ownTurns||0)));if(id==='tower-champion-bizare')remaining('Fatal survival',q.survived?1:0);break;
        case 'veldora':progress('Stunning strike',te.attacks,3);break;
        case 'benimaru-jura':progress('Follow-up',te.attacks,2);progress('Black Flame upgrade',te.attacks,10,false);break;
        case 'yuuki-kagurazaka':progress('Passive change',te.attacks,3);break;
        case 'rukia-bankai':progress('Freeze',b.attacks,2);break;
        case 'ulquiorra':timer('Form',b.modeTurns);timer('Shield',b.shieldTurns);break;
        case 'coyote-starrk':progress('Wolf summon',b.attacks,2);break;
        case 'kisuke-urahara':progress('Bleed',b.attacks,3);timer('Bankai',b.bankai);break;
        case 'normal-arrancar':progress('Blast',b.attacks,7);break;
        case 'yoshino-junpei':remaining('Moon Dregs',ct.shieldUsed?1:0);timer('Moon Dregs shield',ct.shieldTurns);break;
        case 'n-doul':progress('Off-turn strike',ct.offTurns,2);break;
        case 'hogus-eagle':progress('Freeze',ct.attacks,5);break;
        case 'vanilla-ice':timer('Void Domain',ct.voidTurns);break;
        case 'bakugo':progress('Explosion',ct.attacks,3);break;
        case 'pikachu':progress('Electric Stroke',ct.attacks,3);break;
        case 'ender-dragon':progress('Magical Ball',ct.attacks,5);break;
        case 'zenitsu':progress('Thunderclap',ct.attacks,3);break;
        case 'tulen':val('Bolt Mark',x.bolts,5);progress('Lightning bolts',x.attacks,3);progress('LoiDieu',x.attacks,5);break;
        case 'veera':val('Bhain',x.bhain,4);break;
        case 'jinx':progress('Fishbones',x.attacks,4);val('Kill follow-up bonus %',(x.killChance||0)*100,25);break;
        case 'krixi':progress('Pierce',x.attacks,3);progress('Meteors',x.attacks,5);break;
        case 'neeko':progress('Blooming Burst',x.attacks,3);timer('Dodge bonus',x.dodgeTurns);break;
        case 'sonic':val('Chaos E',x.chaos,7);break;
        case 'yasuo':val('Flow Wind',x.flow,2);break;
        case 'yone':progress('Soul Unbound',x.attacks,4);if(x.soulTurns)timer('Soul Unbound',x.soulTurns);add(id+':blade','NEXT '+(n(x.attacks)%2?'AZAKANA':'WIND'),'form');break;
        case 'finn-the-human':val('Golden Sword ATK %',(ct.golden||0)*10);val('Grass Sword bonus %',(ct.grass||0)*40);break;
        case 'jake-the-dog':progress('Dispel',count,3);break;
        case 'gumball':{const state=amazingStates.get(unit);remaining('Lives',state?.used,9);break;}
      }
    }
    // Total native counters are useful even for a card with no stack or
    // threshold, and remain separate from displayed percent buffs/health.
    return rows;
  }

  function rewardMultiplier(battle){
    if(!battle||battle.sandbox||battle.pvp||['sandbox','pvp','online-pvp'].includes(battle.mode))return 1;
    return clamp(Number(modifyVictoryRewards(battle,{reward:0,experience:0,dropRateBonus:0}).passiveMultiplier)||1,1,12);
  }
  function modifyVictoryRewards(battleState, rewardProfile) {
    if (battleState?.sandbox || battleState?.mode === 'sandbox') return {...rewardProfile,reward:0,experience:0,dropRateBonus:0,cardExperienceRewards:[]};
    const profile = { ...rewardProfile };
    const playerTeam = Array.isArray(battleState?.playerTeam) ? battleState.playerTeam.filter(Boolean) : [];
    let multiplier = 1;
    multiplier *= battleState?.contentRewardWinners?.player || 1;
    if (playerTeam.some(unit => hasPassive(unit,'nami'))) multiplier *= 2;
    if (playerTeam.some(unit => hasPassive(unit,'hakari-jackpot'))) multiplier *= 2;
    profile.reward = Math.floor((Number(profile.reward) || 0) * multiplier);
    profile.experience = Math.floor((Number(profile.experience) || 0) * multiplier);
    profile.dropRateBonus = Number(((Number(profile.dropRateBonus) || 0) * multiplier).toFixed(2));
    profile.passiveMultiplier = multiplier;
    const bounty = Math.max(0, Math.floor(Number(battleState?.passiveCashBonus) || 0));
    if (bounty > 0) {
      profile.reward += bounty;
      profile.label = `${profile.label} + passive cash`;
    }
    return champions.rewards(battleState, profile);
  }

  function onVictory(battleState) {
    if (battleState?.sandbox || battleState?.mode === 'sandbox') return;
    if(journal?.active(battleState)){
      for(const key of ['nami','hakari-jackpot']){
        const owner=(battleState.playerTeam||[]).find(u=>hasPassive(u,key));
        if(owner)safeLog('[PASSIVE] '+(owner.display?.name||owner.card.name)+' · '+PASSIVE_DEFINITIONS[key].name+' doubled eligible victory rewards.','passive',owner,battleState);
      }
      const aqua=(battleState.playerTeam||[]).find(u=>hasPassive(u,'tower-champion-raining')&&passiveRuntimeFor(u,'tower-champion-raining').champion?.aqua==='rewards');
      if(aqua)safeLog('[PASSIVE] '+(aqua.display?.name||aqua.card.name)+' · Aqua increased eligible victory rewards by 50%.','passive',aqua,battleState);
      if(battleState.contentRewardWinners?.player===2)safeLog('[PASSIVE] Osiris doubled eligible victory rewards.','passive','player',battleState);
    }
    const playerTeam = aliveUnits(battleState?.playerTeam || []);
    const sailor = playerTeam.find(unit => hasPassive(unit,'sailor-moon'));
    if (sailor && getBattleModeFromState(battleState) === '1v1' && Math.random() < potentialRate(sailor,0.20)) {
      host.addRandomCommonUncommonWeather?.(180);
      safeLog(`[PASSIVE] Sailor Moon added a random Common/Uncommon Weather for 3 minutes.`, 'passive');
    }
  }

  function getBattleModeFromState(battleState) {
    return battleState?.mode === '1v1'||battleState?.mode==='ball-arena'&&battleState.ballTeamSize===1 ? '1v1' : '4v4';
  }

  function onRoll(event) { /* Card acquisition never triggers combat Ascension. */ }

  function cloneAsTemporaryAlly(victim, source, battleState, statFactor = 0.5, kind) {
    if (!victim || !canCreateCompanion(source) || isGeneratedUnit(victim) || champions.uncloneable(victim) || (!isAlive(victim) && champions.noExternalRevive(victim))) return null;
    if(!companions.canSpawn(battleState,source,kind))return null;
    const factor = Math.max(0.01, Number(statFactor) || 0.5);
    const clone = {
      card: victim.card,
      mutations: victim.mutations ? [...victim.mutations] : [],
      variantKey: victim.variantKey,
      display: { ...(victim.display || {}) },
      level: victim.level || 1,
      exp: 0,
      hp: Math.max(1, Math.round((Number(victim.maxHp) || 1) * factor)),
      maxHp: Math.max(1, Math.round((Number(victim.maxHp) || 1) * factor)),
      atk: Math.max(1, Math.round((Number(victim.atk) || 1) * factor)),
      defeated: false,
      isClone: true,
      isSummoned: true
    };
    if (battleState?.mode === 'tower' && battleState.enemyTeam?.includes(source)) window.TowerSystem?.protectEnemyUnit?.(clone);
    ensureRuntime(clone);
    clone.passiveState.effectivePassiveId = cardIdOf(victim);
    if(!companions.admit(battleState,source,clone,kind,{hpSource:victim,atkSource:victim}))return null;
    return clone;
  }

  function reviveTeammateAsDante(battleState, unit) {
    const runtime = ensureRuntime(unit);
    if (runtime.reviveCount >= 1) return;
    const team = teamOf(battleState, unit);
    const dead = team.find(candidate => candidate !== unit && candidate.defeated && !isGeneratedUnit(candidate) && !champions.noExternalRevive(candidate));
    if (!dead || !companions.admitRevive(battleState,unit,dead,'dante_revive')) return;
    runtime.reviveCount += 1;
    dead.defeated = false;
    const originalCardId = cardIdOf(dead);
    const danteCard = host.getCardById?.('dante-limbus');
    dead.display = {
      ...(dead.display || {}),
      name: `${dead.display?.name || dead.card?.name || 'Teammate'} (Dante Revive)`
    };
    dead.maxHp = Math.max(1, Number(unit?.maxHp) || Number(danteCard?.stats?.hp) || 1);
    dead.hp = dead.maxHp;
    dead.atk = Math.max(1, Number(unit?.atk) || Number(danteCard?.stats?.atk) || 1);
    window.RelicSystem.rebase(dead,unit);combatStats.reset(dead);
    champions.state(dead).deathHandled=false;
    if(ensureRuntime(dead).expansion)ensureRuntime(dead).expansion.deathNotified=false;
    ensureRuntime(dead).effectivePassiveId = originalCardId;
    refreshUnitDisplay(dead);
    safeLog(`[PASSIVE] ${unit.display?.name || 'Dante Limbus'} revived a teammate using Dante's stats while preserving their passive.`, 'passive');
  }

  function createJinMoriCloneForDeadTeammate(battleState, jinUnit, victim) {
    if (!battleState || !canCreateCompanion(jinUnit) || !victim || isGeneratedUnit(victim) || champions.uncloneable(victim) || champions.noExternalRevive(victim)) return null;
    if(!companions.canSpawn(battleState,jinUnit,'jin_mori'))return null;
    const runtime = ensureRuntime(jinUnit);

    const jinCard = host.getCardById?.('jin-mori') || cardOf(jinUnit);
    const originalPassiveId = cardIdOf(victim);
    const clone = {
      card: jinCard || victim.card,
      mutations: victim.mutations ? [...victim.mutations] : [],
      variantKey: victim.variantKey,
      display: {
        ...(jinUnit.display || {}),
        name: `${jinUnit.display?.name || jinCard?.name || 'Jin Mori'} Clone • ${victim.display?.name || victim.card?.name || 'Teammate'} Passive`
      },
      level: jinUnit.level || 1,
      exp: 0,
      hp: Math.max(1, Number(jinUnit.maxHp) || Number(jinCard?.stats?.hp) || 1),
      maxHp: Math.max(1, Number(jinUnit.maxHp) || Number(jinCard?.stats?.hp) || 1),
      atk: Math.max(1, Number(jinUnit.atk) || Number(jinCard?.stats?.atk) || 1),
      defeated: false,
      isClone: true,
      isSummoned: true,
      side: jinUnit.side
    };

    if (battleState?.mode === 'tower' && battleState.enemyTeam?.includes(jinUnit)) window.TowerSystem?.protectEnemyUnit?.(clone);
    ensureRuntime(clone).effectivePassiveId = originalPassiveId;
    ensureRuntime(clone).sourceCloneOf = originalPassiveId;
    if(!companions.admit(battleState,jinUnit,clone,'jin_mori'))return null;
    runtime.cloneCount += 1;

    const team = teamOf(battleState, jinUnit);
    team.push(clone);
    refreshUnitDisplay(clone);

    safeLog(
      `[PASSIVE] ${jinUnit.display?.name || 'Jin Mori'} created a Jin Mori-stat clone with ${getPassiveName(victim)} after a teammate died.`,
      'passive'
    );
    return clone;
  }

  function applyMahitoDebuffClearIfNeeded(battleState, unit) {
    const runtime = ensureRuntime(unit);
    if (getEffectivePassiveCardId(unit) !== 'mahito' || runtime.soul <= 0) return;
    const statuses = ['weakenAttackTurns', 'stunTurns', 'freezeTurns', 'damageReductionPct'];
    for (const key of statuses) {
      if ((Number(runtime[key]) || 0) > 0) {
        runtime[key] = 0;
        runtime.soul -= 1;
        safeLog(`[PASSIVE] ${unit.display?.name || 'Mahito'} spent 1 Soul to clear a debuff.`, 'passive');
        break;
      }
    }
  }

  // Central event dispatcher. Some passive IDs intentionally share names
  // (e.g. "Rock" and "Absolute Zero"), so dispatch is by card ID.
  function snapshotPassiveDelta(unit) {
    const runtime = ensureRuntime(unit);
    return {
      atk: Number(unit?.atk) || 0,
      maxHp: Number(unit?.maxHp) || 0,
      damageReductionPct: Number(runtime?.damageReductionPct) || 0,
      critChanceBonus: Number(runtime?.critChanceBonus) || 0,
      critDamageBonus: Number(runtime?.critDamageBonus) || 0,
      shield: Number(runtime?.shield) || 0,
      burnCount: Array.isArray(runtime?.burn) ? runtime.burn.length : 0,
      bleedCount: Array.isArray(runtime?.bleed) ? runtime.bleed.length : 0,
      stunTurns: Number(runtime?.stunTurns) || 0,
      freezeTurns: Number(runtime?.freezeTurns) || 0,
      snailTurns: Number(runtime?.snailTurns) || 0,
      weakenAttackPct: Number(runtime?.weakenAttackPct) || 0,
      weakenAttackTurns: Number(runtime?.weakenAttackTurns) || 0,
      nextAttackMultiplier: Number(runtime?.nextAttackMultiplier) || 1,
      nextAttackBonus: Number(runtime?.nextAttackBonus) || 0,
      nextAttackIsBuffed: Boolean(runtime?.nextAttackIsBuffed),
      auraStacks: Number(runtime?.auraStacks) || 0,
      slimePoints: Number(runtime?.slimePoints) || 0,
      buffStacks: Number(runtime?.buffStacks) || 0,
      activeTags: Array.isArray(runtime?.activeTags) ? [...runtime.activeTags] : []
    };
  }

  function describePassiveDelta(before, after) {
    const parts = [];
    const number = value => Math.round(Number(value) || 0).toLocaleString('en-US');
    const signedNumber = value => `${value >= 0 ? '+' : ''}${number(value)}`;
    const pctDelta = (afterValue, beforeValue) => Math.round((afterValue - beforeValue) * 100);

    if (Math.abs(after.atk - before.atk) > 0.0001) {
      const delta = after.atk - before.atk;
      const percent = before.atk > 0 ? Math.round((delta / before.atk) * 100) : 0;
      parts.push(`ATK ${signedNumber(delta)} (${percent >= 0 ? '+' : ''}${percent}%)`);
    }
    if (Math.abs(after.maxHp - before.maxHp) > 0.0001) {
      const delta = after.maxHp - before.maxHp;
      const percent = before.maxHp > 0 ? Math.round((delta / before.maxHp) * 100) : 0;
      parts.push(`MAX HP ${signedNumber(delta)} (${percent >= 0 ? '+' : ''}${percent}%)`);
    }
    if (Math.abs(after.damageReductionPct - before.damageReductionPct) > 0.0001) {
      const delta = pctDelta(after.damageReductionPct, before.damageReductionPct);
      parts.push(`DR ${delta >= 0 ? '+' : ''}${delta}%`);
    }
    if (Math.abs(after.critChanceBonus - before.critChanceBonus) > 0.0001) {
      const delta = pctDelta(after.critChanceBonus, before.critChanceBonus);
      parts.push(`CRIT ${delta >= 0 ? '+' : ''}${delta}%`);
    }
    if (Math.abs(after.critDamageBonus - before.critDamageBonus) > 0.0001) {
      const delta = pctDelta(after.critDamageBonus, before.critDamageBonus);
      parts.push(`CRIT DMG ${delta >= 0 ? '+' : ''}${delta}%`);
    }
    if (Math.abs(after.shield - before.shield) > 0.0001) parts.push(`SHIELD ${signedNumber(after.shield - before.shield)}`);
    if (after.burnCount !== before.burnCount) parts.push(`BURN x${after.burnCount}`);
    if (after.bleedCount !== before.bleedCount) parts.push(`BLEED x${after.bleedCount}`);
    if (after.stunTurns !== before.stunTurns) parts.push(`STUN ${after.stunTurns}t`);
    if (after.freezeTurns !== before.freezeTurns) parts.push(`FREEZE ${after.freezeTurns}t`);
    if (after.snailTurns !== before.snailTurns) parts.push(`SNAIL ${after.snailTurns}t`);
    if (Math.abs(after.weakenAttackPct - before.weakenAttackPct) > 0.0001) parts.push(`ENEMY ATK -${Math.round(after.weakenAttackPct * 100)}%`);
    if (after.nextAttackMultiplier !== before.nextAttackMultiplier && after.nextAttackMultiplier > 1) parts.push(`NEXT x${Number(after.nextAttackMultiplier).toFixed(2)} DMG`);
    if (after.nextAttackBonus !== before.nextAttackBonus && after.nextAttackBonus > 0) parts.push(`NEXT +${Math.round(after.nextAttackBonus * 100)}% ATK`);
    if (after.nextAttackIsBuffed !== before.nextAttackIsBuffed && after.nextAttackIsBuffed) parts.push('NEXT +30% ATK');
    if (after.auraStacks !== before.auraStacks) parts.push(`AURA ${after.auraStacks} stacks`);
    if (after.slimePoints !== before.slimePoints) parts.push(`SLIME ${after.slimePoints}`);
    if (after.buffStacks !== before.buffStacks) parts.push(`STACKS ${after.buffStacks}`);
    if (after.activeTags.join('|') !== before.activeTags.join('|')) {
      const added = after.activeTags.filter(tag => !before.activeTags.includes(tag));
      if (added.length) parts.push(added.slice(0, 2).join(', '));
    }
    return parts.join(' • ');
  }

  const SUPPORT_EVENT_ALLOWLIST = Object.freeze({
    'homura-akemi': Object.freeze(new Set(['onHealThreshold']))
  });

  function passiveEventOwnerMatches(id, event, unit, context = {}) {
    if (!unit) return false;
    const ownerId = String(cardIdOf(unit) || '');
    const effectiveId = String(getEffectivePassiveCardId(unit) || '');
    const explicitSupport = Boolean(SUPPORT_EVENT_ALLOWLIST[id]?.has(event)) && (context.support === true || context.allowForeignOwner === true);
    if (!explicitSupport && id !== effectiveId && id !== ownerId) return false;

    const sourceCardId = context.sourceCardId == null ? '' : String(context.sourceCardId);
    if (event === 'onCritical') {
      if (context.attacker !== unit) return false;
      if (sourceCardId && sourceCardId !== ownerId && sourceCardId !== effectiveId) return false;
    }
    if (event === 'beforeAttack' && context.attacker && context.attacker !== unit) return false;
    if (event === 'onHitTaken' && context.target && context.target !== unit) return false;
    if (event === 'onDodge' && context.defender && context.defender !== unit) return false;
    if (event === 'onKill' && context.killer && context.killer !== unit) return false;
    if (event === 'onFatalityAttempt' && context.defender && context.defender !== unit) return false;
    if (!explicitSupport && sourceCardId && sourceCardId !== ownerId && sourceCardId !== effectiveId) return false;
    return true;
  }

  function runPassiveEvent(id, event, battleState, unit, context = {}) {
    const runtime = ensureRuntime(unit);
    if (!unit || !runtime || runtime.passiveDisabled) return undefined;

    if (!passiveEventOwnerMatches(id, event, unit, context)) return undefined;

    const passiveName = getPassiveName(unit);
    const before = snapshotPassiveDelta(unit);
    const logBefore = passiveLogSequence;
    let result;

    if (event === 'onEntry') result = runOnEntry(battleState, unit);
    else if (event === 'beforeAttack') result = beforeAttack(battleState, unit, context.target, context.options);
    else if (event === 'afterAttack') result = applyHitEffects(battleState, unit, context.target, context.outcome);
    else if (event === 'onCritical') result = onCritical(battleState, unit, context.target, context.outcome);
    else if (event === 'onDodge') result = onDodge(battleState, unit, context.attacker, context.outcome);
    else if (event === 'onHitTaken') result = onHitTaken(battleState, unit, context.attacker, context.outcome);
    else if (event === 'onKill') result = onKill(battleState, unit, context.victim, context);
    else if (event === 'onFatalityAttempt') result = onFatalityAttempt(battleState, unit, context.attacker, context.incomingDamage, context);
    else if (event === 'onHealThreshold') {
      const enemy = firstLiving(enemyTeamOf(battleState, unit), 0);
      if (enemy && sourcePassiveAllowed(enemy, unit)) {
        setStatus(enemy, 'freezeTurns', 5, unit);
        safeLog(`[PASSIVE] ${passiveName} triggered: froze the enemy for 5 turns.`, 'passive');
        result = true;
      }
    }

    const after = snapshotPassiveDelta(unit);
    if (passiveLogSequence === logBefore) {
      const delta = describePassiveDelta(before, after);
      if (delta) safeLog(`[PASSIVE] ${passiveName} triggered (${event}): ${delta}.`, 'passive');
    }

    if (runtime.lastPassiveTrigger === '') runtime.lastPassiveTrigger = passiveName;
    return result;
  }


  const PASSIVE_TRIGGER_CLASSIFICATION = Object.freeze({
    ...Object.fromEntries(shibuya.IDS.map(id=>[id,Object.freeze(["SHIBUYA_ISOLATED_HOOKS"])])),
    ...Object.fromEntries(spooky.IDS.map(id=>[id,Object.freeze(["SPOOKY_ISOLATED_HOOKS"])])),
    ...Object.fromEntries(gomen.IDS.map(id=>[id,Object.freeze(["GOMEN_ISOLATED_HOOKS"])])),
    ...Object.fromEntries(fate.IDS.map(id=>[id,Object.freeze(["FATE_ISOLATED_HOOKS"])])),
    "yuno-spirit":Object.freeze(["ON_BATTLE_START","ON_DODGE","ON_CARD_ATTACK_STRIKE"]),
    julius:Object.freeze(["TEAM_SUPPORT","ON_FATALITY","ON_SHIELD_BREAK"]),
    "speed-wizard":Object.freeze(["ON_DODGE","ON_CARD_ATTACK_STRIKE"]),
    "boss-event-lucius":Object.freeze(["ON_BATTLE_START","EVERY_NTH_ATTACK","ON_TEAMMATE_DEATH"]),
    "sea-goddess-valkyrie":Object.freeze(["ON_BATTLE_START","ON_SHIELD_BREAK"]),
    ...Object.fromEntries([...questSkills.ids].map(id => [id, Object.freeze(["QUEST_CARD_ISOLATED_HOOKS"])])),
    [alucard.ID]: Object.freeze(["EVERY_NTH_ATTACK","ON_FATALITY","TEAM_SUPPORT"]),
    ...Object.fromEntries([...expansion.ids].map(id => [id, Object.freeze(["ON_CARD_ATTACK_STRIKE", "ON_CARD_DEFEND_OR_HIT"])])),
    'starter-common': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'normal-demon': Object.freeze(['ON_KILL']),
    'sasuke-kid': Object.freeze(['EVERY_NTH_ATTACK']),
    'deku-mc': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'starter-rare': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'gon-kid': Object.freeze(['EVERY_NTH_ATTACK']),
    'tanjiro': Object.freeze(['ON_BATTLE_START']),
    'starter-epic': Object.freeze(['EVERY_NTH_ATTACK']),
    'six-seven': Object.freeze(['ON_BATTLE_START']),
    'kaneki-ghoul': Object.freeze(['EVERY_NTH_ATTACK']),
    'the-trapper': Object.freeze(['ON_BATTLE_START']),
    'nezuko': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'buggy': Object.freeze(['ON_CARD_DEFEND_OR_HIT', 'ON_DODGE']),
    'bounty-hunter': Object.freeze(['ON_KILL']),
    'jotaro-kujo': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'hakari': Object.freeze(['EVERY_NTH_ATTACK']),
    'saber': Object.freeze(['EVERY_NTH_ATTACK']),
    'jonathan-joestar': Object.freeze(['EVERY_NTH_ATTACK']),
    'starter-legendary': Object.freeze(['EVERY_NTH_ATTACK']),
    'vegeta': Object.freeze(['ON_CARD_ATTACK_STRIKE', 'ON_HP_THRESHOLD']),
    'kakashi': Object.freeze(['ON_DODGE', 'ON_CARD_DEFEND_OR_HIT']),
    'kr-kuuga': Object.freeze(['EVERY_NTH_ATTACK']),
    'bulma': Object.freeze(['ON_TURN_TICK']),
    'denji': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'uchiha-itachi': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'madness-doctor': Object.freeze(['EVERY_NTH_ATTACK']),
    'erza': Object.freeze(['ON_HP_THRESHOLD']),
    'yuji-itadori': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'guts': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'polnareff': Object.freeze(['ON_HP_THRESHOLD']),
    'the-flash': Object.freeze(['ON_CARD_DEFEND_OR_HIT', 'ON_DODGE']),
    'rimuru': Object.freeze(['ON_KILL', 'ON_FATALITY']),
    'starter-secret': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'viltrumite': Object.freeze(['EVERY_NTH_ATTACK']),
    'mahito': Object.freeze(['ON_KILL', 'ON_CARD_DEFEND_OR_HIT']),
    'blackbeard': Object.freeze(['ON_KILL']),
    'garp': Object.freeze(['EVERY_NTH_ATTACK', 'ON_KILL']),
    'erwin': Object.freeze(['ON_BATTLE_START']),
    'boa-hancock': Object.freeze(['EVERY_NTH_ATTACK', 'ON_CARD_ATTACK_STRIKE']),
    'senku': Object.freeze(['ON_TURN_TICK']),
    'grimmjaw': Object.freeze(['EVERY_NTH_ATTACK']),
    'reigen': Object.freeze(['ON_BATTLE_START']),
    'kamen-rider-kabuto': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'meruem': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'frieza': Object.freeze(['ON_BATTLE_START']),
    'adam-francis': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'katakuri': Object.freeze(['ON_CARD_ATTACK_STRIKE', 'ON_CARD_DEFEND_OR_HIT']),
    'whitebeard': Object.freeze(['EVERY_NTH_ATTACK']),
    'doppio': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'shanks': Object.freeze(['ON_DODGE']),
    'metal-cooler': Object.freeze(['ON_FATALITY']),
    'gohan': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'yuno': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'asta': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'asta-demon': Object.freeze(['ON_CARD_ATTACK_STRIKE', 'ON_CARD_DEFEND_OR_HIT']),
    'nami': Object.freeze(['ON_VICTORY']),
    'giyu-tomioka': Object.freeze(['EVERY_NTH_ATTACK']),
    'sea-beast': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'arlong': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'aquaman': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'noelle-silva': Object.freeze(['ON_BATTLE_START']),
    'weather-report': Object.freeze(['ON_TURN_TICK']),
    'piccolo': Object.freeze(['ON_TURN_TICK', 'ON_CARD_ATTACK_STRIKE']),
    'peashooter': Object.freeze(['ON_TURN_TICK']),
    'hutao': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'weather-solar-deity': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'builderman': Object.freeze(['ON_TURN_TICK', 'ON_KILL']),
    'aatrox': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'weather-eclipse-harvester': Object.freeze(['ON_BATTLE_START']),
    'dante-limbus': Object.freeze(['ON_FATALITY']),
    'adult-gon': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'rukia': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'ice-admiral': Object.freeze(['ON_CRITICAL']),
    'weather-frost-sovereign': Object.freeze(['ON_CRITICAL']),
    'toshiro': Object.freeze(['ON_TURN_TICK', 'ON_CARD_ATTACK_STRIKE']),
    'android-21': Object.freeze(['ON_CARD_ATTACK_STRIKE', 'ON_KILL']),
    'yuta-okkotsu': Object.freeze(['ON_FATALITY', 'ON_HP_THRESHOLD']),
    'luffy-nightmare': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'weather-shadow-monarch': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'cid-shadow': Object.freeze(['EVERY_NTH_ATTACK']),
    'enderman': Object.freeze(['ON_FATALITY']),
    'homura-akemi': Object.freeze(['ON_HEAL_THRESHOLD']),
    'kr-decade': Object.freeze(['ON_BATTLE_START']),
    'uchiha-sasuke': Object.freeze(['ON_CARD_ATTACK_STRIKE', 'ON_HP_THRESHOLD']),
    'light-admiral': Object.freeze(['ON_DODGE']),
    'gojo-young': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'weather-heavenly-seraph': Object.freeze(['ON_PASSIVE_ATTACK_RECEIVED']),
    'sailor-moon': Object.freeze(['ON_VICTORY']),
    'jin-mori': Object.freeze(['ON_CARD_DEFEND_OR_HIT']),
    'wish': Object.freeze(['ON_BATTLE_START']),
    'weather-tsukuyomi-eye': Object.freeze(['ON_DODGE']),
    'diavolo': Object.freeze(['ON_DODGE']),
    'kaguya': Object.freeze(['ON_BATTLE_START', 'ON_TURN_TICK']),
    'weather-reaper-hollow': Object.freeze(['ON_CRITICAL']),
    'subaru': Object.freeze(['ON_FATALITY', 'ON_DODGE']),
    'dio-brando': Object.freeze(['ON_CARD_ATTACK_STRIKE']),
    'weather-malevolent-king': Object.freeze(['EVERY_NTH_ATTACK', 'ON_CARD_ATTACK_STRIKE']),
    'doflamingo': Object.freeze(['ON_KILL']),
    'hakari-jackpot': Object.freeze(['ON_BATTLE_START', 'ON_VICTORY']),
    'mahoraga': Object.freeze(['ON_CARD_DEFEND_OR_HIT', 'ON_KILL']),
  });

  // Explicit coverage registry for auditing. It mirrors the uploaded
  // cards.js IDs, not a second set of passive data.
  const PASSIVE_HANDLERS = Object.freeze({
    ...Object.fromEntries(spooky.IDS.map(id=>[id,true])),
    ...Object.fromEntries(shibuya.IDS.map(id=>[id,true])),
    ...Object.fromEntries(gomen.IDS.map(id=>[id,true])),
    ...Object.fromEntries(fate.IDS.map(id=>[id,true])),
    "yuno-spirit":true,
    julius:true,"speed-wizard":true,"boss-event-lucius":true,"sea-goddess-valkyrie":true,
    ...Object.fromEntries([...questSkills.ids].map(id => [id, true])),
    [alucard.ID]: true,
    ...Object.fromEntries([...expansion.ids].map(id => [id, true])),
    'starter-common': true,
    'normal-demon': true,
    'sasuke-kid': true,
    'deku-mc': true,
    'starter-rare': true,
    'gon-kid': true,
    'tanjiro': true,
    'starter-epic': true,
    'six-seven': true,
    'kaneki-ghoul': true,
    'the-trapper': true,
    'nezuko': true,
    'buggy': true,
    'bounty-hunter': true,
    'jotaro-kujo': true,
    'hakari': true,
    'saber': true,
    'jonathan-joestar': true,
    'starter-legendary': true,
    'vegeta': true,
    'kakashi': true,
    'kr-kuuga': true,
    'bulma': true,
    'denji': true,
    'uchiha-itachi': true,
    'madness-doctor': true,
    'erza': true,
    'yuji-itadori': true,
    'guts': true,
    'polnareff': true,
    'the-flash': true,
    'rimuru': true,
    'starter-secret': true,
    'viltrumite': true,
    'mahito': true,
    'blackbeard': true,
    'garp': true,
    'erwin': true,
    'boa-hancock': true,
    'senku': true,
    'grimmjaw': true,
    'reigen': true,
    'kamen-rider-kabuto': true,
    'meruem': true,
    'frieza': true,
    'adam-francis': true,
    'katakuri': true,
    'whitebeard': true,
    'doppio': true,
    'shanks': true,
    'metal-cooler': true,
    'gohan': true,
    'yuno': true,
    'asta': true,
    'asta-demon': true,
    'nami': true,
    'giyu-tomioka': true,
    'sea-beast': true,
    'arlong': true,
    'aquaman': true,
    'noelle-silva': true,
    'weather-report': true,
    'piccolo': true,
    'peashooter': true,
    'hutao': true,
    'weather-solar-deity': true,
    'builderman': true,
    'aatrox': true,
    'weather-eclipse-harvester': true,
    'dante-limbus': true,
    'adult-gon': true,
    'rukia': true,
    'ice-admiral': true,
    'weather-frost-sovereign': true,
    'toshiro': true,
    'android-21': true,
    'yuta-okkotsu': true,
    'luffy-nightmare': true,
    'weather-shadow-monarch': true,
    'cid-shadow': true,
    'enderman': true,
    'homura-akemi': true,
    'kr-decade': true,
    'uchiha-sasuke': true,
    'light-admiral': true,
    'gojo-young': true,
    'weather-heavenly-seraph': true,
    'sailor-moon': true,
    'jin-mori': true,
    'wish': true,
    'weather-tsukuyomi-eye': true,
    'diavolo': true,
    'kaguya': true,
    'weather-reaper-hollow': true,
    'subaru': true,
    'dio-brando': true,
    'weather-malevolent-king': true,
    'doflamingo': true,
    'hakari-jackpot': true,
    'mahoraga': true
  });

  // Public audit helper: every card with a passive can be checked against
  // this registry without duplicating passive text.
  function audit(cards = []) {
    const withPassive=(Array.isArray(cards)?cards:[]).filter(c=>c?.passive?.name);
    const modules=[content,bleach,tensura,sins,baller,titan,dragon,ragna,akatsuki,fate,spooky,gomen,shibuya,tower200,godValley];
    const implemented=id=>Boolean(PASSIVE_HANDLERS[id]||modules.some(m=>m.IDS?.includes(id))||['kagurabachi','the-mourner','reagan-ridley'].includes(id)||/^(tower-champion-|raid-secret-)/.test(id));
    const missing=withPassive.filter(c=>!implemented(String(c.id))).map(c=>c.id);
    return {totalCardsWithPassives:withPassive.length,registered:withPassive.length-missing.length,classified:withPassive.length-missing.length,missing,unclassified:[...missing]};
  }
  function auditTurnPhases(cards=SOURCE_CARDS){
    const rotated=new Set(['itachi-awakened','kagurabachi','the-mourner','war-hammer-titan','pain','toji','the-clown','kr-kuuga','asta-demon','michael-kaiser','don-lorenzo']);
    return cards.map(card=>({id:card.id,name:card.name,passive:card.passive?.name||'',classification:rotated.has(card.id)?'own-turn gated pool/form/counter':/while|when|on |upon|entry|teammate|ally|allies|dodge|fatal/i.test(card.passive?.description||'')?'attack + reactive/support hooks':'attack/own-turn hooks',ownTurnContext:true}));
  }


  requiem.cleanse=multiplex(requiem.cleanse,1,'some');
  requiem.afflicted=multiplex(requiem.afflicted,1);
  requiem.after=multiplex(requiem.after,1);
  requiem.taken=multiplex(requiem.taken,1);
  requiem.kill=multiplex(requiem.kill,1);
  yuno.afterAttack=multiplex(yuno.afterAttack,1);
  {const entry=runOnEntry;runOnEntry=function(bs,u){const previous=statusSource;statusSource=u;try{return entry(bs,u);}finally{statusSource=previous;}};}
  runOnEntry=multiplex(runOnEntry,1);
  beforeAttack=multiplex(beforeAttack,1);
  applyHitEffects=multiplex(applyHitEffects,1);
  onCritical=multiplex(onCritical,1);
  onDodge=multiplex(onDodge,1);
  {const dispatch=onDodge;onDodge=(bs,defender,attacker,outcome)=>{return withLogActor(defender,()=>{godValley.dodged(bs,defender,attacker,outcome);gomen.dodge(bs,defender);akatsuki.dodge(bs,defender);bleach.onDodge(defender);content.onDodge(bs,defender,attacker,outcome);return dispatch(bs,defender,attacker,outcome);});};}
  onHitTaken=multiplex(onHitTaken,1);
  onKill=multiplex(onKill,1);
  onFatalityAttempt=multiplex(onFatalityAttempt,1,'some');
  passiveAttackMultiplier=multiplex(passiveAttackMultiplier,0,'product');
  getCritStats=multiplex(getCritStats,0,'crit');
  getDodgeChance=multiplex(getDodgeChance,0,'max');
  getDisplayDodgeChance=multiplex(getDisplayDodgeChance,0,'max');
  expansion.reduction=multiplex(expansion.reduction,0,'max');
  questSkills.spell=multiplex(questSkills.spell,1,'some');
  questSkills.passiveDodge=multiplex(questSkills.passiveDodge,1,'some');
  alucard.applyBleed=multiplex(alucard.applyBleed,1);
  alucard.revive=multiplex(alucard.revive,1,'some');
  raidSecrets.death=multiplex(raidSecrets.death,1);
  { const original=expansion.target; expansion.target=function(bs,unit,fallback,options){let result=fallback;for(const copy of [null,...liveCopies(unit)]){const value=withPassive(unit,copy,()=>original(bs,unit,result,options));if(value)result=value;}return result;}; }
  resolvePassiveTurnEffects=multiplexPhase(resolvePassiveTurnEffects);
  for(const [module,methods] of [[champions,['entry','beforeAttack','incoming','dodge','afterAttack','hitTaken','kill']], [raidSecrets,['dodge','afterAttack']], [expansion,['entry','beforeAttack','afterAttack','hitTaken','dodge','kill']], [questSkills,['entry','dodge','kill','afterAttack','damaged']]]) {
    for(const method of methods) if(typeof module[method]==='function')module[method]=multiplex(module[method],1);
  }
  for(const module of [champions,expansion,questSkills])if(module.multiplier)module.multiplier=multiplex(module.multiplier,0,'product');
  for(const module of [champions,raidSecrets,expansion])module.dodgeChance=multiplex(module.dodgeChance,0,'max');
  for(const module of [champions,expansion])module.fatal=multiplex(module.fatal,1,'some');
  for(const module of [champions,raidSecrets,expansion,questSkills])module.turn=multiplexPhase(module.turn);
  champions.endTurn=multiplexPhase(champions.endTurn,0);
  raidSecrets.endTurn=multiplexPhase(raidSecrets.endTurn);

  for(const [module,name] of [[champions,'fatal'],[null,'onFatalityAttempt']]){
    const original=module?module[name]:onFatalityAttempt;
    const wrapped=function(bs,u,...args){if(mimicProtected(u)||bleach.forbidden(u)||content.forbidden(u))return false;const serial=fatalReceipts.get(u)||0,ok=original(bs,u,...args);if(ok&&isAlive(u)&&serial===(fatalReceipts.get(u)||0)&&ensureRuntime(u).invincibleTurns<=0&&jackpotTurns(u,bs)<=0)recordFatal(bs,u);return ok;};
    if(module)module[name]=wrapped;else onFatalityAttempt=wrapped;
  }
  // Reactive hooks run during the other side's attack; their owner still emits the event.
  for(const [module, keys] of [[content,['entry','attacked','onDodge','damaged','shieldHit','killed','died']],
    [baller,['hit','damaged','ownStart']], [akatsuki,['entry','damaged','dodge','fatal','died','killed']],
    [bleach,['entry','died','killed']], [shibuya,['damaged','fatal']], [tensura,['onKill','onFatalHit']]]) {
    for(const key of keys) {
      const fn=module[key];
      if(typeof fn==='function')module[key]=(bs,owner,...args)=>withLogActor(owner,fn,bs,owner,...args);
    }
  }
  {const original=champions.death;champions.death=function(bs,u,...args){if(u?.godValleyReanimated&&!isAlive(u))return false;const dead=!isAlive(u),serial=revivalReceipts.get(u)||0,fatal=fatalReceipts.get(u)||0;if(dead&&bleach.forbidden(u))u.championPermanentDeath=true;const result=withLogActor(u,original,bs,u,...args);if(dead&&!isAlive(u)){bleach.died(bs,u);content.died(bs,u);}if(dead&&isAlive(u)&&!mimicProtected(u)){if(serial===(revivalReceipts.get(u)||0))recordRevival(bs,u);if(fatal===(fatalReceipts.get(u)||0))recordFatal(bs,u,true);godValley.syncAuras(bs);}return result;};}
  {const original=damageUnit;damageUnit=function(bs,source,target,amount,meta={}){
    if(damageRecursionDepth>2||source&&activeDamageSources.has(source))return stoppedChain();
    const previous=currentDamageMeta,originalTarget=target;({target,options:meta}=stretchTarget(bs,source,target,attackOptions(meta)));currentDamageMeta=meta;damageRecursionDepth++;if(source)activeDamageSources.add(source);
    try{
      if(bs?.mode==='auto-chess'){
        meta={...meta,autochessTrueDamage:Math.max(0,Math.min(.4,source?.grid?.traits?.trueDamage||0))};
        if(bs.tactical?.overtime)amount*=bs.tactical.overtime;amount*=bs.tactical?.damageMultiplier?.(source,target,meta)??1;
      }
      if((meta.passiveAttack||meta.grimoireReflection)&&!meta.dot&&!meta.championRedirect&&!meta.ballerRedirect&&!meta.sinsRedirect&&!meta.fateAbsorb)amount=directPotential(source,amount,meta);
      const out=original(bs,source,target,amount*(meta.stretchyScale??1),meta);
      if(journal?.active(bs)&&source&&skillHitMeta(meta)&&!meta.dot&&!(out.damage>0)){
        const why=out.dodged?'dodged':out.reflected?'reflected':out.immune||out.invincible?'immune':out.raidBlocked||out.absorbed||out.shielded?'blocked':out.preventedFatality?'fatal damage prevented':out.missed?'missed':null;
        if(why)safeLog('[SPECIAL] '+(source.display?.name||source.card?.name||'Unit')+' · '+journalSkill(source)+' → '+(target?.display?.name||target?.card?.name||'Target')+': '+why+'.','special',source,bs);
      }
      if(bs?.mode==='auto-chess')bs.tactical?.onDamage?.(source,target,out.damage||0,meta,out);
      if(originalTarget!==target){if(out.killed){onKill(bs,source,target);onTeammateDeath(bs,target);}return{damage:0,killed:false,intercepted:true};}
      if(out.killed&&!meta.raidBlockChecked)content.lastHero(bs,teamOf(bs,target));
      return out;
    }finally{damageRecursionDepth--;if(source)activeDamageSources.delete(source);currentDamageMeta=previous;}
  };}

  // Phase boundaries and concrete damage/status helpers cover native and
  // copied modules without repeatedly scanning a full team for every hook.
  for(const [obj,key] of [[champions,'entry'],[expansion,'entry'],[content,'matchStart'],[champions,'death']]){
    const fn=obj[key];if(typeof fn==='function')obj[key]=function(bs,u,...args){return traced(bs,u||statusSource,()=>fn(bs,u,...args));};
  }
  {const original=startActorTurn;startActorTurn=function(bs,u){return traced(bs,u,()=>original(bs,u));};}
  {const original=endActorTurn;endActorTurn=function(bs,u,side){return traced(bs,u,()=>original(bs,u,side));};}
  {const original=runOnEntry;runOnEntry=function(bs,u){return traced(bs,u,()=>original(bs,u));};}
  {const original=onDodge;onDodge=function(bs,u,source,out){return traced(bs,u,()=>original(bs,u,source,out));};}
  {const original=onKill;onKill=function(bs,u,v,context={}){
    if(!bs||!u||!v||isAlive(v))return;
    const life=revivalReceipts.get(v)||0,previous=killReceipts.get(v);
    if(previous?.battle===bs&&previous.life===life)return;
    killReceipts.set(v,{battle:bs,life});
    if(teamOf(bs,u)!==teamOf(bs,v))host.onTakedown?.(bs,v,u);
    const saved=passiveScopes.get(u);if(saved)passiveScopes.delete(u);
    try{return traced(bs,u,()=>original(bs,u,v,context));}
    finally{if(saved)passiveScopes.set(u,saved);}
  };}

  function tacticalEffect(bs,source,target,type,amount=0,options={}){
    if(!['auto-chess','ball-arena'].includes(bs?.mode)||!target)return null;activeCombat=bs;
    options=attackOptions(options);
    const previous=statusSource;statusSource=source;
    try{switch(type){
      case'hit':return champions.hit(bs,source,target,amount,{...options,externalPower:true,passiveAttack:true,specialAttack:true});
      case'heal':return heal(target,amount,'Trait',bs,source);
      case'dot':return addDot(target,options.kind,options.turns,amount,source,{autochessSynergy:true});
      case'status':return setStatus(target,options.key,amount,source);
      case'shield':return yuno.addLayer(target,Math.max(0,amount),null,null,null);
      case'buff':statLedger.set(target,options.stat,options.key,amount,options.fill);return refreshUnitDisplay(target);
      case'flatBuff':if(['hp','atk'].includes(options.stat))statLedger.flat(target,options.stat,amount,options.fill);return refreshUnitDisplay(target);
      case'cleanse':for(const key of ['fearTurns','stunTurns','freezeTurns','hindredTurns','snailTurns','hypnosisTurns','passiveSuppressionTurns'])ensureRuntime(target)[key]=0;for(const key of ['burn','bleed','poison'])ensureRuntime(target)[key]=(ensureRuntime(target)[key]||[]).filter(e=>e.uncleansable);return;
    }}finally{statusSource=previous;flushAmazingWorld(bs);}
  }
  function resolveTacticalTurn(bs,actor,target){
    if(bs?.mode!=='auto-chess'||!isAlive(actor)||!isAlive(target)||tensura.inactive(bs,actor))return {skipped:true};activeCombat=bs;
    const own=bs.playerTeam.includes(actor)?'player':'enemy',line=own==='player'?bs.playerTeam:bs.enemyTeam,opposite=own==='player'?bs.enemyTeam:bs.playerTeam;
    if(!line.includes(actor)||!opposite.includes(target))return {skipped:true};
    bs.turn=own;bs[own==='player'?'playerIndex':'enemyIndex']=line.indexOf(actor);bs[own==='player'?'enemyIndex':'playerIndex']=opposite.indexOf(target);
    return resolveTurn(bs);
  }

  // Ball movement never resolves a native gauntlet turn. Only the clock advances
  // durations, and impacts use the native attack pipeline with explicit actors.
  const ballEntered=new WeakMap();
  function selectBallActor(bs,actor,target){
    if(bs?.mode!=='ball-arena'||!isAlive(actor)||tensura.inactive(bs,actor))return false;
    const side=bs.playerTeam.includes(actor)?'player':'enemy',line=side==='player'?bs.playerTeam:bs.enemyTeam,foes=side==='player'?bs.enemyTeam:bs.playerTeam;
    if(!line.includes(actor))return false;
    activeCombat=bs;bs.turn=side;bs[side+'Index']=line.indexOf(actor);
    if(target&&foes.includes(target))bs[side==='player'?'enemyIndex':'playerIndex']=foes.indexOf(target);
    ensureCurrentIndices(bs);return true;
  }
  function ballEntry(bs,actor,target){
    if(!target||!selectBallActor(bs,actor,target))return false;
    let entered=ballEntered.get(bs);if(!entered){entered=new WeakSet();ballEntered.set(bs,entered);}
    if(entered.has(actor))return true;
    entered.add(actor);
    bs.ballImpactActor=actor;bs.ballImpactTarget=target;
    const previous=statusSource;statusSource=actor;
    try{
      withLogActor(actor,()=>{
        safeLog('[ENTRY] '+(actor.display?.name||actor.card.name)+' made first enemy impact.','passive');
        // The native Reagan sacrifice/armor effect is triggered by entering the frontline.
        tensura.onMatchStart(bs,actor,target);reagan.frontline(bs);
        if(isAlive(actor)){runOnEntry(bs,actor);champions.entry(bs,actor);expansion.entry(bs,actor);}
        flushAmazingWorld(bs);
        content.lastHero(bs,teamOf(bs,actor));
      });
    }finally{statusSource=previous;delete bs.ballImpactActor;delete bs.ballImpactTarget;}
    return true;
  }
  function ballTurn(bs,actor,target){
    if(!selectBallActor(bs,actor,target))return;
    const previous=statusSource;statusSource=actor;const side=bs.turn;
    bs.turnCounter=bs.turnCount=Math.max(1,Math.floor(((bs.spatial?.time||0)+1e-7)/(window.SpatialCombat?.TURN_SECONDS||1.35)));
    try{phases.withTurn(bs,actor,()=>withLogActor(actor,()=>{
      const entered=ballEntered.get(bs)?.has(actor);
      if(!entered){tickStatusEffects(bs,actor);endActorTurn(bs,actor,side);expireFirstHumanCopies(bs,true);ensureCurrentIndices(bs);return;}
      expireFirstHumanCopies(bs);
      const wasStunned=isUnitStunned(actor),control=startActorTurn(bs,actor);
      actor.ballTurnBlocked=!!(control.skipped&&!wasStunned)&&!isUnitStunned(actor);
      endActorTurn(bs,actor,side);
      expireFirstHumanCopies(bs,true);flushAmazingWorld(bs);ensureCurrentIndices(bs);
    }));}finally{statusSource=previous;}
  }
  function ballAttack(bs,actor,target){
    if(!isAlive(target)||!selectBallActor(bs,actor,target)||!ballEntered.get(bs)?.has(actor)||actor.ballTurnBlocked||isUnitStunned(actor)||(bs.spatial?.time||0)<(bs.passiveDomain?.ballLockUntil||0))return {skipped:true};
    const previous=statusSource;statusSource=actor;
    try{
      let out,extra=false;
      for(let i=0;i<8&&isAlive(actor)&&isAlive(target)&&!isUnitStunned(actor);i++){
        delete bs.ballExtraAttacker;
        const hit=phases.withActor(bs,actor,()=>{
          const victim=resolveHypnosis(bs,actor,target);
          return performAttack(bs,actor,victim,{chainDepth:0});
        });
        if(!out)out=hit;else{out={...out,damage:(out.damage||0)+(hit.damage||0),hit:out.hit||hit.hit,killed:out.killed||hit.killed};}
        if(bs.ballExtraAttacker!==actor||hit.skipped||!isAlive(actor)||!isAlive(target))break;
        extra=true;
      }
      return {...(out||{skipped:true}),ballExtraTurn:extra};
    }finally{delete bs.ballExtraAttacker;statusSource=previous;ensureCurrentIndices(bs);}
  }

  for(const [key,ids] of [
    ['champion',SOURCE_CARDS.filter(c=>c.id.startsWith('tower-champion-')).map(c=>c.id)],
    ['raidSecret',['raid-secret-ace','raid-secret-marco','raid-secret-mihawk']],['expansion',expansion.ids],['questSkill',questSkills.ids],
    ['spooky',spooky.IDS],['fate',fate.IDS],['gomen',gomen.IDS],['shibuya',shibuya.IDS],['dragon',dragon.IDS],
    ['akatsuki',akatsuki.IDS],['titan',titan.IDS],['baller',baller.IDS],['sins',sins.IDS],['tensura',tensura.IDS],['bleach',bleach.IDS],
    ['tower200',tower200.IDS],['ragna',ragna.IDS],['mourner',[mourner.ID]],['enten',[enten.ID]],['reagan',[reagan.ID]],
    ['godValley',godValley.IDS],['yuno',[yuno.SPIRIT,yuno.DEMONIC,'yuno']],['requiem',[requiem.WIND,requiem.SPR,requiem.STWR]]
  ])journalModules.set(key,new Set(ids||[]));

  return Object.freeze({
    hookVersion:'20261203-winter-1',
    canEnemyChangeTeamOrder,
    damageDiagnostics:()=>({damageRecursionDepth,hitRecursionDepth,tacticalAttackDepth}),
    createIsolated: options => createPassiveRuntime(options),
    BASE_CRIT_CHANCE,
    BASE_CRIT_MULTIPLIER,
    MAX_CHAIN_ATTACKS,
    configureHost,
    ownedMimicPool,
    validMimicPool,
    ensureRuntime,
    applyRuntimeLevelGrowth,
    beginBattle(battleState) {
      if (!battleState) return;
      activeCombat = battleState;phases.reset(battleState);
      relic.prepareBattle(battleState);
      if(battleState.mode!=='ball-arena')tensura.onMatchStart(battleState);
      battleState.contentRewardWinners={};
      battleState.turnCounter = 0;
      battleState.turnCount = 0;
      battleState.passiveCashBonus = 0;
      battleState.damageTotals = { player: 0, enemy: 0 };
      battleState.passiveDomain = null;

      if (battleState.mode === 'tower') (battleState.enemyTeam || []).forEach(unit => window.TowerSystem?.protectEnemyUnit?.(unit));
      for (const team of [battleState.playerTeam || [], battleState.enemyTeam || []]) team.forEach((unit,index) => { logSides.set(unit,team===battleState.enemyTeam?'enemy':'player');unit.hasBeenAttacked=false;ensureRuntime(unit).initialLineupIndex = index; });
      for (const unit of allUnits(battleState)) {
        combatStats.reset(unit);
        const runtime = ensureRuntime(unit);godValley.prepare(battleState,unit);
        runtime.baseAtkAtBattleStart = Math.max(1, Number(unit.atk) || Number(unit.display?.atk) || 1);
        runtime.fateOriginal={hp:unit.maxHp,atk:unit.atk};
        runtime.displayAtkBonusPct = 0;
        runtime.displayHpBonusPct = 0;
        refreshUnitDisplay(unit);
      }

      captureMimicPools(battleState);
      if(battleState.mode!=='ball-arena')content.matchStart(battleState);
      if(battleState.mode==='auto-chess')host.prepareTactical?.(battleState);

      if(battleState.mode!=='ball-arena')for (const unit of [...(battleState.playerTeam || []), ...(battleState.enemyTeam || [])]) {
        if (!isAlive(unit)) continue;
        runOnEntry(battleState, unit);
        champions.entry(battleState, unit);
        expansion.entry(battleState, unit);
      }

      flushAmazingWorld(battleState);
      if(battleState.mode!=='ball-arena'){content.lastHero(battleState,battleState.playerTeam);content.lastHero(battleState,battleState.enemyTeam);questSkills.turn(battleState);}
      ensureCurrentIndices(battleState);
      godValley.syncAuras(battleState);
      host.renderBattleStats?.();
    },
    enterInfinityWave(battleState, enemies) {
      if (battleState?.mode !== 'infinity' || !Array.isArray(enemies)) throw Error('Invalid Infinity wave.');
      // Giữ hiệu ứng sau khi chết còn chờ; bỏ các bản ghi đã hoàn tất.
      battleState.infinity.retiredEnemies=[...(battleState.infinity.retiredEnemies||[]),...battleState.enemyTeam].filter(unit=>!isAlive(unit)&&passiveRuntimeFor(unit,'jogo').shibuya?.meteorPending);
      advanceTimedEffects(battleState);const oldEnemies=battleState.enemyTeam;
      battleState.contentRewardWinners={};
      battleState.enemyTeam=enemies;tensura.onWave(battleState,oldEnemies); battleState.enemyIndex=0;
      for (const [index,unit] of enemies.entries()) {
        logSides.set(unit,'enemy');combatStats.reset(unit);const runtime=ensureRuntime(unit);
        runtime.initialLineupIndex=index;runtime.baseAtkAtBattleStart=unit.atk;
        runtime.fateOriginal={hp:unit.maxHp,atk:unit.atk};godValley.prepare(battleState,unit);refreshUnitDisplay(unit);
      }
      ensureCurrentIndices(battleState);
      for (const unit of enemies) {if(!isAlive(unit))continue;runOnEntry(battleState,unit);champions.entry(battleState,unit);expansion.entry(battleState,unit);}
      ensureCurrentIndices(battleState);
    },
    resolveTurn,
    resolveTacticalTurn,advanceTimedEffects,
    ballEntry,ballTurn,ballAttack,ballControlled:isUnitStunned,ballInactive:(bs,u)=>tensura.inactive(bs,u),combatAtk:computeWeakenedAtk,
    tacticalEffect,
    tacticalSpeed:u=>content.speed(u),
    tacticalTargets:(bs,u)=>enemiesOf(bs,u),
    performAttack,
    resolveTrialCompanions(bs,advanceEnemy) {
      if(bs?.mode!=='exp-time-trial'||!bs.trial||bs.finished)return;
      const pending=bs.trialCompanionActions||[];bs.trialCompanionActions=[];
      for(const {owner,clone,duoState} of pending){
        if(!isAlive(owner)||!isAlive(clone)||duoState?.mode!=='naruto')continue;
        if(!advanceEnemy())break;
        const target=activeDefender(bs,clone);
        if(isAlive(target))champions.hit(bs,clone,target,computeWeakenedAtk(clone),{isFollowUp:true,followOwner:owner});
      }
      advanceEnemy();ensureCurrentIndices(bs);
    },
    getPassiveStatusBadges,getArenaPassiveStatusBadges,getBallPassiveProgress,getTurnFeedback:phases.feedback,isStandardTurn:phases.standard,
    getCombatStatusSummary,
    getRelicDetails(battle,unit){
      const r=unit?.relic,R=window.RelicSystem;if(!r||!R.validRoll(r))return null;
      const def=R.DEFINITIONS.find(d=>d.kind===r.kind),pct=n=>+(n*100).toFixed(2)+'%',crit=getCritStats(unit),follow=[];
      const bases={askeladd:[.10],'jotaro-kujo':[.50,.25],denji:[.33],'kamen-rider-kabuto':[.10],'uchiha-itachi':[.30],'uchiha-sasuke':[.15],'weather-shadow-monarch':[.30],kiritsu:[.60],'boss-event-alucard':[.66],'alexander-anderson':[.77],'madara-lubu':[.50],'tower-champion-bizare':[.33],'tower-champion-shadow-200':[.12],'tower-champion-heavenly-200':[.20],merlin:[.17],iskandar:[1],'the-legion':[.44],'the-clown':[.33],toji:[.80],'true-mahito':[.24],todo:[.53],'goku-ssj3':[.30],'ultimate-gohan':[1],'tower-champion-raining-200':[.80,.60,.40],woltekamui:[.22],'benimaru-jura':[.44],ulquiorra:[.75],'coyote-starrk':[.50]};
      for(const id of passiveIds(unit)){
        let values=bases[id];if(id==='speed-wizard')values=[Math.min(1,skillState(unit,id).followChance??.05)];
        if(id==='yuno'){follow.push('Yuno next-target rolls: '+[.45,.15].map(n=>pct(Math.min(1,n+relic.followBonus(unit)))).join(' / '));continue;}
        if(!values)continue;
        if(id==='alexander-anderson'&&questSkills.state(unit).lowHpUsed){follow.push('Pray to God follow-ups: disabled after low-HP transformation.');continue;}
        const chances=values.map(n=>id==='ultimate-gohan'||id==='iskandar'?n:Math.min(id==='woltekamui'?.72:1,fate.followChance(battle,unit,n)));
        follow.push((host.getCardById?.(id)||SOURCE_CARDS.find(c=>c.id===id))?.passive?.name+': '+chances.map(pct).join(' / ')+' initial follow-up chance (skill conditions apply).');
      }
      const match=R.compatibility(unit,r),active=r.kind==='enten_blade'?relic.followBonus(unit)>0:match.base.active;
      const lines=[R.describe(r).replace(/ Unbound\.$/,''),'Base roll: '+(active?'ACTIVE':'INACTIVE — requires '+match.base.conditions.map(c=>c.label).join(' + ')+'.'),...(match.unique?['Unique: '+(match.unique.active?'COMPATIBLE':'INCOMPATIBLE')]:[]),...follow,'Current total Crit Chance: '+pct(crit.chance)+'; Crit Damage: x'+crit.multiplier.toFixed(3),'Current total Dodge: '+getDisplayDodgeChance(unit)+'%.'];
      if(r.unique&&r.kind==='odm')lines.push('Secondary chain bonus: +'+pct(r.odmChainBonus)+' points per secondary roll, non-stacking; total chance capped at 99%. The first follow-up keeps its normal chance.');
      if(r.unique&&r.kind==='jackal_guns')lines.push('Living enemy ATK bonus: +'+pct(relic.dynamicAtk(battle,unit))+'.');
      if(r.unique&&r.kind==='bomb')lines.push('First-attack bonus: '+(relic.firstReady(unit)?'ready':'used this battle')+'.');
      if(r.kind==='alien_watch'&&relic.watchTurns(battle,unit))lines.push('HP bonus active for '+relic.watchTurns(battle,unit)+' more own turns.');
      if(unit.relicInherited)lines.push('Inherited battle copy from '+unit.relicOrigin+'. No inventory item created.');
      return {name:def.name,rarity:r.rarity,unique:r.unique,image:def.image,description:lines.join('\n'),baseActive:active,followBonus:relic.followBonus(unit)};
    },
    getGodValleyBadges:(unit,bs=activeCombat)=>godValley.badges(bs,unit),
    getArtifactDetails(battle,unit){return window.ArtifactSystem?.details(unit,godValley.entryTurns(battle,unit));},
    getHitCounts(unit){const r=ensureRuntime(unit);return {hits:r.successfulHits||0,followUps:r.followUpHits||0};},
    getDisplayDodgeChance,
    getPassiveTooltipData,
    getPassiveName,
    getPassiveDescription(unit) {
      const passive = champions.describe(unit) || getPassive(unit);
      const copied = (unit?.passiveState?.grimoire?.copies || []).filter(copy=>!unit.passiveState?.spookyStolenPassives?.[copy.id]).map(copy => host.getCardById?.(copy.id)?.passive).filter(Boolean);
      const description = {
        name: String(passive?.name || 'Passive'),
        description: String(passive?.description || '')
      };
      for(const extra of copied){description.name += ' + ' + extra.name; description.description += '\n\n' + extra.name + '\n' + extra.description;}
      if (ensureRuntime(unit)?.brotherSoul) {
        description.name += ' + Brother Soul';
        description.description += '\n\nBrother Soul\nEach successful attack has a separate 10% chance to apply Burn for 1 target turn, dealing 100% of this card\'s current ATK. Brother Soul lasts for the match; each Burn lasts 1 target turn and stacks with this card\'s other Burn effects.';
      }
      if(unit.isVegito){description.name='Potara Fusion · '+description.name;description.description+='\n\nPotara Fusion\n20% dodge; successful dodge grants +25% ATK damage on the next attack.';}
      return shibuya.describe(unit,fate.describe(unit,reagan.describe(unit,description)));
    },
    getPassiveDefinition(cardId) {
      const id = String(cardId || '').trim();
      const fallback = PASSIVE_DEFINITIONS[id];
      return fallback || { name: 'Unknown Passive', description: '' };
    },
    getPassiveTriggerClassification(cardId) {
      const id = String(cardId || '').trim();
      if(godValley.IDS.includes(id))return ['GOD_VALLEY_EVENT_HOOKS'];
      if(content.IDS.includes(id))return ['CONTENT_EVENT_HOOKS'];
      if(bleach.IDS.includes(id))return ['BLEACH_EVENT_HOOKS'];
      if(tensura.IDS.includes(id))return ['TENSURA_EVENT_HOOKS'];
      if(sins.IDS.includes(id))return ['SINS_ISOLATED_HOOKS'];
      if(baller.IDS.includes(id))return ['BALLER_ISOLATED_HOOKS'];
      if(titan.IDS.includes(id))return ['TITAN_ISOLATED_HOOKS'];
      if(akatsuki.IDS.includes(id))return ['AKATSUKI_ISOLATED_HOOKS'];
      if(id==='the-mourner')return ['MOURNER_ISOLATED_HOOKS'];
      if(id==='kagurabachi')return ['ENTEN_ISOLATED_HOOKS'];
      if(ragna.IDS.includes(id))return ['RAGNA_ISOLATED_HOOKS'];
      if(dragon.IDS.includes(id))return ['DRAGON_ISOLATED_HOOKS'];
      if(godValley.IDS.includes(id))return ['GOD_VALLEY_ISOLATED_HOOKS'];
      if (id.startsWith('tower-champion-')) return ['CHAMPION_ISOLATED_HOOKS'];
      if (id.startsWith('raid-secret-')) return ['RAID_SECRET_ISOLATED_HOOKS'];
      return Array.isArray(PASSIVE_TRIGGER_CLASSIFICATION[id]) ? [...PASSIVE_TRIGGER_CLASSIFICATION[id]] : [];
    },
    getPassiveDefinitions() {
      return PASSIVE_DEFINITIONS;
    },
    modifyVictoryRewards,rewardMultiplier,
    onVictory,
    onRoll,
    audit,auditTurnPhases,
    checkBattleWinner,
    ensureCurrentIndices,
    handleFatality(battleState, target, attacker, incomingDamage, context = {}) {
      return onFatalityAttempt(battleState, target, attacker, incomingDamage, context);
    }
  });
 }
 window.PassiveSystem = createPassiveRuntime();
})();
