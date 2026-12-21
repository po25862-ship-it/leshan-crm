import React,{useEffect,useMemo,useRef,useState} from 'react';
import {MapPin,ExternalLink,RefreshCw,Copy,Plus,Minus,Download} from 'lucide-react';
import {ATLAS,TOUR_ROOT,communityLink,geoLink,locationOptions,resolvePlaces,placeMap,districtFrame,distanceLabel,pinGroups,tourRequest} from '../lib/tourAtlas';
import {drawTourMap,renderDistrictSheet,perSheet,mapNumber} from '../lib/tourCanvas';
import AmenityPicker from './AmenityPicker';
import './PropertyAtlas.css';

function Overview({map,items,active,onSelect}){
  const host=useRef(null),canvas=useRef(null),drag=useRef(null);
  const [[w,h],resize]=useState([420,340]);
  const [pan,setPan]=useState(null);
  useEffect(()=>{
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(([entry])=>resize([Math.max(180,entry.contentRect.width),Math.max(220,entry.contentRect.height)]));
    observer.observe(host.current);
    return ()=>observer.disconnect();
  },[]);
  const view=useMemo(()=>pan||districtFrame(items,w,h,map),[pan,items,w,h,map]);
  const groups=useMemo(()=>pinGroups(items,view,w,h),[items,view,w,h]);
  useEffect(()=>{
    if(typeof Path2D==='undefined')return;
    const id=requestAnimationFrame(()=>drawTourMap(canvas.current,map,view,w,h,groups,items,active));
    return ()=>cancelAnimationFrame(id);
  },[map,view,w,h,groups,items,active]);
  useEffect(()=>{if(pan&&items[active]?.xy){
    const [x,y]=items[active].xy;
    if(Math.abs(x-pan.x)*pan.z>w/2-30||Math.abs(y-pan.y)*pan.z>h/2-30)setPan({...pan,x,y});
  }
  // Recenter only when a different listing is selected.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[active]);
  function zoom(factor){
    const [x,y]=items[active]?.xy||[view.x,view.y];
    setPan({x,y,z:Math.min(5,Math.max(.012,view.z*factor))});
  }
  return <div className="ta-map" ref={host}>
    <canvas ref={canvas} aria-hidden="true" onPointerDown={e=>{
      if(!e.isPrimary)return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX,y:e.clientY,view,id:e.pointerId};
    }} onPointerMove={e=>{
      const d=drag.current;
      if(!d||d.id!==e.pointerId)return;
      setPan({x:d.view.x-(e.clientX-d.x)/view.z,y:d.view.y-(e.clientY-d.y)/view.z,z:view.z});
    }} onLostPointerCapture={()=>{drag.current=null;}}/>
    {groups.map(({x,y,ids})=><button type="button" key={ids.join()} className={'ta-pin'+(ids.includes(active)?' picked':'')}
      aria-label={'選擇物件 '+ids.map(i=>i+1).join('、')} style={{left:x,top:y}} title={ids.map(i=>items[i].title).join('、')}
      onClick={()=>onSelect(ids[(ids.indexOf(active)+1)%ids.length])}>{mapNumber(ids,active)}</button>)}
    <div className="ta-zoom"><button type="button" aria-label="放大地圖" onClick={()=>zoom(1.6)}><Plus size={17}/></button><button type="button" aria-label="縮小地圖" onClick={()=>zoom(.625)}><Minus size={17}/></button><button type="button" onClick={()=>setPan(null)}>全覽</button></div>
    <span className="ta-credit">OpenFreeMap · © OpenMapTiles · © OpenStreetMap</span>
  </div>;
}

function SheetExport({data,active}){
  const [url,setUrl]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const page=Math.floor(active/perSheet),pages=Math.ceil(data.items.length/perSheet);
  const alive=useRef(false);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const hasDoor=data.items.slice(page*perSheet,(page+1)*perSheet).some(row=>row.kind==='門牌位置');
  const link=useRef(null);
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
  useEffect(()=>{if(url)link.current?.scrollIntoView?.({block:'nearest'});},[url]);
  async function create(){
    setError('');setBusy(true);
    try{
      const canvas=renderDistrictSheet(data,active,page);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error();
      if(alive.current)setUrl(URL.createObjectURL(blob));
    }catch{setError('產生圖片失敗，請更新瀏覽器後重試。');}
    finally{setBusy(false);}
  }
  return <div className="ta-export">
    <button type="button" disabled={busy} onClick={url?()=>setUrl(''):create}>
      <Download size={16}/>{busy?'製作中…':url?'收起圖片':'製作區位圖'}
    </button>
    {pages>1&&<small>每張最多 {perSheet} 間。點清單切換至其他物件，目前第 {page+1}／{pages} 張。</small>}
    {hasDoor&&<small>這張圖含門牌點位，傳送前請再次確認。</small>}
    {error&&<p role="alert">{error}</p>}
    {url&&<div ref={link} className="ta-poster">
      <a href={url} download={'帶看區位圖-'+(page+1)+'.png'}>下載 PNG 圖片</a>
      <span>手機可長按下圖儲存。圖片保留製作當下的價格。</span>
      <img src={url} alt="帶看物件與生活機能區位圖"/>
    </div>}
  </div>;
}

function TourView({data,internal,guest,prefs,overrides,onChange,onSave,saveStatus,busy}){
  const items=useMemo(()=>data.items.map((row,i)=>({
    ...row,places:resolvePlaces(locationOptions(data.map.poi,row.xy),prefs[i])
  })),[data,prefs]);
  const map=useMemo(()=>placeMap(data.map,items),[data,items]);
  const [active,select]=useState(()=>Math.max(0,items.findIndex(i=>i.xy)));
  const revision=JSON.stringify(prefs);
  const [focus,setFocus]=useState('');
  const item=items[active];
  const places=item.places;
  const options=useMemo(()=>locationOptions(map.poi,item.xy),[map.poi,item.xy]);
  const link=focus||communityLink(item);
  const list=useRef(null);
  function choose(i){
    select(i);
    if(focus)setFocus(items[i].xy?geoLink(items[i].xy):'');
    const row=list.current?.children[i];
    if(row&&(row.offsetTop<list.current.scrollTop||row.offsetTop+row.offsetHeight>list.current.scrollTop+list.current.clientHeight))list.current.scrollTop=row.offsetTop;
  }
  const mapBox=useRef(null);
  function show(url){setFocus(url);mapBox.current?.scrollIntoView?.({block:'nearest'});}
  return <>
    <div className="ta-nav" ref={mapBox}>
      <button type="button" aria-pressed={!focus} onClick={()=>setFocus('')}>物件區位圖</button>
      <button type="button" aria-pressed={!!focus} onClick={()=>show(item.xy?geoLink(item.xy):communityLink(item))}>探索周邊</button>
      <a href={link} target="_blank" rel="noreferrer">另開地圖 <ExternalLink size={14}/></a>
    </div>
    {focus?<iframe title="林口台地生活地圖" className="ta-map" referrerPolicy="no-referrer" src={focus} allow="fullscreen"/>:
      <Overview key={revision} map={map} items={items} active={active} onSelect={choose}/>}
    {!focus&&<div className="ta-legend"><span>機場捷運</span><span>主要道路</span></div>}
    {!focus&&!guest&&!internal&&item.xy&&<AmenityPicker key={active} row={item} index={active} options={options} value={overrides[active]||{}} onChange={next=>onChange(active,next)} busy={busy}
      onSave={()=>onSave(active)} status={saveStatus?.id===item.amenityProfile?.id?saveStatus:null}/>}
    {internal&&!focus&&<p>生活機能已自動帶入。要更換地點或製作圖片，請點「分享給客人」。</p>}
    {!internal&&!focus&&items.some(row=>row.xy)&&<SheetExport key={active+revision} data={{items,map}} active={active}/>}
    {items.length>1&&<p>點地圖編號或下方物件，可切換附近生活機能。重疊的編號可連點切換。</p>}
    <div className="ta-grid">
      <div ref={list} className="ta-list" aria-label="本次帶看清單">
        {items.map((row,i)=><button key={i} type="button" aria-pressed={active===i} onClick={()=>choose(i)}>
          <b>{i+1}</b><span><strong>{row.title}</strong><small>{row.unavailable?'':[(row.community&&row.community!==row.title?row.community:row.road),row.kind].filter(Boolean).join(' · ')}</small></span>
          {row.price>0&&<em>{row.price.toLocaleString('zh-TW')} 萬</em>}
        </button>)}
      </div>
      <div className="ta-life">
        <h4>{active+1}　{item.community||item.title}</h4>
        {item.conflict&&<p>社區資料有出入，暫不連結社區。</p>}
        {item.xy?<><p>{item.kind}附近的直線距離，非步行距離。點地點可看地圖。</p>
          <div className="ta-places">{places.map(p=><button type="button" key={p.kind} onClick={()=>show(geoLink(p.xy))}>
            <span>{p.kind}</span><strong>{p.name}</strong><b>{distanceLabel(p.d)}</b>
          </button>)}</div>
          {!places.length&&<p>這間目前沒有顯示生活機能。</p>}</>:<p>{item.unavailable?'這間物件已停止銷售。':'此處尚無可核對的點位，請向業務確認。'}</p>}
        <div className="ta-tools">
          {item.community&&<button type="button" onClick={()=>show(communityLink(item))}>查看社區</button>}
          {item.xy&&<button type="button" onClick={()=>show(geoLink(item.xy))}>查看{item.kind}</button>}
          {item.link&&<a href={item.link} target="_blank" rel="noreferrer">物件官網 ↗</a>}
        </div>
      </div>
    </div>
    <div className="ta-source">圖資取自 <a href={ATLAS} target="_blank" rel="noreferrer">林口台地生活地圖</a>、<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>。門牌坐標由 <a href="https://data.gov.tw/dataset/157689" target="_blank" rel="noreferrer">桃園市</a> 115/11、<a href="https://data.gov.tw/dataset/168887" target="_blank" rel="noreferrer">新北市</a> 115/12 政府開放資料轉換，依政府資料開放授權條款第 1 版提供。點位供參考，學校不代表學區。</div>
  </>;
}

export default function PropertyAtlas({properties,user,agid,token,onLink,tourUrl,internal=false}){
  const [exact,setExact]=useState(internal),[version,refresh]=useState(0);
  const [data,setData]=useState(null),[error,setError]=useState('');
  const [edits,setEdits]=useState({});
  const [saveStatus,setSaveStatus]=useState(null);
  const [saving,setSaving]=useState(false);
  const guest=token!==undefined;
  // Only staff overrides are editable. Never copy inherited master points into store defaults.
  const overrides=useMemo(()=>{
    if(guest)return data?.amenities||{};
    const effective={};
    data?.items.forEach((row,i)=>{
      const profile=row.amenityProfile;
      const local=edits[i];
      const choices=local&&local.id===profile?.id?local.choices:profile?.choices;
      if(row.xy&&choices&&Object.keys(choices).length)effective[i]=choices;
    });
    return effective;
  },[guest,data,edits]);
  const url=tourUrl;
  const prefs=useMemo(()=>{
    if(guest)return overrides;
    const result={...overrides};
    data?.items.forEach((row,i)=>{
      if(!row.masterAmenities)return;
      const inherited=Object.fromEntries(Object.entries(row.masterAmenities.matches).map(([k,ids])=>[k,ids[0]]));
      if(Object.keys(inherited).length)result[i]={...inherited,...overrides[i]};
    });
    return result;
  },[guest,data,overrides]);
  function editPlaces(i,row){
    const next={...edits};
    if(row===null)delete next[i];
    else next[i]={id:data.items[i].amenityProfile?.id,choices:row};
    setEdits(next);
    setSaveStatus(null);
    if(url)onLink?.('');
    setFeedback(url?'已更新地點，請重新建立連結。舊連結仍保留原設定。':'');
  }
  const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState('');
  const key=JSON.stringify(properties?.map(p=>p.id)||[]);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  useEffect(()=>{
    const ctrl=new AbortController();
    setError('');setData(null);
    if(guest&&!/^[A-Za-z0-9_-]{24}$/.test(token)){setError('地圖連結不完整，請重新開啟。');return;}
    tourRequest(guest?'tour':'preview',user,guest?null:{ids:JSON.parse(key),agid,exact},token,ctrl.signal).then(result=>{
      if(!ctrl.signal.aborted)setData(result);
    }).catch(err=>{if(!ctrl.signal.aborted)setError(err.message);});
    return ()=>ctrl.abort();
  },[guest,token,user,key,agid,exact,version]);
  async function saveCommunity(i){
    const row=data.items[i],profile=row.amenityProfile;
    if(!profile||busy||saving)return;
    const choices=overrides[i]||{};
    setSaving(true);
    setSaveStatus({id:profile.id,message:'正在儲存共用設定…'});
    try{
      const saved=await tourRequest('community',user,{ids:[properties[i].id],profileId:profile.id,revision:profile.revision,choices});
      if(!alive.current)return;
      if(saved.id!==profile.id||saved.revision!==profile.revision+1)throw new Error('無法確認儲存結果，請更新地圖。');
      setData(current=>({...current,items:current.items.map(item=>item.amenityProfile?.id===saved.id?{...item,amenityProfile:saved}:item)}));
      setEdits(current=>{const next={...current};delete next[i];return next;});
      if(url)onLink?.('');
      setSaveStatus({id:saved.id,message:Object.keys(choices).length?'已儲存「'+row.community+'」。同事下次開啟同社區會自動帶入。':'已將「'+row.community+'」的店內共用設定恢復為自動。'});
    }catch(err){
      if(alive.current)setSaveStatus({id:profile.id,error:true,message:err.message});
    }finally{if(alive.current)setSaving(false);}
  }
  async function share(){
    setBusy(true);setFeedback('');
    try{
      const {token:newToken}=await tourRequest('tour',user,{ids:JSON.parse(key),agid,exact,...(Object.keys(prefs).length?{amenities:prefs}:{})});
      if(!alive.current)return;
      const next=TOUR_ROOT+newToken;
      onLink?.(next);setFeedback('已加入分享文字。可回到上方複製整段訊息。');
    }catch(err){setFeedback(err.message);}finally{setBusy(false);}
  }
  return <div className={'ta-wrap'+(guest?' ta-guest':'')}>
    <header><div><small>樂善房仲　／　林口台地</small><h3><MapPin size={21}/>帶看生活地圖{data?' · '+data.items.length+' 間':''}</h3></div>
    <button type="button" disabled={busy||saving} onClick={()=>{
      if(url){onLink?.('');setFeedback('已更新預覽，分享前請重新建立連結。');}
      setSaveStatus(null);refresh(v=>v+1);
    }} aria-label="重新讀取生活地圖"><RefreshCw size={16}/> 更新</button></header>
    {!guest&&!internal&&<div className="ta-share">
      <label><input type="checkbox" checked={exact} disabled={busy||saving} onChange={e=>{setExact(e.target.checked);onLink?.('');setFeedback(url?'請重新建立連結。原連結的可見範圍維持不變。':'');}}/>客人可看門牌點位</label>
      <p>{exact?'點位可能辨識出建物，請確認可提供給客人。':'預設只顯示社區或路段。'}持連結者可看這次清單，效期 30 天。</p>
      {url?<div className="ta-tools"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(url);setFeedback('已複製地圖連結。');}catch{setFeedback('請長按預覽連結複製。');}}}><Copy size={15}/> 複製地圖連結</button><a href={url} target="_blank" rel="noreferrer">預覽客人版 ↗</a><button type="button" onClick={()=>{onLink?.('');setFeedback('已移出文字，原連結在效期內仍可使用。');}}>從文字移除</button></div>:
        <button type="button" className="ta-primary" disabled={!data||busy||saving||!data.items.some(i=>i.xy)} onClick={share}>{busy?'建立中…':'建立連結並加入分享文字'}</button>}
      {data&&!data.items.some(i=>i.xy)&&<p>所選物件都沒有可核對的點位，請檢查地址或改用下方路段位置圖。</p>}
      {feedback&&<p role="status">{feedback}</p>}
    </div>}
    {error?<p role="alert">{error}　<a href={ATLAS} target="_blank" rel="noreferrer">開啟生活地圖 ↗</a></p>:!data?<p role="status">正在讀取社區和生活機能…</p>:<TourView data={data} internal={internal} guest={guest} busy={busy||saving} prefs={prefs} overrides={overrides} onChange={editPlaces} onSave={saveCommunity} saveStatus={saveStatus}/>}
  </div>;
}
