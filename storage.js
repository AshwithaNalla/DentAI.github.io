// Browser-local register. Write inside a version-checked IndexedDB transaction.
let database;
function openDatabase(){
  return database ||= new Promise((resolve,reject)=>{
    const req=indexedDB.open('DentAI-local-research-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('patients',{keyPath:'id',autoIncrement:true}).createIndex('key','key',{unique:true});
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
async function runStore(write,work){
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('patients',write?'readwrite':'readonly');
    let result,reason;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(reason||Error(tx.error?.name==='ConstraintError'?'Patient code already exists.':'Browser storage failed. Check free space and site permissions.'));
    work(tx.objectStore('patients'),data=>{result=data},error=>{reason=error;tx.abort()});
  });
}
const readOne=id=>runStore(false,(s,done)=>{s.get(id).onsuccess=e=>done(e.target.result)});
const listRecords=()=>runStore(false,(store,done)=>{
  const rows=[];
  store.openCursor().onsuccess=({target:{result:c}})=>{
    if(!c)return done(rows.sort((a,b)=>b.updated-a.updated));
    const {patient:name,code,id,study,age,sex,implant,updated,review}=c.value;
    const scans=setsOf(c.value).flat();
    const verified=scans.filter(r=>review?.marks?.[r.hash]?.verified).length;
    rows.push({name,code,id,study,age,sex,implant,updated,count:scans.length,verified});c.continue();
  };
});
async function api(url,options={}){
  const [,num,action]=url.split('/'),id=Number(num);
  if(!options.method)return url?readOne(id):listRecords();
  const data=action==='scans'?Object.fromEntries(options.body):JSON.parse(options.body);
  let rows;
  if(action==='scans')rows=await processFiles(options.body.getAll('files'),data);
  if(!action&&options.method!=='DELETE'){
    if(!/^[a-z0-9][a-z0-9_.-]{0,31}$/i.test(data.code)||!data.name.trim())throw Error('Choose a code and an alias.');
    if(data.age&&!(Number(data.age)>=1&&Number(data.age)<=120))throw Error('Enter an age between 1 and 120 years.');
  }
  return runStore(true,(store,done,fail)=>{
    const details={age:String(data.age||'').trim(),sex:data.sex||'',implant:String(data.implant||'').trim(),notes:String(data.notes||'').trim()};
    if(!id){
      const record={key:data.code.toLowerCase(),code:data.code,patient:data.name.trim(),study:data.study,...details,version:0,updated:Date.now(),first:[],second:[],review:{}};
      store.add(record).onsuccess=e=>done({id:e.target.result});return;
    }
    store.get(id).onsuccess=e=>{
      const p=e.target.result;
      if(!p||p.version!==Number(data.version))return fail(Error('Patient changed in another tab. Reopen the patient.'));
      if(options.method==='DELETE'){store.delete(id);return done(true);}
      if(action==='review'){
        // A draft revision must never replace the last confirmed reading in reports.
        const drafts={};
        for(const [hash,reading] of Object.entries(data.marks)){
          const previous=p.review?.marks?.[hash];
          if(previous?.verified&&!reading.verified){
            drafts[hash]=reading;
            data.marks[hash]=previous;
          }
        }
        p.review={...p.review,marks:data.marks,drafts,references:data.references,referenceHistory:data.referenceHistory,referenceMetadata:data.referenceMetadata,splits:data.splits};
      }
      else if(action==='reference'){
        const {key,entry}=data;
        const scan=postoperative(setsOf(p).flat()).find(r=>r.hash+'/'+(p.review.marks?.[r.hash]?.tooth||r.site)===key);
        if(!scan||!entry.examiner||!entry.session||!entry.tool||![entry.mesial,entry.distal].every(Number.isFinite))return fail(Error('Invalid reference or scan.'));
        const history=p.review.referenceHistory??={};
        const entries=history[key]??=[];
        if(entries.some(r=>r.examiner===entry.examiner&&r.session===entry.session))return fail(Error('Examiner and session already recorded.'));
        entries.push(entry);
      }
      else if(action==='scans'){
        const num=Number(data.number);
        if(num===setsOf(p).length+1)(p.extra??=[]).push([]);
        const set=setsOf(p)[num-1];
        if(!set)return fail(Error('Invalid set number.'));
        if(visitCount(set)+rows.length>5||set.some(a=>rows.some(r=>a.slot===r.slot)))return fail(Error('Set full or visit already filled.'));
        const seen=new Set(setsOf(p).flat().map(x=>x.hash));
        for(const row of rows){
          if(seen.has(row.hash))return fail(Error('Duplicate X-ray. No changes saved.'));
          seen.add(row.hash);set.push(row);
        }
        set.sort((a,b)=>a.slot-b.slot);
      }else Object.assign(p,{key:data.code.toLowerCase(),code:data.code,patient:data.name.trim(),study:data.study,...details});
      p.version++;p.updated=Date.now();store.put(p);done({id,version:p.version});
    };
  });
}
async function csvExport(){
  const lines=[['Patient code','Group','Set','Visit','Tooth','Length mm','Mesial mm','Distal mm','Mean mm']];
  for(const meta of await listRecords()){
    const p=await readOne(meta.id);
    for(const [j,set] of setsOf(p).entries())for(const r of set){
      // Older builds stored sample images as patient records.
      if(['89e80eba89a5d017325d051abdd1a357ccec4c3e4793b19e286ee089c465e146',
          '640bb608614f54c495c4d227e4ac768600c9742ba46762936d8710dc376daf84'].includes(r.hash))continue;
      const m=p.review.marks?.[r.hash];
      if(!m?.verified)continue;
      const v=measure(m);if(!v)continue;
      lines.push([p.code,p.study,j+1,labels[r.stage],m.tooth,Number(m.length),v.mesial.toFixed(2),v.distal.toFixed(2),v.mean.toFixed(2)]);
    }
  }
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([lines.map(r=>r.join(',')).join('\r\n')],{type:'text/csv'}));
  a.download='confirmed-readings.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
let sampleRows;
async function demo(){
  if(!await persist())return;
  const msg=state?$('status'):$('welcomeMsg');
  const lock=[document.querySelector('header'),document.querySelector('main'),$('welcome')];
  lock.forEach(el=>el.inert=true);
  msg.textContent='Loading the model and analyzing two synthetic X-rays…';
  try{
    if(!sampleRows){
      const files=await Promise.all(['imdt','three months'].map(async(name,j)=>{
        const response=await fetch('example'+j+'.png');
        if(!response.ok)throw Error('Could not load sample X-rays. Please try again.');
        return new File([await response.blob()],name+'.png',{type:'image/png'});
      }));
      sampleRows=await processFiles(files,{visit:'-1',tooth:'35',length:'10',stability:'yes',detector:'bundled'});
    }
    displayRecord({sample:true,patient:'Synthetic example',first:sampleRows,second:[],review:{}});
  }catch(err){msg.textContent=err.message;}
  finally{lock.forEach(el=>el.inert=false);}
}

async function readIndex(file){
  if(!file||file.size>8000000)throw Error('Select a folder with patients.xlsx at its root (up to 8 MB).');
  let size=0;
  const parts=fflate.unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:item=>{
    if(!['xl/sharedStrings.xml','xl/worksheets/sheet1.xml'].includes(item.name))return false;
    size+=item.originalSize;
    if(size>16000000)throw Error('Workbook too large.');
    return true;
  }});
  function xml(path){
    const raw=fflate.strFromU8(parts[path]);
    if(/<!DOCTYPE/i.test(raw))throw Error('Unsupported workbook XML.');
    const doc=new DOMParser().parseFromString(raw,'application/xml');
    if(doc.querySelector('parsererror'))throw Error('Invalid workbook XML.');
    return doc;
  }
  const shared=parts['xl/sharedStrings.xml']?Array.from(xml('xl/sharedStrings.xml').querySelectorAll('si'),n=>n.textContent):[];
  const rows=Array.from(xml('xl/worksheets/sheet1.xml').querySelectorAll('row'),row=>{
    const cells={};
    for(const cell of row.querySelectorAll('c')){
      const col=cell.getAttribute('r').replace(/[0-9]/g,'');
      const v=cell.querySelector('v')?.textContent??cell.querySelector('is')?.textContent??'';
      cells[col]=(cell.getAttribute('t')==='s'?shared[Number(v)]:v)?.trim()||'';
    }
    return cells;
  });
  const header=rows.shift();
  if(!header||!Object.values(header).includes('Index_No'))throw Error('Expected Index_No on the first sheet.');
  return rows.filter(r=>Object.values(r).some(Boolean)).map(r=>Object.fromEntries(Object.entries(header).map(([k,v])=>[v,r[k]||''])));
}
const folderPicker=document.getElementById('folderFiles');
document.getElementById('folderImport').onclick=()=>folderPicker.click();
folderPicker.onchange=async()=>{
  const files=new Map(Array.from(folderPicker.files,f=>[f.webkitRelativePath.split('/').slice(1).join('/'),f]));
  folderPicker.value='';
  const dialog=$('registry'),msg=$('folderStatus');
  dialog.inert=true;
  dialog.oncancel=e=>e.preventDefault();
  try{
    const index=await readIndex(files.get('patients.xlsx'));
    const visits=[null,'Immediate_Postoperative','1_Week_Postoperative','1_Month_Postoperative','3_Months_Postoperative','6_Months_Postoperative'];
    const pending=[],used=new Set();
    for(const row of index){
      let code=row.Index_No;
      if(/^\d+$/.test(code))code=code.padStart(3,'0');
      if(!/^[a-z0-9][a-z0-9_.-]{0,31}$/i.test(code))throw Error('Invalid Index_No.');
      if(directory.some(p=>p.code.toLowerCase()===code.toLowerCase()))continue;
      const tooth=row.Tooth_Position,length=row.Implant_Length_mm;
      if(!/^[1-4][1-8]$/.test(tooth)||!(Number(length)>0&&Number(length)<=50))throw Error('Check tooth and length for '+code);
      const first=[];
      for(const [slot,key] of visits.entries()){
        if(!key||!row[key])continue;
        const file=files.get(row.Folder_Name+'/'+row[key]);
        if(!file||!/[.](pdf|png|jpg|jpeg|bmp)$/i.test(file.name))throw Error('Missing or unsupported '+key+' for '+code);
        msg.textContent='Processing '+code+' · '+labels[slot]+'…';
        const [scan]=await processFiles([file],{tooth,length,visit:String(slot)});
        if(used.has(scan.hash))throw Error('Duplicate X-ray at '+code+' '+key);
        used.add(scan.hash);
        scan.name=code+'-'+slot+'.png';
        first.push(scan);
      }
      if(!first.length&&row.Preoperative)continue;
      if(!first.length||first.length>5)throw Error('Expected one to five visits for '+code);
      pending.push({code,key:code.toLowerCase(),patient:'Patient '+code,study:'',version:0,updated:Date.now(),first,second:[],review:{}});
    }
    await runStore(true,(store,done)=>{for(const p of pending)store.add(p);done(true);});
    directory=await api('');
    $('search').value='';
    showList();
    msg.textContent='Imported '+pending.length+' patients. Skipped '+(index.length-pending.length)+' existing codes or preoperative-only rows.';
  }catch(err){msg.textContent=err.message;}
  finally{dialog.inert=false;dialog.oncancel=null;}
};
