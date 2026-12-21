// Research provenance and statistics. All computations use user-entered or stored data.
const referenceHistory=new Map();
const splits=new Map();
const referenceMetadata=new Map();
const isSampleRadiograph=r=>[
  '89e80eba89a5d017325d051abdd1a357ccec4c3e4793b19e286ee089c465e146',
  '640bb608614f54c495c4d227e4ac768600c9742ba46762936d8710dc376daf84'
].includes(r.hash);
const roundMM=n=>Number.isFinite(n)?n.toFixed(2):'';
function baselineChange(patient,r,m,v,readingMap){
  if(!patient||!m?.verified||!v||r.stage<=1)return null;
  const set=setsOf(patient).find(x=>x.includes(r));
  const base=set?.find(x=>x.stage===1);
  const original=base&&readingMap.get(base.hash);
  const b=original?.verified&&original.tooth===m.tooth&&measure(original);
  return b?{mesial:v.mesial-b.mesial,distal:v.distal-b.distal,mean:v.mean-b.mean}:null;
}
function originalMeasurement(r){
  if(!r.hint?.points)return null;
  return (r.threshold==null?legacyMeasure:measure)({tooth:r.site,length:r.length,orientation:['2','3'].includes(r.site[0])?'left':'right',points:r.hint.points});
}
function loadResearchFields(p){
  const key=referenceKey(p),meta=referenceMetadata.get(key)||{};
  for(const name of ['refTool','refExaminer','refSession','truth'])field(p,name).value=meta[name]||'';
  field(p,'split').value=splits.get('patient')||'';
  const records=referenceHistory.get(key)||[];
  field(p,'refHistory').textContent=records.length?records.map(r=>r.examiner+' · '+r.session+' · '+r.tool+' · M '+roundMM(r.mesial)+' / D '+roundMM(r.distal)+' mm').join('\n'):'No independent measurement sessions recorded.';
}
function initResearchFields(p){
  for(const name of ['refTool','refExaminer','refSession','truth'])field(p,name).onchange=()=>{
    const key=referenceKey(p),meta=referenceMetadata.get(key)||{};
    meta[name]=field(p,name).value;referenceMetadata.set(key,meta);dirty();
  };
  field(p,'split').onchange=()=>{
    splits.set('patient',field(p,'split').value);
    for(const q of panes)field(q,'split').value=field(p,'split').value;
    dirty();
  };
  field(p,'saveReference').onclick=()=>{
    const key=referenceKey(p),values=references.get(key)||[];
    const tool=field(p,'refTool').value,examiner=field(p,'refExaminer').value.trim(),session=field(p,'refSession').value.trim();
    if(!tool||!examiner||!session||values.length!==2||values.some(x=>x===''||!Number.isFinite(Number(x)))){
      alert('Enter both independent levels, reference tool, examiner and session.');return;
    }
    const entries=referenceHistory.get(key)||[];
    if(entries.some(r=>r.examiner===examiner&&r.session===session)){
      alert('This examiner/session already exists. Enter a distinct repeat session.');return;
    }
    entries.push({tool,examiner,session,mesial:Number(values[0]),distal:Number(values[1]),at:new Date().toISOString()});
    referenceHistory.set(key,entries);dirty();
    panes.filter(q=>q.reading===p.reading).forEach(loadResearchFields);
  };
}
function downloadBlob(data,name,type){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
async function annotatedImage(r,m){
  const img=new Image();img.src=r.original;await img.decode();
  const c=canvasAt(img.naturalWidth,img.naturalHeight),ctx=c.getContext('2d');
  ctx.drawImage(img,0,0);const scale=Math.max(1,c.width/500);
  ctx.lineWidth=2*scale;ctx.font=(12*scale)+'px sans-serif';
  if(m.points[0]&&m.points[1]){
    ctx.strokeStyle='white';ctx.beginPath();ctx.moveTo(...m.points[0]);ctx.lineTo(...m.points[1]);ctx.stroke();
  }
  m.points.forEach((pt,i)=>{
    if(!pt)return;
    ctx.fillStyle=i<3?'#38dec9':'#ff4650';ctx.beginPath();ctx.arc(...pt,4*scale,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='white';ctx.fillText(i>=7?'B'+(i-6):i>=5?'G'+(i-4):i<3?String(i+1):((i===3)===(m.orientation==='left')?'M':'D'),pt[0]+6*scale,pt[1]-6*scale);
  });
  const v=measure(m),caption='Verified · M '+roundMM(v.mesial)+' mm · D '+roundMM(v.distal)+' mm · Mean '+roundMM(v.mean)+' mm';
  ctx.fillStyle='#101827';ctx.fillRect(0,c.height-24*scale,c.width,24*scale);
  ctx.fillStyle='white';ctx.fillText(caption,5*scale,c.height-8*scale,c.width-10*scale);
  return await new Promise(resolve=>c.toBlob(resolve,'image/png'));
}
async function downloadAnnotated(p){
  if(!p.reading.verified||!measure(p.reading))return;
  const blob=await annotatedImage(p.current,p.reading);
  downloadBlob(blob,'IOPA-'+p.current.hash.slice(0,12)+'-verified.png','image/png');
}
async function researchRows(){
  const rows=[];
  for(const meta of await listRecords()){
    const patient=await readOne(meta.id),review=patient.review||{}, readingMap=new Map(Object.entries(review.marks||{}));
    for(const [j,set] of setsOf(patient).entries())for(const r of set){
      if(isSampleRadiograph(r))continue;
      const m=readingMap.get(r.hash),key=r.hash+'/'+(m?.tooth||r.site);
      rows.push({patient,set:j+1,r,m,ai:originalMeasurement(r),final:m&&measure(m),
        change:baselineChange(patient,r,m,m&&measure(m),readingMap),
        reference:review.referenceHistory?.[key]||[],meta:review.referenceMetadata?.[key]||{},
        split:review.splits?.patient||'',legacyReference:review.references?.[key]});
    }
  }
  return rows;
}
function researchTable(rows){
  const headers=['Patient code','Study group','Set','Visit','Tooth','Image SHA256','Dataset split','Detector model','Training provenance','Model source','Model SHA256','Threshold','Candidate scores','Detector status','AI mesial mm','AI distal mm','AI mean mm','Reviewed mesial mm','Reviewed distal mm','Reviewed mean mm','Verification status','Examiner','Verified at','Calibration','Length mm','Diameter mm','Grid spacing mm','Mesial change mm','Distal change mm','Mean change mm','Edited','Correction notes','Landmarks','Review history','Reference implant presence','Independent reference sessions','Legacy reference values','Age','Sex','Implant system','Patient notes'];
  return [headers,...rows.map(({patient,set,r,m,ai,final,change,reference,meta,split,legacyReference})=>[
    patient.code,patient.study,set,labels[r.stage],m?.tooth||r.site,r.hash,split,r.model?.name||'Experimental YOLOv8n (legacy)',r.model?.training||'Synthetic training',r.model?.source||'Bundled implant.onnx',r.model?.hash||'',r.threshold??'0.50 (legacy)',candidateBoxes(r).map(b=>String(b.score)).join(' | '),
    r.inferenceError?'Inference failed':acceptedBoxes(r).length?'AI candidate ≥ 0.95':'Manual review required',
    ...['mesial','distal','mean'].map(k=>roundMM(ai?.[k])),
    ...['mesial','distal','mean'].map(k=>roundMM(final?.[k])),
    m?.verified?'Verified':final?'Provisional':'Incomplete',m?.examiner||'',m?.verifiedAt||'',m?.legacyVerified||m?.verified&&!m?.calibration?'legacy length':m?.calibration||'length',m?.length||r.length,m?.diameter||r.diameter||'',m?.gridSpacing||'',
    ...['mesial','distal','mean'].map(k=>roundMM(change?.[k])),
    m?.edited?'Yes':'No',m?.notes||'',JSON.stringify(m?.points||[]),JSON.stringify(m?.history||[]),meta.truth||'',JSON.stringify(reference),JSON.stringify(legacyReference||[]),
    patient.age||'',patient.sex||'',patient.implant||'',patient.notes||''
  ])];
}
const csvCell=v=>'"'+String(v??'').replaceAll('"','""').replace(/^([=+@-])(?=\D)/,"'$1")+'"';
async function exportResearch(format){
  if(!await persist())return;
  const table=researchTable(await researchRows());
  if(format==='csv'){downloadBlob(table.map(r=>r.map(csvCell).join(',')).join('\r\n'),'research-readings.csv','text/csv;charset=utf-8');return;}
  const xml=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
  const files={
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Research readings" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+table.map((row,i)=>'<row r="'+(i+1)+'">'+row.map(v=>'<c t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>'
  };
  downloadBlob(fflate.zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,fflate.strToU8(v)]))),'research-readings.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const sd=a=>a.length>1?Math.sqrt(a.reduce((s,v)=>s+(v-mean(a))**2,0)/(a.length-1)):NaN;
