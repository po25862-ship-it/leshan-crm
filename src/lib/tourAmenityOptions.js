const amenityKinds=['捷運','學校','公園','採買','醫療','餐飲','公車','交流道'];
function category(name,type){
  if(type==='交通'&&/^公車\s/.test(name))return '公車';
  if(type==='交通'&&/交流道$/.test(name))return '交流道';
  if(type==='捷運')return '捷運';
  if(type==='地標'&&/國小|國中|高中|高職|國民小學|大學$/.test(name))return '學校';
  if(type==='地標'&&/公園|水園|滯洪池/.test(name))return '公園';
  if((type==='地標'||type==='購物')&&/超市|市場|全聯|家樂福|美廉社|好市多|三井/.test(name))return '採買';
  if(type==='醫藥'&&/醫院|診所|藥局|衛生所|醫療中心/.test(name)&&!/動物|獸醫|寵物/.test(name))return '醫療';
  if(type==='餐飲')return '餐飲';
  return '';
}

// Never identify a place by its position in a remote array. The feed can reorder between visits.
function locationOptions(poi,point){
  if(!point)return [];
  const [cx,cy]=point,seen=new Set(),options=[];
  for(const [name,x,y,type] of poi){
    if(!name||!Number.isFinite(x)||!Number.isFinite(y))continue;
    // Opt-in points must not displace supermarkets or parks on existing automatic maps.
    const extra=type==='地標'&&/國民中學$/.test(name)?'學校':
      (type==='購物'||type==='服務')&&/^蝦皮店到店/.test(name)?'採買':
      type==='購物'&&/^(全家|7-ELEVEN)/i.test(name)?'採買':
      type==='地標'&&/^公滯\d+$/.test(name)?'公園':'';
    const kind=category(name,type)||extra;
    if(!kind)continue;
    const d=Math.hypot(x-cx,y-cy);
    // Only explicit selections may use regional landmarks outside the local radius.
    const radius=kind==='捷運'||kind==='交流道'?8000:name==='龜山黃昏市場'?3500:2500;
    if(d>radius)continue;
    const id=x+','+y+'|'+name;
    if(seen.has(id))continue;
    seen.add(id);
    options.push({id,name,kind,d:Math.round(d),xy:[x,y],optIn:!!extra||kind==='公車'||kind==='交流道'||(d>2500&&kind!=='捷運')});
  }
  return options.sort((a,b)=>a.d-b.d||a.id.localeCompare(b.id));
}

module.exports={amenityKinds,locationOptions};
