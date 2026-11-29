import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import './GuishanPatrolWorkbench.css';

export const patrolPanels = {
  changes: '今日異動', list: '物件清單', duplicates: '重錄合併', community: '社區庫存',
  followups: '開發待辦', compare: '帶看比較', mandates: '公司委託',
};

const eventLabels = {
  added: '首次發現', 'another-source': '同戶新刊登', collected: '補收刊登', reduced: '降價', raised: '漲價',
  pending: '下架待確認', returned: '原刊登重新出現', restored: '手動移回巡查',
};
const parkingLabels = { none: '無車位', flat: '平面車位', mechanical: '機械車位', present: '有車位 · 類型待確認' };
const areaNames = { a7: 'A7 已辨識', 'a7-review': 'A7 待查', all: '龜山全區' };
const areaFilter = (status, area) => area === 'all' || status === area;
const place = (row) => row?.communityGroup?.name || row?.community || '';
const numbers = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const displayTime = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const displayDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
});
const localDay = (time) => displayDay.format(time);
const money = (price, kind) => price > 0 ? numbers.format(price) + (kind === 'rent' ? ' 元／月' : ' 萬') : '未載明';
const size = (area) => area > 0 ? numbers.format(area) + ' 坪' : '未載明';
const original = 'https://lvr.land.moi.gov.tw/jsp/index.jsp';
const emptyDraft = { listingKey: '', assignee: '', lastContactDate: '', nextFollowUpDate: '', note: '' };
const emptyAreaFields = { min: '', max: '' };
const noAreaLimits = { minArea: null, maxArea: null };

export async function patrolRequest(user, view, query = {}, signal, body) {
  const headers = { Authorization: 'Bearer ' + await user.getIdToken() };
  if (body) headers['Content-Type'] = 'application/json';
  const params = new URLSearchParams(view ? { workbench: view, ...query } : query);
  const response = await fetch('/api/market-catalog?' + params.toString(), {
    headers, signal, method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '巡查功能暫時無法載入。');
  return data;
}

function RowLink({ listingKey, children }) {
  return <Link to={'/properties/market-catalog?panel=list&listing=' + encodeURIComponent(listingKey)}>{children}</Link>;
}

function ListingSource({ row, children }) {
  return <a href={row.url} target="_blank" rel="noreferrer">{children || (row.source + ' 原刊登')}</a>;
}

export function MandateBadge({ matches = [] }) {
  if (!matches.length) return null;
  const exact = matches.some((match) => match.exact);
  return <span className={'patrol-badge ' + (exact ? 'patrol-confirmed' : 'patrol-warning')}>
    {exact ? '公司已有委託' : '可能已有委託'}
  </span>;
}

export function MandateMatches({ matches = [] }) {
  if (!matches.length) return null;
  return <div className="patrol-match-list">
    <MandateBadge matches={matches} />
    <ul>{matches.map((match) => <li key={match.id}>
      <Link to={'/properties?open=' + encodeURIComponent(match.id)}>{[match.listingNo, match.title || match.store].filter(Boolean).join(' · ')}</Link>
      {' · '}{[match.store, match.reason].filter(Boolean).join(' · ')}
    </li>)}</ul>
  </div>;
}

function EventLine({ event, showTitle }) {
  const changed = ['reduced', 'raised'].includes(event.type);
  return <div className="patrol-event">
    <span className={'patrol-badge patrol-event-' + event.type}>{eventLabels[event.type]}</span>
    {showTitle && <RowLink listingKey={event.key}>{event.title}</RowLink>}
    <span>{event.source}</span>
    {changed ? <strong>{money(event.before, event.kind)} → {money(event.after, event.kind)}</strong> :
      event.after > 0 && <strong>{money(event.after, event.kind)}</strong>}
    <time dateTime={new Date(event.at).toISOString()}>{displayTime.format(event.at)}</time>
  </div>;
}

export function PatrolTimeline({ user, listingKey, revision }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    patrolRequest(user, 'timeline', { listingKey }, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult(data);
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ error: error.message });
    });
    return () => controller.abort();
  }, [user, listingKey, revision, attempt]);
  return <details className="patrol-timeline">
    <summary>刊登與調價歷程</summary>
    {!result && <p role="status">載入歷程中…</p>}
    {result?.error && <p role="alert">{result.error} <button type="button" className="btn ghost" onClick={() => setAttempt(attempt + 1)}>重試</button></p>}
    {result?.events?.length === 0 && <p>這筆刊登暫無已記錄的異動。</p>}
    {result?.events?.map((event) => <EventLine key={event.at + event.type} event={event} />)}
  </details>;
}

