/* Responsive Winter Lodge, owned-agent selection, input, and shop. */
(function(host){
 'use strict';
 const D=host.document,E=host.ChristmasEvent,G=host.ChristmasMinigames;
 const lodge=D.getElementById('christmasModal'), shop=D.getElementById('winterShopModal');
 const fmt=new Intl.NumberFormat('en-US'),nf=n=>fmt.format(n||0);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let bridge={},cards=[],selected='',view='hub',run=null,outcome=null,raf=0,tick=null,scene=null,mode=null,priorFocus=null,shopFocus=null,paused=false;
 let renderId='',frameTime=0,acc=0,hudElapsed=0,lastDate=-1,shopMessage='',shopCatalog=[],imgCache=new Map();
 const RUSH_GUIDE_KEY='anime_card_rng_winter_rush_guide_v1';
 let rushGuide={seen:false,mode:'auto'};
 try{
   const saved=JSON.parse(host.localStorage.getItem(RUSH_GUIDE_KEY)||'null');
   if(saved&&['auto','on','off'].includes(saved.mode))rushGuide={seen:saved.seen===true,mode:saved.mode};
 }catch(_){}
 function storeGuide(){try{host.localStorage.setItem(RUSH_GUIDE_KEY,JSON.stringify(rushGuide));}catch(_){}}
 const input={x:0,y:0,held:new Set(),acts:[],pointer:null,pointerDown:false,goal:null}, stick={x:0,y:0,id:null}, directions=new Map();let down=null;
 const effect=(key)=>host.GameAudio?.play(key,'winter');
 const button=(act,label,attrs='')=>'<button type="button" data-winter="'+act+'" '+attrs+'>'+label+'</button>';
 const header=(kicker,title,id,action)=>'<header class="winter-header"><div><p>'+kicker+'</p><h2 id="'+id+'">'+title+'</h2></div>'+button(action,'×','class="winter-close" aria-label="Close '+title+'"')+'</header>';
 const FALLBACK='<svg aria-hidden="true" viewBox="0 0 32 32"><path d="M10 26 22 14c6-6-1-13-7-7l-3 3" fill="none" stroke="#fff2df" stroke-width="5" stroke-linecap="round"/><path d="M10 26 22 14c6-6-1-13-7-7l-3 3" stroke="#d94761" stroke-width="5" stroke-dasharray="3 2.6" fill="none"/></svg>';
 const CRYSTAL='<svg aria-hidden="true" viewBox="0 0 32 32"><path d="M16 2 28 13 23 26 16 30 9 26 4 13Z" fill="#447b96" stroke="#c5faff" stroke-width="1.5"/><path d="m16 2 5 10-5 18-5-18zm-12 11h24M9 26l14-14" fill="none" stroke="#98ddf5"/></svg>';
 function icon(id=E.CANDY,label='') {
   const item=host.InventorySystem.getItem(id),kind=id===E.CANDY?FALLBACK:id===E.CAPSULE?CRYSTAL:'<span aria-hidden="true">'+esc(item?.icon||'✦')+'</span>';
   return '<span class="winter-icon" '+(label?'role="img" aria-label="'+esc(label)+'"':'aria-hidden="true"')+'>'+kind+(item?.image?'<img src="'+esc(item.image)+'" alt="" loading="lazy">':'')+'</span>';
 }
 function fallback(event){if(event.target?.tagName==='IMG'){const img=event.target;img.hidden=true;}}
 function wallet(){return '<span class="winter-wallet">'+icon()+' <b data-winter-wallet>'+nf(E.balance())+'</b><span>Candy Canes</span></span>';}
 function renderWallet(){for(const el of D.querySelectorAll('[data-winter-wallet]'))el.textContent=nf(E.balance());}
 function lookup(id){return G.modes.find(v=>v.id===id);}
 function owned(){
   cards=(bridge.cards?.()||[]).filter((c,i,all)=>c?.id&&all.findIndex(x=>x.id===c.id)===i).sort((a,b)=>a.name.localeCompare(b.name));
   if(!cards.some(c=>c.id===selected))selected=cards[0]?.id||'';
 }
 function timeLabel(milliseconds){
   const remain=Math.max(0,Math.ceil(milliseconds/1000));
   return String(Math.floor(remain/60)).padStart(2,'0')+':'+String(remain%60).padStart(2,'0');
 }
 function seasonalClock(){
   const data=E.featured(),time=Date.now();
   if(time===lastDate)return;lastDate=time;
   const link=D.getElementById('hubChristmasButton'),store=D.getElementById('winterShopOpenButton');
   if(link){link.toggleAttribute('data-season-active',data.open);const n=link.querySelector('small');if(n)n.textContent=data.open?'LIVE IN DECEMBER':'DEC 1–31';}
   if(store){store.hidden=!data.open&&!E.balance()&&!host.InventorySystem.quantity(E.CAPSULE);}
   if(!lodge.open||view!=='hub')return;
   const id=data.id+':'+data.hour+':'+data.open+':'+data.override;
   if(renderId!==id){renderId=id;paintFeatured(data);}
   const shown=lodge.querySelector('[data-winter-clock]');
   if(shown)shown.textContent=data.override?'TEST ROTATION':data.open?'NEXT GAME · '+timeLabel(data.nextAt-time):'DECEMBER 1–31 · UTC+7';
 }
 function paintFeatured(data){
   mode=lookup(data.id);
   const banner=lodge.querySelector('.winter-feature'),grid=lodge.querySelector('.winter-roster'),go=lodge.querySelector('[data-winter="start"]');
   banner.style.setProperty('--winter-feature',mode.palette);
   banner.innerHTML='<div class="winter-feature-content"><p>HOURLY FEATURE / '+mode.tag+'</p><h3>'+mode.title+'</h3><p>'+mode.blurb+'</p><span class="winter-timer" data-winter-clock></span></div><div class="winter-emblem" aria-hidden="true">'+mode.glyph+'</div>';
   grid.innerHTML=G.modes.map(m=>'<div class="winter-game-card'+(m===mode?' is-featured':'')+'"><i aria-hidden="true">'+m.glyph+'</i><div><span>'+m.tag+'</span><b>'+m.title+'</b></div><small>'+(m===mode&&data.open?'LIVE':'Rotation')+'</small></div>').join('');
   go.disabled=!data.open||!selected;
   go.textContent=data.open?'Start Featured Game':'Event Closed';
   paintAgent();
 }
 function paintAgent(){
   const info=lodge.querySelector('.winter-agent-preview'),agent=cards.find(c=>c.id===selected);
   if(!info)return;
   const art=agent&&(host.CardSkinSystem?.art(agent)||agent.image),perks=agent?G.perks(mode,agent):[];
   info.innerHTML=agent?'<div class="winter-agent-figure"><div aria-hidden="true">✦'+(art?'<img src="'+esc(art)+'" alt="">':'')+'</div><div><strong>'+esc(agent.name)+'</strong><small>'+esc(agent.element)+' · '+esc(host.CategorySystem.of(agent).map(k=>({Villian:'Villain',AntiVillian:'AntiVillain',Swordman:'Swordsman'}[k]||k)).join(' / '))+'</small></div></div>'+
    '<ul class="winter-perks">'+(perks.length?perks.map(([,tag,tip])=>'<li><b>'+tag.join(' / ')+'</b> '+tip+'</li>').join(''):'<li>No featured-game perks. All agents can play.</li>')+'</ul>':
    '<p>Roll for a card first. Select any owned card to play.</p>';
   lodge.querySelector('[data-winter="start"]').disabled=!agent||!E.isOpen();
 }
 function filterCards(query=''){
   const sel=lodge.querySelector('#winterAgentSelect'),needle=query.trim().toLowerCase();
   const options=cards.filter(c=>!needle||[c.name,c.element,...host.CategorySystem.of(c)].some(v=>String(v).toLowerCase().includes(needle)));
   sel.innerHTML=(options.length?'':'<option value="">No agents found</option>')+options.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+' · '+esc(c.element)+'</option>').join('');
   if(options.some(c=>c.id===selected))sel.value=selected;
   else {selected=options[0]?.id||'';sel.value=selected;}
   paintAgent();
 }
 function renderHub(){
   view='hub';scene=null;run=null;outcome=null;owned();lodge.classList.remove('winter-play');
   lodge.innerHTML='<article class="winter-shell">'+header('SEASON 37 / WINTER WONDERLAND','Winter Lodge','christmasTitle','leave')+
     '<div class="winter-hub-body"><section class="winter-feature"></section><div class="winter-utility">'+wallet()+button('shop','Winter Shop')+button('achievements','Achievements')+'</div>'+
     '<div class="winter-hub-board"><div><h3>Hourly Rotation</h3><div class="winter-roster"></div><p class="winter-note">One featured game each clock hour. No keys required.</p></div>'+
     '<section class="winter-agent"><h3>Choose a Christmas Agent</h3><label for="winterAgentSearch">Find an owned card</label><input type="search" id="winterAgentSearch" placeholder="Name, category or element">'+
     '<label for="winterAgentSelect">Agent</label><select id="winterAgentSelect"></select><div class="winter-agent-preview"></div></section></div></div>'+
     '<footer class="winter-footer"><span>1–31 December · Bonuses from your agent’s real categories and element</span>'+button('start','Start Featured Game','class="winter-primary" disabled')+'</footer></article>';
   renderId='';lastDate=-1;seasonalClock();filterCards();lodge.querySelector('[data-winter="start"]:not(:disabled), [data-winter="shop"]')?.focus({preventScroll:true});
 }
 function picture(card){
   const src=host.CardSkinSystem?.art(card)||card.image;
   if(!src)return null;
   if(imgCache.has(src))return imgCache.get(src);
   const img=new Image();img.src=src;
   if(imgCache.size>=12)imgCache.delete(imgCache.keys().next().value);
   imgCache.set(src,img);return img;
 }
 function begin(){
   const entry=E.featured();
   if(!entry.open||bridge.canStart?.()===false)return;
   const agent=(bridge.cards?.()||[]).find(c=>c.id===selected);
   if(!agent){renderHub();return;}
   mode=lookup(entry.id);view='tutorial';paused=true;outcome=null;
   const receipt=host.OnlineUtils.token();
   const seed=host.crypto.getRandomValues(new Uint32Array(1))[0];
   const rush=mode.id==='north-pole-rush';
   run={receipt,mode,agent,sim:G.create(mode.id,{card:agent,seed,image:picture(agent),cue:effect,firstRush:rush&&!rushGuide.seen,
     guideMode:rushGuide.mode,reduce:host.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true}),seconds:0};
   clearInput();bridge.onPlay?.();paintBriefing();effect('modal_open');
 }
 function buttonFor([id,key,label]){
   if(['rise','sink'].includes(id))return button(id,label+' <kbd>'+key+'</kbd>','data-winter-hold class="winter-action"');
   return button(id,esc(label)+(key?' <kbd>'+key+'</kbd>':'')+'<output></output>','class="winter-action"');
 }
 function paintBriefing(){
   lodge.classList.remove('winter-play');
   lodge.innerHTML='<article class="winter-shell winter-brief" style="--mission-accent:'+mode.palette+'">'+header('WINTER ARCADE / MISSION BRIEFING',mode.title,'christmasTitle','end')+
     '<div class="winter-brief-scroll"><div class="winter-brief-hero"><span aria-hidden="true">'+mode.glyph+'</span><div><p>AGENT / '+esc(run.agent.name)+'</p><h3>How to Play &amp; Win</h3><p>'+esc(mode.win)+'</p></div></div>'+
     '<ol class="winter-brief-steps">'+mode.briefing.map(([title,detail],i)=>'<li><span aria-hidden="true">'+String(i+1).padStart(2,'0')+'</span><div><h4>'+esc(title)+'</h4><p>'+esc(detail)+'</p></div></li>').join('')+'</ol></div>'+
     '<footer class="winter-footer winter-brief-actions">'+button('back','Return to Lodge')+button('run','Start Run','class="winter-primary"')+'</footer></article>';
   lodge.querySelector('[data-winter="run"]')?.focus({preventScroll:true});
 }
 function paintStage(){
   const rush=mode.id==='north-pole-rush';
   lodge.classList.add('winter-play');lodge.innerHTML='<article class="winter-shell winter-stage-shell">'+header('WINTER ARCADE / '+mode.tag,mode.title,'christmasTitle','end')+
    '<div class="winter-gamehud" aria-live="off"><span><b data-winter-stat="primary">Ready</b><small data-winter-stat="secondary"></small></span><span data-winter-stat="goal"></span>'+
    '<span class="winter-run-candy">'+icon()+' <b data-winter-stat="value">0</b></span>'+button('pause','Pause','class="winter-pause"')+'</div>'+
    (rush?'<div class="winter-guide-hud"><span data-winter-stat="guide"></span>'+button('guide','Show Guide Arrows','aria-pressed="false"')+'</div>':'')+
    '<div class="winter-stage"><canvas width="900" height="540" tabindex="0" aria-label="'+esc(mode.title)+' playfield"></canvas>'+
    '<aside class="winter-cover" hidden></aside></div>'+
    '<footer class="winter-deck">'+(mode.id!=='avalanche-surfer'?'<div class="winter-stick" data-winter-stick aria-label="Touch joystick"><i aria-hidden="true">⊕</i></div>':'')+
     '<div class="winter-hotbar">'+mode.actions.map(buttonFor).join('')+'</div></footer>'+
    '<p class="winter-run-line"><span data-winter-message></span>'+button('end','End Run')+'</p></article>';
   const canvas=lodge.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false});scene={canvas,ctx,hud:new Map(),actions:new Map(),cover:lodge.querySelector('.winter-cover')};
   for(const el of lodge.querySelectorAll('[data-winter-stat]'))scene.hud.set(el.dataset.winterStat,el);
   for(const el of lodge.querySelectorAll('.winter-action'))scene.actions.set(el.dataset.winter,el);
   attachInput(canvas,lodge.querySelector('[data-winter-stick]'));
   resize();paint();hud(true);
 }
 function resize(){
   if(!scene)return;
   const {canvas}=scene,rect=canvas.getBoundingClientRect(),scale=Math.min(2,host.devicePixelRatio||1);
   const w=Math.max(1,Math.min(1700,Math.round(rect.width*scale))),h=Math.max(1,Math.round(w*G.H/G.W));
   if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
   scene.ctx.setTransform(w/G.W,0,0,h/G.H,0,0);
 }
 function paint(){if(scene&&run)run.sim.draw(scene.ctx);}
 function hud(force){
   if(!scene||!run)return;
   const snap=run.sim.hud(),msg=lodge.querySelector('[data-winter-message]');
   for(const [key,el] of scene.hud){const val=key==='value'?nf(snap[key]):String(snap[key]||'');if(force||el.textContent!==val)el.textContent=val;}
   for(const [id,el] of scene.actions){
     const value=snap.controls?.[id],label=value===false?'—':typeof value==='number'?(value>0&&(id==='takedown')?'1':value>0?Math.ceil(value)+'s':''):value||'';
     const out=el.querySelector('output');if(out&&out.textContent!==label)out.textContent=label;
     el.disabled=value===false||typeof value==='number'&&value>0&&id!=='takedown';
   }
   const line=snap.announce||'Bank your Candy Canes any time with End Run.';
   if(msg.textContent!==line)msg.textContent=line;
   const guide=lodge.querySelector('[data-winter="guide"]');
   if(guide){
     const label='Show Guide Arrows · '+(rushGuide.mode==='auto'?'AUTO':rushGuide.mode.toUpperCase());
     if(guide.textContent!==label)guide.textContent=label;
     if(guide.getAttribute('aria-pressed')!==String(Boolean(snap.guideVisible)))guide.setAttribute('aria-pressed',String(Boolean(snap.guideVisible)));
   }
 }
 function beginPlay(){
   if(view!=='tutorial')return;
   view='run';paused=false;frameTime=0;acc=0;hudElapsed=0;paintStage();
   scene.canvas.focus({preventScroll:true});effect('match_start');loopStart();
 }
 function loopStart(){if(!raf)raf=host.requestAnimationFrame(frame);}
 function frame(now){
   raf=0;if(view!=='run'||paused||!run)return;
   if(D.hidden){pause(true);return;}
   const delta=frameTime?G.clamp((now-frameTime)/1000,0,.083):0;frameTime=now;acc+=delta;hudElapsed+=delta;
   while(acc+1e-7>=G.STEP){
     motion();run.sim.update(G.STEP,input);input.acts.length=0;
     run.seconds+=G.STEP;acc-=G.STEP;if(run.sim.done){finishRun();return;}
   }
   if(hudElapsed>=.118){hudElapsed=0;hud(false);}
   paint();loopStart();
 }
 function motion(){
   const keys=input.held,axis=(pos,neg)=>Number(pos.some(k=>keys.has(k)))-Number(neg.some(k=>keys.has(k)));
   input.x=axis(['KeyD','ArrowRight'],['KeyA','ArrowLeft'])+stick.x;
   input.y=axis(['KeyS','ArrowDown'],['KeyW','ArrowUp'])+stick.y;
   for(const dir of directions.values())input.y+=dir;
   input.x=G.clamp(input.x,-1,1);input.y=G.clamp(input.y,-1,1);
 }
 function clearInput(){
   input.x=input.y=0;input.held.clear();input.acts.length=0;input.pointer=null;input.pointerDown=false;input.goal=null;stick.x=stick.y=0;stick.id=null;down=null;directions.clear();
   const dot=lodge.querySelector('[data-winter-stick] i');if(dot)dot.style.transform='';
 }
 function pause(show=!paused){
   if(view!=='run'||!scene)return;
   paused=show;clearInput();frameTime=0;acc=0;
   scene.cover.hidden=!show;
   if(show){
     if(raf)host.cancelAnimationFrame(raf);raf=0;
     scene.cover.innerHTML='<div><p>WARM UP / WINTER ARCADE</p><h3>Run Paused</h3><p>Your timer and score are frozen.</p><div>'+button('resume','Resume','class="winter-primary"')+button('end','Bank & End Run')+'</div></div>';
     scene.cover.querySelector('button').focus();
   }else {scene.canvas.focus({preventScroll:true});loopStart();}
 }
 function finishRun(){
   if(view==='tutorial'){bridge.onPlayEnd?.();renderHub();return;}
   if(view!=='run'||!run)return;
   if(raf)host.cancelAnimationFrame(raf);raf=0;scene=null;clearInput();paused=false;
   outcome={...run.sim.result(),id:run.mode.id,seconds:run.seconds};
   if(run.mode.id==='north-pole-rush'&&!rushGuide.seen){rushGuide.seen=true;storeGuide();}
   view='result';saveOutcome();
 }
 function saveOutcome(){
   const saved=E.bankRun(outcome,run.receipt);
   renderResult(saved);
   if(saved.ok){effect(saved.amount>0?'victory':'defeat');bridge.onAward?.();}
 }
 function renderResult(saved){
   lodge.classList.remove('winter-play');
   const duration=Math.floor(outcome.seconds),lines=[];
   if(outcome.clears!=null)lines.push(['Houses cleared',outcome.clears]);
   if(outcome.score!=null)lines.push(['Final score',outcome.score]);
   if(outcome.kills!=null)lines.push(['Enemies defeated',outcome.kills],['Krampus defeats',outcome.bosses]);
   if(outcome.orders!=null)lines.push(['Orders filled',outcome.orders]);
   if(outcome.combo!=null)lines.push(['Best chimney combo',outcome.combo+'×']);
   lodge.innerHTML='<article class="winter-shell">'+header('WINTER ARCADE / REPORT',mode.title,'christmasTitle',saved.ok?'leave':'retry-save')+
    '<div class="winter-result"><p>'+esc(outcome.reason)+'</p><div class="winter-result-mark">'+icon()+'</div><h3>'+(saved.ok?'+'+nf(saved.amount)+' Candy Canes':'Save Pending')+'</h3>'+
    '<p>'+(saved.ok?(outcome.completed?'Run counted toward Winter milestones.':'Progress banked. Complete an objective for a run credit.'):'Your result is still here. Retry saving before you leave.')+'</p>'+
    '<dl><div><dt>Play time</dt><dd>'+Math.floor(duration/60)+'m '+duration%60+'s</dd></div>'+lines.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+(typeof v==='number'?nf(v):esc(v))+'</dd></div>').join('')+'</dl>'+
    '<div class="winter-result-actions">'+(saved.ok?button('hub','Back to Lodge','class="winter-primary"')+button('again','Play Featured Game',E.isOpen()?'':'disabled'):button('retry-save','Retry Save','class="winter-primary"'))+'</div></div></article>';
   outcome.saved=saved.ok;lodge.querySelector('.winter-result-actions button')?.focus();
 }
 function localPoint(canvas,event){
   const r=canvas.getBoundingClientRect();return {x:G.clamp((event.clientX-r.left)/r.width,0,1)*G.W,y:G.clamp((event.clientY-r.top)/r.height,0,1)*G.H};
 }
 function attachInput(canvas,stickEl){
   if(stickEl){
     const update=ev=>{const r=stickEl.getBoundingClientRect(),x=(ev.clientX-r.x-r.width/2)/(r.width*.39),y=(ev.clientY-r.y-r.height/2)/(r.height*.39),n=Math.max(1,Math.hypot(x,y));stick.x=x/n;stick.y=y/n;stickEl.firstElementChild.style.transform='translate('+(stick.x*17)+'px,'+(stick.y*17)+'px)';};
     stickEl.addEventListener('pointerdown',e=>{if(paused||view!=='run')return;stick.id=e.pointerId;input.goal=null;stickEl.setPointerCapture(e.pointerId);update(e);});
     stickEl.addEventListener('pointermove',e=>{if(stick.id===e.pointerId)update(e);});
     const off=e=>{if(stick.id===e.pointerId){stick.id=null;stick.x=stick.y=0;stickEl.firstElementChild.style.transform='';}};
     stickEl.addEventListener('pointerup',off);stickEl.addEventListener('lostpointercapture',off);stickEl.addEventListener('pointercancel',off);
   }
   canvas.addEventListener('pointerdown',e=>{
     if(view!=='run'||paused||down)return;
     canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});
     input.pointer=localPoint(canvas,e);input.pointerDown=true;down={id:e.pointerId,x:e.clientX,y:e.clientY};
   });
   canvas.addEventListener('pointermove',e=>{if(view==='run'&&!paused&&e.pointerType!=='touch'||down?.id===e.pointerId)input.pointer=localPoint(canvas,e);});
   const release=(e,cancel)=>{
     if(e.pointerId!==down?.id)return;
     if(!cancel&&view==='run'&&!paused){
       const dx=e.clientX-down.x,dy=e.clientY-down.y,aim=localPoint(canvas,e);
       if(mode.id==='avalanche-surfer'){
         if(Math.max(Math.abs(dx),Math.abs(dy))>19)input.acts.push([Math.abs(dx)>Math.abs(dy)?(dx<0?'left':'right'):(dy<0?'jump':'slide')]);
       }else if(mode.id==='north-pole-rush'){
         if(aim.y>=133)input.goal=aim;else input.goal=null;input.acts.push(['tap',aim]);
       }else if(mode.id==='sleigh-drop'&&Math.hypot(dx,dy)<28)input.acts.push(['tap',aim]);
     }
     input.pointerDown=false;down=null;
   };
   canvas.addEventListener('pointerup',e=>release(e,false));canvas.addEventListener('pointercancel',e=>release(e,true));canvas.addEventListener('lostpointercapture',e=>release(e,true));
   for(const el of lodge.querySelectorAll('[data-winter-hold]')){
     el.addEventListener('pointerdown',e=>{if(view==='run'&&!paused){el.setPointerCapture(e.pointerId);directions.set(e.pointerId,el.dataset.winter==='rise'?-1:1);e.preventDefault();}});
     for(const type of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(type,e=>directions.delete(e.pointerId));
   }
 }
 function keyAction(code) {
   const map=mode.id==='silent-night'?{Digit1:'cookie',Digit2:'bell',Digit3:'cloak',Digit4:'interact',Digit5:'takedown',KeyE:'interact',Space:'interact'}:
    mode.id==='avalanche-surfer'?{KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',KeyW:'jump',ArrowUp:'jump',Space:'jump',KeyS:'slide',ArrowDown:'slide'}:
    mode.id==='snowball-blitz'?{Space:'fire'}:mode.id==='north-pole-rush'?{Space:'interact',KeyE:'interact',ShiftLeft:'dash',ShiftRight:'dash',KeyQ:'discard'}:{Space:'drop',KeyE:'barrage'};
   return map[code];
 }
 function keyboard(e){
   if(!lodge.open||shop.open||host.WinterCapsule?.active||host.RewardPreview?.active)return;
   if(e.key==='Escape'){
     e.preventDefault();e.stopImmediatePropagation();
     if(view==='run')pause();else if(view==='tutorial')finishRun();else if(!outcome||outcome.saved)close();
     return;
   }
   if(view!=='run'||paused||e.ctrlKey||e.altKey||e.metaKey)return;
   const move=/^(Arrow(Up|Down|Left|Right)|Key[WASD]|Shift(Left|Right))$/.test(e.code),act=keyAction(e.code);
   if(!move&&!act)return;
   if(e.code==='Space'&&e.target.closest?.('button:not([data-winter-hold])'))return;
   e.preventDefault();e.stopImmediatePropagation();
   if(move){input.held.add(e.code);if(!e.repeat)input.goal=null;}
   if(act&&!e.repeat)input.acts.push([act]);
 }
 function open(){
   if(lodge.open||bridge.canOpen?.()!==true)return false;
   priorFocus=D.activeElement;lodge.showModal();renderHub();effect('modal_open');return true;
 }
 function close(){
   if(!lodge.open||view==='run'||outcome&&!outcome.saved)return;
   clearInput();lodge.close();effect('modal_close');lodge.replaceChildren();lodge.classList.remove('winter-play');
   run=null;outcome=null;scene=null;view='hub';bridge.onLeave?.();if(priorFocus?.isConnected)priorFocus.focus({preventScroll:true});
 }
 function renderShop(){
   shopCatalog=E.WINTER_SHOP_CATALOG.map(row=>({...row,item:host.InventorySystem.getItem(row.id)})).filter(row=>row.item);
   shop.innerHTML='<article class="winter-shell">'+header('NORTH POLE / EXCHANGE','Winter Shop','winterShopTitle','shop-close')+
    '<div class="winter-shop-main"><div class="winter-utility">'+wallet()+button('shop-capsule','Open Winter Capsules','class="winter-primary"')+'</div>'+
    '<p class="winter-note">Trade Candy Canes from battles and Christmas games. Remaining Candy Canes and capsules can be used after the season.</p><div class="winter-shop-grid">'+shopCatalog.map((o,i)=>'<article class="winter-offer">'+icon(o.id)+'<div><small>'+esc(o.feature)+'</small><h3>'+esc(o.item.name)+'</h3><p>'+esc(o.item.description)+'</p></div>'+
    '<div>'+button('buy','Buy · '+nf(o.price),'data-offer="'+i+'"')+button('buy','×5 · '+nf(o.price*5),'data-offer="'+i+'" data-quantity="5"')+'</div></article>').join('')+'</div>'+
    '<p class="winter-shop-status" role="status">'+esc(shopMessage)+'</p></div></article>';
   updateShop();
 }
 function updateShop(){
   renderWallet();
   const balance=E.balance(),caps=host.InventorySystem.quantity(E.CAPSULE),btn=shop.querySelector('[data-winter="shop-capsule"]');
   if(btn){btn.disabled=!caps&&!host.GodValleyRewards.hasPending(E.CAPSULE);btn.textContent='Open Winter Capsules ('+nf(caps)+')';}
   for(const el of shop.querySelectorAll('[data-offer]'))el.disabled=balance<shopCatalog[Number(el.dataset.offer)].price*Number(el.dataset.quantity||1);
   const line=shop.querySelector('.winter-shop-status');if(line)line.textContent=shopMessage;
 }
 function openShop(){
   if(shop.open||view==='run'||view==='tutorial'||view==='result'||(lodge.open?bridge.canOpenChild?.()!==true:bridge.canOpen?.()!==true))return false;
   shopFocus=D.activeElement;shopMessage='';shop.showModal();renderShop();effect('modal_open');return true;
 }
 function closeShop(){if(!shop.open)return;shop.close();effect('modal_close');if(shopFocus?.isConnected)shopFocus.focus({preventScroll:true});}
 function changed(){if(lodge.open&&view==='hub'){lastDate=-1;seasonalClock();renderWallet();}if(shop.open)updateShop();}
 lodge?.addEventListener('click',event=>{
   const b=event.target.closest('[data-winter]');if(!b)return;const k=b.dataset.winter;
   if(k==='leave')close();
   else if(k==='start'||k==='again'){if(k==='again')bridge.onPlayEnd?.();begin();}
   else if(k==='run')beginPlay();
   else if(k==='end')finishRun();
   else if(k==='pause')pause();
   else if(k==='resume')pause(false);
   else if(k==='guide'&&view==='run'&&run?.sim.setGuideMode){
     rushGuide.mode=rushGuide.mode==='auto'?(run.sim.hud().guideVisible?'off':'on'):rushGuide.mode==='off'?'on':'auto';
     run.sim.setGuideMode(rushGuide.mode);storeGuide();hud(true);paint();effect('ui_click');
   }
   else if(k==='back'||k==='hub'){bridge.onPlayEnd?.();renderHub();}
   else if(k==='retry-save')saveOutcome();
   else if(k==='shop')openShop();
   else if(k==='achievements'){close();bridge.openAchievements?.();}
   else if(view==='run'&&!paused){
     if(k==='rise'||k==='sink'){
       if(event.detail===0){const token='keyboard';directions.set(token,k==='rise'?-1:1);host.setTimeout(()=>directions.delete(token),180);}
     }else input.acts.push([k]);
   }
 });
 lodge?.addEventListener('input',e=>{if(e.target.id==='winterAgentSearch')filterCards(e.target.value);});
 lodge?.addEventListener('change',e=>{if(e.target.id==='winterAgentSelect'){selected=e.target.value;paintAgent();}});
 shop?.addEventListener('click',e=>{
   const b=e.target.closest('[data-winter]');if(!b)return;
   if(b.dataset.winter==='shop-close')closeShop();
   else if(b.dataset.winter==='shop-capsule'){host.WinterCapsule.open();return;}
   else if(b.dataset.winter==='buy'){
     const o=shopCatalog[Number(b.dataset.offer)],count=Number(b.dataset.quantity||1);
     if(o&&E.purchase(o.id,count)){shopMessage='Purchased '+o.item.name+' ×'+(o.quantity*count)+'.';effect('card_equip');bridge.onAward?.();}
     else shopMessage='Purchase could not be saved. Candy Canes were kept.';
     updateShop();
   }
 });
 for(const root of [lodge,shop])root?.addEventListener('error',fallback,true);
 lodge?.addEventListener('cancel',e=>{e.preventDefault();if(view==='run')pause();else if(view==='tutorial')finishRun();else close();});
 shop?.addEventListener('cancel',e=>{e.preventDefault();closeShop();});
 D.addEventListener('keydown',keyboard,true);
 D.addEventListener('keyup',e=>input.held.delete(e.code),true);
 D.addEventListener('visibilitychange',()=>{if(D.hidden&&view==='run'&&!paused)pause(true);});
 host.addEventListener('blur',clearInput);host.addEventListener('resize',()=>{resize();paint();});
 D.getElementById('hubChristmasButton')?.addEventListener('click',open);
 D.getElementById('winterShopOpenButton')?.addEventListener('click',openShop);
 host.ChristmasView=Object.freeze({open,openShop,close,changed,icon,tick:seasonalClock,
   configure(options){bridge=options||{};if(tick!==null)host.clearInterval(tick);seasonalClock();tick=host.setInterval(seasonalClock,1000);},
   get active(){return Boolean(lodge?.open||shop?.open);},
   get inGame(){return Boolean(lodge?.open&&view!=='hub');}});
})(window);
