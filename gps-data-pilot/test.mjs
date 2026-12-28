import assert from 'node:assert/strict';
import {COURSES} from './targets.mjs';
import {distanceMeters,distancesToGreen} from './gps.mjs';
let n=0;
for(const [id,c] of Object.entries(COURSES)){
 assert.equal(c.holes.length,18); assert.equal(new Set(c.holes.map(h=>h.hole)).size,18);
 for(const h of c.holes){
  for(const p of [h.front,h.center,h.back]){
   assert.ok(p.latitude>35&&p.latitude<36&&p.longitude>-98&&p.longitude<-97);
   assert.ok(id==='surrey'?p.latitude>35.58&&p.latitude<35.60&&p.longitude<-97.71:p.latitude>35.30&&p.latitude<35.33&&p.longitude>-97.52);
  }
  assert.ok(distanceMeters(h.front,h.back)>13&&distanceMeters(h.front,h.back)<40);
  assert.ok(Math.abs(distanceMeters(h.front,h.center)+distanceMeters(h.center,h.back)-distanceMeters(h.front,h.back))<.3);
  const now=100000, fix={point:h.center,measuredAtMs:now,horizontalAccuracyMeters:5};
  const r=distancesToGreen(fix,{...h,provenance:c.source},now);assert.equal(r.quality,'good');assert.equal(r.center,0);assert.ok(r.front>0&&r.back>0);
  assert.equal(distancesToGreen(fix,{...h,provenance:c.source},now+16000).quality,'stale');
  assert.equal(distancesToGreen({...fix,horizontalAccuracyMeters:30},{...h,provenance:c.source},now).quality,'imprecise');
  n++;
 }
}
console.log(n+' hole target sets passed bounds, separation, collinearity, center-zero, and stale/imprecise GPS checks.');
