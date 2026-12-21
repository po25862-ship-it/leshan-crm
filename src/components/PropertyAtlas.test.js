import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import PropertyAtlas from './PropertyAtlas';
import {nearby,TOUR_ROOT} from '../lib/tourAtlas';
global.IS_REACT_ACT_ENVIRONMENT=true;
const token='A'.repeat(24);
const data={items:[{title:'第一間',community:'測試社區',communityId:30,xy:[10,10]},{title:'第二間',xy:[10,10]},{title:'第三間',xy:[660,600]}],map:{poi:[['加盟國小房仲店',12,10,'服務'],['公車 國小',10,14,'交通'],['樂善國小',10,170,'地標'],['全聯',660,590,'購物']]}};
const prev=global.fetch;
let host,root;
beforeEach(()=>{
  host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);
  global.fetch=jest.fn(async url=>({ok:true,json:async()=>url.endsWith('=tour')?{token}:data}));
});
afterEach(()=>{act(()=>root.unmount());host.remove();global.fetch=prev;});
test('同點可輪選。客人免登入，切換物件更新附近地點，不建立新連結',async()=>{
  await act(async()=>root.render(<PropertyAtlas token={token}/>));
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('token='+token),expect.objectContaining({method:'GET',headers:{}}));
  expect(host.querySelectorAll('.ta-pin')).toHaveLength(2);
  expect(host.querySelector('.ta-share')).toBeNull();
  expect(nearby(data.map.poi,[10,10])[0]).toMatchObject({name:'樂善國小',d:160});
  act(()=>host.querySelector('.ta-pin').click());
  expect(host.querySelector('.ta-life h4').textContent).toContain('第二間');
  act(()=>host.querySelectorAll('.ta-list button')[2].click());
  expect(host.querySelector('.ta-places').textContent).toContain('10 公尺');
  act(()=>host.querySelector('.ta-places button').click());
  expect(host.querySelector('iframe').src).toContain('#pin-');
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
test('分享預設不傳門牌點位，切換範圍會移除舊連結',async()=>{
  const onLink=jest.fn(),user={getIdToken:async()=>'auth'};
  await act(async()=>root.render(<PropertyAtlas properties={[{id:'1'},{id:'2'}]} onLink={onLink} user={user}/>));
  expect(global.fetch).toHaveBeenCalledTimes(1);
  await act(async()=>host.querySelector('.ta-primary').click());
  expect(onLink).toHaveBeenCalledWith(TOUR_ROOT+token);
  const req=global.fetch.mock.calls[1][1];
  expect(req.headers.Authorization).toBe('Bearer auth');
  expect(JSON.parse(req.body)).toEqual({ids:['1','2'],exact:false});
  await act(async()=>host.querySelector('input').click());
  expect(onLink).toHaveBeenLastCalledWith('');
  expect(JSON.parse(global.fetch.mock.calls[2][1].body).exact).toBe(true);
});

test('區位圖是預設頁面，業務內部檢視不直接提供門牌圖片匯出',async()=>{
  const user={getIdToken:async()=>'auth'};
  await act(async()=>root.render(<PropertyAtlas properties={[{id:'1'}]} user={user} internal/>));
  expect(host.querySelector('.ta-nav [aria-pressed=true]').textContent).toBe('物件區位圖');
  expect(host.querySelector('.ta-export')).toBeNull();
  await act(async()=>root.render(<PropertyAtlas properties={[{id:'1'}]} user={user}/>));
  expect(host.querySelector('.ta-export button').textContent).toBe('製作區位圖');
  expect(host.querySelector('.ta-legend').textContent).toContain('機場捷運');
});

test('每間獨立選擇、隱藏及恢復自動。調整時移除先前分享網址',async()=>{
  const onLink=jest.fn(),user={getIdToken:async()=>'auth'};
  const mockData={...data,map:{poi:[...data.map.poi,['文青國中小',10,200,'地標']]}};
  global.fetch.mockImplementation(async url=>({ok:true,json:async()=>url.endsWith('=tour')?{token}:mockData}));
  const props={properties:['a','b','c'].map(id=>({id})),onLink,user};
  await act(async()=>root.render(<PropertyAtlas {...props} tourUrl="old"/>));
  const hit=(selector,str)=>act(()=>[...host.querySelectorAll(selector+' button')].find(b=>b.textContent.includes(str)).click());
  hit('.ta-categories','學校');
  hit('.ta-options','文青國中小');
  expect(onLink).toHaveBeenCalledWith('');
  expect(host.querySelector('.ta-places').textContent).toContain('文青國中小');
  await act(async()=>root.render(<PropertyAtlas {...props}/>));
  hit('.ta-categories','採買');
  hit('.ta-choice','隱藏採買');
  expect(host.querySelector('.ta-places').textContent).not.toContain('全聯');
  hit('.ta-list','第二間');
  expect(host.querySelector('.ta-places').textContent).toContain('樂善國小');
  expect(host.querySelector('.ta-places').textContent).toContain('全聯');
  await act(async()=>host.querySelector('.ta-primary').click());
  expect(JSON.parse(global.fetch.mock.calls[1][1].body).amenities).toEqual({0:{學校:'10,200|文青國中小',採買:false}});
  hit('.ta-list','第一間');hit('.ta-picker','恢復自動');
  expect(host.querySelector('.ta-places').textContent).toContain('樂善國小');
});

test('客人依照儲存的地點選項瀏覽，無編輯控制',async()=>{
  global.fetch.mockImplementation(async()=>({ok:true,json:async()=>({...data,amenities:{0:{學校:false}}})}));
  await act(async()=>root.render(<PropertyAtlas token={token}/>));
  expect(host.querySelector('.ta-picker')).toBeNull();
  expect(host.querySelector('.ta-places').textContent).not.toContain('樂善國小');
});

test('同社區帶入、暫時調整、明確儲存共用，客人連結保留當下設定',async()=>{
  const profile={id:'shared',revision:2,choices:{學校:'10,200|文青國中小'}};
  const preview={items:data.items.map((row,i)=>i<2?{...row,community:'甲社區',amenityProfile:profile}:row),
    map:{poi:[...data.map.poi,['文青國中小',10,200,'地標']]}};
  global.fetch.mockImplementation(async(url,opts)=>({ok:true,json:async()=>url.endsWith('=community')?
    {id:'shared',revision:3,choices:JSON.parse(opts.body).choices}:url.endsWith('=tour')?{token}:preview}));
  const props={user:{getIdToken:async()=>'auth'},properties:['a','b','c'].map(id=>({id})),onLink:jest.fn()};
  await act(async()=>root.render(<PropertyAtlas {...props}/>));
  const picker=()=>host.querySelector('.ta-picker').textContent;
  const hit=async(selector,str)=>act(async()=>[...host.querySelectorAll(selector+' button')].find(b=>b.textContent.includes(str)).click());
  expect(picker()).toContain('文青國中小');
  await hit('.ta-picker','恢復自動');
  expect(picker()).toContain('樂善國小');
  await hit('.ta-community','套用店內設定');
  expect(picker()).toContain('文青國中小');
  await hit('.ta-categories','採買');
  await hit('.ta-choice','隱藏採買');
  expect(global.fetch).toHaveBeenCalledTimes(1);
  await hit('.ta-community','存為社區共用');
  const [url,opts]=global.fetch.mock.calls[1];
  expect(url).toContain('view=community');
  const choices={學校:'10,200|文青國中小',採買:false};
  expect(JSON.parse(opts.body)).toEqual({ids:['a'],profileId:'shared',revision:2,choices});
  await hit('.ta-list','第二間');
  expect(picker()).toContain('已隱藏');
  await hit('.ta-list','第三間');
  expect(host.querySelector('.ta-store')).toBeNull();
  await hit('.ta-share','建立連結');
  expect(JSON.parse(global.fetch.mock.calls[2][1].body).amenities).toEqual({0:choices,1:choices});
});

test('主檔只補未指定的類別，共用與隱藏優先，分享只含當下選項',async()=>{
  const profile={id:'shared',revision:1,choices:{採買:false}};
  const matches={學校:['10,200|文青國中小','10,170|樂善國小'],採買:['660,590|全聯'],公車:['11,22|公車 樂善公園']};
  const preview={items:[{...data.items[0],amenityProfile:profile,masterAmenities:{matches,unmatched:['公滯7']}}],
    map:{poi:[...data.map.poi,['文青國中小',10,200,'地標'],['公車 樂善公園',11,22,'交通']]}};
  global.fetch.mockImplementation(async(url,opts)=>({ok:true,json:async()=>url.endsWith('=community')?
    {id:'shared',revision:2,choices:JSON.parse(opts.body).choices}:url.endsWith('=tour')?{token}:preview}));
  await act(async()=>root.render(<PropertyAtlas user={{getIdToken:async()=>'auth'}} properties={[{id:'a'}]}/>));
  const hit=async(selector,str)=>act(async()=>[...host.querySelectorAll(selector+' button')].find(b=>b.textContent.includes(str)).click());
  expect(host.querySelector('.ta-categories').textContent).toContain('學校主檔文青國中小');
  expect(host.querySelector('.ta-places').textContent).toContain('公車 樂善公園');
  expect(host.querySelector('.ta-places').textContent).not.toMatch(/全聯|公滯7/);
  expect(host.querySelector('.ta-unmatched').textContent).toContain('公滯7');
  await hit('.ta-categories','學校');
  expect([...host.querySelectorAll('.ta-options span')].map(s=>s.textContent)).toEqual(['樂善國小 · 主檔','文青國中小 · 主檔']);
  await hit('.ta-options','樂善國小');
  await hit('.ta-community','存為社區共用');
  const choices={學校:'10,170|樂善國小',採買:false};
  expect(JSON.parse(global.fetch.mock.calls[1][1].body).choices).toEqual(choices);
  await hit('.ta-share','建立連結');
  expect(JSON.parse(global.fetch.mock.calls[2][1].body).amenities).toEqual({0:{...choices,公車:'11,22|公車 樂善公園'}});
  await hit('.ta-picker','恢復自動');
  expect(host.querySelector('.ta-places').textContent).toMatch(/文青國中小.*全聯/);
});

test('有交流道時可同時帶入機捷，待確認的市場只提示同事',async()=>{
  const matches={交流道:['-757,-884|國1林口A交流道'],捷運:['950,1846|A7 體育大學站']};
  const preview={items:[{...data.items[0],masterAmenities:{matches,unmatched:['A7讚市場']}}],
    map:{poi:[...data.map.poi,['國1林口A交流道',-757,-884,'交通'],['A7 體育大學站',950,1846,'捷運']]}};
  global.fetch.mockImplementation(async(url)=>({ok:true,json:async()=>url.endsWith('=tour')?{token}:preview}));
  await act(async()=>root.render(<PropertyAtlas user={{getIdToken:async()=>'auth'}} properties={[{id:'a'}]}/>));
  expect(host.querySelector('.ta-places').textContent).toMatch(/體育大學站.*國1林口A交流道/);
  expect(host.querySelector('.ta-unmatched').textContent).toContain('尚未確認開業');
  await act(async()=>host.querySelector('.ta-primary').click());
  expect(JSON.parse(global.fetch.mock.calls[1][1].body).amenities).toEqual({0:{交流道:matches.交流道[0],捷運:matches.捷運[0]}});
});
