import assert from 'node:assert/strict';
import { SURREY, assignTeams, createRound, calculate, updateScore, finish, missing, scoreCsv, validateState, EMPTY_STATE } from './preview/model.js';
const names=['A1','A2','B1','B2'];
let r=createRound({course:'Surrey Hills Golf Club',pars:SURREY,players:assignTeams(names,2),games:['stroke','stableford','saturday']});
assert.equal(SURREY.reduce((a,b)=>a+b,0),71);
assert.equal(missing(r).length,72);
assert.equal(calculate(r)[2].state.competitions.length,4);
assert.equal(calculate(r)[2].state.competitions[0].winnerId,null);
const [a,b,c,d]=r.players;
for(let i=0;i<18;i++)for(const player of r.players) {
  const offset=player.id===a.id?-1:player.id===b.id?1:player.id===c.id?0:2;
  r=updateScore(r,player.id,i,r.pars[i]+offset);
}
assert.equal(missing(r).length,0);
let scored=calculate(r);
assert.equal(scored[0].state.competitions[0].winnerId,a.id);
assert.equal(scored[1].state.competitions[0].winnerId,a.id);
assert.equal(scored[2].state.competitions.length,4);
assert(scored[2].state.competitions.every(c=>c.winnerId==='t1'));
assert.equal(scored[2].state.competitions[0].standings[0].total,27);
assert.equal(scored[2].state.competitions[2].standings[0].total,26);
const done=finish(r);assert.throws(()=>updateScore(done,a.id,0,3));
assert.equal(validateState({...EMPTY_STATE(),history:[done]}).history.length,1);
assert(scoreCsv(r).includes('A1'));
r=updateScore(r,a.id,0,null);assert.equal(missing(r).length,1);assert.throws(()=>finish(r));
assert(!calculate(r)[2].state.competitions[0].complete);
let tie=createRound({course:'Test',pars:SURREY,players:assignTeams(names,2),games:['stroke','saturday']});
for(let h=0;h<18;h++)for(let p of tie.players)tie=updateScore(tie,p.id,h,tie.pars[h]);
assert(calculate(tie)[1].state.competitions.every(c=>c.unresolvedTie.length===2));
tie=updateScore(tie,tie.players[0].id,0,5);
tie=updateScore(tie,tie.players[0].id,8,3);
assert.equal(calculate(tie)[1].state.competitions[0].wonOnLastHoles, null); // lowest ball now below par overall
const solo=createRound({course:'Solo',pars:SURREY.slice(0,9),players:assignTeams(['Solo'],1),games:['stroke']});
assert.equal(missing(solo).length,9);
assert.throws(()=>createRound({course:'Invalid',pars:SURREY,players:assignTeams(['A','B'],2),games:['stroke','saturday']}));
console.log('All field-beta model checks passed');