function AreaSelect({ value, onChange }) {
  return <label>範圍<select value={value} onChange={(event) => onChange(event.target.value)}>
    {Object.entries(areaNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select></label>;
}

function RowActions({ row, track, choose, selected }) {
  return <div className="patrol-inline">
    <button type="button" className="btn ghost" onClick={() => track(row.key)}>追蹤</button>
    {!row.availability && <button type="button" className="btn ghost" onClick={() => choose(row.key)} aria-pressed={selected}>
      {selected ? '取消比較' : '加入比較'}
    </button>}
  </div>;
}

function Changes({ data, rows, area, setArea, track, choose, selected }) {
  const [range, setRange] = useState('today');
  const [category, setCategory] = useState('');
  const [limit, setLimit] = useState(20);
  const now = Date.now();
  const since = range === 'today' ? localDay(now) : localDay(now - (Number(range) - 1) * 86400000);
  const groupMap = new Map(data.groups.map((group) => [group.id, group]));
  const inRange = data.events.filter((event) => localDay(event.at) >= since && areaFilter(event.areaStatus, area));
  const changes = new Map();
  for (const event of inRange) {
    if (category && event.type !== category) continue;
    if (!changes.has(event.groupId)) changes.set(event.groupId, []);
    changes.get(event.groupId).push(event);
  }
  const counts = new Map(Object.keys(eventLabels).map((type) => [type,
    new Set(inRange.filter((event) => event.type === type).map((event) => event.groupId)).size]));
  return <>
    <div className="patrol-filters">
      <AreaSelect value={area} onChange={setArea} />
      <label>期間<select value={range} onChange={(event) => { setRange(event.target.value); setLimit(20); }}>
        <option value="today">今日 {localDay(now)}</option><option value="7">最近 7 天</option><option value="30">最近 30 天</option>
      </select></label>
    </div>
    <div className="patrol-stats" aria-label="異動統計">
      {Object.entries(eventLabels).map(([type, label]) => <button key={type} type="button" aria-pressed={type === category}
        onClick={() => { setCategory(category === type ? '' : type); setLimit(20); }}>
        <strong>{counts.get(type)}</strong> {label}
      </button>)}
    </div>
    {!changes.size && <p>這個範圍及期間沒有符合的異動。</p>}
    <div className="patrol-cards">
      {[...changes].slice(0, limit).map(([id, events]) => {
        const group = groupMap.get(id);
        const item = rows.get(group?.primaryKey) || rows.get(events[0].key);
        return <article key={id} className="patrol-card">
          <header className="patrol-card-header">
            <div><strong>{item ? <RowLink listingKey={item.key}>{item.title}</RowLink> : events[0].title}</strong>
              <p>{[group?.communityName || events[0].community, group?.firstSeen && '最早發現 ' + group.firstSeen].filter(Boolean).join(' · ')}</p></div>
            {item && <RowActions row={item} track={track} choose={choose} selected={selected.includes(item.key)} />}
          </header>
          <MandateBadge matches={data.internalByKey[item?.key]} />
          {events.map((event) => <EventLine key={event.key + event.at + event.type} event={event} showTitle={event.key !== item?.key && rows.has(event.key)} />)}
        </article>;
      })}
    </div>
    {changes.size > limit && <button type="button" className="btn ghost" onClick={() => setLimit(limit + 20)}>顯示更多異動</button>}
  </>;
}

function RecordPicker({ rows, selected, onChoose, limit, allowPending = false }) {
  const [search, setSearch] = useState('');
  const term = search.normalize('NFKC').trim().toLowerCase();
  const candidates = [...rows.values()].filter((row) => (allowPending || !row.availability) &&
    [row.title, place(row), row.source, row.id].join(' ').normalize('NFKC').toLowerCase().includes(term)).slice(0, 12);
  return <div className="patrol-picker">
    <label>搜尋刊登 <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="案名、社區或刊登編號" /></label>
    {selected.length > 0 && <ul className="patrol-selection">{selected.map((key) => <li key={key}>
      {rows.get(key)?.title || key} <button type="button" onClick={() => onChoose(key)} aria-label={'移除 ' + (rows.get(key)?.title || key)}>×</button>
    </li>)}</ul>}
    {term && <ul>{candidates.map((row) => <li key={row.key}>
      <label><input type="checkbox" checked={selected.includes(row.key)} disabled={selected.length >= limit && !selected.includes(row.key)}
        onChange={() => onChoose(row.key)} /> {row.title} · {row.source} · {money(row.price, row.kind)}</label>
    </li>)}</ul>}
    {term && !candidates.length && <p>找不到相符的刊登。</p>}
  </div>;
}

function Duplicates({ data, rows, area, setArea, act, busy, track }) {
  const [selected, setSelected] = useState([]);
  const [limit, setLimit] = useState(20);
  const suggestions = data.suggestions.filter(({ keys, memberKeys = keys }) =>
    memberKeys.some((key) => areaFilter(rows.get(key)?.marketArea?.status, area)));
  const groups = data.groups.filter((group) => group.keys.length > 1 && areaFilter(group.areaStatus, area));
  function choose(key) {
    setSelected((values) => values.includes(key) ? values.filter((item) => item !== key) : [...values, key]);
  }
  async function merge(keys) {
    if (await act({ patrolAction: 'merge', keys })) setSelected([]);
  }
  return <>
    <div className="patrol-filters"><AreaSelect value={area} onChange={setArea} /></div>
    {data.canManage && <details className="patrol-timeline">
      <summary>手動選擇同一戶的刊登</summary>
      <RecordPicker rows={rows} selected={selected} onChoose={choose} limit={20} allowPending />
      <button type="button" className="btn primary" disabled={busy || selected.length < 2} onClick={() => merge(selected)}>確認合併 {selected.length} 筆</button>
    </details>}
    <h2>疑似同戶（{suggestions.length} 組）</h2>
    {!suggestions.length && <p>目前沒有需核對的同戶候選。</p>}
    <div className="patrol-cards">{suggestions.slice(0, limit).map(({ keys, memberKeys = keys, areaDifference }) => {
      const pendingCount = memberKeys.filter((key) => rows.get(key)?.availability).length;
      return <article className="patrol-card" key={keys.join('|')}>
        <header className="patrol-card-header">
          <div><strong>{place(rows.get(memberKeys[0]))} · 同樓層 · 總坪差 {numbers.format(areaDifference)} 坪</strong>
            <p>{memberKeys.length - pendingCount} 筆原刊登仍在巡查 · {pendingCount} 筆下架待確認</p>
          </div>
          {data.canManage && <button type="button" className="btn ghost" disabled={busy} onClick={() => merge(keys)}>確認同戶並合併</button>}
        </header>
        <Members keys={memberKeys} rows={rows} />
      </article>;
    })}</div>
    <h2>已合併（{groups.length} 戶）</h2>
    {!groups.length && <p>這個範圍目前沒有已合併的刊登。</p>}
    <div className="patrol-cards">{groups.slice(0, limit).map((group) => <article key={group.id} className="patrol-card">
      <header className="patrol-card-header"><div><strong>{group.communityName || '社區待確認'} · 1 戶／{group.keys.length} 筆刊登</strong>
        <p>{group.evidence === 'manual' ? '手動確認' : '刊登門牌、樓層及坪數一致'} · 最早發現 {group.firstSeen}</p></div>
        <button type="button" className="btn ghost" onClick={() => track(group.primaryKey)}>追蹤這戶</button>
      </header>
      <Members keys={group.keys} rows={rows} split={data.canManage ? (key) => act({ patrolAction: 'split', keys: [key] }) : null} busy={busy} />
    </article>)}</div>
    {Math.max(groups.length, suggestions.length) > limit &&
      <button type="button" className="btn ghost" onClick={() => setLimit(limit + 20)}>顯示更多</button>}
  </>;
}

function Members({ keys, rows, split, busy }) {
  return <ul className="patrol-members">{keys.map((key) => {
    const row = rows.get(key);
    return row && <li key={key}>
      <div><RowLink listingKey={key}>{row.title}</RowLink>
        <p>{[[row.source, row.id].filter(Boolean).join(' #'), row.floor, row.layout, row.areaText || size(row.area), money(row.price, row.kind)].filter(Boolean).join(' · ')}</p>
        {row.availability && <span className="patrol-badge patrol-event-pending">下架待確認</span>}
      </div>
      <ListingSource row={row} />
      {split && <button type="button" onClick={() => split(key)} className="btn ghost" disabled={busy}>拆回單筆</button>}
    </li>;
  })}</ul>;
}

function useCommunitySales(user, community, rooms, minArea, maxArea) {
  const key = JSON.stringify([community, rooms, minArea, maxArea]);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!community) return undefined;
    const controller = new AbortController();
    const query = { community };
    if (rooms !== '') query.rooms = rooms;
    if (minArea !== null) query.minArea = minArea;
    if (maxArea !== null) query.maxArea = maxArea;
    patrolRequest(user, 'community', query, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ key, data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ key, error: error.message });
    });
    return () => controller.abort();
  }, [user, community, rooms, minArea, maxArea, key, attempt]);
  return { ...(result?.key === key ? result : {}), retry: () => setAttempt(attempt + 1) };
}

