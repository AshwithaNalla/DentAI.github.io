const $ = id => document.getElementById(id);
const labels = ['Preoperative','Immediate post-op','1 week','1 month','3 months','6 months'];
let state, boxes=false, selected=0, enlarged=true;
const setsOf=p=>[p.first,p.second,...(p.extra||[])];
const all=()=>setsOf(state).flat();
const setNumber=r=>setsOf(state).findIndex(rows=>rows.includes(r))+1;
function status(text,error=false){
  $('status').textContent=text;
  $('status').classList.toggle('error',error);
}
function imageSource(r,show){
  return show ? r.overlay:r.original;
}
function draw(){
  for(const key of ['import','editProfile','saveReview','localOnly'])$(key).hidden=!!state.sample;
  document.querySelectorAll('main section').forEach(el=>el.hidden=!!state.sample);
  $('sample').textContent=state.sample?'Reset sample':'Sample X-rays';
  $('identity').textContent=state.sample?'SYNTHETIC X-RAYS   /   PRACTICE ONLY':'PATIENT '+state.code+'   /   '+(state.study||'No group');
  $('compare').hidden=!all().length;
  if(all().length)setupComparison();
  $('import').disabled=false;
  $('moreSets').hidden=!!state.sample;
  document.querySelectorAll('section.extraSet').forEach(el=>el.remove());
  $('editProfile').disabled=false;
  $('patient').textContent=state.patient;
  $('toggle').textContent=(boxes?'✓ ':'')+'YOLOv8 boxes';
  $('toggle').setAttribute('aria-pressed',boxes);
  $('import').textContent='＋ Add X-rays';
  const total=all().length;
  const found=all().filter(r=>r.boxes.length).length;
  status(total+' / '+(setsOf(state).length*5)+' X-rays loaded  ·  '+found+' with implant candidates  ·  Select an image to inspect');
  if(state.sample){
    $('row1').replaceChildren();$('row2').replaceChildren();
    status('Practice on two synthetic images. Changes are temporary and excluded from patient exports.');
    return;
  }
  for(const [j,series] of setsOf(state).entries()){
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
    for(let i=0;i<5;i++){
      const r=series[i],tile=document.createElement('button');
      if(!r){
        tile.className='empty';
        tile.textContent='＋ X-ray '+(i+1);
        tile.onclick=()=>openUpload(j+1);
      }else{
        tile.className='card';
        tile.title=r.name;
        const im=new Image(),title=document.createElement('strong'),score=document.createElement('span');
        im.src=imageSource(r,boxes);
        im.alt=r.name;
        title.textContent=labels[r.stage]||r.name;
        score.textContent=r.boxes.length?'Score  '+r.boxes.map(b=>b.score.toFixed(2)).join(', '):'No detection ≥ 0.50';
        if(r.boxes.length) score.className='score';
        const stability=document.createElement('span');
        stability.className='tileStability';
        stability.textContent='Reading stability · '+stabilityText(r);
        tile.append(im,title,score,stability);
        tile.onclick=()=>{selected=all().indexOf(r);enlarged=boxes;inspect();$('zoom').showModal();};
      }
      row.append(tile);
    }
  }
}
function inspect(){
  const items=all();
  selected=(selected+items.length)%items.length;
  const r=items[selected];
  $('filename').textContent='Set '+setNumber(r)+'  /  '+r.name;
  $('large').src=$('save').href=imageSource(r,enlarged);
  $('save').download='IOPA-'+(selected+1)+(enlarged?'-YOLO':'-original')+'.png';
  $('swap').textContent=enlarged?'Show original':'Show YOLOv8';
}
$('next').onclick=()=>{selected++;inspect();};
$('prev').onclick=()=>{selected--;inspect();};
$('zoom').onkeydown=e=>{
  if(e.key==='ArrowRight') $('next').click();
  if(e.key==='ArrowLeft') $('prev').click();
};
$('swap').onclick=()=>{enlarged=!enlarged;inspect();};
$('close').onclick=()=>$('zoom').close();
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
function showImage(p){
  const r=all()[p.index];
  p.select.value=p.index;
  const changed=p.current!==r;
  p.current=r;
  if(changed){
    p.w=0;
    loadReading(p,r);
    resetView(p);
    p.el.querySelector('.clear').click();
  }
  p.img.onload=()=>{
    p.w=p.img.naturalWidth;p.h=p.img.naturalHeight;
    p.el.querySelector('.info span').textContent=p.w+' × '+p.h+' px';
    if(changed && r.boxes.length) focusImplant(p);
    else paint(p);
  };
  p.img.alt=r.name;
  p.img.src=imageSource(r,boxes);
  p.el.querySelector('.info strong').textContent=r.boxes.length?
    'Implant candidates  '+r.boxes.length+'   ·   Score '+r.boxes.map(b=>b.score.toFixed(2)).join(', '):'No detection ≥ 0.50';
  p.el.querySelector('.info').title=r.name;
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
  initReading(p);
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
  let drag;
  view.onpointerdown=e=>{
    if(!e.isPrimary||placeLandmark(p,e))return;
    view.setPointerCapture(e.pointerId);
    drag=[e.clientX,e.clientY];
  };
  view.onpointermove=e=>{
    if(!drag||!e.isPrimary||!p.w)return;
    const [w,h]=size(p);
    for(const q of linked(p)){
      q.x-=(e.clientX-drag[0])/w;
      q.y-=(e.clientY-drag[1])/h;
      paint(q);
    }
    drag=[e.clientX,e.clientY];
  };
  view.onlostpointercapture=()=>{drag=null;};
  $('panels').append(el);
  p.observer=new ResizeObserver(()=>paint(p));p.observer.observe(view);
  return p;
}
function setupComparison(){
  comparison.hidden=false;
  if(!panes.length){
    const first=setsOf(state).find(rows=>rows.length);
    const left=Math.max(0,first.findIndex(r=>r.stage===1));
    const match=state.second.findIndex(r=>r.stage===first[left].stage);
    const right=state.first.length&&match>=0?state.first.length+match:all().length-1;
    panes.push(createPane('Left',left),createPane('Right',right));
  }
  for(const p of panes){
    p.select.replaceChildren(...all().map((r,i)=>new Option(
      'Set '+setNumber(r)+(r.site?' · Site '+r.site:'')+' · '+(labels[r.stage]||r.name),i)));
    showImage(p);
  }
}
$('reset').onclick=()=>panes.forEach(resetView);
$('focus').onclick=()=>panes.forEach(focusImplant);
function focusImplant(p){
    const box=p.current.boxes[0];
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
    el.querySelector('.paneltop').textContent=p.select.selectedOptions[0].textContent;
    el.querySelectorAll('details').forEach(d=>d.open=false);
    const view=el.querySelector('.view');
    const width=330,height=Math.min(480,Math.ceil(width*p.h/p.w)||480);
    el.querySelector(".view").style.aspectRatio=width+"/"+height;
    if(p.w)renderReading({...p,el,view:{clientWidth:width,clientHeight:height},zoom:1,x:.5,y:.5});
    pair.append(el);
  }
  comparison.insertBefore(pair,$('difference'));
});
window.addEventListener('afterprint',()=>document.getElementById('paperPair')?.remove());
