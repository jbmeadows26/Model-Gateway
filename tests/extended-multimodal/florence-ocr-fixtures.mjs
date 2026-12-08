// Frozen, project-authored visual OCR controls. Only visible pixels reach the OCR worker.
export const cases=Object.freeze([
 {id:'serial',lines:['SERIAL A17B9'],expected:'SERIAL A17B9',kind:'alphanumeric'},
 {id:'date',lines:['2026-12-08'],expected:'2026-12-08',kind:'date'},
 {id:'proper-name',lines:['MAYA PATEL'],expected:'MAYA PATEL',kind:'name (fictional)'},
 {id:'status-panel',lines:['STATUS','READY 42'],expected:'STATUS READY 42',kind:'screen'},
 {id:'table',lines:['CODE QTY','A 25','B 17'],expected:'CODE QTY A 25 B 17',kind:'table'},
 {id:'low-resolution',lines:['EXIT 7'],expected:'EXIT 7',kind:'low',size:128},
 {id:'rotated',lines:['GATE 19'],expected:'GATE 19',kind:'rotated',angle:12},
 {id:'dim',lines:['ROOM 28'],expected:'ROOM 28',kind:'dim'},
 {id:'mixed-case',lines:['Invoice 503'],expected:'Invoice 503',kind:'mixed-case'}
].map(c=>Object.freeze({...c,lines:Object.freeze(c.lines)})));
export function normalize(s){if(typeof s!=='string')throw new TypeError('Expected string');return s.normalize('NFC').trim().replace(/\s+/gu,' ');}
export function exactOCR(expected,actual){return normalize(expected)===normalize(actual);}
export function render({lines,kind,size=512,angle=0}){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d');ctx.scale(size/512,size/512);
 ctx.fillStyle=kind==='dim'?'#555':'#fff';ctx.fillRect(0,0,512,512);
 if(kind==='screen'){ctx.fillStyle='#ddd';ctx.fillRect(20,20,472,472);ctx.fillStyle='#abc';ctx.fillRect(20,20,472,125)}
 if(kind==='table'){ctx.strokeStyle='#777';ctx.lineWidth=3;for(let i=0;i<=3;i++){ctx.beginPath();ctx.moveTo(25,64+128*i);ctx.lineTo(487,64+128*i);ctx.stroke()}}
 ctx.translate(256,256);ctx.rotate(angle*Math.PI/180);ctx.fillStyle=kind==='dim'?'#d0d0d0':'#111';ctx.font='bold '+(kind==='low'?76:52)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
 lines.forEach((line,i)=>ctx.fillText(line,0,(i-(lines.length-1)/2)*128,440));
 return canvas.toDataURL('image/png').split(',')[1];
}
