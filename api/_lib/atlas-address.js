const {normalizeCaseAddress}=require('../../src/lib/taiwanAddress');
const {canonicalCommunity}=require('../../src/lib/propertySurveyCommunities');
const communities=require('../_data/atlas-communities.json');

function addressKey(raw) {
  const s=normalizeCaseAddress(raw).replace(/^\d{3,6}/,'').replace(/^(?:桃園市)?龜山區/,'G').replace(/^(?:新北市)?林口區/,'L');
  const m=s.match(/^([GL])([^號]+?(?:路|街|大道)(?:\d+段)?(?:\d+巷)?(?:\d+弄)?)(\d+)(?:[之-](\d+))?號(?:之(\d+))?(?:第?(?:地下|B)?\d+(?:樓|層|F).*)?$/i);
  if(!m||m[4]&&m[5])return '';
  return m[1]+m[2]+m[3]+(m[4]||m[5]?'之'+(m[4]||m[5]):'')+'號';
}
const {atlasName}=require('./atlas-master');
const nameKey=s=>atlasName(s)||canonicalCommunity(String(s||'').replace(/悦/g,'悅')).split('／')[0].normalize('NFKC').toLowerCase().replace(/[\s·・]/g,'');
const byDoor=new Map();
function register(key,name){
  if(!key)return;
  if(!byDoor.has(key))byDoor.set(key,new Set());
  byDoor.get(key).add(nameKey(name));
}
for(const {name,streets} of communities)for(const [street,doors] of Object.entries(streets)){
  for(const door of doors)register(addressKey('龜山區'+street+door+'號'),name);
}
for(const [address,name] of Object.entries(require('../_data/atlas-community-doors.json')))register(addressKey('龜山區'+address),name);
function inside([x,y],poly){
  let hit=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [a,b]=poly[i],[c,d]=poly[j];
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)hit=!hit;
  }
  return hit;
}
function matchProperty(property,points,doors){
  const key=addressKey(property.address);
  const door=key&&doors[key]||null;
  const names=new Set(byDoor.get(key)||[]);
  const local=key.startsWith('G')||(!key&&/^(桃園市)?龜山區/.test(property.address||''))||(!property.address&&/A7/i.test(property.area||''));
  if(local&&property.communityName)names.add(nameKey(property.communityName));
  if(door&&local){
    const zones=points.filter(p=>p.k==='社區'&&p.poly?.length&&inside(door,p.poly));
    if(zones.length===1)names.add(nameKey(zones[0].n));
  }
  const hits=points.filter(p=>p.k==='社區'&&names.has(nameKey(p.n)));
  let conflict=names.size>1||hits.length>1;
  const hit=hits[0];
  if(hit&&door&&Math.hypot(hit.x-door[0],hit.y-door[1])>450)conflict=true;
  return {door,community:conflict?null:hit||null,conflict};
}
module.exports={addressKey,matchProperty};
