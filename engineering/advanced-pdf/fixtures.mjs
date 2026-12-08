// Original ASCII fixtures, no customer data. PDF offsets are byte-exact.
export function pdfFixture(texts=['HELLO LOCAL','SECOND PAGE'],{action=false,rotate=0}={}){
 const o=[];const add=s=>{o.push(s);return o.length;};
 add('<< /Type /Catalog /Pages 2 0 R'+(action?' /OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >>':'')+' >>');
 add('');add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
 const kids=[];
 for(const text of texts){
  if(!/^[A-Z0-9 ]*$/.test(text))throw Error('fixture alphabet');
  const stream=text?'BT /F1 18 Tf 30 120 Td ('+text+') Tj ET':'';
  const c=add('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');
  kids.push(add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Rotate '+rotate+' /Resources << /Font << /F1 3 0 R >> >> /Contents '+c+' 0 R >>'));
 }
 o[1]='<< /Type /Pages /Count '+kids.length+' /Kids ['+kids.map(i=>i+' 0 R').join(' ')+'] >>';
 let pdf='%PDF-1.4\n';const offsets=[0];
 for(let i=0;i<o.length;i++){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o[i]+'\nendobj\n';}
 const xref=pdf.length;pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(i=>String(i).padStart(10,'0')+' 00000 n \n').join('');
 return pdf+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
}
