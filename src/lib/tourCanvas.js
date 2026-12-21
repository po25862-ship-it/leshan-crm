// All geometry, including the marker tips, uses the atlas metre grid.
import {amenityKinds,distanceLabel,districtFrame,nearby,pinGroups,placeMap} from './tourAtlas';

const ink='#173d49',coral='#c8412c',paper='#fcfaf2';
const surfaces={industrial:'#dce4e5',retail:'#ffe0c3',hospital:'#f7c7c3',block:'#e7e1d3',community:'#e9d8bf',school:'#f9dda0',grass:'#b4dbaf',wood:'#a5d1ae',water:'#9ad5df'};
const roads={waterway:[2,'#90ccdc'],minor:[2.2,'#fff'],tertiary:[4.5,'#fff'],secondary:[8,'#fabe7a'],primary:[12,'#ec8b53'],motorway:[11,'#466975']};
const colors={'捷運':'#76428e','學校':'#ae6914','公園':'#247552','採買':'#087a85','醫療':'#b5455d','餐飲':'#9b502e','公車':'#26608a','交流道':'#315772'};
const face='"PingFang TC","Microsoft JhengHei","Heiti TC",sans-serif';
const shapes=new WeakMap();
const font=(px,bold=650)=>bold+' '+px+'px '+face;
const ellipsis=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s;
function box(c,x,y,w,h,r,fill,stroke,weight=1){
  c.beginPath();
  if(c.roundRect)c.roundRect(x,y,w,h,r);else c.rect(x,y,w,h);
  c.fillStyle=fill;c.fill();
  if(stroke){c.lineWidth=weight;c.strokeStyle=stroke;c.stroke();}
}
function circle(c,x,y,r,color){
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
}
function line(c,points,color,width){
  c.beginPath();c.moveTo(...points[0]);
  for(let i=1;i<points.length;i++)c.lineTo(...points[i]);
  c.lineWidth=width;c.strokeStyle=color;c.stroke();
}
function text(c,str,x,y,color,size,bold=650,align='center'){
  c.font=font(size,bold);c.fillStyle=color;c.textAlign=align;c.textBaseline='middle';c.fillText(str,x,y);
}
function geometry(paths){
  if(shapes.has(paths))return shapes.get(paths);
  const result={};
  for(const key of [...Object.keys(surfaces),...Object.keys(roads),'rail']){
    const path=new Path2D();
    for(const points of paths[key]||[]){
      if(points.length<4)continue;
      path.moveTo(points[0],points[1]);
      for(let j=2;j<points.length-1;j+=2)path.lineTo(points[j],points[j+1]);
      if(surfaces[key])path.closePath();
    }
    result[key]=path;
  }
  shapes.set(paths,result);
  return result;
}
function paintBase(c,paths,{x,y,z},w,h){
  c.fillStyle='#f1efe4';c.fillRect(0,0,w,h);
  c.save();c.translate(w/2-x*z,h/2-y*z);c.scale(z,z);
  const g=geometry(paths);
  for(const [k,color] of Object.entries(surfaces)){
    c.fillStyle=color;c.fill(g[k],'evenodd');
  }
  // Tiny tree motifs are clipped to mapped woodland and lawns.
  if(z>.08){
    c.save();
    const trees=new Path2D();
    trees.addPath(g.wood);trees.addPath(g.grass);c.clip(trees);
    const step=32/z;
    for(let row=Math.floor((y-h/2/z)/step);row<=(y+h/2/z)/step+1;row++){
      for(let col=Math.floor((x-w/2/z)/step);col<=(x+w/2/z)/step+1;col++){
        const a=(col+(row%2)*.5)*step,b=row*step;
        line(c,[[a,b],[a,b+6/z]],'#68956e',1.4/z);
        circle(c,a,b-1/z,4/z,'#72b28a');circle(c,a-1/z,b-2/z,2.7/z,'#8ec59a');
      }
    }
    c.restore();
  }
  const density=Math.max(.55,Math.min(1.75,Math.sqrt(z*3.3)));
  for(const edge of [true,false])for(const [k,[width,color]] of Object.entries(roads)){
    if(k==='minor'&&z<.1)continue;
    c.lineWidth=(width*density+(edge?1.4:0))/z;
    c.strokeStyle=edge?(width<6?'#dbdfd6':'#fffaf0'):color;
    c.stroke(g[k]);
  }
  if(paths.rail){
    c.strokeStyle='#fff';c.lineWidth=6/z;c.stroke(g.rail);
    c.strokeStyle=colors.捷運;c.lineWidth=3.8/z;c.stroke(g.rail);
    c.setLineDash([4/z,6/z]);c.lineWidth=1.3/z;c.strokeStyle='#fff';c.stroke(g.rail);
  }
  c.restore();
}
function symbol(c,kind,x,y){
  const color=colors[kind];
  c.save();c.translate(x,y);circle(c,0,0,10.5,'#fff');circle(c,0,0,9.2,color);
  const stroke=(...pts)=>line(c,pts,'#fff',1.35);
  c.fillStyle='white';
  if(kind==='公園'){
    for(const [a,b] of [[-2.5,0],[2.5,0],[0,-3]])circle(c,a,b,3.1,'#fff');
    stroke([0,0],[0,5]);stroke([-3,5],[3,5]);
  }else if(kind==='學校'){
    stroke([-5,-1],[0,-5],[5,-1],[-5,-1]);stroke([-5,5],[5,5]);
    for(const a of [-3,0,3])stroke([a,0],[a,4]);
  }else if(kind==='採買'){
    box(c,-5,-2,10,7,1,'white');stroke([-2,-2],[-2,-4],[0,-5],[2,-4],[2,-2]);
  }else if(kind==='醫療'){
    c.fillRect(-1.5,-5,3,10);c.fillRect(-5,-1.5,10,3);
  }else if(kind==='餐飲'){
    stroke([-5,-1],[5,-1],[3,3],[-3,3],[-5,-1]);stroke([-2,5],[2,5]);
    stroke([-2,-5],[-2,-3]);stroke([2,-5],[2,-3]);
  }else if(kind==='交流道'){
    stroke([-5,5],[-2,-5]);stroke([5,5],[2,-5]);
    stroke([0,4],[0,1]);stroke([0,-2],[0,-4]);
  }else if(kind==='公車'){
    box(c,-5,-5,10,9,2,'white');box(c,-4,-4,8,4,1,color);
    circle(c,-3,4,1.4,'white');circle(c,3,4,1.4,'white');
  }else if(kind==='捷運'){
    box(c,-5,-6,10,10,2,'white');box(c,-3.6,-4,7.2,4,1,color);
    circle(c,-2,2,.9,color);circle(c,2,2,.9,color);stroke([-2,3],[-4,6]);stroke([2,3],[4,6]);
  }else circle(c,0,0,3,'white');
  c.restore();
}
export function mapNumber(ids,active){
  return ids.length>2?(ids.includes(active)?active+1:ids[0]+1)+' +'+(ids.length-1):ids.map(i=>i+1).join('·');
}
function annotate(c,map,view,w,h,groups,items,active,print){
  const {x,y,z}=view;
  const project=(a,b)=>[w/2+z*(a-x),h/2+z*(b-y)];
  const occupied=[];
  const reserve=(a,b,rx,ry)=>occupied.push({a,b,rx,ry});
  const fits=(a,b,rx,ry)=>a-rx>3&&a+rx<w-3&&b-ry>3&&b+ry<h-3&&
    !occupied.some(p=>Math.abs(a-p.a)<rx+p.rx&&Math.abs(b-p.b)<ry+p.ry);
  reserve(19,23,18,23);reserve(52,h-14,52,14);
  if(!print){reserve(w-29,77,31,79);reserve(w-107,h-9,108,10);}
  const visible=groups.filter(g=>g.x>-24&&g.x<w+24&&g.y>-24&&g.y<h+24);
  for(const g of visible)reserve(g.x,g.y,mapNumber(g.ids,active).length>2?34:19,19);
  const compact=w<470;
  const size=compact?12:14;
  const sorted=[...visible].sort((a,b)=>Number(b.ids.includes(active))-Number(a.ids.includes(active)));
  for(const g of sorted){
    if(g.x<0||g.x>w||g.y<0||g.y>h)continue;
    const picked=g.ids.includes(active),i=picked?active:g.ids[0],item=items[i];
    const label=ellipsis(item.community||item.title,compact?7:11);
    if(!label||(!picked&&g.ids.length>1&&(!item.community||g.ids.some(id=>items[id].community!==item.community))))continue;
    const fs=size+(picked?2:1);
    c.font=font(fs,750);
    const half=Math.ceil(c.measureText(label).width/2)+9;
    const color=picked?coral:ink;
    for(const [dx,dy] of [[0,-35],[0,35],[half+22,0],[-half-22,0],[half*.6,-37],[-half*.6,-37],[half*.6,37],[-half*.6,37]]){
      const a=Math.max(half+7,Math.min(w-half-7,g.x+dx)),b=g.y+dy;
      if(!fits(a,b,half+2,15))continue;
      reserve(a,b,half+3,16);
      line(c,[[g.x,g.y],[a,b]],color,1.8);
      box(c,a-half,b-13,half*2,26,5,color,'white',1.5);
      text(c,label,a,b+.5,'#fff',fs,750);
      break;
    }
  }
  function report({name,kind,xy,manual}){
    const [u,v]=project(...xy);
    if(u<8||v<8||u>w-8||v>h-8)return;
    const rail=kind==='捷運',fs=rail?size+2:size;
    const label=ellipsis(name,compact?9:13);
    c.font=font(fs,700);
    const half=Math.ceil(c.measureText(label).width/2)+5;
    const color=colors[kind];
    const free=fits(u,v,11,11);
    const offsets=[[half+10,0],[-half-10,0],[0,22],[0,-22],[half,22],[-half,-22],[half,-22],[-half,22]];
    // If an icon collides with a property, retain its real location and lead out to a free label.
    for(const [dx,dy] of offsets){
      const a=u+dx,b=v+dy;
      const iconX=a+(dx<0?half+9:-half-9);
      if(!fits(a,b,half+2,12)||(!free&&!fits(iconX,b,11,11)))continue;
      reserve(a,b,half+3,13);reserve(free?u:iconX,free?v:b,12,12);
      if(!free||Math.abs(dx*dy)>0)line(c,[[u,v],[free?a:iconX,b]],color,1);
      box(c,a-half,b-10,half*2,20,4,rail?color:'#ffffffef',rail?'white':color,rail?1.5:.8);
      text(c,label,a,b+.5,rail?'white':color,fs,700);
      symbol(c,kind,free?u:iconX,free?v:b);
      return;
    }
    // Keep crowded labels close to the point. Do not draw across existing labels.
    if(manual||print||kind!=='餐飲'){
      for(const dy of [-30,30,-51,51,-71,71]){
        for(const dx of [0,-28,28,-56,56]){
          const b=v+dy,a=Math.max(half+28,Math.min(w-half-6,u+dx));
          if(!fits(a-10,b,half+13,12))continue;
          const edge=Math.max(a-half-10,Math.min(a+half,u));
          if(!fits((u+edge)/2,(v+b)/2,1,1))continue;
          reserve(a-10,b,half+13,13);
          line(c,[[u,v],[edge,b]],color,1);
          circle(c,u,v,2.7,color);
          box(c,a-half,b-10,half*2,20,4,rail?color:'#ffffffef',rail?'white':color,1);
          text(c,label,a,b+.5,rail?'white':color,fs,700);
          symbol(c,kind,a-half-9,b);
          return;
        }
      }
    }
    if(free){symbol(c,kind,u,v);reserve(u,v,12,12);}
  }
  const priority=new Set((items[active]?.places||[]).map(place=>place.id));
  const selected=[...(map.selected||[])].sort((a,b)=>Number(b.manual)-Number(a.manual)||amenityKinds.indexOf(a.kind)-amenityKinds.indexOf(b.kind));
  for(const place of selected)if(priority.has(place.id))report(place);
  for(const place of selected)if(!priority.has(place.id))report(place);
  const roadsSeen=new Set();
  const streetSize=compact?11:13;
  function street([name,a,b,angle]){
    if(roadsSeen.has(name)||name.length>9)return;
    const [u,v]=project(a,b);
    if(u<8||u>w-8||v<8||v>h-8)return;
    const rad=(((Number(angle)||0)%180+270)%180-90)*Math.PI/180;
    c.font=font(streetSize,700);
    const half=c.measureText(name).width/2+4;
    const vertical=Math.abs(rad)>1.05;
    const rx=vertical?9:Math.abs(Math.cos(rad))*half+5;
    const ry=vertical?half+2:Math.abs(Math.sin(rad))*half+9;
    if(!fits(u,v,rx,ry))return;
    reserve(u,v,rx+3,ry+2);roadsSeen.add(name);
    c.save();c.translate(u,v);c.textAlign='center';c.textBaseline='middle';
    c.lineWidth=3;c.strokeStyle='#fffdf4';c.fillStyle='#254356';
    if(!vertical)c.rotate(rad);
    for(const [i,ch] of [...name].entries()){
      const offset=(i-(name.length-1)/2)*(streetSize+.7);
      c.strokeText(ch,vertical?0:offset,vertical?offset:0);c.fillText(ch,vertical?0:offset,vertical?offset:0);
    }
    c.restore();
  }
  const labels=map.labels.filter(([,a,b])=>Math.abs(a-x)*z<w/2&&Math.abs(b-y)*z<h/2);
  for(const row of labels)if(/^(文化一路|文化二路|樂善二路|樂學路|華亞三路|牛角坡路|文青路|復興一路|忠孝路|中山高速公路)$/.test(row[0]))street(row);
  for(const row of labels)if(roadsSeen.size<(compact?9:22))street(row);
  for(const g of visible){
    const label=mapNumber(g.ids,active),picked=g.ids.includes(active);
    const half=label.length>4?33:label.length>2?27:17;
    box(c,g.x-half,g.y-17,half*2,34,17,picked?coral:ink,'white',2.5);
    text(c,label,g.x,g.y+.5,'white',label.length>2?14:17,800);
  }
  box(c,7,4,26,36,8,'#ffffffce');
  text(c,'N',20,14,ink,11,800);
  line(c,[[15,33],[20,22],[25,33],[20,30],[15,33]],ink,2);
  const unit=[5000,2000,1000,500,250,100,50,25,10,5].find(m=>m*z<76)||5;
  box(c,5,h-27,unit*z+14,25,4,'#ffffffc9');
  line(c,[[11,h-11],[11,h-7],[11+unit*z,h-7],[11+unit*z,h-11]],ink,1.5);
  text(c,unit+' m',11,h-18,ink,10,700,'left');
}
export function drawTourMap(canvas,map,view,w,h,groups,items,active,ratio=Math.min(window.devicePixelRatio||1,2),print=false){
  const c=canvas.getContext('2d');
  if(!c)return;
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  c.setTransform(ratio,0,0,ratio,0,0);c.lineCap=c.lineJoin='round';
  paintBase(c,map.paths,view,w,h);
  annotate(c,map,view,w,h,groups,items,active,print);
}