function roomLayout({ rooms, halls, baths }) {
  return [[rooms, '房'], [halls, '廳'], [baths, '衛']]
    .filter(([count]) => Number.isInteger(count))
    .map(([count, unit]) => count + unit)
    .join('') || '格局未載明';
}

function SaleRows({ user, community, rooms = '', minArea = null, maxArea = null, compact = false }) {
  const { data, error, retry } = useCommunitySales(user, community, rooms, minArea, maxArea);
  if (!community) return <p>需核對社區後才能查找同社區成交。</p>;
  if (error) return <p role="alert">{error} <button type="button" onClick={retry} className="btn ghost">重試查詢</button></p>;
  if (!data) return <p role="status">載入同社區成交…</p>;
  if (!data.source) return <p>同社區買賣實價暫無可用資料。 <a href={original} target="_blank" rel="noreferrer">查詢實價登錄</a></p>;
  return <div className="patrol-sales">
    <p>近一年{rooms ? ' ' + rooms + ' 房' : ''}成交 {data.count || 0} 筆
      {data.source.publishedDate && ' · 資料發布 ' + data.source.publishedDate}{data.source.stale && ' · 沿用上次資料'}</p>
    {data.sales?.length ? <ul>{data.sales.slice(0, compact ? 3 : 8).map((sale) => <li key={sale.key}>
      <time dateTime={sale.date}>{sale.date}</time> · {sale.floor || '樓層未載明'} · {roomLayout(sale)} · 登錄總坪 {size(sale.area)} · <strong>{money(sale.price / 10000)}</strong>
    </li>)}</ul> : <p>沒有符合條件的成交紀錄。</p>}
    <a href={original} target="_blank" rel="noreferrer">內政部實價登錄</a>
  </div>;
}

