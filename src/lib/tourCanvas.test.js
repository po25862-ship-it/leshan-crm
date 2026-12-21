import {frameFor,pinGroups} from './tourAtlas';
import {mapNumber,renderDistrictSheet} from './tourCanvas';

test('手機與圖片全覽保留門牌和附近機捷站，空白點位不擠進地圖',()=>{
  const rows=[{xy:[578,978]},{xy:[371,1208]},{xy:[1405,1266]},{xy:null}];
  const station=['A7 體育大學站',950,1846,'捷運'];
  for(const [w,h] of [[320,410],[640,670],[940,500]]){
    const view=frameFor(rows,w,h,[station]);
    const groups=pinGroups(rows,view,w,h);
    expect(groups.flatMap(g=>g.ids)).toEqual([0,1,2]);
    for(const g of groups){
      expect(g.x).toBeGreaterThan(32);expect(g.x).toBeLessThan(w-32);
      expect(g.y).toBeGreaterThan(32);expect(g.y).toBeLessThan(h-32);
    }
    expect((station[2]-view.y)*view.z).toBeLessThan(h/2-20);
  }
  expect(mapNumber([2,3,5],5)).toBe('6 +2');
});

test('多張匯出不重新編號也不混入前頁物件',()=>{
  const writes=[];
  const old=global.Path2D;
  global.Path2D=class {addPath(){}};
  const context=new Proxy({measureText:()=>({width:52}),fillText:t=>writes.push(t)},{get:(o,k)=>o[k]||(()=>{})});
  const canvas=()=>({getContext:()=>context});
  const items=Array.from({length:9},(_,i)=>({title:'物件'+i,xy:[0,0],kind:'社區位置'}));
  try{
    const result=renderDistrictSheet({items,map:{paths:{},labels:[],poi:[]}},8,1,canvas);
    expect(result.width).toBe(1280);
    expect(writes).toContain('物件8');
    expect(writes).toContain('9');
    expect(writes).not.toContain('物件0');
  }finally{global.Path2D=old;}
});

test('每間只列最近一處，排除動物醫院及超出範圍的地點，指定選擇不隨圖資排序變動',()=>{
  const {nearby}=require('./tourAtlas');
  const poi=[['公園一',100,1,'地標'],['公園二',40,3,'地標'],['動物醫院',23,21,'醫藥'],['診所',50,0,'醫藥'],['遠國小',2600,0,'地標'],['A7',3000,0,'捷運']];
  expect(nearby(poi,[0,0]).map(p=>p.name)).toEqual(['A7','公園二','診所']);
  expect(nearby([...poi].reverse(),[0,0],{公園:'100,1|公園一',醫療:false}).map(p=>p.name)).toEqual(['A7','公園一']);
  expect(nearby(poi,null)).toEqual([]);
});

test('便利商店、公車與編號公滯地不改變舊連結的自動選項',()=>{
  const {nearby}=require('./tourAtlas');
  const poi=[['全家 甲子店',10,0,'購物'],['公車 樂善公園',20,0,'交通'],['公滯6',30,0,'地標'],
    ['全聯 文德店',50,0,'購物'],['樂善公園',60,0,'地標']];
  expect(nearby(poi,[0,0]).map(p=>p.name)).toEqual(['樂善公園','全聯 文德店']);
  expect(nearby(poi,[0,0],{採買:'10,0|全家 甲子店',公車:'20,0|公車 樂善公園',公園:'30,0|公滯6'}).map(p=>p.name))
    .toEqual(['公滯6','全家 甲子店','公車 樂善公園']);
});