// A separate high-resolution layout for LINE. The same rows and privacy level as the preview.
export const perSheet=8;
export function renderDistrictSheet({map,items},active,page,makeCanvas=()=>document.createElement('canvas'),sample=false){
  const start=page*perSheet,end=Math.min(items.length,start+perSheet);
  const rows=items.slice(start,end).map(row=>({...row,places:row.places||nearby(map.poi,row.xy)}));
  const printable=items.slice();
  rows.forEach((row,i)=>{printable[start+i]=row;});
  const district=placeMap(map,rows);
  const rowHeight=row=>52+Math.ceil(row.places.length/2)*29;
  const listHeight=rows.reduce((sum,row)=>sum+rowHeight(row),0);
  const w=640,h=670,ratio=2;
  const canvas=makeCanvas(),panel=makeCanvas();
  canvas.width=w*ratio;canvas.height=(h+212+listHeight)*ratio;
  const c=canvas.getContext('2d');
  c.scale(ratio,ratio);
  c.fillStyle=paper;c.fillRect(0,0,w,canvas.height/ratio);
  c.fillStyle=ink;c.fillRect(0,0,w,101);
  c.fillStyle='#eda769';c.fillRect(24,22,4,56);
  text(c,'樂 善 房 仲     /     L O C A L   G U I D E',43,30,'#abe0ca',12,700,'left');
  text(c,'生活機能區位圖',41,63,'#fff',31,800,'left');
  const pageCount=Math.ceil(items.length/perSheet);
  text(c,sample?'排版示範':pageCount>1?'第 '+(page+1)+' / '+pageCount+' 張':'帶看物件',w-25,33,'#c1dbd9',14,650,'right');
  text(c,rows.length+' 間',w-25,65,'#ffd09b',25,800,'right');
  const view=districtFrame(rows,w,h,district);
  const groups=pinGroups(rows,view,w,h).map(g=>({...g,ids:g.ids.map(i=>i+start)}));
  const picked=active>=start&&active<end?active:start;
  drawTourMap(panel,district,view,w,h,groups,printable,picked,ratio,true);
  c.drawImage(panel,0,101,w,h);
  if(!groups.length)text(c,'本頁物件位置待確認',w/2,101+h/2,ink,20);
  const base=101+h;
  c.fillStyle='#e4ede5';c.fillRect(0,base,w,43);
  c.lineCap=c.lineJoin='round';
  const kinds=amenityKinds.filter(kind=>district.selected.some(p=>p.kind===kind));
  const legendStep=kinds.length>7?64:74;
  kinds.forEach((kind,i)=>{
    symbol(c,kind,32+legendStep*i,base+21);
    text(c,kind,48+legendStep*i,base+22,ink,14,650,'left');
  });
  text(c,'直線距離',w-24,base+22,ink,14,650,'right');
  let top=base+43;
  rows.forEach((row,i)=>{
    const a=top+25;
    circle(c,40,a,16,i+start===picked?coral:ink);
    text(c,String(start+i+1),40,a,'white',16,800);
    text(c,ellipsis(row.title,20),70,a,ink,18,750,'left');
    text(c,row.kind||'',468,a,'#58726f',14);
    if(row.price>0)text(c,row.price.toLocaleString('zh-TW')+' 萬',w-23,a,coral,19,800,'right');
    row.places.forEach((p,j)=>{
      const x=25+(j%2)*300,y=top+57+Math.floor(j/2)*29;
      symbol(c,p.kind,x+10,y);
      c.font=font(15);
      let name=p.name;
      while(c.measureText(name).width>181&&name.length>1)name=name.slice(0,-1);
      text(c,name===p.name?name:name+'…',x+28,y,ink,15,650,'left');
      text(c,distanceLabel(p.d),x+283,y,'#526968',14,600,'right');
    });
    top+=rowHeight(row);
    line(c,[[23,top],[w-23,top]],'#d6dfd9',1);
  });
  const y=top+21;
  text(c,'區位示意  ·  位置精度依各列標示，學校非指定學區。'+(sample?'  本圖為排版示範。':''),24,y,ink,13,600,'left');
  text(c,'林口台地生活地圖 · © OpenStreetMap contributors · 桃園市及新北市門牌資料（政府資料開放授權條款第 1 版）',24,y+23,'#54726e',10,500,'left');
  return canvas;
}
