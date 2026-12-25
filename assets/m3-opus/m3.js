/* Material 3 core: the general JS, loaded in the <head> of every page.
   window.M3 holds theme and direction state, dynamic color, shapes and small helpers.
   Declarative hooks:
     popovertarget="id"         opens a .menu[popover], placed next to the button and keyboard navigable
     data-open="id"             opens a <dialog>; data-close closes it
     aria-pressed on a <button> makes it a toggle
     data-set="theme|dir"       switches light/dark or LTR/RTL
     <img data-photo="0">       demo photography */
(()=>{
'use strict';
const root=document.documentElement,PI=Math.PI,TAU=PI*2;
const $=(s,c=document)=>c.querySelector(s),$$=(s,c=document)=>[...c.querySelectorAll(s)];
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const rtl=e=>getComputedStyle(e||root).direction==='rtl';

/* ---------- Dynamic color: HCT (CAM16 hue and chroma, L* tone) ---------- */
const toY=l=>{const f=(l+16)/116;return 100*(f**3>216/24389?f**3:(116*f-16)*27/24389)};
const toL=y=>(y/=100)>216/24389?116*Math.cbrt(y)-16:y*24389/27;
const lin=c=>100*((c/=255)<=.040449936?c/12.92:((c+.055)/1.055)**2.4);
const gam=c=>clamp(Math.round(255*((c/=100)<=.0031308?12.92*c:1.055*c**(1/2.4)-.055)),0,255);
const mul=(m,v)=>m.map(r=>r[0]*v[0]+r[1]*v[1]+r[2]*v[2]);
const CAT=[[.401288,.650173,-.051461],[-.250268,1.204414,.045854],[-.002079,.048952,.953127]],
  ICAT=[[1.86206786,-1.01125463,.14918677],[.38752654,.62144744,-.00897398],[-.0158415,-.03412294,1.04996444]],
  SRGB=[[.41233895,.35762064,.18051042],[.2126,.7152,.0722],[.01932141,.11916382,.95034478]],
  ISRGB=[[3.2413775,-1.5376652,-.4988537],[-.9691453,1.8758853,.0415659],[.0556209,-.2039552,1.0571799]];
const n=toY(50)/100,la=200/PI*n,k4=(1/(5*la+1))**4,fl=k4*la+.1*(1-k4)**2*Math.cbrt(5*la),
  deg=1-Math.exp((-la-42)/92)/3.6,nbb=.725/n**.2,cz=.69*(1.48+Math.sqrt(n)),tn=(1.64-.29**n)**.73,
  W=mul(CAT,[95.047,100,108.883]),D=W.map(w=>deg*100/w+1-deg);
const adapt=(v,i)=>{const f=(fl*Math.abs(v*D[i])/100)**.42;return Math.sign(v)*400*f/(f+27.13)};
const WA=W.map(adapt),aw=(2*WA[0]+WA[1]+.05*WA[2])*nbb;
/* hex → {h, c, t} */
const hct=hex=>{
  const xyz=mul(SRGB,hex.match(/[\da-f]{2}/gi).map(x=>lin(parseInt(x,16)))),[r,g,b]=mul(CAT,xyz).map(adapt);
  const a=(11*r-12*g+b)/11,bb=(r+g-2*b)/9,h=(Math.atan2(bb,a)*180/PI+360)%360,j=100*((40*r+20*g+b)/20*nbb/aw)**cz;
  const e=.25*(Math.cos((h<20.14?h+360:h)*PI/180+2)+3.8),t=5e4/13*e*nbb*Math.hypot(a,bb)/((20*r+20*g+21*b)/20+.305);
  return{h,c:t**.9*tn*Math.sqrt(j/100),t:toL(xyz[1])};
};
/* hue, chroma, tone → hex, reducing chroma until the color fits sRGB */
const tone=(h,c,t)=>{
  if(t<=0)return'#000000';if(t>=100)return'#ffffff';
  const r=h*PI/180,co=Math.cos(r),si=Math.sin(r),p1=.25*(Math.cos(r+2)+3.8)*5e4/13*nbb,Y=toY(t);
  const at=(c,j)=>{
    const q=(c&&j?c/Math.sqrt(j/100)/tn:0)**(1/.9),p2=aw*(j/100)**(1/cz)/nbb,g=23*(p2+.305)*q/(23*p1+11*q*co+108*q*si),a=g*co,b=g*si;
    return mul(ICAT,[460*p2+451*a+288*b,460*p2-891*a-261*b,460*p2-220*a-6300*b].map((v,i)=>{v/=1403;const s=Math.abs(v);return Math.sign(v)*100/fl*Math.max(0,27.13*s/(400-s))**(1/.42)/D[i]}));
  };
  const solve=c=>{let lo=0,hi=100,x;for(let i=0;i<24;i++){const j=(lo+hi)/2;x=at(c,j);x[1]<Y?lo=j:hi=j}const rgb=mul(ISRGB,x);return rgb.every(v=>v>-.4&&v<100.4)&&rgb};
  let rgb=solve(c),lo=0,hi=c;
  if(!rgb)for(let i=0;i<12;i++){const m=(lo+hi)/2,s=solve(m);if(s){rgb=s;lo=m}else hi=m}
  return'#'+(rgb||[Y,Y,Y]).map(v=>gam(v).toString(16).padStart(2,'0')).join('');
};
/* Tonal-spot scheme from one source color */
const NEUTRAL='surface n 98 6|surface-dim n 87 6|surface-bright n 98 24|surface-container-lowest n 100 4|surface-container-low n 96 10|surface-container n 94 12|surface-container-high n 92 17|surface-container-highest n 90 22|on-surface n 10 90|surface-variant v 90 30|on-surface-variant v 30 80|outline v 50 60|outline-variant v 80 30|inverse-surface n 20 90|inverse-on-surface n 95 20|inverse-primary primary 80 40';
const palettes=seed=>{const{h}=hct(seed);return{primary:[h,36],secondary:[h,16],tertiary:[(h+60)%360,24],error:[25,84],n:[h,6],v:[h,8]}};
const scheme=seed=>{
  const P=palettes(seed),o={},set=(k,p,l,d)=>{o[k]=l===d?tone(...P[p],l):`light-dark(${tone(...P[p],l)},${tone(...P[p],d)})`};
  for(const k of['primary','secondary','tertiary','error']){
    set(k,k,40,80);set('on-'+k,k,100,20);set(k+'-container',k,90,30);set(`on-${k}-container`,k,30,90);
    if(k!=='error'){set(k+'-fixed',k,90,90);set(k+'-fixed-dim',k,80,80);set(`on-${k}-fixed`,k,10,10);set(`on-${k}-fixed-variant`,k,30,30)}
  }
  for(const r of NEUTRAL.split('|')){const[k,p,l,d]=r.split(' ');set(k,p,+l,+d)}
  return o;
};

/* ---------- Theme and direction state: URL parameters, then storage, then the OS ---------- */
const q=new URLSearchParams(location.search);let saved={};try{saved=JSON.parse(localStorage.m3||'{}')}catch{}
const state={dir:'ltr',theme:matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light',seed:'',...saved};
for(const k in state)if(q.has(k))state[k]=q.get(k);
let seedNow='',seedKeys=[];
const apply=(o={},up)=>{
  Object.assign(state,o);root.dir=state.dir;root.dataset.theme=state.theme;
  if(seedNow!==state.seed){
    seedNow=state.seed;seedKeys.forEach(k=>root.style.removeProperty(k));seedKeys=[];
    if(seedNow)for(const[k,v]of Object.entries(scheme(seedNow))){const p='--md-sys-color-'+k;seedKeys.push(p);root.style.setProperty(p,v)}
  }
  try{localStorage.m3=JSON.stringify(state)}catch{}
  dispatchEvent(new CustomEvent('m3change',{detail:state}));
  if(up&&parent!==self)parent.postMessage({m3:state},'*');
};
addEventListener('message',e=>{if(e.data?.m3)apply(e.data.m3)});
if(q.has('thumb'))root.classList.add('thumb');

/* ---------- Shapes as polar functions, so any two can morph ---------- */
const ngon=(n,p,o=0)=>a=>{let s=0;for(let k=0;k<n;k++)s+=Math.max(0,Math.cos(a-o-k*TAU/n))**p;return s**(-1/p)};
const lobe=(n,d,o=0)=>a=>1-d+d*Math.cos(n*(a-o));
const petal=(n,d,p,o=0)=>a=>1-d+d*Math.abs(Math.cos(n/2*(a-o)))**p;
const oval=(w,h,p,o=0)=>a=>(Math.abs(Math.cos(a-o)/w)**p+Math.abs(Math.sin(a-o)/h)**p)**(-1/p);
const spike=(n,d)=>a=>{const x=(n*(a+PI/2)/TAU%1+1)%1;return 1-d+d*Math.abs(x*2-1)**1.4};
const square=ngon(4,10),shapes={circle:()=>1,square,arch:a=>Math.sin(a)>0?square(a):1,oval:oval(1,.64,2,-PI/4),pill:oval(1,.6,5,-PI/4),triangle:ngon(3,9,PI/2),diamond:ngon(4,8,PI/4),pentagon:ngon(5,12,PI/2),gem:ngon(6,14,PI/2),sunny:lobe(8,.1),'very-sunny':lobe(8,.17),cookie4:lobe(4,.12,PI/4),cookie6:lobe(6,.09),cookie7:lobe(7,.08,-PI/2),cookie9:lobe(9,.065,-PI/2),cookie12:lobe(12,.05),clover4:petal(4,.36,.7,PI/4),clover8:petal(8,.22,.7),burst:spike(12,.26),'soft-burst':lobe(10,.12),boom:spike(15,.45),flower:petal(8,.3,1),puffy:petal(12,.14,.6)};
const path=(f,s=100,n=180)=>{
  if(typeof f==='string')f=shapes[f];const p=[];let m=0;
  for(let i=0;i<n;i++){const a=i/n*TAU,r=f(a),x=r*Math.cos(a),y=r*Math.sin(a);p.push([x,y]);m=Math.max(m,Math.abs(x),Math.abs(y))}
  return'M'+p.map(([x,y])=>(x*s/2/m+s/2).toFixed(2)+' '+(y*s/2/m+s/2).toFixed(2)).join('L')+'Z';
};
const mix=(f,g,t)=>a=>f(a)+(g(a)-f(a))*t;
/* Spring-morph an SVG <path> (100×100 box) to a named shape */
const morph=(el,to,ms=600)=>{
  const f=shapes[el.dataset.shape||to],g=shapes[to],t0=performance.now();el.dataset.shape=to;
  const tick=now=>{const t=clamp((now-t0)/ms,0,1);el.setAttribute('d',path(mix(f,g,t===1?1:1-Math.exp(-6*t)*Math.cos(8*t))));if(t<1&&el.dataset.shape===to)requestAnimationFrame(tick)};
  requestAnimationFrame(tick);
};

/* ---------- Demo photos (Pexels) and icon semantics ---------- */
const PHOTOS=[37736013,17615500,37588674,35689423,10663074,9029422,8710595],PEOPLE=[7665704,1644907,15047385,32245290];
const photo=(i,w=1200,h=627)=>{const id=String(i)[0]==='p'?PEOPLE[i.slice(1)]:PHOTOS[i];return`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=${h}&w=${w}`};
const dress=e=>{if(e.nodeType!==1)return;for(const i of[e,...e.querySelectorAll('.icon,img[data-photo]')]){if(i.matches('.icon'))i.setAttribute('aria-hidden','true');else if(i.matches('img[data-photo]')&&!i.src){const d=i.dataset;i.src=d.photo[0]==='p'?photo(d.photo,160,160):photo(d.photo)}}};
new MutationObserver(l=>l.forEach(r=>r.addedNodes.forEach(dress))).observe(root,{childList:true,subtree:true});

/* ---------- Ripple ---------- */
const HOST='.btn,.icon-btn,.fab,.chip,.item,.tab,.state';
addEventListener('pointerdown',e=>{
  const h=e.button?null:e.target.closest?.(HOST);if(!h||h.matches(':disabled,[aria-disabled=true]')||e.target.closest('[data-no-ripple]'))return;
  const r=h.getBoundingClientRect(),d=Math.max(r.width,r.height)*.2,box=document.createElement('span'),dot=document.createElement('span');
  box.className='ripple';dot.style.width=dot.style.height=d+'px';box.append(dot);h.append(box);
  dot.animate([{transform:`translate(${e.clientX-r.left-d/2}px,${e.clientY-r.top-d/2}px)`},{transform:`translate(${(r.width-d)/2}px,${(r.height-d)/2}px) scale(${(Math.hypot(r.width,r.height)+10)/d})`}],{duration:450,easing:'cubic-bezier(.2,0,0,1)',fill:'forwards'});
  const t0=performance.now(),up=()=>{['pointerup','pointercancel','dragend'].forEach(t=>removeEventListener(t,up));setTimeout(()=>box.animate({opacity:0},{duration:375,fill:'forwards'}).onfinish=()=>box.remove(),Math.max(0,225-performance.now()+t0))};
  ['pointerup','pointercancel','dragend'].forEach(t=>addEventListener(t,up));
});

/* ---------- Popover menus ---------- */
const place=(el,a,o={})=>{
  const closed=!el.matches(':popover-open');if(closed)el.style.display='block';
  /* Inside a text field, anchor to the 56px container and leave out the supporting text */
  const f=a.closest('.field'),s=f&&$(':scope>small',f),b=(f||a).getBoundingClientRect(),r=s?new DOMRect(b.x,b.y,b.width,b.height-s.offsetHeight):b,{align=el.dataset.align||'start',gap=4}=o;
  if('match'in el.dataset){el.style.width=r.width+'px';el.style.maxWidth='none'}
  const w=el.offsetWidth,h=el.offsetHeight,end=(align==='end')!==rtl(a),x=align==='center'?r.left+(r.width-w)/2:end?r.right-w:r.left,up=r.bottom+gap+h>innerHeight-8&&r.top-gap-h>8;
  el.style.left=clamp(x,8,Math.max(8,innerWidth-w-8))+'px';el.style.top=(up?r.top-gap-h:Math.min(r.bottom+gap,Math.max(8,innerHeight-h-8)))+'px';el.style.transformOrigin=up?'bottom':'top';
  if(closed)el.style.display='';
};
let invoker;
addEventListener('click',e=>{invoker=e.target.closest?.('[popovertarget]')||invoker},true);
document.addEventListener('beforetoggle',e=>{
  const el=e.target;if(e.newState!=='open'||!el.popover||'free'in el.dataset)return;
  const a=invoker?.getAttribute('popovertarget')===el.id?invoker:$(`[popovertarget="${el.id}"]`);if(a)place(el,a);
},true);
document.addEventListener('toggle',e=>{
  const el=e.target,open=e.newState==='open';if(!el.popover)return;
  $$(`[popovertarget="${el.id}"]`).forEach(b=>b.setAttribute('aria-expanded',open));
  if(open&&el.matches('.menu')&&!('free'in el.dataset))($('[aria-selected=true],[aria-checked=true]',el)||$('.item',el))?.focus();
},true);
document.addEventListener('keydown',e=>{
  const m=e.target.closest?.('.menu');if(!m||e.target.matches('input'))return;
  const it=$$('.item:not(:disabled,[aria-disabled=true])',m).filter(i=>i.closest('.menu')===m),i=it.indexOf(document.activeElement);
  let to={ArrowDown:i+1,ArrowUp:i<0?-1:i-1,Home:0,End:-1}[e.key];
  if(to==null&&/^\S$/.test(e.key)&&!e.ctrlKey&&!e.metaKey){const k=[...it.slice(i+1),...it.slice(0,i+1)].find(x=>($('span',x)||x).textContent.trim().toLowerCase().startsWith(e.key.toLowerCase()));if(k)to=it.indexOf(k)}
  if(to!=null&&it.length){e.preventDefault();it[(to+it.length)%it.length].focus()}
});

/* ---------- Click delegation: menus, dialogs, toggles, theme ---------- */
addEventListener('click',e=>{
  const t=e.target;if(!t.closest)return;
  const it=t.closest('.menu[popover] .item');
  if(it&&!('keep'in it.dataset)&&!it.hasAttribute('popovertarget'))for(let m=it.closest('.menu[popover]');m;m=m.parentElement.closest('.menu[popover]'))m.matches(':popover-open')&&m.hidePopover();
  const o=t.closest('[data-open]');if(o)document.getElementById(o.dataset.open).showModal();
  const c=t.closest('[data-close]');if(c)c.closest('dialog')?.close(c.dataset.close);
  if(t.matches('dialog:modal')&&!('static'in t.dataset)){const r=t.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)t.close()}
  const p=t.closest('button[aria-pressed]:not([data-manual])');if(p)p.setAttribute('aria-pressed',p.getAttribute('aria-pressed')!=='true');
  const s=t.closest('[data-set]')?.dataset.set;if(s)apply({[s]:s==='dir'?(state.dir==='rtl'?'ltr':'rtl'):(state.theme==='dark'?'light':'dark')});
});

/* ---------- Helpers ---------- */
/* fn('start'|'move'|'end', event, {x, y} of the pointerdown) */
const drag=(el,fn)=>el.addEventListener('pointerdown',e=>{
  if(e.button)return;const s={x:e.clientX,y:e.clientY};if(fn('start',e,s)===false)return;
  el.setPointerCapture(e.pointerId);const mv=e=>fn('move',e,s),end=e=>{el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',end);el.removeEventListener('pointercancel',end);fn('end',e,s)};
  el.addEventListener('pointermove',mv);el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
});
let live;
const say=t=>{if(!live){live=document.createElement('div');live.className='sr';live.setAttribute('role','status');document.body.append(live)}live.textContent='';setTimeout(()=>{live.textContent=t},50)};
const copy=async t=>{try{await navigator.clipboard.writeText(t)}catch{const a=document.createElement('textarea');a.value=t;a.className='sr';document.body.append(a);a.select();document.execCommand('copy');a.remove()}say('Copied')};
/* Resolved value of a color token, for canvas and SVG */
const css=(name,el=root)=>{const s=document.createElement('i');s.style.color=`var(--${name})`;(el===root?document.body:el).append(s);const c=getComputedStyle(s).color;s.remove();return c};

window.M3={$,$$,clamp,rtl,hct,tone,palettes,scheme,state,apply,shapes,path,mix,morph,photo,place,drag,say,copy,css};
apply();

/* Opened on its own, a component page gets a small toolbar */
addEventListener('DOMContentLoaded',()=>{
  if(q.has('embed')||document.body.hasAttribute('data-shell'))return;
  const b=document.createElement('nav');b.className='m3-bar';b.setAttribute('aria-label','Page');
  b.innerHTML='<a class="icon-btn" href="../index.html" aria-label="All components"><i class="icon">apps</i></a><button class="icon-btn" data-set="theme" aria-label="Switch between light and dark"><i class="icon">contrast</i></button><button class="icon-btn" data-set="dir" aria-label="Switch between left-to-right and right-to-left"><i class="icon">format_textdirection_r_to_l</i></button>';
  document.body.append(b);
});
})();
