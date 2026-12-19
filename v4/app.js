/* app.js: načítanie, poloha, obľúbené, nastavenia, radar */
let cur=null,lastLoad=0;

async function load(lat,lon,label,remember){
  cur={name:label,lat,lon};
  if(remember)store.set('last',cur);
  if(map){map.setView([lat,lon],map.getZoom());marker.setLatLng([lat,lon])}
  $('out').innerHTML='<div class="card mut">Sťahujem dáta…</div>';
  const kO=store.get('owm',''),kW=store.get('wapi','');
  const jobs={om:omData(lat,lon),metno:metno(lat,lon),sun:sunData(lat,lon)};
  if(kO)jobs.owm=owm(lat,lon,kO);
  if(kW)jobs.wapi=wapi(lat,lon,kW);
  const names=Object.keys(jobs);
  const res=await Promise.allSettled(names.map(k=>jobs[k]));
  const srcs={},failed=[];
  res.forEach((r,i)=>{
    const k=names[i];
    if(r.status!=='fulfilled'){if(k==='owm'||k==='wapi')failed.push(NAMES[k]);return}
    if(k==='om')Object.assign(srcs,r.value);
    else if(k==='sun')SUN=r.value;
    else srcs[k]=r.value;
  });
  const start=Math.floor(Date.now()/HOUR)*HOUR,series=[];
  for(let i=0;i<=168;i++){const a=agg(srcs,start+i*HOUR);if(a)series.push(a)}
  if(!series.length||series[0].ms!==start){$('out').innerHTML='<div class="card">Nepodarilo sa načítať dáta. Skontroluj pripojenie.</div>';return}
  lastLoad=Date.now();
  render(srcs,series,failed);
}
async function cityName(lat,lon){
  try{
    const j=await (await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=sk`)).json();
    return j.city||j.locality||null;
  }catch(e){return null}
}
function useLocation(){
  $('out').innerHTML='<div class="card mut">Zisťujem polohu…</div>';
  if(!navigator.geolocation){fallback();return}
  navigator.geolocation.getCurrentPosition(async p=>{
    const la=p.coords.latitude,lo=p.coords.longitude;
    const c=await cityName(la,lo);
    load(la,lo,c?`📍 ${c}`:`📍 Moja poloha (${la.toFixed(2)}, ${lo.toFixed(2)})`,false);
  },fallback,{timeout:10000,maximumAge:600000});
}
function fallback(){
  const l=store.get('last',null);
  if(l){load(l.lat,l.lon,l.name,false);return}
  $('out').innerHTML='<div class="card">Polohu sa nepodarilo získať. Povoľ ju v prehliadači alebo zadaj mesto.</div>';
}
async function findCity(){
  const q=$('q').value.trim();if(!q)return;
  try{
    const j=await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=sk`)).json();
    const r=j.results&&j.results[0];
    if(!r){$('out').innerHTML='<div class="card">Mesto sa nenašlo.</div>';return}
    load(r.latitude,r.longitude,`${r.name}${r.country?', '+r.country:''}`,true);
  }catch(e){$('out').innerHTML='<div class="card">Hľadanie zlyhalo.</div>'}
}

/* obľúbené */
function drawFavs(){
  $('favs').innerHTML=store.get('favs',[]).map((x,i)=>`<span class="chip" data-i="${i}">${esc(x.name)} <span class="x" data-x="${i}">✕</span></span>`).join('');
}
function toggleFav(){
  if(!cur)return;
  const fv=store.get('favs',[]);
  const i=fv.findIndex(x=>Math.abs(x.lat-cur.lat)<0.01&&Math.abs(x.lon-cur.lon)<0.01);
  if(i>=0)fv.splice(i,1);else fv.push({name:cur.name.replace('📍 ',''),lat:cur.lat,lon:cur.lon});
  store.set('favs',fv);
  drawFavs();
  $('star').textContent=i>=0?'☆':'★';
}

/* nastavenia */
function applyLook(){
  const fs=store.get('fs',17),th=store.get('theme','auto');
  document.documentElement.style.setProperty('--fs',fs+'px');
  if(th==='auto')document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme',th);
  $('fs').value=String(fs);$('theme').value=th;
}

