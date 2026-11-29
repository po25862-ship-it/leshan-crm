import React, { useState, useEffect, useMemo, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useSharedCollection } from "../hooks/useSharedCollection";
import { useCollection } from "../hooks/useCollection";
import { daysSince, formatDate, todayStr } from "../lib/dates";
import BuyerActivityLog from "./BuyerActivityLog";
import BuyerNeeds from "./BuyerNeeds";
import RocDateHint from "./RocDateHint";
import ShareWithPicker from "./ShareWithPicker";
import { useAuth } from "../AuthContext";
import { useNeedsCollection } from "../hooks/useNeedsCollection";
import { getGuishanBuyerMatches, useGuishanBuyerOpportunities } from "../lib/guishanBuyerOpportunities";
import { matchPropertiesForNeed } from "../lib/needsMatch";
import { timestampToMillis } from "../lib/propertyPresentation";
import { uniqueChoices } from "../lib/propertyChoices";
import SearchSelect from "../components/SearchSelect";
import BuyerSourceManager from "../components/BuyerSourceManager";
import ContactConversationAnalyses from "./ContactConversationAnalyses";
import "./Buyers.css";

const emptyForm = {
  name: "",
  phone: "",
  tags: ["買方"],
  source: "",
  notes: "",
  lastContactDate: todayStr(),
  sharedWith: [],
};

function BuyerSourceField({ value, choices, onChange }) {
  return <div className="form-field"><SearchSelect
    label="客戶來源" value={value || ""} options={choices} onChange={onChange}
    placeholder="搜尋已記住的來源，或直接輸入新來源"
    help="原本記住的來源會保留。沒有的直接輸入，儲存買方後，下次就能搜尋選用。"
  /></div>;
}

function BuyerDetailValue({ label, value }) {
  return (
    <div className="buyer-detail-value">
      <div>{label}</div>
      <strong>{value || "—"}</strong>
    </div>
  );
}

