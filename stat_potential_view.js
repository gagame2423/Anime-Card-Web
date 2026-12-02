/* Stat Potential menus and Card Index badges. All economy operations go
   through Inventory's single-store transaction. */
(function(host){
 'use strict';
 const P=host.StatPotential,doc=host.document,el=id=>doc.getElementById(id),I=()=>host.InventorySystem;
 const LABELS={atk:'ATK',passive:'Passive Power',hp:'HP'};
 const PATHS={atk:'M19 3 8.5 13.5m2.2 2.2 10.5-10.5V3h-2.2ZM8 13l3 3m-4-1 2 2m-3-1-3 3 2 2 3-3',passive:'m12 3 3.5 5.5L21 12l-5.5 3.5L12 21l-3.5-5.5L3 12l5.5-3.5L12 3Zm0 6v6m-3-3h6m8-9v4m-2-2h4',hp:'M12 21c-2.7-2.7-8.7-6.6-9.1-11a4.7 4.7 0 0 1 9.1-1.4 4.7 4.7 0 0 1 9.1 1.4c-.4 4.4-6.4 8.3-9.1 11Z'};
 const fmt=n=>Number(n).toLocaleString('en-US');
 const text=(node,value)=>{if(node&&node.textContent!==String(value))node.textContent=String(value);};
 const make=(tag,cls='',label)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n;};
 const icon=stat=>'<svg class="sp-icon sp-'+stat+'" viewBox="0 0 24 24" aria-hidden="true"><path d="'+PATHS[stat]+'"/></svg>';
 let bridge={},ui=null,selected='',opener=null,warning=null,changing=false;
 const rows=new Map();
 function gradeBadge(node,stat,value,hasCard=true){
  const grade=hasCard?P.grade(stat,value).label:'';
  node.dataset.grade=grade;text(node,grade||'N/A');
  node.title=hasCard?LABELS[stat]+' Potential: '+P.percent(value)+' · '+grade:'Pick a unit first';
 }
 function art(source,label,cls='sp-art'){
  const frame=make('span',cls),fallback=make('span','sp-art-fallback',label);frame.append(fallback);
  if(source){const image=make('img');image.alt='';image.decoding='async';image.loading='lazy';
   image.addEventListener('load',()=>{fallback.hidden=true;},{once:true});
   image.addEventListener('error',()=>image.remove(),{once:true});image.src=source;frame.append(image);}
  return frame;
 }
 function cardArt(card){return host.CardSkinSystem.art(card)||card.image;}
 function cubeSlot(node,cube,active){
  const count=I().quantity(cube.id);node.replaceChildren();
  if(!active){node.append(make('span','sp-cube-unknown','?'));node.setAttribute('aria-label','Pick a unit to show '+cube.name);return;}
  const image=art(cube.image,'◇','sp-cube-art'),amount=make('strong','sp-cube-count',fmt(count)+'/1');
  node.append(image,amount,make('small','sp-cube-name',cube.name));node.classList.toggle('is-empty',count===0);
  node.setAttribute('aria-label',fmt(count)+' '+cube.name+' owned; 1 required');
 }
 function current(){
  if(!selected)return null;const card=bridge.card?.(selected);
  return card&&bridge.owned?.(selected)?card:null;
 }
 function render(message=''){
  if(!ui)return;const card=current();if(!card)selected='';
  const row=I().getStatPotential(selected),active=Boolean(card),canRoll=active&&bridge.canAct?.()===true&&!changing;
  ui.pick.classList.toggle('is-selected',active);ui.pick.replaceChildren();
  if(card){
   ui.pick.dataset.rarity=card.rarity.toLowerCase();
   ui.pick.append(art(cardArt(card),card.name.slice(0,2)),make('small','sp-unit-level','Lv. '+bridge.level(card.id)),make('strong','sp-unit-name',card.name),make('span','sp-change','Change unit'));
   ui.pick.setAttribute('aria-label','Change unit: '+card.name);
  }else{delete ui.pick.dataset.rarity;ui.pick.append(make('span','sp-pick-plus','＋'),make('strong','','Pick unit'));ui.pick.setAttribute('aria-label','Pick unit');}
  text(ui.worth,P.worth(row[3]));ui.worthBar.value=row[3];
  ui.root.classList.toggle('sp-full-worth',row[3]===P.MAX_WORTH);
  P.STATS.forEach((stat,i)=>{const view=rows.get(stat);text(view.value,active?P.percent(row[i]):'—');view.value.dataset.sign=String(Math.sign(row[i]));gradeBadge(view.grade,stat,row[i],active);view.button.disabled=!canRoll||I().quantity(P.CUBES.one.id)<1;});
  ui.all.disabled=!canRoll||I().quantity(P.CUBES.all.id)<1;
  cubeSlot(ui.perfect,P.CUBES.one,active);cubeSlot(ui.regular,P.CUBES.all,active);
  text(ui.status,message||(!active?'Pick an owned unit to get started.':!canRoll?'Finish the current activity before rerolling.':row[3]===P.MAX_WORTH?'Full Worthiness · Your next reroll is guaranteed A- or better.':!I().quantity(P.CUBES.one.id)&&!I().quantity(P.CUBES.all.id)?'You need cubes to reroll this unit.':'Potential is shared by every copy and Mutation.'));
 }
 function matchingCards(){
  const query=ui.search.value.trim().toLocaleLowerCase();
  return (bridge.cards?.()||[]).filter(card=>!query||card.name.toLocaleLowerCase().includes(query)).sort((a,b)=>a.name.localeCompare(b.name));
 }
 function renderPicker(){
  const list=matchingCards();ui.cards.replaceChildren();
  for(const card of list){
   const button=make('button','sp-pick-card');button.type='button';button.dataset.spPick=card.id;button.dataset.rarity=card.rarity.toLowerCase();
   button.append(art(cardArt(card),card.name.slice(0,2)),make('strong','',card.name),make('small','','Lv. '+bridge.level(card.id)));ui.cards.append(button);
  }
  if(!list.length)ui.cards.append(make('p','sp-empty',ui.search.value?'No owned cards match your search.':'Roll a card before choosing a unit.'));
 }
 function renderRates(){
  const range=(stat,g)=>{const [low,high]=P.range(stat,g);return g.index===0?'≥ '+P.percent(low):P.percent(low)+' to '+P.percent(high);};
  const odds=(g,full)=>(P.ticksFor(g,full)/10000).toFixed(4)+'%';
  const table=make('table','sp-grade-table'),head=make('thead'),body=make('tbody'),header=make('tr');
  for(const label of ['Grade','ATK','Passive','HP','Base odds','Full worth']){
   const th=make('th','',label);th.scope='col';header.append(th);
  }
  head.append(header);
  for(const g of P.GRADES){
   const row=make('tr'),badge=make('b','sp-grade',g.label);badge.dataset.grade=g.label;
   const cell=make('th');cell.scope='row';cell.append(badge);row.append(cell);
   for(const stat of P.STATS){const td=make('td'),wrap=make('span','sp-table-stat');wrap.insertAdjacentHTML('beforeend',icon(stat));wrap.append(make('span','',range(stat,g)));td.append(wrap);row.append(td);}
   row.append(make('td','sp-rate-number',odds(g,false)),make('td','sp-rate-number',odds(g,true)));body.append(row);
  }
  table.append(head,body);ui.table.replaceChildren(table);
 }
 function show(dialog){if(!dialog.open)dialog.showModal();}
 function transact(which,confirmed=false){
  const card=current();if(!card||changing||bridge.canAct?.()!==true)return render('Finish the current activity before rerolling.');
  changing=true;
  try{
   const before=I().getStatPotential(card.id),answer=I().rerollPotential(card.id,which,confirmed);
   if(answer.confirm){
    warning={id:card.id,which,stats:before.slice(0,3).join(',')};
    text(ui.warningStats,P.STATS.filter((s,i)=>(which==='all'||s===which)&&P.grade(s,before[i]).index<5).map(s=>LABELS[s]+' '+P.grade(s,before[P.STATS.indexOf(s)]).label).join(' · '));
    show(ui.warning);return;
   }
   if(answer.ok)bridge.changed?.();
   const slots=(which==='all'?P.STATS:[which]).map(stat=>{const n=answer.row?.[P.STATS.indexOf(stat)]??0;return LABELS[stat]+' '+P.percent(n)+' ('+P.grade(stat,n).label+')';});
   return answer.ok?(answer.guaranteed?'Worthiness used. ':'')+slots.join(' · '):answer.message;
  }finally{changing=false;}
 }
 function roll(which,confirmed=false){const result=transact(which,confirmed);if(result)render(result);}
 function paintCardDetails(values=P.ZERO_STATS){
  text(el('previewPassivePower'),P.percent(values[1]));
  doc.querySelectorAll('[data-preview-potential]').forEach(node=>{const stat=node.dataset.previewPotential;gradeBadge(node,stat,values[P.STATS.indexOf(stat)]);});
 }
 function open(trigger){
  if(!ui||bridge.canAct?.()!==true)return false;
  const menu=el('utilityMenu');opener=menu?.querySelector('summary')||trigger||doc.activeElement;
  if(menu)menu.open=false;render();show(ui.root);return true;
 }
 function mount(){
  if(ui)return;
  ui={root:el('statPotentialModal'),pick:el('statPotentialPick'),picker:el('statPotentialPicker'),search:el('statPotentialSearch'),cards:el('statPotentialCards'),worth:el('statPotentialWorth'),worthBar:el('statPotentialWorthBar'),all:el('statPotentialAll'),perfect:el('statPerfectCube'),regular:el('statAllCube'),status:el('statPotentialStatus'),rates:el('statPotentialRateModal'),table:el('statPotentialRatesTable'),warning:el('statPotentialWarning'),warningStats:el('statPotentialWarningStats')};
  const wrapper=el('statPotentialRows');
  for(const stat of P.STATS){
   const row=make('div','sp-row'),box=make('div','sp-stat-box'),value=make('strong','sp-val'),badge=make('b','sp-grade'),button=make('button','sp-pink','Reroll');
   box.insertAdjacentHTML('afterbegin',icon(stat));const label=make('span','sp-stat-label',LABELS[stat]);label.append(value);box.append(label);
   button.type='button';button.setAttribute('aria-label','Reroll '+LABELS[stat]);button.addEventListener('click',()=>roll(stat));row.append(box,badge,button);wrapper.append(row);rows.set(stat,{value,grade:badge,button});
  }
  const dialogs=[ui.root,ui.picker,ui.rates,ui.warning];
  for(const dialog of dialogs){dialog.querySelectorAll('[data-sp-close]').forEach(n=>n.addEventListener('click',()=>dialog.close()));}
  // Keep the shared Arena/collection escape handler from closing dialogs
  // underneath a native top-layer picker, table or confirmation.
  doc.addEventListener('keydown',event=>{
   if(event.key!=='Escape')return;const dialog=dialogs.slice().reverse().find(n=>n.open);if(!dialog)return;
   event.preventDefault();event.stopImmediatePropagation();dialog.close();
  },true);
  ui.root.addEventListener('close',()=>{for(const d of dialogs.slice(1))if(d.open)d.close();opener?.focus({preventScroll:true});opener=null;});
  ui.warning.addEventListener('close',()=>{warning=null;});
  el('statPotentialOpen').addEventListener('click',event=>open(event.currentTarget));
  ui.pick.addEventListener('click',()=>{ui.search.value='';renderPicker();show(ui.picker);ui.search.focus();});
  ui.search.addEventListener('input',renderPicker);
  ui.cards.addEventListener('click',event=>{const id=event.target.closest?.('[data-sp-pick]')?.dataset.spPick;if(!id||!bridge.owned?.(id))return;selected=id;ui.picker.close();render();ui.pick.focus();});
  ui.all.addEventListener('click',()=>roll('all'));
  el('statPotentialRates').addEventListener('click',()=>{if(!ui.table.firstChild)renderRates();show(ui.rates);});
  el('statPotentialOverwrite').addEventListener('click',()=>{
   const request=warning;if(!request)return;warning=null;ui.warning.close();
   if(request.id!==selected||I().getStatPotential(selected).slice(0,3).join(',')!==request.stats)return render('Stats changed. Please review them before rerolling.');
   roll(request.which,true);
  });
 }
 // Manual QA only. No automatic drop or account write to Firestore.
 host.giveStatCubes=(statCubes=50,perfectCubes=50)=>{
  if(bridge.canAct?.()!==true)throw Error('Finish the current activity before adding test cubes.');
  for(const n of [statCubes,perfectCubes])if(!Number.isSafeInteger(n)||n<0)throw Error('Cube amounts must be nonnegative integers.');
  if(!I().transactItems(items=>{
   for(const [id,n]of [[P.CUBES.all.id,statCubes],[P.CUBES.one.id,perfectCubes]]){
    const cube=items[id];if(!cube||cube.quantity>Number.MAX_SAFE_INTEGER-n)return false;cube.quantity+=n;
   }return true;
  }))throw Error('Unable to save test cubes.');
  if(ui?.root.open)render('Test cubes added to Storage.');
  bridge.changed?.();
  return {statCubes:I().quantity(P.CUBES.all.id),perfectCubes:I().quantity(P.CUBES.one.id)};
 };
 host.StatPotentialView=Object.freeze({open,paintCardDetails,configure(options){bridge=options;mount();}});
})(window);
