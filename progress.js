// Longitudinal review uses stored native coordinates. Registration is display only.
const studyMath=(()=>{
  function axis(points){
    const [a,b,tip]=points;
    const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
    return {x,y,length:Math.hypot(tip[0]-x,tip[1]-y),angle:Math.atan2(tip[1]-y,tip[0]-x)};
  }
  function fit(base,next,w,h,W,H){
    const a=axis(base),b=axis(next),angle=a.angle-b.angle,scale=a.length/b.length;
    const x=b.x-W/2,y=b.y-H/2,c=Math.cos(angle),s=Math.sin(angle);
    return [(a.x-w/2-scale*(c*x-s*y))*100/w,(a.y-h/2-scale*(s*x+c*y))*100/h,
      Math.atan2(s,c)*180/Math.PI,scale*100*W/w];
  }
  // Normalized cross-correlation over a central patch in width-normalized images.
  function register(a,b,w,h,H){
    let best=-Infinity,result;
    function test(dx,dy,deg,size,stride){
      const ang=deg*Math.PI/180,c=Math.cos(ang)*100/size,s=Math.sin(ang)*100/size;
      let n=0,X=0,Y=0,XX=0,YY=0,XY=0,total=0;
      for(let y=Math.floor(h*.17);y<h*.83;y+=stride)for(let x=Math.floor(w*.17);x<w*.83;x+=stride){
        total++;
        const u=x-w/2-dx,v=y-h/2-dy;
        const i=Math.round(c*u+s*v+w/2),j=Math.round(-s*u+c*v+H/2);
        if(i<0||j<0||i>=w||j>=H)continue;
        const A=a[y*w+x],B=b[j*w+i];
        n++;X+=A;Y+=B;XX+=A*A;YY+=B*B;XY+=A*B;
      }
      if(n<total*.85||n<20)return;
      const den=Math.sqrt((n*XX-X*X)*(n*YY-Y*Y));
      if(den>0&&(n*XY-X*Y)/den>best){best=(n*XY-X*Y)/den;result=[dx,dy,deg,size];}
    }
    for(let x=-16;x<=16;x+=4)for(let y=-16;y<=16;y+=4)
      for(let angle=-12;angle<=12;angle+=4)for(const scale of [90,100,110])test(x,y,angle,scale,3);
    if(!result)return null;
    const [x,y,r,k]=result;best=-Infinity;result=null;
    for(let i=x-2;i<=x+2;i++)for(let j=y-2;j<=y+2;j++)
      for(let angle=r-2;angle<=r+2;angle++)for(let z=k-5;z<=k+5;z+=2.5)test(i,j,angle,z,2);
    if(!result||best<=0)return null;
    return [result[0]*100/w,result[1]*100/h,result[2],result[3]];
  }
  return {fit,register};
})();

