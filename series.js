const $ = id => document.getElementById(id);
const labels = ['Preoperative','Immediate post-op','1 week','1 month','3 months','6 months'];
let state, boxes=true, selected=0, enlarged=true;
const setsOf=p=>[p.first,p.second,...(p.extra||[])];
// Preserve stored visit IDs, including archived preoperative scans.
const postoperative=rows=>rows.filter(r=>(r.stage??r.slot)!==0);
const all=()=>setsOf(state).flat();
const visitCount=rows=>postoperative(rows).length;
const setNumber=r=>setsOf(state).findIndex(rows=>rows.includes(r))+1;
function status(text,error=false){
  $('status').textContent=text;
  $('status').classList.toggle('error',error);
}
function imageSource(r,show){
  return show ? r.overlay:r.original;
}
function scanMeasurements(value){
  return value?'M '+roundMM(value.mesial)+' mm · D '+roundMM(value.distal)+' mm · Mean '+roundMM(value.mean)+' mm':'Unavailable';
}
function renderScanDetails(container,r){
  const stored=marks.get(r.hash),m=stored||defaults(r);
  const current=measure(m),rows=levelRows(r,m,current);
  const baseline=baselineChange(state,r,m,current,marks);
  const calibration=m.legacyVerified?'Legacy length':({length:'Implant length',diameter:'Implant diameter',grid:'Radiographic grid'}[m.calibration]||'Implant length');
  const length=m.length||r.length,diameter=m.diameter||r.diameter;
  const model=r.model||{name:'Experimental YOLOv8n (legacy)',training:'Synthetic training'};
  const fields=[
    ['File',r.name],
    ['Tooth / mesial side',(m.tooth||r.site||'Unspecified')+' / '+(m.orientation||'Unspecified')],
    ['Implant length',length?length+' mm':'Unspecified'],
    ['Implant diameter',diameter?diameter+' mm':'Unspecified'],
    ['Calibration',calibration+(m.calibration==='grid'&&m.gridSpacing?' · '+m.gridSpacing+' mm spacing':'')+(current?' · '+current.scale.toFixed(4)+' mm/px':'')],
    ['AI model',model.name],
    ['Training',model.training],
    ['Detection threshold',r.threshold==null?'0.50 (legacy)':Number(r.threshold).toFixed(2)],
    ['Candidates',r.inferenceError?'Inference failed · manual placement available':scoreText(r)],
    [rows.preview?'AI preview':'Original AI reading',scanMeasurements(rows.ai)],
    ['Manual placement',scanMeasurements(rows.manual)],
    ['Current reading',scanMeasurements(current)],
    ['Baseline change',r.stage===1?'Postoperative baseline':scanMeasurements(baseline)],
    ['Review',m.verified?'Verified':current?'Provisional · verification required':'Incomplete · manual landmarks required'],
    ['Examiner',m.examiner||'Unrecorded'],
    ['Verified on',m.verifiedAt?new Date(m.verifiedAt).toLocaleString():'Unrecorded'],
    ['Correction notes',m.notes||'—']
  ];
  const levels=document.createElement('div');
  levels.className='result';
  renderLevels(levels,current,r,m);
  container.replaceChildren(levels);
  for(const [label,value] of fields){
    const row=document.createElement('span'),key=document.createElement('span'),text=document.createElement('span');
    row.className='scanFact';key.className='scanLabel';text.className='scanValue';
    key.textContent=label;text.textContent=value;row.append(key,text);container.append(row);
  }
}
function visiblePreview(r,m){
  return linesVisible&&!m.verified&&!m.points.slice(0,5).some(Boolean)&&previewByScan.get(r);
}
function confidenceLabel(score){
  return Number.isFinite(score)?(score*100).toFixed(2)+'% · '+score.toPrecision(7):'Unavailable';
}
function previewLabel(proposal){
  return 'Preview only · Confidence '+confidenceLabel(proposal.score);
}
function updateSetButton(){
  const eligible=postoperative(state.first).filter(r=>{
    const m=marks.get(r.hash)||defaults(r);
    return !m.verified&&!m.points.slice(0,5).some(Boolean)&&candidateBoxes(r).length;
  });
  $('previewSet').hidden=!eligible.length;
  $('previewSet').textContent=linesVisible&&eligible.length&&eligible.every(r=>previewByScan.has(r))?'Dismiss Set 1 previews':'Preview Set 1 landmarks';
  return eligible;
}
const autoPreviewed=new WeakSet();
$('previewSet').onclick=()=>showSetPreviews(false);
async function showSetPreviews(initial){

  const patient=state,eligible=updateSetButton();
  const dismiss=!initial&&linesVisible&&eligible.every(r=>previewByScan.has(r));
  $('previewSet').disabled=true;
  $('setNotice').textContent=initial?'Loading landmark previews…':'';
  try{
    let failed=0;
    for(const r of eligible){
      if(dismiss){setScanPreview(r,null);continue;}
      if(previewByScan.has(r))continue;
      const boxes=candidateBoxes(r);
      const index=boxes.reduce((best,b,i)=>b.score>boxes[best].score?i:best,0);
      const m=marks.get(r.hash)||defaults(r),tooth=m.tooth;
      try{
        const proposal=await calculatePreview(r,index,tooth);
        if(state!==patient)return;
        const latest=marks.get(r.hash)||defaults(r);
        if(!panes.some(p=>p.current===r&&(p.guided||field(p,'target').value))&&latest.tooth===tooth&&!latest.verified&&!latest.points.slice(0,5).some(Boolean)&&!previewByScan.has(r))setScanPreview(r,proposal);
      }catch{failed++;}
    }
    if(state!==patient)return;
    if(!dismiss&&!initial)linesVisible=true;
    $('setNotice').textContent='';
    updateLines();
    if($('zoom').open)inspect();
    if(failed)$('setNotice').textContent=failed+' visit(s) need manual placement. No complete preview was available.';
  }finally{$('previewSet').disabled=false;}
};
function updateReviewProgress(){
  const scans=postoperative(all());
  const done=scans.filter(r=>marks.get(r.hash)?.verified).length;
  $('reviewStrip').hidden=!scans.length;
  $('reviewProgress').max=scans.length||1;
  $('reviewProgress').value=done;
  $('reviewCount').textContent=done+' of '+scans.length+' confirmed';
  $('nextPending').hidden=done===scans.length;
}
let lastPending=null;
$('nextPending').onclick=()=>{
  const scans=all(),right=panes[1];
  if(!right)return;
  const start=scans.includes(lastPending)?scans.indexOf(lastPending):right.index;
  const pending=scans.map((_,i)=>(start+1+i)%scans.length).filter(index=>{
    const r=scans[index];
    return (r.stage??r.slot)!==0&&!marks.get(r.hash)?.verified;
  });
  const index=lastPending&&scans.includes(lastPending)?pending[0]:pending.find(i=>!panes.some(p=>p.index===i))??pending[0];
  if(index==null)return;
  lastPending=scans[index];
  const pane=panes.find(p=>p.index===index)||right;
  if(pane.index!==index){pane.index=index;showImage(pane);}
  pane.select.focus({preventScroll:true});
  pane.el.scrollIntoView({block:'start'});
};
function refreshScanDetails(){
  if(!state)return;
  updateReviewProgress();
  updateSetButton();
  const scans=all();
  for(const tile of document.querySelectorAll('main section [data-scan]')){
    const r=scans[Number(tile.dataset.scan)];
    if(!r)continue;
    if(tile.classList.contains('scanDetails'))renderScanDetails(tile,r);
    else updateVisitCard(tile,r);
  }
  if($('zoom').open&&all()[selected])renderScanDetails($('zoomDetails'),all()[selected]);
}
function updateVisitCard(tile,r){
  const m=marks.get(r.hash)||defaults(r),v=measure(m);
  imageLandmarks(tile.querySelector('img'),r,m);
  renderLevels(tile.querySelector('.result'),v,r,m);
  const tag=tile.querySelector('.reviewTag');
  const preview=visiblePreview(r,m);
  const scores=candidateBoxes(r).map(b=>b.score).filter(Number.isFinite);
  const score=preview?preview.score:scores.length?Math.max(...scores):null;
  tile.querySelector('.visitConfidence').textContent=(scores.length>1&&!preview?'Top confidence ':'Confidence ')+confidenceLabel(score);
  tag.textContent=preview?'Preview · Manual review':m.verified&&v?'Verified':v?'Provisional':'Needs landmarks';
  tag.classList.toggle('confirmed',!!(m.verified&&v));
}
function draw(){
  updateReviewProgress();
  for(const key of ['import','editProfile','saveReview','localOnly'])$(key).hidden=!!state.sample;
  document.querySelectorAll('main section').forEach(el=>el.hidden=!!state.sample);
  $('sample').querySelector('span').textContent=state.sample?'Reset sample':'Sample X-rays';
  $('identity').textContent=state.sample?'SYNTHETIC X-RAYS   /   PRACTICE ONLY':['PATIENT '+state.code,state.study||'No group',state.age?state.age+' yrs':'',state.sex||'',state.implant||''].filter(Boolean).join('   /   ');
  $('compare').hidden=!all().length;
  if(all().length)setupComparison();
  $('import').disabled=false;
  $('moreSets').hidden=!!state.sample;
  document.querySelectorAll('section.extraSet').forEach(el=>el.remove());
  $('editProfile').disabled=false;
  $('patient').textContent=state.patient;
  $('toggle').textContent=(boxes?'✓ ':'')+'AI detector boxes';
  $('toggle').setAttribute('aria-pressed',boxes);
  $('import').textContent='＋ Add X-rays';
  const total=visitCount(all());
  const found=postoperative(all()).filter(r=>acceptedBoxes(r).length).length;
  status(total+' / '+(setsOf(state).length*5)+' postoperative X-rays loaded  ·  '+found+' with implant candidates  ·  Select an image to inspect');
  if(state.sample){
    $('row1').replaceChildren();$('row2').replaceChildren();
    status('Practice on two synthetic images. Changes are temporary and excluded from patient exports.');
    return;
  }
  updateSetButton();$('setNotice').textContent='';
  for(const [j,rows] of setsOf(state).entries()){
    const series=postoperative(rows);
    const key=['first','second'][j]||'set'+(j+1);
    if(j>=2){
      const section=document.createElement('section');
      section.className='extraSet';
      section.innerHTML='<h2>Set '+(j+1)+' <span id="'+key+'"></span></h2><div class="grid" id="row'+(j+1)+'"></div>';
      document.querySelector('main footer').before(section);
    }
    const sites=[...new Set(series.map(x=>x.site).filter(Boolean))];
    $(key).textContent=(sites.length?'Site '+sites.join(', ')+'   ·   ':'')+series.length+' / 5';
    const row=$('row'+(j+1));
    row.replaceChildren();
    row.parentElement.querySelector('.visitRecord')?.remove();
    const record=document.createElement('div');
    record.className='visitRecord';record.hidden=true;

    row.classList.toggle('vacant',!series.length);
    if(!j)document.querySelector('.galleryTitle a').hidden=!all().length;
    const slots=[1,2,3,4];
    if(series.some(r=>(r.slot??r.stage)===5))slots.push(5);
    for(const slot of slots){
      const r=series.find(r=>(r.slot??r.stage)===slot),tile=document.createElement('button');
      if(!r){
        tile.className='empty';
        tile.textContent=series.length>=5?'No radiograph · '+labels[slot]:'＋ '+labels[slot];
        tile.disabled=series.length>=5;
        tile.onclick=()=>openUpload(j+1,slot);
      }else{
        const card=document.createElement('div');
        card.className='visitCard';card.dataset.scan=all().indexOf(r);
        const label=labels[r.stage]||r.name;
        tile.className='visitImage';
        tile.title=r.name;
        tile.setAttribute('aria-label','Enlarge '+label+' in Set '+(j+1));
        const im=new Image();
        im.src=imageSource(r,boxes);im.alt=r.name;
        const badge=document.createElement('span');badge.className='panelLocation';
        tile.append(im,badge);
        tile.onclick=()=>{selected=all().indexOf(r);enlarged=boxes;inspect();$('zoom').showModal();};
        card.innerHTML='<h3></h3><div class="visitConfidence"></div><div class="result"></div><div class="visitActions"><span class="reviewTag"></span><button aria-expanded="false">Details</button></div>';
        card.querySelector('h3').textContent=label;
        const more=card.querySelector('button');
        more.onclick=()=>{
          const opening=more.getAttribute('aria-expanded')!=='true';
          row.querySelectorAll('.visitActions button').forEach(b=>b.setAttribute('aria-expanded','false'));
          record.replaceChildren();record.hidden=!opening;
          if(!opening)return;
          more.setAttribute('aria-expanded','true');
          const heading=document.createElement('h3'),details=document.createElement('div');
          heading.textContent='Set '+(j+1)+' · '+label;
          details.className='scanDetails';details.dataset.scan=card.dataset.scan;
          record.append(heading,details);renderScanDetails(details,r);
          row.append(record);
          const top=card.offsetTop;
          [...row.children].find(c=>c!==record&&c.offsetTop>top)?.before(record);
          record.scrollIntoView({block:'nearest'});
        };
        card.prepend(tile);updateVisitCard(card,r);
        row.append(card);
        continue;
      }
      row.append(tile);
    }
  }
  syncSides();
  if(!autoPreviewed.has(state)){
    autoPreviewed.add(state);
    if(updateSetButton().length)showSetPreviews(true);
  }
}
function inspect(){
  const items=all();
  selected=(selected+items.length)%items.length;
  const r=items[selected];
  $('filename').textContent=(r.stage===0?'Archive':'Set '+setNumber(r))+'  /  '+labels[r.stage]+'  /  '+r.name;
  $('large').src=$('save').href=imageSource(r,enlarged);
  const m=marks.get(r.hash)||defaults(r),preview=visiblePreview(r,m);
  if(preview)$('filename').textContent+=' · '+previewLabel(preview);
  imageLandmarks($('large'),r,m);
  $('save').download='IOPA-'+(selected+1)+(enlarged?'-YOLO':'-original')+'.png';
  $('swap').textContent=enlarged?'Hide detector boxes':'Show detector boxes';
  renderScanDetails($('zoomDetails'),r);
}
$('next').onclick=()=>{selected++;inspect();};
$('prev').onclick=()=>{selected--;inspect();};
$('zoom').onkeydown=e=>{
  if(e.key==='ArrowRight') $('next').click();
  if(e.key==='ArrowLeft') $('prev').click();
};
$('swap').onclick=()=>{enlarged=!enlarged;inspect();};
$('close').onclick=()=>$('zoom').close();
$('reviewScan').onclick=()=>{
  const p=panes[0];if(!p)return;
  $('zoom').close();p.index=selected;showImage(p);
  p.el.querySelector('details').open=true;
  comparison.scrollIntoView({block:'start',behavior:'smooth'});
};
$('toggle').onclick=()=>{if(state){boxes=!boxes;draw();}};
const panes=[];
const comparison=$('compare');
function size(p){
  const fit=Math.min(p.view.clientWidth/p.w,p.view.clientHeight/p.h);
  return [p.w*fit*p.zoom,p.h*fit*p.zoom];
}
function paint(p){
  if(!p.w)return;
  const [w,h]=size(p);
  const clamp=(c,full,visible)=>{
    const margin=Math.min(.5,visible/(2*full));
    return Math.min(1-margin,Math.max(margin,c));
  };
  p.x=clamp(p.x,w,p.view.clientWidth);
  p.y=clamp(p.y,h,p.view.clientHeight);
  Object.assign(p.img.style,{width:w+'px',height:h+'px',transform:'translate('+(-100*p.x)+'%,'+(-100*p.y)+'%)'});
  renderReading(p);
  p.el.querySelector('.scale').textContent=Math.round(p.zoom*100)+'%';
}
function resetView(p){
  p.zoom=1;p.x=p.y=.5;
  paint(p);
}
function linked(p){
  return $('linked').checked?panes:[p];
}
function zoomAt(p,ratio,x=.5,y=.5){
  for(const item of linked(p)){
    if(!item.w)continue;
    const [w,h]=size(item);
    const old=item.zoom;
    item.zoom=Math.min(10,Math.max(1,old*ratio));
    item.x+=(x-.5)*item.view.clientWidth/w*(1-old/item.zoom);
    item.y+=(y-.5)*item.view.clientHeight/h*(1-old/item.zoom);
    paint(item);
  }
}
function syncSides(){
  document.querySelectorAll('.visitCard').forEach(card=>{
    const side=panes.map((p,i)=>p.index===Number(card.dataset.scan)?(i?'Right':'Left'):'').filter(Boolean);
    const badge=card.querySelector('.panelLocation');
    badge.textContent=side.join(' + ');badge.hidden=!side.length;
  });
}
function showImage(p){
  const r=all()[p.index];
  p.select.value=p.index;
  syncSides();
  const changed=p.current!==r;
  p.current=r;
  field(p,'pointLens').hidden=true;
  if(changed){
    p.w=0;
    loadReading(p,r);
    resetView(p);
    p.el.querySelector('.clear').click();
  }
  p.img.onload=()=>{
    p.w=p.img.naturalWidth;p.h=p.img.naturalHeight;
    p.el.querySelector('.info span').textContent=p.w+' × '+p.h+' px';
    if(changed && acceptedBoxes(r).length) focusImplant(p);
    else paint(p);
  };
  p.img.alt=r.name;
  p.img.src=imageSource(r,boxes);
  p.el.querySelector('.info strong').textContent=(r.model?.name||'Experimental YOLOv8n (legacy)')+' · '+(r.inferenceError?'Model unavailable · ':'')+scoreText(r);
  p.el.querySelector('.info').title=r.name;
}
function setupLens(p){
  const canvas=field(p,'pointLens'),button=field(p,'lensToggle');
  let enabled=false;
  button.onclick=()=>{
    enabled=!enabled;
    button.setAttribute('aria-pressed',String(enabled));
    canvas.hidden=true;
  };
  p.view.addEventListener('pointerleave',()=>canvas.hidden=true);
  p.view.addEventListener('pointermove',e=>{
    if(!enabled||!p.w||!p.img.complete||!p.img.naturalWidth)return;
    const rect=p.img.getBoundingClientRect(),area=p.view.getBoundingClientRect();
    const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;
    if(!(x>=0&&x<=1&&y>=0&&y<=1)){canvas.hidden=true;return;}
    canvas.hidden=false;
    canvas.classList.toggle('nearLeft',e.clientX>area.left+area.width/2);
    const size=canvas.width,c=canvas.getContext('2d'),half=size/2;
    const crop=canvas.offsetWidth*p.img.naturalWidth/rect.width/3;
    c.fillStyle='black';c.fillRect(0,0,size,size);
    c.save();c.filter=p.img.style.filter||'none';
    c.drawImage(p.img,x*p.img.naturalWidth-crop/2,y*p.img.naturalHeight-crop/2,crop,crop,0,0,size,size);
    c.restore();c.translate(half,half);
    c.beginPath();c.moveTo(-24,0);c.lineTo(-5,0);c.moveTo(5,0);c.lineTo(24,0);
    c.moveTo(0,-24);c.lineTo(0,-5);c.moveTo(0,5);c.lineTo(0,24);
    c.lineWidth=5;c.strokeStyle='#001e2a';c.stroke();
    c.lineWidth=2;c.strokeStyle='#6effdf';c.stroke();c.resetTransform();
  });
}
function createPane(side,index){
  const el=$('pane').content.firstElementChild.cloneNode(true);
  const view=el.querySelector('.view'),select=el.querySelector('select');
  const p={index,el,view,select,img:view.querySelector('img'),zoom:1,x:.5,y:.5};
  el.querySelector('b').textContent=side;
  select.setAttribute('aria-label',side+' radiograph');
  select.onchange=()=>{p.index=Number(select.value);showImage(p);};
  el.querySelector('.less').onclick=()=>zoomAt(p,1/1.3);
  el.querySelector('.more').onclick=()=>zoomAt(p,1.3);
  el.querySelector('.scale').onclick=view.ondblclick=()=>linked(p).forEach(resetView);
  el.querySelector('.expand').onclick=()=>{
    selected=p.index;enlarged=boxes;inspect();$('zoom').showModal();
  };
  initReading(p);setupLens(p);
  const [light,contrast]=el.querySelectorAll('.controls input');
  light.oninput=contrast.oninput=()=>{
    p.img.style.filter='brightness('+light.value+'%) contrast('+contrast.value+'%)';
  };
  el.querySelector('.clear').onclick=()=>{light.value=contrast.value=100;light.oninput();};
  view.addEventListener('wheel',e=>{
    e.preventDefault();
    const r=view.getBoundingClientRect();
    zoomAt(p,Math.exp(-Math.max(-120,Math.min(120,e.deltaY))*.003),(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
  },{passive:false});
  let drag,landmark=-1;
  view.onpointerdown=e=>{
    if(!e.isPrimary||placeLandmark(p,e))return;
    p.recordedDrag=false;
    landmark=nearbyPoint(p,e);
    if(landmark>=0){view.setPointerCapture(e.pointerId);return;}
    view.setPointerCapture(e.pointerId);
    drag=[e.clientX,e.clientY];
  };
  view.onpointermove=e=>{
    if(landmark>=0&&e.isPrimary){updatePoint(p,landmark,e);return;}
    if(!drag||!e.isPrimary||!p.w)return;
    const [w,h]=size(p);
    for(const q of linked(p)){
      q.x-=(e.clientX-drag[0])/w;
      q.y-=(e.clientY-drag[1])/h;
      paint(q);
    }
    drag=[e.clientX,e.clientY];
  };
  view.onlostpointercapture=()=>{drag=null;landmark=-1;};
  $('panels').append(el);
  p.observer=new ResizeObserver(()=>paint(p));p.observer.observe(view);
  return p;
}
function setupComparison(){
  comparison.hidden=false;
  if(!panes.length){
    const scans=all();
    const active=postoperative(scans);
    const first=active[0]||scans[0];
    const left=scans.indexOf(first);
    const match=active.find(r=>r!==first&&r.stage===first.stage);
    const right=scans.indexOf(match||active.at(-1)||scans.at(-1));
    panes.push(createPane('Left',left),createPane('Right',right));
  }
  $('recordsLink').hidden=!!state.sample;
  for(const p of panes){
    p.select.replaceChildren(...all().map((r,i)=>new Option(
      (r.stage===0?'Archive · former set '+setNumber(r):'Set '+setNumber(r))+(r.site?' · Site '+r.site:'')+' · '+(labels[r.stage]||r.name),i)));
    showImage(p);
  }
}
$('reset').onclick=()=>panes.forEach(resetView);
$('focus').onclick=()=>panes.forEach(focusImplant);
function focusImplant(p){
    const box=acceptedBoxes(p.current)[0]||candidateBoxes(p.current)[0];
    if(!box||!p.w){resetView(p);return;}
    const [x,y,x2,y2]=box.xyxy;
    p.x=(x+x2)/(2*p.w);p.y=(y+y2)/(2*p.h);
    p.zoom=1;
    const [w,h]=size(p);
    p.zoom=Math.min(10,Math.max(1,.7*Math.min(
      p.view.clientWidth*p.w/(w*(x2-x)),p.view.clientHeight*p.h/(h*(y2-y)))));
    paint(p);
}
function fullLabel(){
  $('wide').textContent=document.fullscreenElement||comparison.classList.contains('wide')?'Exit full screen':'Full screen';
}
$('wide').onclick=async()=>{
  if(document.fullscreenElement)await document.exitFullscreen();
  else if(comparison.classList.contains('wide'))comparison.classList.remove('wide');
  else try{await comparison.requestFullscreen();}catch{comparison.classList.add('wide');}
  fullLabel();
};
document.onfullscreenchange=fullLabel;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('zoom').open){comparison.classList.remove('wide');fullLabel();}
});
startRegister();


// Fit the full radiograph and its landmarks in the same coordinate space.
window.addEventListener('beforeprint',()=>{
  document.getElementById('paperPair')?.remove();
  if(!panes.length||comparison.hidden)return;
  const pair=document.createElement('div');
  pair.id='paperPair';
  for(const p of panes){
    const el=p.el.cloneNode(true);
    el.querySelector('.paneltop').textContent=p.el.querySelector('.paneltop b').textContent+' · '+p.select.selectedOptions[0].textContent;
    el.querySelectorAll('details').forEach(d=>d.open=false);
    const view=el.querySelector('.view');
    const width=330,height=Math.min(480,Math.ceil(width*p.h/p.w)||480);
    el.querySelector(".view").style.aspectRatio=width+"/"+height;
    if(p.w)renderReading({...p,proposal:null,el,view:{clientWidth:width,clientHeight:height},zoom:1,x:.5,y:.5});
    pair.append(el);
  }
  comparison.insertBefore(pair,$('difference'));
});
window.addEventListener('afterprint',()=>document.getElementById('paperPair')?.remove());
