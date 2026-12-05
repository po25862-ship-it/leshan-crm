import { normalizeCaseAddress } from "./taiwanAddress";
import { normalizeRegionText, TAIWAN_CITIES, TAIWAN_REGIONS } from "./taiwanRegions";

const districts = [...new Set(Object.values(TAIWAN_REGIONS).flat())];
const numberText = "[0-9零〇一二兩三四五六七八九十百]+";
const doorPattern = new RegExp(`^(.+?(?:大道|路|街)(?:\\d+段)?(?:\\d+巷)?(?:\\d+弄)?)(${numberText})(?:[之-](${numberText}))?號(?:之(${numberText}))?(.*)$`);
const floorPattern = new RegExp(`^((?:地下|b)?${numberText})(?:樓|層|f)?(?:[之-](${numberText})|(${numberText})室)?$`, "i");
const floorWithUnit = new RegExp(`^((?:地下|b)?${numberText})(?:樓|層|f)(?:之(${numberText})室?|[\\-](${numberText})|(${numberText})室)?$`, "i");
const streetOrdinal = new RegExp(`${numberText}(?=大道|路|街)`, "g");
const spacedDoorSuffix = new RegExp(`(${numberText})號之(${numberText})(?=\\s+(?:地下|b)?${numberText}(?:樓|層|f))`, "i");
const standalone = new Set(["透天厝", "別墅", "農舍", "工廠"]);

// Reuse the mailing-address numeral rules for standalone door and unit numbers.
function addressNumber(text) {
  return text ? String(Number(normalizeCaseAddress(text + "號").slice(0, -1))) : "";
}

function propertyAddress(property) {
  let text = normalizeRegionText(property.address).normalize("NFKC")
    .replace(spacedDoorSuffix, "$1之$2號").replace(/\s+/g, "").replace(/^\d{3}(?:\d{2,3})?(?=\D)/, "");
  text = text.replace(/^桃園縣龜山鄉/, "桃園市龜山區");
  const explicitCity = TAIWAN_CITIES.find(city => text.startsWith(city));
  const rest = explicitCity ? text.slice(explicitCity.length) : text;
  const district = (explicitCity ? TAIWAN_REGIONS[explicitCity] : districts).find(name => rest.startsWith(name));
  if (!district) return null;
  const cities = explicitCity ? [explicitCity] : TAIWAN_CITIES.filter(city => TAIWAN_REGIONS[city].includes(district));
  if (cities.length !== 1) return null;
  const city = cities[0];
  const local = normalizeCaseAddress(city + rest).slice(city.length + district.length).toLowerCase();
  const match = local.match(doorPattern);
  if (!match) return null;
  const [, street, door, subBefore, subAfter, suffix] = match;
  if (subBefore && subAfter) return null;
  const base = [city, district, street.replace(streetOrdinal, addressNumber), addressNumber(door), addressNumber(subBefore || subAfter)].join("|");
  const floorField = String(property.floor || "").normalize("NFKC").replace(/\s+/g, "").split("/")[0];
  const tower = suffix.match(/(?:\(([a-z]+\d*|\d+)棟\)|([a-z]+\d*|\d+)棟)$/i);
  const location = tower ? suffix.slice(0, tower.index) : suffix;
  const written = location.match(floorWithUnit);
  const wholeAddress = location === "整棟";
  // Only read a stand-alone floor value or the first part of the existing floor/total format.
  const stored = floorField.match(floorPattern);
  const wholeProperty = !written && (wholeAddress || standalone.has(property.category));
  const knownFloor = written || (!wholeProperty && !location ? stored : null);
  const floor = wholeProperty ? "whole" : knownFloor
    ? (/(?:b|地下)/i.test(knownFloor[1]) ? "-" : "") + addressNumber(knownFloor[1].replace(/^(?:地下|b)/i, ""))
    : "";
  const unit = written ? addressNumber(written[2] || written[3] || written[4])
    : knownFloor ? addressNumber(stored[2] || stored[3]) : "";
  return { base, floor, unit, tower: tower?.[1] || tower?.[2] || "", valid: !location || Boolean(written) || wholeAddress };
}

function compareUnit(a, b) {
  if (a.tower && b.tower && a.tower !== b.tower) return "different";
  if (!a.valid || !b.valid || !a.floor || !b.floor) return "unclear";
  if (a.floor !== b.floor) return a.floor === "whole" || b.floor === "whole" ? "unclear" : "different";
  if (a.unit && b.unit && a.unit !== b.unit) return "different";
  return a.unit === b.unit && a.tower === b.tower ? "same" : "unclear";
}

export function propertyDevelopmentWorklist(onHold, active) {
  const activeByDoor = new Map();
  for (const property of active) {
    const address = propertyAddress(property);
    if (!address) continue;
    if (!activeByDoor.has(address.base)) activeByDoor.set(address.base, []);
    activeByDoor.get(address.base).push(address);
  }
  const candidates = [], pending = [];
  for (const property of onHold) {
    const address = propertyAddress(property);
    if (!address?.valid) {
      pending.push(property);
      continue;
    }
    const results = (activeByDoor.get(address.base) || []).map(other => compareUnit(address, other));
    if (results.includes("same")) continue;
    (results.includes("unclear") ? pending : candidates).push(property);
  }
  return { candidates, pending };
}
