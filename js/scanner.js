/* ===== JARVIS OFFICE v2 — SCANNER ===== */

function initScanner(container) {
  let stream      = null;
  let captured    = null;   // ImageData or dataURL of captured frame
  let pages       = [];     // { id, dataURL, settings }
  let docId       = null;
  let isDirty     = false;
  let mode        = 'camera'; // 'camera' | 'edit' | 'gallery'
  let corners     = null;   // [{x,y}×4] for perspective crop
  let dragCorner  = null;
  let currentPage = null;   // page being edited

  // Default filter settings
  const DEFAULT_SETTINGS = { brightness: 0, contrast: 0, sharpness: 0, scanMode: 'color', rotation: 0 };

  // ── DOM ───────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <div class="app-chrome scanner-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück">${icon('arrowLeft', 18)}</button>
        <span class="app-title" id="scan-title" contenteditable="true">Scan1</span>
        <div class="titlebar-actions">
          <button class="btn btn-ghost btn-sm" id="scan-open">${icon('folderOpen', 15)} Öffnen</button>
          <button class="btn btn-primary btn-sm" id="scan-save">${icon('save', 15)} Speichern</button>
        </div>
      </div>
      <div class="toolbar">
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm scan-tab-btn active" data-tab="camera">${icon('camera', 15)} Kamera</button>
          <button class="btn btn-ghost btn-sm scan-tab-btn" data-tab="gallery">${icon('image', 15)} Seiten <span id="scan-page-count" class="folder-badge" style="display:none">0</span></button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group" id="scan-export-group" style="display:none">
          <button class="btn btn-ghost btn-sm" id="scan-export-pdf">${icon('download', 15)} PDF (Druck)</button>
          <button class="btn btn-ghost btn-sm" id="scan-export-png">${icon('download', 15)} PNG</button>
          <button class="btn btn-ghost btn-sm" id="scan-export-jpg">${icon('download', 15)} JPEG</button>
        </div>
      </div>

      <!-- KAMERA-ANSICHT -->
      <div class="scan-view" id="scan-camera-view">
        <div class="scan-viewfinder-wrap">
          <video id="scan-video" playsinline autoplay muted class="scan-video"></video>
          <canvas id="scan-corner-overlay" class="scan-corner-overlay"></canvas>
          <div class="scan-flash" id="scan-flash"></div>
          <div class="scan-hint" id="scan-hint">Kamera wird geladen…</div>
        </div>
        <div class="scan-controls">
          <button class="btn btn-ghost btn-sm" id="scan-cam-switch" title="Kamera wechseln">${icon('refreshCw', 15)} Wechseln</button>
          <button class="btn btn-primary scan-capture-btn" id="scan-capture" title="Aufnehmen (Leertaste)">${icon('camera', 20)}</button>
          <button class="btn btn-ghost btn-sm" id="scan-import-file" title="Bild von Datei">${icon('upload', 15)} Datei</button>
        </div>
      </div>

      <!-- BEARBEITUNGS-ANSICHT -->
      <div class="scan-view hidden" id="scan-edit-view">
        <div class="scan-edit-wrap">
          <div class="scan-canvas-area">
            <canvas id="scan-edit-canvas" class="scan-edit-canvas"></canvas>
            <canvas id="scan-crop-overlay" class="scan-crop-overlay"></canvas>
          </div>
          <div class="scan-settings-panel">
            <div class="scan-settings-title">Einstellungen</div>

            <label class="scan-label">Scan-Modus</label>
            <div class="scan-mode-btns" id="scan-mode-btns">
              <button class="scan-mode-btn active" data-mode="color">Farbe</button>
              <button class="scan-mode-btn" data-mode="gray">Graustufen</button>
              <button class="scan-mode-btn" data-mode="bw">S&W</button>
              <button class="scan-mode-btn" data-mode="blueprint">Blueprint</button>
            </div>

            <label class="scan-label">Helligkeit <span id="val-brightness">0</span></label>
            <input type="range" id="slider-brightness" min="-100" max="100" value="0" class="scan-slider" />

            <label class="scan-label">Kontrast <span id="val-contrast">0</span></label>
            <input type="range" id="slider-contrast" min="-100" max="100" value="0" class="scan-slider" />

            <label class="scan-label">Schärfe <span id="val-sharpness">0</span></label>
            <input type="range" id="slider-sharpness" min="0" max="10" value="0" class="scan-slider" />

            <label class="scan-label">Schwellenwert (S&W) <span id="val-threshold">128</span></label>
            <input type="range" id="slider-threshold" min="30" max="220" value="128" class="scan-slider" />

            <label class="scan-label">Drehen</label>
            <div class="scan-rotate-btns">
              <button class="btn btn-ghost btn-sm" id="scan-rot-ccw" title="90° gegen Uhrzeiger">${icon('rotateCcw', 14)}</button>
              <button class="btn btn-ghost btn-sm" id="scan-rot-cw" title="90° Uhrzeiger">${icon('rotateCw', 14)}</button>
            </div>

            <div class="scan-sep"></div>
            <button class="btn btn-ghost btn-sm" id="scan-auto-enhance" style="width:100%">${icon('zap', 14)} Auto-Enhance</button>
            <button class="btn btn-ghost btn-sm" id="scan-reset-settings" style="width:100%;margin-top:6px">Zurücksetzen</button>

            <div class="scan-sep"></div>
            <label class="scan-label">Zuschneiden (4 Ecken ziehen)</label>
            <button class="btn btn-ghost btn-sm" id="scan-reset-crop" style="width:100%">Crop zurücksetzen</button>

            <div class="scan-sep"></div>
            <button class="btn btn-primary" id="scan-accept-page" style="width:100%;margin-top:6px">${icon('plus', 14)} Seite hinzufügen</button>
            <button class="btn btn-ghost btn-sm" id="scan-cancel-edit" style="width:100%;margin-top:6px">Abbrechen</button>
          </div>
        </div>
      </div>

      <!-- GALERIE-ANSICHT -->
      <div class="scan-view hidden" id="scan-gallery-view">
        <div class="scan-gallery" id="scan-gallery"></div>
      </div>
    </div>
    <input type="file" id="scan-file-input" accept="image/*" style="display:none" />
  `;

  const videoEl        = container.querySelector('#scan-video');
  const cornerOverlay  = container.querySelector('#scan-corner-overlay');
  const editCanvas     = container.querySelector('#scan-edit-canvas');
  const cropOverlay    = container.querySelector('#scan-crop-overlay');
  const hintEl         = container.querySelector('#scan-hint');
  const galleryEl      = container.querySelector('#scan-gallery');
  const fileInput      = container.querySelector('#scan-file-input');
  const titleEl        = container.querySelector('#scan-title');
  const pageCountEl    = container.querySelector('#scan-page-count');

  // Current filter state (mutable while in edit view)
  let settings = { ...DEFAULT_SETTINGS };
  let sourceCanvas = null; // raw captured canvas before filters

  // ── Camera ────────────────────────────────────────────────────────────────
  let facingMode = 'environment';

  async function startCamera() {
    try {
      if (stream) { stream.getTracks().forEach(t => t.stop()); }
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      videoEl.srcObject = stream;
      hintEl.textContent = 'Dokument platzieren und Auslöser drücken';
      hintEl.style.opacity = '1';
      setTimeout(() => { hintEl.style.opacity = '0'; }, 3000);
    } catch(err) {
      hintEl.textContent = 'Kamera nicht verfügbar — bitte Bilddatei importieren.';
      hintEl.style.opacity = '1';
      container.querySelector('#scan-capture').disabled = true;
    }
  }

  function stopCamera() {
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  }

  container.querySelector('#scan-cam-switch').addEventListener('click', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    startCamera();
  });

  // ── Capture frame ─────────────────────────────────────────────────────────
  function captureFrame() {
    const v = videoEl;
    if (!v.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width  = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    return c;
  }

  container.querySelector('#scan-capture').addEventListener('click', () => {
    const c = captureFrame();
    if (!c) return;
    flashEffect();
    openEditView(c);
  });

  function flashEffect() {
    const f = container.querySelector('#scan-flash');
    f.style.opacity = '1';
    setTimeout(() => { f.style.opacity = '0'; }, 200);
  }

  // Space key to capture
  container.addEventListener('keydown', e => {
    if (e.key === ' ' && mode === 'camera' && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      container.querySelector('#scan-capture').click();
    }
  });

  // ── File import ───────────────────────────────────────────────────────────
  container.querySelector('#scan-import-file').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width  = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        openEditView(c);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
    fileInput.value = '';
  });

  // ── Edit view ─────────────────────────────────────────────────────────────
  function openEditView(rawCanvas) {
    sourceCanvas = rawCanvas;
    settings = { ...DEFAULT_SETTINGS };
    corners = defaultCorners(rawCanvas.width, rawCanvas.height);
    mode = 'edit';
    switchTab('edit');
    stopCamera();
    resetSliders();
    renderEditCanvas();
    drawCropOverlay();
  }

  function defaultCorners(w, h) {
    const m = 20; // margin
    return [
      { x: m,   y: m   },
      { x: w-m, y: m   },
      { x: w-m, y: h-m },
      { x: m,   y: h-m },
    ];
  }

  function resetSliders() {
    container.querySelector('#slider-brightness').value = 0;
    container.querySelector('#slider-contrast').value   = 0;
    container.querySelector('#slider-sharpness').value  = 0;
    container.querySelector('#slider-threshold').value  = 128;
    container.querySelectorAll('.scan-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'color'));
    container.querySelectorAll('.scan-label span').forEach(el => el.textContent = el.id === 'val-threshold' ? '128' : '0');
  }

  // ── Canvas rendering with filters ─────────────────────────────────────────
  function renderEditCanvas() {
    if (!sourceCanvas) return;

    // Step 1: apply perspective crop to a new canvas
    const cropped = applyCrop(sourceCanvas);

    // Step 2: apply rotation
    const rotated = applyRotation(cropped, settings.rotation);

    // Step 3: apply filters
    const filtered = applyFilters(rotated, settings);

    // Display on edit canvas (fit to container)
    const container2 = container.querySelector('.scan-canvas-area');
    const maxW = container2.clientWidth || 600;
    const maxH = container2.clientHeight || 500;
    const scale = Math.min(maxW / filtered.width, maxH / filtered.height, 1);

    editCanvas.width  = Math.round(filtered.width  * scale);
    editCanvas.height = Math.round(filtered.height * scale);
    editCanvas.getContext('2d').drawImage(filtered, 0, 0, editCanvas.width, editCanvas.height);

    // Store for acceptance
    editCanvas._filteredCanvas = filtered;
  }

  // Perspective transform via bilinear approximation
  function applyCrop(src) {
    if (!corners) return src;

    // Compute target size from corner distances
    const w1 = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
    const w2 = Math.hypot(corners[2].x - corners[3].x, corners[2].y - corners[3].y);
    const h1 = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y);
    const h2 = Math.hypot(corners[2].x - corners[1].x, corners[2].y - corners[1].y);
    const dstW = Math.round(Math.max(w1, w2));
    const dstH = Math.round(Math.max(h1, h2));

    if (dstW < 10 || dstH < 10) return src;

    const dst = document.createElement('canvas');
    dst.width  = dstW;
    dst.height = dstH;
    const srcCtx = src.getContext('2d');
    const dstCtx = dst.getContext('2d');
    const srcData = srcCtx.getImageData(0, 0, src.width, src.height);
    const dstData = dstCtx.createImageData(dstW, dstH);
    const sd = srcData.data, dd = dstData.data;
    const sw = src.width, sh = src.height;
    // Bilinear interpolation with inverse mapping from destination to source
    const [tl, tr, br, bl] = corners;
    for (let dstY = 0; dstY < dstH; dstY++) {
      const fy = dstY / dstH;
      for (let dstX = 0; dstX < dstW; dstX++) {
        const fx = dstX / dstW;
        // Bilinear interpolation of source coords
        const sx = (1-fy)*((1-fx)*tl.x + fx*tr.x) + fy*((1-fx)*bl.x + fx*br.x);
        const sy = (1-fy)*((1-fx)*tl.y + fx*tr.y) + fy*((1-fx)*bl.y + fx*br.y);
        // Sample with nearest neighbor
        const ix = Math.min(Math.max(Math.round(sx), 0), sw-1);
        const iy = Math.min(Math.max(Math.round(sy), 0), sh-1);
        const si = (iy * sw + ix) * 4;
        const di = (dstY * dstW + dstX) * 4;
        dd[di]   = sd[si];
        dd[di+1] = sd[si+1];
        dd[di+2] = sd[si+2];
        dd[di+3] = 255;
      }
    }
    dstCtx.putImageData(dstData, 0, 0);
    return dst;
  }

  function applyRotation(src, deg) {
    if (!deg || deg % 360 === 0) return src;
    const r = (deg % 360 + 360) % 360;
    const c = document.createElement('canvas');
    const swap = r === 90 || r === 270;
    c.width  = swap ? src.height : src.width;
    c.height = swap ? src.width  : src.height;
    const ctx = c.getContext('2d');
    ctx.translate(c.width/2, c.height/2);
    ctx.rotate(r * Math.PI / 180);
    ctx.drawImage(src, -src.width/2, -src.height/2);
    return c;
  }

  function applyFilters(src, cfg) {
    const c = document.createElement('canvas');
    c.width  = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(src, 0, 0);
    const imgd = ctx.getImageData(0, 0, c.width, c.height);
    const d = imgd.data;
    const brightness = cfg.brightness; // -100..100
    const contrast   = cfg.contrast;   // -100..100
    const scanMode   = cfg.scanMode;
    const threshold  = parseInt(container.querySelector('#slider-threshold')?.value || 128);
    const sharpness  = cfg.sharpness;

    // Contrast factor
    const cf = (259 * (contrast + 255)) / (255 * (259 - contrast));

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i+1], b = d[i+2];

      // Brightness
      r += brightness; g += brightness; b += brightness;

      // Contrast
      r = cf * (r - 128) + 128;
      g = cf * (g - 128) + 128;
      b = cf * (b - 128) + 128;

      // Clamp
      r = Math.min(255, Math.max(0, r));
      g = Math.min(255, Math.max(0, g));
      b = Math.min(255, Math.max(0, b));

      // Scan mode
      if (scanMode === 'gray' || scanMode === 'bw' || scanMode === 'blueprint') {
        const lum = 0.299*r + 0.587*g + 0.114*b;
        if (scanMode === 'bw') {
          const v = lum >= threshold ? 255 : 0;
          r = g = b = v;
        } else if (scanMode === 'blueprint') {
          // white on blue tint
          const v = Math.min(255, lum * 1.1);
          r = Math.round(v * 0.6);
          g = Math.round(v * 0.75);
          b = Math.round(v);
        } else {
          r = g = b = Math.round(lum);
        }
      }

      d[i] = r; d[i+1] = g; d[i+2] = b;
    }

    ctx.putImageData(imgd, 0, 0);

    // Sharpness via unsharp mask (simple convolution)
    if (sharpness > 0) {
      return applySharpness(c, sharpness);
    }
    return c;
  }

  function applySharpness(src, amount) {
    const c = document.createElement('canvas');
    c.width  = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d');
    // Simple unsharp mask: original + amount*(original - blurred)
    // Draw original
    ctx.drawImage(src, 0, 0);
    const orig = ctx.getImageData(0, 0, c.width, c.height);

    // Draw blurred (use CSS filter trick via offscreen)
    const blur = document.createElement('canvas');
    blur.width  = src.width;
    blur.height = src.height;
    const bctx  = blur.getContext('2d');
    bctx.filter = `blur(${Math.round(amount/3)}px)`;
    bctx.drawImage(src, 0, 0);
    bctx.filter = 'none';
    const blurData = bctx.getImageData(0, 0, blur.width, blur.height);

    const od = orig.data, bd = blurData.data;
    const factor = amount / 10;
    for (let i = 0; i < od.length; i += 4) {
      od[i]   = Math.min(255, Math.max(0, od[i]   + factor * (od[i]   - bd[i])));
      od[i+1] = Math.min(255, Math.max(0, od[i+1] + factor * (od[i+1] - bd[i+1])));
      od[i+2] = Math.min(255, Math.max(0, od[i+2] + factor * (od[i+2] - bd[i+2])));
    }
    ctx.putImageData(orig, 0, 0);
    return c;
  }

  // ── Auto-Enhance ──────────────────────────────────────────────────────────
  function autoEnhance() {
    if (!sourceCanvas) return;
    // Analyze histogram to find optimal brightness/contrast
    const ctx = sourceCanvas.getContext('2d');
    const imgd = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
    const d = imgd.data;
    let min = 255, max = 0, sum = 0, count = 0;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
      if (lum < min) min = lum;
      if (lum > max) max = lum;
      sum += lum; count++;
    }
    const avg = sum / count;
    // Target: stretch histogram to 10..245
    const brightness = Math.round(128 - avg);
    const contrast   = Math.round(((245 - 10) / Math.max(max - min, 1) - 1) * 50);
    const bSlider = container.querySelector('#slider-brightness');
    const cSlider = container.querySelector('#slider-contrast');
    bSlider.value = Math.min(100, Math.max(-100, brightness));
    cSlider.value = Math.min(100, Math.max(-100, contrast));
    settings.brightness = parseInt(bSlider.value);
    settings.contrast   = parseInt(cSlider.value);
    container.querySelector('#val-brightness').textContent = bSlider.value;
    container.querySelector('#val-contrast').textContent   = cSlider.value;
    renderEditCanvas();
  }

  // ── Crop overlay (4-corner drag) ──────────────────────────────────────────
  function drawCropOverlay() {
    if (!corners || !sourceCanvas) return;
    const area   = container.querySelector('.scan-canvas-area');
    const scale  = editCanvas.width / (editCanvas._filteredCanvas?.width || sourceCanvas.width || 1);
    // Map source corners to canvas display coords
    // But corners are in source space, need to map through crop → rotation → display
    // For simplicity, draw crop handles on the source-scale overlay
    cropOverlay.width  = editCanvas.width;
    cropOverlay.height = editCanvas.height;
    const ctx = cropOverlay.getContext('2d');
    ctx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);

    // Scale corners to display
    const sx = editCanvas.width  / sourceCanvas.width;
    const sy = editCanvas.height / sourceCanvas.height;

    const pts = corners.map(p => ({ x: p.x * sx, y: p.y * sy }));

    // Fill quad
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    pts.forEach(p => ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(99,102,241,0.9)';
    ctx.lineWidth   = 2;
    ctx.stroke();
    ctx.fillStyle   = 'rgba(99,102,241,0.08)';
    ctx.fill();

    // Corner handles
    pts.forEach(p => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
      ctx.fillStyle   = 'rgba(99,102,241,0.9)';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth   = 2;
      ctx.stroke();
    });
  }

  // Corner drag
  let dragStartX = 0, dragStartY = 0;
  cropOverlay.addEventListener('mousedown', e => {
    if (!corners || !sourceCanvas) return;
    const rect = cropOverlay.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const sx = editCanvas.width  / sourceCanvas.width;
    const sy = editCanvas.height / sourceCanvas.height;
    // Find nearest corner
    dragCorner = null;
    let best = Infinity;
    corners.forEach((p, i) => {
      const d = Math.hypot(p.x*sx - mx, p.y*sy - my);
      if (d < 20 && d < best) { best = d; dragCorner = i; }
    });
  });
  cropOverlay.addEventListener('mousemove', e => {
    if (dragCorner === null) return;
    const rect = cropOverlay.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const sx = editCanvas.width  / sourceCanvas.width;
    const sy = editCanvas.height / sourceCanvas.height;
    corners[dragCorner].x = Math.min(sourceCanvas.width,  Math.max(0, mx / sx));
    corners[dragCorner].y = Math.min(sourceCanvas.height, Math.max(0, my / sy));
    renderEditCanvas();
    drawCropOverlay();
  });
  cropOverlay.addEventListener('mouseup',    () => { dragCorner = null; });
  cropOverlay.addEventListener('mouseleave', () => { dragCorner = null; });

  // Touch support
  cropOverlay.addEventListener('touchstart', e => {
    if (!corners || !sourceCanvas || !e.touches[0]) return;
    const rect = cropOverlay.getBoundingClientRect();
    const t = e.touches[0];
    const mx = t.clientX - rect.left, my = t.clientY - rect.top;
    const sx = editCanvas.width  / sourceCanvas.width;
    const sy = editCanvas.height / sourceCanvas.height;
    dragCorner = null;
    let best = Infinity;
    corners.forEach((p, i) => {
      const d = Math.hypot(p.x*sx - mx, p.y*sy - my);
      if (d < 30 && d < best) { best = d; dragCorner = i; }
    });
    e.preventDefault();
  }, { passive: false });
  cropOverlay.addEventListener('touchmove', e => {
    if (dragCorner === null || !e.touches[0]) return;
    const rect = cropOverlay.getBoundingClientRect();
    const t = e.touches[0];
    const mx = t.clientX - rect.left, my = t.clientY - rect.top;
    const sx = editCanvas.width  / sourceCanvas.width;
    const sy = editCanvas.height / sourceCanvas.height;
    corners[dragCorner].x = Math.min(sourceCanvas.width,  Math.max(0, mx / sx));
    corners[dragCorner].y = Math.min(sourceCanvas.height, Math.max(0, my / sy));
    renderEditCanvas(); drawCropOverlay();
    e.preventDefault();
  }, { passive: false });
  cropOverlay.addEventListener('touchend', () => { dragCorner = null; });

  // ── Slider + mode events ──────────────────────────────────────────────────
  function bindSliders() {
    [
      ['slider-brightness', 'val-brightness', 'brightness'],
      ['slider-contrast',   'val-contrast',   'contrast'],
      ['slider-sharpness',  'val-sharpness',  'sharpness'],
    ].forEach(([sliderId, valId, key]) => {
      const el = container.querySelector('#' + sliderId);
      el.addEventListener('input', () => {
        settings[key] = parseInt(el.value);
        container.querySelector('#' + valId).textContent = el.value;
        renderEditCanvas();
        drawCropOverlay();
      });
    });
    const thEl = container.querySelector('#slider-threshold');
    thEl.addEventListener('input', () => {
      container.querySelector('#val-threshold').textContent = thEl.value;
      renderEditCanvas(); drawCropOverlay();
    });
  }

  container.querySelectorAll('.scan-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.scan-mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      settings.scanMode = btn.dataset.mode;
      // Show/hide threshold slider
      const thWrap = container.querySelector('#slider-threshold').parentElement;
      thWrap.style.display = settings.scanMode === 'bw' ? '' : 'none';
      renderEditCanvas(); drawCropOverlay();
    });
  });
  // Initially hide threshold
  setTimeout(() => {
    const thWrap = container.querySelector('#slider-threshold')?.parentElement;
    if (thWrap) thWrap.style.display = 'none';
  }, 0);

  container.querySelector('#scan-auto-enhance').addEventListener('click', autoEnhance);
  container.querySelector('#scan-reset-settings').addEventListener('click', () => {
    settings = { ...DEFAULT_SETTINGS };
    resetSliders();
    renderEditCanvas(); drawCropOverlay();
  });
  container.querySelector('#scan-reset-crop').addEventListener('click', () => {
    if (sourceCanvas) corners = defaultCorners(sourceCanvas.width, sourceCanvas.height);
    renderEditCanvas(); drawCropOverlay();
  });
  container.querySelector('#scan-rot-ccw').addEventListener('click', () => {
    settings.rotation = (settings.rotation - 90 + 360) % 360;
    renderEditCanvas(); drawCropOverlay();
  });
  container.querySelector('#scan-rot-cw').addEventListener('click', () => {
    settings.rotation = (settings.rotation + 90) % 360;
    renderEditCanvas(); drawCropOverlay();
  });

  // ── Accept page ───────────────────────────────────────────────────────────
  container.querySelector('#scan-accept-page').addEventListener('click', () => {
    const fc = editCanvas._filteredCanvas;
    if (!fc) return;
    const dataURL = fc.toDataURL('image/jpeg', 0.92);
    const page = { id: JarvisDB.genId(), dataURL, settings: { ...settings } };
    if (currentPage) {
      // Update existing
      const idx = pages.findIndex(p => p.id === currentPage);
      if (idx >= 0) pages[idx] = page;
      currentPage = null;
    } else {
      pages.push(page);
    }
    isDirty = true;
    updatePageCount();
    switchTab('gallery');
    renderGallery();
    showNotify(`Seite ${pages.length} hinzugefügt.`, 'success');
    // Resume camera for next scan
    setTimeout(() => { startCamera(); }, 300);
  });

  container.querySelector('#scan-cancel-edit').addEventListener('click', () => {
    currentPage = null;
    switchTab('camera');
    startCamera();
  });

  // ── Gallery ───────────────────────────────────────────────────────────────
  function renderGallery() {
    if (!pages.length) {
      galleryEl.innerHTML = '<div class="scan-empty">Noch keine Seiten.<br><small>Kamera-Tab öffnen und scannen.</small></div>';
      container.querySelector('#scan-export-group').style.display = 'none';
      return;
    }
    container.querySelector('#scan-export-group').style.display = '';
    galleryEl.innerHTML = '';
    pages.forEach((page, idx) => {
      const div = document.createElement('div');
      div.className = 'scan-thumb';
      div.innerHTML = `
        <div class="scan-thumb-num">${idx + 1}</div>
        <img src="${page.dataURL}" alt="Seite ${idx+1}" class="scan-thumb-img" />
        <div class="scan-thumb-actions">
          <button class="btn btn-ghost btn-xs scan-edit-page" data-id="${sanitize(page.id)}" title="Bearbeiten">${icon('edit',12)}</button>
          <button class="btn btn-ghost btn-xs scan-move-up" data-id="${sanitize(page.id)}" title="Nach oben" ${idx===0?'disabled':''}>${icon('chevronLeft',12)}</button>
          <button class="btn btn-ghost btn-xs scan-move-down" data-id="${sanitize(page.id)}" title="Nach unten" ${idx===pages.length-1?'disabled':''}>${icon('chevronRight',12)}</button>
          <button class="btn btn-ghost btn-xs scan-del-page" data-id="${sanitize(page.id)}" title="Löschen">${icon('trash',12)}</button>
        </div>
      `;
      galleryEl.appendChild(div);
    });

    galleryEl.querySelectorAll('.scan-del-page').forEach(btn => {
      btn.addEventListener('click', () => {
        pages = pages.filter(p => p.id !== btn.dataset.id);
        isDirty = true; updatePageCount(); renderGallery();
      });
    });
    galleryEl.querySelectorAll('.scan-move-up').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = pages.findIndex(p => p.id === btn.dataset.id);
        if (i > 0) { [pages[i-1], pages[i]] = [pages[i], pages[i-1]]; isDirty = true; renderGallery(); }
      });
    });
    galleryEl.querySelectorAll('.scan-move-down').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = pages.findIndex(p => p.id === btn.dataset.id);
        if (i < pages.length-1) { [pages[i], pages[i+1]] = [pages[i+1], pages[i]]; isDirty = true; renderGallery(); }
      });
    });
    galleryEl.querySelectorAll('.scan-edit-page').forEach(btn => {
      btn.addEventListener('click', () => {
        const page = pages.find(p => p.id === btn.dataset.id);
        if (!page) return;
        currentPage = page.id;
        // Load page image into sourceCanvas
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width  = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          settings = { ...page.settings };
          corners  = defaultCorners(c.width, c.height);
          sourceCanvas = c;
          mode = 'edit';
          switchTab('edit');
          loadSettingsIntoUI();
          renderEditCanvas(); drawCropOverlay();
        };
        img.src = page.dataURL;
      });
    });
  }

  function loadSettingsIntoUI() {
    container.querySelector('#slider-brightness').value = settings.brightness;
    container.querySelector('#slider-contrast').value   = settings.contrast;
    container.querySelector('#slider-sharpness').value  = settings.sharpness;
    container.querySelector('#val-brightness').textContent = settings.brightness;
    container.querySelector('#val-contrast').textContent   = settings.contrast;
    container.querySelector('#val-sharpness').textContent  = settings.sharpness;
    container.querySelectorAll('.scan-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === settings.scanMode));
  }

  function updatePageCount() {
    pageCountEl.textContent = pages.length || '';
    pageCountEl.style.display = pages.length ? '' : 'none';
  }

  // ── Export ────────────────────────────────────────────────────────────────
  container.querySelector('#scan-export-png').addEventListener('click', () => {
    if (!pages.length) return;
    if (pages.length === 1) {
      const a = document.createElement('a');
      a.href     = pages[0].dataURL.replace('image/jpeg','image/png');
      a.download = (titleEl.textContent.trim()||'Scan') + '.png';
      a.click();
    } else {
      pages.forEach((p, i) => {
        setTimeout(() => {
          const a = document.createElement('a');
          a.href     = p.dataURL;
          a.download = (titleEl.textContent.trim()||'Scan') + `_Seite${i+1}.png`;
          a.click();
        }, i * 300);
      });
    }
  });

  container.querySelector('#scan-export-jpg').addEventListener('click', () => {
    pages.forEach((p, i) => {
      setTimeout(() => {
        const a = document.createElement('a');
        a.href     = p.dataURL;
        a.download = (titleEl.textContent.trim()||'Scan') + (pages.length > 1 ? `_Seite${i+1}` : '') + '.jpg';
        a.click();
      }, i * 300);
    });
  });

  container.querySelector('#scan-export-pdf').addEventListener('click', () => {
    if (!pages.length) return;
    const title = titleEl.textContent.trim() || 'Scan';
    const imgs  = pages.map(p => `<img src="${p.dataURL}" style="width:100%;max-width:100%;page-break-after:always" />`).join('');
    const w = window.open('', '_blank');
    w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${sanitize(title)}</title>
      <style>body{margin:0;padding:0;background:#fff}img{display:block;width:100%;page-break-after:always}
      @media print{body{margin:0}@page{margin:0;size:A4}}</style></head>
      <body>${imgs}<script>window.onload=function(){window.print()}<\/script></body></html>`);
    w.document.close();
  });

  // ── Save / Load ───────────────────────────────────────────────────────────
  container.querySelector('#scan-save').addEventListener('click', () => {
    const title = titleEl.textContent.trim() || 'Scan1';
    if (!docId) docId = JarvisDB.genId();
    // Store only the first page's dataURL as thumbnail + all pages
    JarvisDB.saveDoc('scanner', docId, { title, pages: pages.map(p => ({ id: p.id, dataURL: p.dataURL, settings: p.settings })) });
    isDirty = false;
    showNotify('Scan gespeichert: ' + title, 'success');
  });

  container.querySelector('#scan-open').addEventListener('click', () => {
    const docs = JarvisDB.listDocs('scanner');
    if (!docs.length) { showNotify('Keine gespeicherten Scans.', 'info'); return; }
    const rowsHtml = docs.map(d => `
      <div class="doc-row" data-id="${sanitize(d.id)}" tabindex="0" role="button">
        <span class="doc-row-title">${sanitize(d.title)}</span>
        <span class="doc-row-date">${formatDateTime(new Date(d.modified))}</span>
        <button class="btn btn-ghost btn-sm doc-delete" data-id="${sanitize(d.id)}">${icon('trash',14)}</button>
      </div>`).join('');
    showModal(`<h3>Scan öffnen</h3><div class="doc-list">${rowsHtml}</div><div class="modal-actions"><button class="btn btn-ghost btn-cancel">Abbrechen</button></div>`, null);
    container.querySelectorAll('.doc-row').forEach(r => {
      r.addEventListener('click', e => {
        if (e.target.closest('.doc-delete')) return;
        if (isDirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
        const d = JarvisDB.loadDoc('scanner', r.dataset.id);
        if (!d) return;
        docId  = r.dataset.id;
        pages  = d.pages || [];
        isDirty= false;
        titleEl.textContent = d.title || 'Scan1';
        updatePageCount(); switchTab('gallery'); renderGallery();
        r.closest('.modal-overlay')?.remove();
      });
    });
    container.querySelectorAll('.doc-delete').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Löschen?')) return;
        JarvisDB.deleteDoc('scanner', btn.dataset.id);
        btn.closest('.doc-row').remove();
      });
    });
  });

  // ── Tab switching ─────────────────────────────────────────────────────────
  function switchTab(tab) {
    mode = tab;
    container.querySelectorAll('.scan-view').forEach(v => v.classList.add('hidden'));
    container.querySelector(`.scan-tab-btn[data-tab="${tab}"]`)?.parentElement;
    container.querySelectorAll('.scan-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    if (tab === 'camera') {
      container.querySelector('#scan-camera-view').classList.remove('hidden');
      container.querySelector('#scan-export-group').style.display = 'none';
      startCamera();
    } else if (tab === 'edit') {
      container.querySelector('#scan-edit-view').classList.remove('hidden');
      container.querySelector('#scan-export-group').style.display = 'none';
    } else if (tab === 'gallery') {
      container.querySelector('#scan-gallery-view').classList.remove('hidden');
      renderGallery();
    }
  }

  container.querySelectorAll('.scan-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.tab === 'camera' && mode === 'edit') return; // stay in edit
      switchTab(btn.dataset.tab);
    });
  });

  // ── Keyboard shortcuts ─────────────────────────────────────────────────────
  container.addEventListener('keydown', e => {
    if ((e.ctrlKey||e.metaKey) && e.key === 's') { e.preventDefault(); container.querySelector('#scan-save').click(); }
  });

  // ── Back button ───────────────────────────────────────────────────────────
  container.querySelector('.back-btn').addEventListener('click', () => {
    if (isDirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
    stopCamera(); goHome();
  });

  // ── Init ──────────────────────────────────────────────────────────────────
  bindSliders();
  titleEl.addEventListener('input', () => { isDirty = true; });
  startCamera();
  renderGallery();
}
