import {deflateSync} from 'node:zlib';
// Raster image only: original canvas pixels become a real embedded image XObject.
// No hidden text layer on the scan; expected answers never passed to OCR.
export function scanPdf(rgb,{mixed=false}={}){
 if(!(rgb instanceof Uint8Array)||rgb.length!==512*512*3)throw Error('fixture pixel size');
 const hex=deflateSync(rgb).toString('hex')+'>';
 const o=['<< /Type /Catalog /Pages 2 0 R >>','',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Type /XObject /Subtype /Image /Width 512 /Height 512 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /FlateDecode] /Length '+hex.length+' >>\nstream\n'+hex+'\nendstream'];
 const add=s=>{o.push(s);return o.length;};const kids=[];
 if(mixed){const s='BT /F1 24 Tf 40 400 Td (COVER) Tj ET';const c=add('<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream');kids.push(add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 512 512] /Resources << /Font << /F1 3 0 R >> >> /Contents '+c+' 0 R >>'));}
 const s='q 512 0 0 512 0 0 cm /Im Do Q';const c=add('<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream');
 kids.push(add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 512 512] /Resources << /XObject << /Im 4 0 R >> >> /Contents '+c+' 0 R >>'));
 o[1]='<< /Type /Pages /Count '+kids.length+' /Kids ['+kids.map(i=>i+' 0 R').join(' ')+'] >>';
 let pdf='%PDF-1.4\n';const offsets=[0];for(let i=0;i<o.length;i++){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o[i]+'\nendobj\n';}
 const xref=pdf.length;pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(i=>String(i).padStart(10,'0')+' 00000 n \n').join('');
 return pdf+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
}