export default function Buyers() {
  const { user } = useAuth();
  const { items, add, update, remove } = useSharedCollection("contacts", "name", user.uid);
  const { items: colleagues } = useCollection("colleagues", "name");
  const { items: needs } = useNeedsCollection(user.uid);
  const marketOpportunities = useGuishanBuyerOpportunities(user);
  const marketMatchesByBuyer = useMemo(() => getGuishanBuyerMatches(needs, marketOpportunities), [needs, marketOpportunities]);
  const { items: properties } = useCollection("properties", "createdAt");
  const ownerName = (uid) => {
    if (!uid) return "（尚未標記）";
    if (uid === "KiYlsnWcChW5muRkG167r7Mi1132") return colleagues.find((c) => c.id === uid)?.name || "劉昭佑";
    return colleagues.find((c) => c.id === uid)?.name || "（未知帳號）";
  };
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const activeBuyerId = useRef(editingId);
  useEffect(() => { activeBuyerId.current = editingId; }, [editingId]);
  const detailRef = useRef(null), basicRef = useRef(null);
  const [activityFocus, setActivityFocus] = useState(null);
  const [needsVisited, setNeedsVisited] = useState(false), [analysisVisited, setAnalysisVisited] = useState(false);
  const [focusDeepLink, setFocusDeepLink] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [keyword, setKeyword] = useState("");
  const [sourceManagerOpen, setSourceManagerOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  const buyers = useMemo(() => items.filter((c) => (c.tags || []).includes("買方")), [items]);
  const sourceChoices = useMemo(() => uniqueChoices(buyers.map((buyer) => buyer.source))
    .sort((a, b) => a.localeCompare(b, "zh-Hant", { numeric: true })), [buyers]);
  const buyerStats = useMemo(() => {
    const stats = {};
    buyers.forEach((buyer) => {
      const buyerNeeds = needs.filter((need) => need.contactId === buyer.id && (need.statusTag || "正在找") === "正在找");
      const matches = buyerNeeds.flatMap((need) => matchPropertiesForNeed(need, properties)).sort((a, b) => b.percent - a.percent);
      const qualified = [...new Map(matches.filter((match) => match.percent >= 80).map((match) => [match.property.id, match])).values()];
      const lastContactMs = buyer.lastContactDate ? new Date(`${buyer.lastContactDate}T00:00:00`).getTime() : Date.now() - 7 * 86400000;
      stats[buyer.id] = {
        needsCount: buyerNeeds.length,
        matchesCount: qualified.length,
        newMatchesCount: qualified.filter((match) => timestampToMillis(match.property.createdAt) > lastContactMs).length,
        maxPercent: matches[0]?.percent || 0,
      };
    });
    return stats;
  }, [buyers, needs, properties]);

  const openNew = () => {
    setSourceManagerOpen(false);
    setForm(emptyForm);
    setEditingId(null);
    setEditMode(true);
    setShowForm(true);
  };

  const openEdit = (item) => {
    setActivityFocus(null); setNeedsVisited(false); setAnalysisVisited(false);
    setForm({
      name: item.name || "",
      phone: item.phone || "",
      tags: item.tags || ["買方"],
      source: item.source || "",
      notes: item.notes || "",
      lastContactDate: item.lastContactDate || todayStr(),
      sharedWith: item.sharedWith || [],
      ownerUid: item.ownerUid || "",
    });
    setEditingId(item.id);
    setEditMode(false);
  };

  // 收合原地展開的客戶明細（不影響清單順序）
  const closeInline = () => {
    setEditingId(null);
    setEditMode(false);
  };

  // 支援用網址直接開啟指定客戶（?open=ID），或帶著待辦事項轉來的草稿內容開新表單（?draftNote=文字）
  useEffect(() => {
    const openId = searchParams.get("open");
    const draftNote = searchParams.get("draftNote");
    if (openId) {
      const found = items.find((c) => c.id === openId);
      if (found) {
        setKeyword("");
        openEdit(found);
        setFocusDeepLink(true);
        setSearchParams({}, { replace: true });
      }
    } else if (draftNote) {
      setForm({ ...emptyForm, notes: draftNote });
      setEditingId(null);
      setEditMode(true);
      setShowForm(true);
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, searchParams]);

  useEffect(() => {
    if (!focusDeepLink || !detailRef.current) return;
    detailRef.current.scrollIntoView?.({ block: "start" });
    setFocusDeepLink(false);
  }, [focusDeepLink, editingId]);

  useEffect(() => {
    if (!editMode || !editingId || !basicRef.current) return;
    basicRef.current.open = true;
    basicRef.current.scrollIntoView?.({ block: "start", behavior: "smooth" });
    basicRef.current.querySelector("input")?.focus({ preventScroll: true });
  }, [editMode, editingId]);

  function focusActivity(type) {
    setActivityFocus(current => ({ contactId: editingId, type, sequence: (current?.sequence || 0) + 1 }));
  }
  async function activityLogged(contactId, { date, summary }) {
    await update(contactId, { lastContactDate: date, lastContactNote: summary });
    if (activeBuyerId.current === contactId) setForm(current => ({ ...current, lastContactDate: date }));
  }

  const toggleTag = (tag) => {
    setForm((f) => ({
      ...f,
      tags: f.tags.includes(tag) ? f.tags.filter((t) => t !== tag) : [...f.tags, tag],
    }));
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const dataToSave = {
      ...form,
      source: String(form.source ?? "").trim(),
      tags: form.tags.includes("買方") ? form.tags : [...form.tags, "買方"],
    };
    if (editingId) {
      await update(editingId, { ...dataToSave, lastModifiedByUid: user.uid });
    } else {
      await add({ ...dataToSave, ownerUid: user.uid, lastModifiedByUid: user.uid, sharedWith: dataToSave.sharedWith || [] });
    }
    if (editingId) setEditMode(false);
    else setShowForm(false);
  };

  const logFollowUp = (item) => update(item.id, { lastContactDate: todayStr(), lastModifiedByUid: user.uid });

  const sorted = [...buyers].sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));

  const filtered = sorted.filter((item) => {
    if (!keyword.trim()) return true;
    const k = keyword.trim();
    return (
      (item.name || "").includes(k) ||
      (item.phone || "").includes(k) ||
      (item.source || "").includes(k) ||
      (item.notes || "").includes(k)
    );
  });

  return (
    <main>
      <div className="top-actions">
        <div className="section-title">買方客戶（{buyers.length}）</div>
        {!sourceManagerOpen && <div className="buyer-source-toolbar">
          <button className="btn ghost" type="button" disabled={editMode && (showForm || !!editingId)} onClick={() => { closeInline(); setSourceManagerOpen(true); }}>管理來源</button>
          <button className="btn" onClick={openNew}>
            ＋ 新增買方
          </button>
        </div>}
      </div>

      {editMode && (showForm || !!editingId) && <p className="buyer-source-edit-hint">整理來源前，請先儲存或取消目前的買方編輯。</p>}
      {sourceManagerOpen && <BuyerSourceManager buyers={buyers} uid={user.uid} onClose={() => setSourceManagerOpen(false)} />}

      {!sourceManagerOpen && <div style={{ marginBottom: 18 }}>
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="搜尋姓名、電話、來源、備註…"
          style={{ width: "100%", maxWidth: 360, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 7, fontSize: 14 }}
        />
      </div>}

      {showForm && !editingId && (
        <div style={{ marginBottom: 24 }}>
          <div className="panel" style={{ maxWidth: 640 }}>
            <form className="form-grid" onSubmit={onSubmit}>
              <div className="form-field">
                <label>姓名</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="例如：陳小姐" required />
              </div>
              <div className="form-field">
                <label>電話</label>
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="09xx-xxx-xxx" />
              </div>
              <div className="form-field">
                <label>身分標籤</label>
                <div className="checkbox-row">
                  <label>
                    <input type="checkbox" checked={form.tags.includes("賣方")} onChange={() => toggleTag("賣方")} />
                    也是賣方
                  </label>
                </div>
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>
                  這裡建立的客戶預設會標記「買方」；如果這位客戶同時也要賣房子，去「賣方」頁面登錄委託即可。
                </div>
              </div>
              <BuyerSourceField value={form.source} choices={sourceChoices} onChange={(source) => setForm((current) => ({ ...current, source }))} />
              <div className="form-field">
                <label>最後聯絡日期</label>
                <input type="date" value={form.lastContactDate} onChange={(e) => setForm({ ...form, lastContactDate: e.target.value })} />
                <RocDateHint date={form.lastContactDate} />
              </div>
              <div className="form-field">
                <label>備註</label>
                <textarea rows="3" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="需求、預算、偏好區域…" />
              </div>
              <div className="form-field">
                <label>建立資料</label>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{ownerName(form.ownerUid)}</div>
              </div>
              <div className="form-field">
                <ShareWithPicker value={form.sharedWith} onChange={(sharedWith) => setForm({ ...form, sharedWith })} />
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn" type="submit">新增買方</button>
                <button className="btn ghost" type="button" onClick={() => setShowForm(false)}>取消</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {!sourceManagerOpen && <div className="panel buyers-v2-list">
        {filtered.length > 0 && <div className="buyer-table-head"><span>買方</span><span>客需數</span><span>未聯絡</span><span>符合物件</span><span>新配對</span><span>最高配對</span><span>操作</span></div>}
        {filtered.length === 0 && (
          <div className="empty-state">
            <div className="big">{buyers.length === 0 ? "還沒有買方客戶" : "找不到符合的客戶"}</div>
            {buyers.length === 0 && "點右上角「＋ 新增買方」開始建檔"}
          </div>
        )}
        {filtered.map((item) => {
          const days = daysSince(item.lastContactDate);
          const source = String(item.source ?? "").trim();
          const stats = buyerStats[item.id] || { needsCount: 0, matchesCount: 0, newMatchesCount: 0, maxPercent: 0 };
          const isOpen = editingId === item.id;
          const marketMatches = marketMatchesByBuyer.get(item.id) || [];
          return (
            <React.Fragment key={item.id}>
              <div className="list-row buyer-v2-row" onClick={() => (isOpen ? closeInline() : openEdit(item))} style={{ cursor: "pointer" }}>
                <div className="buyer-identity">
                  <div className="name">{item.name}</div>
                  <div className="meta">
                    {item.phone && <span>{item.phone}　</span>}
                    最後聯絡：{formatDate(item.lastContactDate)}
                    {days !== null && <span className="mono"> （{days} 天前）</span>}
                  </div>
                  {item.lastContactNote && (
                    <div className="meta" style={{ marginTop: 2 }}>
                      內容：{item.lastContactNote}
                    </div>
                  )}
                  <div className="buyer-tags">
                    {marketMatches.length > 0 && <span className="tag buyer">市場巡查 {marketMatches.length} 筆新配對</span>}
                    {(item.tags || []).map((t) => (
                      <React.Fragment key={t}>
                        <span className={`tag ${t === "買方" ? "buyer" : ""}`}>{t}</span>
                        {t === "買方" && source && <span className="tag buyer-source">來源：{source}</span>}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
                <div className="buyer-stat"><strong>{stats.needsCount}</strong><span>組</span></div>
                <div className={`buyer-stat ${days !== null && days >= 7 ? "attention" : ""}`}><strong>{days ?? "—"}</strong><span>{days === null ? "" : "天"}</span></div>
                <div className="buyer-stat"><strong>{stats.matchesCount}</strong><span>間</span></div>
                <div className={`buyer-stat ${stats.newMatchesCount ? "new" : ""}`}><strong>{stats.newMatchesCount}</strong><span>間</span></div>
                <div className="buyer-best-match"><strong>{stats.maxPercent}%</strong><span>V2</span></div>
                <div className="actions">
                  <button className="btn ghost" onClick={(e) => { e.stopPropagation(); logFollowUp(item); }}>記錄今日跟進</button>
                  <button className="btn ghost" onClick={(e) => { e.stopPropagation(); isOpen ? closeInline() : openEdit(item); }}>{isOpen ? "收合" : "查看資料"}</button>
                </div>
              </div>

              {isOpen && (
                <section ref={detailRef} className="buyer-detail-workspace" onClick={e => e.stopPropagation()} aria-label={`${form.name || "買方"}的客戶工作區`}>
                  <header className="buyer-detail-header">
                    <div className="buyer-detail-identity">
                      <h3 className="section-title">{form.name || "未命名客戶"}</h3>
                      <div className="buyer-tags">{(form.tags || []).map(tag => <span key={tag} className={`tag ${tag === "買方" ? "buyer" : ""}`}>{tag}</span>)}{form.source && <span className="tag buyer-source">來源：{form.source}</span>}</div>
                      <p>{form.phone || "尚未填電話"}<span>最後聯絡：{formatDate(items.find(contact => contact.id === editingId)?.lastContactDate || form.lastContactDate)}</span></p>
                    </div>
                    <div className="buyer-detail-actions">
                      <button className="btn" type="button" onClick={() => focusActivity("interaction")}>記錄談話</button>
                      <button className="btn ghost" type="button" onClick={() => focusActivity("appointment")}>約帶看</button>
                      {form.phone && <a className="btn ghost" href={`tel:${form.phone}`}>撥打電話</a>}
                      {!editMode && <span className="buyer-detail-edit-button"><button className="btn" type="button" onClick={() => setEditMode(true)}>編輯資料</button></span>}
                      <button className="btn ghost" type="button" onClick={closeInline}>收合</button>
                    </div>
                  </header>
                  <details className="buyer-detail-section" open={marketMatches.length > 0}>
                    <summary>市場巡查配對（近 7 天 · {marketMatches.length} 戶）</summary>
                    <div className="buyer-detail-section-body">
                      {marketMatches.length === 0 ? <p>目前沒有符合客需的近期巡查異動。</p> : <ul>
                        {marketMatches.map((match) => <li key={match.groupId}>
                          <Link to={"/properties/market-catalog?panel=list&listing=" + encodeURIComponent(match.key)}>{match.title}</Link>
                          {" · "}{match.price.toLocaleString("zh-TW")} 萬 · {match.change.type === "reduced" ? "降到買方預算內" : match.change.type === "returned" ? "重新列入巡查" : "首次發現"}
                          {match.reasons.length > 0 && " · " + match.reasons.join("、")}
                        </li>)}
                      </ul>}
                    </div>
                  </details>
                  <div className="buyer-detail-columns">
                    <section className="panel buyer-detail-activity" aria-label="記錄談話與約帶看">
                      <BuyerActivityLog key={editingId} contactId={editingId} contactName={form.name} initialType="interaction" focusRequest={activityFocus}
                        onLogged={entry => activityLogged(editingId, entry)} />
                    </section>
                    <aside className="buyer-detail-support" aria-label="客戶參考資料">
                      <details className="buyer-detail-section panel" ref={basicRef}>
                        <summary>基本資料<span>電話、來源與備註</span></summary>
                        <div className="buyer-detail-section-body">
                          {!editMode && <>
                            <div className="buyer-detail-values"><BuyerDetailValue label="電話" value={form.phone} /><BuyerDetailValue label="客戶來源" value={form.source} /><BuyerDetailValue label="最後聯絡" value={formatDate(form.lastContactDate)} /></div>
                            <BuyerDetailValue label="備註／需求摘要" value={form.notes} />
                          </>}
                    {editMode && (
                      <form className="form-grid" onSubmit={onSubmit}>
                        <div className="form-field">
                          <label>姓名</label>
                          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="例如：陳小姐" required />
                        </div>
                        <div className="form-field">
                          <label>電話</label>
                          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="09xx-xxx-xxx" />
                        </div>
                        <div className="form-field">
                          <label>身分標籤</label>
                          <div className="checkbox-row">
                            <label>
                              <input type="checkbox" checked={form.tags.includes("賣方")} onChange={() => toggleTag("賣方")} />
                              也是賣方
                            </label>
                          </div>
                          <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>
                            這裡建立的客戶預設會標記「買方」；如果這位客戶同時也要賣房子，去「賣方」頁面登錄委託即可。
                          </div>
                        </div>
                        <BuyerSourceField value={form.source} choices={sourceChoices} onChange={(source) => setForm((current) => ({ ...current, source }))} />
                        <div className="form-field">
                          <label>最後聯絡日期</label>
                          <input type="date" value={form.lastContactDate} onChange={(e) => setForm({ ...form, lastContactDate: e.target.value })} />
                          <RocDateHint date={form.lastContactDate} />
                        </div>
                        <div className="form-field">
                          <label>備註</label>
                          <textarea rows="3" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="需求、預算、偏好區域…" />
                        </div>
                        <div className="form-field">
                          <label>建立資料</label>
                          <div style={{ fontSize: 14, fontWeight: 700 }}>{ownerName(form.ownerUid)}</div>
                        </div>
                        <div className="form-field">
                          <ShareWithPicker value={form.sharedWith} onChange={(sharedWith) => setForm({ ...form, sharedWith })} />
                        </div>
                        <div style={{ display: "flex", gap: 10 }}>
                          <button className="btn" type="submit">儲存變更</button>
                          <button className="btn ghost" type="button" onClick={() => setEditMode(false)}>返回瀏覽</button>
                          <button
                            className="btn danger"
                            type="button"
                            onClick={async () => {
                              if (window.confirm("確定要刪除這位客戶嗎？")) {
                                await remove(editingId);
                                closeInline();
                              }
                            }}
                          >
                            刪除
                          </button>
                        </div>
                      </form>
                    )}
                        </div>
                      </details>
                      <details className="buyer-detail-section panel" onToggle={event => { if (event.currentTarget.open) setNeedsVisited(true); }}>
                        <summary>客需（{needs.filter(need => need.contactId === editingId).length}）<span>需求與物件配對</span></summary>
                        <div className="buyer-detail-section-body">{needsVisited && <BuyerNeeds contactId={editingId} contactName={form.name} />}</div>
                      </details>
                      <details className="buyer-detail-section panel" onToggle={event => { if (event.currentTarget.open) setAnalysisVisited(true); }}>
                        <summary>對話分析<span>需要時展開查看</span></summary>
                        <div className="buyer-detail-section-body">{analysisVisited && <ContactConversationAnalyses contactId={editingId} />}</div>
                      </details>
                    </aside>
                  </div>
                </section>
              )}
            </React.Fragment>
          );
        })}
      </div>}
    </main>
  );
}
