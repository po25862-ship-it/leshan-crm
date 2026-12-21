import React, { useState, useEffect, lazy, Suspense } from "react";
import { HashRouter, Routes, Route, NavLink, Link, useLocation } from "react-router-dom";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "./firebase";
import { useDoc } from "./hooks/useDoc";
import { MAIN_OWNER_UID } from "./lib/url";
import Dashboard from "./pages/Dashboard";
import Sellers from "./pages/Sellers";
import SellerDetail from "./pages/SellerDetail";
import Buyers from "./pages/Buyers";
import Rentals from "./pages/Rentals";
const CompanyRentals = lazy(() => import("./pages/CompanyRentals"));
const MarketCases = lazy(() => import("./pages/MarketCases"));
const PropertyAudit = lazy(() => import("./pages/PropertyAudit"));
const ExpiredCases = lazy(() => import("./pages/ExpiredCases"));
const OutreachLetters = lazy(() => import("./pages/OutreachLetters"));
const PropertySurvey = lazy(() => import("./pages/PropertySurvey"));
import RentalDetail from "./pages/RentalDetail";
import QuickNotes from "./pages/QuickNotes";
import Cases from "./pages/Cases";
import Topics from "./pages/Topics";
import Properties from "./pages/Properties";
import GuishanMarketCatalog, { PropertyCatalogNav } from "./pages/GuishanMarketCatalog";
import Needs from "./pages/Needs";
import Settings from "./pages/Settings";
import CalendarPage from "./pages/Calendar";
import LineBroadcast from "./pages/LineBroadcast";
import SmartTools from "./pages/SmartTools";
import MatchingRecommendations from "./pages/MatchingRecommendations";
import MobileMore from "./pages/MobileMore";
import ConversationAnalysis from "./pages/ConversationAnalysis";
import Login from "./pages/Login";
import { AuthProvider, useAuth } from "./AuthContext";
import { GoogleAuthProvider } from "./GoogleAuthContext";
import { useIsMobile } from "./hooks/useIsMobile";
import { useNeedsCollection } from "./hooks/useNeedsCollection";
import { useCollection } from "./hooks/useCollection";
import { getRecentPriceDrop } from "./lib/propertyPresentation";
import { recommendationCounts } from "./lib/recommendationStatus";
import { MobileTopBar, MobileBottomNav } from "./MobileShell";
import {
  LayoutDashboard,
  KeyRound,
  Users,
  Home,
  ListTodo,
  BadgeCheck,
  Building2,
  SearchCheck,
  MessagesSquare,
  CalendarDays,
  CalendarClock,
  MessageCircle,
  WandSparkles,
  Settings as SettingsIcon,
  LogOut,
  Bell,
  X,
  ShieldCheck,
  Send,
  ScanText,
  Mail,
} from "lucide-react";
import TextSizeSettings, { TextSizeProvider } from "./components/TextSizeSettings";
import WorkspaceSearch from "./components/WorkspaceSearch";
import "./mobile.css";

const desktopNavItems = [
  { to: "/", label: "首頁", icon: LayoutDashboard, end: true },
  { to: "/buyers", label: "買方管理", icon: Users },
  { to: "/needs", label: "客需管理", icon: SearchCheck },
  { to: "/properties", label: "物件管理", icon: Building2 },
  { to: "/property-audit", label: "物件核對", icon: ListTodo },
  { to: "/expired-cases", label: "逾期案件", icon: CalendarClock, ownerOnly: true },
  { to: "/property-survey", label: "物調製作", icon: ScanText },
  { to: "/company-rentals", label: "公司租賃", icon: KeyRound },
  { to: "/outreach", label: "開發信", icon: Mail },
  { to: "/market-cases", label: "市場案件", icon: SearchCheck },
  { to: "/matching", label: "推薦配對", icon: WandSparkles },
];

const desktopSecondaryNavItems = [
  { to: "/conversation-analysis", label: "對話分析", icon: ScanText },
  { to: "/activity", label: "互動紀錄", icon: MessageCircle },
  { to: "/calendar", label: "行事曆", icon: CalendarDays },
  { to: "/line", label: "LINE 分享", icon: Send },
  { to: "/topics", label: "商談管理", icon: MessagesSquare },
  { to: "/rentals", label: "出租管理", icon: Home },
  { to: "/cases", label: "成交管理", icon: BadgeCheck },
  { to: "/sellers", label: "賣方管理", icon: KeyRound },
  { to: "/quicknotes", label: "待辦事項", icon: ListTodo },
  { to: "/settings", label: "權限設定", icon: ShieldCheck },
  { to: "/tools", label: "系統設定", icon: SettingsIcon },
];

