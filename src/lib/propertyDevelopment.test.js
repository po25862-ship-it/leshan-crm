import { propertyDevelopmentWorklist } from "./propertyDevelopment";

const property = (id, address, extras = {}) => ({ id, address, ...extras });
const compare = (onHold, active) => {
  const { candidates, pending } = propertyDevelopmentWorklist(onHold, active);
  return { candidates: candidates.map(row => row.id), pending: pending.map(row => row.id) };
};

test("matches written address variants across statuses without relying on listing IDs", () => {
  const onHold = [
    property("past-id", "桃園市龜山區樂善里２鄰樂善二路 １３ 號 二十七樓之二"),
    property("former-door-id", "臺北市萬華區測試街３號之８ ５樓２室"),
    property("from-floor-column", "桃園市龜山區文青路20號", { floor: "6/18" }),
  ];
  const active = [
    property("current-id", "龜山區樂善2路13號27F-2"),
    property("current-door-id", "台北市萬華區測試街3-8號5樓之02"),
    property("current-with-floor", "桃園市龜山區文青路20號六樓"),
  ];
  expect(compare(onHold, active)).toEqual({ candidates: [], pending: [] });
});

test("different floors, units, door numbers, and districts remain eligible", () => {
  const onHold = [
    property("other-floor", "桃園市龜山區樂善二路13號26樓之2"),
    property("other-unit", "桃園市龜山區樂善二路13號27樓之3"),
    property("other-door", "桃園市龜山區樂善二路15號"),
    property("other-district", "桃園市蘆竹區樂善二路13號27樓之2"),
    property("other-tower", "桃園市龜山區樂善二路13號27樓之2（B棟）"),
  ];
  expect(compare(onHold, [property("active", "桃園市龜山區樂善二路13號27樓之2（A棟）")])).toEqual({
    candidates: onHold.map(row => row.id), pending: [],
  });
});

test("incomplete addresses and ambiguous unit matches are held for review", () => {
  const onHold = [
    property("road-only", "桃園市龜山區樂善二路"),
    property("missing", ""),
    property("no-unit", "桃園市龜山區樂善二路13號27樓"),
    property("no-floor", "桃園市龜山區樂善二路13號"),
    property("different-floor", "桃園市龜山區樂善二路13號28樓之7"),
    property("missing-active-details", "桃園市龜山區樂善二路15號5樓"),
  ];
  expect(compare(onHold, [
    property("active-unit", "桃園市龜山區樂善二路13號27樓之2"),
    property("active-unknown-floor", "桃園市龜山區樂善二路15號XX樓"),
  ])).toEqual({
    candidates: ["different-floor"], pending: ["road-only", "missing", "no-unit", "no-floor", "missing-active-details"],
  });
});

test("uses the latest complete inventory without mutating or removing source rows", () => {
  const held = property("held", "桃園市龜山區樂善二路13號5樓");
  const relisted = property("relisted", "桃園市龜山區樂善二路13號5樓");
  expect(propertyDevelopmentWorklist([held], []).candidates).toEqual([held]);
  expect(propertyDevelopmentWorklist([held], [relisted]).candidates).toEqual([]);
  expect(held).toEqual({ id: "held", address: "桃園市龜山區樂善二路13號5樓" });
});
