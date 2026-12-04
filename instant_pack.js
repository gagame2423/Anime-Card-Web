/* Booster presentation. All pulls and the debit are committed before showing
   the pack; ripping, skipping, replaying UI, and closing never roll rewards. */
(function(host){
 'use strict';
 const doc=host.document,root=doc.getElementById('instantPackModal'),R=host.GodValleyRewards;
 const RARITY=['Common','Uncommon','Rare','Epic','Legendary','Mythic','Secret'];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let session=null,timer=null,bridge={},down=null;
 const reduced=()=>host.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
 const artPath=R.PACK_ART;
 const play=key=>host.GameAudio?.play(key,'instant-pack');
 function grouped(plan){
  const entries=new Map();
  for(const slot of plan.rows){
   const key=slot.kind==='miss'?'miss':slot.id+'|'+[...slot.mutationIds].sort().join('+');
   const old=entries.get(key);
   if(old)old.quantity++;
   else entries.set(key,{...R.display(slot),key,slot});
  }
  return [...entries.values()].sort((a,b)=>RARITY.indexOf(b.rarity)-RARITY.indexOf(a.rarity)||(b.chance||0)-(a.chance||0)||a.title.localeCompare(b.title)||a.key.localeCompare(b.key));
 }
 function header(kicker,title){
  return '<header class="ip-header"><div><p>'+kicker+'</p><h2 id="instantPackTitle">'+title+'</h2></div></header>';
 }
 function present(state){
  const size=state.pack.quantity,highest=state.rows.find(r=>r.rarity)?.rarity||'Common';
  const sparkles=Array.from({length:22},(_,i)=>'<i style="--tx:'+((i*67)%301-150)+'px;--ty:-'+(60+(i*43)%220)+'px;--spin:'+(37*i)+'deg;--delay:'+(i%5)*32+'ms"></i>').join('');
  root.dataset.rarity=highest.toLowerCase();
  root.innerHTML=`<article class="ip-shell">
    ${header('GOD VALLEY / BOOSTER VAULT',esc(state.pack.name))}
    <button type="button" class="ip-skip" data-ip="skip">Skip</button>
    <section class="ip-stage" aria-label="Booster opening">
     <div class="ip-aura"></div><div class="ip-orbit ip-orbit-a"></div><div class="ip-orbit ip-orbit-b"></div>
     <span class="ip-size">×${size}</span>
     <button type="button" data-ip="tear" class="ip-pack" aria-label="Tear open this Instant Pack">
      <span class="ip-fallback" hidden>INSTANT PACK</span>
      <img draggable="false" class="ip-pack-sealed" src="${artPath}" alt="Hand-drawn Instant Pack">
      <img draggable="false" class="ip-pack-body" src="${artPath}" alt="">
      <img draggable="false" class="ip-pack-strip" src="${artPath}" alt="">
      <span class="ip-crimp"></span><span class="ip-flare"></span><span class="ip-particles">${sparkles}</span>
     </button>
    </section>
    <footer class="ip-footer"><span class="ip-guide">TAP OR SWIPE THE SEAM</span><strong>${esc(highest.toUpperCase())} SIGNAL</strong><span role="status">${esc(session.saveNote||'Your pulls are already secured.')}</span></footer>
   </article>`;
  root.dataset.stage='sealed';root.querySelector('[data-ip="tear"]')?.focus({preventScroll:true});
 }
 function clear(){if(timer!==null)host.clearTimeout(timer);timer=null;}
 function reveal(){
  if(!session||!root.open)return;
  clear();host.GameAudio?.stop('instant-pack');root.dataset.stage='result';
  const won=session.rows.reduce((n,r)=>n+(r.kind==='card'?r.quantity:0),0);
  const tiles=session.rows.map((r,i)=>{
   const mutations=r.mutations||[],names=mutations.map(m=>m.name).join(' + ');
   const visual=r.image?'<img src="'+esc(r.image)+'" loading="lazy" alt=""><span class="ip-portrait-fallback" hidden>✦</span>':'<span class="ip-portrait-fallback">◇</span>';
   const odds=r.chance>0?'1 in '+r.chance.toLocaleString('en-US'):'No card drawn';
   return `<button type="button" class="ip-result-card" data-ip-result="${i}" data-rarity="${esc(r.rarity?.toLowerCase()||'common')}" ${r.kind==='miss'?'disabled':''}>
    <div class="ip-result-image">${visual}<span class="ip-quantity">x${r.quantity}</span></div>
    <div class="ip-result-body"><small>${esc(r.rarity||'MISSED')}</small><b>${esc(r.title)}</b><small>${esc(odds)}</small>
    ${names?'<span class="ip-mutation">'+esc(names)+'</span>':''}</div></button>`;
  }).join('');
  root.innerHTML=`<article class="ip-shell ip-results">
    ${header('GOD VALLEY / OPENING COMPLETE','Instant Pack Results')}
    <button type="button" class="ip-skip" data-ip="close" aria-label="Close Instant Pack Results">×</button>
    <div class="ip-result-summary"><strong>${won} cards / ${session.pack.quantity} rolls</strong><span>Sorted by rarity · identical pulls grouped</span></div>
    <section class="ip-results-grid" aria-label="Pulled cards">${tiles}</section>
    <footer class="ip-footer"><span>${esc(session.saveNote||'ADDED TO CARD INDEX')}</span><button type="button" class="ip-continue" data-ip="close">Continue</button></footer>
  </article>`;
  const buttons=root.querySelectorAll('.ip-mutation');
  let m=0;for(const r of session.rows){if(!r.mutations?.length)continue;
   const colors=r.mutations.map(v=>v.color||host.MutationSystem?.theme?.(v)?.color).filter(c=>/^#[a-f0-9]{3,8}$/i.test(c||''));
   if(colors.length)buttons[m]?.style.setProperty('--ip-mutation',colors[0]);m++;
  }
  root.querySelector('.ip-continue')?.focus({preventScroll:true});
 }
 function tear(){
  if(!session||root.dataset.stage!=='sealed')return;
  clear();root.dataset.stage='rip';play('shield_break');
  timer=host.setTimeout(reveal,reduced()?65:760);
 }
 function finishClose(){
  if(!session)return;
  const previous=session.previous;
  clear();session=null;down=null;host.GameAudio?.stop('instant-pack');
  root.replaceChildren();delete root.dataset.stage;delete root.dataset.rarity;
  bridge.changed?.();if(previous?.isConnected)previous.focus({preventScroll:true});
 }
 function close(){if(root?.open)root.close();finishClose();}
 function open(id){
  const pack=R.pack(id);if(!pack||!root||root.open||host.TreasureChestOpening?.active)return {ok:false,message:'Close the current opening first.'};
  const result=R.open(id);if(!result.ok)return result;
  session={pack,rows:grouped(result.plan),previous:doc.activeElement,saveNote:result.message};
  root.showModal();present(session);play('summon');
  timer=host.setTimeout(tear,reduced()?65:1250);return {ok:true};
 }
 if(root){
  root.addEventListener('click',event=>{
   const action=event.target.closest('[data-ip]')?.dataset.ip;
   if(action==='skip')reveal();
   else if(action==='tear')tear();
   else if(action==='close')close();
   else{const tile=event.target.closest('[data-ip-result]'),row=tile&&session?.rows[Number(tile.dataset.ipResult)];if(row?.kind==='card')host.RewardPreview.inspect(row.slot,tile);}
  });
  root.addEventListener('pointerdown',event=>{
   const tile=event.target.closest?.('.ip-pack');if(!tile||root.dataset.stage!=='sealed')return;
   down={id:event.pointerId,x:event.clientX};tile.setPointerCapture?.(event.pointerId);
  });
  root.addEventListener('pointerup',event=>{if(down?.id===event.pointerId&&Math.abs(event.clientX-down.x)>18)tear();down=null;});
  root.addEventListener('pointercancel',()=>{down=null;});
  root.addEventListener('error',event=>{
   const image=event.target;if(image?.tagName!=='IMG')return;
   const fallback=image.parentElement?.querySelector('.ip-fallback,.ip-portrait-fallback');
   image.hidden=true;if(fallback)fallback.hidden=false;
  },true);
  root.addEventListener('cancel',event=>{event.preventDefault();if(root.dataset.stage==='result')close();else reveal();});
  root.addEventListener('close',()=>{if(!root.open)finishClose();});
  doc.addEventListener('keydown',event=>{
   if(!root.open||host.RewardPreview?.active||event.key!=='Escape')return;
   event.preventDefault();event.stopImmediatePropagation();
   if(root.dataset.stage==='result')close();else reveal();
  },true);
 }
 host.InstantPack=Object.freeze({open,close,grouped,configure(options){bridge=options||{};},get active(){return root?.open===true;}});
})(window);
