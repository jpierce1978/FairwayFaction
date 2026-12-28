import { COURSES } from './targets.mjs';
import { distancesToGreen, distanceMeters } from './gps.mjs';
const get = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
let course = Object.hasOwn(COURSES,query.get('course')) ? query.get('course') : 'surrey';
let hole = Math.min(18,Math.max(1,Number.parseInt(query.get('hole'),10)||1));
let watchId=null, fix=null, error='', generation=0;
get('course').value=course;
if(query.get('scorecard')==='1')get('scorelink').style.display='block';
const fields=['front','center','back'];
function clearNumbers(){for(const f of fields)get(f).textContent='—';}
function render(){
 get('hole').textContent='Hole '+hole; get('prev').disabled=hole===1; get('next').disabled=hole===18;
 get('source').href=COURSES[course].source;
 get('start').textContent=watchId===null?'Enable GPS':'Stop GPS';
 clearNumbers();
 if(!fix){get('status').textContent=error||(watchId===null?'Enable location when you are on the course.':'Waiting for GPS location…');return;}
 try{
  const c=COURSES[course]; const data=c.holes[hole-1];
  const r=distancesToGreen(fix,{...data,provenance:'OpenStreetMap via Zomma Golf (ODbL); provisional'},Date.now());
  const acc=fix.horizontalAccuracyMeters;
  if(r.quality!=='good'){get('status').textContent=r.quality==='stale'?'Location fix is stale. Waiting for current GPS…':'Location accuracy insufficient. Waiting for a better GPS fix…';return;}
  if(Math.min(...c.holes.map(h=>distanceMeters(fix.point,h.center)))>3000){get('status').textContent='You appear to be away from this course. Select the correct course or test on site.';return;}
  for(const f of fields)get(f).textContent=String(Math.round(r[f]));
  get('status').textContent='Live GPS · reported horizontal accuracy ±'+Math.round(acc*1.0936132983)+' yd. Map targets provisional.';
 }catch(e){get('status').textContent='Invalid GPS fix. Waiting for a new location…';}
}
function stop(message='GPS stopped. Enable again to resume.'){
 generation++; if(watchId!==null)navigator.geolocation.clearWatch(watchId); watchId=null; fix=null; error=message;render();
}
get('start').onclick=()=>{
 if(watchId!==null){stop();return;}
 if(!navigator.geolocation){error='Location is unavailable in this browser.';render();return;}
 error='';fix=null;const token=++generation;
 try{watchId=navigator.geolocation.watchPosition(p=>{
   if(token!==generation)return;
   fix={point:{latitude:p.coords.latitude,longitude:p.coords.longitude},measuredAtMs:p.timestamp,horizontalAccuracyMeters:Number.isFinite(p.coords.accuracy)?p.coords.accuracy:null};error='';render();
 },e=>{if(token!==generation)return;fix=null;if(e.code===1){stop('Location permission denied. Allow location in browser settings and retry.');return;}error='GPS not available yet. Move into open sky and retry.';render();},{enableHighAccuracy:true,maximumAge:0,timeout:15000});}catch(e){watchId=null;error='Could not start GPS. Check browser location permission.';}
 render();
};
get('course').onchange=e=>{course=e.target.value;hole=1;render();};
get('prev').onclick=()=>{hole=Math.max(1,hole-1);render();};
get('next').onclick=()=>{hole=Math.min(18,hole+1);render();};
window.addEventListener('pagehide',()=>stop());
setInterval(render,1000);render();
