import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import GuishanPatrolWorkbench, {
  MandateBadge, MandateMatches, PatrolTimeline, WorkbenchNav, patrolPanels, patrolRequest,
} from './GuishanPatrolWorkbench';
import './GuishanMarketCatalog.css';

const types = { rent: '屋主自租', owner: '屋主自售', agency: '仲介售屋' };
const numbers = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const taipeiTime = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const pageSize = 25;
const defaultListFilters = { query: '', area: 'all', kind: '', source: '', community: '' };
const refreshInterval = 5 * 60 * 1000;
const unknownCommunity = 'awaiting-community';
const availabilityReasons = {
  snapshot: '較新的來源快照未收錄',
  unreachable: '原始刊登頁兩次回報找不到',
  'source-removed': '原始刊登頁已標示下架',
  manual: '手動移入',
};
const communityMethods = { door: '刊登門牌比對', listed: '刊登社區名稱', title: '案名比對', details: '刊登內文比對' };
const comparisonMessages = {
  conflict: '刊登的地址、樓層或社區線索有衝突，需先核對。',
  insufficient: '可用的路段、樓層、坪數或格局線索不足，暫無法縮小門牌範圍。',
  unavailable: '這類實價資料暫時無法取得，稍後可重新查核。',
  'no-match': '這批實價資料裡沒有找到符合條件的門牌。',
};
const presaleMessages = {
  conflict: '刊登的社區或地址線索有衝突，需先核對建案。',
  unavailable: '預售屋實價資料暫時無法取得。',
  'no-project-history': '目前的公開紀錄中，沒有找到能對應這個社區的預售建案。',
  'project-unknown': '刊登資料裡沒有可比對的預售建案線索。',
  'ambiguous-project': '目前線索對應到多個預售建案，需先核對建案名稱。',
};
const presaleLevels = {
  floor: '優先顯示同樓層、坪數相近的紀錄。',
  similar: '顯示坪數相近的預售紀錄，供棟戶核對。',
  project: '顯示同建案的歷史成交，供價格參考。',
};
const officialRealPriceUrl = 'https://lvr.land.moi.gov.tw/jsp/index.jsp';

export function PropertyCatalogNav() {
  return <nav className="guishan-property-nav" aria-label="物件管理分頁">
    <NavLink to="/properties" end>委託物件</NavLink>
    <NavLink to="/properties/market-catalog">龜山市場巡查</NavLink>
  </nav>;
}

async function catalogRequest(user, body, signal, listingKey = '') {
  const token = await user.getIdToken();
  const headers = { Authorization: `Bearer ${token}` };
  if (body) headers['Content-Type'] = 'application/json';
  const path = listingKey ? `/api/market-catalog?listingKey=${encodeURIComponent(listingKey)}` : '/api/market-catalog';
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET', headers, signal,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '市場巡查暫時無法使用，請稍後重試。');
  return data;
}

function formatPrice(item) {
  if (item.price === null) return item.priceReview ? '待核對' : '未載明';
  return `${numbers.format(item.price)} ${item.kind === 'rent' ? '元／月' : '萬'}`;
}

function formatArea(item) {
  return item.areaText || (item.area === null ? '未載明' : `${numbers.format(item.area)} 坪`);
}

function communityOf(item) {
  return item.communityGroup || (item.community
    ? { name: item.community, key: `listed:${item.community}`, status: 'listed', method: 'listed' }
    : { name: '', status: 'unknown' });
}

function searchText(value) {
  return String(value || '').normalize('NFKC').replace(/臺/g, '台').toLocaleLowerCase();
}

function RealPriceSource({ source, label }) {
  if (!source) return null;
  const years = [...(source.years || [])].sort((a, b) => a - b);
  const first = years[0];
  const last = years[years.length - 1];
  const period = years.length > 2 ? `${first}–${last}` : years.join('、');
  return <p className="guishan-doorplates-meta">
    {label}
    {period && ` · ${period} 年`}
    {source.publishedDate && ` · 資料發布 ${source.publishedDate}`}
    {source.stale && ' · 沿用上次資料'}
    {!!source.missingYears?.length && ` · 暫缺 ${source.missingYears.join('、')} 年`}
  </p>;
}

function CandidateHeading({ title, bestMatch }) {
  return <div className="guishan-candidate-heading">
    <strong>{title}</strong>
    {bestMatch && <span className="guishan-best-match-label">最符合</span>}
  </div>;
}

