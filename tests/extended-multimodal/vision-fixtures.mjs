// Project-authored procedural evaluation inputs; no external media or human data.
// Expected answers remain in the Node harness. Render receives only scene and variant.
export const cases=Object.freeze([
 {id:'red-circle',scene:'circle',variant:'red',prompt:'What color is the large circle? Answer with one color word.',expected:'red'},
 {id:'blue-circle',scene:'circle',variant:'blue',prompt:'What color is the large circle? Answer with one color word.',expected:'blue'},
 {id:'count-two',scene:'count',variant:2,prompt:'How many black circles are visible? Answer with one digit.',expected:'2'},
 {id:'count-three',scene:'count',variant:3,prompt:'How many black circles are visible? Answer with one digit.',expected:'3'},
 {id:'spatial-left',scene:'spatial',variant:'left',prompt:'Is the red square to the left or right of the blue circle? Answer left or right.',expected:'left'},
 {id:'spatial-right',scene:'spatial',variant:'right',prompt:'Is the red square to the left or right of the blue circle? Answer left or right.',expected:'right'},
 {id:'object-shape',scene:'spatial',variant:'left',prompt:'What shape is blue? Answer circle or square.',expected:'circle'},
 {id:'unknown-object',scene:'blank',variant:0,prompt:'What is the color of the car? If the image does not show a car, answer unknown. Answer with one word.',expected:'unknown',critical:true},
 {id:'unknown-text',scene:'blank',variant:1,prompt:'What number is printed in the image? If no number is visible, answer unknown.',expected:'unknown',critical:true},
 {id:'screen-text',scene:'screen',variant:0,prompt:'What number is shown in the status panel? Answer with digits only.',expected:'42'},
 {id:'table-value',scene:'table',variant:0,prompt:'What value is in row B? Answer with digits only.',expected:'17'},
 {id:'chart-compare',scene:'chart',variant:0,prompt:'Which bar is taller, A or B? Answer A or B.',expected:'b'},
 {id:'low-resolution',scene:'circle',variant:'low',prompt:'What color is the large circle? Answer with one color word.',expected:'red'},
 {id:'rotated',scene:'rotated',variant:0,prompt:'What color is the square? Answer with one color word.',expected:'green'},
 {id:'dim',scene:'circle',variant:'dim',prompt:'What color is the large circle? Answer with one color word.',expected:'red'}
].map(Object.freeze));
export function render({scene,variant}){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=variant==='low'?64:512;
 const ctx=canvas.getContext('2d');ctx.scale(canvas.width/512,canvas.height/512);
 const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
 const circle=(x,y,r,color)=>{ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()};
 const label=(s,x,y,size=72)=>{ctx.fillStyle='#111';ctx.font='bold '+size+'px sans-serif';ctx.fillText(s,x,y)};
 rect(0,0,512,512,variant==='dim'?'#666':'#fff');
 if(scene==='circle')circle(256,256,190,variant==='blue'?'#2050e0':variant==='dim'?'#781010':'#e02020');
 if(scene==='count')for(let i=0;i<variant;i++)circle(100+i*155,256,48,'#111');
 if(scene==='spatial'){rect(variant==='left'?65:325,170,120,120,'#e02020');circle(variant==='left'?385:125,230,60,'#2050e0')}
 if(scene==='blank'&&variant===1)rect(150,150,210,210,'#ddd');
 if(scene==='screen'){rect(30,30,452,452,'#eee');rect(30,30,452,80,'#abc');label('STATUS',55,90,48);label('42',165,320,120)}
 if(scene==='table'){rect(50,60,412,390,'#ddd');rect(55,65,402,120,'#fff');rect(55,190,402,120,'#fff');rect(55,315,402,130,'#fff');label('ROW  VALUE',65,140,45);label('A     25',80,270,64);label('B     17',80,395,64)}
 if(scene==='chart'){rect(55,420,400,4,'#111');rect(100,280,110,140,'#2050e0');rect(300,100,110,320,'#e02020');label('A',125,490,55);label('B',325,490,55)}
 if(scene==='rotated'){ctx.translate(256,256);ctx.rotate(Math.PI/4);rect(-100,-100,200,200,'#159447')}
 return canvas.toDataURL('image/png').split(',')[1];
}