function DesktopSidebar() {
  const { user, logout } = useAuth();
  const { data: profile } = useDoc(`colleagues/${user.uid}`, { name: "" });
  return (
    <aside className="desktop-sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">⌂</div>
        <div className="brand-copy">
          <h1>樂善房仲 CRM</h1>
          <span>成交導向・智慧配對</span>
        </div>
      </div>
      <nav className="sidebar-nav" aria-label="主要導覽">
        {desktopNavItems.filter(item => !item.ownerOnly || user.uid === MAIN_OWNER_UID).map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? "active" : "")}>
            <Icon size={16} strokeWidth={2.1} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
        <div className="sidebar-divider" />
        {desktopSecondaryNavItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={`${to}-${label}`} to={to} className={({ isActive }) => (isActive ? "active" : "")}><Icon size={16} /><span>{label}</span></NavLink>
        ))}
      </nav>
      <div className="sidebar-profile">
        <span className="sidebar-avatar">{(profile.name || user.email || "樂").slice(0, 1)}</span>
        <div><strong>{profile.name || user.email}</strong><small>主要負責人</small></div>
        <button onClick={logout} aria-label="登出"><LogOut size={15} /></button>
      </div>
    </aside>
  );
}

function DesktopTopBar() {
  const { user } = useAuth();
  const { data: profile } = useDoc(`colleagues/${user.uid}`, { name: "" });
  const { items: needs } = useNeedsCollection(user.uid);
  const { items: properties } = useCollection("properties", "createdAt");
  const [showNotifications, setShowNotifications] = useState(false);
  const pendingRecommendations = needs.reduce((total, need) => {
    const counts = recommendationCounts(need.recommendedProperties);
    return total + counts.pending + counts.interested;
  }, 0);
  const recentPriceDrops = properties.filter((property) => getRecentPriceDrop(property)).length;
  const notificationCount = pendingRecommendations + recentPriceDrops;
  return <header className="desktop-topbar">
    <WorkspaceSearch />
    <div className="desktop-topbar-actions">
      <TextSizeSettings />
      <div className="notification-wrap">
        <button className="notification-button" aria-label={`工作提醒${notificationCount ? `，${notificationCount} 筆` : ""}`} aria-expanded={showNotifications} onClick={() => setShowNotifications((current) => !current)}><Bell size={16} />{notificationCount > 0 && <span className="notification-badge">{notificationCount > 99 ? "99+" : notificationCount}</span>}</button>
        {showNotifications && <div className="notification-popover">
          <div className="notification-popover-head"><div><strong>工作提醒</strong><span>依目前 CRM 資料即時整理</span></div><button type="button" onClick={() => setShowNotifications(false)} aria-label="關閉提醒"><X size={15} /></button></div>
          <Link to="/needs" onClick={() => setShowNotifications(false)}><span className="notification-icon orange"><SearchCheck size={16} /></span><div><strong>待處理客需推薦</strong><small>{pendingRecommendations ? `${pendingRecommendations} 筆待介紹或持續追蹤` : "目前已全部處理"}</small></div><b>{pendingRecommendations}</b></Link>
          <Link to="/matching?mode=repriced" onClick={() => setShowNotifications(false)}><span className="notification-icon green"><WandSparkles size={16} /></span><div><strong>近 14 天降價重配</strong><small>{recentPriceDrops ? `${recentPriceDrops} 間物件可重新聯絡買方` : "目前沒有新降價"}</small></div><b>{recentPriceDrops}</b></Link>
          <Link to="/calendar" onClick={() => setShowNotifications(false)}><span className="notification-icon blue"><CalendarDays size={16} /></span><div><strong>查看今日行程</strong><small>開啟週行事曆與 Google Calendar</small></div></Link>
        </div>}
      </div>
      <span className="topbar-avatar">{(profile.name || user.email || "樂").slice(0, 1)}</span><strong>{profile.name || "樂善房仲"}</strong>
    </div>
  </header>;
}

