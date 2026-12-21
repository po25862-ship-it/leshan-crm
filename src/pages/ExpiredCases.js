import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark, Building2, ChevronLeft, ChevronRight, Copy, Download, ExternalLink,
  GraduationCap, Hospital, MapPin, MapPinned, RefreshCw, Search, SlidersHorizontal, TrainFront, X,
} from "lucide-react";
import { useAuth } from "../AuthContext";
import { AREAS, defaults, csv, filterCases, fmt } from "../lib/expiredCases";
import { watchExpired, requestSync } from "../lib/expiredRepository";
import "./ExpiredCases.css";

const icons = [Building2, Hospital, GraduationCap, TrainFront, MapPinned];
const PAGE = 20;
const yearsOf = (items,key) => [...new Set(items.map(d => d[key].slice(0,3)))].sort();
const dateText = s => s ? String(+s.slice(0,4)-1911) + s.slice(4,16).replace(/-/g,"/").replace("T"," ") : "";
function loadFav(key) {
  try { return new Set(JSON.parse(localStorage.getItem(key) || "[]")); }
  catch { return new Set(); }
}

function CaseDetail({ item:d, close, fav, toggle }) {
  const ref=useRef(null);
  const [message,setMessage]=useState("");
  const price=fmt(d.price)+d.unit;
  const summary=[d.name+" #"+d.id,d.address,AREAS[d.area]+"　"+d.category,"末次開價 "+price,
    "建坪 "+d.building+"　地坪 "+d.land,d.plan+"　車位 "+d.parking,"委託 "+d.start+"　到期 "+d.end,d.branch].join("\n");
  useEffect(()=>{
    const el=ref.current;
    el.showModal();
    const overflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    return ()=>{ el.close(); document.body.style.overflow=overflow; };
  },[]);
  async function copy() {
    try { await navigator.clipboard.writeText(summary); setMessage("已複製摘要"); }
    catch { setMessage("請選取下方文字複製"); }
  }
  const facts=[
    ["社區",d.community],["物件類別",d.category],["權狀建坪",d.building],["權狀地坪",d.land],
    ["格局",d.plan==="0房0廳0衛"?"":d.plan],["車位",d.parking],["樓層",d.floor],["朝向",d.direction],
    ["委託分店",d.branch],["委託日",d.start],["用途／類別",d.use],["格局圖註記",d.pic],
    ["清單路名",d.road],["委編",d.code],["長案名",d.long],
  ];
  return <dialog ref={ref} aria-label="逾期案件詳情" className="exp-detail" onCancel={close}
    onClick={e=>{if(e.target===e.currentTarget && e.clientX<ref.current.getBoundingClientRect().left) close();}}>
    <div className="exp-dhead">
      <strong>案件詳情　#{d.id}</strong>
      <button onClick={toggle} aria-label={fav?"取消收藏":"收藏此案"} aria-pressed={fav}><Bookmark size={19} fill={fav?"currentColor":"none"}/></button>
      <button onClick={close} aria-label="關閉"><X size={21}/></button>
    </div>
    <section>
      <span className={"exp-tag exp-a"+d.area}>{AREAS[d.area]}</span>　{d.end} 到期
      <h2>{d.name}</h2><p><MapPin size={15}/> {d.address}</p>
      <div className="exp-offer">末次開價 <strong>{price}</strong>
        <div>{d.prices.map((p,i)=>p && p!=="--" && <span key={i}>開價{"一二三"[i]}　{p}</span>)}</div>
      </div>
      <dl>{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||"未登錄"}</dd></div>)}</dl>
      <p>原始清單第 {d.page} 頁。登入台灣房屋後，可依委託日、分店和路名查找，頁次可能隨更新變動。</p>
      {message.startsWith("請") && <textarea aria-label="案件摘要" readOnly value={summary} onFocus={e=>e.target.select()}/>}
    </section>
    <div className="exp-dfoot">
      <button className="btn ghost" onClick={copy}><Copy size={16}/>{message||"複製摘要"}</button>
      <a href={d.url} className="btn" rel="noreferrer" target="_blank">原始清單 <ExternalLink size={15}/></a>
    </div>
  </dialog>;
}

