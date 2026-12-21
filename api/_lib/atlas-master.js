const {communityKey,STARTER_MASTER}=require('../../src/lib/propertySurveyCommunities');
const {locationOptions}=require('../../src/lib/tourAmenityOptions');

// These are map labels and historical A7 master names, not new keys for saved staff choices.
const alternateNames=new Map([
  ['大亮・泊',['大亮．泊','大亮泊']],['名軒快樂家',['名軒']],['知森堂森木',['森木']]
]);
const mapAliases=new Map();
for(const [name,aliases] of alternateNames)for(const alias of [name,...aliases])mapAliases.set(communityKey(alias),name);
const atlasName=name=>mapAliases.get(communityKey(name));
function masterKeys(name){
  return [...new Set([name,...(alternateNames.get(name)||[])].map(communityKey))];
}
const starter=new Map(STARTER_MASTER.map(entry=>[communityKey(entry.name),entry]));
const aliases=new Map([
  ['文青國小','文青國中小'],['文青水公園','文青水園'],['文德黃昏市場','文德路黃昏市場']
]);
const normalize=value=>value.normalize('NFKC').toUpperCase().replace(/\s+/g,'');
const brands=new Map([['全聯','全聯'],['全聯福利中心','全聯'],['家樂福','家樂福'],
  ['全家','全家'],['全家便利商店','全家'],['7-ELEVEN','7-ELEVEN']]);
function findPlace(options,kind,text){
  let key=normalize(text);
  if(kind==='捷運'){
    key=key.replace(/桃園機場捷運|機場捷運|機捷|捷運/g,'').replace(/站$/,'');
    if(/^公車/.test(key)){
      kind='公車';
      key=normalize(text).replace(/^公車[-:]/,'公車');
    }
  }
  const brand=kind==='採買'&&brands.get(key);
  const target=aliases.get(key)||key;
  return options.find(place=>{
    if(place.kind!==kind)return false;
    const name=normalize(place.name);
    if(brand)return name.startsWith(brand);
    if(kind==='捷運'){
      const station=name.match(/^(A\d+)(.+)站$/);
      return station&&[station[1],station[2],station[1]+station[2]].includes(key);
    }
    return name===target;
  });
}

// Keep master suggestions separate from overrides. Only public map IDs go into a tour link.
function matchAmenities(values,options){
  const matches={},unmatched=[];
  for(const [field,kind] of [['school','學校'],['park','公園'],['market','採買'],['transport','捷運']]){
    const raw=values?.[field];
    if(typeof raw!=='string')continue;
    for(const part of raw.split(/[、，,；;／/\n]+/)){
      const text=part.trim();
      if(!text)continue;
      const place=findPlace(options,kind,text);
      if(!place){unmatched.push(text);continue;}
      const ids=matches[place.kind]??=[];
      if(!ids.includes(place.id))ids.push(place.id);
    }
  }
  return {matches,unmatched};
}

function attachMaster(row,masters,poi){
  const keys=masterKeys(row.community);
  const entry=keys.map(key=>masters.get(key)).find(Boolean)||starter.get(keys[0]);
  if(!entry?.values)return;
  const result=matchAmenities(entry.values,locationOptions(poi,row.xy));
  if(Object.keys(result.matches).length||result.unmatched.length)row.masterAmenities=result;
}
module.exports={atlasName,masterKeys,matchAmenities,attachMaster};
