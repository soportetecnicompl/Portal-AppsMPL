const L=document.getElementById('lienzo'),M=document.getElementById('marco'),S=[...L.querySelectorAll('section')],$=i=>document.getElementById(i);
let k=-1,t;
// Avance automático. Cada diapositiva dura lo que toma leerla completa: 2,5 palabras por segundo,
// más 6 segundos por captura. Las de video duran lo que el video. En los cierres no avanza.
const LEER=2.5,CAPTURA=6,TRAS_VIDEO=4;
let auto=true,van=0,antes=performance.now();
const video=()=>S[k].querySelector('video'),espera=()=>k===S.length-1||S[k].id==='cierre';
const DURA=S.map(x=>{const c=x.cloneNode(true);c.querySelectorAll('.foot').forEach(f=>f.remove());
 const palabras=[...c.querySelectorAll('*')].flatMap(e=>[...e.childNodes].filter(n=>n.nodeType===3)).map(n=>n.data).join(' ').split(/\s+/).filter(Boolean).length;
 return Math.max(8,Math.round(4+palabras/LEER+CAPTURA*x.querySelectorAll('img.shot').length))});
function pintar(){const fin=espera(),v=video();let total=DURA[k],resta=total-van;
 if(v){total=(v.duration||0)+TRAS_VIDEO;resta=total-(v.ended?v.duration+van:v.currentTime)}
 const s=Math.max(0,Math.ceil(resta));
 $('c').textContent=fin?'Fin del recorrido':v&&!v.duration?'Cargando el video':(auto?'Siguiente en ':'En pausa, faltan ')+(s>59?Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' min':s+' s');
 $('v').style.transform='scaleX('+(fin?1:total?Math.min(1,1-resta/total):0)+')';
 $('p').textContent=auto?'Pausar':'Continuar';$('p').disabled=fin;return resta}
function tocar(){const v=video();if(!v)return;if(!auto){v.pause();return}
 if(v.ended)return;v.muted=true;v.play().catch(e=>{if(e.name==='NotAllowedError'&&v===video())poner(false)})}
function poner(x){auto=x;tocar();pintar()}
setInterval(()=>{const h=performance.now(),d=(h-antes)/1000;antes=h;if(document.hidden)return;
 const v=video();if(auto&&!espera()&&(v?v.ended:[...S[k].querySelectorAll('img')].every(i=>i.complete)))van+=d;
 if(pintar()<=0&&auto&&!espera()){if(document.fullscreenElement===v&&v)document.exitFullscreen();ir(k+1)}},200);
document.querySelectorAll('video').forEach(v=>{
 v.addEventListener('pause',()=>{if(v===video()&&!v.ended&&!v.seeking&&auto&&!document.hidden){auto=false;pintar()}});
 v.addEventListener('play',()=>{if(v===video()){van=0;if(!auto){auto=true;pintar()}}})});
document.addEventListener('visibilitychange',()=>{antes=performance.now();if(!document.hidden)tocar()});
function ajustar(){const w=innerWidth,h=innerHeight-$('barra').offsetHeight,e=Math.min(w/1920,h/1080);
 L.style.transform='scale('+e+')';M.style.width=1920*e+'px';M.style.height=1080*e+'px';M.style.left=(w-1920*e)/2+'px';M.style.top=(h-1080*e)/2+'px'}
function ir(j){j=Math.max(0,Math.min(S.length-1,j));if(j===k)return;
 const v=S[k];clearTimeout(t);S.forEach(x=>{x.classList.remove('on','sale');x.inert=true});L.className='';
 if(v){v.querySelectorAll('video').forEach(x=>x.pause());v.classList.add('sale');L.className=j>k?'adelante':'atras';t=setTimeout(()=>{v.classList.remove('sale')},400)}
 S[j].classList.add('on');S[j].inert=false;k=j;van=0;
 const nv=video();if(nv&&nv.readyState)nv.currentTime=0;tocar();pintar();$('n').textContent=(j+1)+' de '+S.length;$('a').disabled=j===0;$('s').disabled=j===S.length-1;
 history.replaceState(null,'','#'+(j+1))}
$('p').onclick=()=>poner(!auto);$('a').onclick=()=>ir(k-1);$('s').onclick=()=>ir(k+1);
document.querySelector('[data-ir]').onclick=()=>ir(k+1);
$('pc').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
if(!document.documentElement.requestFullscreen)$('pc').hidden=true;
document.addEventListener('fullscreenchange',()=>{$('pc').textContent=document.fullscreenElement?'Salir':'Pantalla completa'});
addEventListener('keydown',e=>{if(e.ctrlKey||e.altKey||e.metaKey)return;const q=e.target.closest('button,video,a');
 if(['ArrowRight','PageDown'].includes(e.key)){e.preventDefault();ir(k+1)}
 else if(e.key===' '&&!q){e.preventDefault();if(!espera())poner(!auto)}
 else if(['ArrowLeft','PageUp'].includes(e.key)){e.preventDefault();ir(k-1)}
 else if(e.key==='Home')ir(0);else if(e.key==='End')ir(S.length-1)});
let x0=null,y0;
M.addEventListener('touchstart',e=>{x0=e.touches.length===1&&!e.target.closest('video')?e.touches[0].clientX:null;y0=e.touches[0].clientY},{passive:true});
M.addEventListener('touchend',e=>{if(x0===null)return;const c=e.changedTouches[0],d=c.clientX-x0;if(Math.abs(d)>50&&Math.abs(d)>Math.abs(c.clientY-y0))ir(k+(d<0?1:-1));x0=null});
addEventListener('resize',ajustar);addEventListener('hashchange',()=>ir((parseInt(location.hash.slice(1))||1)-1));
ajustar();ir((parseInt(location.hash.slice(1))||1)-1);