function SyncBar({ uid, source, state }) {
  const [clock,tick]=useState(Date.now);
  const [waiting,wait]=useState(null);
  const [note,setNote]=useState("");
  const online=clock-(state.heartbeat?.toMillis?.()||0)<360000;
  const busy=!!waiting || state.running && online;
  useEffect(()=>{const id=setInterval(()=>tick(Date.now()),10000);return ()=>clearInterval(id);},[]);
  useEffect(()=>{
    if(!waiting) return;
    if(waiting.id && waiting.id===state.requestId && state.response) {
      wait(null);setNote(state.response==="busy"?"正在同步或剛執行過，請稍等一分鐘。":"");
    } else if(clock-waiting.time>120000) {
      wait(null);setNote("Mac 未回應，請確認已喚醒並連上網路。");
    }
  },[waiting,state,clock]);
  async function send(mode) {
    const time=Date.now();
    wait({time});setNote("");
    try { wait({id:await requestSync(uid,mode),time}); }
    catch { wait(null);setNote("無法送出同步，請確認 Mac 是否在線或已有工作執行中。"); }
  }
  return <div className="exp-sync">
    <div className="exp-status" role="status">
      <span className={online?"exp-online":"exp-sleep"}>{online?(busy?"同步中":"Mac 已連線"):"Mac 未連線"}</span>
      <span>資料時間 {dateText(source.stamp)}</span>
      <span>{!online?"顯示上次同步的清單":waiting?"等待 Mac 回應":state.running?state.progress||"正在讀取公司清單":"每天 08:10 自動更新"}</span>
    </div>
    <button className="btn ghost" disabled={busy||!online} onClick={()=>send("sync")}><RefreshCw size={15}/>立即同步</button>
    <details><summary>同步紀錄</summary>
      <p>上次核對 {source.readPages} 頁，新增 {source.added.size} 筆、變更 {source.changed} 筆、移出 {source.removed} 筆。</p>
      <p>立即同步會比對清單並更新異動案件。每天由 Mac 重新讀取全部明細，休眠時於喚醒後補跑。</p>
      {source.fullAt && <p>上次完整更新 {dateText(source.fullAt)}</p>}
      <button className="btn ghost" disabled={busy||!online} onClick={()=>send("full")}>重抓全部明細</button>
    </details>
    {(note||state.error)&&<p className="exp-note" role="alert">{note||state.error}</p>}
  </div>;
}

