// Marks use native image coordinates throughout zoom, pan and display adjustments.
const marks=new Map();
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
    !s?'No complete automatic landmark set for this image.':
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
  points:structuredClone(r.hint?.points||[]),edited:false,verified:false
});
const field=(p,name)=>p.el.querySelector('.'+name);
function loadReading(p,r){
  if(!marks.has(r.hash))marks.set(r.hash,defaults(r));
  p.reading=marks.get(r.hash);
  showReferences(p);
  field(p,'accuracy').open=false;
  field(p,'stability').open=false;
  for(const key of ['tooth','length','orientation'])field(p,key).value=p.reading[key];
  field(p,'target').value='';
  p.el.querySelector('details').open=false;
  p.el.querySelector('svg').replaceChildren();
  p.view.style.cursor='';
}
function refreshMarks(p){
  dirty();
  for(const q of panes)if(q.reading===p.reading){
    if(q!==p)for(const key of ['tooth','length','orientation'])field(q,key).value=p.reading[key];
    showReferences(q);
    if(q.w)renderReading(q);
  }
}
function initReading(p){
  initAccuracy(p);
  for(const key of ['tooth','length','orientation'])field(p,key).oninput=e=>{
    const m=p.reading;
    m[key]=e.target.value;
    if(key==='tooth'){
      m.orientation=['2','3'].includes(m.tooth[0])?'left':'right';
      field(p,'orientation').value=m.orientation;
    }
    m.verified=false;
    refreshMarks(p);
  };
  field(p,'target').onchange=()=>{
    p.view.style.cursor=field(p,'target').value?'crosshair':'';
  };
  p.el.querySelector('details').ontoggle=e=>{
    if(!e.target.open){field(p,'target').value='';p.view.style.cursor='';}
    if(p.w)renderReading(p);
  };
  field(p,'restore').onclick=()=>{
    Object.assign(p.reading,defaults(p.current));
    loadReading(p,p.current);refreshMarks(p);
  };
  field(p,'verify').onclick=()=>{
    p.reading.verified=!p.reading.verified;
    if(p.reading.verified)p.el.querySelector('details').open=false;
    refreshMarks(p);
  };
}
function placeLandmark(p,e){
  const pick=field(p,'target');
  if(!pick.value||!p.w||e.button!==0)return false;
  const r=p.img.getBoundingClientRect();
  const x=(e.clientX-r.left)*p.w/r.width,y=(e.clientY-r.top)*p.h/r.height;
  if(x<0||x>=p.w||y<0||y>=p.h)return true;
  p.reading.points[+pick.value]=[x,y];
  p.reading.edited=true;p.reading.verified=false;dirty();
  pick.value='';p.view.style.cursor='';
  linesVisible=true;updateLines();
  refreshMarks(p);
  return true;
}
function measure(m){
  const [a,b,tip,left,right]=m.points;
  if(!a||!b||!tip||!left||!right||!(m.length>0&&m.length<=100)||!(/^[1-4][1-8]$/).test(m.tooth))return null;
  const dx=b[0]-a[0],dy=b[1]-a[1],width=Math.hypot(dx,dy);
  const length=Math.hypot(tip[0]-(a[0]+b[0])/2,tip[1]-(a[1]+b[1])/2);
  if(width<2||length<5||dx<=0)return null;
  const depth=pt=>((pt[1]-a[1])*dx-(pt[0]-a[0])*dy)/width;
  if(Math.abs(depth(tip))<2)return null;
  const scale=m.length/length;
  const mm=pt=>depth(pt)*Math.sign(depth(tip))*scale;
  const [mesial,distal]=m.orientation==='left'?[mm(left),mm(right)]:[mm(right),mm(left)];
  return {mesial,distal,mean:(mesial+distal)/2,scale};
}
function renderReading(p){
  const m=p.reading,r=p.current;
  if(!m||!p.w)return;
  const svg=p.el.querySelector('svg');
  const [w,h]=size(p);
  svg.setAttribute('viewBox','0 0 '+p.view.clientWidth+' '+p.view.clientHeight);
  svg.replaceChildren();
  const map=([x,y])=>[(x/p.w-p.x)*w+p.view.clientWidth/2,(y/p.h-p.y)*h+p.view.clientHeight/2];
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
  const edit=p.el.querySelector('details').open;
  svg.style.visibility=linesVisible||edit?'visible':'hidden';
  if(a&&b){
    const dx=b[0]-a[0],dy=b[1]-a[1],width=Math.hypot(dx,dy)||1;
    line([[a[0]-.7*dx,a[1]-.7*dy],[b[0]+.7*dx,b[1]+.7*dy]]);
    for(const pt of [l,d])if(pt){
      const s=((pt[0]-a[0])*dx+(pt[1]-a[1])*dy)/(width*width);
      line([pt,[a[0]+s*dx,a[1]+s*dy]],{'stroke-dasharray':'3 2',stroke:'#ffdb64'});
    }
  }
  if(!m.edited)r.hint?.traces.forEach((pts,i)=>line([point[3+i],...pts.map(map)],{'stroke-width':1.1}));
  point.forEach((pt,i)=>{
    if(!pt)return;
    const [cx,cy]=pt;
    if(i<3&&!edit)return;
    add('circle',{cx,cy,r:i<3?4:4.2,fill:i<3?'#38dec9':'#ff273a',stroke:'#fff','stroke-width':.8});
    const label=i<3?String(i+1):((i===3)===(m.orientation==='left')?'M':'D');
    add('text',{x:cx+(i===3?-19:7),y:cy-7,fill:'white',stroke:'#08101e','stroke-width':3,'paint-order':'stroke','font-size':13,'font-weight':'bold'},label);
  });
  const v=measure(m);
  renderAccuracy(p,v);
  field(p,'verify').disabled=!v;
  field(p,'verify').textContent=m.verified?'Reopen review':'Confirm landmarks';
  const result=field(p,'result');
  result.replaceChildren();
  if(v){
    for(const [title,n] of [['Mesial',v.mesial],['Distal',v.distal],['Mean',v.mean]]){
      const cell=document.createElement('div'),num=document.createElement('strong');
      num.textContent=n.toFixed(2)+' mm';
      cell.append(title,num);result.append(cell);
    }
  }
  field(p,'metrics').textContent=v?'Tooth '+m.tooth+' · '+Number(m.length)+' mm implant · '+v.scale.toFixed(4)+' mm/px':'';
  field(p,'review').textContent=v?(m.verified?'Examiner confirmed':(m.edited?'Edited':'Estimated')+' · Check platform, contacts and mesial side'):
    r.stage===0&&!r.boxes.length?'Preoperative · No platform reading':'Set tooth, length and five landmarks to measure.';
  field(p,'review').classList.toggle('verified',m.verified);
  const [one,two]=panes.map(q=>q.reading);
  $('difference').textContent=one?.verified&&two?.verified&&one.tooth===two.tooth&&one!==two?
    'Tooth '+one.tooth+' · Mean level change (right − left) '+(measure(two).mean-measure(one).mean).toFixed(2)+' mm':'';
}
function updateLines(){
  $('lines').textContent=(linesVisible?'✓ ':'')+'Platform';
  $('lines').setAttribute('aria-pressed',linesVisible);
  panes.forEach(renderReading);
}
document.getElementById('lines').onclick=()=>{linesVisible=!linesVisible;updateLines();};
