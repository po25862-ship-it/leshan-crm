import { matchesPropertyStore, propertyStoreOptions } from "./propertyStore";

test("shows configured and imported stores once, with the official label for known aliases", () => {
  const options = propertyStoreOptions([
    { store: "捷運樂善店" },
    { store: " 捷運 樂善直營店 " },
    { store: "中原直營店" },
    { store: "中原 直營店" },
    { store: " " },
    {},
  ]);
  expect(options[0]).toEqual({ value: "", label: "全部店頭" });
  expect(options.filter(({ label }) => label.includes("樂善"))).toEqual([
    { value: "捷運樂善直營店", label: "捷運樂善直營店", searchText: "捷運樂善店" },
  ]);
  expect(options.filter(({ value }) => value === "中原直營店")).toHaveLength(1);
});

test("matches by the selected store rather than similar store names", () => {
  expect(matchesPropertyStore({ store: "捷運樂善店" }, "捷運樂善直營店")).toBe(true);
  expect(matchesPropertyStore({ store: "長庚捷運直營店" }, "長庚直營店")).toBe(false);
  expect(matchesPropertyStore({ store: "中原 直營店" }, "中原直營店")).toBe(true);
  expect(matchesPropertyStore({}, "捷運樂善直營店")).toBe(false);
  expect(matchesPropertyStore({}, "")).toBe(true);
});
