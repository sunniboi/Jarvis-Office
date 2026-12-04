/* ===== JARVIS OFFICE v2 — DRAW (Vektorgrafik) ===== */

function initDraw(container) {
  let tool = 'select';
  let fillColor = '#7c3aed';
  let strokeColor = '#1e1b4b';
  let strokeWidth = 2;
  let strokeStyle = 'solid'; // solid | dashed | dotted
  let noFill = false;
  let shapes = [];
  let selected = []; // array of ids (multi-select)
  let dragging = null; // { shapes: [{shape, ox, oy}] }
  let drawing = null;
  let rubberBand = null; // {x,y,w,h}
  let resizing = null; // { shape, handle, startX, startY, origShape }
  let clipboard = [];
  let history = [];
  let historyIndex = -1;
  let docId = null;
  let isDirty = false;
  let snapEnabled = true;
  let gridEnabled = true;
  const GRID = 10;
  const MAX_HISTORY = 50;

  // ── DOM ──────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <div class="app-chrome draw-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück">${icon('arrowLeft', 18)}</button>
        <span class="app-title" id="draw-title" contenteditable="true">Zeichnung1</span>
        <div class="titlebar-actions">
          <button class="btn btn-ghost btn-sm" id="draw-new">${icon('filePlus', 15)} Neu</button>
          <button class="btn btn-ghost btn-sm" id="draw-open">${icon('folderOpen', 15)} Öffnen</button>
          <button class="btn btn-primary btn-sm" id="draw-save">${icon('save', 15)} Speichern</button>
        </div>
      </div>
      <div class="toolbar" style="flex-wrap:wrap;gap:4px">
        <div class="toolbar-group" role="radiogroup" aria-label="Werkzeug">
          <button class="tb-btn tool-btn active" data-tool="select"       title="Auswählen">${icon('eye', 16)}</button>
          <button class="tb-btn tool-btn"         data-tool="rect"        title="Rechteck">▭</button>
          <button class="tb-btn tool-btn"         data-tool="roundrect"   title="Abgerundetes Rechteck">▢</button>
          <button class="tb-btn tool-btn"         data-tool="ellipse"     title="Ellipse">◯</button>
          <button class="tb-btn tool-btn"         data-tool="line"        title="Linie">╱</button>
          <button class="tb-btn tool-btn"         data-tool="arrow"       title="Pfeil">→</button>
          <button class="tb-btn tool-btn"         data-tool="diamond"     title="Raute">◇</button>
          <button class="tb-btn tool-btn"         data-tool="triangle"    title="Dreieck">△</button>
          <button class="tb-btn tool-btn"         data-tool="star"        title="Stern">★</button>
          <button class="tb-btn tool-btn"         data-tool="text"        title="Text">T</button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <label class="tb-label">Fill</label>
          <input type="color" id="draw-fill" value="${fillColor}" class="tb-color" title="Füllfarbe" />
          <label class="tb-label" style="display:flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="draw-no-fill" /> Kein
          </label>
          <label class="tb-label">Strich</label>
          <input type="color" id="draw-stroke" value="${strokeColor}" class="tb-color" title="Strichfarbe" />
          <input type="range" id="draw-sw" min="1" max="20" value="${strokeWidth}" class="tb-range" title="Strichbreite" style="width:60px" />
          <select id="draw-stroke-style" class="tb-select" title="Strichart" style="width:110px">
            <option value="solid">Durchgezogen</option>
            <option value="dashed">Gestrichelt</option>
            <option value="dotted">Gepunktet</option>
          </select>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="draw-to-front" title="Ganz nach vorne">⤒</button>
          <button class="btn btn-ghost btn-sm" id="draw-forward"  title="Nach vorne">↑</button>
          <button class="btn btn-ghost btn-sm" id="draw-backward" title="Nach hinten">↓</button>
          <button class="btn btn-ghost btn-sm" id="draw-to-back"  title="Ganz nach hinten">⤓</button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="draw-align-left"   title="Links ausrichten">⇤</button>
          <button class="btn btn-ghost btn-sm" id="draw-align-cx"     title="Mitte H">↔</button>
          <button class="btn btn-ghost btn-sm" id="draw-align-right"  title="Rechts">⇥</button>
          <button class="btn btn-ghost btn-sm" id="draw-align-top"    title="Oben">⇡</button>
          <button class="btn btn-ghost btn-sm" id="draw-align-cy"     title="Mitte V">↕</button>
          <button class="btn btn-ghost btn-sm" id="draw-align-bottom" title="Unten">⇣</button>
          <button class="btn btn-ghost btn-sm" id="draw-distrib-h"    title="Verteilen H">⇔</button>
          <button class="btn btn-ghost btn-sm" id="draw-distrib-v"    title="Verteilen V">⇕</button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <label class="tb-label" style="display:flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="draw-grid" ${gridEnabled ? 'checked' : ''} /> Grid
          </label>
          <label class="tb-label" style="display:flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="draw-snap" ${snapEnabled ? 'checked' : ''} /> Snap
          </label>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="draw-delete-sel" disabled>${icon('trash', 15)} Löschen</button>
          <button class="btn btn-ghost btn-sm" id="draw-export-svg">${icon('download', 15)} SVG</button>
          <button class="btn btn-ghost btn-sm" id="draw-export-png">${icon('download', 15)} PNG</button>
        </div>
      </div>
      <div class="draw-workspace" style="display:flex;flex:1;overflow:hidden;min-height:0">
        <div class="draw-scroll" style="flex:1;overflow:auto;position:relative">
          <svg id="draw-canvas" class="draw-canvas" tabindex="0"
               xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"
               aria-label="Zeichenfläche" role="application"></svg>
        </div>
        <div class="draw-props-panel" id="draw-props" style="width:200px;border-left:1px solid var(--border);padding:10px;overflow-y:auto;flex-shrink:0;display:none">
          <div class="props-title" style="font-weight:600;margin-bottom:8px">Eigenschaften</div>
          <div class="form-group"><label>X</label><input type="number" id="prop-x" class="prop-input" /></div>
          <div class="form-group"><label>Y</label><input type="number" id="prop-y" class="prop-input" /></div>
          <div class="form-group"><label>Breite</label><input type="number" id="prop-w" class="prop-input" /></div>
          <div class="form-group"><label>Höhe</label><input type="number" id="prop-h" class="prop-input" /></div>
          <div class="form-group"><label>Rotation°</label><input type="number" id="prop-r" class="prop-input" value="0" /></div>
        </div>
      </div>
      <div class="statusbar">
        <span id="draw-info">Werkzeug: Auswählen</span>
        <span id="draw-dirty"></span>
      </div>
    </div>
  `;

  const svg      = container.querySelector('#draw-canvas');
  const titleEl  = container.querySelector('#draw-title');
  const dirtyEl  = container.querySelector('#draw-dirty');
  const infoEl   = container.querySelector('#draw-info');
  const fillIn   = container.querySelector('#draw-fill');
  const noFillCb = container.querySelector('#draw-no-fill');
  const strokeIn = container.querySelector('#draw-stroke');
  const swIn     = container.querySelector('#draw-sw');
  const ssIn     = container.querySelector('#draw-stroke-style');
  const delBtn   = container.querySelector('#draw-delete-sel');
  const propsPanel = container.querySelector('#draw-props');

  function markDirty() { isDirty = true; dirtyEl.textContent = '● Ungespeichert'; }
  function markClean() { isDirty = false; dirtyEl.textContent = ''; }

  // ── SVG helpers ───────────────────────────────────────────────────────────
  const NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }

  function snapVal(v) { return snapEnabled ? Math.round(v / GRID) * GRID : v; }

  function dashArray(style, sw) {
    if (style === 'dashed') return `${sw * 4},${sw * 2}`;
    if (style === 'dotted') return `${sw},${sw * 2}`;
    return 'none';
  }

  function polygonPoints(s) {
    const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
    if (s.type === 'diamond') {
      return `${cx},${s.y} ${s.x + s.w},${cy} ${cx},${s.y + s.h} ${s.x},${cy}`;
    }
    if (s.type === 'triangle') {
      return `${cx},${s.y} ${s.x + s.w},${s.y + s.h} ${s.x},${s.y + s.h}`;
    }
    if (s.type === 'star') {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const angle = (Math.PI / 5) * i - Math.PI / 2;
        const r = i % 2 === 0 ? Math.min(s.w, s.h) / 2 : Math.min(s.w, s.h) / 4;
        pts.push(`${cx + r * Math.cos(angle)},${cy + r * Math.sin(angle)}`);
      }
      return pts.join(' ');
    }
    return '';
  }

  function shapeToEl(s) {
    const da = dashArray(s.strokeStyle || 'solid', s.sw);
    const baseAttrs = {
      fill: s.noFill ? 'none' : (s.fill || 'none'),
      stroke: s.stroke || '#000',
      'stroke-width': s.sw,
      'stroke-dasharray': da,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    };
    if (s.rotation) {
      const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
      baseAttrs.transform = `rotate(${s.rotation},${cx},${cy})`;
    }
    let el;
    if (s.type === 'rect') {
      el = svgEl('rect', { ...baseAttrs, x: s.x, y: s.y, width: Math.abs(s.w), height: Math.abs(s.h) });
    } else if (s.type === 'roundrect') {
      el = svgEl('rect', { ...baseAttrs, x: s.x, y: s.y, width: Math.abs(s.w), height: Math.abs(s.h), rx: 10, ry: 10 });
    } else if (s.type === 'ellipse') {
      el = svgEl('ellipse', { ...baseAttrs, cx: s.x + s.w / 2, cy: s.y + s.h / 2, rx: Math.abs(s.w / 2), ry: Math.abs(s.h / 2) });
    } else if (s.type === 'line') {
      el = svgEl('line', { ...baseAttrs, x1: s.x, y1: s.y, x2: s.x + s.w, y2: s.y + s.h, fill: 'none' });
    } else if (s.type === 'arrow') {
      const markId = 'arrow-' + s.id;
      el = document.createElementNS(NS, 'g');
      let defs = svg.querySelector('defs');
      if (!defs) { defs = svgEl('defs', {}); svg.insertBefore(defs, svg.firstChild); }
      let marker = defs.querySelector('#' + markId);
      if (!marker) {
        marker = svgEl('marker', { id: markId, markerWidth: 10, markerHeight: 7, refX: 10, refY: 3.5, orient: 'auto' });
        const poly = svgEl('polygon', { points: '0 0, 10 3.5, 0 7', fill: s.stroke || '#000' });
        marker.appendChild(poly); defs.appendChild(marker);
      } else {
        marker.querySelector('polygon').setAttribute('fill', s.stroke || '#000');
      }
      const line = svgEl('line', { ...baseAttrs, x1: s.x, y1: s.y, x2: s.x + s.w, y2: s.y + s.h, 'marker-end': `url(#${markId})`, fill: 'none' });
      el.appendChild(line);
    } else if (s.type === 'diamond' || s.type === 'triangle' || s.type === 'star') {
      el = svgEl('polygon', { ...baseAttrs, points: polygonPoints(s) });
    } else if (s.type === 'text') {
      el = svgEl('text', { x: s.x, y: s.y, fill: s.stroke || '#000', 'font-size': 16, 'font-family': 'var(--font-sans)' });
      el.textContent = s.text || '';
      delete el._drawNoHit;
    } else return null;
    el.dataset.id = s.id;
    return el;
  }

  // ── Render ────────────────────────────────────────────────────────────────
  function renderAll() {
    // Build defs + grid first time
    if (!svg.querySelector('defs')) svg.insertBefore(svgEl('defs', {}), svg.firstChild);
    updateGrid();

    const existing = new Map();
    svg.querySelectorAll('[data-id]').forEach(e => {
      if (e.dataset.id) existing.set(e.dataset.id, e);
    });
    // remove deleted (not handles/rubber)
    for (const [id, el] of existing) {
      if (!shapes.find(s => s.id === id)) el.remove();
    }
    shapes.forEach(s => {
      const oldEl = existing.get(s.id);
      const newEl = shapeToEl(s);
      if (!newEl) return;
      newEl.style.cursor = tool === 'select' ? 'move' : 'crosshair';
      if (oldEl) oldEl.replaceWith(newEl);
      else svg.appendChild(newEl);
    });
    renderHandles();
    updatePropsPanel();
  }

  // ── Grid ──────────────────────────────────────────────────────────────────
  function updateGrid() {
    let defs = svg.querySelector('defs');
    if (!defs) { defs = svgEl('defs', {}); svg.insertBefore(defs, svg.firstChild); }
    let pat = defs.querySelector('#jarvis-grid');
    if (gridEnabled) {
      if (!pat) {
        pat = svgEl('pattern', { id: 'jarvis-grid', width: GRID, height: GRID, patternUnits: 'userSpaceOnUse' });
        const path = svgEl('path', { d: `M ${GRID} 0 L 0 0 0 ${GRID}`, fill: 'none', stroke: 'rgba(100,100,100,0.2)', 'stroke-width': '0.5' });
        pat.appendChild(path); defs.appendChild(pat);
      }
      svg.style.backgroundImage = 'none';
      let gridRect = svg.querySelector('#grid-bg');
      if (!gridRect) {
        gridRect = svgEl('rect', { id: 'grid-bg', x: 0, y: 0, width: '100%', height: '100%', fill: 'url(#jarvis-grid)' });
        svg.insertBefore(gridRect, svg.firstChild.nextSibling);
      }
    } else {
      svg.querySelector('#grid-bg')?.remove();
    }
  }

  // ── Resize Handles ────────────────────────────────────────────────────────
  function renderHandles() {
    svg.querySelectorAll('.draw-handle, .draw-sel-rect').forEach(e => e.remove());
    if (selected.length !== 1) return;
    const s = shapes.find(sh => sh.id === selected[0]);
    if (!s || s.type === 'text') return;
    const { x, y, w, h } = s;
    const handles = [
      { hx: x, hy: y, cursor: 'nw-resize', dir: 'nw' },
      { hx: x + w / 2, hy: y, cursor: 'n-resize', dir: 'n' },
      { hx: x + w, hy: y, cursor: 'ne-resize', dir: 'ne' },
      { hx: x + w, hy: y + h / 2, cursor: 'e-resize', dir: 'e' },
      { hx: x + w, hy: y + h, cursor: 'se-resize', dir: 'se' },
      { hx: x + w / 2, hy: y + h, cursor: 's-resize', dir: 's' },
      { hx: x, hy: y + h, cursor: 'sw-resize', dir: 'sw' },
      { hx: x, hy: y + h / 2, cursor: 'w-resize', dir: 'w' },
    ];
    // selection outline
    const sel = svgEl('rect', { x, y, width: w, height: h, fill: 'none', stroke: '#3b82f6', 'stroke-width': 1.5, 'stroke-dasharray': '4 2', class: 'draw-sel-rect', 'pointer-events': 'none' });
    svg.appendChild(sel);
    handles.forEach(({ hx, hy, cursor, dir }) => {
      const rect = svgEl('rect', { x: hx - 5, y: hy - 5, width: 10, height: 10, fill: '#3b82f6', stroke: '#fff', 'stroke-width': 1.5, rx: 2, class: 'draw-handle', 'data-dir': dir, style: `cursor:${cursor}` });
      svg.appendChild(rect);
    });
  }

  // ── Props Panel ───────────────────────────────────────────────────────────
  function updatePropsPanel() {
    if (selected.length !== 1) { propsPanel.style.display = 'none'; return; }
    const s = shapes.find(sh => sh.id === selected[0]);
    if (!s) { propsPanel.style.display = 'none'; return; }
    propsPanel.style.display = '';
    container.querySelector('#prop-x').value = Math.round(s.x);
    container.querySelector('#prop-y').value = Math.round(s.y);
    container.querySelector('#prop-w').value = Math.round(s.w);
    container.querySelector('#prop-h').value = Math.round(s.h);
    container.querySelector('#prop-r').value = s.rotation || 0;
  }

  ['prop-x', 'prop-y', 'prop-w', 'prop-h', 'prop-r'].forEach(id => {
    container.querySelector('#' + id).addEventListener('change', () => {
      if (selected.length !== 1) return;
      const s = shapes.find(sh => sh.id === selected[0]);
      if (!s) return;
      s.x = Number(container.querySelector('#prop-x').value);
      s.y = Number(container.querySelector('#prop-y').value);
      s.w = Number(container.querySelector('#prop-w').value);
      s.h = Number(container.querySelector('#prop-h').value);
      s.rotation = Number(container.querySelector('#prop-r').value);
      pushHistory(); markDirty(); renderAll();
    });
  });

  // ── History ───────────────────────────────────────────────────────────────
  function pushHistory() {
    const snap = JSON.stringify(shapes);
    if (historyIndex < history.length - 1) history.splice(historyIndex + 1);
    history.push(snap);
    if (history.length > MAX_HISTORY) history.shift();
    historyIndex = history.length - 1;
  }

  function undo() {
    if (historyIndex <= 0) return;
    historyIndex--;
    shapes = JSON.parse(history[historyIndex]);
    selected = []; markDirty(); renderAll();
  }

  function redo() {
    if (historyIndex >= history.length - 1) return;
    historyIndex++;
    shapes = JSON.parse(history[historyIndex]);
    selected = []; markDirty(); renderAll();
  }

  // ── Pointer events ────────────────────────────────────────────────────────
  function svgCoords(e) {
    const rect = svg.getBoundingClientRect();
    const svgW = Number(svg.getAttribute('width')) || svg.clientWidth;
    const svgH = Number(svg.getAttribute('height')) || svg.clientHeight;
    const scaleX = svgW / rect.width;
    const scaleY = svgH / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  svg.addEventListener('pointerdown', e => {
    const coords = svgCoords(e);
    // check resize handle first
    const handleEl = e.target.closest('.draw-handle');
    if (handleEl && selected.length === 1) {
      const s = shapes.find(sh => sh.id === selected[0]);
      if (s) {
        resizing = { shape: s, dir: handleEl.dataset.dir, startX: coords.x, startY: coords.y, origShape: { ...s } };
        svg.setPointerCapture(e.pointerId);
        return;
      }
    }

    if (tool === 'select') {
      const target = e.target.closest('[data-id]');
      if (target && target.dataset.id) {
        const id = target.dataset.id;
        if (e.shiftKey) {
          if (selected.includes(id)) selected = selected.filter(x => x !== id);
          else selected.push(id);
        } else {
          if (!selected.includes(id)) selected = [id];
        }
        // start drag
        const selShapes = shapes.filter(s => selected.includes(s.id));
        dragging = { shapes: selShapes.map(s => ({ shape: s, ox: coords.x - s.x, oy: coords.y - s.y })) };
        delBtn.disabled = selected.length === 0;
        svg.setPointerCapture(e.pointerId);
        renderAll();
      } else {
        // rubber band start
        selected = [];
        rubberBand = { x: coords.x, y: coords.y, w: 0, h: 0 };
        delBtn.disabled = true;
        renderAll();
      }
      return;
    }

    if (tool === 'text') {
      const { x, y } = coords;
      showModal(`
        <h3>Text eingeben</h3>
        <div class="form-group"><input type="text" id="text-input" value="" placeholder="Text…" /></div>
        <div class="modal-actions">
          <button class="btn btn-ghost btn-cancel">Abbrechen</button>
          <button class="btn btn-primary btn-ok">Einfügen</button>
        </div>
      `, (modal) => {
        const t = modal.querySelector('#text-input').value;
        if (!t) return;
        pushHistory();
        shapes.push({ id: JarvisDB.genId(), type: 'text', x, y, w: 0, h: 0, text: t, stroke: strokeColor, sw: strokeWidth, noFill: true });
        markDirty(); renderAll();
      });
      return;
    }

    const { x, y } = coords;
    const sx = snapVal(x), sy = snapVal(y);
    drawing = { id: JarvisDB.genId(), type: tool, x: sx, y: sy, w: 0, h: 0,
      stroke: strokeColor, fill: fillColor, noFill, sw: strokeWidth, strokeStyle };
    svg.setPointerCapture(e.pointerId);
  });

  svg.addEventListener('pointermove', e => {
    const coords = svgCoords(e);

    if (resizing) {
      const { shape, dir, startX, startY, origShape } = resizing;
      const dx = coords.x - startX, dy = coords.y - startY;
      if (dir.includes('e')) shape.w = snapVal(origShape.w + dx);
      if (dir.includes('s')) shape.h = snapVal(origShape.h + dy);
      if (dir.includes('w')) { shape.x = snapVal(origShape.x + dx); shape.w = snapVal(origShape.w - dx); }
      if (dir.includes('n')) { shape.y = snapVal(origShape.y + dy); shape.h = snapVal(origShape.h - dy); }
      renderAll(); return;
    }

    if (dragging) {
      dragging.shapes.forEach(({ shape, ox, oy }) => {
        shape.x = snapVal(coords.x - ox);
        shape.y = snapVal(coords.y - oy);
      });
      renderAll(); return;
    }

    if (rubberBand) {
      rubberBand.w = coords.x - rubberBand.x;
      rubberBand.h = coords.y - rubberBand.y;
      let rb = svg.querySelector('#rubber-band');
      if (!rb) {
        rb = svgEl('rect', { id: 'rubber-band', fill: 'rgba(59,130,246,0.1)', stroke: '#3b82f6', 'stroke-width': 1, 'stroke-dasharray': '4 2', 'pointer-events': 'none' });
        svg.appendChild(rb);
      }
      const rx = rubberBand.w >= 0 ? rubberBand.x : rubberBand.x + rubberBand.w;
      const ry = rubberBand.h >= 0 ? rubberBand.y : rubberBand.y + rubberBand.h;
      rb.setAttribute('x', rx); rb.setAttribute('y', ry);
      rb.setAttribute('width', Math.abs(rubberBand.w)); rb.setAttribute('height', Math.abs(rubberBand.h));
      return;
    }

    if (drawing) {
      const { x, y } = coords;
      drawing.w = snapVal(x) - drawing.x;
      drawing.h = snapVal(y) - drawing.y;
      svg.querySelector('#draw-preview')?.remove();
      const prev = shapeToEl({ ...drawing, id: 'draw-preview' });
      if (prev) { prev.id = 'draw-preview'; prev.dataset.id = ''; svg.appendChild(prev); }
    }
  });

  svg.addEventListener('pointerup', e => {
    if (resizing) {
      pushHistory(); markDirty();
      resizing = null; renderAll(); return;
    }
    if (dragging) {
      pushHistory(); markDirty();
      dragging = null; renderAll(); return;
    }
    if (rubberBand) {
      svg.querySelector('#rubber-band')?.remove();
      const rx1 = Math.min(rubberBand.x, rubberBand.x + rubberBand.w);
      const ry1 = Math.min(rubberBand.y, rubberBand.y + rubberBand.h);
      const rx2 = Math.max(rubberBand.x, rubberBand.x + rubberBand.w);
      const ry2 = Math.max(rubberBand.y, rubberBand.y + rubberBand.h);
      selected = shapes.filter(s => s.x >= rx1 && s.y >= ry1 && s.x + s.w <= rx2 && s.y + s.h <= ry2).map(s => s.id);
      rubberBand = null;
      delBtn.disabled = selected.length === 0;
      renderAll(); return;
    }
    if (drawing) {
      svg.querySelector('#draw-preview')?.remove();
      if (Math.abs(drawing.w) > 3 || Math.abs(drawing.h) > 3) {
        pushHistory();
        shapes.push({ ...drawing });
        markDirty(); renderAll();
      }
      drawing = null;
    }
  });

  // ── Double-click: inline text edit ────────────────────────────────────────
  svg.addEventListener('dblclick', e => {
    const target = e.target.closest('[data-id]');
    if (!target || !target.dataset.id) return;
    const s = shapes.find(sh => sh.id === target.dataset.id);
    if (!s) return;
    const svgRect = svg.getBoundingClientRect();
    const svgW = Number(svg.getAttribute('width')) || svg.clientWidth;
    const svgH = Number(svg.getAttribute('height')) || svg.clientHeight;
    const scaleX = svgRect.width / svgW;
    const scaleY = svgRect.height / svgH;
    const fo = svgEl('foreignObject', {
      x: s.x, y: s.y, width: Math.max(s.w, 100) || 150, height: Math.max(s.h, 30) || 40,
      id: 'inline-text-fo',
    });
    const div = document.createElement('div');
    div.contentEditable = 'true';
    div.style.cssText = `width:100%;height:100%;background:rgba(255,255,255,0.9);color:#111;font-size:14px;padding:4px;box-sizing:border-box;outline:2px solid #3b82f6;border-radius:3px`;
    div.textContent = s.text || '';
    fo.appendChild(div);
    svg.appendChild(fo);
    div.focus();
    const finish = () => {
      s.text = div.textContent;
      fo.remove();
      pushHistory(); markDirty(); renderAll();
    };
    div.addEventListener('blur', finish, { once: true });
    div.addEventListener('keydown', ev => { if (ev.key === 'Escape') { fo.remove(); } });
  });

  // ── Toolbar wiring ────────────────────────────────────────────────────────
  container.querySelectorAll('.tool-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      tool = btn.dataset.tool;
      infoEl.textContent = `Werkzeug: ${btn.title || tool}`;
      svg.style.cursor = tool === 'select' ? 'default' : 'crosshair';
    });
  });

  fillIn.addEventListener('input', () => { fillColor = fillIn.value; applyToSelected('fill', fillColor); });
  noFillCb.addEventListener('change', () => { noFill = noFillCb.checked; applyToSelected('noFill', noFill); });
  strokeIn.addEventListener('input', () => { strokeColor = strokeIn.value; applyToSelected('stroke', strokeColor); });
  swIn.addEventListener('input', () => { strokeWidth = Number(swIn.value); applyToSelected('sw', strokeWidth); });
  ssIn.addEventListener('change', () => { strokeStyle = ssIn.value; applyToSelected('strokeStyle', strokeStyle); });
  container.querySelector('#draw-grid').addEventListener('change', e => { gridEnabled = e.target.checked; renderAll(); });
  container.querySelector('#draw-snap').addEventListener('change', e => { snapEnabled = e.target.checked; });

  function applyToSelected(prop, val) {
    if (selected.length === 0) return;
    selected.forEach(id => { const s = shapes.find(sh => sh.id === id); if (s) s[prop] = val; });
    pushHistory(); markDirty(); renderAll();
  }

  delBtn.addEventListener('click', () => {
    if (!selected.length) return;
    shapes = shapes.filter(s => !selected.includes(s.id));
    selected = []; delBtn.disabled = true;
    pushHistory(); markDirty(); renderAll();
  });

  // ── Z-Order ───────────────────────────────────────────────────────────────
  container.querySelector('#draw-to-front').addEventListener('click', () => {
    if (!selected.length) return;
    const sel = shapes.filter(s => selected.includes(s.id));
    shapes = shapes.filter(s => !selected.includes(s.id)).concat(sel);
    pushHistory(); markDirty(); renderAll();
  });
  container.querySelector('#draw-to-back').addEventListener('click', () => {
    if (!selected.length) return;
    const sel = shapes.filter(s => selected.includes(s.id));
    shapes = sel.concat(shapes.filter(s => !selected.includes(s.id)));
    pushHistory(); markDirty(); renderAll();
  });
  container.querySelector('#draw-forward').addEventListener('click', () => {
    if (selected.length !== 1) return;
    const idx = shapes.findIndex(s => s.id === selected[0]);
    if (idx < shapes.length - 1) { [shapes[idx], shapes[idx + 1]] = [shapes[idx + 1], shapes[idx]]; pushHistory(); markDirty(); renderAll(); }
  });
  container.querySelector('#draw-backward').addEventListener('click', () => {
    if (selected.length !== 1) return;
    const idx = shapes.findIndex(s => s.id === selected[0]);
    if (idx > 0) { [shapes[idx], shapes[idx - 1]] = [shapes[idx - 1], shapes[idx]]; pushHistory(); markDirty(); renderAll(); }
  });

  // ── Align / Distribute ────────────────────────────────────────────────────
  function getSelShapes() { return shapes.filter(s => selected.includes(s.id)); }
  function alignOp(fn) {
    if (!selected.length) return;
    const sel = getSelShapes();
    fn(sel);
    pushHistory(); markDirty(); renderAll();
  }
  container.querySelector('#draw-align-left').addEventListener('click', () => alignOp(sel => { const minX = Math.min(...sel.map(s => s.x)); sel.forEach(s => s.x = minX); }));
  container.querySelector('#draw-align-right').addEventListener('click', () => alignOp(sel => { const maxX = Math.max(...sel.map(s => s.x + s.w)); sel.forEach(s => s.x = maxX - s.w); }));
  container.querySelector('#draw-align-top').addEventListener('click', () => alignOp(sel => { const minY = Math.min(...sel.map(s => s.y)); sel.forEach(s => s.y = minY); }));
  container.querySelector('#draw-align-bottom').addEventListener('click', () => alignOp(sel => { const maxY = Math.max(...sel.map(s => s.y + s.h)); sel.forEach(s => s.y = maxY - s.h); }));
  container.querySelector('#draw-align-cx').addEventListener('click', () => alignOp(sel => { const cx = (Math.min(...sel.map(s => s.x)) + Math.max(...sel.map(s => s.x + s.w))) / 2; sel.forEach(s => s.x = cx - s.w / 2); }));
  container.querySelector('#draw-align-cy').addEventListener('click', () => alignOp(sel => { const cy = (Math.min(...sel.map(s => s.y)) + Math.max(...sel.map(s => s.y + s.h))) / 2; sel.forEach(s => s.y = cy - s.h / 2); }));
  container.querySelector('#draw-distrib-h').addEventListener('click', () => alignOp(sel => {
    if (sel.length < 3) return;
    sel.sort((a, b) => a.x - b.x);
    const totalW = sel.reduce((a, s) => a + s.w, 0);
    const space = (sel[sel.length - 1].x + sel[sel.length - 1].w - sel[0].x - totalW) / (sel.length - 1);
    let cx = sel[0].x + sel[0].w;
    for (let i = 1; i < sel.length - 1; i++) { sel[i].x = cx + space; cx = sel[i].x + sel[i].w; }
  }));
  container.querySelector('#draw-distrib-v').addEventListener('click', () => alignOp(sel => {
    if (sel.length < 3) return;
    sel.sort((a, b) => a.y - b.y);
    const totalH = sel.reduce((a, s) => a + s.h, 0);
    const space = (sel[sel.length - 1].y + sel[sel.length - 1].h - sel[0].y - totalH) / (sel.length - 1);
    let cy = sel[0].y + sel[0].h;
    for (let i = 1; i < sel.length - 1; i++) { sel[i].y = cy + space; cy = sel[i].y + sel[i].h; }
  }));

  // ── Export ────────────────────────────────────────────────────────────────
  container.querySelector('#draw-export-svg').addEventListener('click', () => {
    const w = svg.getAttribute('width') || 800, h = svg.getAttribute('height') || 600;
    const inner = svg.innerHTML;
    const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inner}</svg>`;
    downloadFile(svgStr, (titleEl.textContent.trim() || 'Zeichnung') + '.svg', 'image/svg+xml');
  });

  container.querySelector('#draw-export-png').addEventListener('click', () => {
    const w = Number(svg.getAttribute('width')) || 800;
    const h = Number(svg.getAttribute('height')) || 600;
    const inner = svg.innerHTML;
    const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inner}</svg>`;
    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob(b => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = (titleEl.textContent.trim() || 'Zeichnung') + '.png';
        a.click();
      });
    };
    img.src = url;
  });

  // ── Save / Load ───────────────────────────────────────────────────────────
  function saveDoc() {
    const title = titleEl.textContent.trim() || 'Zeichnung1';
    if (!docId) docId = JarvisDB.genId();
    JarvisDB.saveDoc('draw', docId, { title, shapes });
    markClean();
    showNotify('Gespeichert: ' + title, 'success');
  }

  function loadDocById(id) {
    const d = JarvisDB.loadDoc('draw', id);
    if (!d) return;
    docId = id; titleEl.textContent = d.title || 'Zeichnung1';
    shapes = d.shapes || []; selected = [];
    history = []; historyIndex = -1; pushHistory();
    markClean(); renderAll();
  }

  function newDoc() {
    if (isDirty && !confirm('Verwerfen?')) return;
    docId = null; shapes = []; selected = []; titleEl.textContent = 'Zeichnung1';
    history = []; historyIndex = -1; pushHistory();
    markClean(); renderAll();
  }

  function openDocDialog() {
    const docs = JarvisDB.listDocs('draw');
    if (!docs.length) { showNotify('Keine Zeichnungen.', 'info'); return; }
    const rowsHtml = docs.map(d => `
      <div class="doc-row" data-id="${sanitize(d.id)}" tabindex="0" role="button">
        <span class="doc-row-title">${sanitize(d.title)}</span>
        <span class="doc-row-date">${formatDateTime(new Date(d.modified))}</span>
        <button class="btn btn-ghost btn-sm doc-delete" data-id="${sanitize(d.id)}">${icon('trash', 14)}</button>
      </div>`).join('');
    showModal(`<h3>Zeichnung öffnen</h3><div class="doc-list">${rowsHtml}</div><div class="modal-actions"><button class="btn btn-ghost btn-cancel">Abbrechen</button></div>`, null);
    container.querySelectorAll('.doc-row').forEach(r => {
      r.addEventListener('click', e => {
        if (e.target.closest('.doc-delete')) return;
        if (isDirty && !confirm('Verwerfen?')) return;
        loadDocById(r.dataset.id); r.closest('.modal-overlay')?.remove();
      });
    });
    container.querySelectorAll('.doc-delete').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Löschen?')) return;
        JarvisDB.deleteDoc('draw', btn.dataset.id);
        btn.closest('.doc-row').remove();
      });
    });
  }

  container.querySelector('.back-btn').addEventListener('click', () => {
    if (isDirty && !confirm('Verwerfen?')) return; goHome();
  });
  container.querySelector('#draw-new').addEventListener('click', newDoc);
  container.querySelector('#draw-open').addEventListener('click', openDocDialog);
  container.querySelector('#draw-save').addEventListener('click', saveDoc);
  titleEl.addEventListener('input', markDirty);

  container.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveDoc(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.shiftKey && e.key === 'z'))) { e.preventDefault(); redo(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
      clipboard = shapes.filter(s => selected.includes(s.id)).map(s => ({ ...s }));
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
      if (!clipboard.length) return;
      pushHistory();
      const newShapes = clipboard.map(s => ({ ...s, id: JarvisDB.genId(), x: s.x + 10, y: s.y + 10 }));
      shapes.push(...newShapes);
      selected = newShapes.map(s => s.id);
      markDirty(); renderAll();
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected.length && document.activeElement === svg) {
      delBtn.click();
    }
  });

  pushHistory();
  renderAll();
}
