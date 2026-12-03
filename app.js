const el=id=>document.getElementById(id);
const fields=['origin','start','service','stops','opening','closing'];
const storageKey=id=>(id==='origin'?'flex22-':'flex2-')+id;
const pickup=new URLSearchParams(location.hash.slice(1)).get('pickup');
if(pickup){
  localStorage.setItem('flex-pickup',pickup);
  localStorage.setItem(storageKey('origin'),pickup);
  history.replaceState(null,'',location.pathname+location.search);
}
el('depot').hidden=!localStorage.getItem('flex-pickup');
el('depot').onclick=()=>{el('origin').value=localStorage.getItem('flex-pickup');el('origin').dispatchEvent(new Event('input'))};
function reset(){el('result').replaceChildren();el('msg').textContent='等待重新計算'}
for(const id of fields){const saved=localStorage.getItem(storageKey(id));if(saved!==null)el(id).value=saved;el(id).oninput=()=>{localStorage.setItem(storageKey(id),el(id).value);reset()}}
function minutes(value,label){
  const match=value.normalize('NFKC').trim().match(/^(\d{1,2})\s*:\s*([0-5]\d)$/);
  if(!match||Number(match[1])>23)throw Error(label+'：請填有效時間，例如 9:00 或 15:00。');
  return Number(match[1])*60+Number(match[2]);
}
function clock(t){t=Math.ceil(t);return (t>=1440?'翌日 ':'')+String(Math.floor(t/60)%24).padStart(2,'0')+':'+String(t%60).padStart(2,'0')}
async function json(url){const response=await fetch(url,{signal:AbortSignal.timeout(25000)});if(!response.ok)throw Error('地圖服務未能連線，請重試');return response.json()}
async function locate(a){const pair=a.split(',').map(Number);if(pair.length===2&&pair.every(Number.isFinite)&&Math.abs(pair[0])<=90&&Math.abs(pair[1])<=180)return pair.reverse();
const query=new URLSearchParams({SingleLine:/\bCalgary\b/i.test(a)?a:a+', Calgary, Alberta, Canada',f:'json',outFields:'Addr_type',sourceCountry:'CAN',maxLocations:'1'});
const data=await json('https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?'+query);
const hit=data.candidates?.[0];if(!hit||hit.score<95||!['PointAddress','StreetAddress','Subaddress'].includes(hit.attributes.Addr_type)||!hit.address.toLowerCase().includes('calgary'))throw Error('請核對地址或改填座標：'+a);return [hit.location.x,hit.location.y]}
function simulate(order,groups,m,start,service){let t=start,last=0,km=0,late=0,delay=0;const rows=[];for(const i of order){t+=m.durations[last][i]/60;km+=m.distances[last][i]/1000;for(const s of groups[i-1].jobs){t=Math.max(t,s.from)+service;const over=Math.max(0,t-s.to);late+=Number(over>0);delay+=over;rows.push({s,t,over})}last=i}return {order:[...order],rows,km,late,delay,t}}
function solve(groups,m,start,service){const a=groups.map((_,i)=>i+1);let best;function consider(order){const v=simulate(order,groups,m,start,service);if(!best||v.late<best.late||v.late===best.late&&(v.delay<best.delay||v.delay===best.delay&&(el('objective').value==='time'?(v.t<best.t||v.t===best.t&&v.km<best.km):(v.km<best.km||v.km===best.km&&v.t<best.t))))best=v}
consider(a);if(a.length<=9){function visit(k){if(k===a.length){consider(a);return}for(let j=k;j<a.length;j++){[a[k],a[j]]=[a[j],a[k]];visit(k+1);[a[k],a[j]]=[a[j],a[k]]}}visit(0)}else{consider([...a].sort((i,j)=>groups[i-1].jobs[0].to-groups[j-1].jobs[0].to));for(let pass=0;pass<6;pass++){const base=best.order;for(let i=0;i<a.length;i++)for(let j=0;j<a.length;j++){const copy=[...base];copy.splice(j,0,...copy.splice(i,1));consider(copy)}if(base===best.order)break}}return best}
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
el('go').onclick=async()=>{reset();const button=el('go');button.disabled=true;fields.forEach(id=>el(id).disabled=true);try{const groups=[],ids=new Set(),start=minutes(el('start').value,'出發時間'),service=Number(el('service').value);if(!el('origin').value.trim())throw Error('請輸入取貨站或出發位置');if(service<1||service>120)throw Error('每站請填 1 至 120 分鐘');const lines=el('stops').value.trim().split(/\n/).filter(x=>x.trim());if(!lines.length||lines.length>60)throw Error('請輸入 1 至 60 個 stops');
for(const line of lines){const parts=line.split('|').map(x=>x.trim());const [id,addr,unit,f,d]=parts;if(parts.length!==5||!/^([1-9]\d*)$/.test(id)||!addr||ids.has(id))throw Error('請核對欄位及重複站號：'+line);ids.add(id);const from=minutes(f||el('opening').value,'第 '+id+' 站'+(f?'開始時間':'使用嘅預設開始時間')),to=minutes(d||el('closing').value,'第 '+id+' 站'+(d?'截止時間':'使用嘅預設截止時間'));if(from>to)throw Error('截止時間早於開始時間：'+id);let g=groups.find(x=>x.addr.toLowerCase()===addr.toLowerCase());if(!g){g={addr,jobs:[]};groups.push(g)}g.jobs.push({id,addr,unit,from,to,line})}
let points=[];for(const addr of [el('origin').value,...groups.map(x=>x.addr)]){el('msg').textContent='正在定位 '+addr;points.push(await locate(addr))}
groups.forEach(g=>g.jobs.sort((a,b)=>a.to-b.to));el('msg').textContent='比較道路距離及派件限時…';const m=await json('https://router.project-osrm.org/table/v1/driving/'+points.map(x=>x.join(',')).join(';')+'?annotations=duration,distance');if(![m.durations,m.distances].every(matrix=>matrix?.length===points.length&&matrix.every(row=>row.length===points.length&&row.every(Number.isFinite))))throw Error('未能取得完整道路距離，請核對座標或稍後再試');
const jobs=groups.flatMap((g,i)=>g.jobs.map(s=>({s,i:i+1}))).sort((a,b)=>Number(a.s.id)-Number(b.s.id));
const originalGroups=jobs.map(({s})=>({jobs:[s]}));
const remap=[0,...jobs.map(j=>j.i)];
const originalMatrix=Object.fromEntries(['durations','distances'].map(k=>[k,remap.map(i=>remap.map(j=>m[k][i][j]))]));
const baseline=simulate(jobs.map((_,i)=>i+1),originalGroups,originalMatrix,start,service);
let v=solve(groups,m,start,service);
const rank=x=>[x.late,x.delay,...(el('objective').value==='time'?[x.t,x.km]:[x.km,x.t])];
const originalRank=rank(baseline),candidateRank=rank(v);
const diff=originalRank.findIndex((n,i)=>n!==candidateRank[i]);
if(diff<0||originalRank[diff]<candidateRank[diff])v=baseline;
const summary=(name,r)=>name+'：'+r.km.toFixed(1)+' km · '+Math.round(r.t-start)+' 分鐘 · '+clock(r.t)+' 完成 · '+r.late+' 站逾時';
const dt=Math.round(baseline.t-v.t),dk=baseline.km-v.km;
el('msg').textContent=[summary('Flex 原次序',baseline),summary('建議次序',v),'預計'+(dt>=0?'節省':'增加')+' '+Math.abs(dt)+' 分鐘，'+(dk>=0?'少行':'多行')+' '+Math.abs(dk).toFixed(1)+' km','原站序　'+jobs.map(j=>j.s.id).join(' → '),'建議站序　'+v.rows.map(r=>r.s.id).join(' → ')].join('\n');
showMaps(v.rows,groups,points);
for(const {s,t,over} of v.rows){const row=document.createElement('article'),title=document.createElement('strong'),p=document.createElement('p'),link=document.createElement('a'),done=document.createElement('button');title.textContent='Flex #'+s.id+'　'+clock(t)+' 送完'+(over?'　逾時 '+Math.ceil(over)+' 分鐘':'');p.textContent=s.addr+(s.unit?'　單位 '+s.unit:'');link.textContent='開啟導航 ↗　';link.href='https://www.google.com/maps/dir/?api=1&travelmode=driving&destination='+encodeURIComponent(points[groups.findIndex(g=>g.jobs.includes(s))+1].slice().reverse().join(','));link.target='_blank';done.textContent='已送達';done.onclick=()=>{el('stops').value=lines.filter(x=>x!==s.line).join('\n');el('origin').value=s.addr;const now=new Date();el('start').value=clock(now.getHours()*60+now.getMinutes());fields.forEach(id=>localStorage.setItem(storageKey(id),el(id).value));reset();el('msg').textContent=el('stops').value?'已更新起點及時間，請重新計算餘下站點。':'全部完成'};row.append(title,p,link,done);el('result').append(row)}
}catch(e){el('msg').textContent=e.message}finally{button.disabled=false;fields.forEach(id=>el(id).disabled=false)}};
if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('sw.js');

el('objective').onchange=reset;

el('gps').onclick=()=>{if(!navigator.geolocation){el('gpsmsg').textContent='請手動輸入起點';return}
navigator.geolocation.getCurrentPosition(({coords})=>{el('origin').value=coords.latitude+','+coords.longitude;el('origin').dispatchEvent(new Event('input'));el('gpsmsg').textContent='已設定目前位置'},()=>el('gpsmsg').textContent='未能定位，請手動輸入起點',{enableHighAccuracy:true,timeout:15000})};
