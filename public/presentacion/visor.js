const L=document.getElementById('lienzo'),M=document.getElementById('marco'),S=[...L.querySelectorAll('section')],$=i=>document.getElementById(i);
let k=-1,t;
function ajustar(){const w=innerWidth,h=innerHeight-56,e=Math.min(w/1920,h/1080);
 L.style.transform='scale('+e+')';M.style.width=1920*e+'px';M.style.height=1080*e+'px';M.style.left=(w-1920*e)/2+'px';M.style.top=(h-1080*e)/2+'px'}
function ir(j){j=Math.max(0,Math.min(S.length-1,j));if(j===k)return;
 const v=S[k];clearTimeout(t);S.forEach(x=>{x.classList.remove('on','sale');x.inert=true});L.className='';
 if(v){v.querySelectorAll('video').forEach(x=>x.pause());v.classList.add('sale');L.className=j>k?'adelante':'atras';t=setTimeout(()=>{v.classList.remove('sale')},400)}
 S[j].classList.add('on');S[j].inert=false;k=j;$('n').textContent=(j+1)+' de '+S.length;$('a').disabled=j===0;$('s').disabled=j===S.length-1;
 history.replaceState(null,'','#'+(j+1))}
$('a').onclick=()=>ir(k-1);$('s').onclick=()=>ir(k+1);
document.querySelector('[data-ir]').onclick=()=>ir(k+1);
$('pc').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
if(!document.documentElement.requestFullscreen)$('pc').hidden=true;
document.addEventListener('fullscreenchange',()=>{$('pc').textContent=document.fullscreenElement?'Salir':'Pantalla completa'});
addEventListener('keydown',e=>{if(e.ctrlKey||e.altKey||e.metaKey)return;const q=e.target.closest('button,video,a');
 if(['ArrowRight','PageDown'].includes(e.key)||(e.key===' '&&!q)){e.preventDefault();ir(k+1)}
 else if(['ArrowLeft','PageUp'].includes(e.key)){e.preventDefault();ir(k-1)}
 else if(e.key==='Home')ir(0);else if(e.key==='End')ir(S.length-1)});
let x0=null,y0;
M.addEventListener('touchstart',e=>{x0=e.touches.length===1&&!e.target.closest('video')?e.touches[0].clientX:null;y0=e.touches[0].clientY},{passive:true});
M.addEventListener('touchend',e=>{if(x0===null)return;const c=e.changedTouches[0],d=c.clientX-x0;if(Math.abs(d)>50&&Math.abs(d)>Math.abs(c.clientY-y0))ir(k+(d<0?1:-1));x0=null});
addEventListener('resize',ajustar);addEventListener('hashchange',()=>ir((parseInt(location.hash.slice(1))||1)-1));
ajustar();ir((parseInt(location.hash.slice(1))||1)-1);