function Communities({ user, data, rows, area, setArea }) {
  const [selected, setSelected] = useState('');
  const [rooms, setRooms] = useState('');
  const [areaFields, setAreaFields] = useState(emptyAreaFields);
  const [areaLimits, setAreaLimits] = useState(noAreaLimits);
  const [areaError, setAreaError] = useState('');
  const { minArea, maxArea } = areaLimits;
  const hasAreaFilter = minArea !== null || maxArea !== null;
  const entries = data.inventory.filter((item) => areaFilter(item.areaStatus, area));
  const active = entries.find((item) => item.key === selected) || entries[0];
  const inventory = data.groups.filter((group) => group.communityKey === active?.key && group.activeCount > 0 && group.kind === 'sale')
    .flatMap((group) => {
      const matches = group.keys.map((key) => rows.get(key)).filter((row) => {
        if (!row || row.availability) return false;
        const details = data.comparison[row.key];
        if (rooms && details?.rooms !== Number(rooms)) return false;
        const total = details?.totalArea;
        return !hasAreaFilter || (total > 0 && (minArea === null || total >= minArea) && (maxArea === null || total <= maxArea));
      });
      if (!matches.length) return [];
      const prices = matches.filter((row) => !row.priceReview && row.price > 0).map((row) => row.price);
      return [{ id: group.id, row: matches[0], count: matches.length, prices }];
    });
  const prices = inventory.flatMap((group) => group.prices);
  const min = prices.length ? Math.min(...prices) : null;
  const max = prices.length ? Math.max(...prices) : null;
  const reductions = new Set(data.events.filter((event) => event.type === 'reduced').map((event) => event.groupId));

  function applyArea(event) {
    event.preventDefault();
    const lower = areaFields.min === '' ? null : Number(areaFields.min);
    const upper = areaFields.max === '' ? null : Number(areaFields.max);
    if (lower !== null && upper !== null && lower > upper) {
      setAreaError('總坪數下限須小於或等於上限。');
      return;
    }
    setAreaError('');
    setAreaLimits({ minArea: lower, maxArea: upper });
  }

  function editArea(field, value) {
    setAreaFields({ ...areaFields, [field]: value });
    setAreaError('');
  }

  function clearArea() {
    setAreaFields(emptyAreaFields);
    setAreaLimits(noAreaLimits);
    setAreaError('');
  }

  return <>
    <form className="patrol-filters" onSubmit={applyArea}>
      <AreaSelect value={area} onChange={setArea} />
      <label>社區<select value={active?.key || ''} onChange={(event) => setSelected(event.target.value)}>
        {!entries.length && <option value="">沒有在售資料</option>}
        {entries.map((item) => <option key={item.key} value={item.key}>{item.name}（{item.units} 戶）</option>)}
      </select></label>
      <label>房數<select value={rooms} onChange={(event) => setRooms(event.target.value)}>
        <option value="">全部房數</option>{[1, 2, 3, 4, 5, 6].map((num) => <option key={num} value={num}>{num} 房</option>)}
      </select></label>
      <label>總坪數下限 <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="不限" className="patrol-area-input"
        value={areaFields.min} onChange={(event) => editArea('min', event.target.value)} /></label>
      <label>總坪數上限 <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="不限" className="patrol-area-input"
        value={areaFields.max} onChange={(event) => editArea('max', event.target.value)} /></label>
      <button type="submit" className="btn ghost">套用坪數</button>
      {(hasAreaFilter || areaFields.min || areaFields.max) &&
        <button type="button" className="btn ghost" onClick={clearArea}>清除坪數</button>}
    </form>
    {areaError && <p role="alert">{areaError}</p>}
    {hasAreaFilter && <p className="patrol-applied-area" role="status">
      總坪數 {minArea === null ? numbers.format(maxArea) + ' 坪以下' :
        maxArea === null ? numbers.format(minArea) + ' 坪以上' : numbers.format(minArea) + '–' + numbers.format(maxArea) + ' 坪'}
    </p>}
    {active && <div className="patrol-community-grid">
      <section className="patrol-card">
        <h2>{active.name} · 市場在售</h2>
        <p><strong>{inventory.length} 戶</strong> · {inventory.reduce((count, group) => count + group.count, 0)} 筆刊登
          {' · '}近 30 天有 {inventory.filter((group) => reductions.has(group.id)).length} 戶刊登降價</p>
        {inventory.length ? <p>開價 {money(min)}{max !== min && '～' + money(max)}</p> : <p>沒有符合條件的在售刊登。</p>}
        <ul className="patrol-members">{inventory.map(({ id, row, count, prices: offers }) => {
          const details = data.comparison[row.key];
          const layout = row.layout?.trim().replace(/房[（(]室[）)]/g, '房') || roomLayout(details || {});
          const areaText = details?.totalArea > 0 ? '刊登總坪 ' + size(details.totalArea) : row.areaText || '總坪未載明';
          return <li key={id}>
            <div>
              <RowLink listingKey={row.key}>{row.title}</RowLink>
              <p className="patrol-community-facts">{[layout, areaText, row.floor].filter(Boolean).join(' · ')}</p>
            </div>
            <span><strong>{money(offers.length ? Math.min(...offers) : null)}</strong> · {count} 筆</span>
          </li>;
        })}</ul>
      </section>
      <section className="patrol-card"><h2>{active.name} · 實價成交</h2>
        <SaleRows user={user} community={active.key} rooms={rooms} minArea={minArea} maxArea={maxArea} />
      </section>
    </div>}
  </>;
}

