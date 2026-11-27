import React, { useCallback, useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import './GuishanMarketCatalog.css';

const types = { rent: '屋主自租', owner: '屋主自售', agency: '仲介售屋' };
const numbers = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const taipeiTime = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const pageSize = 25;
const refreshInterval = 5 * 60 * 1000;

export function PropertyCatalogNav() {
  return <nav className="guishan-property-nav" aria-label="物件管理分頁">
    <NavLink to="/properties" end>委託物件</NavLink>
    <NavLink to="/properties/market-catalog">龜山市場巡查</NavLink>
  </nav>;
}

async function catalogRequest(user, body, signal) {
  const token = await user.getIdToken();
  const headers = { Authorization: `Bearer ${token}` };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/market-catalog', {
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

function ListingDetail({ item }) {
  const lines = [
    ['刊登編號', item.id], ['社區', item.community], ['格局', item.layout], ['樓層', item.floor],
    ['首次發現', item.date], ['最近看到', item.lastSeen], ['刊登時間', item.publication],
    ['車位金額', item.parking === null ? '' : `${numbers.format(item.parking)} 萬元`],
    ['官網總價更正時間', item.corrected], ['公開聯絡方式', item.contact],
  ];
  return <div className="guishan-listing-detail">
    <dl>{lines.filter(([, value]) => value).map(([label, value]) => <div key={label}>
      <dt>{label}</dt><dd>{value}</dd>
    </div>)}</dl>
    {item.priceReview && <p>刊登價格待核對。</p>}
    {item.summary && <p className="guishan-listing-summary">{item.summary}</p>}
    <a className="btn ghost" href={item.url} target="_blank" rel="noreferrer">開啟原始刊登</a>
  </div>;
}

export default function GuishanMarketCatalog({ importEnabled = false }) {
  const { user } = useAuth();
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [source, setSource] = useState('');
  const [page, setPage] = useState(1);
  const [openKey, setOpenKey] = useState('');
  const [importFile, setImportFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [importError, setImportError] = useState('');
  const [importMessage, setImportMessage] = useState('');

  const load = useCallback(async (signal) => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await catalogRequest(user, null, signal);
      if (!signal?.aborted) setCatalog(result);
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

  const listings = catalog?.properties || [];
  const sources = [...new Set(listings.map((item) => item.source))];
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = listings.filter((item) => {
    if ((kind && item.kind !== kind) || (source && item.source !== source)) return false;
    const searchable = [item.title, item.address, item.community, item.id].join(' ').toLocaleLowerCase();
    return terms.every((term) => searchable.includes(term));
  }).sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
  const pageCount = Math.ceil(results.length / pageSize) || 1;
  const currentPage = Math.min(page, pageCount);
  const pageListings = results.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function changeFilter(setter, value) {
    setter(value);
    setPage(1);
    setOpenKey('');
  }

  function changePage(nextPage) {
    setPage(nextPage);
    setOpenKey('');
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
      setPage(1);
      setOpenKey('');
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
        {catalog?.autoSync?.outcome === 'error' && <p role="status">來源暫時無法同步，保留上次成功取得的快照。</p>}
      </div>
      <button type="button" className="btn ghost" disabled={loading || saving} onClick={() => load()}>重新整理</button>
    </header>

    {importEnabled && catalog?.canImport && <details className="guishan-import">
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
    {catalog && <>
      <div className="guishan-filters">
        <label>搜尋 <input type="search" value={query} placeholder="案名、社區、路段或編號" onChange={(event) => changeFilter(setQuery, event.target.value)} /></label>
        <label>類別 <select value={kind} onChange={(event) => changeFilter(setKind, event.target.value)}>
          <option value="">全部類別</option>
          {Object.entries(types).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
        </select></label>
        <label>來源 <select value={source} onChange={(event) => changeFilter(setSource, event.target.value)}>
          <option value="">全部來源</option>
          {sources.map((name) => <option key={name} value={name}>{name}</option>)}
        </select></label>
      </div>
      <p className="guishan-count" aria-live="polite">{results.length} 筆刊登{results.length !== listings.length && `／共 ${listings.length} 筆`}</p>
      {!results.length && <p>{listings.length ? '沒有符合篩選的刊登。' : '尚未匯入巡查快照。'}</p>}
      {!!results.length && <ul className="guishan-listings">
        {pageListings.map((item) => {
          const open = openKey === item.key;
          return <li key={item.key}>
            <button type="button" className="guishan-listing-toggle" aria-expanded={open} onClick={() => setOpenKey(open ? '' : item.key)}>
              <span className="guishan-listing-name"><strong>{item.title}</strong><small>{item.address || item.community}</small></span>
              <span><strong>{formatPrice(item)}</strong><small>{formatArea(item)}</small></span>
              <span className="guishan-listing-source"><strong>{item.source} · {types[item.kind]}</strong><small>{item.date}</small></span>
              <span className="guishan-listing-indicator" aria-hidden="true">{open ? '−' : '+'}</span>
            </button>
            {open && <ListingDetail item={item} />}
          </li>;
        })}
      </ul>}
      {pageCount > 1 && <nav className="guishan-pagination" aria-label="巡查資料分頁">
        <button type="button" className="btn ghost" onClick={() => changePage(currentPage - 1)} disabled={currentPage <= 1}>上一頁</button>
        <span>{currentPage}／{pageCount}</span>
        <button type="button" className="btn ghost" onClick={() => changePage(currentPage + 1)} disabled={currentPage >= pageCount}>下一頁</button>
      </nav>}
    </>}
  </section>;
}
