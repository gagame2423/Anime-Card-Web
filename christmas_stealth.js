/* Silent Night Delivery: room geometry, guard perception and four Santa skills. */
(function(host){
 'use strict';
 const G=host.ChristmasMinigames,{W,H,clamp,near,heading,circle,rounded,text,tree,gift,guideArrow,portrait,pop,floaters,particles,snowfall}=G;
 const layouts=[
   {name:'Pine Lodge',x:[68,314,574,832],y:[60,270,487],grid:['ABC','DEF'],home:'A',gifts:'BDF'},
   {name:'Holly Hall',x:[68,288,531,832],y:[60,218,321,487],grid:['ABC','HHH','DEF'],home:'C',gifts:'ABDE'},
   {name:'Frostwood Inn',x:[68,344,587,832],y:[60,204,345,487],grid:['AAB','CDB','CEF'],home:'A',gifts:'BCDEF'},
   {name:'Candlewick Cottage',x:[68,309,552,832],y:[60,237,349,487],grid:['AAH','BCH','DEF'],home:'E',gifts:'ABCF'},
   {name:'Bell Tower Manor',x:[68,257,438,625,832],y:[60,203,346,487],grid:['AHBC','DHHC','DEFC'],home:'D',gifts:'ABCEF'}
 ];
 const tones=['#513830','#443631','#503a32','#493836','#454036','#483846','#525044'];
 function inside(p,r,pad=0){return p.x>r[0]-pad&&p.y>r[1]-pad&&p.x<r[0]+r[2]+pad&&p.y<r[1]+r[3]+pad;}
 const center=d=>({x:d.x+d.w/2,y:d.y+d.h/2});
 const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
 function floorplan(def,index){
   const cells=[],gates=[],walls=[[61,53,778,7],[61,487,778,7],[61,53,7,441],[832,53,7,441]],cover=[],shadows=[],rooms=new Map();
   function partition(room,adj,x,y,length,vertical){
     if(room===adj)return;
     const aperture=54,edge=Math.round((length-aperture)/2);
     if(vertical)walls.push([x-4,y,8,edge],[x-4,y+edge+aperture,8,length-edge-aperture]);
     else walls.push([x,y-4,edge,8],[x+edge+aperture,y-4,length-edge-aperture,8]);
     const a=vertical?[x-4,y+edge,8,aperture]:[x+edge,y-4,aperture,8];
     gates.push({room,adj,x:a[0],y:a[1],w:a[2],h:a[3],a});
   }
   def.grid.forEach((row,j)=>[...row].forEach((label,i)=>{
     const x=def.x[i],y=def.y[j],w=def.x[i+1]-x,h=def.y[j+1]-y;
     cells.push([label,x,y,w,h]);
     if(!rooms.has(label)){
       const color=tones[(rooms.size+index)%tones.length],point=(a,b)=>({x:x+w*a,y:y+h*b});
       rooms.set(label,{color,anchor:point(.35,.47),gift:point(.30,.56),chimney:point(.26,.26),key:point(.46,.77)});
     }
     if(i)partition(label,row[i-1],x,y,h,true);
     if(j)partition(label,def.grid[j-1][i],x,y,w,false);
     const flip=(i+j+index)%2,y0=flip?.14:.71;
     cover.push([x+w*.62,y+h*y0,Math.min(76,w*.24),Math.min(36,h*.16)]);
     shadows.push([x+w*.10,y+h*(flip?.67:.18),Math.min(86,w*.39),Math.min(46,h*.25)]);
   }));
   return {...def,rooms,cells,gates,walls,cover,shadows};
 }
 const houses=layouts.map(floorplan);
 function connected(rooms,gates){
   const visited=new Set([rooms.keys().next().value]),todo=[...visited];
   for(let i=0;i<todo.length;i++)for(const d of gates){
     if(d.locked)continue;
     const other=d.room===todo[i]?d.adj:d.adj===todo[i]?d.room:null;
     if(other&&!visited.has(other)){visited.add(other);todo.push(other);}
   }
   return visited.size===rooms.size;
 }
 // Clip sight rays to walls and furniture. The same swept clearance
 // query keeps navigation waypoints off the corners of a doorway.
 function rayLength(x,y,dx,dy,max,rectangles,pad=0){
   let best=max;
   for(const r of rectangles){
     const left=r[0]-pad,top=r[1]-pad,right=r[0]+r[2]+pad,bottom=r[1]+r[3]+pad;
     if((Math.abs(dx)<1e-7&&(x<left||x>right))||(Math.abs(dy)<1e-7&&(y<top||y>bottom)))continue;
     const ax=Math.abs(dx)<1e-7?0:(left-x)/dx,bx=Math.abs(dx)<1e-7?best:(right-x)/dx;
     const ay=Math.abs(dy)<1e-7?0:(top-y)/dy,by=Math.abs(dy)<1e-7?best:(bottom-y)/dy;
     const enter=Math.max(Math.min(ax,bx),Math.min(ay,by)),exit=Math.min(Math.max(ax,bx),Math.max(ay,by),best);
     if(exit>=.01&&enter<=exit)best=Math.min(best,Math.max(0,enter));
   }
   return best;
 }
 function create({random,has,image,cue,reduce=false}){
   const snow=particles(random,57),p={x:0,y:0},tracks=[],rings=[],floats=[];
   let stage=0,t=0,level=1,alarm=0,candy=0,clears=0,collected=0,keyCount=0,ending='',habit=0,take=has('takedown')?1:0;
   let nextStep=0,nextSound=0,sneak=false,facing=0,cloak=0,lastAlert=-10,cookie=null,trees=[],keys=[],guards=[],gates=[],solids=[],lastPaint=0;
   let layout=null,chimney=null,bag=[];
   const STEP=16,COLS=Math.ceil(W/STEP),ROWS=Math.ceil(H/STEP),N=COLS*ROWS;
   const grid=Array.from({length:N},(_,i)=>({x:(i%COLS+.5)*STEP,y:(Math.floor(i/COLS)+.5)*STEP}));
   const free=new Uint8Array(N),parent=new Int16Array(N),queue=new Int16Array(N);
   let navVersion=0;
   const cds={cookie:0,bell:0,cloak:0,interact:0};
   const notice=(s,color)=>pop(floats,p.x,p.y-29,s,color);
   function chooseHouse(){
     if(!bag.length){
       bag=houses.slice();
       for(let i=bag.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}
       if(bag.at(-1)===layout)[bag[0],bag[bag.length-1]]=[layout,bag[0]];
     }
     return bag.pop();
   }
   function building(){
     stage++;layout=chooseHouse();alarm=0;level=1;keyCount=0;nextSound=t+.5;
     chimney=layout.rooms.get(layout.home).chimney;
     p.x=chimney.x;p.y=chimney.y;facing=.55;cookie=null;
     trees=[...layout.gifts].map(id=>({...layout.rooms.get(id).gift,past:false}));collected=0;
     const names=[...layout.rooms.keys()].filter(id=>id!==layout.home);
     keys=[layout.rooms.get(layout.home).key,...names.filter((_,i)=>i%2===stage%2).slice(0,2).map(id=>layout.rooms.get(id).key)];
     gates=layout.gates.map(d=>({...d,locked:false}));
     const first=Math.floor(random()*gates.length);
     for(let i=0,n=0;i<gates.length&&n<2;i++){
       const door=gates[(i+first)%gates.length];door.locked=true;
       if(connected(layout.rooms,gates))n++;else door.locked=false;
     }
     rebuild();
     guards=['Family','Kid','Dog','Kid','Family','Dog'].map((kind,i)=>{
       const visitNames=[names[i%names.length],names[(i+2)%names.length],names[(i+3)%names.length],i%2?layout.home:names[(i+1)%names.length]];
       if(random()<.5)[visitNames[1],visitNames[2]]=[visitNames[2],visitNames[1]];
       const visits=[...new Set(visitNames)].map(id=>layout.rooms.get(id).anchor),pos=visits[0];
       const offset=i>=names.length?21:0;
       return {...pos,x:pos.x+offset,y:pos.y+offset*.5,id:i,kind,visits,next:1,angle:heading(pos,visits[1]),wake:[1,1,2,2,3,4][i],
         asleep:0,dead:false,route:[],routeGoal:null,routeVersion:-1,look:0,linger:0};
     });
     tracks.length=rings.length=0;
   }
   function rebuild(){
     solids=[...layout.walls,...layout.cover,...gates.filter(d=>d.locked).map(d=>d.a)];
     for(let i=0;i<N;i++)free[i]=Number(!solids.some(r=>inside(grid[i],r,13)));
     navVersion++;
   }
   function slide(unit,dx,dy,r=12) {
     unit.x+=dx;if(solids.some(a=>inside(unit,a,r)))unit.x-=dx;
     unit.y+=dy;if(solids.some(a=>inside(unit,a,r)))unit.y-=dy;
   }
   function see(a,b,pad=0){
     const x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y);
     return d<1||rayLength(a.x,a.y,x/d,y/d,d,solids,pad)>=d-.05;
   }
   function cell(point){
     const x=Math.floor(point.x/STEP),y=Math.floor(point.y/STEP);
     let best=-1,dist=Infinity;
     for(let j=Math.max(0,y-2);j<=Math.min(ROWS-1,y+2);j++)for(let i=Math.max(0,x-2);i<=Math.min(COLS-1,x+2);i++){
       const id=j*COLS+i,d=G.distances(grid[id],point);
       if(free[id]&&d<dist&&see(point,grid[id],9)){best=id;dist=d;}
     }
     return best;
   }
   function pathTo(unit,target){
     if(see(unit,target,13))return [target];
     const start=cell(unit),end=cell(target);if(start<0)return [];
     parent.fill(-2);parent[start]=-1;queue[0]=start;
     let tail=1,best=start,dist=G.distances(grid[start],target);
     for(let head=0;head<tail;head++){
       const at=queue[head],x=at%COLS;
       const d=G.distances(grid[at],target);
       if(d<dist){best=at;dist=d;}
       if(at===end){best=at;break;}
       for(const next of [x>0?at-1:-1,x<COLS-1?at+1:-1,at-COLS,at+COLS]){
         if(next<0||next>=N||!free[next]||parent[next]!==-2)continue;
         parent[next]=at;queue[tail++]=next;
       }
     }
     const points=[];
     for(let at=best;at>=0;at=parent[at])points.push(grid[at]);
     points.reverse();
     if(see(points.at(-1),target,13))points.push(target);
     if(near(unit,points[0],7))points.shift();
     return points;
   }
   function patrol(guard,dt){
     const lure=cookie&&near(guard,cookie,220)&&(guard.routeGoal===cookie||see(guard,cookie))?cookie:null;
     const investigate=lure||(guard.listen>t?guard.investigate:null),goal=investigate||guard.visits[guard.next];
     if(!investigate&&guard.linger>t){guard.angle=guard.look+Math.sin((guard.linger-t)*6.5)*.59;return;}
     if(guard.routeGoal!==goal||guard.routeVersion!==navVersion){
       guard.routeGoal=goal;guard.routeVersion=navVersion;guard.route=pathTo(guard,goal);guard.way=0;
     }
     const path=guard.route;
     while(guard.way<path.length&&near(guard,path[guard.way],4))guard.way++;
     if(guard.way>=path.length){
       if(!investigate){
         guard.look=guard.angle;guard.linger=t+.4+random()*.55;guard.next=(guard.next+1)%guard.visits.length;guard.routeGoal=null;
       }else guard.angle+=dt*.88;
       return;
     }
     const point=path[guard.way],a=heading(guard,point),speed=(guard.kind==='Dog'?79:guard.kind==='Kid'?67:57)+6*(level-1)+8*Math.sqrt(stage-1);
     guard.angle+=wrap(a-guard.angle)*Math.min(1,dt*9);
     const step=Math.min(speed*dt,Math.hypot(point.x-guard.x,point.y-guard.y));
     slide(guard,Math.cos(a)*step,Math.sin(a)*step,10);
   }
   function danger(value){
     alarm=Math.max(0,alarm+value);const newLevel=Math.min(5,1+Math.floor(alarm));
     if(newLevel>level){
       level=newLevel;
       const seal=gates.filter(d=>!d.locked&&!inside(p,d.a,19)&&!guards.some(g=>inside(g,d.a,13)));
       if(level<5&&seal.length){seal[(stage+level)%seal.length].locked=true;rebuild();}
       cue('status_apply');notice(level===5?'LOCKDOWN':'Danger '+level+' · gate locked','#ffc4b6');
     }
     if(level>=5&&!ending){for(const d of gates)d.locked=true;rebuild();ending='House lockdown';cue('defeat');}
   }
   function interact(){
     if(t<cds.interact)return;
     cds.interact=t+.22;
     const target=trees.find(v=>!v.past&&near(p,v,47)&&see(p,v));
     if(target){
       target.past=true;collected++;candy+=5;cue('card_equip');
       notice(collected===trees.length?'All gifts delivered · Find the EXIT':'+5 Candy Canes · '+collected+'/'+trees.length);
       return;
     }
     const door=gates.find(d=>d.locked&&near(p,center(d),41));
     if(door){
       door.locked=false;if(keyCount)keyCount--;else danger(.19);
       rebuild();cue('ui_click');notice('Gate unlocked');return;
     }
     if(near(p,chimney,42)){
       if(collected!==trees.length){notice('Deliver every gift first');return;}
       const earned=22+(has('charity')?Math.floor((22+trees.length*5)*.25):0);
       candy+=earned;clears++;cue('victory');notice('Escape bonus · +'+earned+' Candy Canes');habit=t+2.7;return;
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
     const dark=layout.shadows.some(a=>inside(p,a)),inCloak=t<cloak,soft=sneak||input.held.has('ShiftLeft')||input.held.has('ShiftRight')||inCloak;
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
       patrol(guard,dt);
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
     for(const [label,x,y,w,h] of layout.cells){
       ctx.fillStyle=layout.rooms.get(label).color;ctx.fillRect(x,y,w,h);
       ctx.strokeStyle='#dab88028';ctx.lineWidth=1;
       for(let yy=y+13;yy<y+h;yy+=16){ctx.beginPath();ctx.moveTo(x,yy);ctx.lineTo(x+w,yy);ctx.stroke();}
     }
     for(const [x,y,w,h] of layout.shadows)rounded(ctx,x,y,w,h,6,'#172c4bcf','#6588b380');
     for(const [x,y,w,h] of layout.cover){rounded(ctx,x,y+4,w,h,6,'#121923b8');rounded(ctx,x,y,w,h,6,'#9a7262','#c9a38b');rounded(ctx,x+6,y+5,w-12,h-10,4,'#6d5354');}
     for(const [x,y,w,h] of layout.walls){ctx.fillStyle='#272330';ctx.fillRect(x,y,w,h);ctx.strokeStyle='#af84795a';ctx.strokeRect(x+.5,y+.5,w-1,h-1);}
     for(const d of gates){
       ctx.fillStyle=d.locked?'#7f4347':'#e6b87e6e';ctx.fillRect(d.x,d.y,d.w,d.h);
       if(d.locked){const c=center(d);text(ctx,'◆',c.x,c.y,12,'#ffdb86','center');}
     }
     const exit=collected===trees.length;
     rounded(ctx,chimney.x-27,chimney.y-16,54,31,5,'#371f25',exit?'#ffe394':'#ffa886');rounded(ctx,chimney.x-20,chimney.y-9,40,23,3,'#fa915a');
     text(ctx,'CHIMNEY',chimney.x,chimney.y+26,12,'#ffe6ae','center');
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
           const angle=a-.43+j*.86/12,dx=Math.cos(angle),dy=Math.sin(angle),d=rayLength(g.x,g.y,dx,dy,r,solids);
           ctx.lineTo(g.x+dx*d,g.y+dy*d);
         }
         ctx.closePath();fillCone(ctx,g,r);ctx.restore();
       }
       const sleepy=g.wake>level||g.asleep>t;
       circle(ctx,g.x,g.y,g.kind==='Dog'?10:13,g.dead?'#322b38':sleepy?'#7a718e':g.kind==='Dog'?'#ba764e':g.kind==='Kid'?'#c8718d':'#d28f73','#f3b79580');
       if(g.dead||sleepy)text(ctx,g.dead?'×':'Zzz',g.x,g.y-20,12,'#c7d9fe','center');
       else {const nx=g.x+Math.cos(g.angle)*9,ny=g.y+Math.sin(g.angle)*9;circle(ctx,nx,ny,3,'#fff4df');}
     }
     if(exit&&!habit)guideArrow(ctx,chimney.x,chimney.y,'EXIT · SPACE / ACTION',t,reduce);
     if(layout.shadows.some(a=>inside(p,a))||t<cloak)ctx.globalAlpha=.65;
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
   return {update,draw,hud:()=>({primary:layout.name,secondary:'House '+stage+' · Danger '+level+' / 5',goal:collected===trees.length?'Return to the chimney':collected+'/'+trees.length+' gifts',value:candy,
     controls:{cookie:Math.max(0,cds.cookie-t),bell:Math.max(0,cds.bell-t),cloak:Math.max(0,cds.cloak-t),sneak:sneak?'ON':'',takedown:take?1:false},announce:habit?'Delivery complete. Next house shortly.':ending||(collected===trees.length?'Return to the glowing chimney and press Space / Action.':'')}),
     get done(){return ending;},result:()=>({candy,clears,completed:clears>0,reason:ending||'Returned to the lodge'})};
 }
 G.register('silent-night',create);
})(window);