function Followups({ data, rows, selectedKey, setSelectedKey, act, busy }) {
  const [filter, setFilter] = useState('mine');
  const [draft, setDraft] = useState(emptyDraft);
  const [notice, setNotice] = useState('');
  const current = data.followups.find((item) => item.key === selectedKey);
  useEffect(() => {
    setDraft({ ...emptyDraft, ...current, listingKey: selectedKey, assignee: current?.assignee || data.uid });
  }, [current, selectedKey, data.uid]);
  const people = new Map(data.colleagues.map(({ uid, name }) => [uid, name]));
  const candidates = [...rows.values()].sort((a, b) => a.title.localeCompare(b.title, 'zh-TW'));
  const canEdit = (entry) => !entry || data.canManage || entry.assignee === data.uid || entry.createdBy === data.uid;
  const filtered = data.followups.filter((item) =>
    filter === 'closed' ? item.status === 'closed' : item.status === 'open' && (filter === 'all' || item.assignee === data.uid))
    .sort((a, b) => Number(b.due) - Number(a.due) || b.reminders.length - a.reminders.length ||
      (a.nextFollowUpDate || '9999').localeCompare(b.nextFollowUpDate || '9999'));
  async function save(event) {
    event.preventDefault();
    setNotice('');
    if (await act({ ...draft, patrolAction: 'follow' })) setNotice('已儲存追蹤。');
  }
  return <>
    <form className="patrol-card patrol-follow-form" onSubmit={save}>
      <h2>{current ? '編輯追蹤' : '新增追蹤'}</h2>
      <label>刊登 <select value={selectedKey} required onChange={(event) => { setSelectedKey(event.target.value); setNotice(''); }}>
        <option value="">選擇刊登或從物件清單按「追蹤」</option>
        {current && !rows.has(current.key) && <option value={current.key}>{current.title}</option>}
        {candidates.map((row) => <option key={row.key} value={row.key}>{row.title} · {row.source}</option>)}
      </select></label>
      <div className="patrol-filters">
        <label>負責人 <select disabled={!canEdit(current)} value={draft.assignee} onChange={(event) => setDraft({ ...draft, assignee: event.target.value })}>
          {data.colleagues.map(({ uid, name }) => <option key={uid} value={uid}>{name}</option>)}
        </select></label>
        <label>上次聯繫 <input type="date" disabled={!canEdit(current)} value={draft.lastContactDate} onChange={(event) => setDraft({ ...draft, lastContactDate: event.target.value })} /></label>
        <label>下次跟進 <input type="date" disabled={!canEdit(current)} value={draft.nextFollowUpDate} onChange={(event) => setDraft({ ...draft, nextFollowUpDate: event.target.value })} /></label>
      </div>
      <label>團隊備註 <textarea rows={2} maxLength={500} disabled={!canEdit(current)} value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} /></label>
      <div className="patrol-inline"><button type="submit" className="btn primary" disabled={busy || !selectedKey || !canEdit(current)}>儲存追蹤</button>
        {notice && <span role="status">{notice}</span>}
      </div>
    </form>
    <div className="patrol-filters"><label>追蹤清單 <select value={filter} onChange={(event) => setFilter(event.target.value)}>
      <option value="mine">我的待辦</option><option value="all">全店待辦</option><option value="closed">已完成</option>
    </select></label></div>
    {!filtered.length && <p>目前沒有符合的追蹤。</p>}
    <div className="patrol-cards">{filtered.map((item) => <article key={item.key} className="patrol-card">
      <header className="patrol-card-header"><div><strong>{rows.has(item.key) ? <RowLink listingKey={item.key}>{item.title}</RowLink> : item.title}</strong>
        <p>{[item.community, people.get(item.assignee) || '名冊未載明', item.lastContactDate && '上次聯繫 ' + item.lastContactDate,
          item.nextFollowUpDate && '下次跟進 ' + item.nextFollowUpDate].filter(Boolean).join(' · ')}</p></div>
        {item.due && <span className="patrol-badge patrol-warning">今日到期或逾期</span>}
      </header>
      {item.note && <p>{item.note}</p>}
      {item.reminders.map((event) => <EventLine event={event} key={event.key + event.type + event.at} />)}
      {canEdit(item) && <div className="patrol-inline">
        <button type="button" className="btn ghost" onClick={() => setSelectedKey(item.key)}>編輯</button>
        {item.status === 'open' && <>
          {!!item.reminders.length && <button type="button" disabled={busy} className="btn ghost"
            onClick={() => act({ patrolAction: 'read-follow', listingKey: item.key })}>標為已讀</button>}
          <button type="button" disabled={busy} className="btn ghost" onClick={() => act({ patrolAction: 'close-follow', listingKey: item.key })}>完成追蹤</button>
        </>}
      </div>}
    </article>)}</div>
  </>;
}

