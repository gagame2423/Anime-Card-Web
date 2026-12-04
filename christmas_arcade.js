/* Avalanche Surfer and Snowball Blitz: endless progress with bounded playfields. */
(function(host){
 'use strict';
 const G=host.ChristmasMinigames,{W,H,clamp,near,heading,circle,rounded,text,tree,cane,portrait,pop,floaters,particles,snowfall}=G;
 const TAU=Math.PI*2;
 function polygon(c,points,color,stroke){c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=color;c.fill();if(stroke){c.strokeStyle=stroke;c.stroke();}}
 const landscape=[
   {at:0,name:'Sunny Alpine Pine Slope',palette:['#94b8ce','#e1d9c7','#91a9b5','#6e91a5','#b1c3ca','#e8ebea','#b5ccd6','#446c68','#f4dda8'],form:'pine',night:0,aurora:0},
   {at:1500,name:'Twilight Frosted Woods',palette:['#586585','#c2aebd','#777d9a','#596884','#a4b0c7','#d9e1e8','#9baecb','#3e506d','#e7cbcb'],form:'frost',night:.55,aurora:0},
   {at:3000,name:'Starlit Aurora Glacier',palette:['#283858','#6c91a4','#506582','#405670','#859eb5','#c4d7e2','#91aec6','#577b91','#dce9f0'],form:'glacier',night:1,aurora:.72},
   {at:5000,name:'Candy Cane Village Peak',palette:['#484c6a','#b6a4ac','#797690','#635a76','#aaa6b8','#dcdce6','#a3adc8','#65556d','#f0d3ae'],form:'village',night:.75,aurora:.15}
 ];
 const rgb=value=>[1,3,5].map(i=>parseInt(value.slice(i,i+2),16));
 for(const zone of landscape)zone.rgb=zone.palette.map(rgb);
 const transitionLength=320;
 const hash=id=>{const v=Math.imul(id+431,0x45d9f3b);return ((v^(v>>>15))>>>0)/4294967296;};
 function biome(distance){
   const next=landscape.findIndex(z=>distance<z.at);
   if(next<0)return {a:landscape.at(-1),b:landscape.at(-1),blend:0};
   const a=landscape[next-1],b=landscape[next],n=clamp(1-(b.at-distance)/transitionLength,0,1);
   return {a,b,blend:n*n*(3-2*n)};
 }
 function smoothColors(a,b,f){
   return !f?a.palette:a.rgb.map((rgb,i)=>'rgb('+rgb.map((v,j)=>Math.round(v+(b.rgb[i][j]-v)*f)).join(',')+')');
 }
 function surfer({random,has,image,cue,reduce=false}){
   const snow=particles(random,91),things=[],float=[],obstacles=['boulder','log','snowbank','branch','icicles','snowball'];
   let t=0,travel=0,speed=0,score=0,candy=0,nextHazard=0,nextCandy=0,nextPower=0,lane=0,pos=0,z=0,vz=0,jumps=0,slide=0,shield=0,smash=has('smash')?1:0,
       rocket=0,magnet=0,finish='',lastPaint=0,camera=0;
   const ridges=[[.10,.68,.44,.78,.31,.62,.28,.61,.26],[.48,.28,.58,.17,.54,.42,.72,.28,.46]];
   const stars=Array.from({length:34},(_,i)=>({x:hash(i)*W,y:hash(i+51)*117,alpha:.20+hash(i+120)*.55}));
   const lanes=[-.5,.5],edges=[-1,1];
   const focal=117,depth=130,distancePerCane=62,randLane=()=>Math.floor(random()*3)-1;
   const projection=(l,d)=>{const q=clamp(1-d/depth,0,1.23),s=.09+q*q*1.02;return {x:450-camera*(.24+q*.76)+l*155*s,y:focal+q*q*(460-focal),s};};
   function spawn(type,d,l=randLane()){things.push({type,d,l,phase:random()*6});}
   function update(dt,input){
     if(finish)return;t+=dt;lastPaint=dt;
     for(const [act] of input.acts){
       if(act==='left'||act==='right'){lane=clamp(lane+(act==='left'?-1:1),-1,1);cue('ui_click');}
       if(act==='jump'&&jumps<(has('doubleJump')?2:1)){jumps++;vz=jumps===1?330:298;slide=0;z=Math.max(1,z);cue('collision_light');}
       if(act==='slide'){slide=t+.78;if(z>0)vz=-460;}
     }
     pos+=(lane-pos)*Math.min(1,dt*16);
     camera+=((reduce?0:pos*14)-camera)*Math.min(1,dt*3.8);
     if(z>0||vz>0){z+=vz*dt;vz-=1060*dt;if(z<=0){z=0;vz=0;jumps=0;}}
     speed=(24+20*(1-Math.exp(-t/85))+Math.sqrt(t)*.62*(has('boost')?1.15:1))*(has('boost')?1.15:1)*(t<rocket?1.62:1);
     travel+=speed*dt;
     score=travel*12*(has('boost')?1.15:1);
     if(t>=nextHazard){
       const primary=randLane(),d=travel+depth+14;
       spawn(obstacles[Math.floor(random()*obstacles.length)],d,primary);
       if(t>52&&random()<.45){const spare=[-1,0,1].filter(i=>i!==primary);spawn(obstacles[Math.floor(random()*obstacles.length)],d,spare[Math.floor(random()*2)]);}
       nextHazard=t+Math.max(.64,1.82-t*.006)+random()*.58;
     }
     if(t>=nextCandy){
       const d=travel+depth+12,l=randLane(),safe=things.find(o=>Math.abs(o.d-d)<13&&o.l===l&&obstacles.includes(o.type));
       const track=safe?(l===1?0:l+1):l;
       for(let i=0;i<3;i++)spawn('cane',d+i*7,track);
       nextCandy=t+3.35+random()*.42;
     }
     if(t>=nextPower){if(t>4)spawn(['magnet','rocket','shield'][Math.floor(random()*3)],travel+depth+15);nextPower=t+12+random()*10;}
     for(let i=things.length-1;i>=0;i--){
       const o=things[i],dist=o.d-travel,rain=t<magnet;
       if(o.type==='cane'&&rain&&Math.abs(o.l-lane)<=(has('magnet')?1.35:.9)&&dist<26&&dist>=-2){things.splice(i,1);candy+=has('magnet')?1.2:1;continue;}
       if(dist>0)continue;
       things.splice(i,1);
       if(Math.abs(o.l-pos)>.52)continue;
       if(o.type==='cane'){candy+=has('magnet')?1.2:1;pop(float,450+lane*139,408,'+Candy');cue('card_equip');}
       else if(o.type==='magnet'){magnet=t+10;cue('skill_cast');pop(float,450+lane*139,408,'Candy Magnet');}
       else if(o.type==='rocket'){rocket=t+5;cue('skill_cast');pop(float,450+lane*139,408,'Rocket Sled');}
       else if(o.type==='shield'){shield=1;cue('shield_hit');pop(float,450+lane*139,408,'Frost Shield');}
       else {
         const low=o.type==='branch'||o.type==='icicles',jumpable=!low&&o.type!=='snowball';
         if(t<rocket||(low&&t<slide&&z<12)||(jumpable&&z>24))continue;
         if(shield){shield=0;cue('shield_break');pop(float,450+lane*139,408,'Shield absorbed crash');}
         else if(smash){smash=0;cue('collision_heavy');pop(float,450+lane*139,408,'Obstacle smashed');}
         else {finish='Crashed into '+({log:'a log',boulder:'a boulder',snowbank:'a snowbank',branch:'a low branch',icicles:'an icicle arch',snowball:'a rolling snowball'}[o.type]);break;}
       }
     }
   }
   function paintObstacle(c,o,x,y,s){
     const scale=(n)=>n*s;
     if(o.type==='cane'){
       circle(c,x,y-scale(24),scale(19),'#4a324c','#ffcfb0');cane(c,x,y-scale(24),scale(25));return;
     }
     if(['magnet','rocket','shield'].includes(o.type)){
       const hues={magnet:'#ff86bd',rocket:'#fbb760',shield:'#7cddf6'};circle(c,x,y-scale(22),scale(17),'#18304f',hues[o.type]);text(c,{magnet:'M',rocket:'»',shield:'◇'}[o.type],x,y-scale(22),scale(18),hues[o.type],'center');return;
     }
     if(o.type==='boulder')polygon(c,[[x-scale(34),y],[x-scale(25),y-scale(34)],[x+scale(7),y-scale(48)],[x+scale(31),y-scale(25)],[x+scale(35),y]],'#566e86','#a6c5dc');
     if(o.type==='log'){rounded(c,x-scale(40),y-scale(22),scale(80),scale(23),scale(5),'#98624f','#c2a082');circle(c,x+scale(33),y-scale(11),scale(11),'#d3ae85','#86654d');}
     if(o.type==='snowbank'){
       polygon(c,[[x-scale(39),y],[x-scale(19),y-scale(28)],[x+scale(12),y-scale(26)],[x+scale(36),y]],'#edf9ff','#527795');
       polygon(c,[[x-scale(39),y],[x-scale(14),y-scale(13)],[x+scale(12),y-scale(16)],[x+scale(36),y]],'#adc9de');
     }
     if(o.type==='branch'||o.type==='icicles'){
       rounded(c,x-scale(41),y-scale(61),scale(12),scale(61),scale(4),o.type==='branch'?'#775846':'#86cdeb');
       rounded(c,x+scale(29),y-scale(61),scale(12),scale(61),scale(4),o.type==='branch'?'#775846':'#86cdeb');
       rounded(c,x-scale(45),y-scale(68),scale(90),scale(14),scale(4),o.type==='branch'?'#34594d':'#d5f4ff');
       for(let i=-2;i<=2;i++)polygon(c,[[x+scale(i*15-5),y-scale(56)],[x+scale(i*15+5),y-scale(56)],[x+scale(i*15),y-scale(36)]],o.type==='branch'?'#507b68':'#a4e8ff');
     }
     if(o.type==='snowball'){const a=t*2+o.phase;circle(c,x,y-scale(32),scale(32),'#edfcff','#92caed');circle(c,x+Math.cos(a)*scale(20),y-scale(32)+Math.sin(a)*scale(20),scale(5),'#97cfe8');}
   }
   function ridge(c,band,color,base,amplitude,rate){
     const stride=132,offset=(travel*rate+camera*.48)%stride,index=Math.floor((travel*rate+camera*.48)/stride);
     const heights=ridges[band];c.beginPath();c.moveTo(-stride,251);
     for(let i=-1;i<9;i++){
       const j=((index+i)%heights.length+heights.length)%heights.length;
       c.lineTo(i*stride-offset,base-heights[j]*amplitude);
     }
     c.lineTo(W+stride,253);c.closePath();c.fillStyle=color;c.fill();
   }
   function ornament(c,form,x,y,s,color,ice,light,variant){
     if(form==='pine'||form==='frost'){
       rounded(c,x-s*4,y-s*12,s*8,s*15,2,'#615851');
       for(let j=2;j>=0;j--){
         const w=s*(11+6*j),base=y-s*(5+10*(2-j)),height=s*(31+variant*18);
         polygon(c,[[x,base-height],[x+w,base],[x-w,base]],color);
         if(form==='frost')polygon(c,[[x,base-height],[x+w*.64,base-height*.36],[x-s*1.8,base-height*.22],[x-w*.58,base-height*.32]],ice);
       }
     }else if(form==='glacier'){
       const h=s*(43+variant*26),w=22*s;
       polygon(c,[[x-w,y],[x-w*.67,y-h*.72],[x+w*.21,y-h],[x+w*.8,y-h*.57],[x+w,y]],color);
       polygon(c,[[x+w*.21,y-h],[x+w*.8,y-h*.57],[x+w,y],[x+w*.22,y]],ice);
     }else{
       const h=s*(28+12*variant),w=28*s;
       rounded(c,x-w,y-h,w*2,h,2,color);
       polygon(c,[[x-w-4*s,y-h],[x+3*s,y-h-21*s],[x+w+4*s,y-h],[x+w,y-h+6*s],[x-w,y-h+6*s]],ice);
       for(const i of [-1,1])rounded(c,x+(i*12-4)*s,y-h+12*s,8*s,8*s,1,light);
     }
   }
   function scenery(c,a,b,blend,colors){
     const [top,horizon,far,mid,bank,snowTone,laneTone,foliage,light]=colors;
     const sky=c.createLinearGradient(0,0,0,226);sky.addColorStop(0,top);sky.addColorStop(1,horizon);c.fillStyle=sky;c.fillRect(0,0,W,H);
     const night=a.night+(b.night-a.night)*blend,aurora=a.aurora+(b.aurora-a.aurora)*blend;
     if(night>.02){for(const v of stars){c.globalAlpha=night*v.alpha;circle(c,v.x,v.y,1.25,light);}c.globalAlpha=1;}
     const lum=736-camera*.34;
     c.globalAlpha=.15;circle(c,lum,57,42,light);c.globalAlpha=.92;circle(c,lum,57,22,light);c.globalAlpha=1;
     if(aurora>.01){
       const wave=reduce?0:Math.sin(t*.22)*6;
       for(let i=0;i<3;i++){
         c.strokeStyle=['#89cdb6','#a2c1e0','#a691c8'][i];c.lineWidth=4+i*4;c.globalAlpha=aurora*(.36-i*.07);
         c.beginPath();c.moveTo(-15,95+i*10);c.bezierCurveTo(260,15+i*8+wave,430,112+i*10-wave,695,37+i*9);c.stroke();
       }
       c.globalAlpha=1;
     }
     ridge(c,0,far,177,130,.048);ridge(c,1,mid,191,85,.105);
     const drift=c.createLinearGradient(0,focal,0,H);
     drift.addColorStop(0,bank);drift.addColorStop(.46,snowTone);drift.addColorStop(1,bank);
     c.fillStyle=drift;c.beginPath();c.moveTo(0,159);c.quadraticCurveTo(228,123,450-camera*.24,150);
     c.quadraticCurveTo(671,127,W,153);c.lineTo(W,H);c.lineTo(0,H);c.closePath();c.fill();
     const track=c.createLinearGradient(0,focal,0,H);track.addColorStop(0,laneTone);track.addColorStop(.30,snowTone);track.addColorStop(.76,snowTone);track.addColorStop(1,laneTone);
     const f1=projection(-1.56,depth),f2=projection(1.56,depth),n1=projection(-1.56,-18),n2=projection(1.56,-18);
     polygon(c,[[f1.x-4,f1.y],[f2.x+4,f2.y],[n2.x+22,H],[n1.x-22,H]],laneTone);
     polygon(c,[[f1.x,f1.y],[f2.x,f2.y],[n2.x,n2.y],[n1.x,n1.y]],track);
     c.strokeStyle=mid;c.lineWidth=1.3;c.globalAlpha=.18;
     for(const laneLine of lanes){const near=projection(laneLine,-18),far=projection(laneLine,depth);c.beginPath();c.moveTo(far.x,far.y);c.lineTo(near.x,near.y);c.stroke();}
     c.globalAlpha=1;
     const index=Math.floor((travel+depth)/24);
     for(let i=index;i>=index-6;i--){
       const d=i*24-travel;if(d>depth||d<-18)continue;
       for(const side of edges){
         const v=hash(i*5+side),point=projection(side*(2.01+v*.77),d),s=point.s*(.83+v*.5);
         if(point.x<-80||point.x>W+80)continue;
         if(a.form!==b.form&&blend>.01){
           c.globalAlpha=1-blend;ornament(c,a.form,point.x,point.y,s,foliage,laneTone,light,v);
           c.globalAlpha=blend;ornament(c,b.form,point.x,point.y,s,foliage,laneTone,light,v);
           c.globalAlpha=1;
         }else ornament(c,a.form,point.x,point.y,s,foliage,laneTone,light,v);
       }
     }
   }
   function draw(c){
     const {a,b,blend}=biome(travel);
     scenery(c,a,b,blend,smoothColors(a,b,blend));
     for(const o of [...things].sort((a,b)=>b.d-a.d)){
       const distance=o.d-travel;if(distance>depth||distance<0)continue;
       const v=projection(o.l,distance);paintObstacle(c,o,v.x,v.y,v.s);
     }
     const me=projection(pos,0),y=me.y-z*.64;
     if(t<rocket){for(let i=0;i<9;i++)circle(c,me.x+Math.sin(t*26+i)*13,y+15+i*4,Math.max(2,13-i),i%2?'#ffab71aa':'#fff0baad');}
     rounded(c,me.x-32,me.y+12,64,7,4,'#5f8fa0a3');
     c.save();if(t<slide){c.translate(me.x,y+7);c.scale(1,.59);portrait(c,image,0,0,22,'#eae1fb');}else portrait(c,image,me.x,y,22,'#fff0be');c.restore();
     if(shield)circle(c,me.x,y,29,null,'#4ae0f8');
     if(t<magnet){c.setLineDash([4,7]);circle(c,me.x,y,41+6*Math.sin(t*8),null,'#a04c88');c.setLineDash([]);}
     // Near flakes drift faster at the sides; the racing lanes stay clear.
     for(const v of snow){
       const side=v.x<W/2?-1:1,x=((v.x+t*(9+v.s*.13)-camera*.3)%W+W)%W,y=(v.y+t*v.s*(reduce?.65:1.18))%H;
       c.globalAlpha=v.a*(Math.abs(x-W/2)<160?.32:.72);
       circle(c,x+(reduce?0:side*Math.sin(t+v.y)*6),y,v.r*.68,'#f5f9ff');
     }
     c.globalAlpha=1;floaters(c,float,lastPaint);lastPaint=0;
     rounded(c,24,474,128,38,7,'#172940eb','#7b99ae');text(c,Math.floor(speed*3)+' KM/H',37,493,15,'#f5faff');
   }
   const amount=()=>Math.floor(travel/distancePerCane+candy);
   return {update,draw,get done(){return finish;},hud:()=>{
     const {a}=biome(travel);
     const active=[t<rocket?'Rocket':null,t<magnet?'Magnet':null,shield?'Shield':null,smash?'Smash':null].filter(Boolean);
     return {primary:Math.floor(score).toLocaleString('en-US')+' pts',secondary:Math.floor(travel).toLocaleString('en-US')+' m',goal:a.name,value:amount(),announce:active.join(' · ')};
   },result:()=>({candy:amount(),score:Math.floor(score),completed:score>=500,reason:finish||'Run banked'})};
 }
 G.register('avalanche-surfer',surfer);

 function blitz({random,has,image,cue,mode}){
   const lake={x:450,y:267},rad=234,snow=particles(random,75),fx=[],shots=[],foes=[],drops=[],walls=[],hostile=[],p={x:450,y:273},amounts={triple:0,giant:0,rapid:0};
   let t=0,wave=0,kills=0,bosses=0,candy=0,health=100,shield=0,iframes=0,pending=0,nextSpawn=.9,between=0,regenAt=Infinity,bossAlive=false,auto=false,fireAt=0,finish='',lastPaint=0,serial=0;
   const pick=v=>v[Math.floor(random()*v.length)];
   const species={
     snow:{name:'Rogue Snowman',size:17,hp:2,speed:55,damage:18,color:'#dff6ff'},
     ginger:{name:'Gingerbread Berserker',size:15,hp:1,speed:85,damage:14,color:'#eea875'},
     slime:{name:'Ice Slime',size:19,hp:3,speed:45,damage:20,color:'#8cd4e8'},
     boss:{name:'Krampus',size:31,hp:25,speed:57,damage:33,color:'#ef7887'}
   };
   const loot={triple:['Triple Spread Shot','#ffd48a','Ⅲ'],giant:['Giant Explosive Snowball','#f5acac','☀'],wall:['Ice Barricade Wall','#9bdbff','▣'],rapid:['Rapid Throw','#abf6cd','ϟ']};
   let aim=0;
   function edge(w,margin=15){
     const dx=w.x-lake.x,dy=w.y-lake.y,l=Math.hypot(dx,dy);
     if(l>rad-margin){w.x=lake.x+dx/l*(rad-margin);w.y=lake.y+dy/l*(rad-margin);}
   }
   function enemy(kind){
     const a=random()*TAU,s=species[kind],hp=s.hp+(kind==='boss'?Math.floor(wave*.62):Math.floor(Math.sqrt(wave)*.47));
     foes.push({id:++serial,x:lake.x+Math.cos(a)*(rad-22),y:lake.y+Math.sin(a)*(rad-22),kind,hp,mhp:hp,chill:0,fire:t+1.35,s});
   }
   function startWave(){
     wave++;pending=4+Math.min(21,Math.round(wave*1.18));bossAlive=wave%5===0;
     if(bossAlive){enemy('boss');cue('collision_heavy');}else cue('countdown');
     pop(fx,450,61,bossAlive?'KRAMPUS · WAVE '+wave:'WAVE '+wave);
   }
   function harm(value){
     if(t<iframes)return;
     const block=Math.min(shield,value);shield-=block;health-=value-block;iframes=t+.82;
     cue(block?'shield_hit':'collision_heavy');pop(fx,p.x,p.y-20,'−'+value,'#ffb8ba');
     if(health<=0){health=0;finish='The lake was overrun';}
   }
   function kill(enemy){
     kills++;const boss=enemy.kind==='boss';
     candy+=boss?11+Math.round(Math.sqrt(wave)):.84+Math.sqrt(wave)*.042;
     if(boss)bosses++;
     if((kills%5===0||boss)&&drops.length<12){
       const type=pick(Object.keys(loot));drops.push({x:enemy.x,y:enemy.y,type,expires:t+14});
     }
     pop(fx,enemy.x,enemy.y,boss?'KRAMPUS DOWN':'+ Candy',boss?'#ffcf88':'#d0f5ff');
     cue(boss?'victory':'collision_light');
   }
   function fire(a){
     if(t<fireAt)return;
     fireAt=t+(.34/(has('pierce')?1.4:1))*(t<amounts.rapid?.5:1);const giant=t<amounts.giant;
     for(const n of t<amounts.triple?[-.22,0,.22]:[0]){
       const θ=a+n;shots.push({x:p.x+Math.cos(θ)*17,y:p.y+Math.sin(θ)*17,vx:Math.cos(θ)*468,vy:Math.sin(θ)*468,life:1.22,r:giant?13:6,pierce:has('pierce')?1:0,giant,ignore:null});
     }
     if(shots.length>95)shots.splice(0,shots.length-95);cue('collision_light');
   }
   function update(dt,input){
     if(finish)return;t+=dt;lastPaint=dt;
     for(const [k] of input.acts)if(k==='fire'){auto=!auto;cue('ui_click');}
     G.follow(p,input.x,input.y,191,dt);edge(p);
     if(input.pointer)aim=heading(p,input.pointer);
     if(input.pointerDown&&input.pointer)fire(aim);
     else if(auto&&foes.length){const nearest=foes.reduce((a,b)=>G.distances(p,b)<G.distances(p,a)?b:a);aim=heading(p,nearest);fire(aim);}
     if(has('regen')&&between!==Infinity&&wave>0&&t>=regenAt&&t<between){
       regenAt+=1.5;health=Math.min(100,health+8);shield=Math.min(44,shield+9);cue('heal');
     }
     if(between<=t&&pending===0&&foes.length===0){
       if(wave>0){candy+=3+Math.sqrt(wave)*.45;cue('heal');}
       between=Infinity;startWave();nextSpawn=t+.35;
     }
     if(pending&&t>=nextSpawn){enemy(pick(['snow','snow','ginger','slime']));pending--;nextSpawn=t+Math.max(.26,.68-.016*wave);}
     for(let i=drops.length-1;i>=0;i--){
       const d=drops[i];if(t>d.expires){drops.splice(i,1);continue;}
       if(!near(p,d,27))continue;
       drops.splice(i,1);if(d.type==='wall'){const x=p.x+Math.cos(aim)*43,y=p.y+Math.sin(aim)*43;walls.push({x,y,r:35,hp:7,until:t+13});}
       else amounts[d.type]=t+9;
       cue('skill_cast');pop(fx,p.x,p.y-27,loot[d.type][0]);
     }
     for(let i=walls.length-1;i>=0;i--)if(walls[i].hp<=0||t>=walls[i].until)walls.splice(i,1);
     for(const enemy of foes){
       if(enemy.hp<=0)continue;
       const a=heading(enemy,p),speed=(enemy.s.speed+Math.min(45,wave*1.9))*(enemy.chill>t?.5:1);
       const blocking=walls.find(b=>near(enemy,b,b.r+enemy.s.size));
       if(blocking){if(t>enemy.fire){blocking.hp--;enemy.fire=t+.52;}enemy.x+=Math.cos(a+1.45)*speed*.62*dt;enemy.y+=Math.sin(a+1.45)*speed*.62*dt;}
       else {enemy.x+=Math.cos(a)*speed*dt;enemy.y+=Math.sin(a)*speed*dt;}
       if(enemy.kind==='boss'&&t>enemy.fire){enemy.fire=t+2.25;for(const d of [-.28,0,.28])hostile.push({x:enemy.x,y:enemy.y,vx:Math.cos(a+d)*158,vy:Math.sin(a+d)*158,life:3.6});}
       if(near(p,enemy,enemy.s.size+13))harm(enemy.s.damage);
     }
     for(let i=hostile.length-1;i>=0;i--){
       const b=hostile[i];b.x+=b.vx*dt;b.y+=b.vy*dt;b.life-=dt;
       const w=walls.find(a=>near(a,b,a.r));
       if(w){w.hp--;hostile.splice(i,1);}
       else if(b.life<0||!near(b,lake,rad+4))hostile.splice(i,1);
       else if(near(b,p,21)){harm(20);hostile.splice(i,1);}
     }
     for(let i=shots.length-1;i>=0;i--){
       const b=shots[i];b.x+=b.vx*dt;b.y+=b.vy*dt;b.life-=dt;
       if(b.life<0||!near(b,lake,rad+13)){shots.splice(i,1);continue;}
       const e=foes.find(a=>a.hp>0&&a!==b.ignore&&near(a,b,a.s.size+b.r));
       if(!e)continue;
       e.hp-=b.giant?3:1;
       if(has('chill'))e.chill=t+2.6;
       if(b.giant||has('blast'))for(const other of foes)if(other!==e&&other.hp>0&&near(e,other,b.giant?73:43)){other.hp-=b.giant?2:1;if(has('chill'))other.chill=t+2.6;}
       if(b.pierce>0){b.pierce--;b.ignore=e;}else shots.splice(i,1);
     }
     for(let i=foes.length-1;i>=0;i--)if(foes[i].hp<=0){kill(foes[i]);foes.splice(i,1);}
     if(!foes.length&&!pending&&between===Infinity){between=t+3.5;regenAt=t+1.5;hostile.length=0;}
   }
   function draw(c){
     const g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,'#0f2c43');g.addColorStop(1,'#345b76');c.fillStyle=g;c.fillRect(0,0,W,H);
     for(let i=0;i<21;i++)tree(c,48+((i*137)%810),52+((i*129)%438),37,false);
     circle(c,450,272,247,'#d9f7ff','#82c9ed');circle(c,450,267,235,'#659cb8','#e1fcff');circle(c,450,265,224,'#74a9c5','#a1d2ea');
     c.strokeStyle='#c0ecf781';c.lineWidth=1.5;
     for(let i=0;i<15;i++){
       const a=i*TAU/15,x=450+Math.cos(a)*215,y=267+Math.sin(a)*215;c.beginPath();c.moveTo(x,y);c.lineTo(450+Math.cos(a+.22)*133,267+Math.sin(a+.22)*133);c.lineTo(450+Math.cos(a+.29)*114,267+Math.sin(a+.29)*114);c.stroke();
     }
     for(const w of walls){rounded(c,w.x-29,w.y-16,58,32,4,'#b5ecff','#e4faff');text(c,'▥',w.x,w.y,22,'#4f9abc','center');}
     for(const d of drops){const r=loot[d.type];circle(c,d.x,d.y,15,'#122f4b',r[1]);text(c,r[2],d.x,d.y,18,r[1],'center');}
     for(const b of hostile)circle(c,b.x,b.y,9,'#c65073','#ffe1db');
     for(const shot of shots)circle(c,shot.x,shot.y,shot.r,shot.giant?'#fae6be':'#f2fbff','#a1cee7');
     for(const e of foes){
       const r=e.s.size,boss=e.kind==='boss';circle(c,e.x,e.y+8,r,'#143f56a4');circle(c,e.x,e.y,r,e.s.color,e.chill>t?'#5bf0f7':'#d9ebee');
       if(boss){polygon(c,[[e.x-r,e.y-8],[e.x-r-10,e.y-r-8],[e.x-8,e.y-r+1]],'#f3bb85');polygon(c,[[e.x+r,e.y-8],[e.x+r+10,e.y-r-8],[e.x+8,e.y-r+1]],'#f3bb85');}
       circle(c,e.x-r*.29,e.y-1,r*.12,'#192b3c');circle(c,e.x+r*.29,e.y-1,r*.12,'#192b3c');
       rounded(c,e.x-r,e.y-r-12,r*2,5,2,'#214661');rounded(c,e.x-r,e.y-r-12,r*2*e.hp/e.mhp,5,2,boss?'#f594a4':'#b5f6d9');
     }
     if(t<iframes&&Math.floor(t*14)%2)c.globalAlpha=.45;
     portrait(c,image,p.x,p.y,15,'#f3e3b1');c.globalAlpha=1;
     circle(c,p.x+Math.cos(aim)*28,p.y+Math.sin(aim)*28,4,'#fcdd96');
     if(shield)circle(c,p.x,p.y,23,null,'#abfcff');
     snowfall(c,snow,t,8);floaters(c,fx,lastPaint);lastPaint=0;
     rounded(c,23,476,246,41,8,'#10283c','#b2e5ef');text(c,'HP '+health+(shield?' · SHIELD '+shield:''),39,498,15);
     if(between!==Infinity&&wave>0)text(c,'NEXT WAVE '+Math.max(1,Math.ceil(between-t)),450,30,16,'#ffe4a8','center');
   }
   return {update,draw,get done(){return finish;},hud:()=>({primary:'Wave '+Math.max(1,wave),secondary:kills+' defeats',goal:bossAlive?'Krampus wave':'HP '+health+(shield?' +'+shield+' Shield':''),value:Math.floor(candy),controls:{fire:auto?'ON':''}}),
     result:()=>({candy:Math.floor(candy),kills,bosses,completed:kills>=6||wave>=2,reason:finish||'Run banked'})};
 }
 G.register('snowball-blitz',blitz);
})(window);
