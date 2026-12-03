function extract(text){
 const entries=[];
 for(const chunk of text.split(/^.*?(?:Scheduled|Delivered at)\b/gim).slice(1)){
  const lines=chunk.split(/\r?\n/);
  const window=lines.shift().match(/(\d{1,2}:\d\d)\s*[-–—]\s*(\d{1,2}:\d\d)/);
  const end=lines.findIndex(s=>/^\s*CALGARY\b/i.test(s));
  if(end<0)continue;
  const body=lines.slice(0,end).map(s=>s.trim()).filter(Boolean);
  const i=body.findIndex(s=>/^(?:unit\s+\w+\s+)?\d+[ -].*[a-z]/i.test(s)&&!/buzz/i.test(s));
  if(i<0)continue;
  let addr=body[i],unit='';
  addr=addr.replace(/^Unit\s+(\w+)\s+/i,(_,s)=>(unit=s,'')).replace(/^(\w+)-(\d+\s)/,(_,s,n)=>(unit=s,n)).replace(/,?\s+(?:Apt|Suite|Unit)\s+(\w+)$/i,(_,s)=>(unit=s,''));
  const tail=body[i+1]?.match(/^(?:(?:Unit|Suite|Apt)\s+)?(\d+[A-Z-]*)$/i);
  if(tail)unit=tail[1];
  entries.push([addr,unit,...(window?window.slice(1).map(s=>s.padStart(5,'0')):['',''])])
 }
 return entries
}
const signature=r=>r.slice(0,2).join('|').toLowerCase().replace(/[^a-z0-9]/g,'');
async function importImages(){
 const files=[...el('pics').files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
 if(!files.length)return;
 const pages=el('pages');pages.replaceChildren();el('apply').hidden=true;
 let worker,previous=[],next=1;
 try{
 if(!window.Tesseract){await new Promise((ok,fail)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';s.onload=ok;s.onerror=fail;document.head.append(s)})}
 worker=await Tesseract.createWorker('eng');await worker.setParameters({tessedit_pageseg_mode:'6'});
 for(const file of files){
 el('ocrstatus').textContent='正在讀取 '+file.name;
 const url=URL.createObjectURL(file),img=new Image();img.src=url;
 let text;try{await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;c.getContext('2d').drawImage(img,0,0);text=(await worker.recognize(c)).data.text}finally{URL.revokeObjectURL(url)}
 const rows=extract(text),label=document.createElement('label'),first=document.createElement('input'),details=document.createElement('p');
 let index=rows.length?previous.findIndex(r=>signature(r)===signature(rows[0])):-1;
 first.type='number';first.min='1';first.value=index>=0?previous[index].id:next;label.textContent=file.name+' · 首個辨認到嘅站號（請對照截圖）';label.append(first);details.textContent=rows.map(r=>r[0]+(r[1]?' #'+r[1]:'')).join(' ／ ')||'未辨認到完整地址，請手動補回。';pages.append(label,details);label.rowsData=rows;
 rows.forEach((r,j)=>{r.id=Number(first.value)+j;previous.push(r)});next=Math.max(next,Number(first.value)+rows.length)
 }
 el('apply').hidden=false;el('ocrstatus').textContent='請逐張確認首站及地址。被截斷嘅項目可能要補回。'
 }catch(e){el('ocrstatus').textContent='圖片辨認失敗，請檢查網絡或改貼清單。'}finally{if(worker)await worker.terminate()}
}
el('pics').onchange=async()=>{el('pics').disabled=true;try{await importImages()}finally{el('pics').disabled=false}};
el('apply').onclick=()=>{try{const stops=new Map();for(const label of el('pages').querySelectorAll('label')){const first=Number(label.querySelector('input').value);if(!Number.isInteger(first)||first<1)throw Error('請核對首站號');label.rowsData.forEach((row,i)=>{const key=first+i;if(stops.has(key)&&signature(stops.get(key))!==signature(row))throw Error('站號 #'+key+' 地址有衝突，請更正首站號。');stops.set(key,row)})}
 if(!stops.size)throw Error('請手動加入地址');el('stops').value=[...stops].sort((a,b)=>a[0]-b[0]).map(([id,r])=>[id,...r].join('|')).join('\n');el('stops').dispatchEvent(new Event('input'));el('ocrstatus').textContent='已匯入 '+stops.size+' 站。請對照 Flex 總數、站號及限時，補回空白時間。';}catch(e){el('ocrstatus').textContent=e.message}};
el('window').onclick=()=>{el('stops').value=el('stops').value.split('\n').map(line=>{const p=line.split('|');if(p.length===5){p[3]||=el('opening').value;p[4]||=el('closing').value}return p.join('|')}).join('\n');el('stops').dispatchEvent(new Event('input'))}