(()=>{
  const dialog=$('progressDialog'),tabs=[...$('studyTabs').children],set=$('studySet');
  const keys=['mesial','distal','mean'],names=['Mesial','Distal','Mean'];
  const mm=n=>Number.isFinite(n)?roundMM(n):'—';
  const title=i=>i===1?'Immediate post-op':labels[i];
  const reading=r=>r&&(marks.get(r.hash)||defaults(r));
  const verified=r=>reading(r)?.verified?measure(reading(r)):null;
  let slots=[],selectedStage=1,mode=0,token=0,images;
  const current=()=>slots[selectedStage];
  function cellRow(parent,values,stage){
    const row=parent.insertRow();
    if(stage===selectedStage)row.className='chosen';
    for(const value of values)row.insertCell().textContent=value;
  }
  function timeline(){
    const holder=$('visitTimeline');holder.replaceChildren();
    slots.slice(1).forEach((r,i)=>{
      const b=document.createElement('button'),status=document.createElement('span');
      b.textContent=title(i+1);
      b.disabled=!r;b.setAttribute('aria-pressed',selectedStage===i+1);
      status.textContent=!r?(i===4?'Optional':'Missing'):verified(r)?'Verified':'Needs review';
      if(r){
        const img=new Image();img.alt='';img.src=r.original;b.prepend(img);
        b.onclick=()=>{selectedStage=i+1;render();};
      }
      b.append(status);holder.append(b);
    });
  }
  function chooseSet(){
    slots=Array(6).fill(null);
    for(const r of postoperative(setsOf(state)[+set.value]))slots[r.slot??r.stage]=r;
    selectedStage=Math.max(1,slots.findLastIndex(Boolean));
    render();
  }
  function render(){
    token++;images=null;
    timeline();
    ['trendPanel','alignPanel','pairPanel'].forEach((id,i)=>{
      $(id).hidden=i!==mode;tabs[i].setAttribute('aria-pressed',mode===i);
    });
    $('studyNote').textContent='Display precision is 0.01 mm. Missing or unverified readings are excluded from trends.';
    if(mode===0)trend();
    if(mode===1)align();
    if(mode===2)comparison();
  }
  function trend(){
    const delta=$('trendMode').selectedIndex===1;
    const site=reading(current())?.tooth;
    const data=slots.slice(1).map(r=>{
      const m=reading(r),v=verified(r);
      if(!v||m.tooth!==site)return {};
      const change=r===slots[1]?{mesial:0,distal:0,mean:0}:baselineChange(state,r,m,v,marks);
      return {v,change};
    });
    const rows=$('trendRows');rows.replaceChildren();
    data.forEach(({v,change},i)=>cellRow(rows,[title(i+1),...keys.map(k=>mm(v?.[k])),mm(change?.mean)],i+1));
    const points=data.map(entry=>delta?entry.change:entry.v);
    const values=points.flatMap(p=>p?keys.map(k=>p[k]):[]);
    const plot=$('trendPlot');plot.replaceChildren();
    if(!values.length){
      plot.textContent=!current()?'This set has no postoperative X-rays.':delta?'Verify the immediate postoperative baseline and the follow-up for the same tooth.':'No verified readings for this tooth yet. Confirm landmarks and calibration in Implant review.';
      return;
    }
    const lo=Math.min(0,...values)-.25,hi=Math.max(0,...values)+.25;
    const x=i=>95+i*150,y=n=>175-(n-lo)*145/(hi-lo);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 780 220');
    function add(tag,attrs,text){
      const el=document.createElementNS(svg.namespaceURI,tag);
      for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
      if(text)el.textContent=text;
      svg.append(el);
    }
    for(let i=0;i<=4;i++){
      const v=lo+(hi-lo)*i/4;
      add('line',{x1:65,x2:750,y1:y(v),y2:y(v),stroke:'#d7e5ed'});
      add('text',{x:7,y:y(v)+5},mm(v));
      add('text',{x:x(i),y:202,'text-anchor':'middle'},title(i+1));
    }
    keys.forEach((key,k)=>{
      const color=['#006c63','#ab5010','#4158b6'][k];
      add('text',{x:80+k*125,y:15,fill:color,'font-weight':700},names[k]);
      points.forEach((p,i)=>{
        if(!p)return;
        if(points[i-1])add('line',{x1:x(i-1),x2:x(i),y1:y(points[i-1][key]),y2:y(p[key]),stroke:color,'stroke-width':2});
        add('circle',{cx:x(i),cy:y(p[key]),r:i+1===selectedStage?6:4,fill:color});
      });
    });
    plot.append(svg);
    $('studyNote').textContent='FDI '+site+' · Visits are equally spaced. Lines stop at missing readings. Change is follow-up minus immediate post-op. Two decimals indicate display precision only.';
  }
  function comparison(){
    const r=current(),m=reading(r),select=$('pairSession');
    const refs=r?referenceHistory.get(r.hash+'/'+m.tooth)||[]:[];
    $('pairTitle').textContent=r?title(selectedStage)+' · FDI '+m.tooth:'No scan selected';
    select.replaceChildren(...refs.map((ref,i)=>new Option(ref.examiner+' · '+ref.session+' · '+ref.tool,i)));
    if(!refs.length)select.add(new Option('No reference sessions',''));
    select.disabled=!refs.length;
    select.onchange=()=>{
      const ref=refs[+select.value],manual=ref&&{...ref,mean:(ref.mesial+ref.distal)/2};
      const ai=r&&String(m.tooth)===String(r.site)?originalMeasurement(r):null;
      const final=verified(r),rows=$('pairRows');rows.replaceChildren();
      keys.forEach((k,i)=>cellRow(rows,[names[i],mm(ai?.[k]),mm(final?.[k]),mm(manual?.[k]),ai&&manual?mm(ai[k]-manual[k]):'—']));
      $('pairNote').textContent=(!ai?'No original AI measurement for this site. Preview markers are excluded. ':'')+
        (!manual?'Record an independent reading in Blinded review or Reference check.':ai?'Mean absolute error across the two sides: '+mm((Math.abs(ai.mesial-manual.mesial)+Math.abs(ai.distal-manual.distal))/2)+' mm.':'');
    };
    select.onchange();
  }
  const controls=[...$('alignControls').querySelectorAll('input')];
  function paint(){
    if(!images)return;
    const [a,b]=images,[alpha,x,y,angle,size]=controls.map(c=>+c.value);
    controls.forEach((c,i)=>c.previousElementSibling.value=c.value+(i===3?'°':'%'));
    const canvas=$('alignCanvas'),g=canvas.getContext('2d'),{width:w,height:h}=canvas;
    g.clearRect(0,0,w,h);
    g.drawImage(a,0,0,w,h);
    g.save();g.globalAlpha=alpha/100;g.translate(w*(.5+x/100),h*(.5+y/100));
    g.rotate(angle*Math.PI/180);g.scale(size*w/(100*b.width),size*w/(100*b.width));
    g.drawImage(b,-b.width/2,-b.height/2);g.restore();
  }
  function apply(params){
    controls.forEach((c,i)=>c.value=i?params[i-1]:50);
    paint();
  }
  function reduced(img){
    const c=canvasAt(112,Math.max(1,Math.round(img.height*112/img.width)));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    return {data:grayscale(c),h:c.height};
  }
  async function align(){
    const run=++token,base=slots[1],next=current(),msg=$('alignMessage');
    $('alignBody').hidden=true;$('autoAlign').disabled=true;
    $('alignTitle').textContent='Immediate post-op ↔ '+title(selectedStage);
    if(!base||!next||base===next){msg.textContent='Select a follow-up with an immediate postoperative baseline in the same set.';return;}
    if(!reading(base).tooth||reading(base).tooth!==reading(next).tooth){msg.textContent='Alignment requires matching FDI sites.';return;}
    msg.textContent='Aligning original images…';
    try{
      const pair=await Promise.all([base,next].map(async r=>{const img=new Image();img.src=r.original;await img.decode();return img;}));
      if(run!==token)return;
      const [a,b]=pair;images=pair;
      const c=$('alignCanvas');c.width=Math.min(1400,a.width);c.height=Math.round(c.width*a.height/a.width);
      const axes=verified(base)&&verified(next);
      let fit;
      if(axes)fit=studyMath.fit(reading(base).points,reading(next).points,a.width,a.height,b.width,b.height);
      else{
        const A=reduced(a),B=reduced(b);
        fit=studyMath.register(A.data,B.data,112,A.h,B.h);
      }
      if(fit?.some((n,i)=>!Number.isFinite(n)||n<+controls[i+1].min||n>+controls[i+1].max))fit=null;
      msg.textContent=!fit?'No usable automatic fit. Adjust the overlay manually.':axes?'Aligned using the verified platform midpoints and implant axes.':'Experimental intensity alignment · Check for mismatched anatomy or grid lines before interpreting.';
      $('autoAlign').disabled=false;$('alignBody').hidden=false;
      apply(fit||[0,0,0,100]);
    }catch{if(run===token)msg.textContent='Could not align these scans.';}
  }
  controls.forEach(c=>c.oninput=paint);
  $('alignReset').onclick=()=>{apply([0,0,0,100]);$('alignMessage').textContent='Manual overlay · Images centered at equal display width.';};
  $('autoAlign').onclick=align;
  tabs.forEach((b,i)=>b.onclick=()=>{mode=i;render();});
  $('trendMode').onchange=trend;set.onchange=chooseSet;
  $('progressOpen').onclick=()=>{
    if(!state){alert('Open a patient first.');return;}
    $('studyPatient').textContent=state.sample?'Synthetic practice only':state.code+' · '+state.patient;
    set.replaceChildren(...setsOf(state).map((rows,i)=>new Option('Set '+(i+1)+' · '+visitCount(rows)+' visits',i)));
    mode=0;$('trendMode').selectedIndex=0;chooseSet();dialog.showModal();
  };
  dialog.onclose=()=>{token++;images=null;};
})();

