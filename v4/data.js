/* data.js: zdroje dát, priemerovanie, ikony */
const $=id=>document.getElementById(id);
const HOUR=3600000;
const store={
  get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const f=(x,n=1)=>x==null?'–':x.toFixed(n).replace('.',',');
const circMean=deg=>{const r=deg.map(d=>d*Math.PI/180);return (Math.atan2(mean(r.map(Math.sin)),mean(r.map(Math.cos)))*180/Math.PI+360)%360};
const dirName=d=>['S','SV','V','JV','J','JZ','Z','SZ'][Math.round(d/45)%8];
const DAYS=['Nedeľa','Pondelok','Utorok','Streda','Štvrtok','Piatok','Sobota'];
const MODELS=['ecmwf_ifs025','gfs_seamless','icon_seamless','meteofrance_seamless'];
const NAMES={ecmwf_ifs025:'ECMWF',gfs_seamless:'GFS (USA)',icon_seamless:'ICON (DWD)',meteofrance_seamless:'Météo-France',metno:'MET Norway',owm:'OpenWeatherMap',wapi:'WeatherAPI'};
const BASE=['temperature_2m','precipitation','wind_speed_10m','wind_direction_10m','cloud_cover'];
const EXTRA=['snowfall','precipitation_probability'];
const ALL=BASE.concat(EXTRA);
let SUN=[];

const newSrc=tol=>{const o={times:[],tol};ALL.forEach(v=>o[v]=[]);return o};

async function omData(lat,lon){
  let j=null;
  for(const vars of [ALL,BASE]){
    try{
      const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${vars.join(',')}&models=${MODELS.join(',')}&timezone=GMT&forecast_days=7`);
      if(r.ok){j=await r.json();break}
    }catch(e){}
  }
  if(!j)throw new Error('om');
  const times=j.hourly.time.map(t=>Date.parse(t+'Z'));
  const src={};
  for(const m of MODELS){
    const o={times,tol:HOUR/2};
    let ok=false;
    for(const v of ALL){
      const a=j.hourly[`${v}_${m}`];
      o[v]=a||[];
      if(v==='temperature_2m'&&a&&a.some(x=>x!=null))ok=true;
    }
    if(ok)src[m]=o;
  }
  return src;
}
async function sunData(lat,lon){
  const j=await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=sunrise,sunset&timezone=GMT&forecast_days=9&past_days=1`)).json();
  return j.daily.time.map((_,i)=>[Date.parse(j.daily.sunrise[i]+'Z'),Date.parse(j.daily.sunset[i]+'Z')]);
}
async function metno(lat,lon){
  const j=await (await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`)).json();
  const o=newSrc(3*HOUR);
  for(const t of j.properties.timeseries){
    const d=t.data.instant.details;
    o.times.push(Date.parse(t.time));
    o.temperature_2m.push(d.air_temperature);
    o.wind_speed_10m.push(d.wind_speed==null?null:d.wind_speed*3.6);
    o.wind_direction_10m.push(d.wind_from_direction);
    o.cloud_cover.push(d.cloud_area_fraction);
    const n1=t.data.next_1_hours?.details?.precipitation_amount;
    const n6=t.data.next_6_hours?.details?.precipitation_amount;
    o.precipitation.push(n1!=null?n1:(n6!=null?n6/6:null));
    o.snowfall.push(null);
    o.precipitation_probability.push(null);
  }
  return o;
}
async function owm(lat,lon,key){
  const j=await (await fetch(`https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&units=metric&appid=${encodeURIComponent(key)}`)).json();
  if(!j.list)throw new Error('owm');
  const o=newSrc(1.5*HOUR);
  for(const x of j.list){
    o.times.push(x.dt*1000);
    o.temperature_2m.push(x.main.temp);
    o.precipitation.push(((x.rain?.['3h']||0)+(x.snow?.['3h']||0))/3);
    o.snowfall.push((x.snow?.['3h']||0)/3);
    o.wind_speed_10m.push(x.wind.speed*3.6);
    o.wind_direction_10m.push(x.wind.deg);
    o.cloud_cover.push(x.clouds.all);
    o.precipitation_probability.push((x.pop||0)*100);
  }
  return o;
}
async function wapi(lat,lon,key){
  const j=await (await fetch(`https://api.weatherapi.com/v1/forecast.json?key=${encodeURIComponent(key)}&q=${lat},${lon}&days=3&aqi=no&alerts=no`)).json();
  if(!j.forecast)throw new Error('wapi');
  const o=newSrc(HOUR/2);
  for(const d of j.forecast.forecastday)for(const h of d.hour){
    o.times.push(h.time_epoch*1000);
    o.temperature_2m.push(h.temp_c);
    o.precipitation.push(h.precip_mm);
    o.snowfall.push(null);
    o.wind_speed_10m.push(h.wind_kph);
    o.wind_direction_10m.push(h.wind_degree);
    o.cloud_cover.push(h.cloud);
    o.precipitation_probability.push(Math.max(h.chance_of_rain||0,h.chance_of_snow||0));
  }
  return o;
}

function idx(src,ms){
  let bi=-1,bd=Infinity;
  for(let i=0;i<src.times.length;i++){const d=Math.abs(src.times[i]-ms);if(d<bd){bd=d;bi=i}}
  return bd<=src.tol?bi:-1;
}
function agg(srcs,ms){
  const ids=Object.values(srcs).map(s=>[s,idx(s,ms)]).filter(x=>x[1]>=0);
  const g=v=>ids.map(([s,i])=>s[v][i]).filter(x=>x!=null);
  const T=g('temperature_2m');
  if(!T.length)return null;
  const W=g('wind_direction_10m');
  return {ms,t:mean(T),tmin:Math.min(...T),tmax:Math.max(...T),n:T.length,
    p:mean(g('precipitation')),s:mean(g('snowfall')),pop:mean(g('precipitation_probability')),
    w:mean(g('wind_speed_10m')),d:W.length?circMean(W):null,c:mean(g('cloud_cover'))};
}
function isDay(ms){
  if(SUN.length)return SUN.some(([a,b])=>ms>=a&&ms<b);
  const h=new Date(ms).getHours();return h>=7&&h<17;
}
function cond(t,p,s,c,day){
  p=p||0;s=s||0;c=c==null?50:c;
  if(p>=0.1){
    if(s>0.05||t<=0.5)return p>=1?['❄️','Silné sneženie']:['🌨️','Sneženie'];
    if(t<=2)return ['🌨️','Dážď so snehom'];
    if(p<0.5)return day?['🌦️','Mrholenie']:['🌧️','Mrholenie'];
    return p>=2.5?['🌧️','Silný dážď']:['🌧️','Dážď'];
  }
  if(c<15)return day?['☀️','Jasno']:['🌙','Jasná obloha'];
  if(c<40)return day?['🌤️','Prevažne jasno']:['🌙','Prevažne jasno'];
  if(c<75)return day?['⛅','Polooblačno']:['☁️','Polooblačno'];
  return ['☁️','Zamračené'];
}
function condDay(hrs,dayFlag){
  const sumP=hrs.reduce((a,h)=>a+(h.p||0),0),sumS=hrs.reduce((a,h)=>a+(h.s||0),0);
  const mT=mean(hrs.map(h=>h.t));
  const day=dayFlag==null?hrs.filter(h=>isDay(h.ms)).length>hrs.length/2:dayFlag;
  if(sumP>=0.5){
    if(sumS>0.2||mT<=0.5)return sumP>=5?['❄️','Silné sneženie']:['🌨️','Sneženie'];
    if(mT<=2)return ['🌨️','Dážď so snehom'];
    if(sumP<2)return day?['🌦️','Slabý dážď']:['🌧️','Slabý dážď'];
    return sumP>=10?['🌧️','Silný dážď']:['🌧️','Dážď'];
  }
  const dh=day?hrs.filter(h=>isDay(h.ms)):hrs;
  const c=mean((dh.length?dh:hrs).map(h=>h.c).filter(x=>x!=null));
  return cond(mT,0,0,c,day);
}
