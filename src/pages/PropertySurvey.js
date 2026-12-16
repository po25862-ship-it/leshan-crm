import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createPortal,flushSync} from 'react-dom';
import {useSearchParams} from 'react-router-dom';
import {FileText,Save,Plus,RefreshCw,Upload,Download,Printer,Check,LoaderCircle,ChevronDown,Image as ImageIcon} from 'lucide-react';
import {useAuth} from '../AuthContext';
import {useCollection} from '../hooks/useCollection';
import {useIsMobile} from '../hooks/useIsMobile';
import useStickyToolbarOffset from '../hooks/useStickyToolbarOffset';
import AsyncActionButton from '../components/AsyncActionButton';
import useSurveySalesDefaults from '../hooks/useSurveySalesDefaults';
import SearchSelect from '../components/SearchSelect';
import SurveyAppearancePanel from '../components/SurveyAppearancePanel';
import SurveyTypographyPanel from '../components/SurveyTypographyPanel';
import SurveyCommunityDefaults from '../components/SurveyCommunityDefaults';
import SurveySellingPoints from '../components/SurveySellingPoints';
import {resolveAppearance} from '../lib/propertySurveyAppearance';
import {applyCommunity,canonicalCommunity,communityKey,indexCommunities,FIELDS as COMMUNITY_FIELDS,STARTER_MASTER} from '../lib/propertySurveyCommunities';
import {normalizeEmphasis,resolveTypography} from '../lib/propertySurveyTypography';
import {matchesPropertyKeyword} from '../lib/propertyKeywordSearch';
import {displayPropertyAgent} from '../lib/propertyAgent';
import {visibleColleagueOptions} from '../lib/colleagueVisibility';
import {surveyTarget} from '../lib/propertySurveyTarget';
import {updateExistingReadCache} from '../hooks/firestoreReadCache';
import model from '../lib/propertySurveyModel';
import {prepareSurveyPhoto,renderSurveyCanvas,surveyPdf,downloadSurvey} from '../lib/propertySurveyRender';
import {surveyWord} from '../lib/propertySurveyWord';
import './PropertySurvey.css';

