(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const ns = 'http://www.w3.org/2000/svg';
  const format = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 0});
  const metresPerDegree = 111320, longitudeScale = Math.cos(51.55 * Math.PI / 180);
  // A local metric projection is used only for display. Travel times are the saved network results.
  const project = ([lon, lat]) => [(lon - .22) * metresPerDegree * longitudeScale, -(lat - 51.55) * metresPerDegree];
  const maps = [];
  let geography, study, zoom = 1;
  const svgEl = (tag, attrs = {}, text) => {
    const node = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function geometryPath(geometry) {
    const line = (points, close) => points.map((xy, i) => {
      const [x, y] = project(xy);
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join('') + (close ? 'Z' : '');
    switch (geometry.type) {
      case 'LineString': return line(geometry.coordinates, false);
      case 'MultiLineString': return geometry.coordinates.map(r => line(r, false)).join('');
      case 'Polygon': return geometry.coordinates.map(r => line(r, true)).join('');
      case 'MultiPolygon': return geometry.coordinates.flatMap(p => p.map(r => line(r, true))).join('');
      default: return '';
    }
  }
  function updateView(map) {
    const width = map.svg.clientWidth, height = map.svg.clientHeight;
    if (!width || !height) return;
    const worldHeight = 3200 / zoom, worldWidth = worldHeight * width / height;
    // Keep panning within the supplied local street extent; no live basemap is requested.
    map.center[0] = Math.max(map.start[0] - 1500, Math.min(map.start[0] + 1500, map.center[0]));
    map.center[1] = Math.max(map.start[1] - 1500, Math.min(map.start[1] + 1500, map.center[1]));
    map.box = {x: map.center[0] - worldWidth / 2, y: map.center[1] - worldHeight / 2, width: worldWidth, height: worldHeight};
    map.svg.setAttribute('viewBox', `${map.box.x} ${map.box.y} ${worldWidth} ${worldHeight}`);
    map.entries.forEach(entry => {
      entry.bounds ??= entry.path.getBBox();
      const b = entry.bounds, v = map.box;
      const visible = b.x + b.width >= v.x && b.x <= v.x + v.width && b.y + b.height >= v.y && b.y <= v.y + v.height;
      if (visible !== entry.visible) {
        entry.path.setAttribute('aria-hidden', String(!visible));
        entry.path.setAttribute('tabindex', visible && entry.properties[`reached_${map.site.id}`] ? '0' : '-1');
        entry.visible = visible;
      }
    });
    const unit = worldHeight / height;
    map.points.forEach(node => node.setAttribute('r', (node.classList.contains('selected') ? 5.5 : 3.8) * unit));
    map.stores.forEach(node => {
      const [x, y] = node.position;
      node.setAttribute('x', x - 3.5 * unit); node.setAttribute('y', y - 3.5 * unit);
      node.setAttribute('width', 7 * unit); node.setAttribute('height', 7 * unit);
    });
    map.marker.setAttribute('r', 12 * unit);
    map.letter.setAttribute('font-size', 13 * unit);
    const scaleDistance = zoom < 2 ? 500 : zoom < 4 ? 200 : 100;
    map.scale.querySelector('span').textContent = `${scaleDistance} m`;
    map.scale.querySelector('i').style.width = `${scaleDistance / unit}px`;
  }
  function refreshViews() {
    maps.forEach(updateView);
    get('retail-zoom-out').disabled = zoom <= 1;
    get('retail-zoom-in').disabled = zoom >= 6;
  }
  function changeZoom(next, active, pointer) {
    const previous = zoom;
    zoom = Math.max(1, Math.min(6, next));
    if (active && pointer && active.box) {
      const rect = active.svg.getBoundingClientRect();
      const fx = (pointer[0] - rect.left) / rect.width - .5;
      const fy = (pointer[1] - rect.top) / rect.height - .5;
      active.center[0] += fx * active.box.width * (1 - previous / zoom);
      active.center[1] += fy * active.box.height * (1 - previous / zoom);
    }
    refreshViews();
  }
  function resetViews() {
    zoom = 1;
    maps.forEach(map => { map.center = [...map.start]; });
    refreshViews();
  }
  function selectArea(map, code) {
    if (code === map.selected || !map.entries.has(code)) return;
    const entry = map.entries.get(code), p = entry.properties;
    if (map.selected) {
      const old = map.entries.get(map.selected);
      old.path.classList.remove('selected'); old.point?.classList.remove('selected');
      old.path.setAttribute('aria-pressed', 'false');
    }
    map.selected = code;
    entry.path.classList.add('selected'); entry.path.setAttribute('aria-pressed', 'true');
    entry.point?.classList.add('selected');
    const minutes = p[`walk_minutes_${map.site.id}`], included = p[`reached_${map.site.id}`];
    const heading = document.createElement('p'), strong = document.createElement('strong'), status = document.createElement('span');
    strong.textContent = `Area ${code}`;
    status.textContent = included ? 'Included in estimate' : 'Outside the 15-minute threshold';
    heading.append(strong, status);
    const values = document.createElement('dl');
    const value = (label, text) => {
      const div = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = label; dd.textContent = text; div.append(dt, dd); values.append(div);
    };
    value('residents', format.format(p.population));
    value(minutes === null ? '' : 'min walk', minutes === null ? 'No connected route' : minutes.toFixed(1));
    map.detail.replaceChildren(heading, values);
    updateView(map);
  }
  function createMap(site, areaPaths, roads) {
    const svg = get(`retail-map-${site.id}`), start = project(site.network_coordinates);
    const map = {site, svg, start, center: [...start], entries: new Map(), points: [], stores: [], selected: null,
      detail: get(`retail-detail-${site.id}`), scale: get(`retail-scale-${site.id}`)};
    const pointsByCode = new Map(geography.centroids.features.map(f => [f.properties.code, f]));
    const areas = svgEl('g'), pointLayer = svgEl('g', {'aria-hidden': 'true'});
    for (const [code, pathData] of areaPaths) {
      const feature = pointsByCode.get(code);
      if (!feature) continue;
      const p = feature.properties, included = p[`reached_${site.id}`], minutes = p[`walk_minutes_${site.id}`];
      const path = svgEl('path', {d: pathData, class: `retail-area${included ? ' included' : ''}`,
        'data-area': code, tabindex: included ? 0 : -1, role: 'button', 'aria-pressed': 'false',
        'aria-label': `Census area ${code}, ${format.format(p.population)} residents, ${minutes === null ? 'no connected route' : minutes.toFixed(1) + ' minutes walking to ' + site.name}${included ? ', included in the estimate' : ', outside the threshold'}.`});
      const entry = {path, properties: p, coordinates: project(feature.geometry.coordinates)};
      if (included) {
        const [cx, cy] = entry.coordinates;
        entry.point = svgEl('circle', {cx, cy, class: 'retail-point'});
        map.points.push(entry.point); pointLayer.append(entry.point);
      }
      map.entries.set(code, entry);
      areas.append(path);
      path.addEventListener('focus', () => {
        selectArea(map, code);
        const [x, y] = entry.coordinates, box = map.box;
        if (box && (x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height)) {
          map.center = [x, y]; updateView(map);
        }
      });
      path.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); selectArea(map, code);}
      });
    }
    svg.replaceChildren(svgEl('title', {}, `Census areas included in the walking-access estimate for ${site.name}`), areas,
      svgEl('path', {d: roads, class: 'retail-roads', 'aria-hidden': 'true'}));
    const stores = svgEl('g', {'aria-hidden': 'true'});
    geography.existing_stores.forEach(store => {
      const marker = svgEl('rect', {class: 'retail-existing'});
      marker.position = project(store.coordinates); map.stores.push(marker); stores.append(marker);
    });
    svg.append(stores, pointLayer);
    map.marker = svgEl('circle', {cx: start[0], cy: start[1], class: 'retail-site-marker', 'aria-hidden': 'true'});
    map.letter = svgEl('text', {x: start[0], y: start[1], class: 'retail-site-letter', 'aria-hidden': 'true'}, site.id);
    svg.append(map.marker, map.letter);

    let pointer = null;
    svg.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      pointer = {id: event.pointerId, x: event.clientX, y: event.clientY, center: [...map.center], box: {...map.box}, moved: false};
      if (event.pointerType === 'mouse') svg.setPointerCapture(event.pointerId);
    });
    svg.addEventListener('pointermove', event => {
      if (!pointer) {
        if (event.pointerType !== 'touch') {
          const code = event.target.closest('[data-area]')?.getAttribute('data-area');
          if (code) selectArea(map, code);
        }
        return;
      }
      if (pointer.id !== event.pointerId) return;
      const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
      if (Math.hypot(dx, dy) < 5 && !pointer.moved) return;
      pointer.moved = true; svg.classList.add('is-dragging');
      map.center = [pointer.center[0] - dx * pointer.box.width / svg.clientWidth, pointer.center[1] - dy * pointer.box.height / svg.clientHeight];
      updateView(map);
    });
    const finishPointer = event => {
      if (!pointer || pointer.id !== event.pointerId) return;
      if (!pointer.moved && event.type === 'pointerup') {
        const target = document.elementFromPoint(event.clientX, event.clientY);
        const code = target?.closest('[data-area]')?.getAttribute('data-area');
        if (code && svg.contains(target)) selectArea(map, code);
      }
      if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
      pointer = null; svg.classList.remove('is-dragging');
    };
    svg.addEventListener('pointerup', finishPointer);
    svg.addEventListener('pointercancel', finishPointer);
    svg.addEventListener('lostpointercapture', () => {pointer = null; svg.classList.remove('is-dragging');});
    svg.addEventListener('wheel', event => {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? svg.clientHeight : 1);
      changeZoom(zoom * Math.exp(-Math.max(-180, Math.min(180, delta)) * .003), map, [event.clientX, event.clientY]);
    }, {passive: false});
    svg.addEventListener('keydown', event => {
      const key = event.key, arrows = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
      if (key in arrows) {
        event.preventDefault(); const [x, y] = arrows[key];
        map.center[0] += x * map.box.width * .15; map.center[1] += y * map.box.height * .15; updateView(map);
      } else if (['+', '=', '-', 'Home'].includes(key)) {
        event.preventDefault(); key === 'Home' ? resetViews() : changeZoom(zoom * (key === '-' ? 1 / 1.5 : 1.5));
      }
    });
    maps.push(map);
  }
  function bar(label, value, max, alternative) {
    const row = document.createElement('div'); row.className = 'horizontal-result';
    const line = document.createElement('div'); line.className = 'result-label';
    const name = document.createElement('span'); name.textContent = label;
    const count = document.createElement('strong'); count.textContent = format.format(value); line.append(name, count);
    const track = document.createElement('div'); track.className = 'result-track'; track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('div'); fill.className = 'result-bar' + (alternative ? ' alternative' : ''); fill.style.width = value / max * 100 + '%';
    track.append(fill); row.append(line, track); return row;
  }
  function drawBars() {
    const size = get('store-size').value;
    get('retail-demand-bars').replaceChildren(); get('retail-walk-bars').replaceChildren();
    ['A', 'B'].forEach(id => {
      const site = study.retail.sites[id], scenario = study.retail.scenarios.find(s => s.site === id && s.format === size);
      get('retail-demand-bars').append(bar(site.name, scenario.predicted_weekly_trips, 2000, id === 'B'));
      get('retail-walk-bars').append(bar(site.name, site.walking_residents, 7000, id === 'B'));
    });
    get('retail-conclusion').textContent = 'Walking counts are unchanged by store size. Shopping trips are rounded to the nearest whole trip.';
  }
  Promise.all(['retail-geography.json', 'urban-simulation.json'].map(async name => {
    const response = await fetch('assets/data/' + name);
    if (!response.ok) throw Error('Figure data unavailable');
    return response.json();
  })).then(([mapData, analysis]) => {
    geography = mapData; study = analysis;
    const paths = geography.output_areas.features.map(f => [f.properties.code, geometryPath(f.geometry)]);
    const roads = geography.local_streets.map(geometryPath).join('');
    geography.sites.forEach(site => createMap(site, paths, roads));
    refreshViews(); drawBars();
    get('store-size').addEventListener('change', drawBars);
    get('retail-zoom-in').addEventListener('click', () => changeZoom(zoom * 1.5));
    get('retail-zoom-out').addEventListener('click', () => changeZoom(zoom / 1.5));
    get('retail-map-reset').addEventListener('click', resetViews);
    const observer = new ResizeObserver(refreshViews);
    maps.forEach(map => observer.observe(map.svg));
  }).catch(error => {
    document.querySelectorAll('.retail-area-detail').forEach(node => {node.textContent = 'The map data could not load. Please refresh to try again.';});
    get('retail-conclusion').textContent = 'The figure data could not load. The results are described in the text above.';
    console.error(error);
  });
})();