function maps(query) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query);
}

const nearby = { transit: ['捷運站', '捷運站'], school: ['學校', '附近學校'], shopping: ['超市', '附近超市'] };

function Compare({ user, data, rows, selected, choose }) {
  const items = selected.map((key) => rows.get(key)).filter((row) => row && !row.availability);
  const [notice, setNotice] = useState('');
  const compareRows = [
    ['刊登開價', (row) => money(row.price, row.kind)],
    ['刊登總坪數', (row) => row.areaText || size(row.area)],
    ['主建物坪數', (row) => size(data.comparison[row.key]?.mainArea)],
    ['樓層', (row) => row.floor || '未載明'],
    ['格局', (row) => row.layout || '未載明'],
    ['車位', (row) => parkingLabels[data.comparison[row.key]?.parking] || '未載明'],
  ];
  async function copy() {
    const card = Promise.all(items.map(async (row) => {
      const communityKey = row.communityGroup?.key;
      const roomCount = data.comparison[row.key]?.rooms;
      const query = roomCount != null ? { community: communityKey, rooms: String(roomCount) } : { community: communityKey };
      const sales = communityKey ? await patrolRequest(user, 'community', query).catch(() => null) : null;
      const location = ['桃園龜山', place(row)].filter(Boolean).join(' ');
      return [
        place(row) || '龜山物件', ...compareRows.map(([label, value]) => label + ' ' + value(row)),
        ...(sales?.sales || []).slice(0, 2).map((sale) => '同社區實價 ' + [sale.date, size(sale.area), money(sale.price / 10000)].join(' · ')),
        ...Object.values(nearby).map(([word, label]) => label + ' ' + maps(location + ' ' + word)),
      ].join('\n');
    })).then((columns) => columns.join('\n\n'));
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        const payload = card.then((output) => new Blob([output], { type: 'text/plain' }));
        await navigator.clipboard.write([new window.ClipboardItem({ 'text/plain': payload })]);
      } else {
        await navigator.clipboard.writeText(await card);
      }
      setNotice('已複製比較卡。');
    } catch {
      setNotice('瀏覽器暫時無法複製，可直接選取表格內容。');
    }
  }
  return <>
    <p>選擇 2–3 筆刊登比較。主建物坪數依原刊登揭露，周邊設施可開地圖核對。</p>
    <RecordPicker rows={rows} selected={selected} onChoose={choose} limit={3} />
    {items.length >= 2 && <>
      <div className="patrol-table-wrap">
        <table className="patrol-table">
          <thead><tr><th scope="col">比對欄位</th>
            {items.map((row) => <th scope="col" key={row.key}><RowLink listingKey={row.key}>{row.title}</RowLink><br /><ListingSource row={row} /></th>)}
          </tr></thead>
          <tbody>
            {compareRows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th>
              {items.map((row) => <td key={row.key}>{value(row)}</td>)}</tr>)}
            <tr><th scope="row">同社區實價</th>{items.map((row) => <td key={row.key}>
              <SaleRows user={user} community={row.communityGroup?.key} rooms={String(data.comparison[row.key]?.rooms ?? '')} compact />
            </td>)}</tr>
            {Object.entries(nearby).map(([key, [word, label]]) => <tr key={key}><th scope="row">{label}</th>
              {items.map((row) => <td key={row.key}>
                {data.comparison[row.key]?.amenities[key] && <p>原刊登標示 {data.comparison[row.key].amenities[key]}</p>}
                <a href={maps(['桃園龜山', place(row) || row.address, word].filter(Boolean).join(' '))} target="_blank" rel="noreferrer">在地圖核對</a>
              </td>)}</tr>)}
          </tbody>
        </table>
      </div>
      <div className="patrol-inline"><button type="button" className="btn primary" onClick={copy}>複製比較卡</button><span role="status">{notice}</span></div>
    </>}
  </>;
}

