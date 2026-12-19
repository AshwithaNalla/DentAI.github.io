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
    meta.textContent=(patient.study||'No group')+'  ·  '+patient.count+'/10 X-rays';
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
    $('list').append(button);
  }
  if(!matches.length)$('list').textContent='No matching patients';
}
async function profile(edit){
  if(!await persist())return;
  editing=edit;
  $('registry').close();
  const f=$('profileForm');
  $('profileTitle').textContent=edit?'Edit patient':'New patient';
  f.reset();
  f.querySelector('[role=alert]').textContent='';
  if(edit){
    f.elements.code.value=state.code;
    f.elements.name.value=state.patient;
    f.elements.study.value=state.study;
  }
  $('profile').showModal();
}
async function openUpload(number){
  if(!state||!await persist())return;
  const f=$('uploadForm');
  f.reset();
  $('owner').textContent=state.code+' · '+state.patient;
  f.elements.number.options[0].disabled=state.first.length===5;
  f.elements.number.options[1].disabled=state.second.length===5;
  f.elements.number.value=number;
  f.elements.number.onchange=()=>{
    const rows=f.elements.number.value==='1'?state.first:state.second;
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
  $('import').onclick=()=>openUpload(state.first.length<5?1:2);
  labels.forEach((label,i)=>$('uploadForm').elements.visit.add(new Option(label,i)));
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  submitForm($('profileForm'),async data=>{
    const record=Object.fromEntries(data);
    if(editing)record.version=state.version;
    const result=await api(editing?'/'+state.id:'',jsonRequest(editing?'PUT':'POST',record));
    await openRecord(result.id);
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
