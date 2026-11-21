import React, {useMemo,useState} from 'react';
import SearchSelect from './SearchSelect';
import SurveyCommunityMasterEditor from './SurveyCommunityMasterEditor';
import catalog from '../lib/a7-community-options.json';
import {applyCommunity,canonicalCommunity,communityKey,communityValues,indexCommunities,keyFor} from '../lib/propertySurveyCommunities';

export default function SurveyCommunityDefaults({
  record,properties,presets,master,canManage,loading,disabled,onApply,onSave,onSaveMaster,onReloadMaster
}) {
  const [query,setQuery] = useState('');
  const [editingName,setEditingName] = useState('');
  const current = canonicalCommunity(record.salesData?.community_name);
  const currentKey = communityKey(current);
  const {options,shared,personal} = useMemo(()=>{
    const shared = indexCommunities(master);
    const personal = indexCommunities(presets);
    const names = new Map();
    for(const item of [...catalog.communities,...master,...presets,...properties.map(property=>({name:property.communityName})),{name:current}]){
      const name = canonicalCommunity(item.name);
      const key = communityKey(name);
      if(!name||names.has(key))continue;
      const entry = shared.get(key);
      names.set(key,{
        value:name,label:name,searchText:item.aliases?.join(' '),
        description:entry?'店內共用'+(entry.towers.length?` · ${entry.towers.length} 棟`:''):personal.has(key)?'個人預設':undefined
      });
    }
    const options = [...names.values()].sort((a,b)=>Number(shared.has(communityKey(b.value)))-Number(shared.has(communityKey(a.value)))||a.label.localeCompare(b.label,'zh-Hant'));
    return {options,shared,personal};
  },[current,properties,presets,master]);
  const typed = canonicalCommunity(query);
  const choices = typed&&!options.some(option=>communityKey(option.value)===communityKey(typed))
    ? [...options,{value:typed,label:`使用「${typed}」`}]
    : options;
  const entry = shared.get(currentKey);
  const personalPreset = personal.get(currentKey);
  const towerName = record.salesData?.community_tower || '';
  const tower = entry?.towers.find(item=>keyFor(item.name)===keyFor(towerName));
  const values = communityValues(record.salesData);
  const busy = loading||disabled;

  function apply(name,selectedTower='',usePersonal=false) {
    const key = communityKey(name);
    const sharedEntry = !usePersonal&&shared.get(key);
    const preset = sharedEntry||personal.get(key);
    const result = applyCommunity(record.salesData||{},record.communityAppliedValues,name,preset,selectedTower);
    const count = Object.keys(result.communityAppliedValues).length;
    let message = preset?`「${name}」已套用${sharedEntry?'店內主檔':'個人預設'}，共 ${count} 項。`:`已選擇「${name}」，此社區尚無預設資料。`;
    if(sharedEntry?.towers.length&&!selectedTower)message += '請選棟別，或填入這張物調的完工日。';
    if(result.retained.length)message += `保留單案已填的${result.retained.join('、')}，請核對。`;
    setQuery('');
    onApply(result,message);
  }

  const selectedDate = record.salesData?.completion_date;
  return <section className="panel survey-community">
    <h3>店內社區主檔</h3>
    <div className="survey-import-row survey-crm-import">
      <SearchSelect label="選擇社區" value={current} options={choices} onChange={name=>apply(name,communityKey(name)===currentKey?tower?.name:'')} onSearchInput={setQuery} allowCustom={false} disabled={busy||!!editingName} maxLength={80} placeholder="搜尋社區名稱"/>
      {entry?.towers.length>0&&<label className="survey-community-tower">棟別
        <select value={tower?.name||''} disabled={busy||!!editingName} onChange={event=>apply(current,event.target.value)}>
          <option value="">請選棟別</option>
          {entry.towers.map(item=><option key={item.name} value={item.name}>{item.name} · {item.completionDate}</option>)}
        </select>
      </label>}
    </div>
    <p className="survey-hint">
      {loading?'正在讀取社區主檔…':entry?.towers.length
        ? selectedDate?`本張物調完工日　${selectedDate}`:'選棟別即可帶入完工日，也可在「物件現況」自行填寫。'
        : '選社區後會帶入已有的生活圈、戶數、警衛管理及垃圾處理資料。'}
    </p>
    <div className="survey-import-row survey-community-actions">
      {current&&<button type="button" className="btn ghost" disabled={busy||!!editingName} onClick={()=>apply(current,tower?.name)}>重新帶入社區資料</button>}
      <button type="button" className="btn ghost" disabled={busy||!!editingName} onClick={onReloadMaster}>重新讀取主檔</button>
      {canManage&&current&&<button type="button" className="btn ghost" disabled={busy||!!editingName} onClick={()=>setEditingName(current)}>維護社區主檔</button>}
    </div>
    {canManage&&editingName&&<SurveyCommunityMasterEditor
      name={editingName} entry={shared.get(communityKey(editingName))}
      caseValues={communityKey(editingName)===currentKey?values:{}} disabled={disabled}
      onCancel={()=>setEditingName('')}
      onSave={async draft=>{if(await onSaveMaster(draft))setEditingName('');}}
    />}
    {current&&(personalPreset||Object.keys(values).length>0)&&<details className="survey-community-personal">
      <summary>個人預設</summary>
      <div className="survey-import-row">
        {personalPreset&&<button type="button" className="btn ghost" disabled={busy||!!editingName} onClick={()=>apply(current,'',true)}>帶入我的個人預設</button>}
        <button type="button" className="btn ghost" disabled={busy||!!editingName||!Object.keys(values).length} onClick={()=>onSave({name:current,values})}>{personalPreset?'更新我的社區預設':'儲存為我的社區預設'}</button>
      </div>
    </details>}
  </section>;
}
