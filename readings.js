// Marks use native image coordinates throughout zoom, pan and display adjustments.
const marks=new Map();
const previewByScan=new WeakMap();
const references=new Map();
const referenceKey=p=>p.current.hash+'/'+p.reading.tooth;
function showReferences(p){
  const pair=references.get(referenceKey(p))||['',''];
  field(p,'refM').value=pair[0];
  field(p,'refD').value=pair[1];
}
function accuracy(v,refs){
  if(!v||!refs||refs.length!==2||refs.some(s=>s.trim()===''||!Number.isFinite(Number(s))))return null;
  const mesial=Math.abs(v.mesial-Number(refs[0]));
  const distal=Math.abs(v.distal-Number(refs[1]));
  return {mesial,distal,mean:mesial/2+distal/2};
}
function stabilityText(r){
  const s=r.stability;
  return s?Math.round(100*s.passed/s.total)+'%':'N/A';
}
function renderAccuracy(p,v){
  const s=p.current.stability;
  const edited=p.reading.edited||p.current.site!==p.reading.tooth;
  field(p,'percent').textContent=edited?'N/A · edited':stabilityText(p.current);
  field(p,'explain').textContent=edited?'The test applies only to the original automatic landmarks.':
    !s?'Optional stability check was not run, or no complete automatic landmarks were available.':
    s.passed+' of '+s.total+' variations kept both levels within '+(s.tolerance*100)+'% of the implant length'+
    (v?' ('+(p.reading.length*s.tolerance).toFixed(2)+' mm)':'')+
    ' of the original reading. The test varies contrast, noise and box position. '+
    (s.total-s.valid)+' failed runs. Stability cannot establish accuracy.';

  const result=accuracy(v,references.get(referenceKey(p)));
  field(p,'accuracyStatus').textContent=result?'MAE '+result.mean.toFixed(2)+' mm':'Optional';
  field(p,'errors').textContent=!v?'A calibrated reading is required.':!result?
    'Both reference values are required.':
    (p.reading.verified?'Confirmed':'Provisional')+' reading · Absolute error in mm'+
    '\nMesial '+result.mesial.toFixed(2)+' · Distal '+result.distal.toFixed(2)+
    '\nMean absolute error '+result.mean.toFixed(2)+' mm';
}
function initAccuracy(p){
  const update=()=>{
    const refs=[field(p,'refM').value,field(p,'refD').value];
    references.set(referenceKey(p),refs);
    dirty();
    for(const q of panes)if(q.reading===p.reading){
      if(p!==q)showReferences(q);
      renderAccuracy(q,measure(q.reading));
    }
  };
  field(p,'refM').oninput=field(p,'refD').oninput=update;
  field(p,'clearRefs').onclick=()=>{
    field(p,'refM').value=field(p,'refD').value='';
    update();
  };
}
let linesVisible=true;
const defaults=r=>({
  tooth:r.site,length:r.length||'',orientation:['2','3'].includes(r.site[0])?'left':'right',
  points:structuredClone(acceptedBoxes(r).length===1?r.hint?.points||[]:[]),edited:false,verified:false,
  diameter:r.diameter||'',calibration:'length',gridSpacing:'',examiner:'',notes:'',history:[]
});
const readingFields=['tooth','length','orientation','diameter','calibration','gridSpacing','examiner','notes'];
const field=(p,name)=>p.el.querySelector('.'+name);
function syncCalibration(p,loading=false){
  const method=p.reading.calibration||'length';
  const labels={length:'Implant length',diameter:'Implant diameter',grid:'Grid spacing'};
  for(const key of Object.keys(labels))field(p,key+'Field').hidden=key!==method;
  field(p,'activeCalibration').textContent=labels[method]||'Select method';
  if(loading)field(p,'advancedCalibration').open=method!=='length';
}
function loadReading(p,r){
  p.aiView=false;
  if(!marks.has(r.hash))marks.set(r.hash,defaults(r));
  p.reading=marks.get(r.hash);
  p.guided=false;
  p.proposal=previewByScan.get(r)||null;
  const choice=field(p,'candidateChoice');
  choice.replaceChildren(...candidateBoxes(r).map((box,i)=>new Option(
    'Candidate '+(i+1)+' · '+Number(box.score).toPrecision(7),i)));
  if(p.proposal)choice.value=p.proposal.index;
  field(p,'previewNotice').textContent='';
  if(p.reading.calibration==null&&p.reading.verified)p.reading.legacyVerified=true;
  for(const key of readingFields)if(p.reading[key]==null)p.reading[key]=defaults(r)[key];
  p.reading.history??=[];
  // Legacy confirmed readings keep their original verification and provenance.
  if(!p.reading.verified&&!p.reading.edited&&!acceptedBoxes(r).length)p.reading.points=[];
  loadResearchFields(p);
  showReferences(p);
  field(p,'researchOptions').open=false;
  field(p,'accuracy').open=false;
  field(p,'stability').open=false;
  for(const key of readingFields)field(p,key).value=p.reading[key];
  syncCalibration(p,true);
  field(p,'target').value='';
  p.el.querySelector('details').open=!p.reading.verified;
  p.el.querySelector('svg').replaceChildren();
  p.view.style.cursor='';
}
function refreshMarks(p){
  dirty();
  for(const q of panes)if(q.reading===p.reading){
    if(q!==p)for(const key of readingFields)field(q,key).value=p.reading[key];
    showReferences(q);loadResearchFields(q);
    if(q.w)renderReading(q);
  }
  for(const q of panes)if(q.reading!==p.reading&&q.w)renderReading(q);
  refreshScanDetails();
}
// A manually requested preview never enters marks, reports or verification.
async function previewCandidate(p){
  const source=p.current,choice=field(p,'candidateChoice'),index=choice.value;
  const tooth=p.reading.tooth;
  const proposal=await calculatePreview(source,index,tooth);
  if(source!==p.current||choice.value!==index||tooth!==p.reading.tooth)return;
  setScanPreview(source,proposal);
  linesVisible=true;updateLines();
}
function setScanPreview(source,proposal){
  if(proposal)previewByScan.set(source,proposal);
  else previewByScan.delete(source);
  for(const pane of panes)if(pane.current===source){
    pane.proposal=proposal;
    field(pane,'previewNotice').textContent='';
    if(proposal){
      field(pane,'candidateChoice').value=proposal.index;
      field(pane,'target').value='';pane.view.style.cursor='';
    }
  }
}
async function calculatePreview(source,index,tooth){
  const box=candidateBoxes(source)[index];
  if(!box||!(/^[1-4][1-8]$/).test(tooth))throw Error('Select a candidate and enter the FDI tooth first.');
  const image=new Image();
  image.src=source.original;await image.decode();
  const w=640,h=Math.max(1,Math.round(w*image.naturalHeight/image.naturalWidth));
  const canvas=canvasAt(w,h);
  canvas.getContext('2d').drawImage(image,0,0,w,h);
  const sx=image.naturalWidth/w,sy=image.naturalHeight/h;
  const rect=box.xyxy.map((n,i)=>Math.round(n/(i%2?sy:sx)));
  const hint=landmarks(blur(grayscale(canvas),w,h,2),w,h,rect,tooth);
  if(!hint?.points?.length||hint.points.length!==5)throw Error('No complete proposal. Choose another candidate or place landmarks manually.');
  const scale=([x,y])=>[x*sx,y*sy];
  return {index,points:hint.points.map(scale),traces:hint.traces.map(t=>t.map(scale)),score:box.score};
}
function showPlacementGuide(p,show){
  field(p,'pointGuide').hidden=!show;
  field(p,'guideToggle').setAttribute('aria-expanded',show);
}
// Point history belongs to a single draft. Confirmation starts a fresh history.
const pointChanges=new WeakMap();
let lastExaminer='';
function changesFor(m){
  if(!pointChanges.has(m))pointChanges.set(m,{undo:[],redo:[]});
  return pointChanges.get(m);
}
function pointState(p){
  const {points,edited,manualPoint}=p.reading;
  return {points:structuredClone(points),edited,manualPoint,target:field(p,'target').value,guided:p.guided,replaceAll:p.replaceAll};
}
function rememberPoints(p){
  const h=changesFor(p.reading);
  h.undo.push(pointState(p));
  if(h.undo.length>50)h.undo.shift();
  h.redo.length=0;
}
function movePoints(p,action){
  const m=p.reading,h=changesFor(m);
  if(m.verified||!h[action].length)return;
  h[action==='undo'?'redo':'undo'].push(pointState(p));
  const entry=h[action].pop();
  m.points=entry.points;m.edited=entry.edited;m.manualPoint=entry.manualPoint;
  for(const q of panes)if(q.reading===m){
    const target=q===p&&(!['5','6'].includes(entry.target)||m.calibration==='grid')?entry.target:'';
    q.guided=!!target&&entry.guided;q.replaceAll=entry.replaceAll;
    field(q,'target').value=target;
    q.view.style.cursor=target?'crosshair':'';
    q.el.querySelector('details').open=true;
  }
  linesVisible=true;updateLines();refreshMarks(p);
}
function initReading(p){
  field(p,'aiDetected').onclick=()=>{
    if(!p.w)return;
    p.aiView=!p.aiView;
    renderReading(p);
  };
  field(p,'undoPoint').onclick=()=>movePoints(p,'undo');
  field(p,'redoPoint').onclick=()=>movePoints(p,'redo');
  field(p,'reuseCode').onclick=()=>{
    if(!lastExaminer||p.reading.verified||state.sample)return;
    const input=field(p,'examiner');
    input.value=lastExaminer;
    input.dispatchEvent(new Event('input'));
  };
  field(p,'guideToggle').onclick=()=>showPlacementGuide(p,field(p,'pointGuide').hidden);
  const clearPreview=()=>{
    setScanPreview(p.current,null);updateLines();
  };
  field(p,'candidateChoice').onchange=clearPreview;
  field(p,'previewMarks').onclick=async()=>{
    if(p.proposal)return clearPreview();
    const button=field(p,'previewMarks');
    button.disabled=true;
    try{await previewCandidate(p);}
    catch(err){field(p,'previewNotice').textContent=err.message;}
    finally{button.disabled=false;}
  };
  field(p,'useDraft').onclick=()=>{
    if(!p.proposal||p.reading.verified||p.reading.points.slice(0,5).some(Boolean))return;
    const m=p.reading;
    keepPreview(p);
    p.proposal.points.forEach((pt,i)=>m.points[i]=pt);
    m.edited=true;m.verified=false;m.legacyVerified=false;
    m.notes=[m.notes,'Manual candidate selection · score '+p.proposal.score+' · review draft'].filter(Boolean).join(' — ');
    field(p,'notes').value=m.notes;
    clearPreview();p.el.querySelector('details').open=true;refreshMarks(p);
  };
  initAccuracy(p);initResearchFields(p);
  for(const key of readingFields)field(p,key).oninput=e=>{
    const m=p.reading;
    m[key]=e.target.value;
    if(key==='calibration'&&['5','6'].includes(field(p,'target').value)&&m.calibration!=='grid'){
      p.guided=false;field(p,'target').value='';p.view.style.cursor='';
    }
    if(key==='tooth'){
      clearPreview();
      m.orientation=['2','3'].includes(m.tooth[0])?'left':'right';
      field(p,'orientation').value=m.orientation;
    }
    m.verified=false;delete m.verifiedAt;if(!['examiner','notes'].includes(key))m.edited=true;m.legacyVerified=false;
    refreshMarks(p);
  };
  function startPair(first){
    if(p.reading.verified)return;
    keepPreview(p);
    p.guided=false;
    p.el.querySelector('details').open=true;
    field(p,'target').value=String(first);
    linesVisible=true;clearPreview();
    p.view.style.cursor='crosshair';
    p.view.scrollIntoView({block:'nearest'});
  }
  field(p,'markGrid').onclick=()=>startPair(5);
  field(p,'markBox').onclick=()=>startPair(7);
  p.el.querySelector('details').ontoggle=e=>{
    if(!e.target.open){p.guided=false;field(p,'target').value='';p.view.style.cursor='';}
    if(p.w)renderReading(p);
  };
  field(p,'discardRevision').onclick=()=>{
    const hash=p.current.hash,saved=state.review?.marks?.[hash];
    if(p.reading.verified||!saved?.verified||!confirm('Discard these draft changes and restore the last confirmed reading?'))return;
    marks.set(hash,structuredClone(saved));
    for(const q of panes)if(q.current?.hash===hash)loadReading(q,q.current);
    refreshMarks(p);
  };
  field(p,'restore').onclick=()=>{
    if(p.reading.points.some(Boolean)&&!confirm('Replace the current points with the original accepted landmarks?'))return;
    const {history,examiner,notes}=p.reading;
    pointChanges.delete(p.reading);
    delete p.reading.manualPoint;delete p.reading.aiPreview;
    Object.assign(p.reading,defaults(p.current),{history,examiner,notes,legacyVerified:false});
    loadReading(p,p.current);refreshMarks(p);
  };
  function startEditing(guided){
    const m=p.reading;
    if(m.verified){
      m.verified=false;m.legacyVerified=false;
      delete m.verifiedAt;
      refreshMarks(p);
    }
    if(guided)keepPreview(p);
    if(!guided&&p.proposal)field(p,'useDraft').click();
    p.el.querySelector('details').open=true;
    p.guided=guided;
    const first=nextPoint(m);
    p.replaceAll=guided&&first<0;
    field(p,'target').value=guided?String(first<0?0:first):'';
    p.view.style.cursor=guided?'crosshair':'';
    linesVisible=true;clearPreview();
    p.view.scrollIntoView({block:'nearest'});
  }
  field(p,'manual').onclick=()=>{showPlacementGuide(p,true);startEditing(true);};
  field(p,'editPlacement').onclick=()=>startEditing(false);
  field(p,'annotated').onclick=()=>downloadAnnotated(p);
  field(p,'verify').onclick=async()=>{
    const m=p.reading,v=measure(m);
    if(m.verified||!v||!m.examiner.trim()||!linesVisible||field(p,'target').value)return;
    if(!confirm('Confirm all five landmarks, mesial side and calibration for '+p.select.selectedOptions[0].textContent+'?\nExaminer '+m.examiner+' · Mesial '+roundMM(v.mesial)+' mm · Distal '+roundMM(v.distal)+' mm'+(state.sample?'\nPractice only. No patient data will be saved.':'')))return;
    pointChanges.delete(m);
    if(!state.sample)lastExaminer=m.examiner.trim();
    m.verified=true;m.legacyVerified=false;
    m.verifiedAt=new Date().toISOString();
    m.history.push({at:m.verifiedAt,examiner:m.examiner,notes:m.notes,points:structuredClone(m.points),
      calibration:m.calibration,length:m.length,diameter:m.diameter,gridSpacing:m.gridSpacing,
      tooth:m.tooth,orientation:m.orientation,measurement:v,edited:m.edited});
    for(const q of panes)if(q.reading===m){
      q.guided=false;field(q,'target').value='';q.view.style.cursor='';
      q.el.querySelector('details').open=false;
    }
    refreshMarks(p);
    if(!state.sample&&!await persist())alert('Confirmation is in this tab only. Check the save status before leaving.');
  };
}
function nextPoint(m){
  for(let i=0;i<(m.calibration==='grid'?7:5);i++)if(!m.points[i])return i;
  return -1;
}
function pointPrompt(index,left){
  return [
    '1/5 · Click the screen-left edge of the implant platform at the crown end.',
    '2/5 · Click the screen-right edge of the same platform. Check the white line.',
    '3/5 · Click the center of the implant tip opposite the platform.',
    '4/5 · On the left ('+(left?'M':'D')+'), click the first visible bone contact moving from the crown toward the tip.',
    '5/5 · On the right ('+(left?'D':'M')+'), click the first visible bone contact moving from the crown toward the tip.',
    'Grid A · Click a clearly visible grid intersection.',
    'Grid B · Click the next intersection along the same grid line, one known spacing away.',
    'Reference box · Click the upper-left corner of the implant bounding box.',
    'Reference box · Click the lower-right corner of the implant bounding box.'
  ][index];
}
function placementStatus(p,v){
  const m=p.reading,left=m.orientation==='left',pick=field(p,'target'),preview=p.proposal;
  field(p,'leftSide').textContent='← Left · '+(left?'Mesial (M)':'Distal (D)');
  field(p,'rightSide').textContent=(left?'Distal (D)':'Mesial (M)')+' · Right →';
  field(p,'editPlacement').textContent=m.verified?'Edit confirmed points':pick.value?'Stop placement':preview?'Edit preview':'Edit points';
  field(p,'manual').hidden=m.verified;
  field(p,'verify').disabled=m.verified||!v||!m.examiner.trim()||!linesVisible||!!pick.value;
  field(p,'verify').textContent=m.verified?'✓ Confirmed':m.history.length?'Confirm update':'Confirm manual placement';
  for(const key of [...readingFields,'restore','target'])field(p,key).disabled=m.verified;
  const missing=nextPoint(m),count=m.points.slice(0,5).filter(Boolean).length;
  const h=changesFor(m);
  field(p,'undoPoint').disabled=m.verified||!h.undo.length;
  field(p,'redoPoint').disabled=m.verified||!h.redo.length;
  const reuse=field(p,'reuseCode');
  reuse.hidden=!!(m.verified||state.sample||!lastExaminer||m.examiner.trim());
  reuse.textContent=reuse.hidden?'Reuse code':'Use '+lastExaminer;
  field(p,'stepStatus').textContent=m.verified?'✓ Confirmed':preview?'Review AI preview':missing>=0?(missing<5?count+' of 5 landmarks':'Mark grid spacing'):!v?'Check calibration':!m.examiner.trim()?'Enter examiner code':'Ready to confirm';
  field(p,'pointGuide').dataset.step=pick.value;
  syncCalibration(p);
  field(p,'discardRevision').hidden=m.verified||!state.review?.marks?.[p.current?.hash]?.verified;
  field(p,'markGrid').hidden=m.verified||m.calibration!=='grid';
  field(p,'markBox').disabled=m.verified;
  const names=['left platform edge','right platform edge','implant apex','left bone contact','right bone contact','grid point A','grid point B'];
  field(p,'placeHint').textContent=m.verified?'Confirmed by '+(m.examiner||'examiner')+(state.sample?' · Practice only':''):
    !linesVisible?'Turn on Platform to check the points.':
    pick.value?pointPrompt(+pick.value,left):
    preview?'Choose Edit preview to adjust these markers or Manual placement to start from scratch.':
    missing>=0?count+'/5 anatomical points · Next: '+names[missing]:
    !v?'Check the FDI tooth, calibration and landmark positions below.':
    !m.examiner.trim()?'Check all five points and enter your examiner code to confirm.':
    'Verify the positions and calibration, then confirm.';
}
function placeLandmark(p,e){
  const pick=field(p,'target');
  if(!pick.value||!linesVisible||p.reading.verified||!p.w||e.button!==0)return false;
  const r=p.img.getBoundingClientRect();
  const x=(e.clientX-r.left)*p.w/r.width,y=(e.clientY-r.top)*p.h/r.height;
  if(x<0||x>=p.w||y<0||y>=p.h)return true;
  rememberPoints(p);
  if(+pick.value<5)p.reading.manualPoint=true;
  p.reading.points[+pick.value]=[x,y];
  p.reading.edited=true;p.reading.verified=false;p.reading.legacyVerified=false;dirty();
  const next=p.guided?(p.replaceAll&&+pick.value<4?+pick.value+1:nextPoint(p.reading)):['5','7'].includes(pick.value)?+pick.value+1:-1;
  pick.value=next<0?'':String(next);
  if(next<0)p.guided=false;
  p.view.style.cursor=next<0?'':'crosshair';
  linesVisible=true;updateLines();
  refreshMarks(p);
  return true;
}
function legacyMeasure(m){
  const [a,b,tip,left,right]=m.points;
  if(!a||!b||!tip||!left||!right||!(m.length>0&&m.length<=100)||!(/^[1-4][1-8]$/).test(m.tooth))return null;
  const dx=b[0]-a[0],dy=b[1]-a[1],width=Math.hypot(dx,dy);
  const length=Math.hypot(tip[0]-(a[0]+b[0])/2,tip[1]-(a[1]+b[1])/2);
  if(width<2||length<5||dx<=0)return null;
  const depth=pt=>((pt[1]-a[1])*dx-(pt[0]-a[0])*dy)/width;
  if(Math.abs(depth(tip))<2)return null;
  const scale=m.length/length,mm=pt=>depth(pt)*Math.sign(depth(tip))*scale;
  const [mesial,distal]=m.orientation==='left'?[mm(left),mm(right)]:[mm(right),mm(left)];
  return {mesial,distal,mean:(mesial+distal)/2,scale};
}
function measure(m){
  if(m.legacyVerified||(m.verified&&!m.calibration))return legacyMeasure(m);
  const [a,b,tip,left,right,g1,g2]=m.points;
  if(!a||!b||!tip||!left||!right||!(/^[1-4][1-8]$/).test(m.tooth))return null;
  const width=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const center=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const length=Math.hypot(tip[0]-center[0],tip[1]-center[1]);
  if(width<2||length<5)return null;
  const axis=[(tip[0]-center[0])/length,(tip[1]-center[1])/length];
  const method=m.calibration||'length';
  const known=Number(method==='grid'?m.gridSpacing:method==='diameter'?m.diameter:m.length);
  const pixels=method==='grid'?(g1&&g2?Math.hypot(g2[0]-g1[0],g2[1]-g1[1]):0):method==='diameter'?width:length;
  if(!(known>0&&known<=100)||!(pixels>=2))return null;
  const scale=known/pixels;
  const mm=(pt,edge)=>((pt[0]-edge[0])*axis[0]+(pt[1]-edge[1])*axis[1])*scale;
  const l=mm(left,a),r=mm(right,b);
  const [mesial,distal]=m.orientation==='left'?[l,r]:[r,l];
  return {mesial,distal,mean:(mesial+distal)/2,scale};
}
function updatePoint(p,index,e){
  if(p.reading.verified)return;
  const r=p.img.getBoundingClientRect();
  const x=(e.clientX-r.left)*p.w/r.width,y=(e.clientY-r.top)*p.h/r.height;
  if(x<0||x>=p.w||y<0||y>=p.h)return;
  if(!p.recordedDrag){rememberPoints(p);p.recordedDrag=true;}
  if(index<5)p.reading.manualPoint=true;
  p.reading.points[index]=[x,y];
  p.reading.edited=true;p.reading.verified=false;p.reading.legacyVerified=false;
  refreshMarks(p);
}
function nearbyPoint(p,e){
  if(!linesVisible||p.reading.verified||!p.el.querySelector('details').open||!p.w)return -1;
  const bounds=p.img.getBoundingClientRect();
  return p.reading.points.findIndex(pt=>pt&&Math.hypot(
    bounds.left+pt[0]*bounds.width/p.w-e.clientX,bounds.top+pt[1]*bounds.height/p.h-e.clientY)<12);
}
function renderReading(p){
  const m=p.reading,r=p.current;
  if(!m||!p.w)return;
  const svg=p.el.querySelector('svg');
  const [w,h]=size(p);
  svg.setAttribute('viewBox','0 0 '+p.view.clientWidth+' '+p.view.clientHeight);
  svg.replaceChildren();
  const map=([x,y])=>[(x/p.w-p.x)*w+p.view.clientWidth/2,(y/p.h-p.y)*h+p.view.clientHeight/2];
  const eligible=!m.verified&&!m.points.slice(0,5).some(Boolean)&&candidateBoxes(r).length>0;
  if(!eligible&&p.proposal)setScanPreview(r,null);
  const preview=p.proposal;
  const ai=!!p.aiView;
  const toggle=field(p,'aiDetected');
  toggle.setAttribute('aria-pressed',String(ai));
  toggle.title=ai?'Hide AI detection overlay':'Show AI detection overlay';
  field(p,'candidateReview').hidden=!eligible;
  field(p,'previewMarks').textContent=preview?'Dismiss preview':'Preview landmarks';
  field(p,'useDraft').hidden=!preview;
  if(preview)field(p,'previewNotice').textContent=previewLabel(preview)+' · Manual review required';
  svg.style.visibility=ai||linesVisible?'visible':'hidden';
  const aiNotice=ai?renderDetectionView(p,svg,map):"";
  if(linesVisible)drawLandmarks(svg,preview?{...m,points:preview.points,edited:false}:m,
    preview?{hint:preview,reviewBox:reviewBox(r,preview,boxes)}:r,map,p.el.querySelector('details').open);
  const v=measure(m);
  renderAccuracy(p,v);
  placementStatus(p,v);
  const result=field(p,'result');
  showImageSides(field(p,'view'),m);
  const target=field(p,'target').value;
  const prompt=target&&linesVisible&&!m.verified?pointPrompt(+target,m.orientation==='left'):'';
  showImageInstructions(field(p,'view'),m,[prompt,aiNotice].filter(Boolean).join(' · '));
  const rows=renderLevels(result,v,r,m);
  drawSideGraph(p,rows);
  const baseline=baselineChange(state,r,m,v,marks);
  field(p,'metrics').textContent=v?'Tooth '+m.tooth+' · '+(m.legacyVerified?'legacy length':m.calibration)+' calibration · '+v.scale.toFixed(4)+' mm/px'+
    (baseline?' · Verified baseline change M '+baseline.mesial.toFixed(2)+' / D '+baseline.distal.toFixed(2)+' / mean '+baseline.mean.toFixed(2)+' mm':''):'';
  field(p,'annotated').disabled=!m.verified||!v;
  field(p,'review').textContent=v?(m.verified?'Examiner confirmed · '+(m.examiner||'legacy record'):'Provisional · '+(m.edited?'Edited':'Estimated')+' · Manual verification required'):
    r.stage===0&&!acceptedBoxes(r).length?'Preoperative · No platform reading':'Set tooth, calibration and all five anatomical landmarks to measure.';
  if(!m.verified&&m.history?.length)field(p,'review').textContent+=' · Reports use the last confirmed reading until you confirm this update.';
  field(p,'review').classList.toggle('verified',m.verified);
  const [one,two]=panes.map(q=>q.reading);
  $('difference').textContent=one?.verified&&two?.verified&&measure(one)&&measure(two)&&one.tooth===two.tooth&&one!==two?
    'Tooth '+one.tooth+' · Mean level change (right − left) '+(measure(two).mean-measure(one).mean).toFixed(2)+' mm':'';
}
function updateLines(){
  $('lines').textContent=(linesVisible?'✓ ':'')+'Platform';
  $('lines').setAttribute('aria-pressed',linesVisible);
  panes.forEach(renderReading);
  refreshScanDetails();
}
document.getElementById('lines').onclick=()=>{linesVisible=!linesVisible;updateLines();};