function PresaleComparison({ result }) {
  if (!result) return null;
  return <section className="guishan-presales" aria-label="預售屋成交紀錄">
    <h3>預售屋成交紀錄</h3>
    <RealPriceSource source={result.source} label="龜山區預售屋實價" />
    {result.status === 'found' ? <>
      <p><strong>{result.project}</strong>{` · 同建案 ${numbers.format(result.total)} 筆。`}{presaleLevels[result.level]}</p>
      <ol className="guishan-candidates">
        {result.candidates.map((candidate) => <li key={candidate.key} className={candidate.bestMatch ? 'guishan-best-match' : undefined}>
          <CandidateHeading title={candidate.building || '棟戶未揭露'} bestMatch={candidate.bestMatch} />
          <p>{[candidate.date, candidate.floor, candidate.layout,
            candidate.area != null ? `${candidate.areaBasis} ${numbers.format(candidate.area)} 坪` : '',
            candidate.price != null ? `預售總價 ${numbers.format(candidate.price / 10000)} 萬` : '',
          ].filter(Boolean).join(' · ')}</p>
          {candidate.site && <p className="guishan-doorplates-meta">預售登錄位置 {candidate.site}</p>}
          <ul aria-label="預售比對依據">{candidate.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </li>)}
      </ol>
    </> : <p>{presaleMessages[result.status]}</p>}
  </section>;
}

function DoorplateComparison({ user, item, snapshotAt }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError('');
    catalogRequest(user, null, controller.signal, item.key).then((data) => {
      if (!controller.signal.aborted) setResult(data);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [user, item.key, snapshotAt, attempt]);

  const rental = item.kind === 'rent';
  const matched = result?.candidates || [];
  const buildingOnly = result?.level === 'building';
  const needsRetry = [result, result?.presale].some((entry) => entry?.status === 'unavailable' || entry?.source?.missingYears?.length);
  return <section className="guishan-doorplates" aria-label="實價門牌比對">
    <h2>實價門牌比對</h2>
    {!result && !error && <p role="status">正在比對{rental ? '租賃' : '買賣與預售屋'}實價登錄…</p>}
    {error && <><p role="alert">{error}</p><button type="button" className="btn ghost" onClick={() => setAttempt(attempt + 1)}>重試比對</button></>}
    {result && <>
      <RealPriceSource source={result.source} label={result.source?.scope === 'community'
        ? '同社區買賣實價快照' : `龜山區${rental ? '租賃' : '買賣'}實價`} />
      {matched.length ? <>
        <p className="guishan-doorplates-meta">{buildingOnly
          ? `有 ${result.total} 個可能棟別，列出 ${matched.length} 個供查核。實價紀錄僅作棟別參考。`
          : `有 ${result.total} 個候選門牌，列出 ${matched.length} 個供查核。`}</p>
        <ol className="guishan-candidates">
          {matched.map((candidate) => <li key={candidate.key} className={candidate.bestMatch ? 'guishan-best-match' : undefined}>
            <CandidateHeading title={candidate.address} bestMatch={candidate.bestMatch} />
            <p>{[candidate.date, candidate.floor, candidate.layout,
              candidate.area != null ? `${candidate.areaBasis} ${numbers.format(candidate.area)} 坪` : '',
              candidate.price != null ? `${rental ? '登錄月租' : '成交總價'} ${numbers.format(rental ? candidate.price : candidate.price / 10000)} ${rental ? '元' : '萬'}` : '',
            ].filter(Boolean).join(' · ')}</p>
            {result.community?.status !== 'matched' && candidate.communityName &&
              <p className="guishan-doorplates-meta">實價地址對應 {candidate.communityName}</p>}
            <ul aria-label="比對依據">{candidate.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
          </li>)}
        </ol>
      </> : <p>{comparisonMessages[result.status] || '暫無可核對的候選門牌。'}</p>}
      <PresaleComparison result={result.presale} />
      {needsRetry && <button type="button" className="btn ghost" onClick={() => setAttempt(attempt + 1)}>重試比對</button>}
      <a className="guishan-real-price-link" href={officialRealPriceUrl} target="_blank" rel="noreferrer">內政部實價登錄</a>
    </>}
  </section>;
}

function ListingDetail({ item, user, snapshotAt, onChangeAvailability, availabilityBusy, matches, track, choose, selected }) {
  const community = communityOf(item);
  const lines = [
    ['刊登編號', item.id], ['刊登地址', item.address],
    ['社區', community.name ? `${community.name}${community.method ? `（${communityMethods[community.method]}）` : ''}` : '待辨識'],
    ['A7 待查線索', item.marketArea?.reason],
    ['格局', item.layout], ['樓層', item.floor],
    ['首次發現', item.date], ['最近看到', item.lastSeen], ['刊登時間', item.publication],
    ['車位金額', item.parking === null ? '' : `${numbers.format(item.parking)} 萬元`],
    ['官網總價更正時間', item.corrected], ['公開聯絡方式', item.contact],
  ];
  return <div className="guishan-listing-detail">
    {item.availability && <p>下架待確認 · {availabilityReasons[item.availability.reason]} · {taipeiTime.format(new Date(item.availability.reviewedAt))}</p>}
    <MandateMatches matches={matches} />
    <dl>{lines.filter(([, value]) => value).map(([label, value]) => <div key={label}>
      <dt>{label}</dt><dd>{value}</dd>
    </div>)}</dl>
    {item.priceReview && <p>刊登價格待核對。</p>}
    <PatrolTimeline key={item.key} user={user} listingKey={item.key} revision={snapshotAt} />
    <DoorplateComparison user={user} item={item} snapshotAt={snapshotAt} />
    {item.summary && <p className="guishan-listing-summary">{item.summary}</p>}
    <div className="guishan-detail-actions">
      <a className="btn ghost" href={item.url} target="_blank" rel="noreferrer">開啟原始刊登</a>
      <button type="button" className="btn ghost" onClick={() => track(item.key)}>追蹤</button>
      {!item.availability && <button type="button" className="btn ghost" onClick={() => choose(item.key)} aria-pressed={selected}>
        {selected ? '取消比較' : '加入比較'}
      </button>}
      {onChangeAvailability && <button type="button" className="btn ghost" disabled={availabilityBusy}
        onClick={() => onChangeAvailability(item)}>{item.availability ? '移回巡查清單' : '移至下架待確認'}</button>}
    </div>
  </div>;
}

export default function GuishanMarketCatalog({ importEnabled = false }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const deepKey = params.get('listing') || '';
  const requestedPanel = params.get('panel') || (deepKey ? 'list' : 'changes');
  const panel = Object.hasOwn(patrolPanels, requestedPanel) ? requestedPanel : 'changes';
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [listFilters, setListFilters] = useState(defaultListFilters);
  const [page, setPage] = useState(1);
  const [openKey, setOpenKey] = useState('');
  const [importFile, setImportFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [importError, setImportError] = useState('');
  const [importMessage, setImportMessage] = useState('');
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [workbench, setWorkbench] = useState(null);
  const [workbenchError, setWorkbenchError] = useState('');
  const [workbenchVersion, setWorkbenchVersion] = useState(0);
  const [workbenchArea, setWorkbenchArea] = useState('a7');
  const [selected, setSelected] = useState([]);
  const [trackKey, setTrackKey] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');

  const load = useCallback(async (signal) => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await catalogRequest(user, null, signal);
      if (!signal?.aborted) {
        setCatalog(result);
        setWorkbenchVersion((version) => version + 1);
      }
    } catch (error) {
      if (!signal?.aborted) setLoadError(error.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    const controller = new AbortController();
    let refreshing = false;
    const refreshIfVisible = async () => {
      if (document.hidden || refreshing) return;
      refreshing = true;
      try { await load(controller.signal); } finally { refreshing = false; }
    };
    refreshIfVisible();
    const timer = window.setInterval(refreshIfVisible, refreshInterval);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [load]);

  useEffect(() => {
    if (!workbenchVersion) return undefined;
    const controller = new AbortController();
    setWorkbenchError('');
    patrolRequest(user, 'dashboard', {}, controller.signal).then((result) => {
      if (!controller.signal.aborted) setWorkbench(result);
    }).catch((error) => {
      if (!controller.signal.aborted) setWorkbenchError(error.message);
    });
    return () => controller.abort();
  }, [user, workbenchVersion]);

  const rows = useMemo(() => new Map([...(catalog?.properties || []), ...(catalog?.availabilityReview || [])]
    .map((item) => [item.key, item])), [catalog]);
  const linkedListing = panel === 'list' ? rows.get(deepKey) : null;
  const filters = linkedListing
    ? { ...defaultListFilters, area: linkedListing.availability ? 'availability' : 'all' }
    : listFilters;
  const { query, area: areaView, kind, source, community: communityKey } = filters;

  function setPanel(next) {
    if (next === 'list') {
      setListFilters(defaultListFilters);
      setPage(1);
      setOpenKey('');
    }
    setParams({ panel: next }, { replace: true });
    setActionError('');
    setActionMessage('');
  }

  function track(key) {
    setTrackKey(key);
    setPanel('followups');
  }

  function choose(key) {
    setActionError('');
    if (selected.includes(key)) {
      setSelected((value) => value.filter((item) => item !== key));
      setActionMessage('已取消比較。');
    } else if (selected.length < 3) {
      setSelected((value) => [...value, key]);
      setActionMessage('已加入帶看比較。');
    } else {
      setActionMessage('最多同時比較 3 筆，可在「帶看比較」先移除一筆。');
    }
  }

  async function runPatrolAction(body) {
    setActionBusy(true);
    setActionError('');
    setActionMessage('');
    try {
      await patrolRequest(user, '', {}, undefined, body);
      setWorkbenchVersion((version) => version + 1);
      setActionMessage({ merge: '已合併刊登。', split: '已拆回單筆。', 'close-follow': '已完成追蹤。', 'read-follow': '已標為已讀。' }[body.patrolAction] || '');
      return true;
    } catch (error) {
      setActionError(error.message);
      return false;
    } finally {
      setActionBusy(false);
    }
  }

  const listings = catalog?.properties || [];
  const availabilityReview = catalog?.availabilityReview || [];
  const a7Listings = listings.filter((item) => item.marketArea?.status === 'a7');
  const a7Review = listings.filter((item) => item.marketArea?.status === 'a7-review');
  const hasAreas = listings.some((item) => item.marketArea);
  const currentArea = areaView === 'availability' || hasAreas ? areaView : 'all';
  const areaListings = currentArea === 'availability' ? availabilityReview :
    currentArea === 'a7' ? a7Listings : currentArea === 'a7-review' ? a7Review : listings;
  const sources = [...new Set(areaListings.map((item) => item.source))];
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
  const groups = new Map();
  const otherFilters = areaListings.filter((item) => {
    const community = communityOf(item);
    const key = community.key || unknownCommunity;
    if (!groups.has(key)) groups.set(key, { name: community.name || '待辨識社區', count: 0 });
    if ((kind && item.kind !== kind) || (source && item.source !== source)) return false;
    const searchable = searchText([item.title, item.address, item.community, community.name, item.layout, item.areaText, item.id].join(' '));
    if (!terms.every((term) => searchable.includes(term))) return false;
    groups.get(key).count++;
    return true;
  });
  const selectedCommunity = groups.has(communityKey) ? communityKey : '';
  const results = otherFilters.filter((item) => !selectedCommunity || (communityOf(item).key || unknownCommunity) === selectedCommunity)
    .sort((a, b) => (b.availability?.reviewedAt || 0) - (a.availability?.reviewedAt || 0) ||
      b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
  const communities = [...groups].sort((a, b) => a[1].name.localeCompare(b[1].name, 'zh-TW'));
  const pageCount = Math.ceil(results.length / pageSize) || 1;
  const linkedIndex = linkedListing ? results.findIndex((item) => item.key === linkedListing.key) : -1;
  const currentPage = linkedIndex >= 0 ? Math.floor(linkedIndex / pageSize) + 1 : Math.min(page, pageCount);
  const pageListings = results.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const expandedKey = linkedIndex >= 0 ? linkedListing.key : openKey;
  const canClearFilters = Boolean(deepKey || query || areaView !== defaultListFilters.area || kind || source || communityKey);

  function changeList(nextFilters, nextPage = 1, nextOpenKey = '') {
    if (deepKey) setParams({ panel: 'list' }, { replace: true });
    setListFilters(nextFilters);
    setPage(nextPage);
    setOpenKey(nextOpenKey);
  }

  async function moveListing(item) {
    setAvailabilityBusy(true);
    setLoadError('');
    try {
      await catalogRequest(user, { listingKey: item.key, availabilityAction: item.availability ? 'restore' : 'review' });
      changeList(filters, currentPage);
      await load();
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setAvailabilityBusy(false);
    }
  }

  async function chooseImport(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    setImportFile(null);
    setImportError('');
    setImportMessage('');
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw new Error('檔案大小超過匯入上限。');
      const data = JSON.parse(await file.text());
      if (data.scanStatus !== 'complete' || !Array.isArray(data.properties) || !data.properties.length
        || !Number.isFinite(Date.parse(data.snapshotAt))) {
        throw new Error('請選擇已完成的龜山物件總表 JSON。');
      }
      setImportFile(data);
    } catch (error) {
      setImportError(error instanceof SyntaxError ? '檔案內容不是有效的 JSON。' : error.message);
    }
  }

  async function upload() {
    setSaving(true);
    setImportError('');
    try {
      const result = await catalogRequest(user, importFile);
      setImportMessage(result.imported ? `已匯入 ${result.count} 筆刊登。` : `這批 ${result.count} 筆刊登已在系統中。`);
      setImportFile(null);
      changeList(filters);
      await load();
    } catch (error) {
      setImportError(error.message);
    } finally {
      setSaving(false);
    }
  }

  return <section className="guishan-catalog" aria-labelledby="guishan-catalog-title">
    <PropertyCatalogNav />
    <header className="guishan-catalog-header">
      <div>
        <h1 id="guishan-catalog-title">龜山市場巡查</h1>
        <p>{catalog?.snapshotAt ? `巡查快照 ${taipeiTime.format(new Date(catalog.snapshotAt))}` : '591 屋主租售與四家仲介售屋巡查'}</p>
        {catalog?.autoSync?.lastSuccessAt && <p>最近自動查核 {taipeiTime.format(new Date(catalog.autoSync.lastSuccessAt))}</p>}
        {catalog?.autoSync?.lastProbeAt && <p>最近一批原始刊登頁查核 {taipeiTime.format(new Date(catalog.autoSync.lastProbeAt))}</p>}
        {catalog?.autoSync?.outcome === 'partial' && <p role="status">已同步本批可用刊登，暫未掃到的刊登先保留。</p>}
        {catalog?.autoSync?.outcome === 'error' && <p role="status">來源暫時無法同步，保留上次成功取得的快照。</p>}
      </div>
      <button type="button" className="btn ghost" disabled={loading || saving} onClick={() => load()}>重新整理</button>
    </header>

    <WorkbenchNav active={panel} setPanel={setPanel} data={workbench} compareCount={selected.length} />
    {workbenchError && <p role="alert">{workbenchError} <button type="button" className="btn ghost" onClick={() => setWorkbenchVersion((version) => version + 1)}>重試工作台</button></p>}
    {actionError && <p role="alert">{actionError}</p>}
    {actionMessage && <p className="patrol-notice" role="status">{actionMessage}</p>}
    {panel !== 'list' && workbench && <GuishanPatrolWorkbench user={user} data={workbench} rows={rows} panel={panel}
      area={workbenchArea} setArea={setWorkbenchArea} selected={selected} choose={choose} track={track}
      selectedKey={trackKey} setSelectedKey={setTrackKey} act={runPatrolAction} busy={actionBusy} />}
    {panel !== 'list' && catalog && !workbench && !workbenchError && <p role="status">載入巡查工作台…</p>}

    {panel === 'list' && importEnabled && catalog?.canImport && <details className="guishan-import">
      <summary>匯入巡查快照</summary>
      <label>選擇總表 JSON <input aria-label="選擇總表 JSON" type="file" accept=".json,application/json" disabled={saving} onChange={chooseImport} /></label>
      {importFile && <div className="guishan-import-preview">
        <span>{taipeiTime.format(new Date(importFile.snapshotAt))} · {importFile.properties.length} 筆刊登</span>
        <button type="button" className="btn primary" disabled={saving} onClick={upload}>{saving ? '匯入中…' : '確認匯入'}</button>
      </div>}
      {importError && <p role="alert">{importError}</p>}
      {importMessage && <p role="status">{importMessage}</p>}
    </details>}

    {loadError && <p role="alert">{loadError}</p>}
    {loading && !catalog && <p role="status">載入巡查資料中…</p>}
    {catalog && panel === 'list' && <>
      <div className="guishan-filters">
        <label>搜尋 <input type="search" value={query} placeholder="案名、社區、路段、格局或編號" onChange={(event) => changeList({ ...filters, query: event.target.value })} /></label>
        <label>範圍 <select value={currentArea} onChange={(event) => changeList({ ...filters, area: event.target.value, community: '', source: '' })}>
          {hasAreas && <option value="a7">A7 已辨識（{a7Listings.length} 筆）</option>}
          {hasAreas && <option value="a7-review">A7 待查（{a7Review.length} 筆）</option>}
          <option value="all">龜山全區（{listings.length} 筆）</option>
          <option value="availability">下架待確認（{availabilityReview.length} 筆）</option>
        </select></label>
        <label>類別 <select value={kind} onChange={(event) => changeList({ ...filters, kind: event.target.value })}>
          <option value="">全部類別</option>
          {Object.entries(types).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
        </select></label>
        <label>來源 <select value={source} onChange={(event) => changeList({ ...filters, source: event.target.value })}>
          <option value="">全部來源</option>
          {sources.map((name) => <option key={name} value={name}>{name}</option>)}
        </select></label>
        <label className="guishan-community-filter">社區 <select value={selectedCommunity} onChange={(event) => changeList({ ...filters, community: event.target.value })}>
          <option value="">全部社區（{otherFilters.length}）</option>
          {communities.map(([key, group]) => <option key={key} value={key}>{group.name}（{group.count}）</option>)}
        </select></label>
      </div>
      <div className="guishan-list-summary">
        <p className="guishan-count" aria-live="polite">
          {currentArea === 'a7' && `${new Set(results.map((item) => communityOf(item).key)).size} 個 A7 社區 · `}
          {results.length} 筆刊登{currentArea !== 'availability' && results.length !== listings.length && `／龜山全區共 ${listings.length} 筆`}
          {currentArea === 'availability' && results.length !== availabilityReview.length && `／下架待確認共 ${availabilityReview.length} 筆`}
        </p>
        <button type="button" className="btn ghost" disabled={!canClearFilters} onClick={() => changeList(defaultListFilters)}>清除篩選</button>
      </div>
      {!results.length && <p>{currentArea === 'availability' && !availabilityReview.length ? '目前沒有下架待確認的刊登。' :
        listings.length || availabilityReview.length ? '沒有符合篩選的刊登。' : '尚未匯入巡查快照。'}</p>}
      {!!results.length && <ul className="guishan-listings">
        {pageListings.map((item) => {
          const open = expandedKey === item.key;
          const community = communityOf(item);
          const matches = workbench?.internalByKey[item.key];
          return <li key={item.key}>
            <button type="button" className="guishan-listing-toggle" aria-expanded={open} onClick={() => changeList(filters, currentPage, open ? '' : item.key)}>
              <span className="guishan-listing-name"><strong>{item.title}</strong><small>
                <span className="guishan-community-name">{community.name || (community.status === 'conflict' ? '社區待核對' : '社區待辨識')}</span>
                {item.address && ` · ${item.address}`}
              </small><MandateBadge matches={matches} /></span>
              <span><strong>{formatPrice(item)}</strong><small>{formatArea(item)}</small></span>
              <span className="guishan-listing-source"><strong>{item.source} · {types[item.kind]}</strong><small>{item.date}</small></span>
              <span className="guishan-listing-indicator" aria-hidden="true">{open ? '−' : '+'}</span>
            </button>
            {open && <ListingDetail item={item} user={user} snapshotAt={catalog.snapshotAt}
              matches={matches} track={track} choose={choose} selected={selected.includes(item.key)}
              onChangeAvailability={catalog.canImport ? moveListing : undefined} availabilityBusy={availabilityBusy} />}
          </li>;
        })}
      </ul>}
      {pageCount > 1 && <nav className="guishan-pagination" aria-label="巡查資料分頁">
        <button type="button" className="btn ghost" onClick={() => changeList(filters, currentPage - 1)} disabled={currentPage <= 1}>上一頁</button>
        <span>{currentPage}／{pageCount}</span>
        <button type="button" className="btn ghost" onClick={() => changeList(filters, currentPage + 1)} disabled={currentPage >= pageCount}>下一頁</button>
      </nav>}
    </>}
  </section>;
}
