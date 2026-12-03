const el=id=>document.getElementById(id);
const pickup=new URLSearchParams(location.hash.slice(1)).get('pickup');
if(pickup){localStorage.setItem('flex-pickup',pickup);history.replaceState(null,'',location.pathname+location.search)}
const depot=el('depot');
const savedDepot=(localStorage.getItem('flex-pickup')||'').trim();
depot.value=(!savedDepot||savedDepot.toLowerCase()==='6635 106 ave se, calgary')?depot.defaultValue:savedDepot;
depot.oninput=()=>{
 localStorage.setItem('flex-pickup',depot.value.trim());
 el('result').replaceChildren();
 el('msg').textContent='';
};
el('stops').value=(localStorage.getItem('flex3-stops')??localStorage.getItem('flex2-stops')??'').split('\n').map(line=>line.split('|').slice(0,3).join('|')).join('\n');
el('stops').oninput=()=>{localStorage.setItem('flex3-stops',el('stops').value);el('result').replaceChildren();el('msg').textContent=''};
async function json(url){const response=await fetch(url,{signal:AbortSignal.timeout(25000)});if(!response.ok)throw Error('地圖服務未能連線，請重試');return response.json()}
async function locate(a){const pair=a.split(',').map(Number);if(pair.length===2&&pair.every(Number.isFinite)&&Math.abs(pair[0])<=90&&Math.abs(pair[1])<=180)return pair.reverse();
const query=new URLSearchParams({SingleLine:/\bCalgary\b/i.test(a)?a:a+', Calgary, Alberta, Canada',f:'json',outFields:'Addr_type',sourceCountry:'CAN',maxLocations:'1'});
const data=await json('https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?'+query);
const hit=data.candidates?.[0];if(!hit||hit.score<95||!['PointAddress','StreetAddress','Subaddress'].includes(hit.attributes.Addr_type)||!hit.address.toLowerCase().includes('calgary'))throw Error('請核對地址或改填座標：'+a);return [hit.location.x,hit.location.y]}
function mapsSegments(rows, groups, points) {
  const places = [];
  for (const {s} of rows) {
    const building = groups.findIndex(group => group.jobs.includes(s)) + 1;
    if (places.at(-1)?.building === building) places.at(-1).ids.push(s.id);
    else places.push({building, ids: [s.id]});
  }
  const coordinate = i => points[i].slice().reverse().join(',');
  const segments = [];
  for (let i = 0; i < places.length; i += 4) {
    const part = places.slice(i, i + 4);
    const query = new URLSearchParams({
      api: '1', travelmode: 'driving',
      origin: coordinate(i ? places[i - 1].building : 0),
      destination: coordinate(part.at(-1).building)
    });
    if (part.length > 1) query.set('waypoints', part.slice(0,-1).map(p => coordinate(p.building)).join('|'));
    segments.push({url: 'https://www.google.com/maps/dir/?' + query, ids: part.flatMap(p => p.ids)});
  }
  return segments;
}
function showMaps(rows, groups, points) {
  const section = document.createElement('section');
  const title = document.createElement('h2');
  title.textContent = '用 Google Maps 行完整路線';
  section.append(title);
  const segments = mapsSegments(rows, groups, points);
  segments.forEach(({url, ids}, i) => {
    const line = document.createElement('p');
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '開啟第 ' + (i + 1) + '／' + segments.length + ' 段　·　' + ids.map(id => '#' + id).join(' → ');
    line.append(link);
    section.append(line);
  });
  el('result').append(section);
}
function distance(order,m){
 let last=0,total=0;
 for(const i of order){total+=m[last][i];last=i}
 return total
}
function shortest(m){
 const n=m.length-1, original=Array.from({length:n},(_,i)=>i+1);
 if(n<=15){
  const count=1<<n,cost=new Float64Array(count*n).fill(Infinity),parent=new Int8Array(count*n).fill(-1);
  for(let i=0;i<n;i++)cost[(1<<i)*n+i]=m[0][i+1];
  for(let mask=1;mask<count;mask++)for(let i=0;i<n;i++){
   const value=cost[mask*n+i];if(!Number.isFinite(value))continue;
   for(let j=0;j<n;j++)if(!(mask&(1<<j))){
    const k=(mask|(1<<j))*n+j,candidate=value+m[i+1][j+1];
    if(candidate<cost[k]){cost[k]=candidate;parent[k]=i}
   }
  }
  let mask=count-1,i=0;
  for(let j=1;j<n;j++)if(cost[mask*n+j]<cost[mask*n+i])i=j;
  const path=[];while(i>=0){path.push(i+1);const prev=parent[mask*n+i];mask^=1<<i;i=prev}return path.reverse()
 }
 let best=original,score=distance(best,m),last=0;
 const remaining=new Set(original),nearest=[];
 while(remaining.size){const pick=[...remaining].reduce((a,b)=>m[last][a]<=m[last][b]?a:b);nearest.push(pick);remaining.delete(pick);last=pick}
 if(distance(nearest,m)<score){best=nearest;score=distance(nearest,m)}
 for(let pass=0;pass<15;pass++){const base=best;for(let i=0;i<n;i++)for(let j=0;j<n;j++){const path=base.slice();path.splice(j,0,...path.splice(i,1));const km=distance(path,m);if(km<score){best=path;score=km}}if(base===best)break}
 return best
}
el('go').onclick=async()=>{
 const result=el('result'),msg=el('msg');result.replaceChildren();
 for(const id of ['go','pics','apply','stops'])el(id).disabled=true;
 try{
  const origin=depot.value.trim();
  if(!origin){depot.focus();throw Error('請喺頁頂輸入取貨站地址，再撳計算。已匯入嘅站點會保留。')}
  const ids=new Set();
  const jobs=el('stops').value.split(/\n/).filter(line=>line.trim()).map(line=>{
   const [id,addr,unit='']=line.split('|').map(x=>x.trim());
   if(!/^[1-9]\d*$/.test(id)||!addr||ids.has(id))throw Error('請核對地址及站號：'+line);
   ids.add(id);return {id,addr,unit}
  }).sort((a,b)=>Number(a.id)-Number(b.id));
  if(!jobs.length||jobs.length>60)throw Error('請先匯入 1 至 60 個 stops');
  const groups=[];
  for(const s of jobs){
   let group=groups.find(g=>g.addr.toLowerCase()===s.addr.toLowerCase());
   if(!group){group={addr:s.addr,jobs:[]};groups.push(group)}
   group.jobs.push(s);s.building=groups.indexOf(group)+1
  }
  const points=[];
  depot.disabled=true;
  for(const addr of [origin,...groups.map(g=>g.addr)]){msg.textContent='正在定位 '+addr;points.push(await locate(addr))}
  msg.textContent='正在比較道路距離…';
  const {distances:m}=await json('https://router.project-osrm.org/table/v1/driving/'+points.map(p=>p.join(',')).join(';')+'?annotations=distance');
  if(m?.length!==points.length||!m.every(r=>r.length===points.length&&r.every(Number.isFinite)))throw Error('未能取得完整道路距離，請稍後再試');
  const original=jobs.map(s=>s.building),before=distance(original,m),order=shortest(m),after=distance(order,m);
  const sorted=after<before?order.flatMap(i=>groups[i-1].jobs):jobs;
  const km=d=>(d/1000).toFixed(1)+' km';
  msg.textContent='Amazon 原次序　'+km(before)+'\n'+jobs.map(s=>'#'+s.id).join(' → ')+'\n\n建議次序　'+km(Math.min(before,after))+'\n'+sorted.map(s=>'#'+s.id).join(' → ')+'\n\n預計少行 '+km(Math.max(0,before-after));
  showMaps(sorted.map(s=>({s})),groups,points)
 }catch(e){msg.textContent=e.message}finally{depot.disabled=false;for(const id of ['go','pics','apply','stops'])el(id).disabled=false}
};
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