(()=>{
  const dialog=$('blindDialog'),form=$('blindForm'),img=$('blindImage'),stage=$('blindStage'),svg=$('blindSvg');
  const count=$('blindCount'),calInfo=$('blindCalInfo'),download=$('blindDownload'),msg=$('blindMessage'),body=$('blindBody');
  const refInput=$('blindRefMM'),bright=$('blindBright'),contrast=$('blindContrast'),zoomFit=$('blindZoomFit');
  const modeButtons=[...$('blindModes').querySelectorAll('[data-mode]')];
  const lineSpecs={cal:{color:'#38dec9',label:'CAL'},mesial:{color:'#ffbe55',label:'M'},distal:{color:'#70b5ff',label:'D'}};
  let queue=[],index=0,saved=0,w=0,h=0,zoom=1,panX=.5,panY=.5,activeMode='pan',hoverPt=null,dragPt=null,dragPan=null;
  let lines={cal:[],mesial:[],distal:[]},signs={mesial:1,distal:1};
  const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
  function shuffle(items){
    const copy=items.slice();
    for(let i=copy.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [copy[i],copy[j]]=[copy[j],copy[i]];
    }
    return copy;
  }
  function size(){
    const sw=stage.clientWidth||1,sh=stage.clientHeight||1;
    const fit=Math.min(sw/w,sh/h);
    return [w*fit*zoom,h*fit*zoom];
  }
  function scaleMMPerPx(){
    const ref=Number(refInput.value);
    const px=lines.cal.length===2?dist(lines.cal[0],lines.cal[1]):0;
    return ref>0&&ref<=100&&px>=2?ref/px:null;
  }
  function applyMeasurements(){
    const mmPerPx=scaleMMPerPx();
    calInfo.textContent=mmPerPx?'Scale: '+mmPerPx.toFixed(4)+' mm/px':lines.cal.length===2?'Enter calibration reference (mm)':'Calibrate: 2 pts + mm';
    if(!mmPerPx)return;
    for(const side of ['mesial','distal'])if(lines[side].length===2){
      form.elements[side].value=(signs[side]*dist(lines[side][0],lines[side][1])*mmPerPx).toFixed(2);
      if(!form.elements.tool.value)form.elements.tool.value='In-app blinded caliper';
    }
  }
  function drawCaliper(){
    svg.replaceChildren();
    if(!w||!h)return;
    const cw=stage.clientWidth,ch=stage.clientHeight,[sw,sh]=size(),mmPerPx=scaleMMPerPx();
    svg.setAttribute('viewBox','0 0 '+cw+' '+ch);
    const map=([x,y])=>[(x/w-panX)*sw+cw/2,(y/h-panY)*sh+ch/2];
    const add=(tag,attrs,text)=>{
      const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
      if(text)el.textContent=text;
      svg.append(el);
    };
    for(const [name,spec] of Object.entries(lineSpecs)){
      const pts=lines[name];
      if(!pts.length)continue;
      const p0=map(pts[0]),p1=pts[1]?map(pts[1]):(name===activeMode&&hoverPt?map(hoverPt):null);
      if(p1){
        add('line',{x1:p0[0],y1:p0[1],x2:p1[0],y2:p1[1],stroke:spec.color,'stroke-width':1.8,...(pts[1]?{}:{'stroke-dasharray':'5 4'})});
        let text=spec.label;
        if(pts[1]){
          if(name==='cal'&&Number(refInput.value)>0)text+=' '+Number(refInput.value).toFixed(2)+' mm';
          else if(name!=='cal'&&mmPerPx)text+=' '+(signs[name]*dist(pts[0],pts[1])*mmPerPx).toFixed(2)+' mm';
        }
        add('text',{x:(p0[0]+p1[0])/2+6,y:(p0[1]+p1[1])/2-6,fill:'white',stroke:'#08101e','stroke-width':3,'paint-order':'stroke','font-size':12,'font-weight':'bold'},text);
      }
      for(const pt of pts){
        const [cx,cy]=map(pt);
        add('circle',{cx,cy,r:4.5,fill:spec.color,stroke:'white','stroke-width':1});
      }
    }
  }
  function paintView(){
    if(!w||!h)return;
    const cw=stage.clientWidth,ch=stage.clientHeight,[sw,sh]=size();
    const clamp=(c,full,vis)=>{
      const margin=Math.min(.5,vis/(2*full));
      return Math.min(1-margin,Math.max(margin,c));
    };
    panX=clamp(panX,sw,cw);panY=clamp(panY,sh,ch);
    Object.assign(img.style,{width:sw+'px',height:sh+'px',transform:'translate('+(-100*panX)+'%,'+(-100*panY)+'%)'});
    zoomFit.textContent=Math.round(zoom*100)+'%';
    drawCaliper();
  }
  function resetView(){zoom=1;panX=panY=.5;paintView();}
  function zoomAt(ratio,x=.5,y=.5){
    if(!w||!h)return;
    const [sw,sh]=size(),old=zoom;
    zoom=Math.min(10,Math.max(1,old*ratio));
    panX+=(x-.5)*stage.clientWidth/sw*(1-old/zoom);
    panY+=(y-.5)*stage.clientHeight/sh*(1-old/zoom);
    paintView();
  }
  function setMode(next){
    activeMode=next;hoverPt=null;
    modeButtons.forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===next));
    stage.style.cursor=next==='pan'?'grab':'crosshair';
    drawCaliper();
  }
  function resetCaliper(keepPanMode=true){
    lines={cal:[],mesial:[],distal:[]};hoverPt=null;dragPt=null;dragPan=null;
    signs={mesial:1,distal:1};
    for(const [id,side] of [['blindSignM','mesial'],['blindSignD','distal']]){
      $(id).textContent='+';$(id).setAttribute('aria-pressed','false');
    }
    bright.value=contrast.value='100';
    img.style.filter='';
    if(!keepPanMode||activeMode!=='pan')setMode(keepPanMode?'pan':'cal');
    applyMeasurements();
    drawCaliper();
  }
  function imagePoint(e,clampBounds=false){
    const r=img.getBoundingClientRect();
    if(!r.width||!r.height)return null;
    let x=(e.clientX-r.left)*w/r.width,y=(e.clientY-r.top)*h/r.height;
    if(!clampBounds&&(x<0||x>=w||y<0||y>=h))return null;
    x=Math.min(w,Math.max(0,x));y=Math.min(h,Math.max(0,y));
    return [x,y];
  }
  function nearEndpoint(e){
    const r=img.getBoundingClientRect();
    if(!r.width||!r.height)return null;
    const order=[activeMode,'cal','mesial','distal'].filter((v,i,a)=>v!=='pan'&&a.indexOf(v)===i);
    for(const name of order){
      const list=lines[name];
      const i=list.findIndex(pt=>Math.hypot(r.left+pt[0]*r.width/w-e.clientX,r.top+pt[1]*r.height/h-e.clientY)<12);
      if(i>=0)return {list,i};
    }
    return null;
  }
  modeButtons.forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
  $('blindClearLines').onclick=()=>resetCaliper(true);
  $('blindZoomOut').onclick=()=>zoomAt(1/1.3);
  $('blindZoomIn').onclick=()=>zoomAt(1.3);
  zoomFit.onclick=resetView;
  stage.ondblclick=()=>{if(activeMode==='pan')resetView();};
  bright.oninput=contrast.oninput=()=>{img.style.filter='brightness('+bright.value+'%) contrast('+contrast.value+'%)';};
  $('blindResetImg').onclick=()=>{bright.value=contrast.value='100';bright.oninput();};
  refInput.oninput=()=>{applyMeasurements();drawCaliper();};
  for(const [id,side] of [['blindSignM','mesial'],['blindSignD','distal']])($(id).onclick=()=>{
    signs[side]*=-1;
    $(id).textContent=signs[side]>0?'+':'−';
    $(id).setAttribute('aria-pressed',signs[side]<0);
    const cur=form.elements[side].value;
    if(cur!==''&&Number.isFinite(Number(cur)))form.elements[side].value=(-Number(cur)).toFixed(2);
    applyMeasurements();drawCaliper();
  });
  stage.addEventListener('wheel',e=>{
    e.preventDefault();
    const r=stage.getBoundingClientRect();
    zoomAt(Math.exp(-Math.max(-120,Math.min(120,e.deltaY))*.003),(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
  },{passive:false});
  stage.onpointerdown=e=>{
    if(!w||!e.isPrimary||e.button!==0)return;
    const hit=nearEndpoint(e);
    if(hit){dragPt=hit;stage.setPointerCapture(e.pointerId);return;}
    if(activeMode==='pan'){dragPan=[e.clientX,e.clientY];stage.setPointerCapture(e.pointerId);return;}
    const pt=imagePoint(e);
    if(!pt)return;
    if(lines[activeMode].length!==1){lines[activeMode]=[pt];hoverPt=pt;}
    else{lines[activeMode].push(pt);hoverPt=null;applyMeasurements();}
    drawCaliper();
  };
  stage.onpointermove=e=>{
    if(!w||!e.isPrimary)return;
    if(dragPt){
      const pt=imagePoint(e,true);
      if(pt){dragPt.list[dragPt.i]=pt;applyMeasurements();drawCaliper();}
      return;
    }
    if(dragPan){
      const [sw,sh]=size();
      panX-=(e.clientX-dragPan[0])/sw;panY-=(e.clientY-dragPan[1])/sh;
      dragPan=[e.clientX,e.clientY];paintView();
      return;
    }
    if(activeMode!=='pan'&&lines[activeMode].length===1){hoverPt=imagePoint(e,true);drawCaliper();}
  };
  stage.onlostpointercapture=()=>{dragPt=null;dragPan=null;};
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(paintView).observe(stage);

  function showScan(){
    if(index>=queue.length){
      body.hidden=true;
      w=0;h=0;svg.replaceChildren();
      img.removeAttribute('src');
      download.removeAttribute('href');
      download.removeAttribute('download');
      msg.textContent='Blinded review complete. Recorded '+saved+' of '+queue.length+' scan'+(queue.length===1?'':'s')+'.';
      return;
    }
    const r=queue[index];
    body.hidden=false;
    w=0;h=0;
    refInput.value='';
    resetCaliper(activeMode==='pan');
    img.onload=()=>{w=img.naturalWidth;h=img.naturalHeight;resetView();};
    img.src=r.original;
    if(img.complete&&img.naturalWidth){w=img.naturalWidth;h=img.naturalHeight;resetView();}
    download.href=r.original;
    download.download='blinded-scan-'+(index+1)+'.png';
    count.textContent='Scan '+(index+1)+' of '+queue.length;
    form.elements.mesial.value='';
    form.elements.distal.value='';
  }
  let busy=false;
  function canLeave(){
    const pending=index<queue.length&&(form.elements.mesial.value||form.elements.distal.value||Object.values(lines).some(l=>l.length));
    return !busy&&(!pending||confirm('Discard unsaved values and lines for this image?'));
  }
  $('blindOpen').onclick=async()=>{
    if(!state){alert('Open a patient first.');return;}
    if(!await persist())return;
    const scans=postoperative(all()).filter(r=>state.sample||(!isSampleRadiograph(r)&&/^[1-4][1-8]$/.test(marks.get(r.hash)?.tooth||r.site)));
    if(!scans.length){alert('No eligible postoperative X-rays with a valid FDI site.');return;}
    queue=shuffle(scans);
    index=0;
    saved=0;
    form.reset();
    setMode('pan');
    msg.textContent=state.sample?'Practice only · Readings stay in this session and are not saved to a patient record.':'';
    document.body.classList.add('blindMask');
    showScan();
    dialog.showModal();
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    const r=queue[index];
    if(!r||busy)return;
    const examiner=form.elements.examiner.value.trim();
    const session=form.elements.session.value.trim();
    const tool=form.elements.tool.value;
    const mesial=Number(form.elements.mesial.value);
    const distal=Number(form.elements.distal.value);
    if(!examiner||!session||!tool||!Number.isFinite(mesial)||!Number.isFinite(distal)){
      msg.textContent='Enter examiner code, session ID, measurement tool, and both readings.';
      return;
    }
    const m=marks.get(r.hash)||defaults(r);
    const key=r.hash+'/'+(m.tooth||r.site);
    const entries=referenceHistory.get(key)||[];
    if(entries.some(x=>x.examiner===examiner&&x.session===session)){
      msg.textContent='This examiner and session already exists for this scan. Enter a distinct session ID or skip.';
      return;
    }
    const entry={tool,examiner,session,mesial,distal,at:new Date().toISOString(),blinded:true};
    if(tool==='In-app blinded caliper'){
      const scale=scaleMMPerPx();
      if(!scale||['mesial','distal'].some(side=>lines[side].length!==2||
         Number(form.elements[side].value)!==Number((signs[side]*dist(...lines[side])*scale).toFixed(2)))){
        msg.textContent='Check calibration, both two-point lines and signed caliper values before saving.';return;
      }
      entry.caliper={points:structuredClone(lines),referenceMm:Number(refInput.value),signs:{...signs}};
    }
    if(!state.sample){
      busy=true;body.inert=true;
      try{
        const result=await api('/'+state.id+'/reference',jsonRequest('PUT',{version:state.version,key,entry}));
        state.version=result.version;
      }catch(err){msg.textContent=err.message;return;}
      finally{body.inert=false;busy=false;}
    }
    referenceHistory.set(key,[...entries,entry]);
    panes.filter(q=>q.current===r).forEach(loadResearchFields);
    saved++;
    index++;
    showScan();
    if(index<queue.length){
      msg.textContent='Saved reading '+saved+(state.sample?' (practice only)':'')+'. Showing next randomized scan.';
      form.elements.mesial.focus();
    }
  };
  $('blindSkip').onclick=()=>{
    if(!canLeave())return;
    index++;
    showScan();
    if(index<queue.length){
      msg.textContent='Skipped scan. Showing next randomized scan.';
      form.elements.mesial.focus();
    }
  };
  $('blindExit').onclick=()=>{if(canLeave())dialog.close();};
  dialog.oncancel=e=>{if(!canLeave())e.preventDefault();};
  dialog.onclose=()=>{
    document.body.classList.remove('blindMask');
    queue=[];index=0;saved=0;w=0;h=0;
    svg.replaceChildren();
    form.reset();
    resetCaliper(true);
    body.hidden=false;
    img.onload=null;
    img.removeAttribute('src');
    download.removeAttribute('href');
    download.removeAttribute('download');
    msg.textContent='';
  };
})();
