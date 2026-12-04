/* North Pole Rush and Sleigh Drop: order matching, then wind and ballistics. */
(function(host){
 'use strict';
 const G=host.ChristmasMinigames,{W,H,clamp,near,circle,rounded,text,gift,tree,portrait,pop,floaters,particles,snowfall,guideArrow}=G;
 const colors=[['Red','#dd5b71'],['Green','#58b995'],['Gold','#ecbd63']];
 const toys=['Doll','Train','Bear','Drum'];
 const marks={Doll:'♟',Train:'▪',Bear:'●',Drum:'◉'};
 function poly(c,points,color,stroke){
   c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=color;c.fill();if(stroke){c.strokeStyle=stroke;c.stroke();}
 }
 function rush({random,has,image,cue,firstRush=false,guideMode='auto',reduce=false}){
   const snow=particles(random,41),p={x:447,y:329},incoming=[],belt=[],goblins=[],fx=[];
   const stations=[
     {id:'belt',name:'Toy Pickup',x:166,y:253,color:'#ad8d63'},
     {id:0,name:'Red Paper',x:383,y:224,color:colors[0][1]},
     {id:1,name:'Green Paper',x:485,y:224,color:colors[1][1]},
     {id:2,name:'Gold Paper',x:587,y:224,color:colors[2][1]},
     {id:'ribbon',name:'Ribbon',x:580,y:388,color:'#b491cf'},
     {id:'sleigh',name:'Load Sleigh',x:771,y:311,color:'#df7884'}
   ];
   let t=0,nextOrder=0,nextToy=0,nextGoblin=14,serial=0,current=null,carry=null,combo=0,orders=0,candy=0,misses=0,facing=0,dashUntil=0,dashNext=0,lastPaint=0,finish='',beltMotion=0,handledGoal=null;
   const stationAt=point=>stations.find(s=>near(s,point,52));
   const station=id=>stations.find(s=>s.id===id);
   const toyRandom=()=>toys[Math.floor(random()*toys.length)];
   const active=()=>incoming.find(o=>o.id===current)||incoming[0]||null;
   const jam=()=>goblins.find(g=>g.hp>0&&g.jam);
   const guideVisible=()=>guideMode==='on'||guideMode==='auto'&&(firstRush||orders<3);
   function nextInstruction(){
     if(!guideVisible())return null;
     const intruder=jam(),order=active();
     if(intruder)return {where:intruder,label:'Clear the Grinch jam'};
     if(!order)return null;
     if(!carry)return {where:station('belt'),label:'1 · Grab '+order.toy};
     if(carry.toy!==order.toy)return {where:station('belt'),label:'Discard and grab '+order.toy};
     if(carry.color!==order.color)return {where:station(order.color),label:'2 · '+colors[order.color][0]+' paper'};
     if(!carry.ribbon)return {where:station('ribbon'),label:'3 · Tie the ribbon'};
     return {where:station('sleigh'),label:'4 · Load the sleigh'};
   }
   function createOrder(){
     const duration=(28+random()*11)*(has('patience')?1.3:1),o={id:++serial,toy:toyRandom(),color:Math.floor(random()*3),ribbon:true,duration,due:t+duration};
     incoming.push(o);if(current==null)current=o.id;
   }
   function note(v,color){pop(fx,p.x,p.y-26,v,color);}
   function interact(s=stationAt(p)){
     const intruder=goblins.find(g=>g.hp>0&&near(p,g,43));
     if(intruder){intruder.hp-=has('knock')?2:1;cue(intruder.hp<=0?'collision_heavy':'collision_light');if(intruder.hp<=0)note('Jam cleared');return;}
     if(!s){note('Move closer to a station');return;}
     const order=active();
     if(s.id==='belt'){
       if(carry){note('Already carrying a toy · Q to discard');return;}
       const matches=belt.filter(u=>u.offset>=9&&u.offset<=173);
       if(jam()){note('Clear the Grinch jam');return;}
       const toy=order?matches.find(u=>u.toy===order.toy):matches[0];
       if(!toy){note(order?'Waiting for '+order.toy:'Waiting for toys');return;}
       belt.splice(belt.indexOf(toy),1);carry={toy:toy.toy,color:has('planned')&&order?.toy===toy.toy?order.color:null,ribbon:false};
       cue('card_equip');note(carry.toy+(carry.color!==null?' · Paper ready':' · Collected'));return;
     }
     if(!carry){note('Pick up a toy first');return;}
     if(typeof s.id==='number'){if(carry.color!==s.id)carry.ribbon=false;carry.color=s.id;cue('card_equip');note(colors[s.id][0]+' paper');return;}
     if(s.id==='ribbon'){if(carry.color===null){note('Wrap it before tying ribbon');return;}carry.ribbon=true;cue('card_equip');note('Ribbon tied');return;}
     if(s.id==='sleigh'){
       const ready=o=>o.toy===carry.toy&&o.color===carry.color&&o.ribbon===carry.ribbon;
       const wanted=(order&&ready(order)?order:incoming.find(ready));
       if(!wanted){note('No order matches this gift','#ffd6b2');return;}
       incoming.splice(incoming.indexOf(wanted),1);carry=null;current=incoming[0]?.id||null;orders++;combo++;
       const award=6.6+(1.05+combo*.27)*(has('patience')?1.2:1);candy+=award;
       cue('victory');note('Order boxed · '+combo+'×');nextOrder=Math.min(nextOrder,t+1.2);
     }
   }
   function update(dt,input){
     if(finish)return;t+=dt;lastPaint=dt;
     if(t>=nextOrder&&incoming.length<3){createOrder();nextOrder=t+(incoming.length===1?2.2:4.7);}
     for(let i=incoming.length-1;i>=0;i--)if(t>=incoming[i].due){const o=incoming.splice(i,1)[0];if(current===o.id)current=null;misses++;combo=0;cue('status_apply');}
     if(misses>=5){finish='Five sleigh orders expired';return;}
     if(current==null)current=incoming[0]?.id||null;
     if(t>=nextToy){
       const o=active();const pick=o&&belt.filter(b=>b.toy===o.toy).length<2&&random()<.78?o.toy:toyRandom();
       belt.push({toy:pick,offset:0});nextToy=t+.83;
     }
     if(t>=nextGoblin){goblins.push({x:94,y:random()<.5?475:166,hp:2,jam:false});nextGoblin=t+Math.max(7.8,16-t*.012)+random()*5;}
     const isJammed=jam();
     if(!isJammed){beltMotion+=dt*41;for(const toy of belt)toy.offset+=dt*41;}
     while(belt.length&&(belt[0].offset>176||belt.length>8))belt.shift();
     for(const [act,point] of input.acts){
       if(act==='tap'&&point&&point.y<133){
         const i=Math.floor((point.x-21)/285);
         if(incoming[i]){current=incoming[i].id;cue('ui_click');}
       }
       if(act==='dash'&&t>=dashNext){dashUntil=t+.31;dashNext=t+1.7;cue('collision_light');}
       if(act==='discard'){carry=null;note('Toy discarded');cue('ui_click');}
       if(act==='interact')interact();
     }
     let [dx,dy]=G.aimKeys(input,p);if(t<dashUntil&&Math.hypot(dx,dy)<.05){dx=Math.cos(facing);dy=Math.sin(facing);}
     const move=G.follow(p,dx,dy,t<dashUntil?468:285,dt);if(move!==null)facing=move;
     p.x=clamp(p.x,32,868);p.y=clamp(p.y,154,492);
     if(input.goal!==handledGoal&&!input.x&&!input.y&&input.goal){
       const building=stationAt(input.goal);
       const intruder=goblins.find(g=>g.hp>0&&near(g,input.goal,34)&&near(g,p,42));
       if(intruder||building&&near(p,building,42)){handledGoal=input.goal;interact(building);}
     }
     for(let i=goblins.length-1;i>=0;i--){
       const g=goblins[i];
       if(g.hp<=0){pop(fx,g.x,g.y-20,'Grinch out!');goblins.splice(i,1);continue;}
       const dest={x:222,y:279};
       if(near(g,dest,21))g.jam=true;else {const a=G.heading(g,dest);g.x+=Math.cos(a)*79*dt;g.y+=Math.sin(a)*79*dt;}
       if(near(g,p,23)&&(has('knock')||t<dashUntil)){g.hp-=has('knock')?2:1;g.x-=47;g.jam=false;cue('collision_light');}
     }
   }
   function draw(c){
     const sky=c.createLinearGradient(0,0,0,H);sky.addColorStop(0,'#14293f');sky.addColorStop(.32,'#353044');sky.addColorStop(1,'#66504b');c.fillStyle=sky;c.fillRect(0,0,W,H);
     rounded(c,21,142,858,376,14,'#413237','#b79475');
     for(let y=158;y<509;y+=18){c.strokeStyle='#a67f6655';c.beginPath();c.moveTo(25,y);c.lineTo(873,y);c.stroke();}
     for(let i=0;i<3;i++){rounded(c,43+i*402,150,59,62,6,'#273f64','#dac5a8');}
     snowfall(c,snow,t,11);
     for(let i=0;i<3;i++){
       const x=21+285*i,o=incoming[i];
       rounded(c,x,20,267,100,10,o?'#241f35':'#1e2a42',o?.id===current?'#ffe6aa':'#768699');
       if(!o){text(c,'WAITING FOR ORDER',x+133,70,13,'#98b3bf','center');continue;}
       text(c,marks[o.toy],x+34,63,28,'#ffdfae','center');text(c,o.toy.toUpperCase(),x+65,48,17,'#fff1d9');
       text(c,colors[o.color][0]+' paper + Ribbon',x+65,72,13,colors[o.color][1]);text(c,Math.ceil(o.due-t)+'s',x+250,44,15,'#fbf0be','right');
       rounded(c,x+15,94,235,8,4,'#453644');rounded(c,x+15,94,235*clamp((o.due-t)/o.duration,0,1),8,4,o.due-t<8?'#fb8c8b':'#c9d89c');
     }
     rounded(c,71,211,197,70,8,isJammedColor(),'#c4ae8d');
     for(let i=0;i<9;i++){const x=75+((beltMotion+i*21)%186);c.fillStyle='#b99c8040';c.fillRect(x,219,3,54);}
     for(const toy of belt){const x=79+toy.offset;rounded(c,x-9,229,17,27,3,'#263849','#ade8d9');text(c,marks[toy.toy],x,244,14,'#ffdac3','center');}
     for(const s of stations){
       if(s.id!=='belt'){rounded(c,s.x-40,s.y-31,80,59,7,'#1d2437',s.color);rounded(c,s.x-29,s.y-22,58,20,4,s.color);}
       text(c,s.name,s.x,s.y+(s.id==='belt'?42:41),14,'#fff3de','center');
     }
     if(jam())text(c,'JAMMED',169,194,16,'#ff8e99','center');
     for(const g of goblins){circle(c,g.x,g.y,16,'#82a36a','#e6f1c4');poly(c,[[g.x-16,g.y],[g.x-27,g.y-13],[g.x-10,g.y-8]],'#91b174');poly(c,[[g.x+16,g.y],[g.x+27,g.y-13],[g.x+10,g.y-8]],'#91b174');text(c,'▴ ▴',g.x,g.y,12,'#282137','center');}
     portrait(c,image,p.x,p.y,16,'#f6deaa');if(carry){gift(c,p.x+18,p.y+14,17,carry.color!==null?colors[carry.color][1]:'#9c8073',carry.ribbon?'#fff4af':'#c0a99b');}
     const next=nextInstruction();if(next)guideArrow(c,next.where.x,next.where.y,next.label,t,reduce);
     rounded(c,24,474,412,31,6,'#242536','#b78b6e');
     text(c,carry?carry.toy+'  ·  '+(carry.color===null?'Unwrapped':colors[carry.color][0]+' paper')+'  ·  '+(carry.ribbon?'Ribbon tied':'No ribbon'):'Empty hands · pick a toy from the conveyor',39,490,13,'#ffedce');
     floaters(c,fx,lastPaint);lastPaint=0;
   }
   const isJammedColor=()=>jam()?'#5c2b42':'#323947';
   return {update,draw,setGuideMode:value=>{if(['auto','on','off'].includes(value))guideMode=value;},get done(){return finish;},
    hud:()=>({primary:orders+' orders',secondary:combo+'× combo',goal:(5-misses)+' misses left',value:Math.floor(candy),
      guide:nextInstruction()?.label||'Check the sleigh orders',guideVisible:guideVisible(),controls:{dash:Math.max(0,dashNext-t)}}),
    result:()=>({candy:Math.floor(candy),orders,completed:orders>0,reason:finish||'Run banked'})};
 }
 G.register('north-pole-rush',rush);

 function sleigh({random,has,image,cue}){
   const snow=particles(random,112),fx=[],houses=[],pellets=[],hazards=[],volley=new Map(),
    xSleigh=228,gravity=365,p={x:xSleigh,y:147};
   const ACCEL=1.7;
   let t=0,dist=0,speed=0,wind=0,vy=0,heart=3,immune=0,combo=0,best=0,hits=0,candy=0,lastHouse=500,nextHazard=4.5,throwAt=0,barrageAt=0,seq=0,lastSuccess=0,finish='',lastPaint=0;
   const tinted=['#3b4257','#564456','#384055','#5b4552'];
   const windAt=time=>Math.sin(time*.49)*27+Math.sin(time*.167+1.1)*29;
   function village(x) {
     const height=87+random()*69,y=448-height,w=106+random()*28,cx=x+17+random()*(w-36);
     houses.push({x,y,w,h:height,cx,cy:y-21+random()*8,size:has('homing')?19:13,hit:false,miss:false,theme:tinted[Math.floor(random()*tinted.length)]});
   }
   const stateOfGift=(spread=0)=>({x:dist+xSleigh+18,y:p.y+12,vx:speed*.10+spread,vy:34,color:spread<0?'#68c4bb':spread>0?'#e6b975':'#ff7b90'});
   function flight(b,dt,wind){
     b.vx+=wind*ACCEL*dt;b.vy+=gravity*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;
   }
   function guideGift(b,dt,drift){
     if(has('homing')){
       const target=houses.find(h=>!h.hit&&!h.miss&&Math.abs(h.cx-b.x)<59&&h.cy-b.y>=-5&&h.cy-b.y<85);
       if(target)b.vx+=(target.cx-b.x)*4.35*dt;
     }
     flight(b,dt,drift);
   }
   function cast(how){
     if(t<throwAt||(how===3&&(!has('barrage')||t<barrageAt)))return;
     const id=++seq;throwAt=t+.38;if(how===3)barrageAt=t+4;
     volley.set(id,{remaining:how,hit:false});for(const spread of how===3?[-76,0,76]:[0])pellets.push({...stateOfGift(spread),id});
     cue(how===3?'skill_cast':'collision_light');
   }
   function outcomeGift(b,hit){
     const v=volley.get(b.id);if(!v)return;if(hit)v.hit=true;
     if(--v.remaining<=0){if(!v.hit&&b.id>lastSuccess)combo=0;volley.delete(b.id);}
   }
   function update(dt,input){
     if(finish)return;t+=dt;lastPaint=dt;
     const base=133+Math.min(64,t*.48)+Math.sqrt(t)*1.34;
     speed=base;dist+=speed*dt;wind=windAt(t);
     vy+=(input.y*164-vy)*Math.min(1,dt*9);p.y=clamp(p.y+vy*dt,47,240);
     while(lastHouse<dist+W+155){village(lastHouse);lastHouse+=346+random()*104;}
     while(houses.length&&houses[0].x+houses[0].w<dist-80)houses.shift();
     for(const [k] of input.acts){if(k==='drop'||k==='tap')cast(1);if(k==='barrage')cast(3);}
     if(t>=nextHazard){
       const balloon=random()<.48,y=78+random()*139;
       hazards.push({kind:balloon?'zeppelin':'firework',x:dist+W+28,y:balloon?y:430,aimY:y,at:t,dx:balloon?-25:0});
       nextHazard=t+(balloon?2.7:2.3)+random()*2;
     }
     for(let i=hazards.length-1;i>=0;i--){
       const hazard=hazards[i];hazard.x+=hazard.dx*dt;
       if(hazard.kind==='firework'&&hazard.x-dist<680){if(hazard.y>hazard.aimY)hazard.y=Math.max(hazard.aimY,hazard.y-dt*360);else if(!hazard.burst)hazard.burst=t;}
       if(hazard.x-dist< -80||hazard.burst&&t-hazard.burst>.52){hazards.splice(i,1);continue;}
       const relative={x:hazard.x-dist,y:hazard.y};
       if(t>=immune&&near(p,relative,hazard.kind==='zeppelin'?39:hazard.burst?34:16)){
         hazards.splice(i,1);heart--;immune=t+1.35;combo=0;pop(fx,p.x,p.y-18,'Sleigh hit','#ffbbba');cue('collision_heavy');
         if(!heart){finish='Sleigh grounded';return;}
       }
     }
     for(let i=pellets.length-1;i>=0;i--){
       const b=pellets[i],oldY=b.y;
       guideGift(b,dt,wind);
       const h=houses.find(h=>!h.hit&&!h.miss&&oldY<h.cy&&b.y>=h.cy&&Math.abs(b.x-h.cx)<=h.size);
       if(h){
         for(const earlier of houses){if(earlier===h)break;if(!earlier.hit&&!earlier.miss){earlier.miss=true;combo=0;}}
         lastSuccess=Math.max(lastSuccess,b.id);h.hit=true;hits++;combo++;best=Math.max(best,combo);candy+=4.1+combo*.16;
         cue('victory');pop(fx,h.cx-dist,h.cy-9,combo+'× BULLSEYE','#ffe5a4');outcomeGift(b,true);pellets.splice(i,1);continue;
       }
       if(b.y>474||houses.some(h=>b.y>=h.y&&b.y<454&&b.x>h.x&&b.x<h.x+h.w)) {outcomeGift(b,false);pellets.splice(i,1);}
     }
     for(const h of houses)if(!h.hit&&!h.miss&&dist+xSleigh>h.cx+194){h.miss=true;combo=0;}
   }
   function draw(c){
     const sky=c.createLinearGradient(0,0,0,H);sky.addColorStop(0,'#0f193d');sky.addColorStop(.67,'#343b66');sky.addColorStop(1,'#6c677c');c.fillStyle=sky;c.fillRect(0,0,W,H);
     c.save();c.globalAlpha=.52;for(let i=0;i<3;i++){
       c.beginPath();c.moveTo(-80,95+i*12);c.bezierCurveTo(180,12+i*14,420,154+i*11,960,20+i*14);c.strokeStyle=['#3f9fa7','#7dab96','#635b9b'][i];c.lineWidth=5;c.stroke();
     }c.restore();
     circle(c,691,92,42,'#fff0b7','#fff9d7');circle(c,705,84,39,'#20264b');
     c.fillStyle='#aabed5';c.fillRect(0,442,W,98);c.fillStyle='#d5e5ef';c.fillRect(0,452,W,88);
     for(let i=0;i<15;i++){let x=((i*113-dist*.35)%W+W)%W;tree(c,x,430,40+11*(i%3),false);}
     for(const h of houses){
       const x=h.x-dist,cx=h.cx-dist;if(x>W+45||x+h.w<0)continue;
       rounded(c,x,h.y+10,h.w,h.h-6,4,h.theme,'#756b78');
       poly(c,[[x-10,h.y+16],[x+h.w/2,h.y-29],[x+h.w+10,h.y+16]],'#c9d9e8','#f7e8db');
       for(let i=1;i<=2;i++){const l=x+i*(h.w/3)-10;rounded(c,l,h.y+36,21,26,4,'#ffe2a2','#9c7454');c.strokeStyle='#98664c';c.strokeRect(l+10,h.y+36,1,26);}
       rounded(c,cx-9,h.cy,18,28,3,'#8e5656','#bf8a82');rounded(c,cx-h.size,h.cy-4,h.size*2,7,3,h.hit?'#c2ffe0':'#ffcc84');
       if(h.hit)gift(c,cx,h.cy-13,13);
       else if(!h.miss){circle(c,cx,h.cy-7,16,null,'#ffd89988');text(c,'↓',cx,h.cy-24,16,'#ffdda0','center');}
     }
     for(const h of hazards){
       const x=h.x-dist,y=h.y;
       if(h.kind==='zeppelin'){c.beginPath();c.ellipse(x,y,36,15,0,0,Math.PI*2);c.fillStyle='#ab758f';c.fill();rounded(c,x-12,y+10,24,10,3,'#354a66','#895c7c');text(c,'GRINCH',x,y,9,'#f9dcee','center');}
       else if(h.burst){const r=(t-h.burst)*60+7;for(let a=0;a<10;a++)circle(c,x+Math.sin(a)*r,y+Math.cos(a)*r,3.5,'#ffd98b');}
       else{rounded(c,x-4,y-12,8,20,3,'#fa9279');circle(c,x,y+12,4,'#ffe8b7');}
     }
     if(has('preview')){
       const b=stateOfGift();
       for(let i=1;i<=30;i++){
         guideGift(b,.043,windAt(t+i*.043));
         if(i%2===0)circle(c,b.x-dist,b.y,3,'#e8e4ff');if(b.y>=466)break;
       }
     }
     for(const b of pellets)gift(c,b.x-dist,b.y,14,b.color);
     if(immune>t&&Math.floor(t*14)%2)c.globalAlpha=.45;
     rounded(c,p.x-36,p.y+8,85,17,9,'#a14c65','#edb485');rounded(c,p.x-37,p.y+29,89,5,2,'#f2c87a');portrait(c,image,p.x-8,p.y,17,'#f6dba6');gift(c,p.x-26,p.y+8,15);c.globalAlpha=1;
     snowfall(c,snow,t,-33+wind);
     rounded(c,24,474,226,38,7,'#18223ee0','#a6b7d7');text(c,'WIND '+(wind>=0?'→':'←')+' '+Math.abs(wind).toFixed(1)+' km/h',40,494,14,'#e7e8ff');
     floaters(c,fx,lastPaint);lastPaint=0;
   }
   return {update,draw,get done(){return finish;},hud:()=>({primary:combo+'× chimney combo',secondary:hits+' deliveries',goal:heart+' / 3 hull · Wind '+(wind>=0?'→':'←')+' '+Math.abs(wind).toFixed(1),value:Math.floor(candy),controls:{barrage:has('barrage')?Math.max(0,barrageAt-t):false}}),
     result:()=>({candy:Math.floor(candy),combo:best,completed:hits>0,reason:finish||'Run banked'})};
 }
 G.register('sleigh-drop',sleigh);
})(window);
