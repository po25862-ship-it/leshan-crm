import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {Simulate} from 'react-dom/test-utils';
import PropertySurvey from './PropertySurvey';
import {prepareSurveyPhoto,renderSurveyCanvas} from '../lib/propertySurveyRender';

jest.mock('../AuthContext',()=>{const user={uid:'staff-a',getIdToken:async()=>'test-token'};return {useAuth:()=>({user})};});
let mockProperties=[],mockColleagues=[],mockStaffError=null;
jest.mock('../hooks/useCollection',()=>({useCollection:name=>name==='colleagues'?{items:mockColleagues,error:mockStaffError}:{items:mockProperties}}));
jest.mock('react-router-dom',()=>{const params=new URLSearchParams();return {useSearchParams:()=>[params]};});
jest.mock('../lib/propertySurveyRender',()=>({renderSurveyCanvas:jest.fn(async()=>({toDataURL:()=> 'data:image/png;base64,preview'})),prepareSurveyPhoto:jest.fn(),surveyPdf:jest.fn(),downloadSurvey:jest.fn()}));
jest.mock('../lib/propertySurveyWord',()=>({surveyWord:jest.fn()}));
let root,container,calls,failSave,mockCloudDefaults,mockCases,mockLoadedCase,mockCommunityMaster,mockCommunityPresets,mockCanManageCommunity;
beforeEach(()=>{
 global.IS_REACT_ACT_ENVIRONMENT=true;localStorage.clear();calls=[];failSave=false;renderSurveyCanvas.mockReset().mockResolvedValue({toDataURL:()=> 'data:image/png;base64,preview'});
 prepareSurveyPhoto.mockReset();
 mockCloudDefaults=null;mockCases=[];mockLoadedCase=null;
 mockCommunityMaster=undefined;mockCommunityPresets=[];mockCanManageCommunity=false;
 mockStaffError=null;mockColleagues=[{id:'staff-a',name:'測試甲',phone:'0900-000-001',branch:'樂善店'},{id:'staff-b',name:'測試乙',phone:'0900-000-002'},{id:'staff-c',name:'測試丙',phone:''},{id:'mTfncojmWcgx3XN3JYceTJFJtw03',name:'我會寫扣',phone:'0999'}];
 mockProperties=[{id:'crm-1',title:'CRM 兩房',listingNo:'DE02601414',communityName:'金捷市',area:'A7重劃區',address:'桃園市龜山區樂善二路１９３號',agentInfo:'董 韋 伶 03-3288283',totalPrice:858,floor:'3/6'},{id:'crm-2',title:'智匯學兩房',listingNo:'DD02404966',address:'桃園市龜山區牛角坡路',totalPrice:1588,floor:'8/15'}];
 global.fetch=jest.fn(async(url,options)=>{calls.push({url,options});if(options.method==='POST'){const body=JSON.parse(options.body);if(body.action==='save')return {ok:!failSave,json:async()=>failSave?{error:'儲存失敗測試'}:{ok:true,id:'a'.repeat(32),revision:1,updatedAt:1000}};if(body.action==='sales-defaults'){mockCloudDefaults=body.salesData;return {ok:true,json:async()=>({ok:true,salesDefaults:mockCloudDefaults})};}}
 return {ok:true,json:async()=>url.includes('?id=')?{record:mockLoadedCase}:{cases:mockCases,salesDefaults:mockCloudDefaults,communityMaster:mockCommunityMaster,communityDefaults:mockCommunityPresets,canManageCommunityMaster:mockCanManageCommunity}};});
 container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);
});
afterEach(()=>{act(()=>root.unmount());container.remove();});
const button=text=>[...container.querySelectorAll('button')].find(e=>e.getAttribute('aria-label')===text||e.textContent===text);
const edit=(id,value)=>act(()=>Simulate.change(container.querySelector('#'+id),{target:{value}}));
const search=value=>act(()=>{const input=container.querySelector('[aria-label="選擇 CRM 物件"]');Simulate.focus(input);Simulate.change(input,{target:{value}});});
const choose=id=>act(()=>[...container.querySelectorAll('[role="option"]')].find(el=>el.textContent.includes(id)).click());
const searchCommunity=value=>act(()=>{const input=container.querySelector('.survey-community input[role="combobox"]');Simulate.focus(input);Simulate.change(input,{target:{value}});});
test('selecting a community fills its available defaults, keeps an edited date, and saves only community fields',async()=>{
  await act(async()=>root.render(<PropertySurvey/>));
  const existingFetch=global.fetch;
  let saved;
  global.fetch=jest.fn((url,options)=>{
    const body=options?.body&&JSON.parse(options.body);
    if(body?.action==='community-default'){
      saved=body.preset;
      return Promise.resolve({ok:true,json:async()=>({communityDefaults:[saved]})});
    }
    return existingFetch(url,options);
  });
  edit('survey-completion_date','單案核對日');
  searchCommunity('甲子園');
  choose('竹城甲子園');
  expect(container.querySelector('#survey-school').value).toContain('樂善國小');
  expect(container.querySelector('#survey-completion_date').value).toBe('單案核對日');
  await act(async()=>button('儲存為我的社區預設').click());
  expect(saved).toMatchObject({name:'竹城甲子園',values:{park:'樂善公園',completion_date:'單案核對日'}});
  expect(Object.keys(saved.values)).toHaveLength(8);
  expect(button('更新我的社區預設')).toBeTruthy();
});
test('shared community data takes precedence and switching towers updates the editable date without publishing case changes',async()=>{
  mockCommunityMaster=[{name:'金捷市',values:{school:'店內共用學校',park:'共用公園'},towers:[{name:'甲棟',completionDate:'2021/01/01'},{name:'乙棟',completionDate:'2022/02/02'}],revision:1}];
  mockCommunityPresets=[{name:'金捷市',values:{school:'個人預設學校',completion_date:'2010/01/01'}}];
  await act(async()=>root.render(<PropertySurvey/>));
  edit('survey-case_name','棟別測試');
  searchCommunity('金捷');
  choose('金捷市');
  expect(container.querySelector('#survey-school').value).toBe('店內共用學校');
  expect(container.querySelector('#survey-completion_date').value).toBe('');
  expect(button('維護社區主檔')).toBeUndefined();
  const setTower=value=>act(()=>Simulate.change(container.querySelector('.survey-community-tower select'),{target:{value}}));
  setTower('甲棟');
  expect(container.querySelector('#survey-completion_date').value).toBe('2021/01/01');
  setTower('乙棟');
  expect(container.querySelector('#survey-completion_date').value).toBe('2022/02/02');
  edit('survey-completion_date','2022/02/03');
  await act(async()=>button('儲存案件').click());
  const posts=calls.filter(call=>call.options.method==='POST').map(call=>JSON.parse(call.options.body));
  expect(posts.map(post=>post.action)).toEqual(['save']);
  expect(posts[0].record.salesData).toMatchObject({community_name:'鴻築金捷市',community_tower:'乙棟',completion_date:'2022/02/03'});
  expect(posts[0].record.communityAppliedValues.completion_date).toBeUndefined();
});
test('the owner can save an additional tower without using the individual case date',async()=>{
  mockCanManageCommunity=true;
  const request=global.fetch;
  let saved;
  global.fetch=jest.fn((url,options)=>{
    const body=options?.body&&JSON.parse(options.body);
    if(body?.action==='community-master'){
      saved=body.entry;
      return Promise.resolve({ok:true,json:async()=>({entry:{...saved,revision:saved.revision+1}})});
    }
    return request(url,options);
  });
  await act(async()=>root.render(<PropertySurvey/>));
  edit('survey-completion_date','單案核對日');
  searchCommunity('甲子園');
  choose('竹城甲子園');
  act(()=>button('維護社區主檔').click());
  act(()=>button('新增棟別').click());
  const editor=container.querySelector('.survey-master-editor');
  const [name,date]=[...editor.querySelectorAll('.survey-tower-row input')].slice(-2);
  act(()=>Simulate.change(name,{target:{value:'B棟'}}));
  act(()=>Simulate.change(date,{target:{value:'民國111年5月2日'}}));
  await act(async()=>Simulate.submit(editor));
  expect(saved.revision).toBe(0);
  expect(saved.towers).toEqual([{name:'A棟',completionDate:'民國110年11月19日'},{name:'B棟',completionDate:'民國111年5月2日'}]);
  expect(saved.values.completion_date).toBeUndefined();
  expect(container.querySelector('#survey-completion_date').value).toBe('單案核對日');
  expect(container.querySelector('.survey-master-editor')).toBeNull();
  expect([...container.querySelectorAll('.survey-community-tower option')].map(option=>option.value)).toEqual(['','A棟','B棟']);
});
test('selecting a font and marking a selling point updates the preview and persists both choices',async()=>{
  await act(async()=>root.render(<PropertySurvey/>));
  edit('survey-case_name','排版測試');
  edit('survey-points','1. 邊間採光\n2. 雙衛浴開窗');
  act(()=>button('雙衛浴開窗').click());
  await act(async()=>{
    const details=container.querySelectorAll('.survey-colors')[1];
    details.open=true;
    Simulate.toggle(details);
  });
  const [font,size,spacing,heading,priceLabel,price]=['font','sizePercent','lineSpacing','headingFont','priceLabelFont','priceFont'].map(field=>container.querySelector('#survey-font-'+field));
  expect([...font.options].map(option=>option.value)).toEqual(expect.arrayContaining(['mantou','maoken','genseki','sugar']));
  act(()=>Simulate.change(font,{target:{value:'round'}}));
  act(()=>Simulate.change(size,{target:{value:'110'}}));
  act(()=>Simulate.change(spacing,{target:{value:'1.4'}}));
  act(()=>Simulate.change(heading,{target:{value:'genseki'}}));
  act(()=>Simulate.change(priceLabel,{target:{value:'maoken'}}));
  act(()=>Simulate.change(price,{target:{value:'mantou'}}));
  await act(async()=>button('產生／更新預覽').click());
  const {record}=JSON.parse(calls.find(call=>call.options.method==='POST').options.body);
  expect(record.typography).toEqual({font:'round',headingFont:'genseki',priceLabelFont:'maoken',priceFont:'mantou',sizePercent:110,lineSpacing:1.4,bold:true});
  expect(record.sellingPointEmphasis).toEqual(['雙衛浴開窗']);
  expect(renderSurveyCanvas).toHaveBeenCalledWith(expect.objectContaining({typography:record.typography,sellingPointEmphasis:record.sellingPointEmphasis}));
});
test('color changes reach cloud save and rendering, invalidate old previews and survive CRM import',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','配色測試');
 act(()=>button('沉穩藍').click());edit('survey-color-textColor','#112233');edit('survey-color-panelColor','#f0eedd');
 edit('survey-color-priceLabelColor','#d46729');edit('survey-color-priceColor','#ad1e15');
 await act(async()=>button('產生／更新預覽').click());
 const payload=JSON.parse(calls.find(c=>c.options.method==='POST').options.body);
 expect(payload.record.appearance).toEqual(expect.objectContaining({textColor:'#112233',headingColor:'#245478',priceLabelColor:'#d46729',priceColor:'#ad1e15',panelColor:'#f0eedd'}));
 expect(renderSurveyCanvas).toHaveBeenLastCalledWith(expect.objectContaining({appearance:payload.record.appearance}));
 edit('survey-color-accentColor','#882211');expect(container.querySelector('.survey-preview img')).toBeNull();
 act(()=>button('物調資料').click());window.confirm=jest.fn(()=>true);search('CRM');choose('CRM 兩房');act(()=>button('帶入物件').click());
 expect(container.querySelector('#survey-color-textColor').value).toBe('#112233');
 act(()=>button('新案件').click());expect(container.querySelector('#survey-color-panelColor').value).toBe('#f0eedd');
 act(()=>button('恢復預設配色').click());expect(container.querySelector('#survey-color-textColor').value).toBe('#182431');
});
test('loading an older saved case restores the standard colors instead of leaking another case palette',async()=>{
 mockCases=[{id:'a'.repeat(32),case_name:'舊案件'}];mockLoadedCase={id:'a'.repeat(32),revision:1,salesData:{case_name:'舊案件'}};
 await act(async()=>root.render(<PropertySurvey/>));edit('survey-color-textColor','#112233');
 act(()=>button('案件記錄').click());window.confirm=jest.fn(()=>true);await act(async()=>button('載入編輯').click());
 expect(container.querySelector('#survey-color-textColor').value).toBe('#182431');expect(container.querySelector('#survey-case_name').value).toBe('舊案件');
});
test('preview saves the complete case before rendering and editing removes obsolete images',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','雲端測試');edit('survey-sale_floor','3');edit('survey-points','1. 生活機能方便');
 await act(async()=>button('產生／更新預覽').click());
 const post=calls.find(c=>c.options.method==='POST'),body=JSON.parse(post.options.body);
 expect(post.options.headers.Authorization).toBe('Bearer test-token');expect(body.action).toBe('save');expect(body.record.salesData.case_name).toBe('雲端測試');
 expect(body.record.sellingPointsText).toBe('1. 生活機能方便');expect(renderSurveyCanvas).toHaveBeenCalledWith(expect.objectContaining({id:'a'.repeat(32),revision:1}));
 expect(container.querySelector('.survey-preview img')).not.toBeNull();
 act(()=>button('物調資料').click());edit('survey-sale_floor','4');act(()=>button('預覽圖').click());expect(container.querySelector('.survey-preview img')).toBeNull();
});
test('failed cloud save stops preview and reports the failure',async()=>{
 failSave=true;await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','失敗案');await act(async()=>button('產生／更新預覽').click());
 expect(renderSurveyCanvas).not.toHaveBeenCalled();expect(container.querySelector('[role="alert"]').textContent).toContain('儲存失敗測試');expect(button('產生／更新預覽').disabled).toBe(false);
});
test('direct print waits for the saved preview to decode, reuses it, and renders new changes',async()=>{
 const decode=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'decode');
 let finishImage;
 const decodeImage=jest.fn().mockImplementationOnce(()=>new Promise(resolve=>{finishImage=resolve;})).mockResolvedValue(undefined);
 Object.defineProperty(HTMLImageElement.prototype,'decode',{configurable:true,value:decodeImage});
 const print=jest.spyOn(window,'print').mockImplementation(()=>{});
 try{
  await act(async()=>root.render(<PropertySurvey/>));
  edit('survey-case_name','列印測試');edit('survey-sale_floor','3');
  await act(async()=>button('列印物調').click());
  expect(button('列印物調').disabled).toBe(true);
  expect(print).not.toHaveBeenCalled();
  expect(document.body.querySelector(':scope > .survey-print-sheet img').getAttribute('src')).toBe('data:image/png;base64,preview');
  await act(async()=>finishImage());
  expect(print).toHaveBeenCalledTimes(1);
  expect(button('列印物調').disabled).toBe(false);
  await act(async()=>button('列印物調').click());
  expect(print).toHaveBeenCalledTimes(2);
  expect(renderSurveyCanvas).toHaveBeenCalledTimes(1);
  edit('survey-sale_floor','4');
  expect(document.body.querySelector('.survey-print-sheet')).toBeNull();
  await act(async()=>button('列印物調').click());
  const saveCalls=calls.filter(call=>call.options.method==='POST').map(call=>JSON.parse(call.options.body)).filter(body=>body.action==='save');
  expect(saveCalls.map(body=>body.record.salesData.sale_floor)).toEqual(['3','4']);
  expect(renderSurveyCanvas).toHaveBeenLastCalledWith(expect.objectContaining({salesData:expect.objectContaining({sale_floor:'4'})}));
  expect(print).toHaveBeenCalledTimes(3);
 }finally{
  print.mockRestore();
  if(decode)Object.defineProperty(HTMLImageElement.prototype,'decode',decode);
  else delete HTMLImageElement.prototype.decode;
 }
});
test('direct print stops when the current survey cannot be saved',async()=>{
 const print=jest.spyOn(window,'print').mockImplementation(()=>{});
 try{
  failSave=true;await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','無法儲存');
  await act(async()=>button('列印物調').click());
  expect(print).not.toHaveBeenCalled();
  expect(renderSurveyCanvas).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]').textContent).toContain('儲存失敗測試');
 }finally{print.mockRestore();}
});
test('saving gives immediate busy feedback, blocks duplicate clicks and confirms only a successful response',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','防止重複儲存');
 const original=global.fetch;let finish;
 global.fetch=jest.fn((url,options)=>options?.method==='POST'&&JSON.parse(options.body).action==='save'?new Promise(resolve=>{finish=resolve;}):original(url,options));
 act(()=>{button('儲存案件').click();button('儲存案件').click();});
 await act(async()=>{});
 expect(global.fetch.mock.calls.filter(([,opts])=>opts?.method==='POST'&&JSON.parse(opts.body).action==='save')).toHaveLength(1);
 expect(button('儲存案件').getAttribute('aria-busy')).toBe('true');expect(button('儲存案件').textContent).toContain('儲存中');
 await act(async()=>finish({ok:true,json:async()=>({ok:true,id:'a'.repeat(32),revision:1,updatedAt:1000})}));
 expect(button('儲存案件').getAttribute('data-state')).toBe('success');expect(button('儲存案件').textContent).toBe('已儲存');
 expect(button('儲存案件').disabled).toBe(false);
});
test('mobile toolbar includes direct print and offers all export formats inside Downloads',async()=>{
 const width=window.innerWidth;
 try{
  window.innerWidth=390;await act(async()=>root.render(<PropertySurvey/>));
  const toolbar=container.querySelector('.survey-toolbar-main');
  expect(toolbar.querySelectorAll(':scope > button')).toHaveLength(3);
  expect(button('產生／更新預覽').textContent).toBe('預覽');expect(button('儲存案件').textContent).toBe('儲存');
  expect(button('列印物調').textContent).toBe('列印');
  const menu=toolbar.querySelector('details');expect(menu.querySelector('summary').textContent).toBe('下載');
  expect([...menu.querySelectorAll('button')].map(el=>el.textContent)).toEqual(['下載 Word','下載 PDF','下載 JPG']);
  act(()=>{window.innerWidth=1280;window.dispatchEvent(new Event('resize'));});
  expect(container.querySelector('.survey-download-menu')).toBeNull();expect(button('下載 PDF')).toBeTruthy();
 }finally{window.innerWidth=width;}
});
test('CRM import brings in values and separates floor/total floors',async()=>{
 mockCommunityMaster=[{name:'鴻築金捷市',values:{school:'社區學校'},towers:[{name:'A棟',completionDate:'2022/01/01'}],revision:1}];
 await act(async()=>root.render(<PropertySurvey/>));search('CRM');choose('CRM 兩房');act(()=>button('帶入物件').click());
 expect(container.querySelector('#survey-case_name').value).toBe('CRM 兩房');expect(container.querySelector('#survey-sale_floor').value).toBe('3');expect(container.querySelector('#survey-total_floors').value).toBe('6');
 expect(container.querySelector('#survey-school').value).toBe('社區學校');
 expect(container.querySelector('#survey-completion_date').value).toBe('');
});
test('CRM picker searches normalized IDs, communities, addresses, agents and multiple keywords locally',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));const initialCalls=calls.length;
 for(const keyword of ['ｄｅ０２６０１４１４','金捷市 193','董韋伶','a7']){
  search(keyword);const options=[...container.querySelectorAll('[role="option"]')];
  expect(options).toHaveLength(1);expect(options[0].textContent).toContain('DE02601414');
 }
 search('牛角坡路');expect(container.querySelector('[role="option"]').textContent).toContain('智匯學');
 expect(calls).toHaveLength(initialCalls);
 expect(container.querySelector('#survey-case_name').value).toBe('');
});
test('typing another keyword clears the previous selection and cannot import the old property',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));search('DE02601414');choose('DE02601414');expect(button('帶入物件').disabled).toBe(false);
 edit('survey-case_name','保留我手動填寫的物調');search('不存在的案件');
 expect(container.querySelectorAll('[role="option"]')).toHaveLength(0);expect(container.textContent).toContain('沒有相符選項');
 expect(button('帶入物件').disabled).toBe(true);act(()=>button('帶入物件').click());
 expect(container.querySelector('#survey-case_name').value).toBe('保留我手動填寫的物調');
});
test('search finds a property beyond the initially visible choices and Enter selects it',async()=>{
 mockProperties=[...Array.from({length:100},(_,i)=>({id:'other-'+i,title:'其他案件'+i})),...mockProperties];
 await act(async()=>root.render(<PropertySurvey/>));search('');expect(container.querySelectorAll('[role="option"]')).toHaveLength(80);
 search('DD02404966');expect(container.querySelectorAll('[role="option"]')).toHaveLength(1);
 act(()=>Simulate.keyDown(container.querySelector('[aria-label="選擇 CRM 物件"]'),{key:'Enter'}));
 expect(button('帶入物件').disabled).toBe(false);act(()=>button('帶入物件').click());
 expect(container.querySelector('#survey-case_name').value).toBe('智匯學兩房');
});
const innerPhoto='data:image/jpeg;base64,bmV3cGhvdG8=';
const jpg=()=>new File(['photo'],'photo.jpg',{type:'image/jpeg'});
const drop=file=>Simulate.drop(container.querySelector('.survey-photo-drop'),{dataTransfer:{files:[file]}});
test('photo processing shows local progress, allows text edits, and preserves those edits when the image finishes',async()=>{
 let finish;prepareSurveyPhoto.mockImplementation((file,{onStage})=>{onStage('正在縮小照片…');return new Promise(resolve=>{finish=resolve;});});
 await act(async()=>root.render(<PropertySurvey/>));await act(async()=>drop(jpg()));
 expect(container.querySelector('.survey-photo-progress').textContent).toContain('正在縮小照片');
 expect(container.querySelector('.survey-edit').disabled).toBe(false);expect(button('儲存案件').disabled).toBe(true);
 edit('survey-case_name','照片處理時補上的案名');await act(async()=>finish(innerPhoto));
 expect(container.querySelector('.survey-photo-drop img').getAttribute('src')).toBe(innerPhoto);
 expect(container.querySelector('#survey-case_name').value).toBe('照片處理時補上的案名');expect(button('儲存案件').disabled).toBe(false);
 expect(calls.some(c=>c.options.method==='POST')).toBe(false);
});
test('photo failure preserves the previous image and allows retrying the same file',async()=>{
 const original='data:image/jpeg;base64,b2xkcGhvdG8=';
 localStorage.setItem('leshan-survey-draft-staff-a',JSON.stringify({salesData:{case_name:'原有案件'},floorplanBase64:original}));
 prepareSurveyPhoto.mockRejectedValueOnce(new Error('照片處理逾時')).mockResolvedValueOnce(innerPhoto);
 await act(async()=>root.render(<PropertySurvey/>));await act(async()=>drop(jpg()));
 expect(container.querySelector('.survey-photo-drop [role=alert]').textContent).toContain('逾時');expect(container.querySelector('.survey-photo-drop img').getAttribute('src')).toBe(original);
 expect(button('儲存案件').disabled).toBe(false);await act(async()=>button('重試這張照片').click());
 expect(container.querySelector('.survey-photo-drop img').getAttribute('src')).toBe(innerPhoto);expect(container.querySelector('#survey-case_name').value).toBe('原有案件');
});
test('cancel unlocks the editor immediately and a late cancelled result cannot replace a newer photo or unlock its job',async()=>{
 const finish=[];prepareSurveyPhoto.mockImplementation(()=>new Promise(resolve=>finish.push(resolve)));
 await act(async()=>root.render(<PropertySurvey/>));await act(async()=>drop(jpg()));
 act(()=>container.querySelector('[aria-label="取消內頁照片處理"]').click());expect(button('儲存案件').disabled).toBe(false);
 await act(async()=>drop(jpg()));await act(async()=>finish[0]('data:image/jpeg;base64,Y2FuY2VsbGVk'));
 expect(container.querySelector('.survey-photo-drop img')).toBeNull();expect(button('儲存案件').disabled).toBe(true);
 await act(async()=>finish[1](innerPhoto));expect(container.querySelector('.survey-photo-drop img').getAttribute('src')).toBe(innerPhoto);expect(button('儲存案件').disabled).toBe(false);
});
test('the file picker accepts HEIC and dropped links cannot start an image job',async()=>{
 prepareSurveyPhoto.mockResolvedValue(innerPhoto);await act(async()=>root.render(<PropertySurvey/>));
 const input=container.querySelector('[aria-label="選擇內頁照片"]'),heic=new File(['heic'],'IMG.HEIC',{type:'image/heic'});
 expect(input.accept).toContain('.heic');await act(async()=>Simulate.change(input,{target:{files:[heic],value:''}}));
 expect(prepareSurveyPhoto).toHaveBeenCalledWith(heic,expect.objectContaining({signal:expect.anything(),onStage:expect.any(Function)}));
 prepareSurveyPhoto.mockClear();act(()=>Simulate.drop(container.querySelector('.survey-photo-drop'),{dataTransfer:{files:[]}}));
 expect(prepareSurveyPhoto).not.toHaveBeenCalled();expect(container.querySelector('.survey-photo-drop [role=alert]').textContent).toContain('網頁連結');
});
test('starting a new case clears a failed photo retry so the old photo cannot be attached to the new case',async()=>{
 prepareSurveyPhoto.mockRejectedValue(new Error('照片處理逾時'));await act(async()=>root.render(<PropertySurvey/>));await act(async()=>drop(jpg()));
 expect(button('重試這張照片')).toBeDefined();act(()=>button('新案件').click());
 expect(button('重試這張照片')).toBeUndefined();expect(container.querySelector('.survey-photo-drop [role=alert]')).toBeNull();
});
test('dragged file items work even when the browser supplies no FileList; folders are rejected',async()=>{
 prepareSurveyPhoto.mockResolvedValue(innerPhoto);await act(async()=>root.render(<PropertySurvey/>));const file=jpg();
 await act(async()=>Simulate.drop(container.querySelector('.survey-photo-drop'),{dataTransfer:{files:[],items:[{kind:'file',getAsFile:()=>file}]}}));
 expect(prepareSurveyPhoto).toHaveBeenCalledWith(file,expect.anything());prepareSurveyPhoto.mockClear();
 act(()=>Simulate.drop(container.querySelector('.survey-photo-drop'),{dataTransfer:{files:[],items:[{kind:'file',webkitGetAsEntry:()=>({isDirectory:true})}]}}));
 expect(prepareSurveyPhoto).not.toHaveBeenCalled();expect(container.querySelector('.survey-photo-drop [role=alert]').textContent).toContain('資料夾');
});
const chooseReps=count=>act(()=>Simulate.change(container.querySelector(`input[name="survey-sales-rep-count"][value="${count}"]`)));
test('rep count shows up to three editable contacts, keeps hidden entries and saves only the selected display count',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','三人共同服務');
 expect(container.querySelector('input[name="survey-sales-rep-count"]:checked').value).toBe('1');expect(container.querySelector('#survey-sales_rep_2')).toBeNull();
 edit('survey-sales_rep','第一位');edit('survey-sales_rep_phone','0900000001');chooseReps(3);
 edit('survey-sales_rep_2','第二位');edit('survey-sales_rep_phone_2','0900000002');edit('survey-sales_rep_3','第三位');edit('survey-sales_rep_phone_3','0900000003');
 expect(container.querySelectorAll('.survey-sales-contacts>fieldset')).toHaveLength(3);
 chooseReps(1);expect(container.querySelector('#survey-sales_rep_3')).toBeNull();chooseReps(3);expect(container.querySelector('#survey-sales_rep_3').value).toBe('第三位');
 chooseReps(2);await act(async()=>button('產生／更新預覽').click());
 const body=JSON.parse(calls.find(c=>c.options.method==='POST').options.body);expect(body.record.salesData).toMatchObject({sales_rep_count:'2',sales_rep:'第一位',sales_rep_2:'第二位',sales_rep_3:'第三位'});
 expect(renderSurveyCanvas).toHaveBeenCalledWith(expect.objectContaining({salesData:expect.objectContaining({sales_rep_count:'2',sales_rep_phone_2:'0900000002'})}));
});
test('new cases and CRM imports retain the chosen team while old drafts remain editable with one contact',async()=>{
 const confirm=jest.spyOn(window,'confirm').mockReturnValue(true);
 localStorage.setItem('leshan-survey-draft-staff-a',JSON.stringify({salesData:{case_name:'舊案件',sales_rep:'原有業務'}}));
 await act(async()=>root.render(<PropertySurvey/>));expect(container.querySelector('#survey-sales_rep').value).toBe('原有業務');
 chooseReps(3);edit('survey-sales_rep_2','第二位');edit('survey-sales_rep_3','第三位');act(()=>button('新案件').click());
 expect(container.querySelector('#survey-case_name').value).toBe('');expect(container.querySelector('#survey-sales_rep_3').value).toBe('第三位');
 search('CRM');choose('CRM 兩房');act(()=>button('帶入物件').click());
 expect(container.querySelector('input[name="survey-sales-rep-count"]:checked').value).toBe('3');expect(container.querySelector('#survey-sales_rep_2').value).toBe('第二位');
 confirm.mockRestore();
});
const staffSearch=(index,query)=>act(()=>{const input=container.querySelector(`[aria-label="第 ${index} 位業務：店內同事"]`);Simulate.focus(input);Simulate.change(input,{target:{value:query}});});
test('all three rep slots select colleagues locally and bring in the matching phone; manual edits remain possible',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','名冊帶入');chooseReps(3);const initialCalls=calls.length;
 staffSearch(1,'0900-000-001');choose('測試甲');staffSearch(2,'測試乙');choose('測試乙');staffSearch(3,'測試丙');choose('測試丙');
 expect(container.querySelector('#survey-sales_rep').value).toBe('測試甲');expect(container.querySelector('#survey-sales_rep_phone').value).toBe('0900-000-001');
 expect(container.querySelector('#survey-sales_rep_2').value).toBe('測試乙');expect(container.querySelector('#survey-sales_rep_phone_2').value).toBe('0900-000-002');
 expect(container.querySelector('#survey-sales_rep_3').value).toBe('測試丙');expect(calls).toHaveLength(initialCalls);
 edit('survey-sales_rep_phone_3','0900-000-003');await act(async()=>button('儲存案件').click());
 expect(JSON.parse(calls.find(c=>c.options.method==='POST').options.body).record.salesData).toMatchObject({sales_rep:'測試甲',sales_rep_phone:'0900-000-001',sales_rep_2:'測試乙',sales_rep_phone_2:'0900-000-002',sales_rep_3:'測試丙',sales_rep_phone_3:'0900-000-003'});
});
test('choosing a colleague without a phone clears the old phone, hidden accounts are excluded, and unsuccessful searches do not replace contacts',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));edit('survey-sales_rep','原有業務');edit('survey-sales_rep_phone','舊電話');
 staffSearch(1,'我會寫扣');expect(container.querySelectorAll('[role="option"]')).toHaveLength(0);expect(container.querySelector('#survey-sales_rep_phone').value).toBe('舊電話');
 staffSearch(1,'測試丙');choose('測試丙');expect(container.querySelector('#survey-sales_rep_phone').value).toBe('');
});
test('directory failures retain manual contact editing',async()=>{
 mockStaffError=new Error('directory unavailable');mockColleagues=[];await act(async()=>root.render(<PropertySurvey/>));
 expect(container.textContent).toContain('名冊暫時無法讀取');edit('survey-sales_rep','自行輸入');edit('survey-sales_rep_phone','0900123456');
 expect(container.querySelector('#survey-sales_rep').value).toBe('自行輸入');
});
const areaFields=common=>({total_ping:'54.59',parking_area_ping:'11.01',main_area_ping:'27.36',attached_area_ping:'3.18',common_area_ping:common});
test('public area ratio detects gross and net common areas without double subtraction, and saves the computed value',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','公設自動換算');
 for(const [key,value] of Object.entries(areaFields('24.05')))edit('survey-'+key,value);
 const ratioInput=()=>container.querySelector('#survey-common_ratio_percent');expect(ratioInput().readOnly).toBe(true);expect(ratioInput().value).toBe('29.92');
 expect(container.querySelector('#survey-ratio-hint').textContent).toContain('公設含車位');
 edit('survey-common_area_ping','13.04');expect(ratioInput().value).toBe('29.92');expect(container.querySelector('#survey-ratio-hint').textContent).toContain('不再重複扣除');
 await act(async()=>button('儲存案件').click());expect(JSON.parse(calls.find(c=>c.options.method==='POST').options.body).record.salesData).toMatchObject({common_ratio_percent:'29.92',common_ratio_mode:'auto'});
});
test('an unverified automatic ratio cannot reuse an old result; users can confirm its basis or preserve an explicit manual value',async()=>{
 await act(async()=>root.render(<PropertySurvey/>));for(const [key,value] of Object.entries(areaFields('24.05')))edit('survey-'+key,value);
 expect(container.querySelector('#survey-common_ratio_percent').value).toBe('29.92');edit('survey-main_area_ping','');
 expect(container.querySelector('#survey-common_ratio_percent').value).toBe('');expect(container.querySelector('#survey-ratio-hint').textContent).toContain('還不能判斷');
 edit('survey-common-basis','including-parking');expect(container.querySelector('#survey-common_ratio_percent').value).toBe('29.92');
 edit('survey-ratio-mode','manual');expect(container.querySelector('#survey-common_ratio_percent').readOnly).toBe(false);edit('survey-common_ratio_percent','30.5');
 expect(container.querySelector('#survey-common_ratio_percent').value).toBe('30.5');edit('survey-ratio-mode','auto');edit('survey-parking_area_ping','');
 expect(container.querySelector('#survey-common_ratio_percent').value).toBe('');expect(container.querySelector('#survey-ratio-hint').textContent).toContain('無車位請填 0');
});
test('chosen reps are remembered without saving a case and restored from the account on another fresh session',async()=>{
 jest.useFakeTimers();try{
  await act(async()=>root.render(<PropertySurvey/>));chooseReps(3);staffSearch(1,'測試甲');choose('測試甲');staffSearch(2,'測試乙');choose('測試乙');edit('survey-sales_rep_3','第三位');edit('survey-sales_rep_phone_3','0900000003');
  await act(async()=>jest.advanceTimersByTime(600));expect(mockCloudDefaults).toMatchObject({sales_rep_count:'3',sales_rep:'測試甲',sales_rep_2:'測試乙',sales_rep_3:'第三位'});
  expect(calls.filter(c=>c.options.method==='POST'&&JSON.parse(c.options.body).action==='save')).toHaveLength(0);
  act(()=>root.unmount());localStorage.clear();root=createRoot(container);await act(async()=>root.render(<PropertySurvey/>));
  expect(container.querySelector('input[name="survey-sales-rep-count"]:checked').value).toBe('3');expect(container.querySelector('#survey-sales_rep_2').value).toBe('測試乙');expect(container.querySelector('#survey-sales_rep_phone_3').value).toBe('0900000003');
 }finally{jest.useRealTimers();}
});
test('opening old cases preserves their team and does not replace personal defaults used for the next new case',async()=>{
 mockCloudDefaults={sales_rep_count:'2',sales_rep:'常用甲',sales_rep_phone:'0900000001',sales_rep_2:'常用乙',sales_rep_phone_2:'0900000002'};
 mockCases=[{id:'old',case_name:'舊案件',updatedAt:1000}];mockLoadedCase={id:'old',salesData:{case_name:'舊案件',sales_rep_count:'1',sales_rep:'舊案業務',sales_rep_phone:'舊案電話'}};
 await act(async()=>root.render(<PropertySurvey/>));act(()=>button('案件記錄').click());await act(async()=>button('載入編輯').click());
 expect(container.querySelector('#survey-sales_rep').value).toBe('舊案業務');expect(container.querySelector('#survey-sales_rep_phone').value).toBe('舊案電話');
 act(()=>button('新案件').click());expect(container.querySelector('#survey-sales_rep').value).toBe('常用甲');expect(container.querySelector('#survey-sales_rep_2').value).toBe('常用乙');
 expect(calls.filter(c=>c.options.method==='POST')).toHaveLength(0);
});
test('a delayed defaults response fills only contacts and never replaces already-edited contacts or property text',async()=>{
 const confirm=jest.spyOn(window,'confirm').mockReturnValue(true);let finish;
 global.fetch=jest.fn(()=>new Promise(resolve=>{finish=resolve;}));
 try{
  await act(async()=>root.render(<PropertySurvey/>));edit('survey-case_name','正在填的物件');staffSearch(1,'測試乙');choose('測試乙');
  await act(async()=>finish({ok:true,json:async()=>({cases:[],salesDefaults:{sales_rep:'舊預設甲',sales_rep_count:'1'}})}));
  expect(container.querySelector('#survey-case_name').value).toBe('正在填的物件');expect(container.querySelector('#survey-sales_rep').value).toBe('測試乙');
  act(()=>button('新案件').click());expect(container.querySelector('#survey-sales_rep').value).toBe('測試乙');
 }finally{confirm.mockRestore();}
});
test('fresh cases update cached defaults from the account while keeping newly typed property text',async()=>{
 localStorage.setItem('leshan-survey-sales-defaults-staff-a',JSON.stringify({salesData:{sales_rep:'快取舊名單',sales_rep_count:'1'},pending:false}));let finish;
 global.fetch=jest.fn(()=>new Promise(resolve=>{finish=resolve;}));await act(async()=>root.render(<PropertySurvey/>));
 expect(container.querySelector('#survey-sales_rep').value).toBe('快取舊名單');edit('survey-case_name','我剛輸入的案名');
 await act(async()=>finish({ok:true,json:async()=>({cases:[],salesDefaults:{sales_rep:'帳號最新名單',sales_rep_count:'1',sales_rep_phone:'最新電話'}})}));
 expect(container.querySelector('#survey-sales_rep').value).toBe('帳號最新名單');expect(container.querySelector('#survey-sales_rep_phone').value).toBe('最新電話');expect(container.querySelector('#survey-case_name').value).toBe('我剛輸入的案名');
});

