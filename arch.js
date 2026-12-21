// Parametric permanent dentition. Coordinates are illustrative model units.
function dentalArch(canvas){
  const {cos,sin,PI,abs,pow,max,min}=Math;
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  const bitmap=ctx.createImageData(w,h),zbuf=new Float32Array(w*h),hits=new Uint8Array(w*h);
  const meshes=[];
  function grid(jaw,id,n,m,point){
    const vertices=[];
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++)vertices.push(point(i/n,j/m));
    meshes.push({jaw,id,n,m,vertices});
  }
  const path=t=>[30*sin(t),24-39*(1-cos(t))];
  const boundaries=[0,.255,.475,.695,.915,1.13,1.39,1.66,1.93];
  for(const jaw of [1,-1]){
    const scale=jaw===1?1:.92;
    grid(jaw,0,144,26,(u,v)=>{
      const t=(u-.5)*4.12,[x,y]=path(t),a=v*2*PI;
      const dir=Math.atan2(39*sin(t),30*cos(t)),r=(6.2+abs(t))*cos(a)*min(1,Math.sqrt(max(0,2.06-abs(t))/.18));
      return [(x+sin(dir)*r)*scale,(y+cos(dir)*r)*scale,jaw*(6+5.6*sin(a))];
    });
    for(const side of [-1,1])for(let i=1;i<=8;i++){
      const t=side*(boundaries[i]+boundaries[i-1])/2,[x,y]=path(t);
      const dir=Math.atan2(39*sin(t),30*cos(t));
      const id=(jaw>0?(side<0?10:20):(side<0?40:30))+i;
      const width=(boundaries[i]-boundaries[i-1])*Math.hypot(30*cos(t),39*sin(t))*.482;
      const depth=[0,3,3,3.6,4.2,4.4,5.3,5.2,4.9][i];
      const height=[0,9,8,9.4,7.8,7.6,7.1,6.9,6.5][i];
      const power=(v,p)=>Math.sign(v)*pow(abs(v),p);
      grid(jaw,id,32,22,(u,v)=>{
        const a=u*2*PI,b=(v-.5)*PI;
        const level=power(sin(b),.55),radius=pow(max(0,cos(b)),.47);
        let dx=power(cos(a),.69)*radius,dy=power(sin(a),.72)*radius;
        const top=max(0,level);
        let cusp=0;
        if(i>=4){
          const x0=i>=6?.48:0;
          cusp=1.8*Math.exp(-7*((abs(dx)-x0)**2+(abs(dy)-.49)**2))-.65;
        }else if(i===3)cusp=2.1*(1-abs(dx))-.6;
        else dy*=1-.64*top;
        const p=dx*width*(1+.06*level),q=dy*depth+.55*level;
        return [(x+p*cos(dir)+q*sin(dir))*scale,(y-p*sin(dir)+q*cos(dir))*scale,
          -jaw*((level+1)*height*.60-2.5+top*cusp)];
      });
    }
  }
  function render(yaw,tilt,zoom,mode,selected){
    zbuf.fill(-Infinity);hits.fill(0);bitmap.data.fill(0);
    const a=yaw*PI/180,b=tilt*PI/180,ca=cos(a),sa=sin(a),cb=cos(b),sb=sin(b);
    const k=zoom*.069;
    function triangle(A,B,C,id){
      const [x,y,z]=A,dx=B[0]-x,dy=B[1]-y,dz=B[2]-z,ex=C[0]-x,ey=C[1]-y,ez=C[2]-z;
      const det=dx*ey-dy*ex;if(abs(det)<.001)return;
      const nx=dy*ez-dz*ey,ny=dz*ex-dx*ez;
      const lum=(.31*nx+.52*ny+.79*det)*Math.sign(det)/Math.hypot(nx,ny,det);
      const shade=.53+.47*max(0,lum),spec=pow(max(0,lum),12)*25;
      const color=id===selected?[36,224,207]:id?[249,242,222]:[195,100,114];
      const r=color[0]*shade+spec,g=color[1]*shade+spec,blue=color[2]*shade+spec;
      const x0=max(0,Math.ceil(min(x,B[0],C[0]))),x1=min(w-1,max(x,B[0],C[0]));
      const y0=max(0,Math.ceil(min(y,B[1],C[1]))),y1=min(h-1,max(y,B[1],C[1]));
      for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
        const u=((i-x)*ey-(j-y)*ex)/det,v=(dx*(j-y)-dy*(i-x))/det;
        if(u<0||v<0||u+v>1)continue;
        const depth=z+u*dz+v*ez,pos=j*w+i;
        if(depth<=zbuf[pos])continue;
        zbuf[pos]=depth;hits[pos]=id;
        const n=pos*4;
        bitmap.data[n]=r;bitmap.data[n+1]=g;bitmap.data[n+2]=blue;bitmap.data[n+3]=255;
      }
    }
    for(const {jaw,id,n,m,vertices} of meshes){
      if(mode!==2&&jaw!==(mode===0?-1:1))continue;
      const pts=vertices.map(([x,y,z])=>{
        const X=x*ca-y*sa,Y=x*sa+y*ca,Z=z+(mode===2?jaw*12:0);
        return [w/2+k*X,h/2+k*(Y*sb-Z*cb),Y*cb+Z*sb];
      });
      for(let j=0;j<m;j++)for(let i=0;i<n;i++){
        const p=j*(n+1)+i,q=p+n+1;
        triangle(pts[p],pts[p+1],pts[q],id);triangle(pts[q],pts[p+1],pts[q+1],id);
      }
    }
    ctx.putImageData(bitmap,0,0);
  }
  function pick(e){
    const rect=canvas.getBoundingClientRect(),s=min(rect.width/w,rect.height/h);
    const x=Math.floor((e.clientX-rect.left-rect.width/2)/s+w/2),y=Math.floor((e.clientY-rect.top-rect.height/2)/s+h/2);
    return x>=0&&x<w&&y>=0&&y<h?hits[x+w*y]:0;
  }
  return {render,pick};
}
