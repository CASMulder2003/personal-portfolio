/* Amsterdam portfolio map. Uses the original road data and viewport-length calculation. */
(() => {
  'use strict';
  const canvas = document.getElementById('digital-map');
  if (!canvas || document.body.dataset.page !== 'lighting') return;
  const ctx = canvas.getContext('2d');
  const status = document.getElementById('digital-map-status');
  const search = document.getElementById('lighting-search');
  const results = document.getElementById('lighting-results');
  const place = document.getElementById('lighting-location');
  const zoomButtons = [...document.querySelectorAll('[data-map-action]')];
  const viewButtons = [...document.querySelectorAll('[data-view]')];
  const controls = [...zoomButtons,...viewButtons,search];
  controls.forEach(n => { n.disabled = true; });
  const presets = {
    centre: {name:'Centrum',bounds:[4.857,52.352,4.935,52.393]},
    west: {name:'West',bounds:[4.802,52.348,4.883,52.393]},
    north: {name:'Noord',bounds:[4.886,52.385,4.994,52.433]},
    southeast: {name:'Zuidoost',bounds:[4.947,52.294,5.024,52.334]},
  };
  const mx = 111320 * Math.cos(52.36 * Math.PI / 180), my = 111320;
  const project = ([lng,lat]) => [(lng-4.9)*mx,-(lat-52.36)*my];
  const unproject = ([x,y]) => [x/mx+4.9,-y/my+52.36];
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const intersects = (a,b) => !(a[2]<b[0] || a[0]>b[2] || a[3]<b[1] || a[1]>b[3]);
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  let data,roads,lit,areas=[],width=1,height=1,dpr=1,ready=false,frame=0;
  let view={x:0,y:0,s:.08},selected=null,activePreset='centre';
  let matches=[],active=-1;
  const pointers=new Map();let gesture=null;
  const minScale=.018,maxScale=2.2;
  const world = ([x,y]) => [(x-width/2)/view.s+view.x,(y-height/2)/view.s+view.y];
  const local = e => {const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
  const viewportBounds = () => {const nw=unproject(world([0,0])),se=unproject(world([width,height]));return [nw[0],se[1],se[0],nw[1]];};
  function constrain() {
    view.s=clamp(view.s,minScale,maxScale);
    view.x=clamp(view.x,-16000,17000);view.y=clamp(view.y,-14000,13000);
  }
  function schedule() {if (ready&&!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});}
  function fit(bounds) {
    const nw=project([bounds[0],bounds[3]]),se=project([bounds[2],bounds[1]]);
    view={x:(nw[0]+se[0])/2,y:(nw[1]+se[1])/2,s:Math.min((width-65)/Math.max(1,se[0]-nw[0]),(height-65)/Math.max(1,se[1]-nw[1]))};
    constrain();schedule();
  }
  function markPreset(key) {viewButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===key)));}
  function chooseView(key) {
    selected=null;activePreset=key;search.value='';closeResults();
    place.textContent=presets[key].name;markPreset(key);fit(presets[key].bounds);
  }
  function chooseArea(index) {
    selected=index;activePreset=null;markPreset(null);closeResults();
    const area=areas[index];search.value=area.name;place.textContent=area.name;fit(area.bounds);
  }
  function zoom(factor,anchor=[width/2,height/2]) {
    const before=world(anchor);view.s=clamp(view.s*factor,minScale,maxScale);
    view.x=before[0]-(anchor[0]-width/2)/view.s;view.y=before[1]-(anchor[1]-height/2)/view.s;
    constrain();schedule();
  }
  function draw() {
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#102228';ctx.fillRect(0,0,width,height);
    ctx.setTransform(dpr*view.s,0,0,dpr*view.s,dpr*(width/2-view.x*view.s),dpr*(height/2-view.y*view.s));
    ctx.fillStyle='#172c31';
    for (const a of areas)ctx.fill(a.path,'evenodd');
    ctx.strokeStyle='#43595b';ctx.lineWidth=.8/view.s;ctx.stroke(roads);
    ctx.strokeStyle='#efbc6a';ctx.lineWidth=1.2/view.s;ctx.stroke(lit);
    if(selected!==null){ctx.strokeStyle='#d7efdb';ctx.lineWidth=2/view.s;ctx.setLineDash([6/view.s,4/view.s]);ctx.stroke(areas[selected].path);ctx.setLineDash([]);}
    const b=viewportBounds();let total=0,mapped=0;
    for(const road of data.roads)if(intersects(road[0],b)){total+=road[1];if(road[2])mapped+=road[1];}
    document.getElementById('lighting-percentage').textContent=total?`${Math.round(mapped/total*100)}%`:'—';
    document.getElementById('lighting-lengths').textContent=total?`${(mapped/1000).toFixed(1)} km mapped as lit out of ${(total/1000).toFixed(1)} km in view.`:'No recorded roads in this view.';
    const target=95/view.s,magnitude=10**Math.floor(Math.log10(target));
    const metres=[1,2,5,10].map(v=>v*magnitude).filter(v=>v<=target).pop()||magnitude;
    const ruler=document.getElementById('digital-map-scale');ruler.style.width=`${metres*view.s}px`;ruler.textContent=metres>=1000?`${metres/1000} km`:`${metres} m`;
    zoomButtons.find(b=>b.dataset.mapAction==='in').disabled=view.s>=maxScale;
    zoomButtons.find(b=>b.dataset.mapAction==='out').disabled=view.s<=minScale;
    // Expose the displayed geographic extent for reproducibility and accessible inspection.
    canvas.dataset.bounds=JSON.stringify(b);canvas.dataset.selected=selected===null?'':areas[selected].name;
  }
  function resize() {
    const rect=canvas.getBoundingClientRect();width=Math.max(1,rect.width);height=Math.max(1,rect.height);dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    schedule();
  }
  function inRing([x,y],ring) {
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [xi,yi]=ring[i],[xj,yj]=ring[j];
      if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;
    }
    return inside;
  }
  function pick(point) {
    const geo=unproject(world(point));
    const found=areas.findIndex(a=>geo[0]>=a.bounds[0]&&geo[0]<=a.bounds[2]&&geo[1]>=a.bounds[1]&&geo[1]<=a.bounds[3]&&a.polygons.some(poly=>inRing(geo,poly[0])&&!poly.slice(1).some(ring=>inRing(geo,ring))));
    if(found>=0)chooseArea(found);
  }
  function closeResults(){results.hidden=true;search.setAttribute('aria-expanded','false');search.removeAttribute('aria-activedescendant');active=-1;}
  function highlight(index){
    active=index;
    [...results.querySelectorAll('[role=option]')].forEach((n,i)=>n.setAttribute('aria-selected',String(i===index)));
    if(index>=0)search.setAttribute('aria-activedescendant',`lighting-option-${index}`);
    else search.removeAttribute('aria-activedescendant');
  }
  function findAreas(){
    const q=norm(search.value.trim());
    if(q.length<2){closeResults();return;}
    matches=areas.map((a,i)=>({name:a.name,index:i,key:norm(a.name)})).filter(a=>a.key.includes(q)).sort((a,b)=>Number(b.key.startsWith(q))-Number(a.key.startsWith(q))||a.name.localeCompare(b.name)).slice(0,6);
    results.replaceChildren();active=-1;
    if(!matches.length){const p=document.createElement('p');p.textContent='No matching neighbourhood. Try another name.';results.append(p);}
    matches.forEach((a,i)=>{const b=document.createElement('button');b.type='button';b.id=`lighting-option-${i}`;b.setAttribute('role','option');b.setAttribute('aria-selected','false');b.tabIndex=-1;b.textContent=a.name;b.addEventListener('pointerdown',e=>e.preventDefault());b.addEventListener('click',()=>chooseArea(a.index));results.append(b);});
    results.hidden=false;search.setAttribute('aria-expanded','true');search.removeAttribute('aria-activedescendant');
  }
  search.addEventListener('input',findAreas);
  search.addEventListener('focus',()=>{search.select();});
  search.addEventListener('keydown',e=>{
    if(e.key==='Escape'){closeResults();return;}
    if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();if(results.hidden)findAreas();if(!matches.length||results.hidden)return;
      highlight(e.key==='ArrowDown'?(active+1)%matches.length:(active<0?matches.length-1:(active-1+matches.length)%matches.length));
    }else if(e.key==='Enter'&&!results.hidden&&matches.length){e.preventDefault();chooseArea(matches[Math.max(0,active)].index);}
  });
  search.addEventListener('blur',closeResults);
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.lighting-search'))closeResults();});
  function begin(){
    const p=[...pointers.values()];
    if(p.length===1)gesture={kind:'pan',start:p[0],view:{...view},moved:false};
    else if(p.length>=2){const m=[(p[0][0]+p[1][0])/2,(p[0][1]+p[1][1])/2];gesture={kind:'pinch',world:world(m),distance:Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1]),scale:view.s,moved:true};}
  }
  canvas.addEventListener('pointerdown',e=>{if(!ready||e.button>0)return;canvas.focus({preventScroll:true});pointers.set(e.pointerId,local(e));canvas.setPointerCapture(e.pointerId);begin();canvas.classList.add('is-dragging');});
  canvas.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId)||!gesture)return;pointers.set(e.pointerId,local(e));const p=[...pointers.values()];
    if(gesture.kind==='pinch'&&p.length>=2){const m=[(p[0][0]+p[1][0])/2,(p[0][1]+p[1][1])/2];view.s=clamp(gesture.scale*Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1])/Math.max(1,gesture.distance),minScale,maxScale);view.x=gesture.world[0]-(m[0]-width/2)/view.s;view.y=gesture.world[1]-(m[1]-height/2)/view.s;}
    else if(gesture.kind==='pan'){const dx=p[0][0]-gesture.start[0],dy=p[0][1]-gesture.start[1];gesture.moved||=Math.hypot(dx,dy)>5;view.x=gesture.view.x-dx/view.s;view.y=gesture.view.y-dy/view.s;}
    constrain();schedule();
  });
  function end(e,cancelled=false){
    if(!pointers.has(e.pointerId))return;
    if(!cancelled&&gesture?.kind==='pan'&&!gesture.moved)pick(local(e));
    pointers.delete(e.pointerId);if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
    if(pointers.size){begin();gesture.moved=true;}else{gesture=null;canvas.classList.remove('is-dragging');}
  }
  canvas.addEventListener('pointerup',e=>end(e));canvas.addEventListener('pointercancel',e=>end(e,true));
  window.addEventListener('blur',()=>{pointers.clear();gesture=null;canvas.classList.remove('is-dragging');});
  canvas.addEventListener('wheel',e=>{if(!ready)return;e.preventDefault();zoom(Math.exp(-e.deltaY*.002),local(e));},{passive:false});
  canvas.addEventListener('keydown',e=>{
    if(!ready)return;let handled=true;
    if(e.key==='+'||e.key==='=')zoom(1.5);else if(e.key==='-')zoom(1/1.5);else if(e.key==='Home')chooseView('centre');
    else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){const step=(e.shiftKey?130:60)/view.s;view.x+=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0;view.y+=e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0;constrain();schedule();}else handled=false;
    if(handled)e.preventDefault();
  });
  viewButtons.forEach(b=>b.addEventListener('click',()=>chooseView(b.dataset.view)));
  zoomButtons.forEach(b=>b.addEventListener('click',()=>b.dataset.mapAction==='reset'?chooseView('centre'):zoom(b.dataset.mapAction==='in'?1.5:1/1.5)));
  new ResizeObserver(resize).observe(canvas.parentElement);
  async function load(){
    const response=await fetch('assets/data/digital-lighting.json.gz');if(!response.ok)throw new Error(`Data ${response.status}`);
    const bytes=new Uint8Array(await response.arrayBuffer());
    data=bytes[0]===31&&bytes[1]===139?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json():JSON.parse(new TextDecoder().decode(bytes));
    roads=new Path2D();lit=new Path2D();
    for(const road of data.roads){
      for(const line of road[3]){let x=0,y=0;line.forEach((c,i)=>{x=i?x+c[0]:c[0];y=i?y+c[1]:c[1];const p=project([x/data.scale+data.origin[0],y/data.scale+data.origin[1]]);if(!i){roads.moveTo(...p);if(road[2])lit.moveTo(...p);}else{roads.lineTo(...p);if(road[2])lit.lineTo(...p);}});}
      delete road[3];
    }
    areas=data.neighbourhoods.map(n=>{
      const path=new Path2D(),polygons=n.type==='MultiPolygon'?n.coordinates:[n.coordinates],bounds=[Infinity,Infinity,-Infinity,-Infinity];
      for(const poly of polygons)for(const ring of poly){ring.forEach((c,i)=>{bounds[0]=Math.min(bounds[0],c[0]);bounds[1]=Math.min(bounds[1],c[1]);bounds[2]=Math.max(bounds[2],c[0]);bounds[3]=Math.max(bounds[3],c[1]);const p=project(c);if(!i)path.moveTo(...p);else path.lineTo(...p);});path.closePath();}
      return {name:n.name,path,polygons,bounds};
    });
    ready=true;controls.forEach(n=>{n.disabled=false;});status.hidden=true;resize();chooseView('centre');
  }
  load().catch(e=>{console.warn('Lighting map could not load',e);status.textContent='The map could not load. Open the Amsterdam lighting app using the link above.';});
})();
