const test=require('node:test');
const assert=require('node:assert/strict');
const {listing,createAtlasHandler}=require('../api/_lib/atlas-tour');
const {addressKey}=require('../api/_lib/atlas-address');
const points=[{n:'新潤翡麗',i:30,k:'社區',x:591,y:980}];
const p={title:'三房',address:'桃園市龜山區華亞三路３９巷９號十六樓',websitePublished:true,websiteUrl:'https://www.twhg.com.tw/buy/DE1?secret=yes',totalPrice:'1,250',notes:'private',owner:'never'};
test('door matching requires district and exact number, distinguishes subnumbers and floors',()=>{
  assert.equal(addressKey(p.address),'G華亞三路39巷9號');
  assert.equal(addressKey('龜山區華亞三路39巷9之3號8樓'),'G華亞三路39巷9之3號');
  assert.equal(addressKey('華亞三路39巷9號'),'');
  assert.equal(addressKey('龜山區華亞三路39巷'),'');
  assert.deepEqual(listing(p,points,true).xy,[579,978]);
  const hidden=listing(p,points,false,'06459');
  assert.deepEqual(hidden.xy,[591,980]);
  assert.equal(hidden.communityId,30);
  assert.equal(hidden.kind,'社區位置');
  assert.equal(hidden.price,1250);
  assert.equal(hidden.link,'https://www.twhg.com.tw/buy/DE1?agid=06459');
  assert.doesNotMatch(JSON.stringify(hidden),/secret|private|never|巷|樓|579/);
  const conflict=listing({...p,communityName:'智匯學'},points,false);
  assert.equal(conflict.kind,'路段示意');
  assert.equal(conflict.community,'');
  assert.equal(conflict.conflict,true);
  assert.equal(listing({...p,address:'高雄市前鎮區華亞三路39巷9號'},points,true).xy,null);
  assert.equal(listing({...p,title:'華亞三路39巷9號'},points,false).title,'新潤翡麗');
});
test('only staff create, random share token reads live selected listings in order, expires',async()=>{
  const shares={},properties={b:p,a:{title:'第二間',address:'桃園市龜山區華亞三路39巷9號'},c:{title:'excluded'}};
  const firestore={collection:name=>({doc:id=>({id,create:async data=>{shares[id]=data},get:async()=>({exists:id==='staff',data:()=>shares[id]})})}),getAll:async(...refs)=>refs.map(({id})=>({data:()=>properties[id]}))};
  const fetcher=async url=>({ok:true,text:async()=>url.endsWith('/geo.js')?'const A='+JSON.stringify({pts:points})+';':url.endsWith('shops.js')?'const SHOPS=[];':'const regionData={"labels":[["路",0,1]],"paths":{"primary":[]},"places":[]};'});
  let clock=0;
  const handler=createAtlasHandler({getAdmin:()=>({firestore}),fetcher,authenticate:async req=>({uid:req.uid}),now:()=>clock});
  async function call(method,query,body,uid='staff'){
    const res={setHeader(){},status(code){this.code=code;return this},json(data){this.body=data}};
    await handler({method,query,body,uid},res);return res;
  }
  const q={view:'tour'},body={ids:['b','a']};
  assert.equal((await call('POST',q,body,'other')).code,403);
  assert.equal((await call('POST',q,{ids:['../']})).code,400);
  assert.equal((await call('GET',{view:'preview'})).code,405);
  const preview=await call('POST',{view:'preview'},{...body,exact:true});
  assert.equal(preview.body.items[0].kind,'門牌位置');
  assert.deepEqual(shares,{});
  const {token}= (await call('POST',q,body)).body;
  assert.equal(token.length,24);
  assert.equal(shares[token].exact,false);
  const read=async()=>call('GET',{...q,token,exact:true,ids:['c']});
  const guest=await read();
  assert.equal(guest.body.items[0].kind,'社區位置');
  assert.deepEqual(guest.body.items.map(x=>x.title),['三房','第二間']);
  assert.doesNotMatch(JSON.stringify(guest.body),/staff|excluded|secret|private|never|巷|樓|579/);
  const amenities={0:{醫療:false,公園:'120,240|環保公園'},1:{學校:false}};
  const manual=(await call('POST',q,{...body,amenities})).body;
  const customer=()=>call('GET',{...q,token:manual.token});
  assert.deepEqual((await customer()).body.amenities,amenities);
  assert.equal((await call('POST',q,{...body,amenities:{2:{醫療:false}}})).code,400);
  assert.equal((await call('POST',q,{...body,amenities:{0:{地址:'private'}}})).code,400);
  properties.b={...p,totalPrice:1200};properties.a.status='sold';
  assert.deepEqual((await customer()).body.amenities,{0:amenities[0]});
  const live=(await read()).body.items;
  assert.equal(live[0].price,1200);
  assert.deepEqual(live[1],{title:'已停止銷售',unavailable:true});
  clock=30*86400000;
  assert.equal((await read()).code,410);
  assert.equal((await call('GET',{...q,token:'bad'})).code,404);
});

