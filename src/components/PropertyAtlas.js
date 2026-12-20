import React,{useEffect,useMemo,useRef,useState} from 'react';
import {MapPin,ExternalLink,RefreshCw,Copy,Plus,Minus} from 'lucide-react';
import {ATLAS,TOUR_ROOT,communityLink,geoLink,nearby,frameFor,pinGroups,tourRequest} from '../lib/tourAtlas';
import {drawTourMap} from '../lib/tourCanvas';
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
  const view=useMemo(()=>pan||frameFor(items,w,h),[pan,items,w,h]);
  const groups=useMemo(()=>pinGroups(items,view,w,h),[items,view,w,h]);
  useEffect(()=>{if(typeof Path2D!=='undefined')drawTourMap(canvas.current,map,view,w,h,groups);},[map,view,w,h,groups]);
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
      aria-label={'選擇物件 '+ids.map(i=>i+1).join('、')} style={{left:x,top:y}}
      onClick={()=>onSelect(ids[(ids.indexOf(active)+1)%ids.length])}>{ids.length>3?(ids.includes(active)?active+1:ids[0]+1)+' +'+(ids.length-1):ids.map(i=>i+1).join('·')}</button>)}
    <div className="ta-zoom"><button type="button" aria-label="放大地圖" onClick={()=>zoom(1.6)}><Plus size={17}/></button><button type="button" aria-label="縮小地圖" onClick={()=>zoom(.625)}><Minus size={17}/></button><button type="button" onClick={()=>setPan(null)}>全覽</button></div>
    <span className="ta-credit">OpenFreeMap · © OpenMapTiles · © OpenStreetMap</span>
  </div>;
}

function TourView({data}){
  const {items,map}=data;
  const [active,select]=useState(()=>Math.max(0,items.findIndex(i=>i.xy)));
  const [focus,setFocus]=useState('');
  const item=items[active];
  const places=useMemo(()=>nearby(map.poi,item?.xy),[map,item]);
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
      <button type="button" aria-pressed={!focus} onClick={()=>setFocus('')}>全部物件</button>
      <button type="button" aria-pressed={!!focus} onClick={()=>show(item.xy?geoLink(item.xy):communityLink(item))}>生活地圖</button>
      <a href={link} target="_blank" rel="noreferrer">另開地圖 <ExternalLink size={14}/></a>
    </div>
    {focus?<iframe title="林口台地生活地圖" className="ta-map" referrerPolicy="no-referrer" src={focus} allow="fullscreen"/>:
      <Overview map={map} items={items} active={active} onSelect={choose}/>}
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
            <span>{p.kind}</span><strong>{p.name}</strong><b>{p.d<1000?p.d+' 公尺':(p.d/1000).toFixed(1)+' 公里'}</b>
          </button>)}</div>
          {!places.length&&<p>附近暫無可核對的地點。</p>}</>:<p>{item.unavailable?'這間物件已停止銷售。':'此處尚無可核對的點位，請向業務確認。'}</p>}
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
  const url=tourUrl;
  const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState('');
  const key=JSON.stringify(properties?.map(p=>p.id)||[]);
  const guest=token!==undefined;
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
  async function share(){
    setBusy(true);setFeedback('');
    try{
      const {token:newToken}=await tourRequest('tour',user,{ids:JSON.parse(key),agid,exact});
      if(!alive.current)return;
      const next=TOUR_ROOT+newToken;
      onLink?.(next);setFeedback('已加入分享文字。可回到上方複製整段訊息。');
    }catch(err){setFeedback(err.message);}finally{setBusy(false);}
  }
  return <div className={'ta-wrap'+(guest?' ta-guest':'')}>
    <header><div><small>樂善房仲　／　林口台地</small><h3><MapPin size={21}/>帶看生活地圖{data?' · '+data.items.length+' 間':''}</h3></div>
    <button type="button" disabled={busy} onClick={()=>refresh(v=>v+1)} aria-label="重新讀取生活地圖"><RefreshCw size={16}/> 更新</button></header>
    {!guest&&!internal&&<div className="ta-share">
      <label><input type="checkbox" checked={exact} disabled={busy} onChange={e=>{setExact(e.target.checked);onLink?.('');setFeedback(url?'請重新建立連結。原連結的可見範圍維持不變。':'');}}/>客人可看門牌點位</label>
      <p>{exact?'點位可能辨識出建物，請確認可提供給客人。':'預設只顯示社區或路段。'}持連結者可看這次清單，效期 30 天。</p>
      {url?<div className="ta-tools"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(url);setFeedback('已複製地圖連結。');}catch{setFeedback('請長按預覽連結複製。');}}}><Copy size={15}/> 複製地圖連結</button><a href={url} target="_blank" rel="noreferrer">預覽客人版 ↗</a><button type="button" onClick={()=>{onLink?.('');setFeedback('已移出文字，原連結在效期內仍可使用。');}}>從文字移除</button></div>:
        <button type="button" className="ta-primary" disabled={!data||busy||!data.items.some(i=>i.xy)} onClick={share}>{busy?'建立中…':'建立連結並加入分享文字'}</button>}
      {data&&!data.items.some(i=>i.xy)&&<p>所選物件都沒有可核對的點位，請檢查地址或改用下方路段位置圖。</p>}
      {feedback&&<p role="status">{feedback}</p>}
    </div>}
    {error?<p role="alert">{error}　<a href={ATLAS} target="_blank" rel="noreferrer">開啟生活地圖 ↗</a></p>:!data?<p role="status">正在讀取社區和生活機能…</p>:<TourView data={data}/>}
  </div>;
}
