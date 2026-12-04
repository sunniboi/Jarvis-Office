/* ===== JARVIS OFFICE v2 — PRESENT ===== */

function initPresent(container) {
  const THEMES = [
    { name: 'Dunkel',  bg: '#1e1b4b', color: '#fff',     accent: '#7c3aed' },
    { name: 'Hell',    bg: '#ffffff', color: '#1e293b',   accent: '#2563eb' },
    { name: 'Natur',   bg: '#14532d', color: '#f0fdf4',   accent: '#22c55e' },
    { name: 'Feuer',   bg: '#7f1d1d', color: '#fef2f2',   accent: '#ef4444' },
    { name: 'Ozean',   bg: '#0c4a6e', color: '#f0f9ff',   accent: '#0ea5e9' },
    { name: 'Minimal', bg: '#f8fafc', color: '#0f172a',   accent: '#6366f1' },
  ];

  const ANIMATIONS = ['none', 'fade', 'slide', 'zoom'];

  let slides = [{
    id: JarvisDB.genId(), title: 'Folie 1', content: '', notes: '',
    bg: THEMES[0].bg, color: THEMES[0].color, accent: THEMES[0].accent, layout: 'content',
  }];
  let current = 0;
  let docId = null;
  let isDirty = false;
  let presenting = false;
  let timerInterval = null;
  let timerSeconds = 0;
  let timerRunning = false;
  let animation = 'fade';
  let dragSrc = null;

  // ── DOM ──────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <style>
      .pres-fs-slide.anim-fade  { animation: pres-fade  0.4s ease; }
      .pres-fs-slide.anim-slide { animation: pres-slide 0.4s ease; }
      .pres-fs-slide.anim-zoom  { animation: pres-zoom  0.3s ease; }
      @keyframes pres-fade  { from { opacity:0 } to { opacity:1 } }
      @keyframes pres-slide { from { transform:translateX(80px);opacity:0 } to { transform:translateX(0);opacity:1 } }
      @keyframes pres-zoom  { from { transform:scale(0.85);opacity:0 } to { transform:scale(1);opacity:1 } }
      .slide-thumb.drag-over { outline: 2px dashed var(--accent,#7c3aed); }
      @media print {
        .present-app, .titlebar, .toolbar, .slide-panel, .slide-fields, .statusbar, .pres-notes-wrap { display:none!important; }
        .present-fullscreen { display:block!important; position:static!important; }
        .pres-fs-slide { page-break-after:always; height:100vh; display:flex!important; flex-direction:column; justify-content:center; }
        .pres-fs-controls, #pres-timer-wrap, #pres-fs-notes { display:none!important; }
      }
    </style>
    <div class="app-chrome present-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück">${icon('arrowLeft', 18)}</button>
        <span class="app-title" id="pres-title" contenteditable="true">Präsentation1</span>
        <div class="titlebar-actions">
          <button class="btn btn-ghost btn-sm" id="pres-new">${icon('filePlus', 15)} Neu</button>
          <button class="btn btn-ghost btn-sm" id="pres-open">${icon('folderOpen', 15)} Öffnen</button>
          <button class="btn btn-primary btn-sm" id="pres-save">${icon('save', 15)} Speichern</button>
        </div>
      </div>
      <div class="toolbar" style="flex-wrap:wrap;gap:4px">
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="pres-add-slide">${icon('plus', 15)} Folie</button>
          <button class="btn btn-ghost btn-sm" id="pres-del-slide">${icon('trash', 15)} Löschen</button>
          <button class="btn btn-ghost btn-sm" id="pres-move-up" title="Folie nach links">${icon('chevronLeft', 15)}</button>
          <button class="btn btn-ghost btn-sm" id="pres-move-down" title="Folie nach rechts">${icon('chevronRight', 15)}</button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <label class="tb-label">Theme</label>
          <select id="pres-theme" class="tb-select" aria-label="Theme" style="width:100px">
            ${THEMES.map((t, i) => `<option value="${i}">${t.name}</option>`).join('')}
            <option value="custom">Eigenes</option>
          </select>
          <label class="tb-label">Hg</label>
          <input type="color" id="pres-bg" class="tb-color" value="${THEMES[0].bg}" aria-label="Hintergrundfarbe" />
          <label class="tb-label">Text</label>
          <input type="color" id="pres-fc" class="tb-color" value="${THEMES[0].color}" aria-label="Textfarbe" />
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <label class="tb-label">Layout</label>
          <select id="pres-layout" class="tb-select" aria-label="Layout" style="width:120px">
            <option value="title">Titelfolie</option>
            <option value="content" selected>Titel + Inhalt</option>
            <option value="two-col">Zwei Spalten</option>
            <option value="blank">Leer</option>
          </select>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <label class="tb-label">Animation</label>
          <select id="pres-anim" class="tb-select" style="width:100px">
            <option value="none">Keine</option>
            <option value="fade" selected>Ausblenden</option>
            <option value="slide">Gleiten</option>
            <option value="zoom">Zoom</option>
          </select>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <button class="btn btn-primary btn-sm" id="pres-start">${icon('eye', 15)} Präsentieren</button>
          <button class="btn btn-ghost btn-sm" id="pres-pdf">${icon('download', 15)} PDF</button>
        </div>
      </div>
      <div class="present-workspace" style="display:flex;flex:1;overflow:hidden;min-height:0">
        <div class="slide-panel" id="slide-panel" role="list" aria-label="Folien" style="width:150px;overflow-y:auto;border-right:1px solid var(--border);flex-shrink:0;padding:6px;display:flex;flex-direction:column;gap:6px"></div>
        <div class="slide-editor-area" style="flex:1;overflow:auto;display:flex;flex-direction:column;gap:0">
          <div class="slide-preview" id="slide-preview" role="img" aria-label="Vorschau" style="min-height:300px;flex-shrink:0"></div>
          <div class="slide-fields" style="padding:12px;display:flex;flex-direction:column;gap:8px">
            <div class="form-group">
              <label for="slide-title-in">Titel</label>
              <input type="text" id="slide-title-in" class="slide-field-in" />
            </div>
            <div id="slide-content-wrap" class="form-group">
              <label for="slide-content-in">Inhalt</label>
              <textarea id="slide-content-in" class="slide-field-ta" rows="4"></textarea>
            </div>
            <div id="slide-col2-wrap" class="form-group" style="display:none">
              <label for="slide-col2-in">Rechte Spalte</label>
              <textarea id="slide-col2-in" class="slide-field-ta" rows="4"></textarea>
            </div>
          </div>
          <div class="pres-notes-wrap" style="border-top:1px solid var(--border)">
            <button class="btn btn-ghost btn-sm" id="notes-toggle" style="width:100%;text-align:left;border-radius:0;padding:6px 12px">
              ▶ Notizen
            </button>
            <div id="notes-body" style="display:none;padding:8px 12px">
              <textarea id="slide-notes-in" rows="3" style="width:100%;resize:vertical" placeholder="Sprechernotizen…"></textarea>
            </div>
          </div>
        </div>
      </div>
      <div class="statusbar">
        <span id="pres-counter">Folie 1 / 1</span>
        <span id="pres-dirty"></span>
      </div>
    </div>
    <div class="present-fullscreen hidden" id="pres-fs" tabindex="0" role="dialog" aria-modal="true" aria-label="Präsentation" style="position:fixed;inset:0;z-index:9999;background:#000;display:flex;flex-direction:column">
      <div id="pres-timer-wrap" style="position:absolute;top:12px;right:16px;z-index:2;color:#fff;font-size:1.1rem;font-variant-numeric:tabular-nums;display:flex;align-items:center;gap:8px">
        <span id="fs-timer">00:00</span>
        <button class="btn btn-ghost btn-sm" id="fs-timer-toggle" style="color:#fff">▶</button>
        <button class="btn btn-ghost btn-sm" id="fs-timer-reset" style="color:#fff">↺</button>
      </div>
      <div id="pres-fs-slide-wrap" style="flex:1;overflow:hidden;position:relative">
        <div class="pres-fs-slide" id="pres-fs-slide" style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:60px;box-sizing:border-box;transition:none"></div>
      </div>
      <div id="pres-fs-notes" style="background:rgba(0,0,0,0.75);color:#ccc;font-size:0.9rem;padding:8px 20px;max-height:100px;overflow-y:auto;display:none"></div>
      <div class="pres-fs-controls" style="background:rgba(0,0,0,0.6);display:flex;align-items:center;gap:8px;padding:6px 16px">
        <button class="btn btn-ghost" id="fs-prev" style="color:#fff">${icon('chevronLeft', 20)}</button>
        <span id="fs-counter" style="color:#fff;min-width:60px;text-align:center">1 / 1</span>
        <button class="btn btn-ghost" id="fs-next" style="color:#fff">${icon('chevronRight', 20)}</button>
        <button class="btn btn-ghost btn-sm" id="fs-notes-toggle" style="color:#fff">Notizen</button>
        <button class="btn btn-ghost" id="fs-exit" style="color:#fff;margin-left:auto">${icon('x', 18)} Beenden</button>
      </div>
    </div>
  `;

  const slidePanel   = container.querySelector('#slide-panel');
  const preview      = container.querySelector('#slide-preview');
  const titleInEl    = container.querySelector('#slide-title-in');
  const contentInEl  = container.querySelector('#slide-content-in');
  const col2InEl     = container.querySelector('#slide-col2-in');
  const notesInEl    = container.querySelector('#slide-notes-in');
  const titleEl      = container.querySelector('#pres-title');
  const dirtyEl      = container.querySelector('#pres-dirty');
  const counterEl    = container.querySelector('#pres-counter');
  const bgIn         = container.querySelector('#pres-bg');
  const fcIn         = container.querySelector('#pres-fc');
  const layoutSel    = container.querySelector('#pres-layout');
  const themeSel     = container.querySelector('#pres-theme');
  const animSel      = container.querySelector('#pres-anim');
  const fsEl         = container.querySelector('#pres-fs');
  const fsSlide      = container.querySelector('#pres-fs-slide');
  const fsCounter    = container.querySelector('#fs-counter');
  const fsTimer      = container.querySelector('#fs-timer');
  const col2Wrap     = container.querySelector('#slide-col2-wrap');
  const contentWrap  = container.querySelector('#slide-content-wrap');

  function markDirty() { isDirty = true; dirtyEl.textContent = '● Ungespeichert'; }
  function markClean() { isDirty = false; dirtyEl.textContent = ''; }

  // ── Timer ─────────────────────────────────────────────────────────────────
  function tickTimer() {
    timerSeconds++;
    const m = String(Math.floor(timerSeconds / 60)).padStart(2, '0');
    const s = String(timerSeconds % 60).padStart(2, '0');
    fsTimer.textContent = `${m}:${s}`;
  }

  container.querySelector('#fs-timer-toggle').addEventListener('click', () => {
    if (timerRunning) {
      clearInterval(timerInterval); timerRunning = false;
      container.querySelector('#fs-timer-toggle').textContent = '▶';
    } else {
      timerInterval = setInterval(tickTimer, 1000); timerRunning = true;
      container.querySelector('#fs-timer-toggle').textContent = '⏸';
    }
  });
  container.querySelector('#fs-timer-reset').addEventListener('click', () => {
    clearInterval(timerInterval); timerRunning = false; timerSeconds = 0;
    fsTimer.textContent = '00:00';
    container.querySelector('#fs-timer-toggle').textContent = '▶';
  });

  // ── Render ────────────────────────────────────────────────────────────────
  function renderSlideContent(s, container2) {
    const textStyle = `color:${s.color}`;
    if (s.layout === 'title') {
      container2.style.textAlign = 'center';
      container2.innerHTML = `
        <h1 style="${textStyle};font-size:2.4em;margin:0 0 20px">${sanitize(s.title)}</h1>
        <p style="${textStyle};font-size:1.2em;opacity:0.85">${sanitize(s.content).replace(/\n/g, '<br>')}</p>`;
    } else if (s.layout === 'two-col') {
      container2.style.textAlign = 'left';
      container2.innerHTML = `
        <h2 style="${textStyle};font-size:1.8em;margin:0 0 24px;width:100%">${sanitize(s.title)}</h2>
        <div style="display:flex;gap:40px;width:100%;align-items:flex-start">
          <div style="${textStyle};flex:1;font-size:1em">${sanitize(s.content).replace(/\n/g, '<br>')}</div>
          <div style="${textStyle};flex:1;font-size:1em">${sanitize(s.col2 || '').replace(/\n/g, '<br>')}</div>
        </div>`;
    } else if (s.layout === 'blank') {
      container2.innerHTML = '';
    } else {
      // content
      container2.style.textAlign = 'left';
      container2.innerHTML = `
        <h2 style="${textStyle};font-size:1.8em;margin:0 0 20px;width:100%;border-bottom:2px solid ${s.accent || '#7c3aed'};padding-bottom:12px">${sanitize(s.title)}</h2>
        <p style="${textStyle};font-size:1.05em;line-height:1.6;width:100%">${sanitize(s.content).replace(/\n/g, '<br>')}</p>`;
    }
  }

  function renderSlideThumb(s, idx) {
    const div = document.createElement('div');
    div.className = 'slide-thumb' + (idx === current ? ' active' : '');
    div.setAttribute('role', 'listitem');
    div.setAttribute('tabindex', '0');
    div.setAttribute('aria-label', `Folie ${idx + 1}: ${s.title}`);
    div.dataset.idx = idx;
    div.setAttribute('draggable', 'true');
    div.style.cssText = `flex-shrink:0;cursor:pointer;border-radius:4px;overflow:hidden;border:2px solid ${idx === current ? 'var(--accent,#7c3aed)' : 'transparent'}`;
    div.innerHTML = `
      <div style="background:${s.bg};color:${s.color};padding:6px 8px;font-size:0.65em;min-height:60px;display:flex;flex-direction:column;justify-content:center">
        <strong style="font-size:1.1em">${sanitize(s.title)}</strong>
      </div>
      <div style="background:var(--bg2,#f1f5f9);font-size:0.65em;text-align:center;padding:2px">${idx + 1}</div>`;
    div.addEventListener('click', () => selectSlide(idx));
    div.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') selectSlide(idx); });

    // drag & drop reorder
    div.addEventListener('dragstart', e => { dragSrc = idx; e.dataTransfer.effectAllowed = 'move'; });
    div.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; div.classList.add('drag-over'); });
    div.addEventListener('dragleave', () => div.classList.remove('drag-over'));
    div.addEventListener('drop', e => {
      e.preventDefault(); div.classList.remove('drag-over');
      if (dragSrc === null || dragSrc === idx) return;
      const moved = slides.splice(dragSrc, 1)[0];
      slides.splice(idx, 0, moved);
      dragSrc = null;
      selectSlide(idx); markDirty();
    });
    div.addEventListener('dragend', () => { dragSrc = null; slidePanel.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over')); });
    return div;
  }

  function renderPanel() {
    slidePanel.innerHTML = '';
    slides.forEach((s, i) => slidePanel.appendChild(renderSlideThumb(s, i)));
  }

  function renderPreview() {
    const s = slides[current];
    preview.style.background = s.bg;
    preview.style.minHeight = '300px';
    preview.style.display = 'flex';
    preview.style.flexDirection = 'column';
    preview.style.justifyContent = 'center';
    preview.style.alignItems = 'flex-start';
    preview.style.padding = '32px 40px';
    preview.style.boxSizing = 'border-box';
    renderSlideContent(s, preview);
    counterEl.textContent = `Folie ${current + 1} / ${slides.length}`;
    bgIn.value = s.bg;
    fcIn.value = s.color;
    layoutSel.value = s.layout || 'content';
    titleInEl.value = s.title;
    contentInEl.value = s.content || '';
    col2InEl.value = s.col2 || '';
    notesInEl.value = s.notes || '';
    // show/hide col2 field
    col2Wrap.style.display = s.layout === 'two-col' ? '' : 'none';
    contentWrap.style.display = s.layout === 'blank' ? 'none' : '';
  }

  function selectSlide(idx) {
    current = Math.max(0, Math.min(idx, slides.length - 1));
    renderPanel(); renderPreview();
  }

  // ── Fields sync ───────────────────────────────────────────────────────────
  titleInEl.addEventListener('input',   () => { slides[current].title   = titleInEl.value;   markDirty(); renderPanel(); renderPreview(); });
  contentInEl.addEventListener('input', () => { slides[current].content = contentInEl.value; markDirty(); renderPreview(); });
  col2InEl.addEventListener('input',    () => { slides[current].col2    = col2InEl.value;    markDirty(); renderPreview(); });
  notesInEl.addEventListener('input',   () => { slides[current].notes   = notesInEl.value;   markDirty(); });
  bgIn.addEventListener('input',  () => { slides[current].bg    = bgIn.value;  markDirty(); renderPreview(); renderPanel(); });
  fcIn.addEventListener('input',  () => { slides[current].color = fcIn.value;  markDirty(); renderPreview(); renderPanel(); });
  layoutSel.addEventListener('change', () => { slides[current].layout = layoutSel.value; markDirty(); renderPreview(); });
  animSel.addEventListener('change', () => { animation = animSel.value; });

  themeSel.addEventListener('change', () => {
    const val = themeSel.value;
    if (val === 'custom') return;
    const t = THEMES[Number(val)];
    slides[current].bg = t.bg; slides[current].color = t.color; slides[current].accent = t.accent;
    markDirty(); renderPreview(); renderPanel();
  });

  // ── Notes toggle ──────────────────────────────────────────────────────────
  container.querySelector('#notes-toggle').addEventListener('click', () => {
    const body = container.querySelector('#notes-body');
    const btn  = container.querySelector('#notes-toggle');
    if (body.style.display === 'none') { body.style.display = ''; btn.textContent = '▼ Notizen'; }
    else { body.style.display = 'none'; btn.textContent = '▶ Notizen'; }
  });

  // ── Slide management ──────────────────────────────────────────────────────
  container.querySelector('#pres-add-slide').addEventListener('click', () => {
    const cur = slides[current] || THEMES[0];
    const newSlide = { id: JarvisDB.genId(), title: `Folie ${slides.length + 1}`, content: '', col2: '', notes: '',
      bg: cur.bg || THEMES[0].bg, color: cur.color || THEMES[0].color, accent: cur.accent || THEMES[0].accent, layout: 'content' };
    slides.splice(current + 1, 0, newSlide);
    selectSlide(current + 1); markDirty();
  });

  container.querySelector('#pres-del-slide').addEventListener('click', () => {
    if (slides.length <= 1) { showNotify('Mindestens eine Folie erforderlich.', 'warn'); return; }
    if (!confirm('Folie löschen?')) return;
    slides.splice(current, 1);
    selectSlide(Math.min(current, slides.length - 1)); markDirty();
  });

  container.querySelector('#pres-move-up').addEventListener('click', () => {
    if (current <= 0) return;
    [slides[current], slides[current - 1]] = [slides[current - 1], slides[current]];
    selectSlide(current - 1); markDirty();
  });
  container.querySelector('#pres-move-down').addEventListener('click', () => {
    if (current >= slides.length - 1) return;
    [slides[current], slides[current + 1]] = [slides[current + 1], slides[current]];
    selectSlide(current + 1); markDirty();
  });

  // ── Fullscreen ────────────────────────────────────────────────────────────
  function animSlide(idx) {
    if (animation !== 'none') {
      fsSlide.classList.remove('anim-fade', 'anim-slide', 'anim-zoom');
      void fsSlide.offsetWidth; // reflow
      fsSlide.classList.add('anim-' + animation);
    }
    const s = slides[idx];
    fsSlide.style.background = s.bg;
    renderSlideContent(s, fsSlide);
    fsCounter.textContent = `${idx + 1} / ${slides.length}`;
    // notes
    const notesEl = container.querySelector('#pres-fs-notes');
    if (s.notes) { notesEl.textContent = s.notes; notesEl.style.display = ''; }
    else notesEl.style.display = 'none';
  }

  container.querySelector('#pres-start').addEventListener('click', () => {
    presenting = true;
    fsEl.classList.remove('hidden');
    fsEl.style.display = 'flex';
    animSlide(current);
    fsEl.focus();
  });

  container.querySelector('#fs-exit').addEventListener('click', () => {
    presenting = false;
    fsEl.classList.add('hidden');
    fsEl.style.display = 'none';
    clearInterval(timerInterval); timerRunning = false;
  });

  container.querySelector('#fs-prev').addEventListener('click', () => {
    if (current > 0) { current--; animSlide(current); }
  });
  container.querySelector('#fs-next').addEventListener('click', () => {
    if (current < slides.length - 1) { current++; animSlide(current); }
  });

  container.querySelector('#fs-notes-toggle').addEventListener('click', () => {
    const ne = container.querySelector('#pres-fs-notes');
    ne.style.display = ne.style.display === 'none' ? '' : 'none';
  });

  fsEl.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      if (current < slides.length - 1) { current++; animSlide(current); }
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      if (current > 0) { current--; animSlide(current); }
    } else if (e.key === ' ') {
      e.preventDefault();
      // toggle timer with space
      const toggleBtn = container.querySelector('#fs-timer-toggle');
      if (toggleBtn) toggleBtn.click();
    } else if (e.key === 'Escape') {
      container.querySelector('#fs-exit').click();
    }
  });

  // ── PDF Export ────────────────────────────────────────────────────────────
  container.querySelector('#pres-pdf').addEventListener('click', () => {
    const win = window.open('', '_blank');
    if (!win) { showNotify('Popup blockiert. Bitte erlauben Sie Popups.', 'warn'); return; }
    const slidesHtml = slides.map(s => {
      const inner = document.createElement('div');
      inner.style.cssText = `width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:60px;box-sizing:border-box;background:${s.bg}`;
      renderSlideContent(s, inner);
      return `<div style="width:100vw;height:100vh;background:${s.bg};display:flex;flex-direction:column;justify-content:center;page-break-after:always;overflow:hidden">${inner.outerHTML}</div>`;
    }).join('');
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${sanitize(titleEl.textContent)}</title>
      <style>*{margin:0;padding:0;box-sizing:border-box}body{background:#fff}
      @media print{@page{size:landscape;margin:0}}</style></head>
      <body>${slidesHtml}<script>window.onload=function(){window.print()}<\/script></body></html>`);
    win.document.close();
  });

  // ── Save / Load ───────────────────────────────────────────────────────────
  function saveDoc() {
    const title = titleEl.textContent.trim() || 'Präsentation1';
    if (!docId) docId = JarvisDB.genId();
    JarvisDB.saveDoc('present', docId, { title, slides });
    markClean();
    showNotify('Gespeichert: ' + title, 'success');
  }

  function loadDocById(id) {
    const d = JarvisDB.loadDoc('present', id);
    if (!d) return;
    docId = id; titleEl.textContent = d.title || 'Präsentation1';
    slides = d.slides || slides;
    markClean(); selectSlide(0);
  }

  function newDoc() {
    if (isDirty && !confirm('Verwerfen?')) return;
    docId = null;
    slides = [{ id: JarvisDB.genId(), title: 'Folie 1', content: '', col2: '', notes: '',
      bg: THEMES[0].bg, color: THEMES[0].color, accent: THEMES[0].accent, layout: 'content' }];
    titleEl.textContent = 'Präsentation1';
    markClean(); selectSlide(0);
  }

  function openDocDialog() {
    const docs = JarvisDB.listDocs('present');
    if (!docs.length) { showNotify('Keine Präsentationen.', 'info'); return; }
    const rowsHtml = docs.map(d => `
      <div class="doc-row" data-id="${sanitize(d.id)}" tabindex="0" role="button">
        <span class="doc-row-title">${sanitize(d.title)}</span>
        <span class="doc-row-date">${formatDateTime(new Date(d.modified))}</span>
        <button class="btn btn-ghost btn-sm doc-delete" data-id="${sanitize(d.id)}">${icon('trash', 14)}</button>
      </div>`).join('');
    showModal(`<h3>Präsentation öffnen</h3><div class="doc-list">${rowsHtml}</div><div class="modal-actions"><button class="btn btn-ghost btn-cancel">Abbrechen</button></div>`, null);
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
        JarvisDB.deleteDoc('present', btn.dataset.id);
        btn.closest('.doc-row').remove();
      });
    });
  }

  container.querySelector('.back-btn').addEventListener('click', () => {
    if (isDirty && !confirm('Verwerfen?')) return; goHome();
  });
  container.querySelector('#pres-new').addEventListener('click', newDoc);
  container.querySelector('#pres-open').addEventListener('click', openDocDialog);
  container.querySelector('#pres-save').addEventListener('click', saveDoc);
  titleEl.addEventListener('input', markDirty);
  container.addEventListener('keydown', e => {
    if (!presenting && (e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveDoc(); }
  });

  selectSlide(0);
}
