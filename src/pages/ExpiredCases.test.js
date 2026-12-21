import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MAIN_OWNER_UID } from "../lib/url";
import MobileMore from "./MobileMore";
import ExpiredCases from "./ExpiredCases";

let mockUid;
jest.mock("../AuthContext", () => ({ useAuth: () => ({ user: { uid: mockUid } }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
beforeEach(() => {
  jest.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  jest.useRealTimers();
});
function ready(source, origin = "http://127.0.0.1:8879") {
  act(() => window.dispatchEvent(new MessageEvent("message", { source, origin, data:"leshan-expired-ready-v1" })));
}
test("只接受本機查詢頁自己的就緒通知，不從 CRM 讀取或傳送物件內容", () => {
  act(() => root.render(<ExpiredCases />));
  const frame = host.querySelector("iframe");
  expect(frame.src).toBe("http://127.0.0.1:8879/crm");
  ready(window);
  ready(frame.contentWindow, "https://example.org");
  expect(host.querySelector('[role="status"]')).not.toBeNull();
  ready(frame.contentWindow);
  act(() => jest.advanceTimersByTime(10000));
  expect(host.querySelector('[role="status"]')).toBeNull();
  expect(frame.className).toBe("expired-ready");
});
test("連線逾時可重試，原分頁的延遲回覆不影響新連線", () => {
  act(() => root.render(<ExpiredCases />));
  const oldWindow = host.querySelector("iframe").contentWindow;
  act(() => jest.advanceTimersByTime(10000));
  expect(host.textContent).toContain("重新連線");
  act(() => host.querySelector("button").click());
  ready(oldWindow);
  expect(host.textContent).toContain("正在連線");
  ready(host.querySelector("iframe").contentWindow);
  expect(host.querySelector(".expired-ready")).not.toBeNull();
});
test("手機更多只為主要負責人顯示逾期案件", () => {
  for (const uid of ["other",MAIN_OWNER_UID]) {
    mockUid=uid;
    act(() => root.render(<MemoryRouter><MobileMore /></MemoryRouter>));
    expect(!!host.querySelector('a[href="/expired-cases"]')).toBe(uid === MAIN_OWNER_UID);
  }
});