test('staff community choices follow the confirmed community across listings, not individual customers',async()=>{
  const store=new Map([['properties/one',p],['properties/two',{...p,address:'龜山區華亞三路39巷9號八樓'}],
    ['properties/other',{...p,address:'龜山區華亞三路',communityName:'其他社區'}],
    ['properties/conflict',{...p,communityName:'其他社區'}],['colleagues/user1',{}],['colleagues/user2',{}]]);
  function ref(path){
    return {path,get:async()=>({exists:store.has(path),data:()=>store.get(path)}),create:async value=>store.set(path,value)};
  }
  const db={collection:name=>({doc:id=>ref(name+'/'+id)}),getAll:(...refs)=>Promise.all(refs.map(r=>r.get())),
    runTransaction:async fn=>fn({get:r=>r.get(),set:(r,data)=>store.set(r.path,data)})};
  const pts=points.concat([{n:'其他社區',x:810,y:990,i:31,k:'社區'},{n:'公園甲',x:490,y:960,k:'地標'}]);
  const fetcher=async url=>({ok:true,text:()=>url.endsWith('/geo.js')?'const A='+JSON.stringify({pts})+';':url.endsWith('shops.js')?'const SHOPS=[];':'const regionData={"labels":[["路",0,1]],"paths":{"primary":[]},"places":[]};'});
  const handler=createAtlasHandler({getAdmin:()=>({firestore:db}),fetcher,authenticate:async req=>({uid:req.uid})});
  async function call(view,body,uid='user1',token){
    const res={setHeader(){},status(code){this.code=code;return this},json(value){this.body=value}};
    await handler({query:{view,token},method:token?'GET':'POST',uid,body},res);return res;
  }
  const read=async()=> (await call('preview',{ids:['one','two','other','conflict']},'user2')).body.items;
  const first=await read();
  const {id,revision}=first[0].amenityProfile;
  assert.equal(id,first[1].amenityProfile.id);
  assert.notEqual(id,first[2].amenityProfile.id);
  assert.equal(first[3].amenityProfile,undefined);
  const masterKey='propertySurveyCommunityMaster/'+id;
  store.set(masterKey,{name:'新潤翡麗',values:{transport:'體育大學捷運站',park:'公園甲',school:'未定位國小',security:'內部管理'}});
  const auto=await read();
  assert.deepEqual(auto[0].masterAmenities,{matches:{捷運:['950,1846|A7 體育大學站'],公園:['490,960|公園甲']},unmatched:['未定位國小']});
  assert.deepEqual(auto[1].masterAmenities,auto[0].masterAmenities);
  assert.equal(auto[2].masterAmenities,undefined);
  assert.equal(auto[3].masterAmenities,undefined);
  assert.doesNotMatch(JSON.stringify(auto),/內部管理/);
  store.get(masterKey).values.transport='A8 捷運站';
  assert.deepEqual((await read())[1].masterAmenities.matches.捷運,['-525,-274|A8 長庚醫院站']);
  const choices={公園:'490,960|公園甲',醫療:false};
  const save={ids:['one'],profileId:id,choices,revision};
  assert.equal((await call('community',save,'unknown')).code,403);
  assert.equal((await call('community',{...save,ids:['other']})).code,409);
  assert.equal((await call('community',{...save,ids:['conflict']})).code,409);
  assert.equal((await call('community',{...save,choices:{公園:'500,960|虛構地點'}})).code,400);
  assert.equal((await call('community',{...save,choices:{學校:choices.公園}})).code,400);
  const saved=await call('community',save);
  assert.deepEqual(saved.body,{id,revision:1,choices});
  assert.equal((await call('community',save,'user2')).code,409);
  const second=await read();
  assert.deepEqual(second[1].amenityProfile.choices,choices);
  assert.deepEqual(second[2].amenityProfile.choices,{});
  assert.doesNotMatch(JSON.stringify(second),/user1|updatedBy/);
  const link=await call('tour',{ids:['two'],amenities:{0:choices}});
  assert.equal((await call('community',{...save,revision:1,choices:{}},'user2')).code,200);
  assert.deepEqual((await read())[0].amenityProfile.choices,{});
  const guest=(await call('tour',null,null,link.body.token)).body;
  assert.equal(guest.items[0].amenityProfile,undefined);
  assert.equal(guest.items[0].masterAmenities,undefined);
  assert.deepEqual(guest.amenities[0],choices);
});

