// Same metre grid as the source map. Keep geometry in Path2D across camera changes.
const surfaces={industrial:'#e8ded1',school:'#f4d589',retail:'#f8c7ad',hospital:'#f2b7ad',grass:'#cde5ac',wood:'#a4cca0',water:'#9dd6d6',block:'#e4d5b6'};
const roads={waterway:4,minor:7,tertiary:11,secondary:17,primary:20,motorway:24};
export function drawTourMap(canvas,map,view,w,h,groups){
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const dpr=Math.min(window.devicePixelRatio||1,2);
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  const {x,y,z}=view,tx=w/2-x*z,ty=h/2-y*z;
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle='#fcf5dd';ctx.fillRect(0,0,w,h);
  ctx.setTransform(z*dpr,0,0,z*dpr,tx*dpr,ty*dpr);
  ctx.lineCap=ctx.lineJoin='round';
  if(!map.shapes){
    map.shapes={};
    for(const key of [...Object.keys(surfaces),...Object.keys(roads)]){
      const path=new Path2D();
      for(const line of map.paths[key]||[]){
        path.moveTo(line[0],line[1]);
        for(let j=2;j<line.length-1;j+=2)path.lineTo(line[j],line[j+1]);
        if(surfaces[key])path.closePath();
      }
      map.shapes[key]=path;
    }
  }
  for(const [key,color] of Object.entries(surfaces)){
    if(key==='block'&&z<.16)continue;
    ctx.fillStyle=color;ctx.fill(map.shapes[key],'evenodd');
  }
  for(const edge of [true,false])for(const [key,width] of Object.entries(roads)){
    if(key==='minor'&&z<.068)continue;
    ctx.lineWidth=Math.max(width,(width>15?2.5:1.4)/z)+(edge?Math.max(2,1/z):0);
    ctx.strokeStyle=key==='waterway'?'#8fc9d4':edge?'#d7c39c':width>=20?'#ffbe73':width>=15?'#ffde8a':'#fffef7';
    ctx.stroke(map.shapes[key]);
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);
  const occupied=groups.map(g=>[g.x,g.y,26,26]);
  const seen=new Set();
  function label(name,a,b,color,important=false){
    const px=tx+z*a,py=ty+z*b;
    if(px<0||px>w||py<9||py>h-12||seen.has(name))return;
    ctx.font=(important?'bold 14':'12')+'px sans-serif';
    const half=ctx.measureText(name).width/2+5;
    if(px-half<0||px+half>w||occupied.some(([bx,by,bw,bh])=>Math.abs(px-bx)<half+bw&&Math.abs(py-by)<11+bh))return;
    occupied.push([px,py,half,11]);seen.add(name);
    ctx.textAlign='center';ctx.lineWidth=4;ctx.strokeStyle='#fffdf7';ctx.strokeText(name,px,py+4);
    ctx.fillStyle=color;ctx.fillText(name,px,py+4);
  }
  for(const [name,a,b,type] of map.poi){
    if(type==='捷運')label(name,a,b,'#743a87',true);
    else if(type==="地標"&&/公園|國小|國中/.test(name))label(name,a,b,'#22603f');
  }
  for(const [name,a,b] of map.labels)label(name,a,b,'#6c5437');
  if(z>.22)for(const [name,a,b,type] of map.poi)if(type==='社區')label(name,a,b,'#335d5b');
}
