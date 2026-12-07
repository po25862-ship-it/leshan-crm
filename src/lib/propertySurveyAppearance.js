const DEFAULT_APPEARANCE = Object.freeze({textColor:'#182431',headingColor:'#23766c',accentColor:'#b8512d',panelColor:'#efefef',borderColor:'#858585'});
const TEXT_COLOR_FIELDS = Object.freeze([
  ['textColor','內文顏色'],
  ['titleColor','表頭與案名顏色','textColor'],
  ['headingColor','區塊標題顏色'],
  ['priceLabelColor','「售價」兩字的顏色','headingColor'],
  ['priceColor','售價金額顏色','accentColor'],
  ['accentColor','賣點強調顏色'],
]);
const LAYOUT_COLOR_FIELDS = Object.freeze([['panelColor','區塊底色'],['borderColor','表格框線']]);
const COLOR_FIELDS = [...TEXT_COLOR_FIELDS,...LAYOUT_COLOR_FIELDS];
const APPEARANCE_PRESETS = Object.freeze([
  {name:'原始配色',colors:DEFAULT_APPEARANCE},
  {name:'沉穩藍',colors:{textColor:'#1e293b',headingColor:'#245478',accentColor:'#a64325',panelColor:'#edf3f8',borderColor:'#94a8b8'}},
  {name:'暖米色',colors:{textColor:'#352b23',headingColor:'#756049',accentColor:'#a33e24',panelColor:'#f4eee5',borderColor:'#b4a28f'}},
  {name:'黑白列印',colors:{textColor:'#111111',headingColor:'#111111',accentColor:'#111111',panelColor:'#f2f2f2',borderColor:'#777777'}},
]);
function normalizeAppearance(value) {
  if(value==null)return {...DEFAULT_APPEARANCE};
  if(typeof value!=='object'||Array.isArray(value))throw new Error('物調配色格式不正確。');
  const result={...DEFAULT_APPEARANCE};
  for(const [key,label] of COLOR_FIELDS)if(value[key]!=null){
    if(typeof value[key]!=='string'||!/^#[a-f0-9]{6}$/i.test(value[key]))throw new Error(label+'請選擇有效的顏色。');
    result[key]=value[key].toLowerCase();
  }
  return result;
}
function resolveAppearance(value) {
  const result={...DEFAULT_APPEARANCE};
  for(const [key] of COLOR_FIELDS)if(typeof value?.[key]==='string'&&/^#[a-f0-9]{6}$/i.test(value[key]))result[key]=value[key].toLowerCase();
  return result;
}
function surveyColors(value) {
  const colors=resolveAppearance(value);
  for(const [key,,fallback] of TEXT_COLOR_FIELDS)if(fallback&&!colors[key])colors[key]=colors[fallback];
  return colors;
}
module.exports={DEFAULT_APPEARANCE,COLOR_FIELDS,TEXT_COLOR_FIELDS,LAYOUT_COLOR_FIELDS,APPEARANCE_PRESETS,normalizeAppearance,resolveAppearance,surveyColors};