function Mandates({ data, rows, area, setArea, track, choose, selected }) {
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(20);
  const records = Object.entries(data.internalByKey).filter(([key, matches]) => {
    const exact = matches.some((item) => item.exact);
    return areaFilter(rows.get(key)?.marketArea?.status, area) && (!filter || (filter === 'exact') === exact);
  }).sort((a, b) => Number(b[1].some((item) => item.exact)) - Number(a[1].some((item) => item.exact)));
  return <>
    <div className="patrol-filters">
      <AreaSelect value={area} onChange={setArea} />
      <label>委託狀態<select value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="">全部提醒</option><option value="exact">公司已有委託</option><option value="possible">可能已有委託</option>
      </select></label>
    </div>
    <p>{records.length} 筆刊登有內部委託線索。可以點開委託案核對後再分派開發。</p>
    <div className="patrol-cards">{records.slice(0, limit).map(([key, matches]) => {
      const row = rows.get(key);
      return row && <article className="patrol-card" key={key}>
        <header className="patrol-card-header"><div><strong><RowLink listingKey={key}>{row.title}</RowLink></strong>
          <p>{[place(row), row.floor, row.layout, row.source, money(row.price, row.kind)].filter(Boolean).join(' · ')}</p></div>
          <RowActions row={row} track={track} choose={choose} selected={selected.includes(key)} />
        </header>
        <MandateMatches matches={matches} />
      </article>;
    })}</div>
    {records.length > limit && <button type="button" className="btn ghost" onClick={() => setLimit(limit + 20)}>顯示更多委託</button>}
  </>;
}

