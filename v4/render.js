/* render.js: vykreslenie počasia */
let LAST=null,SELDAY=1;
const pad=n=>String(n).padStart(2,'0');
const hhmm=ms=>{const d=new Date(ms);return pad(d.getHours())+':'+pad(d.getMinutes())};
const windTxt=(w,d)=>w==null?'–':`${f(w,0)} km/h${d==null?'':' '+dirName(d)}`;
const PARTS=[['Noc',0,6],['Ráno',6,12],['Popoludnie',12,18],['Večer',18,24]];

function dayLabel(d){
  const t=new Date();
  if(d.toDateString()===t.toDateString())return 'Dnes';
  if(new Date(t.getTime()+86400000).toDateString()===d.toDateString())return 'Zajtra';
  return DAYS[d.getDay()];
}
function groupDays(series){
  const m=new Map();
  for(const h of series){
    const d=new Date(h.ms),k=d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();
    if(!m.has(k))m.set(k,[]);
    m.get(k).push(h);
  }
  const out=[];
  for(const hrs of m.values()){
    if(out.length>0&&hrs.length<8)continue;
    if(out.length>=7)break;
    out.push({date:new Date(hrs[0].ms),hrs});
  }
  return out;
}
function partsHTML(hrs){
  let h='';
  for(const [name,a,b] of PARTS){
    const ph=hrs.filter(x=>{const H=new Date(x.ms).getHours();return H>=a&&H<b});
    if(!ph.length)continue;
    const [e,tx]=condDay(ph);
    const T=ph.map(x=>x.t),sp=ph.reduce((s,x)=>s+(x.p||0),0);
    const pops=ph.map(x=>x.pop).filter(x=>x!=null);
    const ws=ph.map(x=>x.w).filter(x=>x!=null);
    h+=`<div><b>${name}</b><span class="e">${e}</span><b>${f(mean(T),0)}°</b><span class="mut">${f(Math.min(...T),0)}° až ${f(Math.max(...T),0)}°</span><span class="mut">${tx}</span><span class="mut">${sp>=0.1?f(sp)+' mm':'bez zrážok'}${pops.length?' · '+f(Math.max(...pops),0)+' %':''}</span><span class="mut">vietor ${f(mean(ws),0)} km/h</span></div>`;
  }
  return h;
}
function drawDetail(){
  const el=$('detail');
  if(!el||!LAST)return;
  const D=LAST.days,day=D[Math.min(SELDAY,D.length-1)];
  const chips=D.map((x,i)=>`<span class="chip${x===day?' on':''}" data-day="${i}">${dayLabel(x.date)}</span>`).join('');
  const sun=SUN.find(([a])=>new Date(a).toDateString()===day.date.toDateString());
  const sunTxt=sun?` · 🌅 ${hhmm(sun[0])} · 🌇 ${hhmm(sun[1])}`:'';
  let rows='';
  for(const h of day.hrs){
    const [e]=cond(h.t,h.p,h.s,h.c,isDay(h.ms));
    rows+=`<tr><td>${pad(new Date(h.ms).getHours())}:00</td><td class="e">${e}</td><td><b>${f(h.t,0)}°</b></td><td>${h.p>=0.05?f(h.p):'–'}</td><td>${h.pop==null?'–':f(h.pop,0)}</td><td>${windTxt(h.w,h.d)}</td></tr>`;
  }
  el.innerHTML=`<h1>Detail dňa</h1><div class="chips" style="margin:0 0 .6em">${chips}</div>
  <div class="mut">${DAYS[day.date.getDay()]} ${day.date.getDate()}.${day.date.getMonth()+1}.${sunTxt}</div>
  <div class="parts">${partsHTML(day.hrs)}</div>
  <table class="ht"><tr><th>Čas</th><th></th><th>°C</th><th>mm</th><th>%</th><th>Vietor</th></tr>${rows}</table>`;
}

