/* Render-only magnitude annotations for the Index. Keep authored passive copy
   readable and preserve exact triggers, duration, and other discrete rules. */
(function(host){
 'use strict';
 const token=/(?:[x×]\s*)?[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*%|[x×])?/g;
 // Explicit annotation indices for the newest skills. c = chance, m = magnitude.
 const metadata=Object.freeze({
  'the-lich':{0:'c',2:'m',3:'c',4:'m',5:'c',6:'m'},
  'rock-xebec':{0:'m',1:'m',4:'m',5:'m',8:'c',10:'m'},
  'gold-roger':{1:'m',3:'m',4:'m',6:'c',7:'m',8:'m'},
  'prime-whitebeard':{0:'c',2:'m',4:'m',6:'m'},
  'charlotte-linlin':{0:'m',1:'m',4:'m',5:'c',8:'m',9:'m'},
  'shiki':{0:'c',1:'m'},
  'figarland-garling':{0:'m',2:'m',3:'m',4:'m'}
 });
 function classification(value,before,after){
  const lead=before.slice(-75),tail=after.slice(0,65);
  // Turn clocks, ordinal thresholds, target counts, levels and hard caps
  // are rules rather than quantities granted by the passive.
  if(/^(?:st|nd|rd|th|t)\b/i.test(tail)||/^(?:\s*[-–]\s*\d+)?\s*(?:own\s+|combat\s+|enemy\s+|player\s+|global\s+)?(?:turns?|rounds?|seconds?|minutes?|waves?|attacks?|hits?|enemies|targets?|times|clones?|projectiles?|rolls?|cards?|HP\b(?!\s*(?:regen|restor)))/i.test(tail)&&!value.includes('%'))return '';
  if(/(?:\b(?:lv|lvl)\.?\s*|\b(?:level|attack|wave|turn|round)\s*#?\s*|\b(?:cap(?:ped)?(?:\s+at)?|at most|up to|maximum(?:\s+of)?|below|above|under|over|less than|more than|at least|reaches?|consumes?|spends?|costs?)\s*[:=]?\s*)$/i.test(lead))return '';
  if(/^\s*%/.test(tail))return ''; // never split a percentage token
  if(value.includes('%')){
   if(/\bthreshold\b/i.test(tail.slice(0,18))||/\b(?:cap|max)\s*:\s*$/i.test(lead))return '';
   return /^\s*(?:chance|odds|probability)\b/i.test(tail)||/chance\s*(?:of|:|is)?\s*$/i.test(lead)?'c':'m';
  }
  if(/^[x×]|[x×]$/i.test(value))return 'm';
  if(/^\s*(?:stacks?|points?|charges?|energy|rage|cand(?:ies|y)|mana|soul|shield|damage|ATK|EXP|coins?)\b/i.test(tail)&&
   /\b(?:grants?|gains?|gaining|earns?|adds?|gives?|deals?|restores?|recovers?|heals?|start(?:s)? with|enter(?:s)? with|begins? with)[^.!?;:]{0,30}$/i.test(lead))return 'm';
  return '';
 }
 function format(raw,kind,factor){
  const value=Number(raw.replace(/[x×,%\s]/gi,''));
  if(!Number.isFinite(value)||value===0||kind==='c'&&Math.abs(value)>=100)return '';
  const scaled=kind==='c'?Math.min(100,value*factor):value*factor;
  const printed=scaled.toLocaleString('en-US',{maximumFractionDigits:4,useGrouping:raw.includes(',')});
  return '('+(/^[x×]/.test(raw)?raw[0]:'')+(raw.includes('+')&&scaled>=0?'+':'')+printed+
   (raw.includes('%')?'%':/[x×]$/i.test(raw)?raw.at(-1):'')+')';
 }
 function annotate(target,text,id,value){
  const P=host.StatPotential,doc=target.ownerDocument;
  if(!value||!P){target.textContent=text;return false;}
  const grade=P.grade('passive',value).label,explicit=metadata[id];
  const f=doc.createDocumentFragment();let offset=0,index=0,matched=false;
  for(const m of text.matchAll(token)){
   const start=m.index,end=start+m[0].length,kind=explicit?explicit[index]:classification(m[0],text.slice(0,start),text.slice(end));index++;
   if(!kind)continue;
   const part=format(m[0],kind,P.factor(value));if(!part)continue;
   f.append(text.slice(offset,end),' ');const scale=doc.createElement('span');
   scale.className='sp-grade gv-scaled-value';scale.dataset.grade=grade;scale.textContent=part;
   scale.title=grade+' · '+P.percent(value)+' Passive Power';f.append(scale);offset=end;matched=true;
  }
  f.append(text.slice(offset));target.replaceChildren(f);return matched;
 }
 host.PassiveScalingView=Object.freeze({annotate});
})(window);
