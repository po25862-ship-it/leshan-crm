import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MAIN_OWNER_UID } from "../lib/url";
import { parseSnapshot, filterCases, defaults, csv } from "../lib/expiredCases";
import { requestSync, watchExpired } from "../lib/expiredRepository";
import MobileMore from "./MobileMore";
import ExpiredCases from "./ExpiredCases";

let mockUid,host,root;
jest.mock("../AuthContext",()=>({useAuth:()=>({user:{uid:mockUid}})}));
jest.mock("../lib/expiredRepository",()=>({watchExpired:jest.fn(),requestSync:jest.fn()}));
jest.mock("../firebase",()=>({db:{}}));
jest.mock("firebase/firestore",()=>({doc:jest.fn(),onSnapshot:jest.fn(),runTransaction:jest.fn()}));
global.IS_REACT_ACT_ENVIRONMENT=true;

test("其他帳號不能訂閱或要求 Mac 同步", async()=>{
  const repo=jest.requireActual("../lib/expiredRepository");
  const api=require("firebase/firestore");
  for (const uid of [null, "other"]) {
    expect(()=>repo.watchExpired(uid)).toThrow("僅限主要負責人");
    await expect(repo.requestSync(uid,"sync")).rejects.toThrow("僅限主要負責人");
    await expect(repo.requestSync(uid,"full")).rejects.toThrow("僅限主要負責人");
  }
  expect(api.doc).not.toHaveBeenCalled();
});

const item={id:"1",short:"DE123456 大樓兩房",long:"測試兩房",district:"A7體育大學站",start:"113/11/01",end:"114/01/01",
  address:"測試一路１０號",comm:"新社區【社區代碼：】",prices:["1300萬元","1200萬元","--"],plan:"2房 1廳 1.0衛",
  building:"31.32坪",land:"5.00坪",parking:"1 車位種類：平面",branch:"樂善",category:"電梯大樓",
  url:"http://nh3.twhg.com.tw/pda3/a03d.php?area=333"};
const other={...item,id:"2",short:"另一案",end:"115/01/03",district:"其它",prices:["20000元","--","--"]};
const snapshot=(list=[item,other])=>({schema:1,ownerUid:MAIN_OWNER_UID,stamp:"2026-12-20T10:00:00+08:00",
  detail:JSON.stringify(list),count:list.length,added:["2"],removed:0,readPages:2});
const data=parseSnapshot(snapshot());
const noFav=new Set();
test("拒收其他帳號、結構損壞、錯誤來源、重複編號",()=>{
  for(const source of [{...snapshot(),ownerUid:"other"},{...snapshot(),count:3},snapshot([item,item]),snapshot([{...item,url:"https://example.org"}])])
    expect(()=>parseSnapshot(source)).toThrow();
});
test("四區與日期篩選、全半形、坪數、價格排序及單位",()=>{
  const filter=patch=>filterCases(data,{...defaults,...patch},noFav);
  expect(filter({}).counts).toEqual([2,0,0,1,1]);
  expect(filter({year:"114",area:3,start:"early",q:"新社區 10號",room:"2",parking:"yes",min:1100,sizeMax:32}).items[0])
    .toMatchObject({id:"1",code:"DE123456",price:1200});
  expect(filter({unit:"元",added:true}).items.map(x=>x.id)).toEqual(["2"]);
  expect(filter({order:"total-"}).items.map(x=>x.id)).toEqual(["1","2"]);
  expect(filter({area:2}).items).toHaveLength(0);
  const text=csv(filter({year:"114"}).items,noFav);
  expect(text).toContain("測試一路10號");expect(text).not.toContain("另一案");
});
beforeEach(()=>{
  mockUid=MAIN_OWNER_UID;
  host=document.createElement("div");document.body.appendChild(host);root=createRoot(host);
  HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  HTMLDialogElement.prototype.close=function(){this.open=false;};
});
afterEach(()=>{act(()=>root.unmount());host.remove();jest.clearAllMocks();localStorage.clear();});
const button=label=>Array.from(host.querySelectorAll("button")).find(b=>b.textContent.includes(label));
test("新清單抵達後保留年度篩選，支援收藏、詳情與同步",async()=>{
  let send;
  watchExpired.mockImplementation((uid,onData,onState)=>{
    send=onData;onData(data);onState({heartbeat:{toMillis:()=>Date.now()}});return ()=>{};
  });
  requestSync.mockResolvedValue("manual");
  act(()=>root.render(<ExpiredCases/>));
  expect(watchExpired.mock.calls[0][0]).toBe(MAIN_OWNER_UID);
  act(()=>button("114 年").click());
  expect(host.querySelectorAll("article")).toHaveLength(1);
  act(()=>host.querySelector(".exp-book").click());
  expect(button("收藏 1")).toBeTruthy();
  act(()=>send(parseSnapshot(snapshot([item,other,{...other,id:"3",end:"116/01/01"}]))));
  expect(host.querySelectorAll("article")).toHaveLength(1);
  expect(button("116 年")).toBeTruthy();
  act(()=>button("大樓兩房").click());
  expect(host.querySelector("dialog").textContent).toContain("1,200萬元");
  act(()=>host.querySelector('[aria-label="關閉"]').click());
  await act(async()=>button("立即同步").click());
  expect(requestSync).toHaveBeenCalledWith(MAIN_OWNER_UID,"sync");
});
test("Mac 離線時仍可瀏覽上次清單",()=>{
  watchExpired.mockImplementation((uid,onData,onState)=>{onData(data);onState({});});
  act(()=>root.render(<ExpiredCases/>));
  expect(host.querySelectorAll("article")).toHaveLength(2);
  expect(button("立即同步").disabled).toBe(true);
});
test("手機更多只對主要負責人顯示逾期案件",()=>{
  for(const uid of ["other",MAIN_OWNER_UID]){
    mockUid=uid;
    act(()=>root.render(<MemoryRouter future={{v7_startTransition:true,v7_relativeSplatPath:true}}><MobileMore/></MemoryRouter>));
    expect(!!host.querySelector('a[href="/expired-cases"]')).toBe(uid===MAIN_OWNER_UID);
  }
});
