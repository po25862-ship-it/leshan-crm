export const ATLAS="https://a7-guishan-atlas.po25862.chatgpt.site/";
export const TOUR_ROOT="https://leshan-crm.vercel.app/tour.html#";
export const geoLink=([x,y])=>ATLAS+"#pin-"+(25.058-y/110770).toFixed(5)+","+(121.376+x/100935).toFixed(5);
export function communityLink(item){
  if(Number.isInteger(item?.communityId))return ATLAS+"#point-"+item.communityId;
  return item?.xy?geoLink(item.xy):ATLAS+"#plateau";
}
export const amenityKinds=['捷運','學校','公園','採買','醫療','餐飲'];
export const distanceLabel=d=>d<1000?d+' 公尺':(d/1000).toFixed(1)+' 公里';

function category(name,type){
  if(type==='捷運')return '捷運';
  if(type==='地標'&&/國小|國中|高中|高職|國民小學|大學$/.test(name))return '學校';
  if(type==='地標'&&/公園|水園|滯洪池/.test(name))return '公園';
  if((type==='地標'||type==='購物')&&/超市|市場|全聯|家樂福|美廉社|好市多|三井/.test(name))return '採買';
  if(type==='醫藥'&&/醫院|診所|藥局|衛生所|醫療中心/.test(name)&&!/動物|獸醫|寵物/.test(name))return '醫療';
  if(type==='餐飲')return '餐飲';
  return '';
}

// Never identify a place by its position in a remote array. The feed can reorder between visits.
export function locationOptions(poi,point){
  if(!point)return [];
  const [cx,cy]=point,seen=new Set(),options=[];
  for(const [name,x,y,type] of poi){
    if(!name||!Number.isFinite(x)||!Number.isFinite(y))continue;
    const kind=category(name,type);
    if(!kind)continue;
    const d=Math.hypot(x-cx,y-cy);
    if(d>(kind==='捷運'?8000:2500))continue;
    const id=x+','+y+'|'+name;
    if(seen.has(id))continue;
    seen.add(id);
    options.push({id,name,kind,d:Math.round(d),xy:[x,y]});
  }
  return options.sort((a,b)=>a.d-b.d||a.id.localeCompare(b.id));
}
export function resolvePlaces(options,prefs={}){
  return amenityKinds.map(kind=>{
    const id=prefs[kind];
    if(id===false)return null;
    const match=options.find(p=>p.kind===kind&&(!id||id===p.id));
    return match&&{...match,manual:!!id};
  }).filter(Boolean);
}
export function nearby(poi,point,prefs){
  return resolvePlaces(locationOptions(poi,point),prefs);
}

// Use the same points for labels, the printed legend and the framing of the map.
export function placeMap(map,rows){
  const selected=new Map();
  for(const row of rows)for(const p of row.places||[]){
    if(!selected.has(p.id)||p.manual)selected.set(p.id,p);
  }
  return {...map,selected:[...selected.values()].sort((a,b)=>Number(b.manual)-Number(a.manual)||a.d-b.d)};
}
export function districtFrame(rows,w,h,map){
  const selected=map.selected||[];
  const stations=selected.filter(p=>p.kind==='捷運').map(p=>[p.name,...p.xy,'捷運']);
  const view=frameFor(rows,w,h,stations);
  const pins=rows.filter(r=>r.xy).map(r=>r.xy);
  const targets=selected.filter(p=>p.manual||p.d<=1300);
  if(!pins.length||!targets.length)return view;
  const all=[...pins,...targets.map(p=>p.xy)];
  const xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
  const xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);
  const z=Math.min(view.z,Math.max(70,w-130)/Math.max(1,xmax-xmin),Math.max(80,h-116)/Math.max(1,ymax-ymin));
  const clamp=(center,min,max,margin)=>Math.max(max-margin/z,Math.min(min+margin/z,center));
  return {x:clamp(view.x,xmin,xmax,Math.max(35,w/2-65)),y:clamp(view.y,ymin,ymax,Math.max(40,h/2-58)),z};
}
export function frameFor(items,w,h,poi=[]){
  const pts=items.filter(p=>p.xy).map(p=>p.xy);
  if(!pts.length)return {x:0,y:0,z:.1};
  // Include a relevant metro station without reducing a local map to a regional view.
  const anchors=poi.filter(p=>p[3]==='捷運'&&pts.some(([x,y])=>Math.hypot(p[1]-x,p[2]-y)<1300));
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
  let left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  const scale=Math.min(Math.max(100,w-114)/Math.max(900,right-left),Math.max(120,h-120)/Math.max(880,bottom-top));
  for(const [,x,y] of anchors){
    if((Math.max(right,x)-Math.min(left,x))*scale<w*1.25&&(Math.max(bottom,y)-Math.min(top,y))*scale<h*1.25){
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
  }
  const z=Math.min(scale,Math.max(100,w-114)/Math.max(1,right-left),Math.max(120,h-120)/Math.max(1,bottom-top));
  const room=anchors.length?Math.min(z,Math.max(80,h-95)/Math.max(1420,bottom-top+395)):z;
  const lift=anchors.some(p=>p[2]===bottom)?Math.min(135,Math.max(0,(h/2-53)/room-(bottom-top)/2)):0;
  return {x:(left+right)/2,y:(top+bottom)/2-lift,z:room};
}
export function pinGroups(items,view,w,h){
  const groups=[];
  items.forEach((item,i)=>{
    if(!item.xy)return;
    const x=w/2+(item.xy[0]-view.x)*view.z,y=h/2+(item.xy[1]-view.y)*view.z;
    const close=groups.find(g=>Math.hypot(g.x-x,g.y-y)<36);
    if(close)close.ids.push(i);else groups.push({x,y,ids:[i]});
  });
  return groups;
}
export async function tourRequest(view,user,body,token,signal){
  const headers={};
  if(user)headers.Authorization='Bearer '+await user.getIdToken();
  if(body)headers['Content-Type']='application/json';
  const result=await fetch('/api/public-property-map?view='+view+(token?'&token='+encodeURIComponent(token):''),{
    method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,cache:'no-store',signal
  });
  const data=await result.json();
  if(!result.ok)throw new Error(data.error||'讀取失敗，請重試。');
  return data;
}