// Keep a separate copy of the selected candidate. It never becomes an accepted detection.
function keepPreview(p){
  if(!p.proposal)return;
  const m=p.reading;
  const value=measure({...m,points:[...p.proposal.points,...m.points.slice(5)]});
  m.aiPreview={...structuredClone(p.proposal),value,orientation:m.orientation,tooth:m.tooth};
}
function levelRows(r,m,current){
  const original=originalMeasurement(r);
  const proposal=previewByScan.get(r)||m.aiPreview;
  const preview=proposal?.value||(proposal&&measure({...m,verified:false,legacyVerified:false,
    points:[...proposal.points.slice(0,5),...m.points.slice(5)]}));
  const source=original?r.hint:proposal;
  const ai=original||preview;
  const recalibrated=ai&&current&&['mesial','distal','scale'].some(k=>current[k]!==ai[k]);
  const changed=m.edited&&(m.manualPoint||recalibrated||!source||JSON.stringify(source.points.slice(0,5))!==JSON.stringify(m.points.slice(0,5)));
  return {ai:original||preview,preview:!original&&!!preview,manual:changed?current:null};
}
function renderLevels(container,current,r,m){
  const rows=levelRows(r,m,current);
  container.replaceChildren();
  for(const [label,values] of [['AI',rows.ai],['Manual',rows.manual]]){
    for(const key of ['mesial','distal','mean']){
      const cell=document.createElement('div'),num=document.createElement('strong');
      const n=values?.[key];
      num.textContent=Number.isFinite(n)?roundMM(n)+' mm':'—';
      cell.className=label==='AI'?'aiLevel':'manualLevel';
      cell.append(label+' '+key,num);
      container.append(cell);
    }
  }
  if(rows.manual&&rows.ai&&container.closest?.('.readings')){
    const note=document.createElement('small');
    note.className='levelDelta';
    const sameSide=rows.preview?m.aiPreview?.orientation===m.orientation&&m.aiPreview?.tooth===m.tooth:
      m.orientation===(['2','3'].includes(String(r.site)[0])?'left':'right')&&String(m.tooth)===String(r.site);
    const delta=key=>{
      const d=rows.manual[key]-rows.ai[key];
      return (d>=.005?'+':'')+roundMM(d)+' mm';
    };
    note.textContent=sameSide?'Manual − AI  ·  Mesial '+delta('mesial')+'  ·  Distal '+delta('distal')+'  ·  Mean '+delta('mean'):'Check tooth and orientation before comparing measurements.';
    container.append(note);
  }
  if(rows.preview){
    const note=document.createElement('small');
    note.textContent='AI preview · Manual review required';
    container.append(note);
  }
  return rows;
}
function drawSideGraph(p,rows){
  const graph=field(p,'mdGraph'),bars=field(p,'mdBars');
  const series=[['AI',rows.ai],['Manual',rows.manual]].filter(([,v])=>v&&Number.isFinite(v.mesial)&&Number.isFinite(v.distal));
  graph.hidden=!series.length;
  bars.replaceChildren();
  if(!series.length)return;
  const limit=Math.max(.01,...series.flatMap(([,v])=>[Math.abs(v.mesial),Math.abs(v.distal)]));
  for(const [source,v] of series)for(const key of ['mesial','distal']){
    const n=v[key],row=document.createElement('div'),track=document.createElement('span'),bar=document.createElement('i');
    row.className='mdRow '+key;
    const percent=50*n/limit;
    bar.style.left=Math.min(50,50+percent)+'%';
    bar.style.width=Math.abs(percent)+'%';
    track.append(bar);
    const value=document.createElement('span');
    value.textContent=roundMM(n);
    row.append((source==='AI'?'':source+' ')+key[0].toUpperCase(),track,value);
    row.setAttribute('aria-label',source+' '+key+' '+roundMM(n)+' mm');
    bars.append(row);
  }
}
function calibrationCaption(m){
  const legacy=m.legacyVerified||(m.verified&&!m.calibration);
  const method=legacy?'length':m.calibration||'length';
  const label=legacy?'Legacy length':({length:'Implant length',diameter:'Implant diameter',grid:'Grid spacing'})[method];
  const known=Number(m[method==='grid'?'gridSpacing':method]);
  if(!label)return 'Select calibration method';
  if(!(known>0&&known<=100))return label+' · Enter mm';
  let caption=label+' · '+known+' mm';
  if(method==='grid'){
    const [a,b]=m.points.slice(5,7);
    if(!a||!b)caption+=' · Mark grid '+(!a?'A':'B');
    else if(Math.hypot(a[0]-b[0],a[1]-b[1])<2)caption+=' · Check grid points';
  }
  return caption;
}
function showImageInstructions(frame,m,prompt=''){
  let info=frame.querySelector('.xrayInfo');
  if(!info){
    info=document.createElement('span');
    info.className='xrayInfo';
    info.append(document.createElement('span'),document.createElement('span'));
    frame.append(info);
  }
  info.firstChild.textContent=calibrationCaption(m);
  info.lastChild.textContent=prompt;
}
function showImageSides(frame,m){
  let strip=frame.querySelector('.xraySides');
  if(!strip){
    strip=document.createElement('span');
    strip.className='xraySides';
    strip.append(document.createElement('span'),document.createElement('span'));
    frame.append(strip);
  }
  const left=m.orientation==='left';
  strip.firstChild.textContent=left?'Mesial on left':'Distal on left';
  strip.lastChild.textContent=left?'Distal on right':'Mesial on right';
  strip.firstChild.className=left?'mesialSide':'distalSide';
  strip.lastChild.className=left?'distalSide':'mesialSide';
  strip.setAttribute('aria-label','Screen position. Mesial on the '+(left?'left':'right'));
}

