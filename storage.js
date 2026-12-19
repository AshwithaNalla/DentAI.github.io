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
    const {patient:name,code,id,study,updated,first,second}=c.value;
    rows.push({name,code,id,study,updated,count:first.length+second.length});c.continue();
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
  }
  return runStore(true,(store,done,fail)=>{
    if(!id){
      const record={key:data.code.toLowerCase(),code:data.code,patient:data.name.trim(),study:data.study,version:0,updated:Date.now(),first:[],second:[],review:{}};
      store.add(record).onsuccess=e=>done({id:e.target.result});return;
    }
    store.get(id).onsuccess=e=>{
      const p=e.target.result;
      if(!p||p.version!==Number(data.version))return fail(Error('Patient changed in another tab. Reopen the patient.'));
      if(options.method==='DELETE'){store.delete(id);return done(true);}
      if(action==='review')p.review={marks:data.marks,references:data.references};
      else if(action==='scans'){
        const set=Number(data.number)===1?p.first:p.second;
        if(set.length+rows.length>5||set.some(a=>rows.some(r=>a.slot===r.slot)))return fail(Error('Set full or visit already filled.'));
        const seen=new Set([...p.first,...p.second].map(x=>x.hash));
        for(const row of rows){
          if(seen.has(row.hash))return fail(Error('Duplicate X-ray. No changes saved.'));
          seen.add(row.hash);set.push(row);
        }
        set.sort((a,b)=>a.slot-b.slot);
      }else Object.assign(p,{key:data.code.toLowerCase(),code:data.code,patient:data.name.trim(),study:data.study});
      p.version++;p.updated=Date.now();store.put(p);done({id,version:p.version});
    };
  });
}
async function csvExport(){
  const lines=[['Patient code','Group','Set','Visit','Tooth','Length mm','Mesial mm','Distal mm','Mean mm']];
  for(const meta of await listRecords()){
    const p=await readOne(meta.id);
    for(const [j,set] of [p.first,p.second].entries())for(const r of set){
      const m=p.review.marks?.[r.hash];
      if(!m?.verified)continue;
      const v=measure(m);if(!v)continue;
      lines.push([p.code,p.study,j+1,labels[r.stage],m.tooth,Number(m.length),v.mesial.toFixed(3),v.distal.toFixed(3),v.mean.toFixed(3)]);
    }
  }
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([lines.map(r=>r.join(',')).join('\r\n')],{type:'text/csv'}));
  a.download='confirmed-readings.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
async function demo(){
  $('demo').disabled=$('begin').disabled=true;
  $('welcomeMsg').textContent='Loading the browser model and analyzing two synthetic images…';
  try{
    const files=[];
    for(const [j,name] of ['imdt','three months'].entries()){
      const b=await (await fetch('example'+j+'.png')).blob();
      files.push(new File([b],name+'.png',{type:'image/png'}));
    }
    const rows=await processFiles(files,{visit:'-1',tooth:'35',length:'10'});
    const code='DEMO-'+Date.now().toString().slice(-7);
    const id=await runStore(true,(s,done)=>{
      s.add({code,key:code.toLowerCase(),patient:'Synthetic example',study:'',version:0,updated:Date.now(),first:rows,second:[],review:{}}).onsuccess=e=>done(e.target.result);
    });
    await openRecord(id);
  }catch(err){$('welcomeMsg').textContent=err.message;}
  finally{$('demo').disabled=$('begin').disabled=false;}
}
