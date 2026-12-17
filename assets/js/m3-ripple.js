(()=>{if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;const S='.icon-btn,.loc-pill,.hijri-trigger,.header-timetable-btn,.hc-top,.mini-clock,.bottom-nav-link';
document.addEventListener('pointerdown',e=>{if(e.button||!e.isPrimary)return;const t=e.target.closest&&e.target.closest(S);if(!t||!t.classList.contains('sl')||t.disabled||t.getAttribute('aria-disabled')==='true')return;
const r=t.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,d=Math.hypot(Math.max(x,r.width-x),Math.max(y,r.height-y))*2,k=document.createElement('span');
k.className='md-ink';k.setAttribute('aria-hidden','true');k.style.setProperty('--d',d+'px');k.style.setProperty('--x',x+'px');k.style.setProperty('--y',y+'px');
t.appendChild(k);k.addEventListener('animationend',()=>k.remove(),{once:true})},{passive:true})})();