// Render model output independently of the editable reading and its verification.
function renderDetectionView(p,svg,map){
  const r=p.current,m=p.reading,detected=candidateBoxes(r);
  const hint=r.hint?.points?.length?r.hint:p.proposal||m.aiPreview;
  const threshold=acceptanceThreshold(r.threshold);
  if(r.inferenceError)return 'AI inference failed';
  if(!detected.length&&!hint)return 'No AI detection available';
  const notice=detected.some(b=>b.score<threshold)?'Amber requires manual review':'';
  const add=(tag,attrs,text)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
    if(text)node.textContent=text;
    svg.append(node);
  };
  for(const [i,box] of detected.entries()){
    if(!box.xyxy?.every(Number.isFinite)||box.xyxy.length!==4)continue;
    const [x,y]=map(box.xyxy),[x2,y2]=map(box.xyxy.slice(2));
    const accepted=box.score>=threshold,color=accepted?'#60f7da':'#ffc567';
    add('rect',{x,y,width:x2-x,height:y2-y,fill:'none',stroke:color,'stroke-width':2,
      'stroke-dasharray':accepted?'none':'6 4'});
    const label=(detected.length>1?(i+1)+' · ':'')+(Number.isFinite(box.score)?(box.score*100).toFixed(2)+'%':'No score');
    const tx=Math.min(x2+6,p.view.clientWidth-label.length*8-12);
    const ty=Math.max(16,Math.min(y2-14,p.view.clientHeight-47));
    add('text',{x:Math.max(4,tx),y:ty,fill:color,stroke:'#081526','paint-order':'stroke','stroke-width':4,
      'font-size':13,'font-weight':700},label);
  }
  const comparing=linesVisible&&(p.proposal||m.points.slice(0,5).some(Boolean));
  if(hint?.points&&comparing){
    for(const [index,pt] of hint.points.slice(0,5).entries()){
      if(!pt)continue;
      const [cx,cy]=map(pt);
      add('circle',{cx,cy,r:7,fill:'none',stroke:'#d5aeff','stroke-width':2});
      if(index>=3&&!m.points[index]&&!p.proposal){
        add('text',{x:cx+(index===3?-21:11),y:cy-10,fill:'#e2caff',stroke:'#081526','paint-order':'stroke','stroke-width':3,'font-size':13,'font-weight':700},
          (index===3)===(m.orientation==='left')?'M':'D');
      }
    }
  }else if(hint?.points){
    drawLandmarks(svg,{points:hint.points,orientation:m.orientation,edited:false},{hint},map,false);
  }
  return [hint?.points&&comparing?'Purple rings show AI landmarks':'AI detections',notice].filter(Boolean).join(' · ');
}

