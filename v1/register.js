let directory=[],editing=false,unsaved=false,saving=false;
const jsonRequest=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
function dirty(){
  if(state?.sample)return;
  unsaved=true;
  $('saveReview').textContent='Save readings';
  $('saveReview').disabled=false;
}
async function persist(){
  if(!unsaved)return true;
  if(saving)return false;
  saving=true;
  const current=state;
  const payload={version:state.version,marks:Object.fromEntries(marks),references:Object.fromEntries(references)};
  const snapshot=JSON.stringify(payload);
  try{
    const result=await api('/'+state.id+'/review',jsonRequest('PUT',payload));
    if(current!==state)return false;
    current.version=result.version;
    if(snapshot!==JSON.stringify({version:payload.version,marks:Object.fromEntries(marks),references:Object.fromEntries(references)}))return false;
    unsaved=false;
    $('saveReview').disabled=true;
    $('saveReview').textContent='Saved';
    status('Readings saved locally for '+state.code+' · '+state.patient);
    return true;
  }catch(err){status(err.message,true);return false;}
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
  marks.clear();references.clear();
}
async function openRecord(id){
  const next=await api('/'+id);
  displayRecord(next);
}
function displayRecord(next){
  clearPanels();
  state=next;
  $('welcome').hidden=true;
  document.querySelector('main').hidden=false;
  $('printPair').disabled=!all().length;
  $("toggle").disabled=false;
  for(const [key,v] of Object.entries(next.review.marks||{}))marks.set(key,v);
  for(const [key,v] of Object.entries(next.review.references||{}))references.set(key,v);
  $('saveReview').disabled=true;
  $('saveReview').textContent='Saved';
  draw();
}
function showList(){
  const query=$('search').value.trim().toLowerCase();
  const matches=directory.filter(p=>[p.name,p.code,p.study].some(x=>x.toLowerCase().includes(query)));
  $('list').replaceChildren();
  for(const patient of matches){
    const button=document.createElement('button');
    const title=document.createElement('strong'),meta=document.createElement('span');
    title.textContent=patient.code+'  ·  '+patient.name;
    meta.textContent=(patient.study||'No group')+'  ·  '+patient.count+' X-rays';
    button.append(title,meta);
    if(patient.id===state?.id)button.className='active';
    button.onclick=async()=>{
      try{
        $('registry').inert=true;
        await openRecord(patient.id);
        $('registry').close();
      }catch(err){alert(err.message);}
      finally{$('registry').inert=false;}
    };
    const row=document.createElement('div'),details=document.createElement('button');
    row.className='patientRow';
    button.classList.add('openPatient');
    button.setAttribute('aria-label','Open X-rays for '+patient.code);
    details.className='viewDetails';
    details.textContent='View details';
    details.setAttribute('aria-label','View details for '+patient.code);
    details.onclick=async()=>{
      try{
        $('registry').inert=true;
        const record=await api('/'+patient.id);
        if($('registry').open)showDetails(record);
      }catch(err){alert(err.message);}
      finally{$('registry').inert=false;}
    };
    row.append(button,details);
    $('list').append(row);
  }
  if(!matches.length)$('list').textContent='No matching patients';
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
  const time=typeof record.updated==='number'?record.updated:record.updated.replace(' ','T')+'Z';
  fact('Last updated',new Date(time).toLocaleString());
  for(const [i,rows] of setsOf(record).entries()){
    const items=rows.map(r=>{
      const mark=record.review.marks?.[r.hash];
      const tooth=mark?.tooth??r.site,length=mark?.length??r.length;
      return (labels[r.stage]||'Visit')+' · '+(tooth?'Tooth '+tooth:'No site')+(length?' · '+length+' mm':'');
    });
    const confirmed=rows.filter(r=>record.review.marks?.[r.hash]?.verified).length;
    fact('Set '+(i+1),[rows.length+'/5 X-rays · '+confirmed+' confirmed',...items].join('\n'));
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
async function profile(edit,target=state){
  if(!await persist())return;
  editing=edit?target:null;
  if(!$('patientDetails').open)$('registry').close();
  const f=$('profileForm');
  $('profileTitle').textContent=edit?'Edit patient':'New patient';
  f.reset();
  f.querySelector('[role=alert]').textContent='';
  if(edit){
    f.elements.code.value=target.code;
    f.elements.name.value=target.patient;
    f.elements.study.value=target.study;
  }
  $('profile').showModal();
}
async function openUpload(number){
  if(!state||state.sample||!await persist())return;
  const f=$('uploadForm');
  f.reset();
  $('owner').textContent=state.code+' · '+state.patient;
  const sets=setsOf(state);
  f.elements.number.replaceChildren(...[...sets,[]].map((rows,i)=>{
    const opt=new Option('Set '+(i+1)+(i===sets.length?' (new)':''),i+1);
    opt.disabled=rows.length>=5;
    return opt;
  }));
  f.elements.number.value=number;
  f.elements.number.onchange=()=>{
    const rows=sets[Number(f.elements.number.value)-1]||[];
    f.elements.tooth.value=rows[0]?.site||'';
    f.elements.length.value=rows[0]?.length||'';
    f.elements.visit.value='-1';
    for(const opt of f.elements.visit.options)opt.disabled=rows.some(r=>r.slot===Number(opt.value));
  };
  f.elements.number.onchange();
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
    msg.textContent=form.id==='uploadForm'?'Running YOLOv8 and stability checks locally…':'Saving…';
    try{await action(data);dialog.close();}
    catch(err){msg.textContent=err.message;}
    finally{form.inert=false;dialog.oncancel=null;}
  };
}
async function startRegister(){
  $('begin').onclick=()=>profile(false);
  $('sample').onclick=$('demo').onclick=demo;
  $('csv').onclick=csvExport;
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
      showList();$('registry').showModal();
    }catch(err){status(err.message,true);}
  };
  $('search').oninput=showList;
  $('newCase').onclick=$('addCase').onclick=()=>profile(false);
  $('editProfile').onclick=()=>profile(true);
  $('moreSets').onclick=()=>openUpload(setsOf(state).length+1);
  $('import').onclick=()=>openUpload(setsOf(state).findIndex(rows=>rows.length<5)+1||setsOf(state).length+1);
  labels.forEach((label,i)=>$('uploadForm').elements.visit.add(new Option(label,i)));
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  submitForm($('profileForm'),async data=>{
    const record=Object.fromEntries(data);
    if(editing)record.version=editing.version;
    const result=await api(editing?'/'+editing.id:'',jsonRequest(editing?'PUT':'POST',record));
    if($('patientDetails').open){
      const updated=await api('/'+result.id);
      if(state?.id===updated.id)displayRecord(updated);
      directory=await api('');
      showList();
      showDetails(updated);
    }else await openRecord(result.id);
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
