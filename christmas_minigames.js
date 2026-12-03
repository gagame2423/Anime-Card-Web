/* Winter arcade contract: finite frame work, score-driven uncapped rewards,
   logical canvas coordinates, and shared input/drawing primitives. */
(function (host) {
  'use strict';
  const W=900,H=540,TAU=Math.PI*2,STEP=1/60;
  const clamp=(v,a,b)=>Math.max(a,Math.min(v,b)), distances=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2;
  const near=(a,b,r)=>distances(a,b)<=r*r;
  const heading=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
  const randSeed=seed=>{let n=seed>>>0||1;return()=>{n^=n<<13;n^=n>>>17;n^=n<<5;return(n>>>0)/4294967296;};};
  const definitions=[
    {
      id:'silent-night',title:'Silent Night Delivery',tag:'STEALTH',glyph:'✧',palette:'#ffbd8f',blurb:'Deliver every present and get back up the chimney without waking the house.',
      controls:'WASD / arrows or joystick to move. Hold Shift or toggle Sneak. Use 1–4 or the hotbar. Takedown: 5.',
      tips:'Blue shadows and furniture conceal you. Sprinting leaves tracks and noise. At Danger 5 the house locks down. Interact at a tree, locked gate, or chimney.',
      actions:[['cookie','1','Milk & Cookies'],['bell','2','Sleep Bell'],['cloak','3','Shadow Cloak'],['interact','4','Deliver / Pick Lock'],['sneak','','Sneak'],['takedown','5','Takedown']],
      perks:[['cunning',['Mastermind','Cartoon','AntiHero'],'−25% guard vision range; reveal trees and keys through walls.'],['takedown',['Brutal','Villain'],'One silent takedown from behind per run.'],['ghost',['Unhuman'],'+40% movement in shadow; invisible to dogs.'],['charity',['Hero','Supporter'],'+25% Candy Canes for a successful escape.']]
    }, {
      id:'avalanche-surfer',title:'Avalanche Surfer',tag:'DOWNHILL',glyph:'⮝',palette:'#83e7ff',blurb:'Carve down three endless lanes, dodge the avalanche and grab track pickups.',
      controls:'A/D or arrows to change lanes; W, Up or Space to jump; S or Down to slide. Swipe or use the touch controls.',
      tips:'Jump over logs, boulders and snowbanks. Slide under branches or icicles. Dodge snowballs. Collect the Candy Magnet, Rocket Sled and Frost Shield.',
      actions:[['left','←','Left'],['jump','↑','Jump'],['slide','↓','Slide'],['right','→','Right']],
      perks:[['doubleJump',['Cartoon','AntiHero'],'Double jump while airborne.'],['smash',['Brutal','Titan'],'Smash through one crash per run.'],['magnet',['Supporter','Hero'],'+50% magnet radius and +20% Candy Canes from pickups.'],['boost',['Electric'],'+15% speed and score multiplier scaling.']]
    }, {
      id:'snowball-blitz',title:'Snowball Blitz',tag:'SURVIVAL',glyph:'❄',palette:'#acccff',blurb:'Defend the frozen lake with snowballs. Krampus leads every fifth wave.',
      controls:'WASD / arrows or joystick to move. Aim and hold the mouse on the lake, or toggle Auto Fire (Space).',
      tips:'Circle the ice edge and collect fallen power-ups. Barricades stop enemies, and picked-up Rapid Throw, Triple Shot, and Blast boost your snowballs.',
      actions:[['fire','Space','Auto Fire']],
      perks:[['blast',['Fire','Brutal'],'Snowballs explode for splash damage.'],['pierce',['Electric','Swordsman'],'+40% throw rate and pierce one extra enemy.'],['chill',['Villain','Unhuman'],'Hits slow enemies by 50%.'],['regen',['Water','Holy'],'Recover health and shield between waves.']]
    }, {
      id:'north-pole-rush',title:'North Pole Rush',tag:'WORKSHOP',glyph:'▣',palette:'#ffd286',blurb:'Read sleigh orders, grab toys from the conveyor, wrap, tie and deliver.',
      controls:'WASD / arrows, joystick, or click/tap a station to move. Space or Action interacts. Shift to dash, Q to discard.',
      tips:'Select an order, pick up its toy at the belt, match the paper color, tie the ribbon, then load the sleigh. Action near a goblin kicks it away.',
      actions:[['interact','Space','Action'],['dash','Shift','Dash'],['discard','Q','Discard']],
      perks:[['planned',['Mastermind'],'The correct paper step is done when you collect an ordered toy.'],['knock',['Swordsman','Brutal'],'One dash or touch clears a Grinch Goblin.'],['patience',['Captain','Supporter'],'+30% order time and +20% Candy Cane combo tips.']]
    }, {
      id:'sleigh-drop',title:'Sleigh Drop',tag:'FLIGHT',glyph:'✦',palette:'#c3b9ff',blurb:'Read the wind, avoid hazards and thread gifts into village chimneys.',
      controls:'W/S, Up/Down, or the joystick to change altitude. Space or tap the sky to drop. E for Gift Barrage (Pirates).',
      tips:'Gifts carry momentum. Lead each chimney and adjust for wind. A missed chimney resets your combo. Dodge fireworks and Grinch zeppelins.',
      actions:[['rise','↑','Rise'],['sink','↓','Descend'],['drop','Space','Drop Gift'],['barrage','E','Gift Barrage']],
      perks:[['preview',['Mastermind'],'See the predicted ballistic arc.'],['barrage',['Pirate'],'Drop three spread gifts with Gift Barrage; recharges in 4 seconds.'],['homing',['Hero','Holy'],'Wider chimney targets with a soft magnetic pull.']]
    }
  ];
  const modes=Object.freeze(definitions.map(row=>Object.freeze(row)));
  const registry=new Map();
  function perks(mode, card) {
    if(!card)return [];
    const type=host.ElementSystem.of(card);
    return mode.perks.filter(([,filters])=>filters.some(f=>f===type||host.CategorySystem.has(card,f)));
  }
  function register(id,make) {
    if(!modes.some(m=>m.id===id)||typeof make!=='function'||registry.has(id))throw Error('Invalid winter game registration: '+id);
    registry.set(id,make);
  }
  function create(id, options) {
    const mode=modes.find(m=>m.id===id),make=registry.get(id);
    if(!mode||!make||!options?.card)throw Error('This winter game is not available.');
    const bonuses=new Set(perks(mode,options.card).map(row=>row[0]));
    return make({...options,mode,has:name=>bonuses.has(name),random:randSeed(options.seed),cue:options.cue||(()=>{})});
  }
  function fill(ctx,c){ctx.fillStyle=c;ctx.fill();}
  function rounded(ctx,x,y,w,h,r,c,stroke) {
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(c)fill(ctx,c);if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}
  }
  function circle(ctx,x,y,r,color,stroke) {
    ctx.beginPath();ctx.arc(x,y,Math.max(0,r),0,TAU);if(color)fill(ctx,color);if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}
  }
  function text(ctx, value, x,y, size=14, color='#f4faff', align='left', weight=700) {
    ctx.font=weight+' '+size+'px system-ui, sans-serif';ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(String(value),x,y);
  }
  function gift(c,x,y,size,color='#e9607b',ribbon='#ffe1a1') {
    const s=size/2;c.fillStyle=color;c.fillRect(x-s,y-s*.72,size,1.55*s);
    c.fillStyle=ribbon;c.fillRect(x-s,y-s*.24,size,s*.38);c.fillRect(x-s*.17,y-s*.83,s*.34,1.66*s);
    c.fillRect(x-s*.53,y-s,s*.46,s*.25);c.fillRect(x+s*.08,y-s,s*.46,s*.25);
  }
  function tree(ctx,x,y,size,light=true) {
    ctx.fillStyle='#644541';ctx.fillRect(x-size*.09,y+size*.27,size*.18,size*.3);
    for(let j=2;j>=0;j--){const top=y-size*.63+j*size*.26,w=size*(.27+j*.13);ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x+w,top+size*.63);ctx.lineTo(x-w,top+size*.63);fill(ctx,['#3d9582','#307666','#20544f'][j]);}
    if(light){
      circle(ctx,x,y-size*.65,size*.085,'#fdeb94');
      for(const [dx,dy] of [[-.19,-.02],[.17,.11],[-.32,.29],[.33,.34],[.06,-.26]])circle(ctx,x+dx*size,y+dy*size,Math.max(1,size*.05),dy>0?'#ff8489':'#f8d889');
    }
  }
  function cane(ctx,x,y,size) {
    ctx.save();ctx.translate(x,y);ctx.rotate(.48);ctx.lineCap='round';ctx.lineWidth=Math.max(2,size*.21);
    function path(){ctx.beginPath();ctx.moveTo(0,size*.55);ctx.lineTo(0,-size*.24);ctx.arc(size*.25,-size*.24,size*.25,Math.PI,TAU);}
    path();ctx.strokeStyle='#fff6ee';ctx.stroke();ctx.setLineDash([size*.16,size*.14]);ctx.strokeStyle='#d84b66';ctx.lineCap='butt';ctx.stroke();ctx.restore();
  }
  function portrait(ctx,image,x,y,r,accent) {
    circle(ctx,x,y+3,r+3,'#07122280');circle(ctx,x,y,r+2,accent);
    ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.clip();ctx.fillStyle='#223e56';ctx.fillRect(x-r,y-r,r*2,r*2);
    if(image?.naturalWidth){const size=Math.min(image.naturalWidth,image.naturalHeight),sx=(image.naturalWidth-size)*.5,sy=(image.naturalHeight-size)*.23;ctx.drawImage(image,sx,sy,size,size,x-r,y-r,r*2,r*2);}
    else {circle(ctx,x,y-r*.16,r*.36,'#f8dcc1');rounded(ctx,x-r*.55,y+r*.18,1.1*r,r*.6,r*.23,accent);}
    ctx.restore();
  }
  function follow(p,dx,dy,speed,dt) {
    const mag=Math.hypot(dx,dy);
    if(mag>.001){p.x+=dx/Math.max(1,mag)*speed*dt;p.y+=dy/Math.max(1,mag)*speed*dt;return Math.atan2(dy,dx);}
    return null;
  }
  function aimKeys(input,p) {
    let {x,y}=input;
    if(!x&&!y&&input.goal){const dx=input.goal.x-p.x,dy=input.goal.y-p.y,d=Math.hypot(dx,dy);if(d>5){x=dx/Math.max(12,d);y=dy/Math.max(12,d);}}
    return [x,y];
  }
  function particles(random,count=70) {
    return Array.from({length:count},()=>({x:random()*W,y:random()*H,r:.6+random()*2.2,s:10+random()*36,a:random()*.45+.14}));
  }
  function snowfall(ctx,snow,time,wind=0) {
    for(const p of snow){ctx.globalAlpha=p.a;circle(ctx,((p.x+Math.sin(time*.7+p.y)*14+time*wind)%W+W)%W,(p.y+time*p.s)%H,p.r,'#e6f6ff');}
    ctx.globalAlpha=1;
  }
  function pop(list,x,y,label,color='#fff0bd'){list.push({x,y,label,color,t:1.15});}
  function floaters(ctx,list,dt){
    for(let i=list.length-1;i>=0;i--){const p=list[i];p.t-=dt;if(p.t<=0){list.splice(i,1);continue;}ctx.globalAlpha=Math.min(1,p.t*2);text(ctx,p.label,p.x,p.y-(1.15-p.t)*30,14,p.color,'center');}
    ctx.globalAlpha=1;
  }
  host.ChristmasMinigames=Object.freeze({W,H,STEP,modes,register,create,perks,clamp,near,distances,heading,randSeed,rounded,circle,text,gift,tree,cane,portrait,follow,aimKeys,particles,snowfall,pop,floaters});
})(window);
