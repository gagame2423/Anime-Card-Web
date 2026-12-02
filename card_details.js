/* Index presentation stays separate from rolls and combat. */
(function(host){
 'use strict';
 let bridge={},current=null,currentVariant='',ui=null,gearCard=null,gearTab='relic',selected='',opener=null;
 const ABILITIES=[['Bleed',/\bbleed(?:ing)?\b/i],['Heal',/\bheal(?:s|ing|ed)?\b/i],['Stun',/\bstun(?:s|ned)?\b/i],['Freeze',/\bfreez(?:e|es|ing)\b|\bfrozen\b/i],['Follow Up',/follow[ -]?up/i],['Shield',/\bshield(?:s|ed)?\b/i],['Hindered',/\bhind(?:ered|red)\b/i],['Summon',/\bsummon(?:s|ed|ing)?\b|\bclone(?:s|d)?\b/i]];
 const tags=card=>ABILITIES.filter(([,pattern])=>pattern.test(card?.passive?.description||'')).map(([name])=>name);
 const el=id=>host.document.getElementById(id);
 function mount(){if(ui)return true;ui={select:el('previewMutationSelect'),evolve:el('previewEvolveButton'),lock:el('previewLockButton'),equip:el('previewEquipButton'),slot:el('previewRelicSlot'),artifact:el('previewArtifactSlot'),categories:el('previewCategories'),tags:el('previewAbilityTags'),picker:el('cardRelicPicker'),list:el('cardRelicList'),inspect:el('cardGearInspect'),equipGear:el('cardGearEquip'),unequip:el('cardRelicUnequip'),status:el('cardRelicStatus')};if(Object.values(ui).some(v=>!v)){ui=null;return false;}
  ui.select.addEventListener('change',()=>bridge.selectVariant?.(ui.select.value));
  ui.lock.addEventListener('click',()=>{if(current&&bridge.canAct?.()!==false)bridge.toggleLock?.(current.id);});
  ui.evolve.addEventListener('click',()=>{if(current)host.EvolutionSystem?.open(current.id,currentVariant);});
  ui.equip.addEventListener('click',()=>current&&openGear(current.id,'relic'));
  ui.slot.addEventListener('click',()=>current&&openGear(current.id,'relic'));
  ui.artifact.addEventListener('click',()=>current&&openGear(current.id,'artifact'));
  el('cardRelicPickerClose').addEventListener('click',closeGear);
  ui.picker.addEventListener('click',event=>{
   if(event.target===ui.picker){closeGear();return;}
   const next=event.target.closest('[data-gear-tab]')?.dataset.gearTab;
   if(next&&next!==gearTab){gearTab=next;selected='';ui.status.textContent='';paintGear();}
  });
  ui.list.addEventListener('click',event=>{const choice=event.target.closest('[data-gear-id]');if(choice)selectGear(choice.dataset.gearId);});
  ui.list.addEventListener('dblclick',event=>{const choice=event.target.closest('[data-gear-id]');if(choice){selectGear(choice.dataset.gearId);equipGear();}});
  ui.equipGear.addEventListener('click',equipGear);
  ui.unequip.addEventListener('click',()=>{
   const item=equipped(),ok=item&&(gearTab==='artifact'?host.ArtifactSystem.bind(item.id,null):host.RelicSystem.bind(item.id,null));
   ui.status.textContent=ok?'Gear unequipped.':'Unable to unequip right now.';if(ok)paintGear();
  });
  host.document.addEventListener('keydown',event=>{
   if(!gearCard||ui.picker.classList.contains('hidden')||event.key!=='Escape')return;
   event.preventDefault();event.stopImmediatePropagation();closeGear();
  },true);
  return true;
 }
 function chip(name,kind){const node=host.document.createElement('span');node.className='details-chip '+kind;node.textContent=name;return node;}
 function render(card,variants,selected,locked){if(!mount())return;current=card;currentVariant=selected.key;ui.evolve.hidden=!host.EvolutionSystem?.recipesFor(card.id).length;ui.evolve.disabled=bridge.canAct?.()===false;ui.select.replaceChildren();for(const v of variants){const option=host.document.createElement('option');option.value=v.key;option.textContent=(v.mutations.map(m=>m.name).join(' + ')||'Normal')+' · x'+v.count;ui.select.append(option);}ui.select.value=selected.key;
  ui.lock.textContent=locked?'🔒 Locked':'🔓 Unlocked';ui.lock.setAttribute('aria-pressed',String(locked));ui.lock.disabled=bridge.canAct?.()===false;
  ui.categories.replaceChildren(...(card.category||[]).map(c=>chip(c,'category')));ui.tags.replaceChildren(...tags(card).map(c=>chip(c,'ability-'+c.toLowerCase().replace(' ','-'))));
  const relic=host.RelicSystem.equipped(card.id),artifact=host.ArtifactSystem.equipped(card.id);
  paintSlot(ui.slot,relic,'Relic');paintSlot(ui.artifact,artifact,'Artifact');ui.equip.disabled=bridge.canAct?.()===false;
 }
 function image(item,icon){
   const frame=host.document.createElement('span'),fallback=host.document.createElement('span');frame.className='gv-gear-art';fallback.textContent=item?.icon||icon;frame.append(fallback);
   if(item?.image){const img=host.document.createElement('img');img.alt='';img.loading='lazy';img.addEventListener('load',()=>fallback.hidden=true,{once:true});img.addEventListener('error',()=>img.remove(),{once:true});img.src=item.image;frame.append(img);}
   return frame;
 }
 function paintSlot(node,item,label){
  node.replaceChildren(image(item,label==='Artifact'?'☄':'◆'));
  const info=item?(label==='Artifact'?host.ArtifactSystem.describe(item.metadata.artifact):host.RelicSystem.describe(item.metadata.relic,item.metadata.binding)):'No '+label+' equipped · choose '+label;
  node.title=info;node.setAttribute('aria-label',item?'Inspect '+item.name:info);
  node.classList.toggle('is-equipped',Boolean(item));
 }
 const equipped=()=>gearTab==='relic'?host.RelicSystem.equipped(gearCard?.id):host.ArtifactSystem.equipped(gearCard?.id);
 const getItem=id=>(gearTab==='relic'?host.RelicSystem:host.ArtifactSystem).get(id);
 const owned=()=>Boolean(gearCard&&bridge.owned?.(gearCard.id));
 function isMatch(item){
  if(gearTab==='artifact')return host.ArtifactSystem.compatible(gearCard,item);
  const match=host.RelicSystem.compatibility(gearCard,item);return Boolean(match.base.active||match.unique?.active);
 }
 function selectGear(id){if(!getItem(id))return;selected=id;ui.status.textContent='';paintSelection();}
 function setGrade(row,grade){const badge=host.document.createElement('b');badge.className='gv-grade';badge.dataset.grade=grade;badge.textContent=grade;row.append(badge);}
 function paintSelection(){
  const item=getItem(selected),wearing=equipped();
  for(const n of ui.list.querySelectorAll('[data-gear-id]'))n.setAttribute('aria-pressed',String(n.dataset.gearId===selected));
  ui.inspect.replaceChildren();
  if(!item)ui.inspect.textContent='Select a tile to inspect its exact effects.';
  else if(gearTab==='relic'){
   ui.inspect.innerHTML=host.RelicInspection.markup(item,{card:gearCard,cards:[{card:gearCard,owned:owned()}],binding:true});
   if(!isMatch(item)){const notice=host.document.createElement('small');notice.textContent='No active Relic effect for '+gearCard.name+'.';ui.inspect.append(notice);}
  }else{
   const d=host.ArtifactSystem.defOf(item),head=host.document.createElement('header'),title=host.document.createElement('h3');
   title.textContent=item.name;head.append(image(item,'☄'),title);setGrade(head,item.metadata.artifact.grade);
   const target=host.document.createElement('p');target.className='gv-gear-target';target.textContent='Compatible unit · '+d.target;
   const stats=host.document.createElement('p');stats.className='gv-gear-values';stats.textContent=host.ArtifactSystem.describe(item.metadata.artifact);
   ui.inspect.append(head,target,stats);
  }
  ui.equipGear.disabled=!item||!owned()||bridge.canAct?.()===false||item.id===wearing?.id||gearTab==='artifact'&&!isMatch(item);
  ui.equipGear.textContent=item&&item.id===wearing?.id?'Equipped':'Equip';
  ui.unequip.textContent='Unequip '+(gearTab==='relic'?'Relic':'Artifact');
  ui.unequip.disabled=!wearing||bridge.canAct?.()===false;
 }
 function paintGear(){
  const item=equipped(),rows=(gearTab==='relic'?host.RelicSystem:host.ArtifactSystem).list()
   .map(row=>({item:row,fit:isMatch(row)})).sort((a,b)=>Number(b.item.id===item?.id)-Number(a.item.id===item?.id)||Number(b.fit)-Number(a.fit)||a.item.name.localeCompare(b.item.name));
  if(!rows.some(r=>r.item.id===selected))selected=item?.id||rows.find(r=>r.fit)?.item.id||rows[0]?.item.id||'';
  ui.list.replaceChildren();
  for(const {item:row,fit} of rows){
   const btn=host.document.createElement('button'),title=host.document.createElement('strong');btn.type='button';btn.dataset.gearId=row.id;
   btn.className='gv-gear-tile'+(fit&&owned()?' is-fit':' is-mismatch')+(item?.id===row.id?' is-equipped':'');
   btn.title=row.name;title.textContent=row.name;btn.append(image(row,gearTab==='artifact'?'☄':'◆'),title);
   if(gearTab==='artifact')setGrade(btn,row.metadata.artifact.grade);
   else{const badge=host.document.createElement('small');badge.textContent=row.metadata.relic.unique?'Unique':row.metadata.relic.rarity;btn.append(badge);}
   ui.list.append(btn);
  }
  if(!rows.length)ui.list.textContent=gearTab==='artifact'?'No Artifacts owned. Find them in Treasure Chests.':'No Relics owned. Craft one in the Relic Forge.';
  for(const tab of ui.picker.querySelectorAll('[data-gear-tab]'))tab.setAttribute('aria-selected',String(tab.dataset.gearTab===gearTab));
  paintSelection();
 }
 function equipGear(){
  if(ui.equipGear.disabled||!gearCard)return;
  const ok=gearTab==='artifact'?host.ArtifactSystem.bind(selected,gearCard.id):host.RelicSystem.bind(selected,{cardId:gearCard.id});
  ui.status.textContent=ok?'Equipped on all copies of '+gearCard.name+'.':'Unable to equip. Check compatibility or current activity.';
  if(ok)paintGear();
 }
 function openGear(cardId,tab='relic',id=''){
  if(!mount())return false;
  const card=host.ALL_CARDS.find(c=>c.id===cardId);if(!card)return false;
  gearCard=card;gearTab=tab==='artifact'?'artifact':'relic';selected=id;opener=host.document.activeElement;
  el('cardRelicPickerTitle').textContent='Equip · '+card.name;ui.status.textContent=owned()?'':'Own this card to equip gear.';
  paintGear();ui.picker.classList.remove('hidden');el('cardRelicPickerClose').focus({preventScroll:true});return true;
 }
 function closeGear(){
  gearCard=null;ui?.picker.classList.add('hidden');if(opener?.isConnected)opener.focus({preventScroll:true});opener=null;
 }
 host.CardDetailsSystem=Object.freeze({tags,render,openGear,closeGear,configure(options){bridge=options||{};mount();}});
})(window);
