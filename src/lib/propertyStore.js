import { PROPERTY_STORES } from "./propertyConstants";
import { choiceText } from "./propertyChoices";

function storeKey(value) {
  const key = choiceText(value).replace(/\s+/g, "").replace(/臺/g, "台");
  return key === "捷運樂善店" ? "捷運樂善直營店" : key;
}

export function propertyStoreOptions(properties) {
  const names = new Map(PROPERTY_STORES.map(name => [storeKey(name), name]));
  const otherNames = new Map();
  for (const property of properties) {
    const name = choiceText(property.store);
    const key = storeKey(name);
    if (key && !names.has(key) && !otherNames.has(key)) otherNames.set(key, name);
  }
  const sortedOthers = [...otherNames].sort(([, a], [, b]) => a.localeCompare(b, "zh-Hant"));
  return [
    { value: "", label: "全部店頭" },
    ...[...names, ...sortedOthers].map(([value, label]) => ({
      value,
      label,
      searchText: label.replace(/直營店$/, "店"),
    })),
  ];
}

export function matchesPropertyStore(property, selectedStore) {
  return !selectedStore || storeKey(property.store) === selectedStore;
}
