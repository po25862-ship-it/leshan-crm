// Inputs from https://data.gov.tw/dataset/157689 and /168887, government open data license v1.
// npm install --prefix /tmp/atlas-deps proj4
// NODE_PATH=/tmp/atlas-deps/node_modules node scripts/build-atlas-doors.cjs taoyuan.csv ntpc.csv
const fs=require('node:fs'),readline=require('node:readline'),proj4=require('proj4');
const {addressKey}=require('../api/_lib/atlas-address');
const project=proj4('+proj=tmerc +lat_0=0 +lon_0=121 +k=0.9999 +x_0=250000 +y_0=0 +ellps=GRS80 +units=m +no_defs','EPSG:4326');
async function build(){
  const points=new Map(),ambiguous=new Set();
  for(const file of process.argv.slice(2)){
    const lines=readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity});
    for await(const line of lines){
      const [,district,,,road,area,lane,alley,num,x,y]=line.replace(/"/g,'').split(',');
      if(!['6800700','65000170'].includes(district)||area||!road||!(+x>0&&+y>0))continue;
      const key=addressKey((district==='6800700'?'龜山區':'林口區')+road+lane+alley+num);
      if(!key||ambiguous.has(key))continue;
      const prev=points.get(key);
      if(prev){
        if(Math.hypot(prev[0]-x,prev[1]-y)>8){points.delete(key);ambiguous.add(key);}
      }else points.set(key,[+x,+y]);
    }
  }
  const data={};
  for(const [key,xy] of points){
    const [lon,lat]=project.forward(xy);
    if(lat>24.94&&lat<25.21&&lon>121.22&&lon<121.49)data[key]=[Math.round((lon-121.376)*100935),Math.round((25.058-lat)*110770)];
  }
  const count=prefix=>Object.keys(data).filter(k=>k.startsWith(prefix)).length;
  console.log({guishan:count('G'),linkou:count('L'),ambiguous:ambiguous.size});
  if(!count('G')||!count('L'))throw Error('Missing district, check input');
  fs.writeFileSync('api/_data/atlas-doors.json',JSON.stringify(data));
}
build().catch(error=>{console.error(error);process.exitCode=1;});
