const cupFieldMap = (() => {
  const areas = {
    island: {label:'Berghem', name:'Berghem · vid dammen med ön', image:'maps/Karta_Berghem.jpg?v=high-res-1', width:1838, height:2048},
    meadow: {label:'Finalplan', name:'Finalplan · vid stora ängen', image:'maps/Karta_Finalplan.jpg?v=high-res-1', width:1838, height:2048}
  };
  const names = ['island','meadow'];
  function element(tag, label, className) {
    const node = document.createElement(tag);
    if (label) node.textContent = label;
    if (className) node.className = className;
    return node;
  }
  function button(label, className = 'btn light') {
    const control = element('button',label,className);
    control.type = 'button';
    return control;
  }
  function validPoint(point) {
    return point && names.includes(point.area) &&
      [point.x,point.y].every(value => Number.isInteger(value) && value >= 0 && value <= 1000) &&
      (point.angle === undefined || (Number.isInteger(point.angle) && point.angle >= 0 && point.angle < 360));
  }
  function map(area) {
    const surface = element('div','','field-map-surface');
    const {name,image:source,width,height} = areas[area];
    surface.style.aspectRatio = `${width} / ${height}`;
    const image = element('img');
    image.src = source;
    image.width = width;
    image.height = height;
    image.alt = 'Illustrerad karta över Mariehemsängarna, ' + name.toLowerCase();
    image.loading = 'lazy';
    image.draggable = false;
    surface.append(image);
    return surface;
  }
  function drawPins(surface, points, active) {
    surface.querySelectorAll('.field-map-pin').forEach(pin => pin.remove());
    for (const [plan,point] of points) {
      const pin = element('span','','field-map-pin');
      const arrow = element('span','','field-map-arrow');
      arrow.style.rotate = `${point.angle ?? 0}deg`;
      pin.append(arrow,element('span',String(plan),'field-map-number'));
      pin.style.left = `${point.x / 10}%`;
      pin.style.top = `${point.y / 10}%`;
      if (plan === active) pin.dataset.active = '';
      pin.title = 'Plan ' + plan;
      pin.setAttribute('aria-hidden','true');
      surface.append(pin);
    }
  }

  function editor(root, count, initial = {}) {
    const points = new Map(Object.entries(initial || {})
      .map(([plan,point]) => [Number(plan),point])
      .filter(([plan,point]) => Number.isInteger(plan) && plan >= 1 && plan <= 20 && validPoint(point))
      .map(([plan,point]) => [plan,{...point}]));
    let area = [...points.values()][0]?.area || names[0];
    const layout = element('div','','field-map-layout');
    const controls = element('div','','field-map-controls');
    const areaLabel = element('label','Område');
    const areaSelect = element('select','','select');
    for (const key of names) areaSelect.add(new Option(areas[key].name,key));
    areaSelect.value = area;
    areaLabel.append(areaSelect);
    const planLabel = element('label','Plan att placera');
    const planSelect = element('select','','select');
    planLabel.append(planSelect);
    const angleLabel = element('label','','field-map-angle');
    const angleCaption = element('span','Vrid plan ');
    const angleValue = element('span','0°');
    angleValue.setAttribute('aria-hidden','true');
    angleCaption.append(angleValue);
    const rotation = element('input');
    rotation.type = 'range';
    rotation.min = '0';
    rotation.max = '359';
    rotation.step = '1';
    rotation.setAttribute('aria-label','Vrid plan (grader)');
    angleLabel.append(angleCaption,rotation);
    const remove = button('Ta bort placering');
    const status = element('p','','field-map-status');
    status.setAttribute('role','status');
    controls.append(areaLabel,planLabel,angleLabel,remove,status);
    const artwork = element('div','','field-map-artwork');
    const caption = element('p','Illustrerad översiktskarta · ej skalenlig','field-map-caption');
    layout.append(controls,artwork);
    root.replaceChildren(layout);
    let surface;

    const active = () => Number(planSelect.value);
    const shownPoints = () => [...points].filter(([plan,point]) => plan <= count() && point.area === area);
    function repaint() {
      const point = points.get(active());
      drawPins(surface,shownPoints(),active());
      remove.disabled = rotation.disabled = !point;
      const angle = point?.angle ?? 0;
      rotation.value = angle;
      rotation.setAttribute('aria-valuetext',`${angle} grader`);
      angleValue.textContent = `${angle}°`;
      status.textContent = [...points.keys()].filter(plan => plan <= count()).length +
        ' av ' + count() + ' planer placerade.';
    }
    function place(x,y) {
      if (!active()) return;
      const clamp = value => Math.round(Math.min(1000,Math.max(0,value)));
      const angle = points.get(active())?.angle ?? 0;
      points.set(active(),{area,x:clamp(x),y:clamp(y),angle});
      repaint();
    }
    function showArea(value) {
      area = value;
      areaSelect.value = value;
      surface = map(area);
      const target = button('Placera vald plan på kartan','field-map-target');
      target.setAttribute('aria-label','Placera vald plan. Använd piltangenterna för att flytta markören.');
      surface.append(target);
      target.onclick = event => {
        if (!event.detail) {
          if (points.get(active())?.area !== area) place(500,500);
          return;
        }
        const rect = surface.getBoundingClientRect();
        place((event.clientX - rect.left) / rect.width * 1000,(event.clientY - rect.top) / rect.height * 1000);
      };
      target.onkeydown = event => {
        const offsets = {ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]};
        const direction = offsets[event.key];
        if (!direction) return;
        event.preventDefault();
        const point = points.get(active());
        const x = point?.area === area ? point.x : 500;
        const y = point?.area === area ? point.y : 500;
        const step = event.shiftKey ? 5 : 1;
        place(x + direction[0] * step,y + direction[1] * step);
      };
      artwork.replaceChildren(surface,caption);
      repaint();
    }
    function syncCount() {
      const selected = Math.min(active() || 1,count());
      planSelect.replaceChildren(...Array.from({length:count()},(_,i) => new Option('Plan ' + (i + 1),i + 1)));
      planSelect.value = selected;
      repaint();
    }
    areaSelect.onchange = () => showArea(areaSelect.value);
    planSelect.onchange = () => {
      const point = points.get(active());
      if (point && point.area !== area) showArea(point.area);
      else repaint();
    };
    rotation.oninput = () => {
      const point = points.get(active());
      if (!point) return;
      point.angle = Number(rotation.value);
      if (point.area !== area) showArea(point.area);
      else repaint();
    };
    remove.onclick = () => { points.delete(active()); repaint(); };
    showArea(area);
    syncCount();
    return {
      syncCount,
      value: () => Object.fromEntries([...points].filter(([plan]) => plan <= count())),
      reset: () => { points.clear(); planSelect.value = '1'; showArea(names[0]); syncCount(); }
    };
  }

  async function downloadMap(image,points,filename) {
    image.loading = 'eager';
    await image.decode();
    const canvas = element('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw Error('Bilden kunde inte skapas.');
    context.drawImage(image,0,0);
    const scale = canvas.width / 460;
    const orange = getComputedStyle(image).getPropertyValue('--site-orange').trim() || '#ff581c';
    const triangle = (halfWidth,top,bottom,color) => {
      context.fillStyle = color;
      context.beginPath();
      context.moveTo(-halfWidth,top);
      context.lineTo(halfWidth,top);
      context.lineTo(0,bottom);
      context.closePath();
      context.fill();
    };
    for (const [plan,point] of points) {
      context.save();
      context.translate(point.x * canvas.width / 1000,point.y * canvas.height / 1000);
      context.scale(scale,scale);
      context.save();
      context.rotate((point.angle ?? 0) * Math.PI / 180);
      triangle(20,-34,34,'#fffaf0');
      triangle(16,-31,26,orange);
      context.restore();
      context.fillStyle = '#18242b';
      context.beginPath();
      context.arc(0,0,11,0,2 * Math.PI);
      context.fill();
      context.fillStyle = 'white';
      context.font = 'bold 12px sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(String(plan),0,0);
      context.restore();
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
    if (!blob) throw Error('Bilden kunde inte skapas.');
    const url = URL.createObjectURL(blob);
    const link = element('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),60000);
  }

  function show(root, fieldMap, count, cupName) {
    const filePrefix = (cupName || 'cup').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'') || 'cup';
    root.replaceChildren();
    for (const area of names) {
      const points = Object.entries(fieldMap || {})
        .map(([plan,point]) => [Number(plan),point])
        .filter(([plan,point]) => Number.isInteger(plan) && plan >= 1 && plan <= count &&
          validPoint(point) && point.area === area)
        .sort(([a],[b]) => a - b);
      if (!points.length) continue;
      const figure = element('figure','','field-map-figure');
      const surface = map(area);
      drawPins(surface,points);
      const caption = element('figcaption',areas[area].name + ' · ' +
        points.map(([plan]) => 'Plan ' + plan).join(', '),'field-map-caption');
      const download = button('Ladda ner plankarta');
      download.setAttribute('aria-label','Ladda ner plankarta för ' + areas[area].label);
      const status = element('span','','field-map-caption');
      status.setAttribute('role','status');
      const actions = element('div','','field-map-download');
      actions.append(download,status);
      caption.append(actions);
      download.onclick = async () => {
        download.disabled = true;
        status.textContent = '';
        try {
          await downloadMap(surface.querySelector('img'),points,
            `${filePrefix}-${areas[area].label.toLowerCase()}-plankarta.png`);
        } catch {
          status.textContent = 'Kartan kunde inte laddas ner. Försök igen.';
        } finally { download.disabled = false; }
      };
      figure.append(surface,caption);
      root.append(figure);
    }
    root.hidden = !root.childElementCount;
  }
  function planLabel(name, fieldMap) {
    const plan = /^Plan ([1-9]|1[0-9]|20)$/i.exec(name || '')?.[1];
    const point = plan ? fieldMap?.[plan] : null;
    return validPoint(point) ? `${name} · ${areas[point.area].label}` : name;
  }
  return {editor,show,planLabel};
})();
