import React,{useState} from 'react';
import {FIELDS,MAX_TOWERS,normalizeSharedCommunity} from '../lib/propertySurveyCommunities';

const fields = FIELDS.filter(([key])=>key!=='completion_date');

export default function SurveyCommunityMasterEditor({name,entry,caseValues,disabled,onCancel,onSave}) {
  const [values,setValues] = useState(()=>({...entry?.values}));
  const [towers,setTowers] = useState(()=>entry?.towers||[]);
  const [revision] = useState(entry?.revision||0);
  const [error,setError] = useState('');
  const canFill = fields.some(([key])=>!values[key]?.trim()&&caseValues[key]);
  function fillBlanks() {
    setValues(current=>({...current,...Object.fromEntries(fields.flatMap(([key])=>!current[key]?.trim()&&caseValues[key]?[[key,caseValues[key]]]:[]))}));
  }
  function setTower(index,key,value) {
    setTowers(rows=>rows.map((row,i)=>i===index?{...row,[key]:value}:row));
  }
  function submit(event) {
    event.preventDefault();
    if(disabled)return;
    try{
      const next=normalizeSharedCommunity({name,values,towers});
      setError('');
      onSave({...next,revision});
    }catch(failure){setError(failure.message);}
  }
  return <form className="survey-master-editor" onSubmit={submit}>
    <fieldset disabled={disabled}>
      <legend>維護「{name}」共用資料</legend>
      <div className="survey-fields">
        {fields.map(([key,label])=><label key={key}>{label}
          <input value={values[key]||''} maxLength={180} onChange={event=>setValues({...values,[key]:event.target.value})}/>
        </label>)}
        {towers.length===0&&<label>社區統一完工日
          <input value={values.completion_date||''} maxLength={80} placeholder="各棟同日才填" onChange={event=>setValues({...values,completion_date:event.target.value})}/>
        </label>}
      </div>
      <h4>依棟別設定完工日</h4>
      <p className="survey-hint">有棟別資料時，選定棟別才會自動填入完工日。</p>
      {towers.map((tower,index)=><div className="survey-tower-row" key={index}>
        <label>棟別名稱<input value={tower.name} maxLength={60} placeholder="例如 A 棟" onChange={event=>setTower(index,'name',event.target.value)}/></label>
        <label>棟別完工日<input value={tower.completionDate} maxLength={80} placeholder="例如 民國110年11月19日" onChange={event=>setTower(index,'completionDate',event.target.value)}/></label>
        <button type="button" className="btn ghost" aria-label={`移除第 ${index+1} 筆棟別`} onClick={()=>setTowers(rows=>rows.filter((_,i)=>i!==index))}>移除</button>
      </div>)}
      <div className="survey-import-row survey-community-actions">
        <button type="button" className="btn ghost" disabled={towers.length>=MAX_TOWERS} onClick={()=>setTowers(rows=>[...rows,{name:'',completionDate:''}])}>新增棟別</button>
        <button type="button" className="btn ghost" disabled={!canFill} onClick={fillBlanks}>從這張物調補入空白欄</button>
      </div>
      {error&&<p className="survey-error" role="alert">{error}</p>}
      <div className="survey-import-row survey-community-actions">
        <button type="submit" className="btn">儲存店內主檔</button>
        <button type="button" className="btn ghost" onClick={onCancel}>取消維護</button>
      </div>
    </fieldset>
  </form>;
}
