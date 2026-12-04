/* Winter Capsule: commit first, then thaw, fracture, burst and reveal. */
(function(host){
 'use strict';
 const doc=host.document,root=doc.getElementById('winterCapsuleModal'),E=host.ChristmasEvent,R=host.GodValleyRewards,V=host.ChristmasView;
 let state=null,timer=null,prior=null,message='';
 const group='winter-capsule';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const f=n=>Number(n||0).toLocaleString('en-US');
 const ranking=['common','uncommon','rare','epic','legendary','mythic','secret'];
 const play=k=>host.GameAudio?.play(k,group);
 const cleared=()=>{if(timer!==null)host.clearTimeout(timer);timer=null;};
 const reduced=()=>host.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
 const btn=(action,label,more='')=>'<button type="button" data-wc="'+action+'" '+more+'>'+label+'</button>';
 const header=()=>'<header class="winter-header"><div><p>AURORA VAULT / WINTER WONDERLAND</p><h2 id="winterCapsuleTitle">Winter Capsule</h2></div>'+btn('close','×','class="winter-close" aria-label="Close Winter Capsule"')+'</header>';
 const owned=()=>host.InventorySystem.quantity(E.CAPSULE);
 function controls() {
   const n=owned(),pending=R.hasPending(E.CAPSULE),again=state?.rows?.length?'Open Again (x1)':pending?'Reveal Previous Rewards':'Open (x1)';
   return '<p class="wc-balance"><strong>'+f(n)+'</strong> in Storage</p><div class="wc-actions">'+btn('open',again,'class="winter-primary" '+(n||pending?'':'disabled'))+btn('five','Open x5',n>=5&&!pending?'':'disabled')+btn('close','Close')+'</div>'+
     '<p class="wc-message" role="status">'+esc(message)+'</p>';
 }
 function showIntro() {
   root.dataset.stage='intro';root.dataset.rarity='rare';
   const pool=E.pool(),total=pool.reduce((n,r)=>n+r.weight,0);
   const rates=pool.map(r=>{
     const name=(r.kind==='card'?host.ALL_CARDS.find(c=>c.id===r.id):host.InventorySystem.getItem(r.id))?.name||r.id;
     return '<li><span>'+esc(name)+(r.kind==='item'?' ×'+r.min+(r.min===r.max?'':'–'+r.max):'')+'</span><b>'+(r.weight/total*100).toFixed(2).replace(/\.00$/,'')+'%</b></li>';
   }).join('');
   root.innerHTML='<article class="winter-shell wc-shell">'+header()+'<div class="wc-intro"><div class="wc-icon-main">'+V.icon(E.CAPSULE)+'</div><p>Each capsule releases one winter reward.</p><details><summary>Reward odds</summary><ul>'+rates+'</ul></details>'+controls()+'</div></article>';
   root.querySelector('[data-wc="open"]:not(:disabled),[data-wc="close"]')?.focus();
 }
 function showReveal(){
   if(!root.open||!state?.rows?.length)return;
   cleared();host.GameAudio?.stop(group);
   root.dataset.stage='reveal';
   const cards=state.rows.map((row,i)=>{
     const d=R.display(row);if(!d)return '';
     const label=d.kind==='card'&&d.mutations.length?d.mutations.map(m=>m.name).join(' + '):d.subtitle;
     return '<button type="button" class="wc-prize" data-wc-prize="'+i+'"><span class="wc-prize-art">'+(d.kind==='item'?V.icon(row.id):'<span>✦</span><img src="'+esc(d.image||'')+'" alt="">')+'</span><b>'+esc(d.title)+'</b><span>'+esc(label)+' · ×'+f(d.quantity)+'</span></button>';
   }).join('');
   root.innerHTML='<article class="winter-shell wc-shell">'+header()+'<section class="wc-rewards" aria-label="Winter rewards"><p>'+(state.durability==='device'?'Stored in your account':'Rewards in Storage')+'</p><h3>'+state.rows.length+' Reward'+(state.rows.length>1?'s':'')+' Revealed</h3><div class="wc-loot">'+cards+'</div>'+controls()+'</section></article>';
   root.querySelector('[data-wc="open"]:not(:disabled),.wc-prize')?.focus();
 }
 function stage(){
   root.dataset.stage='charge';
   const flakes=Array.from({length:30},(_,i)=>'<i style="--a:'+i*12+'deg;--d:'+(86+i*17%145)+'px;--s:'+(i*13%60)+'ms">✦</i>').join('');
   root.innerHTML='<article class="winter-shell wc-shell">'+header()+'<section class="wc-stage" aria-label="Aurora opening animation"><div class="wc-aurora"></div><div class="wc-orbit"></div><div class="wc-cracks" aria-hidden="true"></div>'+
   '<div class="wc-icon-main">'+V.icon(E.CAPSULE)+'</div><div class="wc-snow" aria-hidden="true">'+flakes+'</div><div class="wc-wave"></div>'+
   '<p>THAWING THE AURORA</p>'+btn('skip','Skip','class="wc-skip"')+'</section></article>';
   root.querySelector('[data-wc="skip"]').focus();play('summon');
   timer=host.setTimeout(()=>{
     root.dataset.stage='burst';play('shield_break');
     timer=host.setTimeout(()=>{showReveal();play('rare_reveal');},reduced()?60:520);
   },reduced()?65:850);
 }
 function roll(count){
   if(!root.open||timer!==null||owned()<count&&!R.hasPending(E.CAPSULE))return;
   const result=R.open(E.CAPSULE,count);
   if(!result.ok){message=result.message;if(state?.rows?.length)showReveal();else showIntro();return;}
   state={rows:result.plan.rows,durability:result.durability};message=result.message;
   let rank=0;
   for(const row of state.rows){
     const item=row.kind==='item'&&host.InventorySystem.getItem(row.id);
     const rarity=String(item?.tier||R.display(row)?.rarity||'epic').toLowerCase();
     rank=Math.max(rank,ranking.indexOf(rarity));
   }
   root.dataset.rarity=ranking[rank];
   V.changed();stage();
 }
 function open(){
   if(!root||root.open||host.InstantPack?.active||host.TreasureChestOpening?.active||host.ChristmasView.inGame)return false;
   prior=doc.activeElement;state={rows:[]};message='';root.showModal();showIntro();play('modal_open');return true;
 }
 function finish(){
   if(!state)return;cleared();state=null;host.GameAudio?.stop(group);play('modal_close');
   root.replaceChildren();delete root.dataset.stage;delete root.dataset.rarity;V.changed();
   if(prior?.isConnected)prior.focus({preventScroll:true});prior=null;
 }
 function close(){if(root?.open)root.close();finish();}
 root?.addEventListener('click',e=>{
   const action=e.target.closest('[data-wc]')?.dataset.wc;
   if(action==='open')roll(1);
   else if(action==='five')roll(5);
   else if(action==='close')close();
   else if(action==='skip')showReveal();
   else {
     const tile=e.target.closest('[data-wc-prize]'),row=tile&&state?.rows[Number(tile.dataset.wcPrize)];
     if(row)host.RewardPreview.inspect(row,tile);
   }
 });
 root?.addEventListener('error',e=>{if(e.target?.tagName==='IMG')e.target.hidden=true;},true);
 root?.addEventListener('cancel',e=>{e.preventDefault();close();});
 root?.addEventListener('close',()=>{if(!root.open)finish();});
 doc.addEventListener('keydown',e=>{
   if(!root?.open||e.key!=='Escape'||host.RewardPreview?.active)return;
   e.preventDefault();e.stopImmediatePropagation();close();
 },true);
 host.WinterCapsule=Object.freeze({open,close,get active(){return Boolean(root?.open);}});
})(window);
