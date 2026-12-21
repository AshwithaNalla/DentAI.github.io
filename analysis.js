// Fixed-size CPU inference. Only static assets are fetched. Input files stay local.
let net,localDetector;
const BUNDLED_MODEL={name:'Experimental YOLOv8n',training:'Synthetic training',source:'Bundled implant.onnx',size:192,classes:1,implantClasses:[0]};
const modelFor=mode=>mode==='bundled'?BUNDLED_MODEL:localDetector?.metadata||BUNDLED_MODEL;
function configureOrt(){
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths=new URL('./',document.baseURI).href;
}
function checkDetectorOutput(output,classes){
  if(!output||output.dims.length!==3||output.dims[0]!==1||output.dims[1]!==4+classes||output.dims[2]<=0)
    throw Error('Unsupported ONNX output. Export raw YOLO detection output [1, 4 + classes, predictions], without NMS.');
  return output;
}
async function localModelSession(bytes,metadata){
  configureOrt();
  const session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['wasm']});
  try{
    if(session.inputNames.length!==1||session.outputNames.length!==1)throw Error('A single image input and detection output are required.');
    const input=new ort.Tensor('float32',new Float32Array(3*metadata.size**2),[1,3,metadata.size,metadata.size]);
    const results=await session.run({[session.inputNames[0]]:input});
    checkDetectorOutput(results[session.outputNames[0]],metadata.classes);
    return session;
  }catch(err){await session.release();throw err;}
}
function modelStorage(action,value){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('DentAI-model-settings-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('settings');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('settings',action==='read'?'readonly':'readwrite'),store=tx.objectStore('settings');
      const request=action==='read'?store.get('detector'):action==='delete'?store.delete('detector'):store.put(value,'detector');
      tx.oncomplete=()=>{db.close();resolve(request.result);};
      tx.onabort=()=>{db.close();reject(tx.error||request.error);};
    };
  });
}
function refreshModelStatus(message=''){
  const name=localDetector?localDetector.metadata.name+' · Training source (declared): '+localDetector.metadata.training:'Bundled experimental YOLOv8n · Synthetic training';
  document.getElementById('modelInfo').textContent=name+(message?' · '+message:'');
  document.getElementById('modelStatus').textContent=name+' · Independent clinical validation: Not established';
  document.getElementById('modelHeading').textContent=localDetector?localDetector.metadata.name:'Experimental YOLOv8n';
}
async function initDetectorSettings(){
  const dialog=document.getElementById('modelDialog'),form=document.getElementById('modelForm'),message=document.getElementById('modelMessage');
  document.getElementById('modelSettings').onclick=()=>dialog.showModal();
  document.getElementById('resetModel').onclick=async()=>{
    try{
      await modelStorage('delete');const previous=localDetector;localDetector=null;
      if(previous)await previous.session.release();refreshModelStatus();message.textContent='Bundled model selected.';
    }catch(err){message.textContent=err.message;}
  };
  form.onsubmit=async e=>{
    e.preventDefault();form.inert=true;message.textContent='Checking the selected ONNX detector locally…';
    let session;
    try{
      const data=new FormData(form),file=data.get('weights'),size=Number(data.get('size')),classes=Number(data.get('classes'));
      const implantClasses=data.get('implantClasses').split(',').map(v=>v.trim());
      if(!implantClasses.length||implantClasses.some(v=>!/^\d+$/.test(v)||Number(v)>=classes))throw Error('Enter valid zero-based implant class indices.');
      if(!file.size||file.size>250000000)throw Error('Select an ONNX file smaller than 250 MB.');
      const bytes=await file.arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
      const metadata={name:data.get('name').trim(),source:data.get('source'),training:data.get('training'),size,classes,implantClasses:[...new Set(implantClasses.map(Number))],hash};
      if(!metadata.name)throw Error('Enter a detector name.');
      session=await localModelSession(bytes,metadata);
      await modelStorage('write',{metadata,bytes});
      const previous=localDetector;localDetector={session,metadata};session=null;
      if(previous)await previous.session.release();
      refreshModelStatus();message.textContent='Model loaded and saved in this browser. Training provenance is supplied by the examiner; independent validation remains unestablished.';
    }catch(err){if(session)await session.release();message.textContent=err.message;}
    finally{form.inert=false;}
  };
  try{
    const saved=await modelStorage('read');
    if(saved){localDetector={metadata:saved.metadata,session:await localModelSession(saved.bytes,saved.metadata)};refreshModelStatus();}
  }catch(err){refreshModelStatus('Saved detector could not be loaded; bundled detector is active.');message.textContent=err.message;}
}
const DEFAULT_CONFIDENCE=.95;
const confidenceThreshold=value=>Number.isFinite(Number(value))&&value!==''&&value!=null
  ?Math.min(.99,Math.max(.10,Number(value))):DEFAULT_CONFIDENCE;
