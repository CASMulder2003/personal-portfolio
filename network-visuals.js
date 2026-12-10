(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const ns = 'http://www.w3.org/2000/svg';
  const integer = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 0});
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  const svgNode = (tag, attrs = {}, text) => {
    const el = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const htmlNode = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  let data;
  let weighting = 'topology';
  let selectedStation = 'Stratford';
  let byName, rankMaps, centrePositions, fragmentPositions;
  const centreView = {z: 1, x: 0, y: 0, width: 400, height: 360};
  const fragmentView = {z: 1, x: 0, y: 0, width: 620, height: 430};
  const centralitySvgs = [0, 1, 2].map(i => get(`centrality-map-${i}`));
  const fragmentSvg = get('fragmentation-map');
  const families = {
    topology: ['degree', 'betweenness', 'closeness'],
    weighted: ['weighted_degree', 'weighted_betweenness', 'weighted_closeness'],
  };
  const headings = {
    degree: ['Direct connections', 'Counts the stations directly connected to this one, highlighting interchanges with several onward routes.'],
    betweenness: ['Bridging the network', 'Highlights stations that many routes pass through when taking the fewest stops between other stations.'],
    closeness: ['Reaching other stations', 'Ranks stations by how few links are needed, on average, to reach the rest of the network.'],
    weighted_degree: ['Flow on connected links', 'Adds the recorded morning-peak passenger flows on every rail link connected to a station.'],
    weighted_betweenness: ['Routes through busy links', 'Gives busier links a lower route cost, then identifies the stations that these routes most often pass through.'],
    weighted_closeness: ['Distance to other stations', 'Uses rail distance to rank stations, so a long outer-London link counts more than a short central one.'],
  };
  function positions(width, height, pad) {
    const xs = data.nodes.map(n => n.x), ys = data.nodes.map(n => n.y);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const dx = Math.max(...xs) - minX, dy = Math.max(...ys) - minY;
    const s = Math.min((width - pad * 2) / dx, (height - pad * 2) / dy);
    const ox = (width - dx * s) / 2, oy = (height - dy * s) / 2;
    return new Map(data.nodes.map(n => [n.id, [ox + (n.x - minX) * s, height - oy - (n.y - minY) * s]]));
  }
  function measureColour(t) {
    const light = [198, 216, 204], dark = [23, 91, 81];
    return `rgb(${light.map((c, i) => Math.round(c + (dark[i] - c) * t)).join(',')})`;
  }
  function setView(view, svgs) {
    view.x = clamp(view.x, view.width * (1 - view.z) - 24, 24);
    view.y = clamp(view.y, view.height * (1 - view.z) - 24, 24);
    svgs.forEach(svg => {
      const group = svg.querySelector('.network-geography');
      if (!group) return;
      group.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.z})`);
      group.querySelectorAll('[data-radius]').forEach(el => el.setAttribute('r', Number(el.dataset.radius) / view.z));
      group.querySelectorAll('.map-selected-label').forEach(el => {
        const [x, y] = [Number(el.dataset.x), Number(el.dataset.y)];
        el.setAttribute('x', x + Number(el.dataset.dx || 11) / view.z);
        el.setAttribute('y', y - 10 / view.z);
        el.style.fontSize = `${12 / view.z}px`;
        el.style.strokeWidth = `${5 / view.z}px`;
      });
      group.querySelectorAll('[data-cross-size]').forEach(el => {
        const x = Number(el.dataset.x), y = Number(el.dataset.y), size = Number(el.dataset.crossSize) / view.z;
        el.setAttribute('d', `M${x - size},${y - size}L${x + size},${y + size}M${x - size},${y + size}L${x + size},${y - size}`);
      });
    });
    if (view === centreView) {
      get('centrality-zoom-label').textContent = `${Math.round(view.z * 100)}%`;
      document.querySelector('[data-centrality-zoom="out"]').disabled = view.z <= 1;
      document.querySelector('[data-centrality-zoom="in"]').disabled = view.z >= 5;
    } else {
      document.querySelector('[data-fragment-zoom="out"]').disabled = view.z <= 1;
      document.querySelector('[data-fragment-zoom="in"]').disabled = view.z >= 5;
    }
  }
  function zoom(view, svgs, action) {
    if (action === 'reset') { view.z = 1; view.x = 0; view.y = 0; }
    else {
      const z = clamp(view.z * (action === 'in' ? 1.5 : 1 / 1.5), 1, 5);
      view.x = view.width / 2 - (view.width / 2 - view.x) * z / view.z;
      view.y = view.height / 2 - (view.height / 2 - view.y) * z / view.z;
      view.z = z;
    }
    setView(view, svgs);
  }
  function closestStation(svg, event, sticky = false) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const pointer = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const pixels = Math.hypot(matrix.a, matrix.b);
    let winner = null, best = 15;
    const distance = name => {
      const p = centrePositions.get(name);
      return Math.hypot(p[0] * centreView.z + centreView.x - pointer.x, p[1] * centreView.z + centreView.y - pointer.y) * pixels;
    };
    data.nodes.forEach(node => {const d = distance(node.id); if (d < best) {best = d; winner = node.id;}});
    if (sticky && winner && distance(selectedStation) < best + 1.5) return selectedStation;
    return winner;
  }
  function attachPan(svg, view, svgs, canSelect) {
    let drag = null;
    svg.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.isPrimary === false) return;
      const matrix = svg.getScreenCTM(); if (!matrix) return;
      drag = {id:event.pointerId, x:event.clientX, y:event.clientY, tx:view.x, ty:view.y,
        sx:1 / Math.hypot(matrix.a,matrix.b), sy:1 / Math.hypot(matrix.c,matrix.d), moved:false};
      svg.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    svg.addEventListener('pointermove', event => {
      if (!drag) {
        if (canSelect && event.pointerType !== 'touch') {
          const station = closestStation(svg,event,true);
          if (station) selectStation(station);
        }
        return;
      }
      if (event.pointerId !== drag.id) return;
      const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
      if (Math.hypot(dx,dy)>4) drag.moved=true;
      if (!drag.moved) return;
      svg.classList.add('is-panning');
      view.x=drag.tx+dx*drag.sx; view.y=drag.ty+dy*drag.sy; setView(view,svgs);
    });
    const end=event=>{
      if (!drag || event.pointerId!==drag.id) return;
      const moved=drag.moved; drag=null; svg.classList.remove('is-panning');
      if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
      if (event.type==='pointerup' && canSelect && !moved) {
        const station=closestStation(svg,event); if(station)selectStation(station);
      }
    };
    svg.addEventListener('pointerup',end); svg.addEventListener('pointercancel',end);
    svg.addEventListener('lostpointercapture',()=>{drag=null;svg.classList.remove('is-panning');});
    svg.addEventListener('wheel', event => {
      if (!data) return; event.preventDefault();
      const matrix=svg.getScreenCTM(); if(!matrix)return;
      const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
      const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?svg.clientHeight:1);
      const z=clamp(view.z*Math.exp(-delta*.002),1,5);
      view.x=p.x-(p.x-view.x)*z/view.z;view.y=p.y-(p.y-view.y)*z/view.z;view.z=z;setView(view,svgs);
    },{passive:false});
  }
  function focusStation() {
    const p=centrePositions.get(selectedStation);centreView.z=Math.max(centreView.z,3);
    centreView.x=200-p[0]*centreView.z;centreView.y=180-p[1]*centreView.z;setView(centreView,centralitySvgs);
  }
  function selectStation(name, focus = false) {
    if (!byName.has(name)) return;
    if (name!==selectedStation) {selectedStation=name; updateStationReadouts();}
    if(focus)focusStation();
  }
  function stationLabel(group, name, point, width) {
    const right=point[0]>width*.73;
    group.append(svgNode('text',{x:point[0],y:point[1],class:'map-selected-label',
      'data-x':point[0],'data-y':point[1],'data-dx':right?-11:11,'text-anchor':right?'end':'start'},name));
  }
  function reading(node,key) {
    const value=node.measures[key];
    switch(key) {
      case 'degree':return [String(node.connections),'direct connections'];
      case 'betweenness':return [(value*100).toFixed(1)+'%','of shortest routes pass through'];
      case 'closeness':return [(1/value).toFixed(1),'links to other stations, on average'];
      case 'weighted_degree':return [integer.format(value),'total flow on connected links'];
      case 'weighted_betweenness':return [(value*100).toFixed(1)+'%','of routes favouring busy links'];
      case 'weighted_closeness':return [(1/value/1000).toFixed(1)+' km','to other stations, on average'];
    }
  }
  function updateStationReadouts() {
    const selected=byName.get(selectedStation);
    get('inspected-station').textContent=selectedStation;
    families[weighting].forEach((key,i)=>{
      const svg=centralitySvgs[i],meta=data.measures[key],rank=rankMaps[key].get(selectedStation);
      const group=svg.querySelector('.selection-overlay'),point=centrePositions.get(selectedStation);
      group.replaceChildren();
      const r=1.2+Math.sqrt(selected.measures[key]/meta.max)*5;
      group.append(svgNode('circle',{cx:point[0],cy:point[1],r:r+3,'data-radius':r+3,fill:'none',stroke:'#9b542f','stroke-width':2,'vector-effect':'non-scaling-stroke'}));
      stationLabel(group,selectedStation,point,400);
      const [value,unit]=reading(selected,key),line=htmlNode('div','value-rank');
      line.append(htmlNode('strong','raw-value',value),htmlNode('span','rank-value',`Rank ${rank} / 401`));
      get(`centrality-value-${i}`).replaceChildren(line,htmlNode('span','raw-unit',unit));
      svg.setAttribute('aria-label',`${meta.label}. ${selectedStation}: ${value} ${unit}; rank ${rank} of 401.`);
    });
    setView(centreView,centralitySvgs);
  }
  function drawCentralities() {
    families[weighting].forEach((key,i)=>{
      const svg=centralitySvgs[i],meta=data.measures[key];
      svg.replaceChildren(svgNode('title',{},meta.label));
      const group=svgNode('g',{class:'network-geography'}),edges=svgNode('g',{stroke:'#a4b7ac','stroke-width':.75,'stroke-opacity':.65});
      data.edges.forEach(edge=>{const a=centrePositions.get(edge.source),b=centrePositions.get(edge.target);edges.append(svgNode('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],class:'network-edge'}));});
      group.append(edges);
      [...data.nodes].sort((a,b)=>a.measures[key]-b.measures[key]).forEach(node=>{
        const point=centrePositions.get(node.id),t=node.measures[key]/meta.max,r=1.2+Math.sqrt(t)*5;
        group.append(svgNode('circle',{cx:point[0],cy:point[1],r,'data-radius':r,fill:measureColour(t),stroke:'#f4f6f1','stroke-width':.3,
          'vector-effect':'non-scaling-stroke',class:'network-node','data-station':node.id}));
      });
      group.append(svgNode('g',{class:'selection-overlay','pointer-events':'none'}));svg.append(group);
      get(`centrality-label-${i}`).textContent=meta.label;
      get(`centrality-title-${i}`).textContent=headings[key][0];
      get(`centrality-description-${i}`).textContent=headings[key][1];
      const scale=get(`centrality-scale-${i}`),row=htmlNode('div','measure-scale-row');
      row.append(htmlNode('span','','Lower score'),htmlNode('span','','Higher score'));
      scale.replaceChildren(row,htmlNode('div','measure-gradient'));
      const leaders=get(`centrality-leaders-${i}`);leaders.replaceChildren(htmlNode('span','leaders-label','Leading stations'));
      data.rankings[key].slice(0,3).forEach(station=>{
        const button=htmlNode('button','station-shortcut',station.id);button.type='button';
        button.title=`Inspect ${station.id}, rank ${station.rank}`;
        button.addEventListener('click',()=>selectStation(station.id,true));leaders.append(button);
      });
    });
    updateStationReadouts();
  }
  function setupStationSearch() {
    const input=get('station-search'),list=get('station-results'),box=get('station-search-box');
    let matches=[],active=-1;
    const close=()=>{list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');active=-1;};
    const choose=name=>{selectStation(name,true);input.value='';close();};
    function render() {
      const query=input.value.trim().toLocaleLowerCase('en');
      if(!query){close();return;}
      matches=[...byName.keys()].filter(name=>name.toLocaleLowerCase('en').includes(query))
        .sort((a,b)=>Number(b.toLowerCase().startsWith(query))-Number(a.toLowerCase().startsWith(query))||a.localeCompare(b)).slice(0,7);
      list.replaceChildren();active=-1;
      matches.forEach((name,i)=>{
        const option=htmlNode('div','station-option',name);option.id=`station-result-${i}`;option.setAttribute('role','option');option.setAttribute('aria-selected','false');
        option.addEventListener('pointerdown',event=>event.preventDefault());option.addEventListener('click',()=>choose(name));list.append(option);
      });
      if(!matches.length)list.append(htmlNode('p','station-no-results','No matching stations.'));
      list.hidden=false;input.setAttribute('aria-expanded','true');input.removeAttribute('aria-activedescendant');
    }
    input.addEventListener('input',render);input.addEventListener('focus',()=>{if(input.value)render();});
    input.addEventListener('keydown',event=>{
      if(event.key==='Escape'){close();return;}
      if(['ArrowDown','ArrowUp'].includes(event.key)){
        event.preventDefault();if(list.hidden)render();if(!matches.length)return;
        active=(active+(event.key==='ArrowDown'?1:-1)+matches.length)%matches.length;
        [...list.querySelectorAll('[role=option]')].forEach((item,i)=>item.setAttribute('aria-selected',String(i===active)));
        input.setAttribute('aria-activedescendant',`station-result-${active}`);
      }else if(event.key==='Enter'&&!list.hidden&&matches.length){event.preventDefault();choose(matches[Math.max(0,active)]);}
    });
    document.addEventListener('pointerdown',event=>{if(!box.contains(event.target))close();});
    box.addEventListener('focusout',event=>{if(!box.contains(event.relatedTarget))close();});
  }

  function drawFragmentMap(state) {
    fragmentSvg.replaceChildren(svgNode('title', {}, `After ${state.step} removals: ${state.largest_component_size} stations in the largest connected group, ${state.outside_largest_remaining} in other groups.`));
    fragmentSvg.setAttribute('aria-label', `Map after ${state.step} removals. Largest group: ${state.largest_component_size} stations. Other groups: ${state.outside_largest_remaining}. Removed: ${state.step}.`);
    const geography = svgNode('g', {class: 'network-geography'});
    const edges = svgNode('g');
    data.edges.forEach(e => {
      const a = fragmentPositions.get(e.source), b = fragmentPositions.get(e.target);
      const ca = state.component_by_node[e.source_index], cb = state.component_by_node[e.target_index];
      const removed = ca === -1 || cb === -1;
      edges.append(svgNode('line', {x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'network-edge',
        stroke: removed ? '#cbbdad' : ca === 0 ? '#3e7d6c' : '#a6b4aa',
        'stroke-width': removed ? .8 : 1.2, 'stroke-dasharray': removed ? '3 3' : 'none', 'stroke-opacity': removed ? .6 : .85}));
    });
    geography.append(edges);
    data.nodes.forEach((n, i) => {
      const p = fragmentPositions.get(n.id), component = state.component_by_node[i];
      if (component === -1) return;
      const circle = svgNode('circle', {cx: p[0], cy: p[1], r: component === 0 ? 2.3 : 2,
        'data-radius': component === 0 ? 2.3 : 2, fill: component === 0 ? '#28675f' : '#98aaa0'});
      circle.append(svgNode('title', {}, `${n.id}: ${component === 0 ? 'largest connected group' : `another connected group (${state.component_sizes[component]} stations)`}`));
      geography.append(circle);
    });
    state.removed_indices.forEach(i => {
      const n = data.nodes[i], p = fragmentPositions.get(n.id), current = n.id === state.removed_at_step;
      const cross = svgNode('path', {'data-cross-size': current ? 5.5 : 3.5, 'data-x': p[0], 'data-y': p[1],
        fill: 'none', stroke: '#ab684a', 'stroke-width': current ? 2.5 : 1.8, 'vector-effect': 'non-scaling-stroke'});
      cross.append(svgNode('title', {}, `${n.id}: removed`)); geography.append(cross);
    });
    if (state.removed_at_step) stationLabel(geography, state.removed_at_step, fragmentPositions.get(state.removed_at_step), 620);
    fragmentSvg.append(geography); setView(fragmentView, [fragmentSvg]);
  }


  const strategyColours={degree:'#28675f',betweenness:'#a75b36',closeness:'#52638b'};
  let strategy='betweenness',currentStep=6,curve=null,sequenceStrategy=null;
  const strategyNames={degree:'Degree',betweenness:'Betweenness',closeness:'Closeness'};
  function setRemoval(key,step) {
    step=clamp(step,0,15);
    if(key===strategy&&step===currentStep)return;
    strategy=key;currentStep=step;drawFragmentation();
  }
  function buildCurve() {
    const compact=get('network-chart').clientWidth<400,width=compact?360:500,height=compact?270:310;
    const left=42,right=width-24,top=24,bottom=height-45;
    const x=value=>left+(right-left)*value/15,y=value=>bottom-(bottom-top)*value/420;
    const svg=svgNode('svg',{viewBox:`0 0 ${width} ${height}`,role:'group',tabindex:0,'aria-label':'Compare station removal strategies. Left and right change the step; up and down change the strategy.'});
    svg.append(svgNode('title',{},'Largest connected group after each station removal'));
    [0,100,200,300,400].forEach(value=>{
      svg.append(svgNode('line',{x1:left,x2:right,y1:y(value),y2:y(value),class:'network-grid'}));
      svg.append(svgNode('text',{x:left-9,y:y(value)+5,'text-anchor':'end',class:'network-chart-text'},value));
    });
    [0,5,10,15].forEach(value=>svg.append(svgNode('text',{x:x(value),y:bottom+22,'text-anchor':'middle',class:'network-chart-text'},value)));
    svg.append(svgNode('text',{x:(left+right)/2,y:height-2,'text-anchor':'middle',class:'network-chart-text'},'Stations removed'));
    const lines={},points={};
    ['degree','closeness','betweenness'].forEach(key=>{
      const series=data.removal_states[key].states;
      lines[key]=svgNode('path',{d:series.map((state,i)=>(i?'L':'M')+x(i)+','+y(state.largest_component_size)).join(' '),fill:'none',stroke:strategyColours[key],'stroke-width':2.2,'data-strategy':key,class:'strategy-line'});
      svg.append(lines[key]);
      series.forEach((state,i)=>{
        const dot=svgNode('circle',{cx:x(i),cy:y(state.largest_component_size),r:2.4,fill:strategyColours[key],class:'removal-point',
          'data-strategy':key,'data-step':i,role:'button',tabindex:-1,'aria-label':`${strategyNames[key]}, step ${i}: ${state.largest_component_size} stations in the largest group`});
        dot.addEventListener('click',()=>setRemoval(strategy,i));svg.append(dot);
      });
      points[key]=svgNode('circle',{r:4.5,fill:strategyColours[key],stroke:'#fff','stroke-width':1.5});
    });
    const random=data.random_reference.final_lcc_mean;
    svg.append(svgNode('circle',{cx:x(15),cy:y(random),r:5,fill:'#fff',stroke:'#5b655d','stroke-width':2}));
    svg.append(svgNode('text',{x:x(15)-9,y:y(random)-12,'text-anchor':'end',class:'network-chart-text'},'Random: 354.1'));
    const guide=svgNode('line',{y1:top,y2:bottom,stroke:'#718079','stroke-dasharray':'3 5'});svg.append(guide,...Object.values(points));
    const toLocal=event=>new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    function hit(event) {
      const p=toLocal(event);
      if(p.x<left-7||p.x>right+7||p.y<top-7||p.y>bottom+7)return null;
      return {key:strategy,step:clamp(Math.round((p.x-left)/(right-left)*15),0,15)};
    }
    let dragging=null;
    svg.addEventListener('pointermove',event=>{
      if(dragging){const p=toLocal(event);setRemoval(dragging.key,Math.round((p.x-left)/(right-left)*15));return;}
      if(event.pointerType==='touch')return;
      const found=hit(event);if(found)setRemoval(found.key,found.step);
    });
    svg.addEventListener('pointerdown',event=>{
      if(event.button!==0||event.isPrimary===false)return;
      const target=event.target.closest('.removal-point');
      const found=target?{key:strategy,step:Number(target.dataset.step)}:hit(event);if(!found)return;
      setRemoval(found.key,found.step);dragging={id:event.pointerId,key:found.key};svg.setPointerCapture(event.pointerId);event.preventDefault();
    });
    const end=event=>{if(dragging?.id===event.pointerId){dragging=null;if(svg.hasPointerCapture(event.pointerId))svg.releasePointerCapture(event.pointerId);}};
    svg.addEventListener('pointerup',end);svg.addEventListener('pointercancel',end);svg.addEventListener('lostpointercapture',()=>{dragging=null;});
    svg.addEventListener('keydown',event=>{
      const keys=['degree','betweenness','closeness'];
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))event.preventDefault();
      if(event.key==='ArrowLeft')setRemoval(strategy,currentStep-1);
      if(event.key==='ArrowRight')setRemoval(strategy,currentStep+1);
      if(event.key==='Home')setRemoval(strategy,0);
      if(event.key==='End')setRemoval(strategy,15);
      if(['ArrowUp','ArrowDown'].includes(event.key))setRemoval(keys[(keys.indexOf(strategy)+(event.key==='ArrowUp'?2:1))%3],currentStep);
    });
    get('network-chart').replaceChildren(svg);curve={svg,x,y,lines,points,guide};updateCurve();
  }
  function updateCurve() {
    if(!curve)return;
    curve.guide.setAttribute('x1',curve.x(currentStep));curve.guide.setAttribute('x2',curve.x(currentStep));
    Object.keys(strategyColours).forEach(key=>{
      const count=data.removal_states[key].states[currentStep].largest_component_size;
      curve.lines[key].setAttribute('stroke-width',key===strategy?3.5:2);
      curve.lines[key].setAttribute('opacity',key===strategy?1:.6);
      curve.points[key].setAttribute('cx',curve.x(currentStep));curve.points[key].setAttribute('cy',curve.y(count));curve.points[key].setAttribute('r',key===strategy?6:4);
      get(`strategy-count-${key}`).textContent=count;
    });
  }
  function updateSequence() {
    const list=get('network-sequence');
    if(sequenceStrategy!==strategy){
      list.replaceChildren();data.removal_states[strategy].sequence.forEach((name,i)=>{
        const li=htmlNode('li'),button=htmlNode('button','',name);button.type='button';button.dataset.step=i+1;
        button.addEventListener('click',()=>setRemoval(strategy,i+1));li.append(button);list.append(li);
      });sequenceStrategy=strategy;
    }
    list.querySelectorAll('button').forEach(button=>{
      const step=Number(button.dataset.step);button.setAttribute('aria-pressed',String(step===currentStep));button.classList.toggle('already-removed',step<currentStep);
    });
  }
  function drawFragmentation() {
    const states=data.removal_states[strategy].states,state=states[currentStep];
    drawFragmentMap(state);updateCurve();updateSequence();
    document.querySelectorAll('[data-network-strategy]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.networkStrategy===strategy)));
    get('network-step').value=currentStep;
    get('network-step-label').textContent=`${currentStep} of 15`;
    get('network-step').setAttribute('aria-valuetext',`${currentStep} removals; ${state.removed_at_step||'original network'}; ${state.largest_component_size} stations in the largest group`);
    get('network-count').textContent=state.largest_component_size;
    get('network-other-count').textContent=state.outside_largest_remaining;
    get('network-removed-count').textContent=currentStep;
    get('network-current-station').textContent=currentStep?`Step ${currentStep}: ${state.removed_at_step}`:'Before any removals';
    const before=currentStep?states[currentStep-1].largest_component_size:401;
    get('network-annotation').textContent=currentStep===0?'All 401 stations are connected.'
      :before===state.largest_component_size?`The largest group stays at ${before} stations. This removal affects one of the smaller groups.`
      :`The largest connected group falls from ${before} to ${state.largest_component_size} stations.`;
  }
  function buildSupportingReadouts() {
    const table=htmlNode('table','retail-table');table.append(htmlNode('caption','','Largest connected group after each removal'));
    const head=htmlNode('thead'),row=htmlNode('tr');['Step','Degree','Betweenness','Closeness'].forEach(name=>{const th=htmlNode('th','',name);th.scope='col';row.append(th);});head.append(row);table.append(head);
    const body=htmlNode('tbody');
    for(let i=0;i<=15;i++){const tr=htmlNode('tr'),th=htmlNode('th','',i);th.scope='row';tr.append(th);['degree','betweenness','closeness'].forEach(key=>tr.append(htmlNode('td','',data.removal_states[key].states[i].largest_component_size)));body.append(tr);}
    table.append(body);get('network-data-table').replaceChildren(table);
  }
  async function start() {
    try {
      const response=await fetch('assets/data/urban-network-measures.json');if(!response.ok)throw Error('Network data unavailable');data=await response.json();
      byName=new Map(data.nodes.map(node=>[node.id,node]));rankMaps=Object.fromEntries(data.measure_order.map(key=>[key,new Map(data.rankings[key].map(node=>[node.id,node.rank]))]));
      centrePositions=positions(400,360,24);fragmentPositions=positions(620,430,25);
      document.querySelectorAll('[data-weighting]').forEach(button=>button.addEventListener('click',()=>{
        weighting=button.dataset.weighting;document.querySelectorAll('[data-weighting]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));drawCentralities();
      }));
      document.querySelectorAll('[data-centrality-zoom]').forEach(button=>button.addEventListener('click',()=>zoom(centreView,centralitySvgs,button.dataset.centralityZoom)));
      document.querySelectorAll('[data-fragment-zoom]').forEach(button=>button.addEventListener('click',()=>zoom(fragmentView,[fragmentSvg],button.dataset.fragmentZoom)));
      get('focus-centrality-station').addEventListener('click',focusStation);
      centralitySvgs.forEach(svg=>attachPan(svg,centreView,centralitySvgs,true));attachPan(fragmentSvg,fragmentView,[fragmentSvg],false);
      document.querySelectorAll('[data-mobile-measure]').forEach(button=>button.addEventListener('click',()=>{
        document.querySelectorAll('[data-mobile-measure]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
        document.querySelectorAll('.centrality-panel').forEach((panel,i)=>panel.classList.toggle('is-current',i===Number(button.dataset.mobileMeasure)));
      }));
      document.querySelectorAll('[data-network-strategy]').forEach(button=>button.addEventListener('click',()=>setRemoval(button.dataset.networkStrategy,currentStep)));
      get('network-step').addEventListener('input',event=>setRemoval(strategy,Number(event.target.value)));
      setupStationSearch();drawCentralities();buildCurve();drawFragmentation();buildSupportingReadouts();
      let width=get('network-chart').clientWidth;
      new ResizeObserver(()=>{const next=get('network-chart').clientWidth;if(Math.abs(next-width)>1){width=next;buildCurve();}}).observe(get('network-chart'));
    } catch(error) {
      get('centrality-maps').prepend(htmlNode('p','error-note','The network figures could not load. Please refresh to try again.'));console.error(error);
    }
  }
  start();
})();