const empty=(previous={})=>({salesData:{},rawText:'',notes:'',sellingPointsText:'',sellingPointEmphasis:[],floorplanBase64:'',appearance:resolveAppearance(previous.appearance),typography:resolveTypography(previous.typography)});
function readDraft(uid,defaults){let draft;try{draft=JSON.parse(localStorage.getItem('leshan-survey-draft-'+uid));}catch{}const record=draft||empty();if(defaults&&!record.id&&!model.salesReps(record.salesData).some(rep=>rep.name||rep.phone))record.salesData={...record.salesData,...defaults};return record;}
function hasDraftContacts(uid){try{const draft=JSON.parse(localStorage.getItem('leshan-survey-draft-'+uid));return Boolean(draft?.id||model.salesReps(draft?.salesData||{}).some(rep=>rep.name||rep.phone));}catch{return false;}}
async function request(user,body,id,params){
  const query=id?'?id='+encodeURIComponent(id):params?'?'+new URLSearchParams(params):'';
  const token=await user.getIdToken();const response=await fetch('/api/property-survey'+query,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'雲端暫時無法連線，請稍後再試。');return result;
}
export default function PropertySurvey(){
  const {user}=useAuth(),{items:properties,loading:propertiesLoading}=useCollection('properties','createdAt');
  const {items:colleagues,loading:staffLoading,error:staffError}=useCollection('colleagues','name');
  const {data:salesDefaults,status:defaultsStatus,remember:rememberSales,acceptRemote:acceptSalesDefaults,retry:retrySalesDefaults,getData:getSalesDefaults}=useSurveySalesDefaults(user,request);
  const [params]=useSearchParams(),[record,setRecord]=useState(()=>readDraft(user.uid,salesDefaults)),[cases,setCases]=useState([]),[tab,setTab]=useState('edit'),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[preview,setPreview]=useState(null),[loading,setLoading]=useState(true),[propertyId,setPropertyId]=useState(''),[analysisFiles,setAnalysisFiles]=useState([]),[historyFilter,setHistoryFilter]=useState('');
  const [attachment,setAttachment]=useState(null);
  const [selected,setSelected]=useState({});
  const [batchErrors,setBatchErrors]=useState({});
  const initialSales=useRef(record.salesData),canHydrateDefaults=useRef(!hasDraftContacts(user.uid));
  const dirty=useRef(false),imported=useRef(false),busyRef=useRef(false),sourceInput=useRef(null),photoInput=useRef(null),photoJob=useRef(null),lastPhoto=useRef(null),operation=useRef(0);
  const [photoTask,setPhotoTask]=useState(null),[photoError,setPhotoError]=useState(''),[busyAction,setBusyAction]=useState(''),[completedAction,setCompletedAction]=useState('');
  const [communityDefaults,setCommunityDefaults]=useState([]);
  const [communityMaster,setCommunityMaster]=useState(STARTER_MASTER);
  const [canManageCommunity,setCanManageCommunity]=useState(false);
  const printImage=useRef(null);
  const isMobile=useIsMobile(),toolbar=useRef(null),downloadMenu=useRef(null);useStickyToolbarOffset(toolbar,isMobile);
  useEffect(()=>{if(busy&&downloadMenu.current)downloadMenu.current.open=false;},[busy]);
  useEffect(()=>()=>{operation.current++;const job=photoJob.current;photoJob.current=null;job?.abort();lastPhoto.current=null;},[]);
  const propertyById=useMemo(()=>new Map(properties.map(property=>[property.id,property])),[properties]);
  const surveyStaff=useMemo(()=>visibleColleagueOptions(colleagues).filter(row=>row.id&&typeof row.name==='string'&&row.name.trim()).map(row=>({...row,name:row.name.trim(),phone:String(row.phone||'').trim()})).sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant')),[colleagues]);
  const staffOptions=useMemo(()=>surveyStaff.map(row=>({value:row.id,label:row.name+(row.id===user.uid?'（我）':''),description:[row.branch,row.phone||'尚未填電話'].filter(Boolean).join(' · '),searchText:[row.name,row.phone,row.branch].filter(Boolean).join(' ')})),[surveyStaff,user.uid]);
  const ratioMode=model.commonRatioMode(record.salesData),ratio=model.commonRatio(record.salesData);
  const propertyOptions=useMemo(()=>properties.map(property=>({value:property.id,label:[property.title||'未填案名',property.listingNo].filter(Boolean).join(' · '),description:[{active:'在售',onHold:'暫時不賣',sold:'已售出'}[property.status||'active']||property.status,property.address,String(property.agentInfo||'').trim()?displayPropertyAgent(property.agentInfo):''].filter(Boolean).join(' · ')})),[properties]);
  useEffect(()=>{const timer=setTimeout(()=>{try{localStorage.setItem('leshan-survey-draft-'+user.uid,JSON.stringify(record));}catch{/* Cloud save remains available when browser draft storage is full. */}},400);return()=>clearTimeout(timer);},[record,user.uid]);
  function acceptCommunityMaster(result){
    setCommunityMaster(result.communityMaster||STARTER_MASTER);
    setCanManageCommunity(result.canManageCommunityMaster===true);
  }
  function acceptCaseList(result){
    setCases(result.cases||[]);
    setCommunityDefaults(result.communityDefaults||[]);
    acceptCommunityMaster(result);
  }
  async function refresh(){try{acceptCaseList(await request(user));}catch(e){setError(e.message);}finally{setLoading(false);}}
  useEffect(()=>{let active=true;request(user).then(result=>{if(!active)return;acceptCaseList(result);const defaults=acceptSalesDefaults(result.salesDefaults);if(defaults&&canHydrateDefaults.current)setRecord(current=>({...current,salesData:{...current.salesData,...defaults}}));else if(!result.salesDefaults&&!getSalesDefaults()&&model.salesReps(initialSales.current).some(rep=>rep.name))rememberSales(initialSales.current);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[user,acceptSalesDefaults,rememberSales,getSalesDefaults]);
  function contactsForNew(){return {...Object.fromEntries(model.CONTACT_KEYS.map(k=>[k,record.salesData?.[k]||''])),...getSalesDefaults()};}
  function draftFromProperty(property){
    const salesData={...contactsForNew(),...model.fromCrm(property)};
    const name=canonicalCommunity(salesData.community_name);
    const draft={...empty(record),salesData,crmPropertyId:property.id};
    if(!name)return draft;
    const preset=indexCommunities([...communityDefaults,...communityMaster]).get(communityKey(name));
    const result=applyCommunity(salesData,null,name,preset);
    return {...draft,salesData:result.salesData,communityAppliedValues:result.communityAppliedValues};
  }
  useEffect(()=>{const id=params.get('propertyId'),property=properties.find(p=>p.id===id);if(!property||loading||imported.current||busyRef.current)return;imported.current=true;if(dirty.current&&!window.confirm('從 CRM 帶入物件將取代目前尚未儲存的物調，確定繼續嗎？'))return;resetPhotoStatus();canHydrateDefaults.current=true;setRecord(draftFromProperty(property));setPropertyId(id);setPreview(null);dirty.current=true;},[params,properties,record.salesData,busy,loading,communityMaster,communityDefaults]);
  function resetPhotoStatus(){setAttachment(null);setPropertyId('');lastPhoto.current=null;setPhotoError('');setError('');setCompletedAction('');}
  function change(patch){setAttachment(null);setCompletedAction('');setRecord(current=>({...current,...patch,...(typeof patch.sellingPointsText==='string'?{sellingPointEmphasis:normalizeEmphasis(current.sellingPointEmphasis,model.sellingPoints(patch.sellingPointsText))}:{})}));setPreview(null);setNotice('資料已修改；產生預覽時會自動儲存到雲端。');dirty.current=true;}
  function field(key,value){const salesData={...record.salesData,[key]:value};if(model.SALES_REP_KEYS.includes(key)){canHydrateDefaults.current=false;rememberSales(salesData);}change({salesData});}
  function chooseStaff(index,id){const staff=surveyStaff.find(row=>row.id===id);if(!staff)return;const [nameKey,phoneKey]=model.SALES_REP_FIELDS[index],salesData={...record.salesData,[nameKey]:staff.name,[phoneKey]:staff.phone};canHydrateDefaults.current=false;rememberSales(salesData);change({salesData});}
  async function perform(fn,action='task'){if(busyRef.current)return;const id=++operation.current;busyRef.current=true;setBusy(true);setBusyAction(action);setCompletedAction('');setError('');try{await fn();if(operation.current===id)setCompletedAction(action);}catch(e){if(operation.current===id)setError(e?.message||'暫時無法完成，請稍後再試。');}finally{if(operation.current===id){busyRef.current=false;setBusy(false);setBusyAction('');}}}
  function saveCommunity(preset){return perform(async()=>{
    const result=await request(user,{action:'community-default',preset});
    setCommunityDefaults(result.communityDefaults||[]);
    setNotice('已儲存「'+preset.name+'」的社區預設，同帳號可在主、副系統使用。');
  },'save-community');}
  async function saveCommunityMaster(entry){
    let saved=false;
    await perform(async()=>{
      const result=await request(user,{action:'community-master',entry});
      if(!result.entry?.name)throw new Error('尚未收到主檔儲存結果。請重新讀取主檔。');
      setCommunityMaster(current=>[...indexCommunities([...current,result.entry]).values()]);
      saved=true;
      setNotice('已更新「'+result.entry.name+'」的店內社區主檔，主、副系統共用。');
    },'save-community-master');
    return saved;
  }
  function reloadCommunityMaster(){return perform(async()=>{
    acceptCommunityMaster(await request(user,null,null,{community:'master'}));
    setNotice('已重新讀取店內社區主檔。');
  },'reload-community-master');}
  async function saveSnapshot(){setAttachment(null);setPreview(null);const normalized=model.normalizeDraft(record);canHydrateDefaults.current=false;const result=await request(user,{action:'save',record:{...normalized,...(record.id?{id:record.id,revision:record.revision}:{})}}),next={...normalized,...result};delete next.ok;setRecord(next);dirty.current=false;setNotice('已儲存到雲端案件記錄（'+new Date(result.updatedAt).toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei'})+'）。');await refresh();return next;}
  async function attach(saved,canvas){
    const {property,reason}=surveyTarget(saved,properties);
    if(!property)throw new Error(reason);
    let image=canvas.toDataURL('image/jpeg',.92);
    if(image.length>=2900000)image=canvas.toDataURL('image/jpeg',.8);
    const result=await request(user,{action:'attach',id:saved.id,revision:saved.revision,propertyId:property.id,image});
    if(!Array.isArray(result.sheetFiles))throw new Error('請稍後再試。');
    updateExistingReadCache('collection::properties',rows=>rows.map(row=>row.id===property.id?{...row,sheetFiles:result.sheetFiles}:row));
    setCases(rows=>rows.map(row=>row.id===saved.id&&row.revision===saved.revision?{...row,attached:true}:row));
    setRecord(current=>current.id===saved.id&&current.revision===saved.revision?{...current,crmPropertyId:property.id}:current);
    return property;
  }
  async function returnSheet(saved,canvas){
    setAttachment({pending:true});
    try{
      const property=await attach(saved,canvas);
      setAttachment({property});
    }catch(error){
      setAttachment({error:error.message||'雲端暫時無法連線。'});
    }
  }
  async function ensurePreview(force=false){
    if(preview&&!force){
      if(!attachment?.property)await returnSheet(record,preview.canvas);
      return {...preview,record};
    }
    setNotice('正在儲存到雲端…');
    const saved=await saveSnapshot();
    setNotice('案件已自動儲存，正在產生物調預覽…');
    const canvas=await renderSurveyCanvas(saved);
    const next={canvas,url:canvas.toDataURL('image/png')};
    setPreview(next);
    if(force)setTab('preview');
    setNotice('案件已自動儲存，預覽已更新，共 1 頁。');
    await returnSheet(saved,canvas);
    return {...next,record:saved};
  }
  const previewNow=()=>perform(()=>ensurePreview(true),'preview');
  const chosen=cases.filter(c=>Boolean(selected[c.id])&&selected[c.id]===c.revision&&!c.attached);
  const restoreSheets=()=>perform(async()=>{
    if(!chosen.length||!window.confirm('將勾選的 '+chosen.length+' 份雲端物調製成 JPG，附到對應物件供同事查看。請確認皆為完成稿。'))return;
    const failures={};
    let count=0;
    for(const c of chosen){
      setNotice('正在補回物調（'+(++count)+'／'+chosen.length+'） '+c.case_name);
      try{
        const {record:saved}=await request(user,null,c.id);
        if(saved.revision!==c.revision)throw new Error('物調已更新，請重新整理後再勾選。');
        const {reason}=surveyTarget(saved,properties);
        if(reason)throw new Error(reason);
        await attach(saved,await renderSurveyCanvas(saved));
        setSelected(current=>({...current,[c.id]:false}));
      }catch(error){failures[c.id]=error.message||'請稍後再試。';}
    }
    setBatchErrors(failures);
    const failed=Object.keys(failures).length;
    setNotice('已放回 '+(chosen.length-failed)+' 份物調。'+(failed?'另有 '+failed+' 份未放回，請查看各筆原因。':''));
  },'restore');
  async function download(kind){await perform(async()=>{const result=await ensurePreview(),name=result.record.salesData.case_name+'_物調';let blob;if(kind==='docx')blob=await surveyWord(result.record);else if(kind==='pdf')blob=await surveyPdf(result.canvas,name);else blob=await new Promise(resolve=>result.canvas.toBlob(resolve,'image/jpeg',.94));if(!blob)throw new Error('檔案無法產生，請稍後再試。');downloadSurvey(blob,name+'.'+kind);setNotice('案件已儲存；'+kind.toUpperCase()+' 已產生，下載即將開始。');},'download-'+kind);}
  const printSurvey=()=>perform(async()=>{
    const {canvas,url}=await ensurePreview();
    if(!printImage.current)flushSync(()=>setPreview({canvas,url}));
    const image=printImage.current;
    if(!image)return;
    try{await image.decode();}catch{throw new Error('無法載入列印圖片，請更新預覽後再試。');}
    if(printImage.current===image&&image.getAttribute('src')===url)window.print();
  },'print');
  async function load(id){if(dirty.current&&!window.confirm('目前修改尚未存入雲端，確定載入其他案件嗎？'))return;canHydrateDefaults.current=false;await perform(async()=>{const result=await request(user,null,id);resetPhotoStatus();setPropertyId(result.record.crmPropertyId||'');setRecord(result.record);setPreview(null);setTab('edit');dirty.current=false;setNotice('已載入「'+result.record.salesData.case_name+'」。');});}
  function newCase(){if(dirty.current&&!window.confirm('目前修改尚未存入雲端，確定開始新案件嗎？'))return;resetPhotoStatus();canHydrateDefaults.current=true;setRecord({...empty(record),salesData:contactsForNew()});setPreview(null);setTab('edit');setNotice(getSalesDefaults()?'已開始新案件，已帶入記住的業務名單。':'已開始新案件。');setError('');dirty.current=false;setPropertyId('');}
  function cancelPhoto(){const job=photoJob.current;if(!job)return;photoJob.current=null;operation.current++;job.abort();busyRef.current=false;setBusy(false);setBusyAction('');setPhotoTask(null);lastPhoto.current=null;setPhotoError('');setNotice('已取消照片處理，原有照片及文字仍保留。');}
  async function photo(file){
    if(!file||busyRef.current)return;
    const controller=new AbortController();photoJob.current=controller;lastPhoto.current=file;setPhotoError('');setPhotoTask({name:file.name||'照片',stage:'正在讀取照片…'});
    try{await perform(async()=>{
      try{
        const result=await prepareSurveyPhoto(file,{signal:controller.signal,onStage:stage=>{if(photoJob.current===controller&&!controller.signal.aborted){setPhotoTask({name:file.name||'照片',stage});setNotice(stage);}}});
        if(controller.signal.aborted||photoJob.current!==controller)return;
        change({floorplanBase64:result});lastPhoto.current=null;setNotice('照片已加入；產生預覽時會自動儲存到雲端。');
      }catch(failure){if(controller.signal.aborted||photoJob.current!==controller)return;setPhotoError(failure?.message||'照片無法處理，請重試或重新選擇。');throw failure;}
    });}finally{if(photoJob.current===controller){photoJob.current=null;setPhotoTask(null);}}
  }
  function dropPhoto(event){event.preventDefault();event.stopPropagation();if(busyRef.current)return;const items=Array.from(event.dataTransfer?.items||[]);if(items.some(item=>item.webkitGetAsEntry?.()?.isDirectory)){setPhotoError('請拖入照片檔案，不要拖入整個資料夾。');return;}const listed=Array.from(event.dataTransfer?.files||[]),files=listed.length?listed:items.filter(item=>item.kind==='file').map(item=>item.getAsFile?.()).filter(Boolean);if(files.length!==1){setPhotoError(files.length?'內頁照片一次加入一張，請選擇要放在物調上的照片。':'請拖曳電腦裡的照片檔案，或按「選擇照片」；網頁連結不能當作照片加入。');return;}photo(files[0]);}
  async function importJson(file){if(!file)return;await perform(async()=>{if(file.size>8*1024*1024)throw new Error('案件檔案過大，請使用單筆案件 JSON。');let data;try{data=JSON.parse(await file.text());}catch{throw new Error('案件檔案不是有效的 JSON。');}if(!data.salesData)throw new Error('請選擇本機物調工具 cases 資料夾中的案件 JSON。');if(data.floorplanBase64){const blob=await(await fetch(data.floorplanBase64)).blob();data.floorplanBase64=await prepareSurveyPhoto(blob);}const normalized=model.normalizeDraft(data);delete normalized.crmPropertyId;if(dirty.current&&!window.confirm('匯入將取代目前尚未儲存的物調，確定繼續嗎？'))return;resetPhotoStatus();canHydrateDefaults.current=false;setRecord(normalized);setPreview(null);setTab('edit');dirty.current=true;setNotice('案件已匯入，請核對後產生預覽並儲存。');});}
  async function analyze(action){await perform(async()=>{const images=[];if(action==='parse')for(const file of analysisFiles)images.push(await prepareSurveyPhoto(file));setNotice(action==='parse'?'AI 正在解析，請稍候…':'AI 正在整理介紹分析…');const result=await request(user,{action,text:record.rawText,images,salesData:record.salesData});const patch={};if(action==='parse'){
    const fields={...result.salesData};
    if(record.salesData?.community_name)for(const [key] of COMMUNITY_FIELDS)if(!fields[key])delete fields[key];
    patch.salesData={...record.salesData,...fields,common_area_basis:'auto',common_ratio_mode:model.commonRatioMode(record.salesData)};patch.notes=result.notes||'';
  }if(result.selling_points?.length)patch.sellingPointsText=result.selling_points.map((x,i)=>`${i+1}. ${x}`).join('\n');change(patch);setNotice('解析完成，請核對售價、坪數、樓層和管理費，再儲存預覽。');});}
  function bringFromCrm(){const property=properties.find(p=>p.id===propertyId);if(!property)return;if(dirty.current&&!window.confirm('帶入 CRM 資料將取代目前物調內容，確定繼續嗎？'))return;resetPhotoStatus();canHydrateDefaults.current=true;setRecord(draftFromProperty(property));setPropertyId(property.id);setPreview(null);dirty.current=true;setNotice('已帶入 CRM 物件及可用的社區資料，請核對其餘欄位。');}
  function linkOnly(){
    const property=propertyById.get(propertyId);
    if(!property)return;
    const candidate={...record,crmPropertyId:property.id,salesData:{...record.salesData,contract_no:record.salesData.contract_no?.trim()||property.listingNo||''}};
    const {reason}=surveyTarget(candidate,[property]);
    if(reason){setError(reason);return;}
    if(!window.confirm('將本份物調連結到「'+property.title+'」'+(property.listingNo||'')+'\n'+(property.address||'')+'\n保留已填內容，契約編號空白時會補入。確定是同一戶嗎？'))return;
    setError('');
    change({crmPropertyId:property.id,salesData:candidate.salesData});
    setNotice('已連結「'+property.title+'」，產生預覽後會放回這筆物件。');
  }
  const visibleCases=cases.filter(c=>[c.case_name,c.address].some(v=>String(v||'').includes(historyFilter.trim())));
  return <main className="survey-tool">
    <header className="survey-heading"><div><p className="survey-eyebrow">樂善房仲 CRM</p><h2><FileText size={24}/>物調製作</h2><p>預覽、列印或下載時，物調會自動放回對應物件，供同事查看。只存私人草稿請按「儲存案件」。</p></div><button className="btn ghost" disabled={busy} onClick={newCase}><Plus size={16}/>新案件</button></header>
    <div className="survey-toolbar" ref={toolbar} aria-label="物調操作列">
      <div className="survey-toolbar-main">
        <AsyncActionButton type="button" aria-label="產生／更新預覽" icon={ImageIcon} disabled={busy} busy={busyAction==='preview'} busyLabel={isMobile?'處理中…':'正在儲存並產生預覽…'} success={completedAction==='preview'} successLabel={isMobile?'已更新':'預覽已更新'} onClick={previewNow}>{isMobile?'預覽':'產生／更新預覽'}</AsyncActionButton>
        <AsyncActionButton type="button" aria-label="儲存案件" className="btn ghost" icon={Save} disabled={busy} busy={busyAction==='save'} busyLabel="儲存中…" success={completedAction==='save'} successLabel="已儲存" onClick={()=>perform(saveSnapshot,'save')}>{isMobile?'儲存':'儲存案件'}</AsyncActionButton>
        <AsyncActionButton type="button" aria-label="列印物調" className="btn ghost" icon={Printer} disabled={busy} busy={busyAction==='print'} busyLabel={isMobile?'處理中…':'正在準備列印…'} onClick={printSurvey}>{isMobile?'列印':'列印物調'}</AsyncActionButton>
        {isMobile?<details className="survey-download-menu" ref={downloadMenu}><summary className="btn ghost" aria-label="下載物調檔案" aria-disabled={busy} aria-busy={busyAction.startsWith('download-')} onClick={event=>{if(busy)event.preventDefault();}}>{busyAction.startsWith('download-')?<LoaderCircle className="async-action-spinner" size={16} aria-hidden="true"/>:completedAction.startsWith('download-')?<Check size={16} aria-hidden="true"/>:<Download size={16} aria-hidden="true"/>}{busyAction.startsWith('download-')?'製作中':'下載'}<ChevronDown size={13} aria-hidden="true"/></summary><div className="survey-download-options">{['docx','pdf','jpg'].map(kind=><button type="button" className="btn ghost" key={kind} disabled={busy} onClick={()=>{downloadMenu.current.open=false;download(kind);}}>下載 {kind==='docx'?'Word':kind.toUpperCase()}</button>)}</div></details>:['docx','pdf','jpg'].map(kind=><AsyncActionButton type="button" aria-label={'下載 '+(kind==='docx'?'Word':kind.toUpperCase())} className="btn ghost" key={kind} icon={Download} disabled={busy} busy={busyAction==='download-'+kind} busyLabel={'正在製作 '+(kind==='docx'?'Word':kind.toUpperCase())+'…'} success={completedAction==='download-'+kind} successLabel="檔案已完成" onClick={()=>download(kind)}>下載 {kind==='docx'?'Word':kind.toUpperCase()}</AsyncActionButton>)}
      </div>
      {photoTask&&<button type="button" className="btn ghost survey-toolbar-cancel" onClick={cancelPhoto}>取消照片處理</button>}
      {error&&<p role="alert" className="survey-error survey-toolbar-error">{error}</p>}
    </div>
    <p role="status" aria-live="polite" className="survey-notice">{notice||'編輯時自動暫存草稿；按預覽或儲存案件後，才會同步到雲端。'}</p>
    {tab!=='history'&&attachment&&<div className="survey-return" role="status">
      {attachment.pending?'正在將物調放回物件…':attachment.property?
        <><span>已放回「{attachment.property.title||attachment.property.listingNo}」的資料表</span><a className="btn ghost" href={'#/properties?open='+encodeURIComponent(attachment.property.id)+'&tab=files'}>查看物件資料表</a></>:
        <><span>物調已製作，尚未放回物件。{attachment.error}</span><button className="btn ghost" disabled={busy||propertiesLoading} onClick={()=>perform(()=>returnSheet(record,preview.canvas),'retry')}>重試回存</button></>}
    </div>}
    <nav className="survey-tabs" aria-label="物調工作區">{[['history','案件記錄'],['edit','物調資料'],['preview','預覽圖']].map(([key,label])=><button key={key} className={tab===key?'active':''} onClick={()=>setTab(key)}>{label}</button>)}</nav>
    {tab!=='history'&&<SurveyAppearancePanel value={record.appearance} salesData={record.salesData} typography={record.typography} disabled={busy} onChange={appearance=>change({appearance})}/>}
    {tab!=='history'&&<SurveyTypographyPanel record={record} disabled={busy} onChange={typography=>change({typography})}/>}
    {tab==='history'&&<section className="panel survey-history">
      <div className="survey-history-top"><h3>我的雲端物調</h3><button className="btn ghost" disabled={busy||loading} onClick={refresh}><RefreshCw size={14}/>重新整理</button></div>
      <input aria-label="搜尋物調案件" placeholder="搜尋案名或地址" value={historyFilter} onChange={e=>{setHistoryFilter(e.target.value);setSelected({});}}/>
      <div className="survey-return">
        <span>勾選已完成的舊物調，將 JPG 補回物件供同事查看。</span>
        <button className="btn" disabled={busy||loading||propertiesLoading||!chosen.length} onClick={restoreSheets}>補回物件（{chosen.length}）</button>
      </div>
      {loading?<p>讀取案件中…</p>:visibleCases.length?visibleCases.map(c=><article key={c.id}>
        <div className="survey-history-item">
          {c.attached?<small>已放回物件</small>:<input type="checkbox" aria-label={'補回 '+c.case_name} disabled={busy} checked={Boolean(selected[c.id])&&selected[c.id]===c.revision} onChange={e=>setSelected({...selected,[c.id]:e.target.checked?c.revision:false})}/>}
          <div><strong>{c.case_name}</strong><p>{c.address||'尚無地址'}{c.price_wan?' · '+c.price_wan+' 萬':''}</p><small>{new Date(c.updatedAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</small>
          {!c.attached&&batchErrors[c.id]&&<p className="survey-error">{batchErrors[c.id]}</p>}</div>
        </div>
        <button className="btn ghost" disabled={busy} onClick={()=>load(c.id)}>載入編輯</button>
      </article>):<p>目前沒有符合的案件。可新增物調，或從本機案件 JSON 匯入。</p>}
    </section>}
    {tab==='edit'&&<fieldset disabled={busy&&!photoTask} className="survey-edit">
      <section className="panel"><h3>從既有資料帶入</h3><div className="survey-import-row survey-crm-import"><SearchSelect label="搜尋 CRM 案件" inputProps={{'aria-label':'選擇 CRM 物件'}} value={propertyId} options={propertyOptions} allowCustom={false} disabled={busy} placeholder="輸入案名、委託編號、地址或業務姓名" filterOption={(option,query)=>matchesPropertyKeyword(propertyById.get(option.value),query)} onSearchInput={()=>setPropertyId('')} onChange={setPropertyId}/><button className="btn ghost" onClick={bringFromCrm} disabled={!propertyId||busy}>帶入物件</button>{record.salesData?.case_name&&<button type="button" className="btn ghost" onClick={linkOnly} disabled={!propertyId||busy||propertyId===record.crmPropertyId}>只連結物件</button>}<label className="btn ghost survey-file-button"><Upload size={15}/>匯入本機案件 JSON<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{importJson(e.target.files?.[0]);e.target.value='';}}/></label></div><p className="survey-hint">可搜尋案名、委託編號、地址、社區、商圈或業務姓名；多個關鍵字可用空格分開。「帶入物件」會替換表單。已填好物調可用「只連結物件」保留內容。</p></section>
      <SurveyCommunityDefaults record={record} properties={properties} presets={communityDefaults} master={communityMaster} canManage={canManageCommunity} loading={loading} disabled={busy} onApply={({salesData,communityAppliedValues},message)=>{change({salesData,communityAppliedValues});setNotice(message);}} onSave={saveCommunity} onSaveMaster={saveCommunityMaster} onReloadMaster={reloadCommunityMaster}/>
      <section className="panel"><h3>謄本／物調照片解析</h3><label htmlFor="survey-raw">貼上建物或土地謄本、物件文字</label><textarea id="survey-raw" value={record.rawText||''} onChange={e=>change({rawText:e.target.value})} placeholder="把資料貼在這裡，AI 會協助帶入下列表單。"/><div className="survey-import-row"><label className="btn ghost survey-file-button">選擇物調照片（最多 3 張）<input ref={sourceInput} disabled={busy} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e=>{const files=Array.from(e.target.files||[]);if(files.length>3){setError('每次最多解析三張照片。');e.target.value='';setAnalysisFiles([]);}else setAnalysisFiles(files);}}/></label><span>{analysisFiles.length?`已選 ${analysisFiles.length} 張`:''}</span><button className="btn" onClick={()=>analyze('parse')} disabled={busy||(!record.rawText?.trim()&&!analysisFiles.length)}>AI 解析並帶入</button></div>{record.notes&&<p className="survey-source-notes">解析備註：{record.notes}</p>}</section>
      {model.GROUPS.map(([name,fields])=><section className="panel" key={name}><h3>{name}</h3>{name==='物件現況'&&<p className="survey-hint">{model.floorLine(record.salesData||{})}（可填數字或含單位文字；無地下室填 0）</p>}<div className="survey-fields">{fields.filter(([key])=>!model.SALES_REP_KEYS.includes(key)).map(([key,label])=><label key={key} className={key==='address'?'wide':''} htmlFor={'survey-'+key}>{label}{key==='case_name'?' *':''}<input id={'survey-'+key} value={key==='common_ratio_percent'&&ratioMode==='auto'?ratio.value||'':record.salesData?.[key]??''} readOnly={key==='common_ratio_percent'&&ratioMode==='auto'} aria-describedby={key==='common_ratio_percent'?'survey-ratio-hint':undefined} maxLength={key==='case_name'?120:500} onChange={e=>field(key,e.target.value)}/></label>)}</div>
        {name==='坪數與車位'&&<div className="survey-ratio-settings">
          <label htmlFor="survey-ratio-mode">公設比換算<select id="survey-ratio-mode" value={ratioMode} onChange={e=>change({salesData:{...record.salesData,common_ratio_mode:e.target.value,...(e.target.value==='manual'&&ratio.value?{common_ratio_percent:ratio.value}:{})}})}><option value="auto">自動換算</option><option value="manual">手動填寫</option></select></label>
          {ratioMode==='auto'&&<label htmlFor="survey-common-basis">公設坪數是否含車位<select id="survey-common-basis" value={record.salesData?.common_area_basis||'auto'} onChange={e=>field('common_area_basis',e.target.value)}><option value="auto">依面積自動判斷</option><option value="including-parking">公設含車位</option><option value="excluding-parking">公設已扣車位</option></select></label>}
          <p id="survey-ratio-hint" role="status" className={ratioMode==='auto'&&!ratio.value?'survey-ratio-warning':'survey-hint'}>{ratioMode==='auto'?ratio.message:'目前使用手動填寫的公設比；可切換成「自動換算」。'}</p>
        </div>}
        {name==='店家資訊'&&<div className="survey-sales-reps">
          <fieldset className="survey-sales-count"><legend>業務人數（最多 3 人）</legend><div>{[1,2,3].map(count=><label key={count} className={model.salesRepCount(record.salesData)===count?'is-selected':''}><input type="radio" name="survey-sales-rep-count" value={count} checked={model.salesRepCount(record.salesData)===count} onChange={()=>field('sales_rep_count',String(count))}/><span>{count} 人</span></label>)}</div></fieldset>
          <div className="survey-sales-contacts">{model.SALES_REP_FIELDS.slice(0,model.salesRepCount(record.salesData)).map(([nameKey,phoneKey],index)=><fieldset key={nameKey}><legend>第 {index+1} 位業務</legend><SearchSelect label="店內同事" inputProps={{'aria-label':`第 ${index+1} 位業務：店內同事`}} value={surveyStaff.find(row=>row.name===record.salesData?.[nameKey]&&row.phone===(record.salesData?.[phoneKey]||''))?.id||''} options={staffOptions} allowCustom={false} onChange={id=>chooseStaff(index,id)} placeholder="搜尋姓名或電話" help={staffLoading?'正在載入同事名冊…':staffError?'名冊暫時無法讀取，可在下方自行填寫。':'選好帶入姓名、電話，也可修改下方內容。'}/><label htmlFor={'survey-'+nameKey}>姓名<input id={'survey-'+nameKey} value={record.salesData?.[nameKey]??''} maxLength={80} autoComplete="off" onChange={e=>field(nameKey,e.target.value)}/></label><label htmlFor={'survey-'+phoneKey}>電話<input type="tel" id={'survey-'+phoneKey} value={record.salesData?.[phoneKey]??''} maxLength={80} autoComplete="off" onChange={e=>field(phoneKey,e.target.value)}/></label></fieldset>)}</div>
          <p className="survey-hint">物調只會印出選定人數。切換回較少人數時，其他業務資料仍會保留，下次可再選回。</p>
          <div className="survey-defaults-status" role="status"><span>{defaultsStatus==='pending'?'已記住業務名單，正在同步到你的帳號…':defaultsStatus==='saved'?'已記住你的業務名單；下次新增物調會自動帶入，主、副系統共用。':defaultsStatus==='error'?'已保留在這台裝置，雲端同步尚未成功。':'選擇業務或修改姓名、電話後，會自動記住為你自己的預設名單。'}</span>{defaultsStatus==='error'&&<button type="button" className="btn ghost" onClick={retrySalesDefaults}>重試同步業務名單</button>}</div>
        </div>}
      </section>)}
      <section className="panel"><h3>內頁照片與介紹分析</h3><div className={`survey-photo-drop${photoTask?' is-processing':''}`} role="group" aria-label="內頁照片上傳區" onDragOver={e=>{e.preventDefault();e.stopPropagation();}} onDrop={dropPhoto}>
        <strong>拖曳照片到這裡，或按「選擇照片」</strong><span className="survey-hint">支援 JPG、PNG、WebP 與 HEIC，單張 15MB 以內；HEIC 會在瀏覽器內轉檔。</span>
        <input hidden ref={photoInput} aria-label="選擇內頁照片" disabled={busy} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" onChange={e=>{const file=e.target.files?.[0];e.target.value='';photo(file);}}/>
        <div className="survey-photo-actions"><button type="button" className="btn ghost" disabled={busy} onClick={()=>photoInput.current?.click()}>選擇照片</button>{photoTask&&<button type="button" className="btn ghost" aria-label="取消內頁照片處理" onClick={cancelPhoto}>取消照片處理</button>}{photoError&&lastPhoto.current&&!busy&&<button type="button" className="btn ghost" onClick={()=>photo(lastPhoto.current)}>重試這張照片</button>}{record.floorplanBase64&&<button type="button" className="btn ghost" disabled={busy} onClick={()=>{change({floorplanBase64:''});resetPhotoStatus();}}>移除照片</button>}</div>
        {photoTask&&<div className="survey-photo-progress" role="status" aria-live="polite"><strong>{photoTask.stage}</strong><span>{photoTask.name}</span><progress aria-label="內頁照片處理進度"/><span>可以繼續填寫文字；照片完成前會暫停儲存與下載。</span></div>}
        {photoError&&<p role="alert" className="survey-photo-error">{photoError} 原有照片及文字仍保留。</p>}
        {record.floorplanBase64&&<img src={record.floorplanBase64} alt="物調內頁照片"/>}
      </div><SurveySellingPoints value={record.sellingPointsText||''} emphasis={record.sellingPointEmphasis} onChange={sellingPointsText=>change({sellingPointsText})} onEmphasisChange={sellingPointEmphasis=>change({sellingPointEmphasis})} onAnalyze={()=>analyze('selling_points')} disabled={busy}/></section>
    </fieldset>}
    {tab==='preview'&&<section className="survey-preview">{preview?<><p>第 1 頁／共 1 頁 · 案件已儲存於雲端</p><img src={preview.url} alt={(record.salesData?.case_name||'物調')+'完整預覽圖'}/></>:<div className="panel"><h3>先核對資料，再產生預覽</h3><p>點上方「產生／更新預覽」，會先儲存案件，再顯示完整物調表。修改資料或照片後，請更新預覽。</p></div>}</section>}
    {preview&&createPortal(<div className="survey-print-sheet" aria-hidden="true"><img ref={printImage} src={preview.url} alt=""/></div>,document.body)}
  </main>;
}
