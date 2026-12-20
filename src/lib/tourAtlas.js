export const ATLAS="https://a7-guishan-atlas.po25862.chatgpt.site/";
export const TOUR_ROOT="https://leshan-crm.vercel.app/tour.html#";
export const geoLink=([x,y])=>ATLAS+"#pin-"+(25.058-y/110770).toFixed(5)+","+(121.376+x/100935).toFixed(5);
export function communityLink(item){
  if(Number.isInteger(item?.communityId))return ATLAS+"#point-"+item.communityId;
  return item?.xy?geoLink(item.xy):ATLAS+"#plateau";
}
export function nearby(poi,point){
  if(!point)return [];
  const [cx,cy]=point,nearest=new Map();
  for(const [name,x,y,type] of poi){
    const d=Math.round(Math.hypot(x-cx,y-cy));
    if(!name||!Number.isFinite(d)||d>(type==='捷運'?8000:2500))continue;
    const kind=type==='捷運'?'捷運':type==='地標'&&/國小|國中|高中|高職|國民小學/.test(name)?'學校':
      type==='地標'&&/公園|水園|滯洪池/.test(name)?'公園':['地標','購物'].includes(type)&&/超市|市場|全聯|家樂福|美廉社|好市多/.test(name)?'採買':
      type==='醫藥'?'醫療':type==='餐飲'?'餐飲':null;
    if(kind&&(!nearest.has(kind)||d<nearest.get(kind).d))nearest.set(kind,{name,kind,d,xy:[x,y]});
  }
  return ['捷運','學校','公園','採買','醫療','餐飲'].map(key=>nearest.get(key)).filter(Boolean);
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