// Two-way mixed-effects single-measure absolute agreement ICC(A,1).
function agreement(pairs){
  if(pairs.length<2)return null;
  const n=pairs.length,rowMeans=pairs.map(mean),columns=[mean(pairs.map(p=>p[0])),mean(pairs.map(p=>p[1]))],grand=mean(columns);
  const msRow=2*rowMeans.reduce((s,v)=>s+(v-grand)**2,0)/(n-1);
  const msCol=n*columns.reduce((s,v)=>s+(v-grand)**2,0);
  const mse=pairs.reduce((s,p,i)=>s+p.reduce((t,v,j)=>t+(v-rowMeans[i]-columns[j]+grand)**2,0),0)/(n-1);
  const denominator=msRow+mse+2*(msCol-mse)/n;
  const dif=pairs.map(([a,b])=>a-b),bias=mean(dif),spread=sd(dif);
  return {n,mae:mean(dif.map(Math.abs)),rmse:Math.sqrt(mean(dif.map(d=>d*d))),icc:denominator? (msRow-mse)/denominator:NaN,bias,low:bias-1.96*spread,high:bias+1.96*spread};
}
function detectionStats(rows,threshold){
  let tp=0,fp=0,fn=0,tn=0;
  for(const {r,meta} of rows){
    if(!['yes','no'].includes(meta.truth)||r.inferenceError||!r.candidates)continue;
    const positive=r.candidates.some(b=>b.score>=threshold);
    if(meta.truth==='yes')positive?tp++:fn++;else positive?fp++:tn++;
  }
  return {tp,fp,fn,tn,precision:tp+fp?tp/(tp+fp):NaN,recall:tp+fn?tp/(tp+fn):NaN,f1:2*tp+fp+fn?2*tp/(2*tp+fp+fn):NaN};
}
function boxAgreement(rows,threshold){
  let tp=0,fp=0,fn=0,images=0;
  for(const {r,m,meta} of rows){
    if(!r.candidates||r.inferenceError||!['yes','no'].includes(meta.truth))continue;
    const a=m?.points?.[7],b=m?.points?.[8];
    if(meta.truth==='yes'&&(!a||!b||!m.verified))continue;
    images++;
    const candidates=r.candidates.filter(c=>c.score>=threshold);
    if(meta.truth==='no'){fp+=candidates.length;continue;}
    const [x,y,u,v]=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
    const area=(u-x)*(v-y);
    const match=candidates.some(({xyxy:[l,t,h,k]})=>{
      const overlap=Math.max(0,Math.min(u,h)-Math.max(x,l))*Math.max(0,Math.min(v,k)-Math.max(y,t));
      return overlap/(area+(h-l)*(k-t)-overlap)>=.5;
    });
    if(match)tp++;else fn++;
    fp+=candidates.length-Number(match);
  }
  return {images,tp,fp,fn,precision:tp+fp?tp/(tp+fp):NaN,recall:tp+fn?tp/(tp+fn):NaN,f1:2*tp+fp+fn?2*tp/(2*tp+fp+fn):NaN};
}
function formatAgreement(a){
  return a?'n='+a.n+' pairs · MAE '+roundMM(a.mae)+' mm · RMSE '+roundMM(a.rmse)+' mm · ICC(A,1) '+(roundMM(a.icc)||'N/A')+' · Bland–Altman bias '+roundMM(a.bias)+' mm, limits '+roundMM(a.low)+' to '+roundMM(a.high)+' mm':'Insufficient paired data (minimum two).';
}
async function showStatistics(){
  const group=$('validationGroup').value,split=$('validationSplit').value;
  const rows=(await researchRows()).filter(x=>(!group||x.patient.study===group)&&(!split||x.split===split));
  const output=$('researchStats');output.replaceChildren();
  const add=(title,body)=>{const h=document.createElement('h3'),p=document.createElement('p');h.textContent=title;p.textContent=body;output.append(h,p);};
  add('Cohort',new Set(rows.map(x=>x.patient.id)).size+' patients · '+rows.length+' radiographs. Image-level implant presence (not box localization).');
  for(const t of [.5,.7,.8,.9,.95]){
    const a=detectionStats(rows,t);add('Threshold '+t.toFixed(2),'TP '+a.tp+' · FP '+a.fp+' · FN '+a.fn+' · TN '+a.tn+' · Precision '+(roundMM(a.precision)||'N/A')+' · Recall '+(roundMM(a.recall)||'N/A')+' · F1 '+(roundMM(a.f1)||'N/A'));
  }
  for(const t of [.5,.7,.8,.9,.95]){
    const a=boxAgreement(rows,t);
    add('Single reference box · IoU ≥ 0.50 · threshold '+t.toFixed(2),'Images '+a.images+' · TP '+a.tp+' · FP '+a.fp+' · FN '+a.fn+' · Precision '+(roundMM(a.precision)||'N/A')+' · Recall '+(roundMM(a.recall)||'N/A')+' · F1 '+(roundMM(a.f1)||'N/A'));
  }
  for(const side of ['mesial','distal']){
    for(const [key,title] of [['ai','Original AI'],['final','Verified measurement']]){
      const pairs=rows.filter(r=>r.reference.length&&r[key]&&(key==='ai'||r.m?.verified)).map(r=>[r[key][side],r.reference[0][side]]);
      add(title+' vs first independent reference · '+side,formatAgreement(agreement(pairs)));
    }
    const examiners=[...new Set(rows.flatMap(x=>x.reference.map(y=>y.examiner)))];
    for(const examiner of examiners){
      const pairs=rows.map(x=>x.reference.filter(r=>r.examiner===examiner)).filter(x=>x.length>=2).map(x=>[x[0][side],x[1][side]]);
      add('Intraobserver · '+examiner+' · '+side,formatAgreement(agreement(pairs)));
    }
    for(let i=0;i<examiners.length;i++)for(let j=i+1;j<examiners.length;j++){
      const pairs=rows.map(x=>[x.reference.find(r=>r.examiner===examiners[i]),x.reference.find(r=>r.examiner===examiners[j])]).filter(x=>x.every(Boolean)).map(x=>x.map(r=>r[side]));
      add('Interobserver · '+examiners[i]+' / '+examiners[j]+' · '+side,formatAgreement(agreement(pairs)));
    }
  }
}
async function exportDataset(){
  const allRows=await researchRows(),assigned=allRows.filter(x=>x.split);
  const seen=new Map();
  for(const x of assigned){
    const prev=seen.get(x.r.hash);
    if(prev&&prev!==x.split){alert('Identical radiograph occurs across dataset splits. Resolve the assignment before exporting.');return;}
    seen.set(x.r.hash,x.split);
  }
  const rows=assigned.filter(x=>(x.meta.truth==='no'&&x.meta.refExaminer&&x.meta.refSession)||(x.meta.truth==='yes'&&x.m?.verified&&x.final&&x.m.points[7]&&x.m.points[8]));
  if(!rows.length){alert('No radiographs have complete independent labels and patient-level split assignments.');return;}
  const files={},manifest=[];
  for(const x of rows){
    const key=x.split+'/'+x.patient.code+'/'+x.r.hash;
    const blob=await (await fetch(x.r.original)).blob();
    files[key+'.png']=new Uint8Array(await blob.arrayBuffer());
    const m=x.m,hasImplant=x.meta.truth==='yes';
    let yolo='';
    if(hasImplant){
      const img=new Image();img.src=x.r.original;await img.decode();
      const [a,b]=[m.points[7],m.points[8]],w=Math.abs(a[0]-b[0]),h=Math.abs(a[1]-b[1]);
      if(w<2||h<2){alert('Invalid reference box for '+x.patient.code);return;}
      yolo=[0,(a[0]+b[0])/2/img.naturalWidth,(a[1]+b[1])/2/img.naturalHeight,w/img.naturalWidth,h/img.naturalHeight].join(' ');
    }
    files['images/'+key+'.png']=files[key+'.png'];delete files[key+'.png'];
    files['labels/'+key+'.txt']=fflate.strToU8(yolo);
    files[key+'.json']=fflate.strToU8(JSON.stringify({image:'images/'+key+'.png',patient:x.patient.code,split:x.split,visit:labels[x.r.stage],implantPresent:hasImplant,tooth:m?.tooth||x.r.site,landmarks:m?.points||[],calibration:m?.calibration,length:m?.length,diameter:m?.diameter,gridSpacing:m?.gridSpacing,examiner:m?.examiner,verifiedAt:m?.verifiedAt,reference:x.reference},null,2));
    manifest.push({image:'images/'+key+'.png',label:'labels/'+key+'.txt',annotation:key+'.json',patient:x.patient.code,split:x.split});
  }
  files['data.yaml']=fflate.strToU8('path: .\ntrain: images/training\nval: images/validation\ntest: images/testing\nnames: [implant]\n');
  files['manifest.json']=fflate.strToU8(JSON.stringify(manifest,null,2));
  downloadBlob(fflate.zipSync(files),'deidentified-annotated-dataset.zip','application/zip');
}
