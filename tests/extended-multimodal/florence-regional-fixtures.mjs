import assert from 'node:assert/strict';
import {cases as original,normalize,exactOCR} from './florence-ocr-fixtures.mjs';
// Fixed geometry for this known 512x512 template only; never derive region coordinates from OCR or expected values.
export function regions(count){assert(Number.isInteger(count)&&count>=1&&count<=3);return Array.from({length:count},(_,i)=>({x:16,y:Math.round(256+(i-(count-1)/2)*128-54),width:480,height:108}));}
export const cases=Object.freeze([
 ...original.filter(c=>['status-panel','table','mixed-case'].includes(c.id)).map(c=>({...c,phase:'recovery'})),
 {id:'holdout-panel',kind:'screen',lines:['NETWORK','READY 84'],expected:'NETWORK READY 84',phase:'new-control'},
 {id:'holdout-table',kind:'table',lines:['CODE QTY','C 39','D 62'],expected:'CODE QTY C 39 D 62',phase:'new-control'},
 {id:'holdout-invoice',kind:'mixed-case',lines:['Invoice 706'],expected:'Invoice 706',phase:'new-control'}
].map(c=>Object.freeze({...c,lines:Object.freeze([...c.lines]),regions:Object.freeze(regions(c.lines.length).map(Object.freeze))})));
export function digits(s){return normalize(s).match(/[0-9]+/g)??[];}
export function numericExact(expected,actual){const a=digits(expected),b=digits(actual);return a.length===b.length&&a.every((x,i)=>x===b[i]);}
export function regionVerdict(expected,actual){return {textExact:exactOCR(expected,actual),numericExact:numericExact(expected,actual)};}
export async function crop({base64,region}){
 const {x,y,width,height}=region;const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
 const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
 try{if(bitmap.width!==512||bitmap.height!==512||![x,y,width,height].every(Number.isInteger)||x<0||y<0||width<=0||height<=0||x+width>bitmap.width||y+height>bitmap.height)throw Error('Invalid bounded original-image region');
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,x,y,width,height,0,0,width,height);return canvas.toDataURL('image/png').split(',')[1];
 }finally{bitmap.close();}
}
