import React from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { MAIN_OWNER_UID } from "../lib/url";

export default function MobileMore() {
  const { user, logout } = useAuth();

  return (
    <main>
      <div className="section-title">更多</div>
      <Link to="/property-audit" className="mobile-more-row">物件核對・文件清單 <span className="arrow">›</span></Link>
      {user?.uid === MAIN_OWNER_UID && <Link to="/expired-cases" className="mobile-more-row">逾期案件 <span className="arrow">›</span></Link>}
      <Link to="/property-survey" className="mobile-more-row">物調製作・預覽與下載 <span className="arrow">›</span></Link>
      <Link to="/market-cases" className="mobile-more-row">市場案件・接手追蹤 <span className="arrow">›</span></Link>
      <Link to="/outreach" className="mobile-more-row">私人開發信・標籤列印 <span className="arrow">›</span></Link>
      <Link to="/cases" className="mobile-more-row">
        成交案件 <span className="arrow">›</span>
      </Link>
      <Link to="/quicknotes" className="mobile-more-row">
        待辦 <span className="arrow">›</span>
      </Link>
      <Link to="/sellers" className="mobile-more-row">
        賣方管理 <span className="arrow">›</span>
      </Link>
      <Link to="/company-rentals" className="mobile-more-row">
        公司租賃 <span className="arrow">›</span>
      </Link>
      <Link to="/rentals" className="mobile-more-row">
        出租 <span className="arrow">›</span>
      </Link>
      <Link to="/calendar" className="mobile-more-row">
        行事曆 <span className="arrow">›</span>
      </Link>
      <Link to="/conversation-analysis" className="mobile-more-row">
        LINE 對話分析 <span className="arrow">›</span>
      </Link>
      <Link to="/tools" className="mobile-more-row">
        地圖・Drive・AI 工具 <span className="arrow">›</span>
      </Link>
      <Link to="/needs" className="mobile-more-row">
        客需 <span className="arrow">›</span>
      </Link>
      <Link to="/topics" className="mobile-more-row">
        商談事項 <span className="arrow">›</span>
      </Link>
      <Link to="/settings" className="mobile-more-row">
        設定 <span className="arrow">›</span>
      </Link>
      <div className="mobile-more-row" onClick={logout} style={{ cursor: "pointer", color: "#B34A3C" }}>
        登出 <span className="arrow">›</span>
      </div>
    </main>
  );
}
