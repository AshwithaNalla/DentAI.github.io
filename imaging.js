// Read-only visualization. No edits to the patient record or detector outputs.
(()=>{
  const dialog=$('imaging'),canvas=$('imCanvas'),ctx=canvas.getContext('2d');
  const yaw=$('imYaw'),tilt=$('imTilt'),zoom=$('imZoom'),visit=$('imVisit');
  const arch=dentalArch(canvas),jaw=$('imJaw'),other=$('imOther');
  const layout=[...$('imLayout').children],filters=[...$('imFilters').children];
  let scans=[],volume,drag,frame,loadId=0,mode=0,selectedSite=0;
  const sources=new Map();
  function view(i){
    mode=i;
    layout.forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
    $('imPlane').hidden=![0,1,4].includes(i);
    $('imSecond').hidden=i!==4;
    $('imSpace').hidden=![0,2,5].includes(i);
    $('imMpr').hidden=i!==3;
    $('imVolume').hidden=i!==3&&i!==5;
    $('imFilters').hidden=$('imPlane').hidden;
    $('imChart').hidden=i===3||i===5;
    $('imKind').textContent=i===5?'3D volume projection':'3D Dental Arch';
    jaw.hidden=i===5;
    $('imReturn').hidden=!volume||i===5;
    $('imNote').textContent=i===5?'Sampled volume in file coordinates · Orientation unverified':'Drag to rotate or select a tooth. Illustrative model only · No patient anatomy reconstructed.';
    if(i===4)showScan(other);
    reset();
  }
  layout.forEach((b,i)=>b.onclick=()=>view(i));
  function reset(){
    yaw.value=mode===5?25:0;tilt.value=mode===5?20:[48,-48,10][jaw.selectedIndex];zoom.value=100;redraw();
  }
  function redraw(){
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(render);
  }
  function render(){
    if(mode!==5){arch.render(+yaw.value,+tilt.value,+zoom.value,jaw.selectedIndex,selectedSite);return;}
    const data=volume;
    const {width:w,height:h}=canvas;
    ctx.clearRect(0,0,w,h);
    if(!data)return;
    const a=yaw.value*Math.PI/180,b=tilt.value*Math.PI/180;
    const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
    const k=zoom.value*4.5,points=data.points;
    const pixels=new Uint8Array(w*h);
    const radius=Math.max(1,Math.round(k*data.spacing*.6));
    for(let i=0;i<points.length;i+=4){
      const x=points[i],y=points[i+1],z=points[i+2];
      const u=Math.round(w/2+k*(ca*x-sa*y));
      const v=Math.round(h/2+k*(cb*(sa*x+ca*y)-sb*z));
      const value=points[i+3];
      for(let j=Math.max(0,v-radius);j<=Math.min(h-1,v+radius);j++){
        for(let l=Math.max(0,u-radius);l<=Math.min(w-1,u+radius);l++){
          const pos=j*w+l;
          if(value>pixels[pos])pixels[pos]=value;
        }
      }
    }
    const bitmap=ctx.createImageData(w,h),rgb=bitmap.data;
    for(let i=0;i<pixels.length;i++){
      const t=pixels[i];if(!t)continue;
      rgb[i*4]=t*.85;rgb[i*4+1]=t;rgb[i*4+2]=Math.min(255,t*1.08+10);rgb[i*4+3]=255;
    }
    ctx.putImageData(bitmap,0,0);
  }
  // Single-file NIfTI-1. Read scalar samples only, ignoring extensions and descriptive fields.
  function readVolume(buffer){
    const d=new DataView(buffer);
    const invalid=()=>{throw Error('Use a valid, uncompressed 3D NIfTI-1 .nii file.');};
    if(buffer.byteLength<352)invalid();
    const le=d.getInt32(0,true)===348;
    const short=i=>d.getInt16(i,le),float=i=>d.getFloat32(i,le);
    if(d.getInt32(0,le)!==348||d.getUint32(344)!==0x6e2b3100||short(40)!==3)invalid();
    const dims=[short(42),short(44),short(46)],spacing=[float(80),float(84),float(88)];
    const format={2:['getUint8',1],4:['getInt16',2],16:['getFloat32',4],512:['getUint16',2]}[short(70)];
    if(!format)throw Error('Supported voxels are uint8, int16, uint16 and float32.');
    const [read,bytes]=format,offset=float(108),[nx,ny,nz]=dims;
    if(short(72)!==bytes*8||dims.some(n=>n<2)||spacing.some(n=>!Number.isFinite(n)||n<=0)||
       !Number.isInteger(offset)||offset<352||offset+nx*ny*nz*bytes>buffer.byteLength)invalid();
    const largest=Math.max(...dims.map((n,i)=>n*spacing[i]));
    const steps=dims.map(n=>Math.ceil(n/96));
    const samples=new Float32Array(dims.reduce((s,n,i)=>s*Math.ceil(n/steps[i]),1)*4);
    let min=Infinity,max=-Infinity,i=0;
    const slope=float(112)||1,intercept=float(112)?float(116):0;
    for(let z=0;z<nz;z+=steps[2])for(let y=0;y<ny;y+=steps[1])for(let x=0;x<nx;x+=steps[0]){
      const v=d[read](offset+bytes*(x+nx*(y+ny*z)),le)*slope+intercept;
      if(!Number.isFinite(v))continue;
      min=Math.min(min,v);max=Math.max(max,v);
      samples[i++]=(x-(nx-1)/2)*spacing[0]/largest;
      samples[i++]=(y-(ny-1)/2)*spacing[1]/largest;
      samples[i++]=(z-(nz-1)/2)*spacing[2]/largest;
      samples[i++]=v;
    }
    if(!(max>min))throw Error('The volume has no usable intensity range.');
    for(let j=3;j<i;j+=4)samples[j]=255*(samples[j]-min)/(max-min);
    return {points:samples.subarray(0,i),spacing:1/96,dims,pitch:spacing,
      voxel(x,y,z){
        const v=d[read](offset+bytes*(x+nx*(y+ny*z)),le)*slope+intercept;
        return (v-min)*255/(max-min);
      }};
  }
  function slices(){
    const holder=$('imSlices');holder.replaceChildren();
    const {dims,pitch,voxel}=volume;
    $('imMprNote').textContent=dims.join(' × ')+' voxels · Orthogonal file planes. Patient orientation unverified. No linkage to the selected X-ray.';
    for(const [a,b,c] of [[0,1,2],[0,2,1],[1,2,0]]){
      const panel=document.createElement('div'),label=document.createElement('label'),range=document.createElement('input');
      const image=document.createElement('canvas'),out=document.createElement('strong');
      const name='XYZ'[a]+'–'+'XYZ'[b];
      range.type='range';range.min=1;range.max=dims[c];range.value=Math.ceil(dims[c]/2);
      range.setAttribute('aria-label',name+' slice');
      const scale=480/Math.max(dims[a]*pitch[a],dims[b]*pitch[b]);
      image.width=Math.max(1,Math.round(dims[a]*pitch[a]*scale));
      image.height=Math.max(1,Math.round(dims[b]*pitch[b]*scale));
      function draw(){
        out.textContent=name+' · '+range.value+' / '+dims[c];
        const g=image.getContext('2d'),map=g.createImageData(image.width,image.height),p=[];
        p[c]=+range.value-1;
        for(let j=0;j<image.height;j++)for(let i=0;i<image.width;i++){
          p[a]=Math.floor(i*dims[a]/image.width);p[b]=Math.floor(j*dims[b]/image.height);
          const n=(j*image.width+i)*4;
          map.data[n]=map.data[n+1]=map.data[n+2]=voxel(...p);map.data[n+3]=255;
        }
        g.putImageData(map,0,0);
      }
      range.oninput=draw;label.append(out,range);panel.append(image,label);holder.append(panel);draw();
    }
  }
  // Contrast-limited adaptive histogram equalization with interpolated tile maps.
  function clahe(gray,w,h){
    const nx=Math.min(w,8),ny=Math.min(h,8),maps=[];
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
      const bins=new Uint32Array(256);
      const x0=Math.floor(i*w/nx),x1=Math.floor((i+1)*w/nx),y0=Math.floor(j*h/ny),y1=Math.floor((j+1)*h/ny);
      const count=(x1-x0)*(y1-y0),limit=Math.max(1,Math.round(count*2/256));
      let excess=0,sum=0;
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(++bins[gray[y*w+x]]>limit)excess++;
      maps.push(Float32Array.from(bins,n=>(sum+=Math.min(n,limit)+excess/256)*255/count));
    }
    const result=new Uint8ClampedArray(gray.length);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=Math.min(nx-1,Math.max(0,(x+.5)*nx/w-.5)),v=Math.min(ny-1,Math.max(0,(y+.5)*ny/h-.5));
      const i=Math.floor(u),j=Math.floor(v),t=gray[y*w+x];
      const row=k=>maps[k*nx+i][t]*(1-u+i)+maps[k*nx+Math.min(i+1,nx-1)][t]*(u-i);
      result[y*w+x]=row(j)*(1-v+j)+row(Math.min(j+1,ny-1))*(v-j);
    }
    return result;
  }
  const on=i=>filters[i].getAttribute('aria-pressed')==='true';
  filters.forEach((button,i)=>{
    button.setAttribute('aria-pressed',i>=3);
    button.onclick=()=>{
      button.setAttribute('aria-pressed',!on(i));
      showScan(visit);if(mode===4)showScan(other);
    };
  });
  const toothOf=r=>Number(r&&(marks.get(r.hash)?.tooth||r.site));
  function selectSite(site){
    selectedSite=+site||0;
    $('imSite').textContent=selectedSite?'FDI '+site:'Select a tooth';
    for(const b of $('imTeeth').children){
      b.setAttribute('aria-pressed',Number(b.textContent)===selectedSite);
      b.classList.toggle('hasScan',scans.some(r=>toothOf(r)===Number(b.textContent)));
    }
    if(jaw.selectedIndex!==2&&site)jaw.selectedIndex=site<30?1:0;
    reset();
  }
  for(const q of [1,2,4,3])for(let i=1;i<=8;i++){
    const code=q*10+([1,4].includes(q)?9-i:i);
    const b=document.createElement('button');b.textContent=code;
    b.setAttribute('aria-label','FDI '+code);b.onclick=()=>selectSite(code);
    $('imTeeth').append(b);
  }
  jaw.onchange=()=>{if(jaw.selectedIndex!==2&&(selectedSite<30)!==(jaw.selectedIndex===1))selectSite(0);reset();};
  async function showScan(control){
    const panel=control.closest('.imPanel'),output=panel.querySelector('p'),base=panel.querySelector('canvas');
    const r=scans[+control.value],url=r?r.original:'example0.png';
    const token=Symbol();sources.set(control,token);
    panel.querySelector('svg')?.remove();base.width=1;output.textContent='Loading…';
    try{
      const img=new Image();img.src=url;await img.decode();if(sources.get(control)!==token)return;
      const w=base.width=img.naturalWidth,h=base.height=img.naturalHeight;
      const g=base.getContext('2d');g.drawImage(img,0,0);
      if(on(0)||on(1)||on(2)){
        const pixels=g.getImageData(0,0,w,h),d=pixels.data;
        let gray=Uint8ClampedArray.from(grayscale(base));
        if(on(0))gray=clahe(gray,w,h);
        for(let i=0;i<gray.length;i++){
          const t=on(2)?255-gray[i]:gray[i],k=i*4;
          d[k]=on(1)?2.6*t-240:t;d[k+1]=on(1)?255-Math.abs(1.9*t-285):t;d[k+2]=on(1)?255-Math.abs(2.2*t-155):t;
        }
        g.putImageData(pixels,0,0);
      }
      if(!r){output.textContent='Synthetic sample · No stored detections';return;}
      const m=marks.get(r.hash)||defaults(r),proposal=visiblePreview(r,m);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      const scale=560/w,H=h*scale;
      svg.setAttribute('viewBox','0 0 560 '+H);base.after(svg);
      const shown=candidateBoxes(r).filter((box,i)=>box.score>=confidenceThreshold(r.threshold)||i===Number(proposal?.index));
      if(on(3))for(const box of shown){
        const [x,y,right,bottom]=box.xyxy.map(n=>n*scale);
        const accepted=box.score>=acceptanceThreshold(r.threshold);
        const rect=document.createElementNS(svg.namespaceURI,'rect'),text=document.createElementNS(svg.namespaceURI,'text');
        for(const [key,value] of Object.entries({x,y,width:right-x,height:bottom-y,stroke:accepted?'#63eed7':'#ffbf58',fill:'none','stroke-dasharray':accepted?'none':'5 4','stroke-width':1.5}))rect.setAttribute(key,value);
        text.setAttribute('x',Math.min(x,430));text.setAttribute('y',bottom+19<H?bottom+16:Math.max(15,y-23));
        text.setAttribute('stroke','#08101e');text.setAttribute('stroke-width','3');text.setAttribute('paint-order','stroke');
        text.setAttribute('fill','white');text.setAttribute('font-size',13);
        text.textContent=(shown.length===1&&m.tooth?'Site FDI '+m.tooth:'Candidate')+' · '+(box.score*100).toFixed(2)+'%';
        svg.append(rect,text);
      }
      if(on(5))drawLandmarks(svg,proposal?{...m,points:proposal.points,edited:false}:m,proposal?{hint:proposal}:r,pt=>pt.map(n=>n*scale),false);
      const alerts=[];
      if(on(4)){
        if(!acceptedBoxes(r).length)alerts.push('No accepted detection');
        if(!m.verified)alerts.push('Manual review required');
        if(!measure(m))alerts.push('Incomplete measurement');
      }
      output.textContent='Recorded site '+(m.tooth||'unknown')+' · '+(proposal&&on(5)?'Preview only · ':'')+scoreText(r)+(alerts.length?' ⚠ '+alerts.join(' · '):'')+(on(1)?' · False color shows brightness only':'');
    }catch{if(sources.get(control)===token)output.textContent='Unable to display radiograph.';}
  }
  $('imagingOpen').onclick=()=>{
    scans=state?postoperative(all()):[];
    for(const c of [visit,other])c.replaceChildren(...(scans.length?scans.map((r,i)=>new Option('Set '+setNumber(r)+' · '+(labels[r.stage]||r.name),i)):[new Option('Synthetic example','0')]));
    visit.value=String(Math.max(0,scans.indexOf(panes[0]?.current)));
    other.value=String(Math.max(0,scans.indexOf(panes[1]?.current)));
    layout[4].disabled=scans.length<2;
    $('imError').textContent='';
    dialog.showModal();selectSite(toothOf(scans[+visit.value]));view(0);showScan(visit);
  };
  visit.onchange=()=>{selectSite(toothOf(scans[+visit.value]));showScan(visit);};
  other.onchange=()=>showScan(other);
  $('imReset').onclick=reset;
  for(const c of [yaw,tilt,zoom])c.oninput=redraw;
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,+yaw.value,+tilt.value];};
  canvas.onpointermove=e=>{
    if(!drag)return;
    yaw.value=((drag[2]+e.clientX-drag[0]+540)%360)-180;
    tilt.value=drag[3]+(drag[1]-e.clientY)*.5;redraw();
  };
  canvas.onpointerup=e=>{
    if(mode!==5&&drag&&Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<4){
      const id=arch.pick(e);if(id)selectSite(id);
    }
  };
  canvas.onlostpointercapture=()=>drag=null;
  $('imImport').onclick=()=>$('imFile').click();
  const emptyNote=$('imMprNote').textContent;
  function clearVolume(){
    volume=null;$('imSlices').replaceChildren();$('imMprNote').textContent=emptyNote;$('imReturn').hidden=true;
  }
  $('imFile').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    e.target.value='';const id=++loadId;
    clearVolume();view(3);$('imError').textContent='Reading local volume…';
    try{
      if(file.size>256*1024*1024)throw Error('Choose a volume up to 256 MB.');
      const buffer=await file.arrayBuffer();if(id!==loadId)return;
      volume=readVolume(buffer);slices();view(3);$('imError').textContent='';
    }catch(err){if(id===loadId)$('imError').textContent=err.message;}
  };
  $('imReturn').onclick=()=>view(5);
  dialog.onclose=()=>{
    ++loadId;cancelAnimationFrame(frame);sources.clear();
    scans=[];drag=null;clearVolume();ctx.clearRect(0,0,canvas.width,canvas.height);
  };
})();
