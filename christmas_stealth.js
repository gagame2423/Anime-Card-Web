/* Silent Night Delivery: room geometry, guard perception and four Santa skills. */
(function(host){
 'use strict';
 const G=host.ChristmasMinigames,{W,H,clamp,near,heading,circle,rounded,text,tree,gift,portrait,pop,floaters,particles,snowfall}=G;
 const walls=[
  [61,53,778,7],[61,487,778,7],[61,53,7,441],[832,53,7,441],
  [317,60,8,69],[317,181,8,89],[317,270,8,92],[317,413,8,74],
  [575,60,8,93],[575,203,8,67],[575,270,8,113],[575,435,8,52],
  [68,267,85,8],[206,267,224,8],[482,267,165,8],[700,267,132,8]
 ];
 const doors=[
  {id:'d1',x:153,y:267,w:53,h:8},{id:'d2',x:430,y:267,w:52,h:8},{id:'d3',x:647,y:267,w:53,h:8},
  {id:'d4',x:317,y:129,w:8,h:52},{id:'d5',x:575,y:153,w:8,h:50},{id:'d6',x:317,y:362,w:8,h:51},{id:'d7',x:575,y:383,w:8,h:52}
 ];
 const cover=[[235,80,58,35],[372,202,60,30],[635,86,92,36],[94,430,57,32],[434,323,61,34],[742,396,64,48]];
 const shadows=[[77,102,53,85],[230,202,77,54],[340,68,76,48],[588,199,75,58],[76,293,56,88],[475,430,85,42],[687,289,87,46],[740,449,83,27]];
 const rooms=[[68,60,249,207],[326,60,249,207],[583,60,249,207],[68,275,249,211],[326,275,249,211],[583,275,249,211]];
 const treePositions=[[238,221],[506,96],[774,218],[268,454],[374,453],[804,319]];
 const circuit=[
  {kind:'Family',path:[[157,123],[267,152],[263,180],[166,194]]},{kind:'Kid',path:[[365,143],[520,132],[515,229],[353,231]]},
  {kind:'Dog',path:[[639,144],[774,143],[783,248],[604,247]]},{kind:'Kid',path:[[154,312],[282,317],[277,432],[164,453]],sleep:2},
  {kind:'Family',path:[[359,311],[545,312],[539,448],[411,462]],sleep:3},{kind:'Dog',path:[[625,326],[719,346],[791,456],[628,445]],sleep:4}
 ];
 function inside(p,r,pad=0){return p.x>r[0]-pad&&p.y>r[1]-pad&&p.x<r[0]+r[2]+pad&&p.y<r[1]+r[3]+pad;}
 const center=d=>({x:d.x+d.w/2,y:d.y+d.h/2});
 const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
 // Use a segment/rectangle test for both view obstruction and cover.
 function ray(a,b,r) {
   let t0=0,t1=1;
   for(let i=0;i<2;i++){
     const q=i?'y':'x',delta=b[q]-a[q];
     if(Math.abs(delta)<.001){if(a[q]<r[i]||a[q]>r[i]+r[i+2])return false;continue;}
     const x=(r[i]-a[q])/delta,y=(r[i]+r[i+2]-a[q])/delta;
     t0=Math.max(t0,Math.min(x,y));t1=Math.min(t1,Math.max(x,y));if(t0>t1)return false;
   }
   return t1>.005&&t0<.998;
 }
 function create({random,has,image,cue}){
   const snow=particles(random,57),p={x:122,y:91},chimney={x:122,y:91},tracks=[],rings=[],floats=[];
   let stage=0,t=0,level=1,alarm=0,candy=0,clears=0,collected=0,keyCount=0,ending='',habit=0,take=has('takedown')?1:0;
   let nextStep=0,nextSound=0,sneak=false,facing=0,cloak=0,lastAlert=-10,cookie=null,trees=[],keys=[],guards=[],gates=[],solids=[],lastPaint=0;
   const cds={cookie:0,bell:0,cloak:0,interact:0};
   const notice=(s,color)=>pop(floats,p.x,p.y-29,s,color);
   function building(){
     stage++;alarm=0;level=1;keyCount=0;nextSound=t+.5;
     p.x=chimney.x;p.y=chimney.y;facing=.55;cookie=null;
     const offset=(stage-1)%3;
     trees=treePositions.map(([x,y],i)=>({x,y,past:false,room:i}));collected=0;
     keys=[{x:219,y:88},{x:792,y:92},{x:360,y:425}];
     if(offset===1)keys=[{x:210,y:83},{x:634,y:231},{x:110,y:392}];
     if(offset===2)keys=[{x:264,y:233},{x:785,y:116},{x:528,y:416}];
     gates=doors.map((d,i)=>({...d,locked:((i+offset*2)%7===1||(i+offset*2)%7===4),a:[d.x,d.y,d.w,d.h]}));rebuild();
     guards=circuit.map((definition,i)=>{
       const path=definition.path.map(([x,y])=>({x,y}));
       if((stage%2===0)!==(random()<.22))path.reverse();
       const at=(stage+i)%path.length,spot=path[at];
       return {...spot,id:i,kind:definition.kind,path,next:(at+1)%path.length,angle:heading(spot,path[(at+1)%path.length]),wake:definition.sleep||1,asleep:0,ignore:0,dead:false};
     });
     tracks.length=rings.length=0;
   }
   function rebuild(){solids=[...walls,...cover,...gates.filter(d=>d.locked).map(d=>d.a)];}
   function slide(unit,dx,dy,r=12) {
     unit.x+=dx;if(solids.some(a=>inside(unit,a,r)))unit.x-=dx;
     unit.y+=dy;if(solids.some(a=>inside(unit,a,r)))unit.y-=dy;
   }
   function see(a,b){return !solids.some(rect=>ray(a,b,rect));}
   function danger(value){
     alarm=Math.max(0,alarm+value);const newLevel=Math.min(5,1+Math.floor(alarm));
     if(newLevel>level){
       level=newLevel;
       const seal=gates.filter(d=>!d.locked&&!inside(p,d.a,19));
       if(level<5&&seal.length){seal[(stage+level)%seal.length].locked=true;rebuild();}
       cue('status_apply');notice(level===5?'LOCKDOWN':'Danger '+level+' · gate locked','#ffc4b6');
     }
     if(level>=5&&!ending){for(const d of gates)d.locked=true;rebuild();ending='House lockdown';cue('defeat');}
   }
   function interact(){
     if(t<cds.interact)return;
     cds.interact=t+.22;
     const target=trees.find(v=>!v.past&&near(p,v,47)&&see(p,v));
     if(target){target.past=true;collected++;cue('card_equip');notice((collected===trees.length?'All gifts delivered. Return to the chimney.':collected+'/'+trees.length+' gifts'));return;}
     const door=gates.find(d=>d.locked&&near(p,center(d),41));
     if(door){
       door.locked=false;if(keyCount)keyCount--;else danger(.19);
       rebuild();cue('ui_click');notice('Gate unlocked');return;
     }
     if(near(p,chimney,42)){
       if(collected!==trees.length){notice('Deliver every gift first');return;}
       const earned=Math.floor((trees.length*5+22)*(has('charity')?1.25:1));
       candy+=earned;clears++;cue('victory');notice('Escape! +'+earned+' Candy Canes');habit=t+2.7;return;
     }
     notice('Move closer to a gate, tree, or chimney');
   }
   function perform(input) {
     for(const [name,point] of input.acts){
       if(name==='sneak'){sneak=!sneak;cue('ui_click');continue;}
       if(name==='interact'){interact();continue;}
       if(name==='cookie'&&t>=cds.cookie){
         cds.cookie=t+7;const a=point?heading(p,point):input.pointer?heading(p,input.pointer):facing;
         const pointAt={x:p.x,y:p.y};
         for(let i=0;i<6;i++)slide(pointAt,Math.cos(a)*12,Math.sin(a)*12,4);
         cookie={...pointAt,t:t+4.6};cue('summon');notice('Decoy tossed');
       }
       if(name==='bell'&&t>=cds.bell){
         const v=guards.filter(g=>!g.dead&&near(p,g,83)&&see(p,g)).sort((a,b)=>G.distances(p,a)-G.distances(p,b))[0];
         if(v){v.asleep=t+7;cds.bell=t+9;cue('status_apply');notice('Resident asleep');}else notice('No resident close enough');
       }
       if(name==='cloak'&&t>=cds.cloak){cds.cloak=t+14;cloak=t+4;cue('skill_cast');notice('Shadow Cloak');}
       if(name==='takedown'&&take){
         const v=guards.find(g=>!g.dead&&near(p,g,42)&&see(p,g)&&Math.abs(wrap(heading(g,p)-g.angle))>2.05);
         if(v){v.dead=true;take--;cue('collision_light');notice('Silent takedown');}else notice('Approach a guard from behind');
       }
     }
   }
   function update(dt,input){
     if(ending)return;t+=dt;lastPaint=dt;
     if(habit){if(t>=habit){habit=0;building();}return;}
     perform(input);if(ending||habit)return;
     const dark=shadows.some(a=>inside(p,a)),inCloak=t<cloak,soft=sneak||input.held.has('ShiftLeft')||input.held.has('ShiftRight')||inCloak;
     let {x,y}=input;const active=Math.hypot(x,y);
     if(active>.05){
       facing=Math.atan2(y,x);const rate=(inCloak?258:soft?104:186)*(has('ghost')&&dark?1.4:1);
       const vx=x/Math.max(1,active)*rate*dt,vy=y/Math.max(1,active)*rate*dt,px=p.x,py=p.y;
       slide(p,vx,vy);
       if(!soft&&Math.hypot(p.x-px,p.y-py)>.25){
         if(t>nextStep){nextStep=t+.16;tracks.push({x:p.x,y:p.y,a:facing,t});}
         if(t>nextSound){nextSound=t+.74;rings.push({x:p.x,y:p.y,t});for(const v of guards)if(!v.dead&&v.asleep<t&&near(p,v,110)&&see(v,p)){v.investigate={x:p.x,y:p.y};v.listen=t+1.65;danger(.105);}}
       }
     }
     while(tracks.length&&t-tracks[0].t>3.1)tracks.shift();
     while(rings.length&&t-rings[0].t>.85)rings.shift();
     for(let i=keys.length-1;i>=0;i--)if(near(p,keys[i],22)){keys.splice(i,1);keyCount++;cue('card_equip');notice('Room key');}
     if(cookie&&t>cookie.t)cookie=null;
     let seen=false;
     for(const guard of guards){
       if(guard.dead||guard.wake>level||guard.asleep>t)continue;
       const lure=cookie&&near(guard,cookie,220)&&see(guard,cookie)?cookie:null;
       const path=lure||(guard.listen>t?guard.investigate:null)||guard.path[guard.next];
       if(near(guard,path,10)&&path===guard.path[guard.next])guard.next=(guard.next+1)%guard.path.length;
       if(!near(guard,path,8)){
         const a=heading(guard,path),speed=(guard.kind==='Dog'?79:guard.kind==='Kid'?67:57)+6*(level-1)+8*Math.sqrt(stage-1);
         guard.angle=a;slide(guard,Math.cos(a)*speed*dt,Math.sin(a)*speed*dt,10);
       }else guard.angle+=dt*.85;
       const a=guard.angle+Math.sin(t*1.35+guard.id)*.34,range=(guard.kind==='Dog'?126:170)*(has('cunning')?.75:1)*(1+.065*(level-1)),ang=Math.abs(wrap(heading(guard,p)-a));
       if(has('ghost')&&guard.kind==='Dog')continue;
       if(near(p,guard,21)||(!inCloak&&!dark&&ang<.43&&near(p,guard,range)&&see(guard,p))){
         seen=true;danger(dt*(near(p,guard,21)?2.35:1.32));
         if(t-lastAlert>1.05){lastAlert=t;notice('Spotted! Break line of sight','#ffc0c0');cue('status_apply');}
         if(ending)break;
       }
     }
     if(!seen)alarm=Math.max(level-1,alarm-dt*.13);
   }
   function visible(item){return has('cunning')||see(p,item);}
   function draw(ctx){
     const outer=ctx.createLinearGradient(0,0,0,H);outer.addColorStop(0,'#122136');outer.addColorStop(1,'#24384c');ctx.fillStyle=outer;ctx.fillRect(0,0,W,H);
     for(let i=0;i<12;i++){tree(ctx,20+(i%2)*858,40+i*45,26,false);}
     snowfall(ctx,snow,t,17);
     rounded(ctx,53,43,794,460,14,'#0c151b','#ddae7c');
     for(const [i,[x,y,w,h]] of rooms.entries()){
       ctx.fillStyle=['#573830','#4c3631','#503a32','#493836','#4b3d36','#483846'][i];ctx.fillRect(x,y,w,h);
       ctx.strokeStyle='#dab88028';ctx.lineWidth=1;
       for(let yy=y+13;yy<y+h;yy+=16){ctx.beginPath();ctx.moveTo(x,yy);ctx.lineTo(x+w,yy);ctx.stroke();}
     }
     for(const [x,y,w,h] of shadows)rounded(ctx,x,y,w,h,6,'#172c4bcf','#6588b380');
     for(const [x,y,w,h] of cover){rounded(ctx,x,y+4,w,h,6,'#121923b8');rounded(ctx,x,y,w,h,6,'#9a7262','#c9a38b');rounded(ctx,x+6,y+5,w-12,h-10,4,'#6d5354');}
     for(const [x,y,w,h] of walls){ctx.fillStyle='#272330';ctx.fillRect(x,y,w,h);ctx.strokeStyle='#af84795a';ctx.strokeRect(x+.5,y+.5,w-1,h-1);}
     for(const d of gates){
       ctx.fillStyle=d.locked?'#7f4347':'#e6b87e6e';ctx.fillRect(d.x,d.y,d.w,d.h);
       if(d.locked){const c=center(d);text(ctx,'◆',c.x,c.y,12,'#ffdb86','center');}
     }
     rounded(ctx,95,66,54,31,5,'#371f25','#ffa886');rounded(ctx,102,73,40,23,3,'#fa915a');text(ctx,'CHIMNEY',122,111,10,'#ffe6ae','center');
     for(const v of trees)if(visible(v)){tree(ctx,v.x,v.y,31);if(v.past)gift(ctx,v.x+9,v.y+20,14);else text(ctx,'◇',v.x,v.y-30,14,'#fcdb83','center');}
     for(const k of keys)if(visible(k)){circle(ctx,k.x,k.y,9,'#926343','#ffdf89');text(ctx,'⚿',k.x,k.y,15,'#fff5ba','center');}
     for(const step of tracks){ctx.save();ctx.translate(step.x,step.y);ctx.rotate(step.a);ctx.globalAlpha=(1-(t-step.t)/3.1)*.61;ctx.fillStyle='#fff9ee';ctx.fillRect(-4,-7,8,3);ctx.fillRect(1,4,8,3);ctx.restore();}
     for(const s of rings){ctx.globalAlpha=Math.max(0,.56-(t-s.t)*.65);circle(ctx,s.x,s.y,8+(t-s.t)*126,null,'#ffefc7');}ctx.globalAlpha=1;
     if(cookie)rounded(ctx,cookie.x-7,cookie.y-5,14,10,4,'#e29b60','#fff0b3');
     for(const g of guards){
       if(!g.dead&&g.wake<=level&&g.asleep<=t){
         const a=g.angle+Math.sin(t*1.35+g.id)*.34,r=(g.kind==='Dog'?126:170)*(has('cunning')?.75:1)*(1+.065*(level-1));
         ctx.save();ctx.beginPath();ctx.moveTo(g.x,g.y);
         // Clip each ray to the first obstacle: striped cones communicate the
         // same field of view the guard actually uses.
         for(let j=0;j<=12;j++){
           const θ=a-.43+j*.86/12;let d=12;
           for(;d<r;d+=7){const endpoint={x:g.x+Math.cos(θ)*d,y:g.y+Math.sin(θ)*d};if(solids.some(b=>inside(endpoint,b)))break;}
           d=Math.min(d,r);ctx.lineTo(g.x+Math.cos(θ)*d,g.y+Math.sin(θ)*d);
         }
         ctx.closePath();fillCone(ctx,g,r);ctx.restore();
       }
       const sleepy=g.wake>level||g.asleep>t;
       circle(ctx,g.x,g.y,g.kind==='Dog'?10:13,g.dead?'#322b38':sleepy?'#7a718e':g.kind==='Dog'?'#ba764e':g.kind==='Kid'?'#c8718d':'#d28f73','#f3b79580');
       if(g.dead||sleepy)text(ctx,g.dead?'×':'Zzz',g.x,g.y-20,12,'#c7d9fe','center');
       else {const nx=g.x+Math.cos(g.angle)*9,ny=g.y+Math.sin(g.angle)*9;circle(ctx,nx,ny,3,'#fff4df');}
     }
     if(shadows.some(a=>inside(p,a))||t<cloak)ctx.globalAlpha=.65;
     portrait(ctx,image,p.x,p.y,14,t<cloak?'#b6e9ff':'#ffe5aa');ctx.globalAlpha=1;
     rounded(ctx,64,503,247,28,6,'#141723b0','#aa655d');
     for(let i=1;i<=5;i++)rounded(ctx,75+(i-1)*31,511,23,11,2,i<=level?'#e66768':'#3b4052');
     text(ctx,'DANGER '+level,299,516,12,'#ffded6','right');text(ctx,collected+'/'+trees.length+' GIFTS  ·  '+keyCount+' KEYS',828,517,14,'#ffedc4','right');
     if(habit){rounded(ctx,264,231,372,78,10,'#182637ed','#f2d186');text(ctx,'DELIVERY COMPLETE',450,255,19,'#fff1b5','center');text(ctx,'Next house in '+Math.ceil(habit-t)+'s · End Run to bank',450,282,14,'#dbedff','center');}
     floaters(ctx,floats,lastPaint);lastPaint=0;
   }
   function fillCone(ctx,g,r) {
     ctx.clip();ctx.fillStyle='#db4f4960';ctx.fillRect(g.x-r,g.y-r,2*r,2*r);ctx.strokeStyle='#ff9d9675';ctx.lineWidth=2;
     for(let n=-r*2;n<r*2;n+=10){ctx.beginPath();ctx.moveTo(g.x+n,g.y-r);ctx.lineTo(g.x+n+2*r,g.y+r);ctx.stroke();}
   }
   building();
   return {update,draw,hud:()=>({primary:'House '+stage,secondary:'Danger '+level+' / 5',goal:collected+'/'+trees.length+' gifts',value:candy,
     controls:{cookie:Math.max(0,cds.cookie-t),bell:Math.max(0,cds.bell-t),cloak:Math.max(0,cds.cloak-t),sneak:sneak?'ON':'',takedown:take?1:false},announce:habit?'Delivery complete. Next house shortly.':ending}),
     get done(){return ending;},result:()=>({candy,clears,completed:clears>0,reason:ending||'Returned to the lodge'})};
 }
 G.register('silent-night',create);
})(window);
