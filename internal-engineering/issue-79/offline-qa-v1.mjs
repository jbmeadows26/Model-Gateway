// Offline synthetic QA only. No model execution, network, or eval.
import assert from 'node:assert/strict';
export function expected(id,x) {
  if(id==='dedup') return x.map((v,i)=>x.indexOf(v)===i?i:-1).filter(i=>i>=0);
  if(id==='interval') {const [a,b,c,d]=x;return a<b&&c<d&&a<d&&c<b;}
  if(id==='retry') {const [s,i,n]=x;return (s===429||s===503)&&i===true&&Number.isInteger(n)&&n>=1&&n<3;}
  throw Error('unknown task');
}
export function grade(id,inputs,answers) {
  if(!Array.isArray(answers)||answers.length!==inputs.length) return false;
  return inputs.every((x,i)=>JSON.stringify(expected(id,x))===JSON.stringify(answers[i]));
}
export function gate({author,reviewer,review,qa,cost,compliance}) {
  return typeof author==='string'&&author.length>0&&typeof reviewer==='string'&&reviewer.length>0&&author!==reviewer&&review==='accept'&&qa===true&&cost===0&&compliance===true;
}
export function selfTest(){
  const cases=[
    ['dedup',[[1,1,2,1],[],[-1,0,-1]],[[0,2],[],[0,1]]],
    ['interval',[[0,1,1,2],[0,3,1,2],[2,2,0,4],[3,1,0,4]],[false,true,false,false]],
    ['retry',[[429,true,1],[503,true,2],[503,true,3],[429,false,1],[500,true,1],[429,true,0]],[true,true,false,false,false,false]]
  ];
  for(const [id,x,y] of cases){assert.equal(grade(id,x,y),true);assert.equal(grade(id,x,[]),false);}
  const ok={author:'fixture-a',reviewer:'fixture-b',review:'accept',qa:true,cost:0,compliance:true};
  assert.equal(gate(ok),true);
  for(const bad of [{reviewer:'fixture-a'},{review:'reject'},{qa:false},{cost:1},{compliance:false}])assert.equal(gate({...ok,...bad}),false);
  return '12 assertions passed; synthetic controls only';
}
console.log(selfTest());
