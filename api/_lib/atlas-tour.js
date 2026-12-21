const { randomBytes } = require('node:crypto');
const {communityKey}=require('../../src/lib/propertySurveyCommunities');
const {caseId,OWNER_UID}=require('./property-survey-service');
const {amenityKinds,locationOptions}=require('../../src/lib/tourAmenityOptions');
const {masterKeys,attachMaster}=require('./atlas-master');
const { matchProperty } = require('./atlas-address');
const { officialPropertyUrl,publicPropertyAddress } = require('./public-property-map');
const { normalizeCaseAddress }=require('../../src/lib/taiwanAddress');
const doors=require('../_data/atlas-doors.json');
const atlas='https://a7-guishan-atlas.po25862.chatgpt.site/';
const expireAfter=30*86400000;
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const streets=new Map();
for(const [key,[x,y]] of Object.entries(doors)){
  const road=key.match(/^[GL].+?(?:大道|路|街)(?:\d+段)?/)?.[0];
  if(!road)continue;
  const row=streets.get(road)||[0,0,0];
  row[0]+=x;row[1]+=y;row[2]++;streets.set(road,row);
}
function roadPoint(address){
  const road=normalizeCaseAddress(address).replace(/^\d{3,6}/,'').replace(/^(?:桃園市)?龜山區/,'G').replace(/^(?:新北市)?林口區/,'L').match(/^[GL].+?(?:大道|路|街)(?:\d+段)?/)?.[0];
  const r=streets.get(road);
  return r&&r[2]>=5?[Math.round(r[0]/r[2]),Math.round(r[1]/r[2])]:null;
}
// Read only the public map's fixed data files. Never evaluate remotely supplied code.
async function data(fetcher,path,name){
  const r=await fetcher(atlas+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw Error('atlas unavailable');
  const text=(await r.text()).trim();
  const offset=text.indexOf('=');
  if(text.length>3400000||!text.slice(0,offset).trim().endsWith('const '+name))throw Error('atlas format');
  return JSON.parse(text.slice(offset+1).replace(/;$/,''));
}
const hubs=[['A7 體育大學站',950,1846],['A8 長庚醫院站',-525,-274],['A9 林口站',-1470,-862]];
// Reference points, not walking entrances. Use the same projection as geoLink.
// Water Resources Agency, 桃園市水災保全計畫 DR0-305/307. 林口A uses the 文化一路
// junction (C000032), not the 文化北路 ramps of 林口B.
function referencePoint(name,lon,lat,type){
  return [name,Math.round((lon-121.376)*100935),Math.round((25.058-lat)*110770),type];
}
const landmarks=[
  referencePoint('公滯5',121.37808,25.04621,'地標'),
  referencePoint('公滯7',121.3874,25.0443,'地標'),
  referencePoint('國1林口A交流道',121.3685,25.06598,'交通')
];
const valid=p=>p&&typeof p.n==='string'&&Number.isFinite(p.x)&&Number.isFinite(p.y);
async function readAtlas(fetcher=fetch){
  const [geo,region,shops,art]=await Promise.all([data(fetcher,'geo.js','A'),data(fetcher,'linkou-data.js','regionData'),data(fetcher,'shops.js','SHOPS').catch(()=>[]),data(fetcher,'scene-data.js','streetArt').catch(()=>null)]);
  if(!geo.pts?.length||!region.paths?.primary||!region.labels?.length)throw Error('atlas format');
  const points=geo.pts.filter(valid);
  const poi=[...landmarks,...hubs.map(([n,x,y])=>[n,x,y,'捷運']),...points.filter(p=>p.k!=='捷運').map(p=>[p.n,p.x,p.y,p.k]),
    ...shops.filter(valid).map(p=>[p.n,p.x,p.y,p.k||'購物']),...region.places.map(([name,x,y,k])=>[name,x,y,k])];
  // The regional label layer omits the inset around A7.
  const local=(geo.street||[]).filter(([name])=>geo.major?.slice(0,18).includes(name));
  // A7 has a separate named street network. Keep each polyline intact at intersections.
  const paths={...region.paths,community:points.filter(p=>p.k==='社區'&&p.poly?.length).map(p=>p.poly.flat())};
  const main=new Set((geo.major||[]).slice(0,12));
  for(const [name,lines] of Object.entries(geo.roads||{})){
    const kind=name.includes('高速公路')?'motorway':name==='文化一路'?'primary':main.has(name)?'secondary':'tertiary';
    paths[kind]=[...(paths[kind]||[]),...lines.map(line=>line.flat())];
  }
  // Continuation to A8 and A9 from the atlas v38 plateau layer.
  const north=[[684,919],[639,896],[608,879],[548,841],[488,798],[441,761],[362,691],[96,412],[42,356],[-141,157],[-188,107],[-282,4],[-459,-200],[-523,-278],[-576,-338],[-607,-381],[-699,-551],[-730,-587],[-756,-610],[-906,-726],[-942,-751],[-1032,-801],[-1061,-815],[-1138,-836],[-1195,-849],[-1217,-853],[-1239,-857],[-1275,-859],[-1381,-859],[-1470,-862],[-1899,-877],[-2046,-889],[-2122,-893]];
  if(art?.rail?.length)paths.rail=[art.rail.concat(north).flat()];
  return {points,poi,paths,labels:[...local,...region.labels],bounds:region.bounds};
}
function publicName(value){
  const s=String(value||'').trim().normalize('NFKC');
  return /[號樓層室巷弄@]|\d{7}|0\d[-\d ]{7,}/.test(s)?'':s.slice(0,48);
}
function listing(p,points,exact,agid,bounds=[-11950,-10800,8400,6750]){
  if(!p||(p.status||'active')!=='active')return {title:'已停止銷售',unavailable:true};
  const {door,community,conflict}=matchProperty(p,points,doors);
  const street=publicPropertyAddress(p);
  const center=community?[community.x,community.y]:null;
  const precise=exact&&door;
  const xy=precise||center||roadPoint(p.address);
  const inside=xy&&xy[0]>=bounds[0]&&xy[0]<=bounds[2]&&xy[1]>=bounds[1]&&xy[1]<=bounds[3];
  const official=p.websitePublished===true&&officialPropertyUrl(p.websiteUrl);
  return {title:publicName(p.title)||community?.n||'帶看物件',price:Number(String(p.totalPrice||'').replace(/,/g,''))||null,
    road:street,community:community?.n||'',communityId:community?.i??null,
    xy:inside?xy:null,kind:inside?(precise?'門牌位置':center?'社區位置':'路段示意'):'位置待確認',
    conflict,link:official?official+(agid?'?agid='+agid:''):''};
}
// Only explicit overrides are stored. Default choices follow the live public atlas.
function checkedPreferences(value,count){
  if(value===undefined)return {};
  const invalid=()=>fail(400,'生活機能選項有誤，請重新選擇。');
  if(!value||typeof value!=='object'||Array.isArray(value))throw invalid();
  const prefs={};
  for(const [index,choices] of Object.entries(value)){
    if(!/^(0|[1-9][0-9]?)$/.test(index)||Number(index)>=count||!choices||typeof choices!=='object'||Array.isArray(choices))throw invalid();
    const row={};
    for(const [kind,key] of Object.entries(choices)){
      if(!amenityKinds.includes(kind))throw invalid();
      if(key!==false&&(typeof key!=='string'||key.length>200||!/^-?[0-9.]+,-?[0-9.]+[|].+$/.test(key)))throw invalid();
      row[kind]=key;
    }
    prefs[index]=row;
  }
  return prefs;
}
// Keyed like the store's community master, with independent permissions and revisions.
const profileId=row=>row.xy&&row.community&&!row.conflict?caseId(communityKey(row.community)):null;
const profileRef=(db,id)=>db.collection('propertyMapCommunityDefaults').doc(id);
async function addCommunityDefaults(db,items,poi){
  const ids=[...new Set(items.map(profileId).filter(Boolean))];
  if(!ids.length)return;
  const keys=[...new Set(items.filter(profileId).flatMap(row=>masterKeys(row.community)))];
  const docs=await db.getAll(...ids.map(id=>profileRef(db,id)),
    ...keys.map(key=>db.collection('propertySurveyCommunityMaster').doc(caseId(key))));
  const masters=new Map(keys.map((key,i)=>[key,docs[ids.length+i].data()]));
  const defaults=new Map(ids.map((id,i)=>{
    const saved=docs[i].data();
    return [id,{id,revision:saved?.revision||0,choices:saved?.choices||{}}];
  }));
  for(const row of items){
    const id=profileId(row);
    if(id){
      row.amenityProfile=defaults.get(id);
      attachMaster(row,masters,poi);
    }
  }
}

async function saveCommunityDefaults(db,uid,body,fetcher,now){
  if(body.ids.length!==1||!Number.isSafeInteger(body.revision)||body.revision<0||
     !/^[a-f0-9]{32}$/.test(body.profileId)||!body.choices)throw fail(400,'請確認要儲存的社區。');
  const choices=checkedPreferences({0:body.choices},1)[0];
  const {points,poi,bounds}=await readAtlas(fetcher);
  const property=db.collection('properties').doc(body.ids[0]);
  return db.runTransaction(async tx=>{
    // Derive the community from the live listing. Never accept a client-provided name or address.
    const row=listing((await tx.get(property)).data(),points,false,'',bounds);
    const id=profileId(row);
    if(!id||id!==body.profileId)throw fail(409,'物件的社區已變動或無法確認，請更新地圖。');
    const ref=profileRef(db,id);
    const revision=(await tx.get(ref)).data()?.revision||0;
    if(revision!==body.revision)throw fail(409,'同事已更新這個社區，請更新地圖後核對新版。');
    const options=locationOptions(poi,row.xy);
    for(const [kind,value] of Object.entries(choices)){
      if(value!==false&&!options.some(place=>place.id===value&&place.kind===kind)){
        throw fail(400,kind+'地點已變動或超出社區範圍，請重新選擇。');
      }
    }
    const profile={choices,revision:revision+1};
    tx.set(ref,{...profile,community:row.community,updatedAt:now(),updatedBy:uid});
    return {id,...profile};
  });
}

function createAtlasHandler({getAdmin,authenticate,fetcher=fetch,now=Date.now}){
  return async function handle(req,res){
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    try{
      const view=req.query.view;
      const send=body=>res.status(200).json(body);
      let ids,agid,exact,amenities={};
      if(req.method==='GET'&&view==='tour'){
        const token=req.query.token;
        if(typeof token!=='string'||!/^[-_a-zA-Z0-9]{24}$/.test(token))throw fail(404,'地圖連結無效。');
        const snap=await getAdmin().firestore.collection('propertyMapShares').doc(token).get();
        const tour=snap.data();
        if(!tour||!Number.isFinite(tour.expiresAt)||tour.expiresAt<=now())throw fail(410,'分享連結已失效，請聯絡業務重新提供。');
        ({ids,agid,exact,amenities={}}=tour);
      }else if(req.method==='POST'&&['preview','tour','community'].includes(view)){
        const {uid}=await authenticate(req);
        const db=getAdmin().firestore;
        if(uid!==OWNER_UID&&!(await db.collection('colleagues').doc(uid).get()).exists)throw fail(403,'尚未開通 CRM。');
        ids=req.body?.ids;
        if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string'||!/^[-\w]{1,160}$/.test(id))||new Set(ids).size!==ids.length)throw fail(400,'請選取 1 至 100 筆物件。');
        if(view==='community')return send(await saveCommunityDefaults(db,uid,req.body,fetcher,now));
        exact=req.body.exact===true;
        agid=/^\d{1,12}$/.test(req.body.agid||'')?String(req.body.agid):'';
        if(view==='tour'){
          amenities=checkedPreferences(req.body.amenities,ids.length);
          const token=randomBytes(18).toString('base64url');
          const expiresAt=now()+expireAfter;
          await db.collection('propertyMapShares').doc(token).create({ids,exact,agid,expiresAt,ownerUid:uid,amenities});
          return send({token,expiresAt});
        }
      }else throw fail(405,'不支援的地圖操作。');
      const db=getAdmin().firestore;
      const [records,source]=await Promise.all([db.getAll(...ids.map(id=>db.collection('properties').doc(id))),readAtlas(fetcher)]);
      const {points,...map}=source;
      const items=records.map(s=>listing(s.data(),points,exact,agid,map.bounds));
      // Existing guest links always use their own snapshot, even after staff change a preset.
      if(view==='preview')await addCommunityDefaults(db,items,map.poi);
      const visible=Object.fromEntries(Object.entries(amenities).filter(([index])=>items[index]?.xy));
      return send({items,map,amenities:visible});
    }catch(error){
      const code=error.statusCode||503;
      return res.status(code).json({error:code===401?'請先登入 CRM。':code<500?error.message:'生活地圖暫時無法載入，請重試。'});
    }
  };
}
module.exports={readAtlas,listing,createAtlasHandler};