export default function ExpiredCases() {
  const {user:{uid}}=useAuth();
  const [source,setSource]=useState(null),[state,setState]=useState({}),[error,setError]=useState("");
  const [filters,set]=useState(defaults),[expanded,expand]=useState(false),[page,setPage]=useState(1);
  const [selected,select]=useState(""),[retry,reload]=useState(0);
  const favKey="expired-cases-v1:"+uid;
  const [fav,save]=useState(()=>loadFav(favKey));
  const [localOnly,setLocalOnly]=useState(false);
  const list=useRef(null);
  useEffect(()=>watchExpired(uid, next=>{
    setSource(next);setError("");
    if(!next.added.size) set(f=>f.added?{...f,added:false}:f);
  },setState,setError),[uid,retry]);
  const filtered=useMemo(()=>source ? filterCases(source,filters,fav) : null,[source,filters,fav]);
  const options=useMemo(()=>{
    if(!source)return null;
    const unique=k=>[...new Set(source.items.map(d=>d[k]))].sort((a,b)=>a.localeCompare(b,"zh-TW"));
    return {years:yearsOf(source.items,"end"),start:yearsOf(source.items,"start").filter(y=>+y>=114),
      category:unique("category"),branch:unique("branch")};
  },[source]);
  if(!source)return <main className="exp-page"><h1>逾期案件</h1><p role="status">{error||"讀取四個商圈的逾期案件…"}</p>
    {error&&<button className="btn ghost" onClick={()=>{setError("");reload(n=>n+1);}}>重新讀取</button>}</main>;
  const {counts,items}=filtered;
  const active=source.items.find(d=>d.id===selected);
  const pages=Math.ceil(items.length/PAGE),current=Math.min(page,pages||1),offset=(current-1)*PAGE;
  function change(patch) {set(f=>({...f,...patch}));setPage(1);}
  function toggle(id) {
    const next=new Set(fav);
    if(next.has(id))next.delete(id);else next.add(id);
    save(next);
    try {localStorage.setItem(favKey,JSON.stringify([...next]));} catch {setLocalOnly(true);}
  }
  function download(){
    const url=URL.createObjectURL(new Blob([csv(items,fav)],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");
    link.href=url;link.download="龜山逾期案件_"+AREAS[filters.area]+"_"+items.length+"筆.csv";
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
  }
  function picker(key,label,values) {
    return <select aria-label={label} value={filters[key]} onChange={e=>change({[key]:e.target.value,...(key==="unit"?{min:"",max:""}:{})})}>
      {key!=="order" && <option value="">{label}</option>}{values.map(v=>{
        const [value,text]=Array.isArray(v)?v:[v,v];
        return <option key={value} value={value}>{text}</option>;
      })}</select>;
  }
  function range(label,min,max){
    return <div className="exp-range"><span>{label}</span>{[min,max].map((key,i)=>
      <input key={key} type="number" min="0" step="any" aria-label={label+(i?"上限":"下限")} placeholder={i?"最高":"最低"}
        value={filters[key]} onChange={e=>change({[key]:e.target.value,...(min==="min"&&!filters.unit?{unit:"萬元"}:{})})}/>)}</div>;
  }
  function move(n){setPage(n);list.current.scrollIntoView({block:"start"});}
  const filteredMore=["min","max","sizeMin","sizeMax","branch","parking","start"].filter(k=>filters[k]).length;
  return <main className="exp-page">
    <div className="exp-top">
      <div><h1>逾期案件</h1><span>龜山區　依到期日統計</span></div>
      <div className="exp-actions">
        <button className="btn ghost" aria-pressed={filters.onlyFav} onClick={()=>change({onlyFav:!filters.onlyFav})}><Bookmark size={16}/>收藏 {source.items.filter(d=>fav.has(d.id)).length}</button>
        <button className="btn" disabled={!items.length} onClick={download}><Download size={16}/>匯出清單</button>
      </div>
    </div>
    <SyncBar uid={uid} source={source} state={state}/>
    {error&&<p role="alert" className="exp-note">{error}</p>}
    {localOnly&&<p className="exp-note">瀏覽器無法儲存收藏，這次收藏只保留至關閉分頁。</p>}
    <nav className="exp-areas" aria-label="商圈">{AREAS.map((name,i)=>{
      const Icon=icons[i];return <button key={name} className={"exp-a"+i} aria-pressed={filters.area===i} onClick={()=>change({area:i})}>
        <Icon size={36} aria-hidden="true"/><span>{name}</span><strong>{counts[i]}</strong> 件
      </button>;
    })}</nav>
    <section className="exp-list" ref={list}>
      <div className="exp-bar">
        <div className="exp-years">{["",...options.years].map(y=>
          <button key={y} aria-pressed={filters.year===y} onClick={()=>change({year:y})}>{y?y+" 年":"全部年度"}</button>)}
          {!!source.added.size&&<button aria-pressed={filters.added} onClick={()=>change({added:!filters.added})}>新增 {source.added.size} 件</button>}
        </div>
        <label className="exp-q"><Search size={17}/><input type="search" placeholder="搜尋案名、社區、地址或編號" aria-label="搜尋案件" value={filters.q} onChange={e=>change({q:e.target.value})}/></label>
      </div>
      <div className="exp-filters">
        {picker("category","全部類別",options.category)}
        {picker("room","全部格局",[["1","1 房"],["2","2 房"],["3","3 房"],["4","4 房以上"]])}
        {picker("unit","全部開價單位",["萬元","元"])}
        <button className="btn ghost" onClick={()=>expand(!expanded)} aria-expanded={expanded}><SlidersHorizontal size={15}/>更多篩選{filteredMore?" ("+filteredMore+")":""}</button>
        <button className="exp-clear" onClick={()=>change(defaults)}>重設</button>
      </div>
      {expanded&&<div className="exp-filters exp-extra">
        {range("開價（"+(filters.unit||"萬元")+"）","min","max")}
        {range("權狀建坪","sizeMin","sizeMax")}
        {picker("branch","全部分店",options.branch)}
        {picker("start","委託年度",[...options.start.map(y=>[y,y+" 年"]),["early","114 年以前"]])}
        {picker("parking","不限車位",[["yes","有車位"],["no","未列車位"]])}
      </div>}
      <div className="exp-line"><strong aria-live="polite">共 {items.length} 件</strong>
        {picker("order","排序方式",[["end-","到期日由新到舊"],["end+","到期日由舊到新"],["total+","開價由低到高"],["total-","開價由高到低"],["size-","建坪由大到小"],["size+","建坪由小到大"]])}
      </div>
      <div className="exp-grid exp-header"><span/><span>案名／地址</span><span>商圈／類別</span><span>建坪／格局</span><span>末次開價</span><span>到期日／分店</span><span/></div>
      {items.slice(offset,offset+PAGE).map(d=><article className="exp-grid exp-row" key={d.id} onClick={()=>select(d.id)}>
        <button className="exp-book" aria-pressed={fav.has(d.id)} aria-label={(fav.has(d.id)?"取消收藏":"收藏")+d.name}
          onClick={e=>{e.stopPropagation();toggle(d.id);}}><Bookmark size={17} fill={fav.has(d.id)?"currentColor":"none"}/></button>
        <div className="exp-name"><button>{d.name}</button>{source.added.has(d.id)&&<em>新增</em>}<small>{d.address.replace(/^桃園市龜山區/,"")}</small></div>
        <div className="exp-place"><span className={"exp-tag exp-a"+d.area}>{AREAS[d.area]}</span><small>{d.category}</small></div>
        <div className="exp-size">{d.size?d.building:"地 "+d.land}<small>{d.plan==="0房0廳0衛"?"—":d.plan}</small></div>
        <div className="exp-price"><b>{fmt(d.price)}</b> {d.unit}</div>
        <div className="exp-end">{d.end}<small>{d.branch}</small></div>
        <ChevronRight className="exp-go" size={16}/>
      </article>)}
      {!items.length&&<div className="exp-empty"><Search/><p>沒有符合條件的案件</p><button className="btn ghost" onClick={()=>change(defaults)}>查看全部案件</button></div>}
      {pages>0&&<div className="exp-bottom"><span>第 {offset+1}–{Math.min(offset+PAGE,items.length)} 件</span>
        <div><button disabled={current===1} onClick={()=>move(current-1)} aria-label="上一頁"><ChevronLeft size={18}/></button>
          <select aria-label="頁次" value={current} onChange={e=>move(+e.target.value)}>{Array.from({length:pages},(_,i)=><option key={i} value={i+1}>{i+1} / {pages}</option>)}</select>
          <button disabled={current>=pages} onClick={()=>move(current+1)} aria-label="下一頁"><ChevronRight size={18}/></button></div>
      </div>}
    </section>
    <p className="exp-foot">台灣房屋地政系統　「其他」對應「其它」商圈。末次開價為歷史紀錄，收藏存於目前瀏覽器。</p>
    {active&&<CaseDetail key={active.id} item={active} close={()=>select("")} fav={fav.has(active.id)} toggle={()=>toggle(active.id)}/>}
  </main>;
}
