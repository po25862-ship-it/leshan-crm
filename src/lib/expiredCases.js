import { MAIN_OWNER_UID } from "./url";

export const AREAS = ["全部商圈", "長庚商圈", "文華國小", "A7體育大學", "其他"];
const region = { "長庚醫院商圈": 1, "文華國小": 2, "A7體育大學站": 3, "其它": 4 };
export const defaults = { q: "", year: "", area: 0, category: "", room: "", unit: "", min: "", max: "", sizeMin: "", sizeMax: "", branch: "", start: "", parking: "", onlyFav: false, added: false, order: "end-" };
const normalize = s => String(s || "").normalize("NFKC").toLowerCase().replace(/臺/g, "台").replace(/\s/g, "");
const number = s => parseFloat(s.replace(/,/g, ""));
export const fmt = n => n.toLocaleString("zh-TW", { maximumFractionDigits: 4 });

function property(row) {
  const { short, long, id, prices, district } = row;
  const area = region[district];
  const link = new URL(row.url);
  if (!area || !/^\d+$/.test(id) || !/^\d{3}\/\d{2}\/\d{2}$/.test(row.end)
      || link.origin !== "http://nh3.twhg.com.tw" || link.pathname !== "/pda3/a03d.php" || link.username || link.password) throw Error("案件格式不符");
  const code = short.match(/^([A-Z]{1,5}\d{6,})\s+/)?.[1] || "";
  const name = short.includes("�") && long ? long : short.replace(/^([A-Z]{1,5}\d{6,})\s+/, "");
  const last = prices.filter(x => x && x !== "--").pop();
  const unit = last.endsWith("萬元") ? "萬元" : "元";
  const price = number(last), size = number(row.building);
  if (!Number.isFinite(price) || !Number.isFinite(size)) throw Error("金額或坪數不符");
  const address = row.address.normalize("NFKC");
  const community = row.comm.split("【")[0].trim();
  const parking = row.parking.split("管理費")[0].replace("車位種類：", "").trim();
  const plan = row.plan.replace(".0衛", "衛").replace(/\s/g, "");
  const search = [id, "#" + id, short, long, community, row.road, address, row.branch, district, AREAS[area], row.category, plan, row.use].map(normalize);
  return { ...row, area, address, name, code, community, plan, parking, hasCar: parseInt(parking, 10) > 0,
    rooms: parseInt(plan, 10), size, price, unit, total: price * (unit === "萬元" ? 10000 : 1), search };
}

export function parseSnapshot(doc) {
  if (doc?.schema !== 1 || doc.ownerUid !== MAIN_OWNER_UID || !doc.count || !Date.parse(doc.stamp)) throw Error("無法確認清單來源");
  const items = JSON.parse(doc.detail).map(property);
  if (items.length !== doc.count || new Set(items.map(d => d.id)).size !== items.length) throw Error("清單有缺漏或重複");
  return { items, added: new Set(doc.added), removed: doc.removed, changed: doc.changed?.length || 0, stamp: doc.stamp, fullAt: doc.fullAt, readPages: doc.readPages };
}

export function filterCases(source, f, fav) {
  const terms = f.q.trim().split(/\s+/).filter(Boolean).map(normalize);
  const counts = AREAS.map(() => 0);
  const items = source.items.filter(d => {
    if ((f.onlyFav && !fav.has(d.id)) || (f.added && !source.added.has(d.id)) ||
      (f.year && !d.end.startsWith(f.year)) || (f.category && d.category !== f.category) ||
      (f.branch && f.branch !== d.branch) || (f.unit && f.unit !== d.unit) ||
      (f.room && !(f.room === "4" ? d.rooms >= 4 : d.rooms === +f.room)) ||
      (f.start && !(f.start === "early" ? +d.start.slice(0,3) < 114 : d.start.startsWith(f.start))) ||
      (f.parking && d.hasCar !== (f.parking === "yes")) ||
      (f.min && d.price < +f.min) || (f.max && d.price > +f.max) ||
      (f.sizeMin && d.size < +f.sizeMin) || (f.sizeMax && d.size > +f.sizeMax) ||
      !terms.every(t => d.search.some(v => v.includes(t)))) return false;
    counts[0]++; counts[d.area]++;
    return !f.area || f.area === d.area;
  });
  const key = f.order.slice(0,-1), sign = f.order.endsWith("-") ? -1 : 1;
  items.sort((a,b) => sign * (key === "end" ? a.end.localeCompare(b.end) : a[key] - b[key]) ||
    b.end.localeCompare(a.end) || b.start.localeCompare(a.start) || b.id.localeCompare(a.id));
  return { items, counts };
}

export function csv(items, fav) {
  const headers = ["賣方編號","案名","商圈","到期日(民國)","物件類別","地址","末次開價","單位","權狀建坪","權狀地坪","社區","格局","車位","樓層","分店","委託日(民國)","開價一","開價二","開價三","委編","用途","朝向","格局圖","長案名","來源清單","收藏"];
  const rows = items.map(d => [d.id,d.name,AREAS[d.area],d.end,d.category,d.address,d.price,d.unit,d.size,
    number(d.land),d.community,d.plan,d.parking,d.floor,d.branch,d.start,...d.prices.map(p=>p==="--"?"":number(p)),
    d.code,d.use,d.direction,d.pic,d.long,d.url,fav.has(d.id)?"是":""]);
  const cell = v => '"' + String(v ?? "").replace(/^\s*[+=@-]/,"'$&").replace(/"/g,'""') + '"';
  return "\uFEFF" + [headers,...rows].map(row=>row.map(cell).join(",")).join("\r\n");
}