function render(srcs,series,failed){
  const now=series[0];
  const [ic,txt]=cond(now.t,now.p,now.s,now.c,isDay(now.ms));
  const fav=store.get('favs',[]).some(x=>cur&&Math.abs(x.lat-cur.lat)<0.01&&Math.abs(x.lon-cur.lon)<0.01);

  let rows='';
  for(const k of Object.keys(srcs)){
    const i=idx(srcs[k],now.ms);
    const g=v=>i<0?null:srcs[k][v][i];
    rows+=`<tr><td>${NAMES[k]}</td><td>${f(g('temperature_2m'))}°</td><td>${f(g('precipitation'))}</td><td>${f(g('wind_speed_10m'),0)}</td></tr>`;
  }
  let strip='';
  series.slice(0,25).forEach((h,i)=>{
    const [e]=cond(h.t,h.p,h.s,h.c,isDay(h.ms));
    const pr=h.pop!=null&&h.pop>=10?`${f(h.pop,0)} %`:(h.p>=0.1?`${f(h.p)} mm`:'');
    strip+=`<div>${i?new Date(h.ms).getHours()+':00':'Teraz'}<span class="e">${e}</span><b>${f(h.t,0)}°</b><span class="mut">${pr}</span></div>`;
  });

  const days=groupDays(series);
  LAST={days};
  if(SELDAY>=days.length)SELDAY=days.length-1;
  let dl='';
  days.forEach((d,i)=>{
    const hrs=d.hrs;
    const [e,tx]=condDay(hrs,true);
    const T=hrs.map(h=>h.t),sumP=hrs.reduce((a,h)=>a+(h.p||0),0),sumS=hrs.reduce((a,h)=>a+(h.s||0),0);
    const pops=hrs.map(h=>h.pop).filter(x=>x!=null);
    const popTxt=pops.length?`${f(Math.max(...pops),0)} %`:'';
    const precip=sumP>=0.1?`${f(sumP)} mm${sumS>=0.1?` · ❄ ${f(sumS)} cm`:''}`:'';
    const extra=[precip,popTxt].filter(Boolean).join(' · ');
    dl+=`<div class="day" data-day="${i}"><b>${dayLabel(d.date)}</b><span class="e">${e}</span><span class="mut">${tx}${extra?' · '+extra:''}</span><span class="r"><b>${f(Math.max(...T),0)}°</b> <span class="mut">${f(Math.min(...T),0)}°</span></span></div>`;
  });

  $('out').innerHTML=`
  <div class="card">
    <div class="head"><div class="mut">${esc(cur.name)}</div><button class="star" id="star" title="Obľúbené">${fav?'★':'☆'}</button></div>
    <div class="now"><div class="ic">${ic}</div><div><div class="big">${f(now.t)}°</div><div>${txt}</div></div></div>
    <div class="mut">Priemer z ${now.n} zdrojov · rozptyl ${f(now.tmin)}° až ${f(now.tmax)}°</div>
    <div class="grid">
      <div><b>${windTxt(now.w,now.d)}</b><span class="mut">vietor</span></div>
      <div><b>${f(now.c,0)} %</b><span class="mut">oblačnosť</span></div>
      <div><b>${f(now.p)} mm</b><span class="mut">zrážky/h</span></div>
      <div><b>${now.pop==null?'–':f(now.pop,0)+' %'}</b><span class="mut">šanca zrážok</span></div>
      <div><b>${now.s==null?'–':f(now.s)+' cm'}</b><span class="mut">sneh/h</span></div>
      <div><b>${isDay(now.ms)?'deň':'noc'}</b><span class="mut">teraz</span></div>
    </div>
  </div>
  <div class="card"><h1>Najbližších 24 hodín</h1><div class="strip">${strip}</div></div>
  <div class="card"><h1>Predpoveď na dni <span class="mut">(ťukni na deň)</span></h1>${dl}</div>
  <div class="card" id="detail"></div>
  <div class="card"><h1>Jednotlivé zdroje (teraz)</h1>
    <table><tr><th>Zdroj</th><th>Teplota</th><th>mm/h</th><th>km/h</th></tr>${rows}</table>
    ${failed.length?`<div class="mut" style="margin-top:.5em">Nepodarilo sa načítať: ${failed.join(', ')} (skontroluj kľúč).</div>`:''}
  </div>
  <div class="mut" style="text-align:center;margin-bottom:1em">Dáta: Open-Meteo, MET Norway${srcs.owm?', OpenWeatherMap':''}${srcs.wapi?', WeatherAPI':''}. Vzdialenejšie dni majú menej zdrojov.</div>`;
  $('star').onclick=toggleFav;
  drawDetail();
}