function AppRoutes() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/" element={<Dashboard />} />
      <Route path="/sellers" element={<Sellers />} />
      <Route path="/sellers/:contactId/:listingId" element={<SellerDetail />} />
      <Route path="/buyers" element={<Buyers />} />
      <Route path="/activity" element={<Buyers />} />
      <Route path="/rentals" element={<Rentals />} />
      <Route path="/company-rentals" element={<Suspense fallback={<main>載入公司租賃…</main>}><CompanyRentals /></Suspense>} />
      <Route path="/market-cases" element={<Suspense fallback={<main>載入市場案件…</main>}><MarketCases /></Suspense>} />
      <Route path="/outreach" element={<Suspense fallback={<main>載入私人開發信…</main>}><OutreachLetters /></Suspense>} />
      <Route path="/rentals/:rentalId" element={<RentalDetail />} />
      <Route path="/quicknotes" element={<QuickNotes />} />
      <Route path="/cases" element={<Cases />} />
      <Route path="/properties" element={<><PropertyCatalogNav /><Properties /></>} />
      <Route path="/properties/market-catalog" element={<GuishanMarketCatalog importEnabled />} />
      <Route path="/property-audit" element={<Suspense fallback={<main>載入物件核對表…</main>}><PropertyAudit /></Suspense>} />
      <Route path="/expired-cases" element={user.uid === MAIN_OWNER_UID
        ? <Suspense fallback={<main>載入逾期案件…</main>}><ExpiredCases /></Suspense>
        : <main>此分頁限主要負責人使用。<Link to="/">回首頁</Link></main>} />
      <Route path="/property-survey" element={<Suspense fallback={<main>載入物調工具…</main>}><PropertySurvey /></Suspense>} />
      <Route path="/needs" element={<Needs />} />
      <Route path="/matching" element={<MatchingRecommendations />} />
      <Route path="/conversation-analysis" element={<ConversationAnalysis />} />
      <Route path="/topics" element={<Topics />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/calendar" element={<CalendarPage />} />
      <Route path="/line" element={<LineBroadcast />} />
      <Route path="/tools" element={<SmartTools />} />
      <Route path="/more" element={<MobileMore />} />
    </Routes>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0 });
  }, [pathname]);
  return null;
}

function NamePrompt({ uid, email, onDone }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await setDoc(doc(db, "colleagues", uid), { name: name.trim(), email: email || "", createdAt: serverTimestamp() }, { merge: true });
      onDone();
    } catch (err) {
      console.error(err);
      alert("儲存失敗，請再試一次");
    }
    setSaving(false);
  };

  return (
    <main style={{ maxWidth: 380, margin: "80px auto" }}>
      <div className="section-title">請設定你的姓名</div>
      <div className="panel">
        <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 14 }}>
          系統裡還沒有你的姓名資料（可能是上次註冊時漏掉了），補填一次就好，之後同事分享資料給你時才看得到是你。
        </div>
        <form className="form-grid" onSubmit={onSubmit}>
          <div className="form-field">
            <label>姓名</label>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </div>
          <button className="btn" type="submit" disabled={saving}>
            {saving ? "儲存中…" : "儲存並繼續"}
          </button>
        </form>
      </div>
    </main>
  );
}

function AppShell() {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const { data: colleagueProfile, loading: profileLoading } = useDoc(
    user ? `colleagues/${user.uid}` : "colleagues/_placeholder",
    { name: "" }
  );

  useEffect(() => {
    document.title = colleagueProfile.name ? `案件控台｜${colleagueProfile.name}` : "案件控台";
  }, [colleagueProfile.name]);

  if (user === undefined) {
    return <main style={{ padding: 40 }}>載入中…</main>;
  }
  if (user === null) {
    return <Login />;
  }
  if (profileLoading) {
    return <main style={{ padding: 40 }}>載入中…</main>;
  }
  if (!colleagueProfile.name) {
    return <NamePrompt uid={user.uid} email={user.email} onDone={() => {}} />;
  }

  return (
    <HashRouter>
      <TextSizeProvider key={user.uid} userId={user.uid} isMobile={isMobile}>
      <ScrollToTop />
      {isMobile ? (
        <div className="mobile-shell mobile-floating-shell">
          <MobileTopBar />
          <AppRoutes />
          <MobileBottomNav />
        </div>
      ) : (
        <div className="desktop-shell">
          <DesktopSidebar />
          <div className="desktop-content">
            <DesktopTopBar />
            <AppRoutes />
          </div>
        </div>
      )}
      </TextSizeProvider>
    </HashRouter>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <GoogleAuthProvider>
        <AppShell />
      </GoogleAuthProvider>
    </AuthProvider>
  );
}