export function WorkbenchNav({ active, setPanel, data, compareCount }) {
  const reminders = data?.followups.filter((item) => item.assignee === data.uid && item.status === 'open' && (item.due || item.reminders.length)).length;
  const mandates = data ? Object.values(data.internalByKey).filter((matches) => matches.some((match) => match.exact)).length : 0;
  return <nav className="patrol-nav" aria-label="巡查工作台">
    {Object.entries(patrolPanels).map(([key, label]) => <button type="button" key={key} aria-pressed={active === key} onClick={() => setPanel(key)}>
      {label}{key === 'followups' && reminders > 0 && <span className="patrol-nav-count">{reminders}</span>}
      {key === 'mandates' && mandates > 0 && <span className="patrol-nav-count">{mandates}</span>}
      {key === 'compare' && compareCount > 0 && <span className="patrol-nav-count">{compareCount}</span>}
    </button>)}
    <Link to="/buyers">買方配對 ↗</Link>
  </nav>;
}

export default function GuishanPatrolWorkbench({
  user, data, rows, panel, area, setArea, selected, choose, track, selectedKey, setSelectedKey, act, busy,
}) {
  const shared = { rows, data, area, setArea, choose, selected, track };
  if (panel === 'changes') return <Changes {...shared} />;
  if (panel === 'duplicates') return <Duplicates {...shared} act={act} busy={busy} />;
  if (panel === 'community') return <Communities {...shared} user={user} />;
  if (panel === 'followups') return <Followups {...shared} selectedKey={selectedKey} setSelectedKey={setSelectedKey} act={act} busy={busy} />;
  if (panel === 'compare') return <Compare {...shared} user={user} />;
  if (panel === 'mandates') return <Mandates {...shared} />;
  return null;
}
