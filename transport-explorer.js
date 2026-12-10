(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const make = (name, attrs = {}, text = '') => {
    const el = document.createElementNS(NS, name);
    Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
    if (text) el.textContent = text;
    return el;
  };
  const label = tier => ({core: 'Core city', periph: 'Peripheral centre', rural: 'Rural settlement'})[tier];
  const decimal = value => value.toFixed(2);
  const gainLabel = value => `${value > 0.005 ? '+' : ''}${value.toFixed(1)}%`;
  const edgeKey = (a, b) => [a, b].sort().join('|');
  const routeEdges = path => new Set(path.slice(1).map((id, i) => edgeKey(path[i], id)));
  const gainColor = gain => {
    const amount = Math.min(1, Math.max(0, gain / 20));
    return `rgb(${[218, 228, 219].map((c, i) => Math.round(c + ([32, 111, 95][i] - c) * amount)).join(',')})`;
  };
  async function init() {
    const response = await fetch('assets/data/backwash-spread.json');
    if (!response.ok) throw new Error('Model data unavailable');
    const data = await response.json();
    const model = TransportModel.createModel(data);
    let level = 50, income = 1, origin = 'Core A', destination = 'Core B';
    let comparison = model.compare(level, income);
    const svg = $('transport-network'), nodeGroups = [], lines = [];
    const x = value => 360 + value * 13, y = value => 315 - value * 11;
    const edgesLayer = make('g'), baselineLayer = make('g', {class: 'transport-route-before'}), afterLayer = make('g', {class: 'transport-route-after'});
    svg.append(edgesLayer, baselineLayer, afterLayer);
    data.edges.forEach(edge => {
      const a = data.nodes[model.index.get(edge.source)], b = data.nodes[model.index.get(edge.target)];
      const line = make('line', {x1:x(a.x), y1:y(a.y), x2:x(b.x), y2:y(b.y), class: edge.improvement_parameter ? 'transport-edge improved-edge' : 'transport-edge'});
      const title = make('title'); line.append(title); edgesLayer.append(line); lines.push({line, title, edge});
    });
    data.nodes.forEach((node, i) => {
      const radius = {core:17, periph:12, rural:8}[node.tier];
      const group = make('g', {class:'transport-node', role:'button', tabindex:i === model.index.get(origin) ? 0 : -1, 'data-node':node.id, 'aria-pressed':node.id === origin});
      const title = make('title');
      const hit = make('circle', {cx:x(node.x), cy:y(node.y), r:22, class:'transport-hit'});
      const ring = make('circle', {cx:x(node.x), cy:y(node.y), r:radius + 7, class:'transport-selection'});
      const circle = make('circle', {cx:x(node.x), cy:y(node.y), r:radius, class:'transport-dot'});
      const isAnchor = node.tier === 'core' || node.id === 'Periph AB';
      const txt = make('text', {x:x(node.x), y:y(node.y) + (node.tier === 'core' ? -29 : 32), 'text-anchor':'middle', class:'transport-node-label', 'data-anchor':isAnchor}, node.id);
      group.append(title, hit, ring, circle, txt);
      group.addEventListener('click', () => selectOrigin(node.id));
      group.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); selectOrigin(node.id);}
        if (['ArrowLeft','ArrowUp','ArrowRight','ArrowDown','Home','End'].includes(event.key)) {
          event.preventDefault();
          const change = ['ArrowLeft','ArrowUp'].includes(event.key) ? -1 : 1;
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? data.nodes.length - 1 : (i + change + data.nodes.length) % data.nodes.length;
          selectOrigin(data.nodes[next].id); nodeGroups[next].group.focus({preventScroll:true});
        }
      });
      svg.append(group); nodeGroups.push({group, circle, title, txt, node});
    });
    function routeLine(path, layer, offset) {
      layer.replaceChildren();
      path.slice(1).forEach((id, i) => {
        const a = data.nodes[model.index.get(path[i])], b = data.nodes[model.index.get(id)];
        const dx = x(b.x)-x(a.x), dy = y(b.y)-y(a.y), len = Math.hypot(dx,dy);
        const ox = len ? -dy/len*offset : 0, oy = len ? dx/len*offset : 0;
        layer.append(make('line',{x1:x(a.x)+ox,y1:y(a.y)+oy,x2:x(b.x)+ox,y2:y(b.y)+oy}));
      });
    }
    function selectOrigin(id) {origin=id; render();}
    function render() {
      const i = model.index.get(origin), j = model.index.get(destination), n = data.nodes[i];
      const beforePath = comparison.baseline.route(origin,destination), afterPath = comparison.upgraded.route(origin,destination);
      const beforeCost = comparison.baseline.distances[i][j], afterCost = comparison.upgraded.distances[i][j];
      const shared = [...routeEdges(beforePath)].some(key => routeEdges(afterPath).has(key));
      routeLine(beforePath,baselineLayer,shared ? -3 : 0); routeLine(afterPath,afterLayer,shared ? 3 : 0);
      lines.forEach(({line,title,edge}, k) => {
        title.textContent = `${edge.source} to ${edge.target}: ${decimal(edge.base_impedance)} before, ${decimal(comparison.upgraded.edges[k].cost)} after investment`;
      });
      nodeGroups.forEach(({group,circle,title,node}, k) => {
        const selected = node.id === origin;
        group.setAttribute('aria-pressed',selected); group.setAttribute('tabindex',selected ? '0' : '-1');
        group.classList.toggle('is-origin',selected); group.classList.toggle('is-destination',node.id === destination);
        circle.setAttribute('fill',gainColor(comparison.gains[k]));
        const description = `${node.id}, ${label(node.tier)}. Access ${decimal(comparison.before[k])} before and ${decimal(comparison.after[k])} after investment, ${gainLabel(comparison.gains[k])}. Select as origin.`;
        title.textContent=description; group.setAttribute('aria-label',description);
      });
      $('transport-origin').textContent=origin; $('transport-origin-type').textContent=label(n.tier);
      $('transport-gain').textContent=gainLabel(comparison.gains[i]);
      $('transport-before').textContent=decimal(comparison.before[i]); $('transport-after').textContent=decimal(comparison.after[i]);
      // One common axis for every place and income so changes stay comparable.
      $('transport-before-bar').style.width=`${comparison.before[i]/11*100}%`;
      $('transport-after-bar').style.width=`${comparison.after[i]/11*100}%`;
      $('transport-cost-before').textContent=decimal(beforeCost); $('transport-cost-after').textContent=decimal(afterCost);
      $('transport-path-before').textContent=beforePath.join(' → '); $('transport-path-after').textContent=afterPath.join(' → ');
      $('transport-path-insight').textContent=origin===destination ? 'Origin and destination are the same place.' :
        beforePath.join('|')!==afterPath.join('|') ? 'The improved corridor changes which route has the lowest travel cost.' :
        afterCost<beforeCost-1e-9 ? 'The route stays the same, but its travel cost falls.' : 'Travel cost on this route is unchanged.';
      $('transport-housing').textContent=n.initial_housing_cost>income*1.4 ? 'Initial housing cost exceeds this household’s pressure threshold.' : 'Initial housing cost is within this household’s pressure threshold.';
      $('transport-housing-values').textContent=`Housing cost ${decimal(n.initial_housing_cost)} · income-based threshold ${decimal(income*1.4)}`;
      $('transport-level-value').textContent=`${level} / 100`;
      $('transport-level').setAttribute('aria-valuetext',`${level} out of 100 investment intensity`);
      $('transport-income-value').textContent=`Income: ${income.toFixed(1)} model units`;
      $('transport-mobile-gain').textContent=`${origin}: ${gainLabel(comparison.gains[i])} access`;
      $('transport-mobile-route').textContent=`Travel cost to ${destination}: ${decimal(beforeCost)} → ${decimal(afterCost)}`;
      document.querySelectorAll('[data-income]').forEach(button=>button.setAttribute('aria-pressed',Number(button.dataset.income)===income));
      document.querySelectorAll('[data-destination]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.destination===destination));
      document.querySelectorAll('[data-origin]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.origin===origin));
      $('transport-announcement').textContent=`${origin}. Accessible opportunities ${decimal(comparison.before[i])} before and ${decimal(comparison.after[i])} after, a ${gainLabel(comparison.gains[i])} change. Route cost to ${destination}: ${decimal(beforeCost)} before and ${decimal(afterCost)} after.`;
      svg.dataset.origin=origin; svg.dataset.destination=destination; svg.dataset.level=level; svg.dataset.income=income;
    }
    $('transport-level').addEventListener('input',event=>{level=Number(event.target.value);comparison=model.compare(level,income);render();});
    document.querySelectorAll('[data-income]').forEach(button=>button.addEventListener('click',()=>{income=Number(button.dataset.income);comparison=model.compare(level,income);render();}));
    document.querySelectorAll('[data-destination]').forEach(button=>button.addEventListener('click',()=>{destination=button.dataset.destination;render();}));
    document.querySelectorAll('[data-origin]').forEach(button=>button.addEventListener('click',()=>selectOrigin(button.dataset.origin)));
    render();
    document.querySelectorAll('.transport-explorer button,.transport-explorer input').forEach(el=>el.disabled=false);
    $('transport-loading').hidden=true; $('transport-explorer').setAttribute('aria-busy','false');
  }
  init().catch(error=>{
    console.error(error);
    $('transport-loading').textContent='The interactive figure could not load. Reload the page to try again.';
    $('transport-loading').setAttribute('role','alert');
    $('transport-explorer').setAttribute('aria-busy','false');
  });
})();
