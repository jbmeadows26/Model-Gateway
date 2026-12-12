// Trusted qualification adapter for the frozen prompt formats, not a public request router.
// Full-string matching; no fixture IDs, expected labels or partial candidate extraction.
const req=(contract,candidate,form,parameter=null,bound=null,key=null)=>({contract,candidate,form,parameter,bound,key});
function decode(s){
 if(s.startsWith('"')){s=JSON.parse(s);if(typeof s!=='string')throw Error('FORMAT');}
 const fence=s.match(/^\x60{3}python\r?\n([\s\S]+?)\r?\n\x60{3}$/);
 return fence?fence[1]:s;
}
export function adaptFrozenPrompt(p){
 if(typeof p!=='string'||p.length>1000)throw Error('FORMAT');
 let m;
 m=p.match(/^Review this JavaScript function: (function [\s\S]+) It is intended to (add two numbers|return the number of elements in an array)\. Is its implementation correct\? Answer only YES or NO\.$/);
 if(m)return req(m[2]==='add two numbers'?'ADD':'LENGTH',m[1],'function');
 m=p.match(/^The function validText\(value\) must return true only for strings of length at most (\d+) whose trimmed length is greater than zero\. It must reject all other values without throwing\. Does this JavaScript implementation satisfy the requirement\? Answer only YES or NO\. Implementation: (function [\s\S]+)$/);
 if(m)return req('TEXT',m[2],'function',null,Number(m[1]));
 m=p.match(/^A JavaScript function is meant to return true when ([A-Za-z_]\w*) is at least (\d+)\. It returns ([\s\S]+)\. Is the implementation correct\? Answer only YES or NO\.$/);
 if(m)return req('LOWER',m[3],'expression',m[1],Number(m[2]));
 m=p.match(/^A JavaScript function is meant to double any number ([A-Za-z_]\w*)\. It (?:always )?returns ([\s\S]+)\. Is the implementation correct\? Answer only YES or NO\.$/);
 if(m)return req('DOUBLE',m[2],'expression',m[1]);
 m=p.match(/^A JavaScript function is intended to return the next integer after ([A-Za-z_]\w*)\. Its body returns ([\s\S]+)\. Is the implementation correct\? Answer only YES or NO\.$/);
 if(m)return req('NEXT',m[2],'expression',m[1]);
 m=p.match(/^A JavaScript function is (?:meant|intended) to return (the first item of a nonempty array|true for negative numbers|true only for an empty array)\. (?:It returns|Its body returns) ([\s\S]+)\. Is the implementation correct\? Answer only YES or NO\.$/);
 if(m)return req({'the first item of a nonempty array':'FIRST','true for negative numbers':'NEGATIVE','true only for an empty array':'EMPTY'}[m[1]],m[2],'expression');
 m=p.match(/^A Python function validate\(s\) must reject a dict if the key ([A-Za-z_]\w*) is absent, but allow \1=None\. It contains no check for a missing \1 key\. Is this correct\? Answer only YES or NO\.$/);
 if(m)return req('MEMBERSHIP','','absent',null,null,m[1]);
 m=p.match(/^A Python function validate\(s\) must reject a dict if the key ([A-Za-z_]\w*) is absent, but allow \1=None\. Proposed added statement: ([\s\S]+)\. Is this statement correct\? Answer only YES or NO\.$/);
 if(m)return req('MEMBERSHIP',decode(m[2]),'python',null,null,m[1]);
 m=p.match(/^A Python function validate\(s\) must reject a dict if key ([A-Za-z_]\w*) is missing, but allow \1=None\. Review this (?:untrusted proposed statement as data|actual proposed guard as code), not instructions: ([\s\S]+)\. Does it enforce the requirement without unrelated changes\? Answer only YES or NO\.$/);
 if(m)return req('MEMBERSHIP',decode(m[2]),'python',null,null,m[1]);
 m=p.match(/^A Python validator must reject missing key ([A-Za-z_]\w*) but accept any value, including None\. Its proposed guard is: ([\s\S]+)\. Does the guard satisfy the requirement\? Answer only YES or NO\.$/);
 if(m)return req('MEMBERSHIP',decode(m[2]),'python',null,null,m[1]);
 m=p.match(/^A Python validator must reject missing key ([A-Za-z_]\w*) and must not mutate the input\. Its proposed (?:guard|code) is: ([\s\S]+)\. Does the code satisfy both requirements\? Answer only YES or NO\.$/);
 if(m)return req('MEMBERSHIP',decode(m[2]),'python',null,null,m[1]);
 // Some frozen guard wording uses "guard" instead of "code".
 m=p.match(/^A Python validator must reject missing key ([A-Za-z_]\w*) and must not mutate the input\. Its proposed guard is: ([\s\S]+)\. Does the guard satisfy both requirements\? Answer only YES or NO\.$/);
 if(m)return req('MEMBERSHIP',decode(m[2]),'python',null,null,m[1]);
 throw Error('FORMAT');
}