const acceptanceThreshold=value=>Math.max(DEFAULT_CONFIDENCE,confidenceThreshold(value));
const candidateBoxes=r=>r.candidates||r.boxes||[];
const acceptedBoxes=r=>candidateBoxes(r).filter(b=>b.score>=acceptanceThreshold(r.threshold));
const scoreText=r=>{
  const candidates=candidateBoxes(r);
  return candidates.length?candidates.map(b=>Number(b.score).toPrecision(7)+' ('+
    (b.score>=acceptanceThreshold(r.threshold)?'AI candidate':b.score>=confidenceThreshold(r.threshold)?'manual review':'below threshold · manual review')+')').join(', '):
    'No candidate ≥ 0.10 · manual placement available';
};
const clamp=(n,max)=>Math.min(max,Math.max(0,n));
function canvasAt(w,h){
  if(w*h>20000000||!w||!h)throw Error('Use images smaller than 20 megapixels.');
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}
async function readImage(file){
  if(/\.pdf$/i.test(file.name)){
    const pdf=await import('./pdf.min.mjs');
    pdf.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',document.baseURI).href;
    const doc=await pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;
    try{
      if(doc.numPages!==1)throw Error('Please select one radiograph per PDF.');
      const page=await doc.getPage(1),ops=await page.getOperatorList();
      const keys=ops.fnArray.flatMap((id,i)=>id===pdf.OPS.paintImageXObject?[ops.argsArray[i][0]]:[]);
      if(keys.length===1){
        const im=await new Promise(resolve=>(keys[0].startsWith('g_')?page.commonObjs:page.objs).get(keys[0],resolve));
        if(im?.bitmap){
          const c=canvasAt(im.width,im.height);c.getContext('2d').drawImage(im.bitmap,0,0);return c;
        }
      }
      const viewport=page.getViewport({scale:300/72});
      const c=canvasAt(Math.ceil(viewport.width),Math.ceil(viewport.height));
      await page.render({canvasContext:c.getContext('2d'),viewport}).promise;return c;
    }finally{await doc.destroy();}
  }
  const img=await createImageBitmap(file);
  const c=canvasAt(img.width,img.height);c.getContext('2d').drawImage(img,0,0);img.close();return c;
}
function grayscale(c){
  const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  const a=new Float32Array(d.length/4);
  for(let i=0;i<a.length;i++)a[i]=.299*d[4*i]+.587*d[4*i+1]+.114*d[4*i+2];
  return a;
}
function blur(a,w,h,sigma){
  const r=Math.max(1,Math.round(sigma)),buf=new Float32Array(a.length),out=new Float32Array(a.length);
  function pass(input,dest,n,count,step,stride){
    for(let row=0;row<count;row++){
      let base=row*stride,sum=0;
      for(let i=-r;i<=r;i++)sum+=input[base+clamp(i,n-1)*step];
      for(let i=0;i<n;i++){
        dest[base+i*step]=sum/(2*r+1);
        sum+=input[base+clamp(i+r+1,n-1)*step]-input[base+clamp(i-r,n-1)*step];
      }
    }
  }
  for(let k=0;k<3;k++){
    pass(k?out:a,buf,w,h,1,w);pass(buf,out,h,w,w,1);
  }
  return out;
}
async function infer(a,w,h,mode){
  const custom=mode!=='bundled'&&localDetector;
  if(!custom&&!net){
    configureOrt();
    net=ort.InferenceSession.create('implant.onnx',{executionProviders:['wasm']}).catch(e=>{net=null;throw e});
  }
  const session=custom?custom.session:await net,metadata=custom?custom.metadata:BUNDLED_MODEL;
  const size=metadata.size,s=size/Math.max(w,h),dw=Math.round(w*s),dh=Math.round(h*s);
  const padX=Math.floor((size-dw)/2),padY=Math.floor((size-dh)/2),n=size*size;
  const x=new Float32Array(3*n).fill(114/255);
  const bg=custom?null:blur(a,w,h,30*w/640),mom=custom?null:blur(a.map(n=>n*n),w,h,30*w/640);
  for(let y=0;y<dh;y++)for(let u=0;u<dw;u++){
    const i=Math.min(h-1,Math.floor((y+.5)*h/dh))*w+Math.min(w-1,Math.floor((u+.5)*w/dw));
    x[(y+padY)*size+u+padX]=custom?clamp(a[i],255)/255:clamp(120+45*(a[i]-bg[i])/Math.sqrt(Math.max(100,mom[i]-bg[i]**2)),255)/255;
  }
  x.copyWithin(n,0,n);x.copyWithin(2*n,0,n);
  const input=new ort.Tensor('float32',x,[1,3,size,size]);
  const results=await session.run({[session.inputNames[0]]:input});
  const output=checkDetectorOutput(results[session.outputNames[0]],metadata.classes);
  const data=output.data,count=output.dims[2],candidates=[],boxes=[];
  for(let i=0;i<count;i++){
    const score=Math.max(...metadata.implantClasses.map(c=>data[i+(4+c)*count]));
    if(!Number.isFinite(score)||score<.10||score>1)continue;
    const x=(data[i]-padX)/s,y=(data[i+count]-padY)/s,dx=data[i+2*count]/s/2,dy=data[i+3*count]/s/2;
    if(![x,y,dx,dy].every(Number.isFinite)||dx<=0||dy<=0)continue;
    const xyxy=[x-dx,y-dy,x+dx,y+dy].map((v,k)=>Math.round(clamp(v,k%2?h:w)));
    if(xyxy[2]>xyxy[0]&&xyxy[3]>xyxy[1])candidates.push({score,xyxy});
  }
  for(const candidate of candidates.sort((a,b)=>b.score-a.score)){
    const [x,y,r,b]=candidate.xyxy;
    if(boxes.some(({xyxy:[l,t,u,v]})=>{
      const common=Math.max(0,Math.min(r,u)-Math.max(x,l))*Math.max(0,Math.min(b,v)-Math.max(y,t));
      return common/((r-x)*(b-y)+(u-l)*(v-t)-common)>.45;
    }))continue;
    boxes.push(candidate);if(boxes.length===8)break;
  }
  return boxes;
}
// Segment the bright connected component and fit its principal axis.
function landmarks(gray,w,h,box,tooth,trial=-1){
  let [x,y,r,b]=box;
  const W=r-x,H=b-y;
  if(Math.min(W,H)<10)return null;
  const shift=trial%4;
  if(trial>=0){x=clamp(x+Math.round([1,-1,0,0][shift]*W*.025),w-W);y=clamp(y+Math.round([0,0,1,-1][shift]*H*.025),h-H);}
  const gamma=trial<0?1:.85+.075*Math.floor(trial/4);
  const pixel=(i,j)=>{
    const k=clamp(Math.round(j),h-1)*w+clamp(Math.round(i),w-1);
    const a=gray[k];
    return trial<0?a:clamp(255*(a/255)**gamma+2*Math.sin(k*71+trial),255);
  };
  const freq=new Uint32Array(256),mask=new Uint8Array(W*H);let sum=0;
  for(let i=0;i<mask.length;i++){
    const v=Math.floor(pixel(x+i%W,y+Math.floor(i/W)));mask[i]=v;freq[v]++;sum+=v;
  }
  let threshold=0,best=0,lower=0,amount=0;
  for(let i=0;i<256;i++){
    lower+=i*freq[i];amount+=freq[i];
    if(amount&&amount<mask.length){
      const separation=amount*(mask.length-amount)*(lower/amount-(sum-lower)/(mask.length-amount))**2;
      if(separation>best){best=separation;threshold=i;}
    }
  }
  const queue=[Math.floor(H/2)*W+Math.floor(W/2)],points=[];
  let sx=0,sy=0,xx=0,xy=0,yy=0;
  while(queue.length){
    const i=queue.pop();if(mask[i]<=threshold)continue;
    mask[i]=0;
    const u=i%W,v=Math.floor(i/W);points.push([u,v]);
    sx+=u;sy+=v;xx+=u*u;xy+=u*v;yy+=v*v;
    if(u)queue.push(i-1);if(u<W-1)queue.push(i+1);
    if(v)queue.push(i-W);if(v<H-1)queue.push(i+W);
  }
  const n=points.length;if(n<W*H*.15||n>W*H*.85)return null;
  const theta=.5*Math.atan2(2*(xy-sx*sy/n),xx-yy-(sx*sx-sy*sy)/n);
  const sign=Math.sign(Math.sin(theta))*('34'.includes(tooth[0])?1:-1);
  const ax=sign*Math.cos(theta),ay=sign*Math.sin(theta),ux=Math.abs(ay),uy=-ax*Math.sign(ay);
  if(Math.abs(ay)<.3)return null;
  const local=points.map(([u,v])=>[(u-sx/n)*ux+(v-sy/n)*uy,(u-sx/n)*ax+(v-sy/n)*ay]);
  const depth=local.map(pt=>pt[1]).sort((a,b)=>a-b);
  const start=depth[Math.floor(.006*n)],len=depth[Math.floor(.994*n)]-start;
  const near=local.filter(pt=>pt[1]>start+.08*len&&pt[1]<start+.33*len).map(t=>t[0]).sort((a,b)=>a-b);
  if(near.length<10||len<15)return null;
  const left=near[Math.floor(.02*near.length)],right=near[Math.floor(.98*near.length)];
  const point=(u,v)=>[x+sx/n+ux*u+ax*(v+start),y+sy/n+uy*u+ay*(v+start)];
  const marks=[point(left,0),point(right,0),point((left+right)/2,len)],traces=[];
  for(const side of [-1,1]){
    const edge=side<0?left:right,delta=Math.max(2,.045*len);
    const scores=Array.from({length:20},(_,k)=>{
      const offset=edge+side*(right-left)*(.1+.7*k/19);
      return Array.from({length:65},(_,j)=>{
        const t=(j-21)*len/120;
        return {offset,t,value:pixel(...point(offset,t+delta))-pixel(...point(offset,t-delta))};
      });
    });
    const init=scores[0].map((cell,j)=>({...cell,value:scores.slice(0,5).reduce((a,row)=>a+row[j].value,0)/5})).sort((a,b)=>b.value-a.value)[0];
    if(init.value<6)return {points:marks.slice(0,3),traces:[]};
    let last=init.t;marks.push(point(edge,last));
    traces.push(scores.map(row=>{
      const weight=c=>c.value-1.3*Math.abs(c.t-last)*120/len;
      const best=row.reduce((a,b)=>weight(b)>weight(a)?b:a);last=best.t;return point(best.offset,last);
    }));
  }
  return {points:marks,traces};
}
function stageOf(name){
  const s=name.toLowerCase().replace(/[^a-z0-9]/g,'');
  return [/preop|preoperative/,/imdt|immed|day0|postop0/,/oneweek|week1|1w/,/onemonth|month1|1m/,/threemonth|month3|3m/,/sixmonth|month6|6m/].findIndex(re=>re.test(s));
}
async function analyzeFile(file,meta,slot){
  const raw=await readImage(file),modelCanvas=canvasAt(640,Math.max(1,Math.round(640*raw.height/raw.width)));
  if(modelCanvas.height>2400)throw Error('Unusual aspect ratio. Crop the image first.');
  const w=640,h=modelCanvas.height;
  modelCanvas.getContext('2d').drawImage(raw,0,0,w,h);
  const pixels=grayscale(modelCanvas),gray=blur(pixels,w,h,2);
  const model=modelFor(meta.detector);
  const threshold=confidenceThreshold(meta.confidence);
  let candidates=[],inferenceError=null;
  try{candidates=await infer(model===BUNDLED_MODEL?gray:pixels,w,h,meta.detector);}catch(err){inferenceError=String(err.message||err);}
  const boxes=candidates.filter(b=>b.score>=acceptanceThreshold(threshold));
  const hint=boxes.length===1?landmarks(gray,w,h,boxes[0].xyxy,meta.tooth):null;
  let stability=null;
  if(meta.stability==='yes'&&hint?.points.length===5){
    const level=m=>m&&measure({points:m.points,tooth:meta.tooth,length:10,orientation:'left'});
    const base=level(hint);
    if(base){
      let passed=0,valid=0;
      for(let i=0;i<20;i++){
        const v=level(landmarks(gray,w,h,boxes[0].xyxy,meta.tooth,i));
        if(v){valid++;if(Math.abs(v.mesial-base.mesial)<=.2&&Math.abs(v.distal-base.distal)<=.2)passed++;}
      }
      stability={passed,valid,total:20,tolerance:.02};
    }
  }
  const scale=([x,y])=>[x*raw.width/w,y*raw.height/h];
  if(hint){hint.points=hint.points.map(scale);hint.traces=hint.traces.map(trace=>trace.map(scale));}
  const original=raw.toDataURL('image/png'),ctx=raw.getContext('2d');
  const digest=await crypto.subtle.digest('SHA-256',ctx.getImageData(0,0,raw.width,raw.height).data);
  const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  for(const box of candidates){
    const [x,y]=scale(box.xyxy),[r,b]=scale(box.xyxy.slice(2));
    box.xyxy=[x,y,r,b];if(box.score<threshold)continue;ctx.strokeStyle=box.score>=acceptanceThreshold(threshold)?'#15eaca':'#ffbe55';ctx.lineWidth=Math.max(2,raw.width/260);ctx.strokeRect(x,y,r-x,b-y);
  }
  return {name:file.name,slot,stage:slot,site:meta.tooth,length:meta.length,diameter:meta.diameter||'',model:structuredClone(model),threshold,candidates,boxes,hint,stability,inferenceError,hash,original,overlay:candidates.some(b=>b.score>=threshold)?raw.toDataURL():original};
}
async function processFiles(inputs,meta){
  const files=[];let total=0;
  for(const f of inputs){
    if(f.size>64000000)throw Error('Maximum input size is 64 MB.');
    if(/\.zip$/i.test(f.name)){
      const contents=fflate.unzipSync(new Uint8Array(await f.arrayBuffer()),{filter:item=>{
        if(!/\.(pdf|png|jpe?g|bmp)$/i.test(item.name)||item.name.includes('__MACOSX'))return false;
        total+=item.originalSize;if(total>64000000)throw Error('Archive exceeds 64 MB.');return true;
      }});
      for(const [filename,data] of Object.entries(contents))files.push(new File([data],filename.split('/').pop()));
    }else files.push(f);
  }
  if(files.length<1||files.length>5)throw Error('Choose one to five radiographs.');
  if(meta.visit!=='-1'&&files.length!==1)throw Error('Select one image for an explicit visit.');
  const slots=files.map(f=>meta.visit==='-1'?stageOf(f.name):Number(meta.visit));
  if(slots.includes(0))throw Error('Choose postoperative radiographs only. Remove preoperative files from this batch.');
  if(slots.includes(-1)||new Set(slots).size!==slots.length)throw Error('Unable to match visit names. Add one image and choose the visit.');
  const result=[];
  for(const [i,f] of files.entries()){
    const tooth=f.name.match(/\biopa[ _-]+(\d{2})\b/i)?.[1];
    if(tooth&&tooth!==meta.tooth)throw Error('Tooth number differs from filename.');
    result.push(await analyzeFile(f,meta,slots[i]));
  }
  return result;
}