/* radar (RainViewer, posledné 2 hodiny) */
let map=null,marker=null,radarHost='',radarFrames=[],radarLayers={},radarIdx=0,radarTimer=null,radarCur=null;
function loadLeaflet(){
  return new Promise((ok,err)=>{
    if(window.L)return ok();
    const l=document.createElement('link');
    l.rel='stylesheet';l.href='https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
    document.head.appendChild(l);
    const s=document.createElement('script');
    s.src='https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    s.onload=ok;s.onerror=()=>err(new Error('leaflet'));
    document.head.appendChild(s);
  });
}
function showFrame(i){
  if(!map||!radarFrames.length)return;
  radarIdx=(i+radarFrames.length)%radarFrames.length;
  if(radarCur)map.removeLayer(radarCur);
  if(!radarLayers[radarIdx]){
    radarLayers[radarIdx]=L.tileLayer(`${radarHost}${radarFrames[radarIdx].path}/512/{z}/{x}/{y}/2/1_1.png`,
      {tileSize:512,zoomOffset:-1,maxNativeZoom:8,maxZoom:9,opacity:0.7});
  }
  radarCur=radarLayers[radarIdx];
  radarCur.addTo(map);
  $('rslider').value=radarIdx;
  const mins=Math.round((Date.now()/1000-radarFrames[radarIdx].time)/60);
  $('rtime').textContent=`${hhmm(radarFrames[radarIdx].time*1000)} (pred ${mins} min)`;
}
function radarPlay(){
  if(radarTimer){clearInterval(radarTimer);radarTimer=null;$('rplay').textContent='▶ Prehrať';return}
  $('rplay').textContent='⏸ Zastaviť';
  radarTimer=setInterval(()=>showFrame(radarIdx+1),800);
}
async function openRadar(){
  $('radarbtn').hidden=true;$('radarbox').hidden=false;
  $('radarmsg').textContent='Načítavam radar…';
  try{
    await loadLeaflet();
    const j=await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json();
    radarHost=j.host;radarFrames=(j.radar&&j.radar.past)||[];
    if(!radarFrames.length)throw new Error('no frames');
  }catch(e){$('radarmsg').textContent='Radar sa nepodarilo načítať.';$('radarbtn').hidden=false;return}
  $('radarmsg').textContent='';
  const c=cur||{lat:48.7,lon:19.5};
  map=L.map('map',{minZoom:4,maxZoom:9}).setView([c.lat,c.lon],7);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:9,attribution:'© OpenStreetMap'}).addTo(map);
  marker=L.circleMarker([c.lat,c.lon],{radius:6,color:'#fff',weight:2,fillColor:'#e53935',fillOpacity:1}).addTo(map);
  $('rslider').max=radarFrames.length-1;
  map.invalidateSize();
  showFrame(radarFrames.length-1);
}

/* udalosti */
$('favs').addEventListener('click',e=>{
  const x=e.target.dataset.x;
  if(x!=null){const fv=store.get('favs',[]);fv.splice(+x,1);store.set('favs',fv);drawFavs();return}
  const c=e.target.closest('.chip');
  if(c){const p=store.get('favs',[])[+c.dataset.i];if(p)load(p.lat,p.lon,p.name,true)}
});
document.addEventListener('click',e=>{
  const d=e.target.closest('[data-day]');
  if(!d)return;
  SELDAY=+d.dataset.day;
  drawDetail();
  if(d.classList.contains('day'))$('detail').scrollIntoView({behavior:'smooth'});
});
$('fs').onchange=e=>{store.set('fs',+e.target.value);applyLook()};
$('theme').onchange=e=>{store.set('theme',e.target.value);applyLook()};
$('kowm').value=store.get('owm','');
$('kwapi').value=store.get('wapi','');
$('savekeys').onclick=()=>{
  store.set('owm',$('kowm').value.trim());
  store.set('wapi',$('kwapi').value.trim());
  if(cur)load(cur.lat,cur.lon,cur.name,false);
};
$('loc').onclick=useLocation;
$('find').onclick=findCity;
$('refresh').onclick=()=>{if(cur)load(cur.lat,cur.lon,cur.name,false);else useLocation()};
$('q').addEventListener('keydown',e=>{if(e.key==='Enter')findCity()});
$('radarbtn').onclick=openRadar;
$('rplay').onclick=radarPlay;
$('rprev').onclick=()=>showFrame(radarIdx-1);
$('rnext').onclick=()=>showFrame(radarIdx+1);
$('rslider').oninput=e=>showFrame(+e.target.value);
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&cur&&Date.now()-lastLoad>15*60000)load(cur.lat,cur.lon,cur.name,false);
});
applyLook();drawFavs();useLocation();
