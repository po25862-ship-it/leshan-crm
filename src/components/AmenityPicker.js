import React,{useState} from 'react';
import {amenityKinds,distanceLabel} from '../lib/tourAtlas';

export default function AmenityPicker({row,index,options,value,onChange,busy}){
  const [kind,setKind]=useState('');
  const [search,setSearch]=useState('');
  const [limit,setLimit]=useState(15);
  const matches=options.filter(p=>p.kind===kind&&p.name.toLowerCase().includes(search.trim().toLowerCase()));
  function choose(key){
    const next={...value};
    if(key===undefined)delete next[kind];else next[kind]=key;
    onChange(next);setKind('');setSearch('');
  }
  const custom=Object.keys(value).length>0;
  return <section className="ta-picker" aria-label="選擇生活機能">
    <div className="ta-pick-head">
      <strong>{index+1}　{row.community||row.title} · 生活機能</strong>
      <button type="button" disabled={busy||!custom} onClick={()=>{onChange({});setKind('');setSearch('');}}>{custom?'恢復自動':'自動帶入中'}</button>
    </div>
    <p>依{row.kind}各選最近一處。點下方類別可更換或隱藏，僅調整這間。</p>
    <div className="ta-categories">
      {amenityKinds.map(label=>{
        const place=row.places.find(p=>p.kind===label);
        const state=value[label]===false?'已隱藏':value[label]?place?'自選':'地點已變動':'';
        return <button type="button" key={label} disabled={busy} aria-expanded={label===kind} onClick={()=>{setKind(kind===label?'':label);setSearch('');setLimit(15);}}>
          <span>{label}<small>{place&&state?state:'⌄'}</small></span>
          <strong>{place?.name||state||'附近無資料'}</strong>
          {place&&<small>{distanceLabel(place.d)}</small>}
        </button>;
      })}
    </div>
    {kind&&<div className="ta-choice">
      <div className="ta-pick-head">
        <strong>選擇{kind}</strong>
        <button type="button" disabled={busy} onClick={()=>choose(undefined)}>自動選最近</button>
        <button type="button" disabled={busy} onClick={()=>choose(false)}>隱藏{kind}</button>
        <button type="button" onClick={()=>setKind('')}>收起</button>
      </div>
      <input type="search" aria-label={'搜尋'+kind} placeholder={'搜尋'+kind+'名稱'} value={search} onChange={e=>{setSearch(e.target.value);setLimit(15);}} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/>
      <div key={kind+search} className="ta-options">
        {matches.slice(0,limit).map(p=><button type="button" key={p.id} disabled={busy} aria-pressed={row.places.some(place=>place.id===p.id)} onClick={()=>choose(p.id)}>
          <span>{p.name}</span><small>{distanceLabel(p.d)}</small>
        </button>)}
        {matches.length>limit&&<button type="button" onClick={()=>setLimit(limit+15)}>顯示更多地點</button>}
        {!matches.length&&<p>在{kind==='捷運'?' 8 ':' 2.5 '}公里內找不到符合的地點。</p>}
      </div>
    </div>}
    <p>地圖標示會避開重疊，圖片下方會列出各物件選取的地點與直線距離。</p>
  </section>;
}