test('saving a private draft does not attach, preview attaches one JPG and can retry without re-saving',async()=>{
  const api=global.fetch,uploads=[];
  global.fetch=jest.fn(async(url,opts)=>{
    const body=opts.body&&JSON.parse(opts.body);
    if(body?.action!=='attach')return api(url,opts);
    uploads.push(body);
    return uploads.length===1?{ok:false,json:async()=>({error:'上傳失敗'})}:{ok:true,json:async()=>({sheetFiles:[{url:'stored'}]})};
  });
  const jpg='data:image/jpeg;base64,jpg';
  renderSurveyCanvas.mockResolvedValue({toDataURL:kind=>kind==='image/jpeg'?jpg:'data:image/png;base64,png'});
  await act(async()=>root.render(<PropertySurvey/>));
  search('CRM');choose('CRM 兩房');act(()=>button('帶入物件').click());
  await act(async()=>button('儲存案件').click());
  expect(uploads).toHaveLength(0);
  await act(async()=>button('產生／更新預覽').click());
  expect(uploads).toEqual([{action:'attach',id:'a'.repeat(32),revision:1,propertyId:'crm-1',image:jpg}]);
  expect(container.textContent).toContain('尚未放回物件');
  await act(async()=>button('重試回存').click());
  expect(uploads[1]).toEqual(uploads[0]);
  expect(container.querySelector('a[href*="tab=files"]').getAttribute('href')).toBe('#/properties?open=crm-1&tab=files');
  await act(async()=>button('下載 PDF').click());
  expect(uploads).toHaveLength(2);
  expect(renderSurveyCanvas).toHaveBeenCalledTimes(1);
});
test('only checked historical versions are rendered and attached, without replacing the active form',async()=>{
  mockCases=[{id:'old',revision:3,case_name:'舊案'},{id:'skip',revision:2,case_name:'草稿'}];
  mockLoadedCase={...mockCases[0],salesData:{case_name:'舊案',contract_no:'DE02601414'}};
  const api=global.fetch,uploads=[];
  global.fetch=jest.fn(async(url,opts)=>{
    const body=opts.body&&JSON.parse(opts.body);
    if(body?.action!=='attach')return api(url,opts);
    uploads.push(body);
    return {ok:true,json:async()=>({sheetFiles:[{url:'stored'}]})};
  });
  window.confirm=jest.fn(()=>true);
  await act(async()=>root.render(<PropertySurvey/>));
  edit('survey-case_name','正在編輯');
  act(()=>button('案件記錄').click());
  act(()=>container.querySelector('[aria-label="補回 舊案"]').click());
  await act(async()=>button('補回物件（1）').click());
  expect(uploads.map(x=>x.id)).toEqual(['old']);
  expect(container.textContent).toContain('已放回 1 份');
  act(()=>button('物調資料').click());
  expect(container.querySelector('#survey-case_name').value).toBe('正在編輯');
});
test('link-only keeps the completed sheet and fills its missing contract number',async()=>{
  await act(async()=>root.render(<PropertySurvey/>));
  edit('survey-case_name','已完成的案名');
  search('CRM');choose('CRM 兩房');
  window.confirm=jest.fn(()=>true);
  act(()=>button('只連結物件').click());
  expect(container.querySelector('#survey-case_name').value).toBe('已完成的案名');
  expect(container.querySelector('#survey-contract_no').value).toBe('DE02601414');
  await act(async()=>button('儲存案件').click());
  expect(JSON.parse(calls.find(c=>c.options.method==='POST').options.body).record.crmPropertyId).toBe('crm-1');
});
