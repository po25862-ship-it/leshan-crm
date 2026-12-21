import React,{useState} from 'react';
import {amenityKinds,distanceLabel} from '../lib/tourAtlas';

export default function AmenityPicker({row,index,options,value,onChange,onSave,status,busy}){
  const [kind,setKind]=useState('');
  const [search,setSearch]=useState('');
  const [limit,setLimit]=useState(15);
  const master=row.masterAmenities;
  const suggestions=master?.matches||{};
  const priority=id=>suggestions[kind]?.includes(id)?0:1;
  const matches=options.filter(p=>p.kind===kind&&p.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>priority(a.id)-priority(b.id));
  function choose(key){
    const next={...value};
    if(key===undefined)delete next[kind];else next[kind]=key;
    onChange(next);setKind('');setSearch('');
  }
  const custom=Object.keys(value).length>0;
  const profile=row.amenityProfile;
  const shared=profile?.choices||{};
  const hasShared=Object.keys(shared).length>0;
  const changed=amenityKinds.some(label=>value[label]!==shared[label]);
  const missing=amenityKinds.some(label=>value[label]&&!row.places.some(p=>p.kind===label));
  function restore(){setKind('');setSearch('');onChange(null);}
  return <section className="ta-picker" aria-label="選擇生活機能">
    <div className="ta-pick-head">
      <strong>{index+1}　{row.community||row.title} · 生活機能</strong>
      <button type="button" disabled={busy||!custom} onClick={()=>{onChange({});setKind('');setSearch('');}}>{custom?'恢復自動':'自動帶入中'}</button>
    </div>
    <p>{hasShared&&!changed?'已套用店內共用設定。':'點下方類別可更換或隱藏地點。'}未指定時優先帶入社區主檔，再依{row.kind}推薦附近地點。</p>
    {master?.unmatched?.length>0&&<p className="ta-unmatched">主檔尚未定位（僅同事可見）　{master.unmatched.map(name=>name==='A7讚市場'?'A7讚市場（尚未確認開業）':/^(A7\s*)?滯洪池公園$/.test(name)?name+'（缺公滯編號）':name).join('、')}</p>}
    <div className="ta-categories">
      {amenityKinds.map(label=>{
        const place=row.places.find(p=>p.kind===label);
        if((label==='公車'||label==='交流道')&&!suggestions[label]&&value[label]===undefined&&shared[label]===undefined)return null;
        const state=value[label]===false?'已隱藏':value[label]?place?(value[label]===shared[label]?'共用':'自選'):'地點已變動':
          suggestions[label]?.includes(place?.id)?'主檔':'附近';
        return <button type="button" key={label} disabled={busy} aria-expanded={label===kind} onClick={()=>{setKind(kind===label?'':label);setSearch('');setLimit(15);}}>
          <span>{label}<small>{place&&state?state:'⌄'}</small></span>
          <strong>{place?.name||(state==='附近'?'附近無資料':state)}</strong>
          {place&&<small>{distanceLabel(place.d)}</small>}
        </button>;
      })}
    </div>
    {kind&&<div className="ta-choice">
      <div className="ta-pick-head">
        <strong>選擇{kind}</strong>
        <button type="button" disabled={busy} onClick={()=>choose(undefined)}>{suggestions[kind]?'依社區主檔':'自動選最近'}</button>
        <button type="button" disabled={busy} onClick={()=>choose(false)}>隱藏{kind}</button>
        <button type="button" onClick={()=>setKind('')}>收起</button>
      </div>
      <input type="search" aria-label={'搜尋'+kind} placeholder={'搜尋'+kind+'名稱'} value={search} onChange={e=>{setSearch(e.target.value);setLimit(15);}} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/>
      <div key={kind+search} className="ta-options">
        {matches.slice(0,limit).map(p=><button type="button" key={p.id} disabled={busy} aria-pressed={row.places.some(place=>place.id===p.id)} onClick={()=>choose(p.id)}>
          <span>{p.name}{suggestions[kind]?.includes(p.id)&&<small> · 主檔</small>}</span><small>{distanceLabel(p.d)}</small>
        </button>)}
        {matches.length>limit&&<button type="button" onClick={()=>setLimit(limit+15)}>顯示更多地點</button>}
        {!matches.length&&<p>附近找不到符合的地點。</p>}
      </div>
    </div>}
    {profile?<div className="ta-community">
      <div className="ta-community-actions">
        {changed&&hasShared&&<button type="button" disabled={busy} onClick={restore}>套用店內設定</button>}
        <button type="button" className="ta-store" disabled={busy||!changed||missing} onClick={onSave}>
          {changed?(custom?'存為社區共用':'將社區共用恢復自動'):hasShared?'已套用社區共用':'存為社區共用'}
        </button>
      </div>
      {missing?<p role="alert">有地點已變動，請重新選擇或改為自動。</p>:
        <p>{changed?'目前只改這間。儲存後會更新全店「'+row.community+'」的預設，包含隱藏的類別。':'選好地點後可存為社區共用，同事下次開啟就會帶入。'}</p>}
      {status&&<strong role={status.error?'alert':'status'}>{status.message}</strong>}
    </div>:<p>尚未核對到唯一社區，這次選擇只用於本次分享。</p>}
    <p>地圖標示會避開重疊，圖片下方會列出各物件選取的地點與直線距離。</p>
  </section>;
}
