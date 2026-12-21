import React, { useEffect, useRef, useState } from "react";
import { CalendarClock, ExternalLink, RefreshCw } from "lucide-react";
import "./ExpiredCases.css";

const TOOL = "http://127.0.0.1:8879";

export default function ExpiredCases() {
  const frame = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState("loading");

  useEffect(() => {
    const timer = window.setTimeout(() => setState("offline"), 9000);
    function ready(event) {
      if (event.origin !== TOOL || !frame.current || event.source !== frame.current.contentWindow ||
          event.data !== "leshan-expired-ready-v1") return;
      window.clearTimeout(timer);
      setState("ready");
    }
    window.addEventListener("message", ready);
    // Navigate after the listener is installed, even when localhost responds immediately.
    frame.current.src = TOOL + "/crm";
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("message", ready);
    };
  }, [attempt]);

  return <main className="expired-workspace" aria-label="逾期案件">
    {state !== "ready" && <section className="expired-connect" role="status">
      <CalendarClock size={32} aria-hidden="true" />
      <h1>逾期案件</h1>
      {state === "loading" ? <p>正在連線到這台 Mac 的逾期案件查詢工具…</p> : <>
        <p>這台裝置尚未連上查詢工具。請在已安裝同步服務的 Mac 使用。若瀏覽器詢問是否允許存取本機網路，請確認是樂善 CRM 再允許。</p>
        <div>
          <button className="btn" onClick={() => { setState("loading"); setAttempt(n => n + 1); }}><RefreshCw size={16}/>重新連線</button>
          <a className="btn ghost" href={TOOL + "/"} target="_blank" rel="noopener noreferrer">開啟本機查詢 <ExternalLink size={15}/></a>
        </div>
      </>}
    </section>}
    <iframe ref={frame} key={attempt} title="龜山逾期案件查詢" className={state === "ready" ? "expired-ready" : ""}
      referrerPolicy="no-referrer" allow="clipboard-write; local-network-access; loopback-network"
      sandbox="allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox" />
  </main>;
}