test('master entries resolve in field order, match A7 aliases, and keep unmatched places off the map',()=>{
  const {matchAmenities,masterKeys}=require('../api/_lib/atlas-master');
  const {locationOptions}=require('../src/lib/tourAmenityOptions');
  const opts=locationOptions([['文青國中小',10,0,'地標'],['樂善國小',20,0,'地標'],['公滯6',30,0,'地標'],
    ['全聯 文德店',30,0,'購物'],['全聯福利中心',190,0,'購物'],['全家 甲子店',15,0,'購物'],
    ['公車 樂善公園',10,10,'交通'],['樂善公園',2700,0,'地標'],['A7 體育大學站',300,10,'捷運'],
    ['A8 長庚醫院站',400,10,'捷運'],['文德路黃昏市場',60,10,'購物']],[0,0]);
  assert.deepEqual(matchAmenities({school:'樂善國小、文青國小／文青國中小',park:'公滯5、公滯６、樂善公園',
    market:'全聯福利中心、全家便利商店、文德黃昏市場',transport:'公車-樂善公園、林口交流道、機捷 Ａ７ 體育大學站'},opts),
    {matches:{學校:['20,0|樂善國小','10,0|文青國中小'],公園:['30,0|公滯6'],
      採買:['30,0|全聯 文德店','15,0|全家 甲子店','60,10|文德路黃昏市場'],公車:['10,10|公車 樂善公園'],捷運:['300,10|A7 體育大學站']},
      unmatched:['公滯5','樂善公園','林口交流道']});
  assert.deepEqual(matchAmenities({transport:'A8 捷運站'},opts).matches.捷運,['400,10|A8 長庚醫院站']);
  assert.deepEqual(matchAmenities({transport:'A7 長庚醫院站'},opts).matches,{});
  assert.ok(masterKeys('大亮・泊').includes('大亮泊'));
  assert.ok(masterKeys('知森堂森木').includes('森木'));
  assert.ok(masterKeys('名軒快樂家').includes('名軒'));
});

test('A7 reviewed map points preserve exact branches and distinguish generic names from verified locations',async()=>{
  const {readAtlas}=require('../api/_lib/atlas-tour');
  const {matchAmenities}=require('../api/_lib/atlas-master');
  const {locationOptions}=require('../src/lib/tourAmenityOptions');
  const fetcher=async url=>({ok:true,text:()=>url.endsWith('/geo.js')?'const A='+JSON.stringify({pts:points})+';':url.endsWith('shops.js')?'const SHOPS=[];':'const regionData={"labels":[["路",0,1]],"paths":{"primary":[]},"places":[]};'});
  const {poi}=await readAtlas(fetcher);
  const opts=locationOptions([...poi,['桃園市立大崗國民中學',-509,718,'地標'],['郵園公園',1624,1095,'地標'],
    ['全聯 文青店',1168,1994,'購物'],['全聯長慶三街',833,247,'購物'],['樂家康超市',1057,1944,'購物'],
    ['蝦皮店到店 龜山樂善智取店',679,1120,'購物'],['龜山黃昏市場',-1723,433,'購物']],[1323,631]);
  const {matches,unmatched}=matchAmenities({school:'大崗國中',park:'郵政物流園區形象公園、公滯5、公滯7、滯洪池公園',
    market:'全聯龜山文青店、全聯龜山長慶店、蝦皮、家樂福、龜山黃昏市場、A7讚市場',transport:'林口交流道、國道一號、林口B交流道'},opts);
  const names=kind=>matches[kind].map(id=>id.split('|')[1]);
  assert.deepEqual(names('學校'),['桃園市立大崗國民中學']);
  assert.deepEqual(names('公園'),['郵園公園','公滯5','公滯7']);
  assert.deepEqual(names('採買'),['全聯 文青店','全聯長慶三街','蝦皮店到店 龜山樂善智取店','樂家康超市','龜山黃昏市場']);
  assert.deepEqual(names('交流道'),['國1林口A交流道']);
  assert.deepEqual(unmatched,['滯洪池公園','A7讚市場','國道一號','林口B交流道']);
  assert.deepEqual(matchAmenities({transport:'國道一號'},opts,'智匯學').matches.交流道,matches.交流道);
  for(const o of opts.filter(p=>/蝦皮|公滯|交流道|黃昏市場|大崗/.test(p.name)))assert.ok(o.optIn);
});
