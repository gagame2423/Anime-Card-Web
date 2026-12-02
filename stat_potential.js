/* Stat Potential progression. Integers in tenths prevent float drift at grade
   boundaries and while accumulating 1,000 takedowns. Account data belongs to
   Inventory so a reroll and its cube consumption share one storage write. */
(function(host){
 'use strict';
 const STATS=Object.freeze(['atk','passive','hp']),TOTAL=1000000,MAX_WORTH=1000;
 const CUBES=Object.freeze({
  all:Object.freeze({id:'stat_cube',name:'Stat Cube',type:'material',tier:'epic',icon:'◇',image:'assets/items/statcube.png',description:'Spend one in Stat Potential to reroll ATK, Passive Power and HP together.'}),
  one:Object.freeze({id:'perfect_stat_cube',name:'Perfect Stat Cube',type:'material',tier:'legendary',icon:'✦',image:'assets/items/perstatcube.png',description:'Spend one in Stat Potential to reroll a single selected stat.'})
 });
 const GRADES=Object.freeze([
  ['SSS',200,100,300,1349],['SS',192,96,288,1450],['S+',185,93,278,1650],['S',178,89,267,1800],['S-',170,85,255,1948],
  ['A+',148,73,222,14803],['A',125,63,188,29000],['A-',100,50,150,55000],
  ['B+',65,34,98,108000],['B',30,17,45,160000],['B-',0,0,0,184000],
  ['C+',-30,-20,-45,170000],['C',-65,-50,-98,146000],['C-',-100,-100,-150,125000]
 ].map(([label,atk,passive,hp,weight],index)=>Object.freeze({label,atk,passive,hp,weight,index})));
 const HIGH=GRADES.slice(0,5).reduce((sum,g)=>sum+g.weight,0);
 const A=GRADES.slice(5,8),A_WEIGHT=A.reduce((sum,g)=>sum+g.weight,0);
 const ZERO=Object.freeze([0,0,0,0]),ZERO_STATS=Object.freeze([0,0,0]);
 const known=new Set((host.ALL_CARDS||[]).map(card=>card.id));
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const statIndex=stat=>STATS.indexOf(stat);
 function validStats(row){
  return Array.isArray(row)&&row.length===3&&STATS.every((stat,i)=>Number.isInteger(row[i])&&row[i]>=GRADES.at(-1)[stat]&&row[i]<=GRADES[0][stat]);
 }
 function validRecord(row){
  return Array.isArray(row)&&row.length===4&&validStats(row.slice(0,3))&&Number.isInteger(row[3])&&row[3]>=0&&row[3]<=MAX_WORTH;
 }
 function validSave(records){
  return Boolean(records&&typeof records==='object'&&!Array.isArray(records)&&Object.keys(records).every(id=>known.has(id)&&validRecord(records[id])));
 }
 function normalize(records){
  return Object.fromEntries(Object.entries(records&&typeof records==='object'&&!Array.isArray(records)?records:{}).filter(([id,row])=>known.has(id)&&validRecord(row)&&row.some(Boolean)).map(([id,row])=>[id,[...row]]));
 }
 function grade(stat,value){return GRADES.find(g=>value>=g[stat])||GRADES.at(-1);}
 function range(stat,g){
  const previous=GRADES[g.index-1];
  return [g[stat],previous?previous[stat]-1:g[stat]];
 }
 const percent=value=>((value>0?'+':'')+(value/10).toFixed(1)+'%');
 const worth=value=>(value/10).toFixed(1)+'%';
 const factor=value=>1+(Number(value)||0)/1000;
 const unitFactor=unit=>factor(unit?.statPotential?.[1]??unit?.companionOwner?.statPotential?.[1]);
 const amount=(unit,value)=>value*unitFactor(unit);
 // One is the neutral point for buff/mitigation multipliers. Do not turn an
 // identity multiplier into a bonus, or change implicit immunity (zero).
 const relative=(unit,value)=>{
  const multiplier=unitFactor(unit);
  return multiplier===1||value===0||value===1?value:Math.max(0,1+(value-1)*multiplier);
 };
 const statusSources=new WeakMap();
 function rememberStatus(unit,key,source){
  let values=statusSources.get(unit);
  if(!values)statusSources.set(unit,values=Object.create(null));
  values[key]=unitFactor(source);
 }
 const statusRate=(unit,key,base)=>Math.max(0,Math.min(1,base*(statusSources.get(unit)?.[key]??1)));
 const rate=(unit,value)=>Math.max(0,Math.min(1,amount(unit,value)));
 const unitRoll=random=>Math.max(0,Math.min(1-Number.EPSILON,Number(random())||0));
 function draw(stat,full=false,random=Math.random){
  if(!STATS.includes(stat))throw Error('Unknown Stat Potential slot.');
  let ticket=unitRoll(random)*TOTAL,pool=GRADES;
  // The top 8,197 tickets are exactly the same at full Worthiness. Re-map
  // only the non-S bucket, preserving the relative A-tier weights.
  if(full&&ticket>=HIGH){ticket=(ticket-HIGH)*A_WEIGHT/(TOTAL-HIGH);pool=A;}
  let selected=pool.at(-1);
  for(const g of pool){if(ticket<g.weight){selected=g;break;}ticket-=g.weight;}
  const [min,max]=range(stat,selected);
  // Always take a fresh draw even when SSS has just one possible value.
  return min+Math.floor(unitRoll(random)*(max-min+1));
 }
 function roll(row,which,random=Math.random){
  if(!validRecord(row)||which!=='all'&&!STATS.includes(which))throw Error('Invalid Stat Potential roll.');
  const full=row[3]===MAX_WORTH,next=[...row],rolled=which==='all'?STATS:[which];
  for(const stat of rolled)next[statIndex(stat)]=draw(stat,full,random);
  if(full)next[3]=0;
  return next;
 }
 const high=(row,which)=>STATS.some((stat,i)=>(which==='all'||which===stat)&&grade(stat,row[i]).index<5);
 const cubeFor=which=>which==='all'?CUBES.all:CUBES.one;
 function ticksFor(g,full){return full&&g.index>=5?(g.index<8?g.weight/A_WEIGHT*(TOTAL-HIGH):0):g.weight;}
 function statsAt(card,levelFactor,mutationFactors,potential=ZERO_STATS){
  const atk=(Number(card?.stats?.atk)||0)*levelFactor*factor(potential[0])*mutationFactors.atk;
  const hp=(Number(card?.stats?.hp)||0)*levelFactor*factor(potential[2])*mutationFactors.hp;
  return {atk:Math.max(0,Math.round(atk)),hp:Math.max(0,Math.round(hp))};
 }
 function snapshot(id){return (host.InventorySystem?.getStatPotential(id)||ZERO).slice(0,3);}
 function creditOriginal(battle,killer,victim){
  if(!battle||!battle.enemyTeam?.includes(victim)||!killer||!victim||victim.isExpMonster)return null;
  const visited=new Set();
  while(killer&&!killer.progressCardId&&!visited.has(killer)){
   visited.add(killer);killer=killer.companionOwner||killer.championOwner||killer.expansionOwner||killer.hermesOwner||killer.questOwner||killer.reaganOwner||killer.shibuyaOwner||killer.iskandarOwner;
  }
  const id=killer?.progressCardId;
  return known.has(id)&&battle.playerTeam?.includes(killer)?{id,owner:killer.portalOwnerId||null}:null;
 }
 // Also used by Portal's one-transaction result settlement.
 function addTakedowns(record,tally){
  const current=record.statPotential||{},next={...current};let changed=false;
  for(const [id,n]of Object.entries(tally||{})){
   if(!known.has(id)||!Number.isSafeInteger(n)||n<1)continue;
   const saved=own(current,id)&&validRecord(current[id])?current[id]:ZERO;
   const count=Math.min(MAX_WORTH,saved[3]+n);
   if(count!==saved[3]){next[id]=[saved[0],saved[1],saved[2],count];changed=true;}
  }
  if(changed)record.statPotential=next;
  return changed;
 }
 host.StatPotential=Object.freeze({STATS,TOTAL,MAX_WORTH,CUBES,GRADES,HIGH,ZERO,ZERO_STATS,known:id=>known.has(id),validStats,validRecord,validSave,normalize,grade,range,percent,worth,factor,unitFactor,amount,relative,rate,rememberStatus,statusRate,draw,roll,high,cubeFor,ticksFor,statsAt,snapshot,creditOriginal,addTakedowns});
})(window);