// The stored overlay already includes boxes meeting the configured threshold.
function reviewBox(r,preview,enabled){
  const candidate=candidateBoxes(r)[preview.index];
  return enabled&&candidate&&candidate.score<confidenceThreshold(r.threshold)?candidate.xyxy:null;
}
function drawLandmarks(svg,m,r,map,edit){
  const point=m.points.map(pt=>pt?map(pt):undefined);
  const [a,b,tip,l,d]=point;
  function add(tag,props,txt){
    const obj=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(props))obj.setAttribute(k,v);
    if(txt)obj.textContent=txt;
    svg.append(obj);
  }
  function line(pts,extra={}){
    add('polyline',{points:pts.map(x=>x.join(',')).join(' '),stroke:'white','stroke-width':1.45,fill:'none',...extra});
  }

  if(r.reviewBox){
    const [x,y]=map(r.reviewBox),[right,bottom]=map(r.reviewBox.slice(2));
    add('rect',{x,y,width:right-x,height:bottom-y,stroke:'#ffbe55','stroke-width':1.7,'stroke-dasharray':'6 4',fill:'none'});
  }
  if(a&&b){
    const dx=b[0]-a[0],dy=b[1]-a[1],width=Math.hypot(dx,dy)||1;
    line([[a[0]-.7*dx,a[1]-.7*dy],[b[0]+.7*dx,b[1]+.7*dy]]);
    if(tip){
      const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],len=Math.hypot(tip[0]-mid[0],tip[1]-mid[1]);
      if(len>0){
        const axis=[(tip[0]-mid[0])/len,(tip[1]-mid[1])/len];
        for(const [pt,edge] of [[l,a],[d,b]])if(pt){
          const depth=(pt[0]-edge[0])*axis[0]+(pt[1]-edge[1])*axis[1];
          line([pt,[pt[0]-depth*axis[0],pt[1]-depth*axis[1]]],{'stroke-dasharray':'3 2',stroke:'#ffdb64'});
        }
      }
    }
  }
  if(edit&&point[7]&&point[8]){const [x,y]=point[7], [x2,y2]=point[8];add('rect',{x:Math.min(x,x2),y:Math.min(y,y2),width:Math.abs(x2-x),height:Math.abs(y2-y),stroke:'#ffbe55','stroke-dasharray':'4 3',fill:'none'});}
  // Keep detector traces anchored to the original contacts, even after manual edits.
  const source=m.points.slice(0,5).some(Boolean)&&(r.hint?.traces?.length?r.hint:m.aiPreview);
  source?.traces?.slice(0,2).forEach((trace,i)=>{
    const contact=source.points?.[3+i];
    if(!contact||!trace?.length)return;
    const side=(i===0)===(m.orientation==='left')?'M':'D';
    const path=[map(contact),...trace.map(map)];
    line(path,{'stroke-width':1.65,stroke:m.edited?'#dfbcff':'white','data-crest':side});
    if(m.edited){
      const [x,y]=path.at(-1);
      add('text',{x,y:y-7,fill:'#e7ceff',stroke:'#08101e','stroke-width':3,'paint-order':'stroke',
        'text-anchor':'middle','font-size':12,'font-weight':700},side);
    }
  });
  point.forEach((pt,i)=>{
    if(!pt)return;
    const [cx,cy]=pt;
    if(i>=5&&!edit)return;
    add('circle',{cx,cy,r:i<3?4:4.2,fill:i<3?'#38dec9':'#ff273a',stroke:'#fff','stroke-width':.8});
    const label=i>=7?'B'+(i-6):i>=5?'G'+(i-4):i<3?String(i+1):((i===3)===(m.orientation==='left')?'M':'D');
    add('text',{x:cx+([ -14,7,7,-19,7 ][i]??7),y:cy+(i<2?18:-8),fill:'white',stroke:'#08101e','stroke-width':3,'paint-order':'stroke','font-size':13,'font-weight':'bold'},label);
  });
}
function imageLandmarks(img,r,m){
  const frame=img.parentElement;
  showImageSides(frame,m);
  showImageInstructions(frame,m);
  frame.querySelector('svg')?.remove();
  img.onload=null;
  const proposal=visiblePreview(r,m);
  if(proposal){
    m={...m,points:proposal.points,edited:false};
    r={hint:proposal,reviewBox:reviewBox(r,proposal,img.id==='large'?enlarged:boxes)};
  }
  if(!linesVisible||!m.points.slice(0,5).some(Boolean))return;
  const paintOverlay=()=>{
    if(!img.naturalWidth)return;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const width=frame.classList.contains('visitImage')?300:640;
    svg.setAttribute('viewBox','0 0 '+width+' '+width*img.naturalHeight/img.naturalWidth);
    svg.setAttribute('aria-hidden','true');
    drawLandmarks(svg,m,r,pt=>pt.map(n=>n*width/img.naturalWidth),false);
    frame.append(svg);
  };
  if(img.complete)paintOverlay();else img.onload=paintOverlay;
}
