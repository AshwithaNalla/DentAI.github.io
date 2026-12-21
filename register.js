let directory=[],editing=false,unsaved=false,saving=false;
const jsonRequest=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
let saveTimer,activeSave;
function dirty(){
  if(!state||state.sample)return;
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>persist(),1200);
  $('saveState').textContent='Unsaved changes';
  unsaved=true;
  $('saveReview').textContent='Save readings';
  $('saveReview').disabled=false;
}
async function persist(){
  clearTimeout(saveTimer);
  if(activeSave){
    if((await activeSave)===false)return false;
    return persist();
  }
  if(!unsaved)return true;
  activeSave=writeReview();
  try{return await activeSave;}finally{activeSave=null;}
}
async function writeReview(){
  $('saveState').textContent='Saving…';
  saving=true;
  const current=state;
  const payload={version:state.version,marks:Object.fromEntries(marks),references:Object.fromEntries(references),referenceHistory:Object.fromEntries(referenceHistory),referenceMetadata:Object.fromEntries(referenceMetadata),splits:Object.fromEntries(splits)};
  const snapshot=JSON.stringify(payload);
  try{
    const result=await api('/'+state.id+'/review',jsonRequest('PUT',payload));
    if(current!==state)return false;
    current.version=result.version;
    const committed=current.review.marks??={};
    for(const [hash,m] of Object.entries(JSON.parse(snapshot).marks)){
      if(m.verified||!committed[hash]?.verified)committed[hash]=m;
    }
    if(snapshot!==JSON.stringify({version:payload.version,marks:Object.fromEntries(marks),references:Object.fromEntries(references),referenceHistory:Object.fromEntries(referenceHistory),referenceMetadata:Object.fromEntries(referenceMetadata),splits:Object.fromEntries(splits)})){
      dirty();
      return null;
    }
    unsaved=false;
    $('saveReview').disabled=true;
    $('saveReview').textContent='Saved';
    $('saveState').textContent='Saved locally';
    if($('status').classList.contains('error'))status('Readings saved locally.');
    return true;
  }catch(err){
    $('saveState').textContent='Not saved';
    $('saveReview').textContent='Retry save';
    status(err.message,true);return false;
  }
  finally{saving=false;}
}
window.onbeforeunload=e=>{if(unsaved){e.preventDefault();e.returnValue=true;}};
function clearPanels(){
  for(const pane of panes){
    pane.observer.disconnect();
    pane.img.onload=null;
  }
  panes.length=0;
  $('panels').replaceChildren();
  $('difference').textContent='';
  $('large').removeAttribute('src');
  $('save').removeAttribute('href');
  $('filename').textContent='';
  marks.clear();references.clear();referenceHistory.clear();referenceMetadata.clear();splits.clear();
}
async function openRecord(id){
  const next=await api('/'+id);
  displayRecord(next);
}
function displayRecord(next){
  clearPanels();
  state=next;lastPending=null;
  clearTimeout(saveTimer);
  unsaved=false;
  $('saveState').textContent=state.sample?'Practice only · changes are temporary':'Saved locally';
  $('welcome').hidden=true;
  document.querySelector('main').hidden=false;
  $('printPair').disabled=!all().length;
  $("toggle").disabled=false;
  for(const [key,v] of Object.entries({...next.review.marks,...next.review.drafts}))marks.set(key,structuredClone(v));
  for(const [key,v] of Object.entries(next.review.references||{}))references.set(key,v);
  for(const [k,v] of Object.entries(next.review.referenceHistory||{}))referenceHistory.set(k,v);
  for(const [k,v] of Object.entries(next.review.referenceMetadata||{}))referenceMetadata.set(k,v);
  for(const [k,v] of Object.entries(next.review.splits||{}))splits.set(k,v);
  $('saveReview').disabled=true;
  $('saveReview').textContent='Saved';
  draw();
}
function updatedAt(value){
  const date=new Date(typeof value==='string'&&/^\d{4}-\d\d-\d\d /.test(value)?value.replace(' ','T')+'Z':value);
  return Number.isNaN(date.getTime())?'Unavailable':date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
}
async function patientAction(id,action){
  const dialog=$('registry');
  dialog.inert=true;
  try{
    const record=await api('/'+id);
    if(!dialog.open)return;
    if(!record)throw Error('Record unavailable. Reopen the register to refresh.');
    if(action==='details')return showDetails(record);
    if(action==='edit')return await profile(true,record);
    displayRecord(record);
    dialog.close();
    if(action==='add')await openUpload(nextSet());
  }catch(err){$('registerMessage').textContent=err.message;}
  finally{dialog.inert=false;}
}
function nextSet(){
  const sets=setsOf(state);
  return sets.findIndex(rows=>visitCount(rows)<5)+1||sets.length+1;
}
function showList(){
  const query=$('search').value.trim().toLowerCase();
  const matches=directory.filter(p=>[p.name,p.code,p.study||'Unassigned',p.implant].some(x=>String(x||'').toLowerCase().includes(query)));
  $('registerCount').textContent=(query?matches.length+' of ':'')+directory.length+(directory.length===1?' patient':' patients')+' · Most recently updated first';
  $('patientRows').replaceChildren();
  $('registerEmpty').hidden=!!matches.length;
  $('registerEmpty').textContent=directory.length?'No matches. Try another code, alias or group.':'No records in this browser yet. Add a patient or import a folder.';
  for(const patient of matches){
    const row=$('patientRows').insertRow();
    if(patient.id===state?.id)row.className='active';
    function cell(label,text,sub){
      const el=row.insertCell();
      el.dataset.label=label;
      el.textContent=text;
      if(sub!=null){
        const line=document.createElement('span');
        line.textContent=sub;el.append(line);
      }
      return el;
    }
    cell('Patient',patient.code,patient.name);
    cell('Study group',patient.study||'Unassigned');
    cell('X-rays',patient.count,patient.verified+' verified');
    cell('Last updated',updatedAt(patient.updated));
    const actions=document.createElement('div');
    cell('Actions','').append(actions);
    for(const [key,title] of [['open','Open X-rays'],['details','Details'],['edit','Edit'],['add','＋ Add X-rays']]){
      const button=document.createElement('button');
      button.textContent=title;
      button.setAttribute('aria-label',title+' for '+patient.code);
      button.onclick=()=>patientAction(patient.id,key);
      actions.append(button);
    }
  }
}
function showDetails(record){
  const facts=$('patientFacts');
  facts.replaceChildren();
  function fact(label,value){
    const key=document.createElement('dt'),text=document.createElement('dd');
    key.textContent=label;text.textContent=value;facts.append(key,text);
  }
  fact('Patient code',record.code);
  fact('Alias',record.patient);
  fact('Study group',record.study||'Unassigned');
  fact('Age',record.age?record.age+' years':'Unspecified');
  fact('Sex',record.sex||'Unspecified');
  fact('Implant system',record.implant||'Unspecified');
  fact('Clinical notes',record.notes||'—');
  fact('Last updated',updatedAt(record.updated));
  for(const [i,rows] of setsOf(record).entries()){
    const items=postoperative(rows).map(r=>{
      const mark=record.review.marks?.[r.hash];
      const tooth=mark?.tooth??r.site,length=mark?.length??r.length;
      return (labels[r.stage]||'Visit')+' · '+(tooth?'Tooth '+tooth:'No site')+(length?' · '+length+' mm':'');
    });
    const confirmed=postoperative(rows).filter(r=>record.review.marks?.[r.hash]?.verified).length;
    fact('Set '+(i+1),[visitCount(rows)+'/5 X-rays · '+confirmed+' confirmed',...items].join('\n'));
  }
  $('detailsEdit').onclick=()=>profile(true,record);
  $('detailsOpen').onclick=async()=>{
    try{
      $('patientDetails').inert=true;
      await openRecord(record.id);
      $('patientDetails').close();$('registry').close();
    }catch(err){alert(err.message);}
    finally{$('patientDetails').inert=false;}
  };
  if(!$('patientDetails').open)$('patientDetails').showModal();
}
function nextPatientCode(records=directory){
  const used=new Set(records.map(p=>String(p.code||'').toLowerCase()));
  let max=0,width=3;
  for(const p of records){
    const m=String(p.code||'').match(/(\d+)$/);
    if(m){max=Math.max(max,Number(m[1]));width=Math.max(width,m[1].length);}
  }
  let n=max+1,code;
  do{code=String(n++).padStart(width,'0');}while(used.has(code.toLowerCase()));
  return code;
}
async function profile(edit,target=state){
  if(!await persist())return;
  if(!edit)try{directory=await api('');}catch{}
  editing=edit?target:null;
  $('profileSave').textContent=edit?'Update patient':'Save patient';
  const f=$('profileForm');
  $('profileTitle').textContent=edit?'Edit patient':'New patient';
  f.reset();
  f.querySelector('[role=alert]').textContent='';
  let nameEdited=edit;
  $('autoCode').hidden=edit;
  if(edit){
    f.elements.code.value=target.code;
    f.elements.name.value=target.patient;
    f.elements.study.value=target.study||'';
    f.elements.age.value=target.age||'';
    f.elements.sex.value=target.sex||'';
    f.elements.implant.value=target.implant||'';
    f.elements.notes.value=target.notes||'';
    f.elements.code.oninput=f.elements.name.oninput=null;
  }else{
    const applyAuto=()=>{
      const code=nextPatientCode(directory);
      f.elements.code.value=code;
      if(!nameEdited)f.elements.name.value='Patient '+code;
    };
    applyAuto();
    $('autoCode').onclick=applyAuto;
    f.elements.code.oninput=()=>{
      if(!nameEdited){
        const c=f.elements.code.value.trim();
        f.elements.name.value=c?'Patient '+c:'';
      }
    };
    f.elements.name.oninput=()=>{nameEdited=true;};
  }
  $('profile').showModal();
}
async function openUpload(number,slot){
  if(!state||state.sample||!await persist())return;
  const f=$('uploadForm');
  f.reset();
  $('owner').textContent=state.code+' · '+state.patient;
  const sets=setsOf(state);
  f.elements.number.replaceChildren(...[...sets,[]].map((rows,i)=>{
    const opt=new Option('Set '+(i+1)+(i===sets.length?' (new)':''),i+1);
    opt.disabled=visitCount(rows)>=5;
    return opt;
  }));
  f.elements.number.value=number;
  f.elements.number.onchange=()=>{
    const rows=sets[Number(f.elements.number.value)-1]||[];
    const first=postoperative(rows)[0];
    f.elements.tooth.value=first?.site||'';
    f.elements.length.value=first?.length||'';
    f.elements.visit.value='-1';
    for(const opt of f.elements.visit.options)opt.disabled=rows.some(r=>r.slot===Number(opt.value));
  };
  f.elements.number.onchange();
  if(slot!==undefined)f.elements.visit.value=String(slot);
  f.querySelector('[role=alert]').textContent='';
  $('upload').showModal();
}
function submitForm(form,action){
  form.onsubmit=async e=>{
    e.preventDefault();
    const dialog=form.closest('dialog');
    const msg=form.querySelector('[role=alert]');
    const data=new FormData(form);
    dialog.oncancel=e=>e.preventDefault();
    form.inert=true;
    msg.textContent=form.id==='uploadForm'?'Running detector locally…':'Saving…';
    try{await action(data);dialog.close();}
    catch(err){msg.textContent=err.message;}
    finally{form.inert=false;dialog.oncancel=null;}
  };
}
async function startRegister(){
  const menu=$('navFold');
  function setMenuFolded(folded){
    document.body.classList.toggle('navFolded',folded);
    menu.setAttribute('aria-expanded',String(!folded));
    menu.title=folded?'Expand navigation':'Collapse navigation';
    menu.setAttribute('aria-label',menu.title);
  }
  setMenuFolded(matchMedia('(max-width:760px)').matches);
  menu.onclick=()=>setMenuFolded(!document.body.classList.contains('navFolded'));
  $('begin').onclick=()=>profile(false);
  $('sample').onclick=$('demo').onclick=demo;
  $('csv').onclick=csvExport;
  $('researchCsv').onclick=()=>exportResearch('csv').catch(e=>alert(e.message));
  $('xlsx').onclick=()=>exportResearch('xlsx').catch(e=>alert(e.message));
  $('validation').onclick=async()=>{if(await persist()){$('researchStats').replaceChildren();$('researchDialog').showModal();}};
  await initDetectorSettings();
  $('runStats').onclick=()=>showStatistics().catch(e=>alert(e.message));
  $('datasetExport').onclick=()=>exportDataset().catch(e=>alert(e.message));
  $('printPair').onclick=()=>window.print();
  $('removeCase').onclick=async()=>{
    if(!confirm('Permanently delete '+state.code+' and all its local X-rays and readings from this browser?'))return;
    try{await api('/'+state.id,{method:'DELETE',body:JSON.stringify({version:state.version})});unsaved=false;location.reload();}
    catch(err){status(err.message,true);}
  };
  $('saveReview').onclick=persist;
  $('editProfile').disabled=true;
  $('toggle').disabled=true;
  $('directory').onclick=async()=>{
    if(!await persist())return;
    try{
      directory=await api('');
      $('search').value='';
      $('registerMessage').textContent='';
      showList();$('registry').showModal();
    }catch(err){status(err.message,true);}
  };
  $('search').oninput=showList;
  $('newCase').onclick=$('addCase').onclick=()=>profile(false);
  $('editProfile').onclick=()=>profile(true);
  $('moreSets').onclick=()=>openUpload(setsOf(state).length+1);
  $('import').onclick=()=>openUpload(nextSet());
  labels.slice(1).forEach((label,i)=>$('uploadForm').elements.visit.add(new Option(label,i+1)));
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  submitForm($('profileForm'),async data=>{
    const record=Object.fromEntries(data);
    if(editing)record.version=editing.version;
    const result=await api(editing?'/'+editing.id:'',jsonRequest(editing?'PUT':'POST',record));
    if(editing&&$('registry').open){
      const updated=await api('/'+result.id);
      if(state?.id===updated.id)displayRecord(updated);
      directory=await api('');
      $('search').value='';
      showList();
      $('list').scrollTop=0;
      $('registerMessage').textContent='Updated patient '+updated.code;
      if($('patientDetails').open)showDetails(updated);
    }else{
      await openRecord(result.id);
      if($('registry').open)$('registry').close();
    }
  });
  submitForm($('uploadForm'),async data=>{
    data.append('version',state.version);
    await api('/'+state.id+'/scans',{method:'POST',body:data});
    await openRecord(state.id);
  });
  try{
    directory=await api('');
    if(directory.length)await openRecord(directory[0].id);
    else $('welcome').hidden=false;
  }catch(err){$('welcome').hidden=false;$('welcomeMsg').textContent=err.message;}
}

document.getElementById('howTo').onclick=()=>$('dataGuide').showModal();
