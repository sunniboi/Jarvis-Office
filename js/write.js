/* ===== JARVIS OFFICE v2 — WRITE (Pro Editor) ===== */

function initWrite(container) {
  let docId = null;
  let dirty = false;
  let autoSaveTimer = null;
  let focusMode = false;
  let currentZoom = 1;
  let findBarOpen = false;
  let findResults = [];
  let findIndex = 0;
  let findHighlightNodes = [];

  const settings = JarvisDB.get('settings', {});
  const fontSize = settings.fontSize || 14;

  // ── DOM ──────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <div class="app-chrome write-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück zum Launcher">${icon('arrowLeft', 18)}</button>
        <span class="app-title" id="write-title" contenteditable="true" spellcheck="false">Unbenannt</span>
        <div class="titlebar-actions">
          <button class="btn btn-ghost btn-sm" id="write-focus-btn" title="Fokus-Modus (F11)">${icon('maximize', 15)} Fokus</button>
          <button class="btn btn-ghost btn-sm" id="write-new">${icon('filePlus', 15)} Neu</button>
          <button class="btn btn-ghost btn-sm" id="write-open">${icon('folderOpen', 15)} Öffnen</button>
          <button class="btn btn-primary btn-sm" id="write-save">${icon('save', 15)} Speichern</button>
        </div>
      </div>

      <div class="write-toolbar" id="write-toolbar" role="toolbar" aria-label="Formatierung">
        <!-- Zeile 1 -->
        <div class="toolbar-row">
          <div class="toolbar-group">
            <button class="tb-btn" data-cmd="bold"      title="Fett (Strg+B)">${icon('bold', 16)}</button>
            <button class="tb-btn" data-cmd="italic"    title="Kursiv (Strg+I)">${icon('italic', 16)}</button>
            <button class="tb-btn" data-cmd="underline" title="Unterstrichen (Strg+U)">${icon('underline', 16)}</button>
            <button class="tb-btn" data-cmd="strikethrough" title="Durchgestrichen"><s>S</s></button>
            <button class="tb-btn" data-cmd="superscript" title="Hochgestellt">x²</button>
            <button class="tb-btn" data-cmd="subscript" title="Tiefgestellt">x₂</button>
            <button class="tb-btn" data-cmd="clearformat" title="Formatierung entfernen">T<sub>x</sub></button>
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <button class="tb-btn" data-cmd="justifyLeft"   title="Linksbündig">${icon('alignLeft', 16)}</button>
            <button class="tb-btn" data-cmd="justifyCenter" title="Zentriert">${icon('alignCenter', 16)}</button>
            <button class="tb-btn" data-cmd="justifyRight"  title="Rechtsbündig">${icon('alignRight', 16)}</button>
            <button class="tb-btn" data-cmd="justifyFull"   title="Blocksatz">⬛</button>
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <select id="write-heading" aria-label="Absatzstil" class="tb-select tb-select-wide">
              <option value="p">Absatz</option>
              <option value="h1">Überschrift 1</option>
              <option value="h2">Überschrift 2</option>
              <option value="h3">Überschrift 3</option>
              <option value="h4">Überschrift 4</option>
              <option value="title">Titel</option>
              <option value="subtitle">Untertitel</option>
              <option value="blockquote">Zitat</option>
              <option value="pre">Code</option>
              <option value="caption">Bildunterschrift</option>
            </select>
            <select id="write-fontsize" aria-label="Schriftgröße" class="tb-select">
              ${[10,11,12,13,14,16,18,20,24,28,36,48].map(s =>
                `<option value="${s}"${s===fontSize?' selected':''}>${s}</option>`
              ).join('')}
            </select>
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <button class="tb-btn" data-cmd="undo"  title="Rückgängig (Strg+Z)">${icon('undo', 16)}</button>
            <button class="tb-btn" data-cmd="redo"  title="Wiederholen (Strg+Y)">${icon('redo', 16)}</button>
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <button class="btn btn-ghost btn-sm" id="write-export-html">${icon('download', 15)} HTML</button>
            <button class="btn btn-ghost btn-sm" id="write-export-txt">${icon('download', 15)} TXT</button>
            <button class="btn btn-ghost btn-sm" id="write-export-md">${icon('download', 15)} MD</button>
            <button class="btn btn-ghost btn-sm" id="write-print">${icon('printer', 15)} Drucken</button>
          </div>
        </div>

        <!-- Zeile 2 -->
        <div class="toolbar-row">
          <div class="toolbar-group">
            <select id="write-fontfamily" aria-label="Schriftart" class="tb-select tb-select-font">
              <option value="Inter, sans-serif">Inter</option>
              <option value="Georgia, serif">Georgia</option>
              <option value="'Courier New', monospace">Courier New</option>
              <option value="Arial, sans-serif">Arial</option>
              <option value="Verdana, sans-serif">Verdana</option>
              <option value="'Times New Roman', serif">Times New Roman</option>
            </select>
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <label class="tb-color-btn" title="Schriftfarbe">
              A
              <input type="color" id="write-fontcolor" value="#000000" aria-label="Schriftfarbe">
              <span class="tb-color-bar" id="write-fontcolor-bar" style="background:#000000"></span>
            </label>
            <label class="tb-color-btn" title="Hervorheben" style="background:transparent">
              <span style="background:#ffff00;padding:1px 3px">H</span>
              <input type="color" id="write-highlight" value="#ffff00" aria-label="Hervorhebungsfarbe">
              <span class="tb-color-bar" id="write-highlight-bar" style="background:#ffff00"></span>
            </label>
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <button class="tb-btn" data-cmd="orderedList"   title="Nummerierte Liste">1.</button>
            <button class="tb-btn" data-cmd="unorderedList" title="Aufzählungsliste">•</button>
            <button class="tb-btn" data-cmd="indent"   title="Einrücken">&gt;</button>
            <button class="tb-btn" data-cmd="outdent"  title="Ausrücken">&lt;</button>
            <button class="tb-btn" data-cmd="blockquote" title="Blockzitat">❝</button>
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <button class="tb-btn" id="write-insert-table" title="Tabelle einfügen">⊞</button>
            <button class="tb-btn" id="write-insert-image" title="Bild einfügen">${icon('image', 16)}</button>
            <input type="file" id="write-image-input" accept="image/*" style="display:none">
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <label class="tb-label" for="write-zoom">Zoom:</label>
            <input type="range" id="write-zoom" min="75" max="150" step="25" value="100" class="tb-range" title="Zoom">
            <span id="write-zoom-val">100%</span>
          </div>
          <div class="toolbar-sep"></div>
          <div class="toolbar-group">
            <label class="tb-label" for="write-linespacing">Zeilenabstand:</label>
            <select id="write-linespacing" aria-label="Zeilenabstand" class="tb-select">
              <option value="1.0">1.0</option>
              <option value="1.15" selected>1.15</option>
              <option value="1.5">1.5</option>
              <option value="2.0">2.0</option>
            </select>
          </div>
        </div>
      </div>

      <div class="write-scroll" id="write-scroll">
        <div class="write-page"
             id="write-editor"
             contenteditable="true"
             spellcheck="true"
             role="textbox"
             aria-multiline="true"
             aria-label="Dokument-Editor"
             style="font-size:${fontSize}px;line-height:1.15"></div>
      </div>

      <!-- Find Bar -->
      <div class="write-find-bar" id="write-find-bar" style="display:none">
        <input type="text" id="write-find-input" placeholder="Suchen…" class="find-input">
        <button class="btn btn-ghost btn-sm" id="write-find-prev" title="Vorheriger Treffer">↑</button>
        <button class="btn btn-ghost btn-sm" id="write-find-next" title="Nächster Treffer">↓</button>
        <span id="write-find-count" class="find-count"></span>
        <button class="btn btn-ghost btn-sm" id="write-find-replace-toggle">Ersetzen</button>
        <div id="write-replace-row" style="display:none">
          <input type="text" id="write-replace-input" placeholder="Ersetzen durch…" class="find-input">
          <button class="btn btn-ghost btn-sm" id="write-replace-one">Ersetzen</button>
          <button class="btn btn-ghost btn-sm" id="write-replace-all">Alle ersetzen</button>
        </div>
        <button class="btn btn-ghost btn-sm" id="write-find-close">✕</button>
      </div>

      <div class="statusbar">
        <span id="write-wordcount">0 Wörter</span>
        <span id="write-charcount">0 Zeichen</span>
        <span id="write-linecount">0 Zeilen</span>
        <span id="write-readtime">0 Min. Lesezeit</span>
        <span id="write-dirty"></span>
      </div>
    </div>
  `;

  const editor       = container.querySelector('#write-editor');
  const titleEl      = container.querySelector('#write-title');
  const dirtyEl      = container.querySelector('#write-dirty');
  const wcEl         = container.querySelector('#write-wordcount');
  const charEl       = container.querySelector('#write-charcount');
  const lineEl       = container.querySelector('#write-linecount');
  const readEl       = container.querySelector('#write-readtime');
  const toolbar      = container.querySelector('#write-toolbar');
  const writeScroll  = container.querySelector('#write-scroll');
  const findBar      = container.querySelector('#write-find-bar');

  // ── Helpers ───────────────────────────────────────────────────────────────
  function markDirty() {
    dirty = true;
    dirtyEl.textContent = '● Ungespeichert';
  }
  function markClean() {
    dirty = false;
    dirtyEl.textContent = '';
  }
  function getTitle() {
    return titleEl.textContent.trim() || 'Unbenannt';
  }
  function setTitle(t) {
    titleEl.textContent = t || 'Unbenannt';
  }

  function updateStatusBar() {
    const text  = editor.innerText || '';
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const chars = text.length;
    const lines = (text.match(/\n/g) || []).length + (text.trim() ? 1 : 0);
    const mins  = Math.max(1, Math.round(words / 200));
    wcEl.textContent   = `${words} ${words === 1 ? 'Wort' : 'Wörter'}`;
    charEl.textContent = `${chars} Zeichen`;
    lineEl.textContent = `${lines} Zeilen`;
    readEl.textContent = `${mins} Min.`;
  }

  // ── Save / Load ───────────────────────────────────────────────────────────
  function saveDoc() {
    const title = getTitle();
    const html  = editor.innerHTML;
    if (!docId) docId = JarvisDB.genId();
    JarvisDB.saveDoc('write', docId, { title, html });
    markClean();
    showNotify('Gespeichert: ' + title, 'success');
  }

  function loadDocById(id) {
    const d = JarvisDB.loadDoc('write', id);
    if (!d) return;
    docId = id;
    setTitle(d.title);
    editor.innerHTML = Strix.sanitizeHTML(d.html || '');
    markClean();
    updateStatusBar();
    editor.focus();
  }

  function newDoc() {
    if (dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
    docId = null;
    setTitle('Unbenannt');
    editor.innerHTML = '';
    markClean();
    updateStatusBar();
    editor.focus();
  }

  function openDocDialog() {
    const docs = JarvisDB.listDocs('write');
    if (!docs.length) { showNotify('Keine gespeicherten Dokumente.', 'info'); return; }
    const rows = docs.map(d => `
      <div class="doc-row" data-id="${sanitize(d.id)}" tabindex="0" role="button" aria-label="${sanitize(d.title)} öffnen">
        <span class="doc-row-title">${sanitize(d.title)}</span>
        <span class="doc-row-date">${formatDateTime(new Date(d.modified))}</span>
        <button class="btn btn-ghost btn-sm doc-delete" data-id="${sanitize(d.id)}" aria-label="Löschen">${icon('trash', 14)}</button>
      </div>`).join('');
    showModal(`
      <h3>Dokument öffnen</h3>
      <div class="doc-list">${rows}</div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
      </div>
    `, null);
    container.querySelectorAll('.doc-row').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('.doc-delete')) return;
        if (dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
        loadDocById(row.dataset.id);
        row.closest('.modal-overlay')?.remove();
      });
      row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') row.click(); });
    });
    container.querySelectorAll('.doc-delete').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Dokument löschen?')) return;
        JarvisDB.deleteDoc('write', btn.dataset.id);
        btn.closest('.doc-row').remove();
        if (docId === btn.dataset.id) { docId = null; setTitle('Unbenannt'); editor.innerHTML = ''; markClean(); }
      });
    });
  }

  // ── Auto-save ─────────────────────────────────────────────────────────────
  autoSaveTimer = setInterval(() => { if (dirty && docId) saveDoc(); }, 30000);

  // ── Selection helpers ─────────────────────────────────────────────────────
  function getSel() {
    const s = window.getSelection();
    return (s && s.rangeCount) ? s : null;
  }
  function getRange() {
    const s = getSel();
    return s ? s.getRangeAt(0) : null;
  }
  function restoreSelInNode(node) {
    const r = document.createRange();
    r.selectNodeContents(node);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  // Saved selection for color pickers (they steal focus)
  let savedRange = null;
  function saveSelection() {
    const r = getRange();
    if (r) savedRange = r.cloneRange();
  }
  function restoreSelection() {
    if (!savedRange) return;
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(savedRange);
  }

  // Wrap selection in <tag> or unwrap.
  function formatInline(tagName) {
    editor.focus();
    const range = getRange();
    if (!range) return;
    const tag = tagName.toLowerCase();
    if (range.collapsed) { markDirty(); return; }
    const anc = range.commonAncestorContainer;
    const existing = (anc.nodeType === 1 ? anc : anc.parentElement)?.closest(tag);
    if (existing && editor.contains(existing) && existing !== editor) {
      const frag = document.createDocumentFragment();
      while (existing.firstChild) frag.appendChild(existing.firstChild);
      existing.replaceWith(frag);
    } else {
      const el = document.createElement(tagName);
      try { range.surroundContents(el); }
      catch { el.appendChild(range.extractContents()); range.insertNode(el); }
      restoreSelInNode(el);
    }
    markDirty();
  }

  // Wrap selection in <span style="prop:val">.
  function applySpanStyle(prop, value) {
    editor.focus();
    restoreSelection();
    const range = getRange();
    if (!range || range.collapsed) return;
    const span = document.createElement('span');
    span.style[prop] = value;
    try { range.surroundContents(span); }
    catch { span.appendChild(range.extractContents()); range.insertNode(span); }
    restoreSelInNode(span);
    markDirty();
  }

  function clearFormatting() {
    editor.focus();
    const range = getRange();
    if (!range || range.collapsed) return;
    const frag = range.extractContents();
    // Strip all tags, keep text
    function stripTags(node) {
      if (node.nodeType === 3) return node.cloneNode();
      const frag2 = document.createDocumentFragment();
      node.childNodes.forEach(c => frag2.appendChild(stripTags(c)));
      return frag2;
    }
    range.insertNode(stripTags(frag));
    markDirty();
  }

  function formatAlign(align) {
    editor.focus();
    const range = getRange();
    if (!range) return;
    const node = range.commonAncestorContainer;
    const el = node.nodeType === 3 ? node.parentElement : node;
    const block = el.closest('p, h1, h2, h3, h4, li, blockquote, pre, div') || el;
    if (!editor.contains(block) || block === editor) return;
    block.style.textAlign = align;
    markDirty();
  }

  // Replace block tag at cursor.
  function formatBlockTag(tagName) {
    editor.focus();
    const range = getRange();
    if (!range) return;
    const node = range.startContainer;
    const el = node.nodeType === 3 ? node.parentElement : node;
    const block = el.closest('p,h1,h2,h3,h4,blockquote,pre,div') || el;
    if (!editor.contains(block) || block === editor) return;
    let newEl;
    if (tagName === 'blockquote' || tagName === 'pre') {
      newEl = document.createElement(tagName);
    } else if (tagName === 'title') {
      newEl = document.createElement('p');
      newEl.className = 'write-title-style';
    } else if (tagName === 'subtitle') {
      newEl = document.createElement('p');
      newEl.className = 'write-subtitle-style';
    } else if (tagName === 'caption') {
      newEl = document.createElement('p');
      newEl.className = 'write-caption-style';
    } else {
      newEl = document.createElement(tagName || 'p');
    }
    newEl.innerHTML = block.innerHTML;
    if (block.style.cssText) newEl.style.cssText = block.style.cssText;
    block.replaceWith(newEl);
    restoreSelInNode(newEl);
    markDirty();
  }

  function formatFontSize(px) {
    applySpanStyle('fontSize', px + 'px');
  }

  function insertList(ordered) {
    editor.focus();
    const range = getRange();
    if (!range) return;
    const node = range.startContainer;
    const el = node.nodeType === 3 ? node.parentElement : node;
    const block = el.closest('p,h1,h2,h3,h4,li,div') || el;
    const list = document.createElement(ordered ? 'ol' : 'ul');
    const li   = document.createElement('li');
    li.innerHTML = block === editor ? '' : block.innerHTML;
    list.appendChild(li);
    if (block !== editor && editor.contains(block)) {
      block.replaceWith(list);
    } else {
      range.insertNode(list);
    }
    restoreSelInNode(li);
    markDirty();
  }

  function insertBlockquote() {
    editor.focus();
    const range = getRange();
    if (!range) return;
    const node = range.startContainer;
    const el = node.nodeType === 3 ? node.parentElement : node;
    const block = el.closest('p,h1,h2,h3,h4,div') || el;
    const bq = document.createElement('blockquote');
    bq.innerHTML = block !== editor ? block.innerHTML : '';
    if (block !== editor && editor.contains(block)) {
      block.replaceWith(bq);
    } else {
      range.insertNode(bq);
    }
    restoreSelInNode(bq);
    markDirty();
  }

  function handleIndent(out) {
    editor.focus();
    const range = getRange();
    if (!range) return;
    const node = range.startContainer;
    const el = node.nodeType === 3 ? node.parentElement : node;
    const block = el.closest('p,h1,h2,h3,h4,li,blockquote,div') || el;
    if (!editor.contains(block) || block === editor) return;
    const cur = parseInt(block.style.marginLeft || '0', 10);
    const next = out ? Math.max(0, cur - 24) : cur + 24;
    block.style.marginLeft = next + 'px';
    markDirty();
  }

  // ── Table Insert ──────────────────────────────────────────────────────────
  function openTableDialog() {
    // Save selection before modal steals focus
    saveSelection();
    showModal(`
      <h3>Tabelle einfügen</h3>
      <div style="display:flex;gap:12px;align-items:center;margin:12px 0">
        <label>Zeilen: <input type="number" id="tbl-rows" value="3" min="1" max="10" style="width:60px;padding:4px"></label>
        <label>Spalten: <input type="number" id="tbl-cols" value="3" min="1" max="10" style="width:60px;padding:4px"></label>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-primary" id="tbl-confirm">Einfügen</button>
      </div>
    `, null);
    container.querySelector('#tbl-confirm')?.addEventListener('click', () => {
      const rows = Math.min(10, Math.max(1, parseInt(container.querySelector('#tbl-rows')?.value || 3, 10)));
      const cols = Math.min(10, Math.max(1, parseInt(container.querySelector('#tbl-cols')?.value || 3, 10)));
      container.querySelector('.modal-overlay')?.remove();
      insertTable(rows, cols);
    });
  }

  function insertTable(rows, cols) {
    editor.focus();
    restoreSelection();
    let html = '<table style="border-collapse:collapse;width:100%;margin:8px 0"><thead><tr>';
    for (let c = 0; c < cols; c++) {
      html += `<th style="border:1px solid #aaa;padding:6px 10px;background:var(--surface-2,#f5f5f5)">Spalte ${c + 1}</th>`;
    }
    html += '</tr></thead><tbody>';
    for (let r = 0; r < rows - 1; r++) {
      html += '<tr>';
      for (let c = 0; c < cols; c++) {
        html += '<td style="border:1px solid #aaa;padding:6px 10px"> </td>';
      }
      html += '</tr>';
    }
    html += '</tbody></table><p><br></p>';
    const range = getRange();
    if (range) {
      const div = document.createElement('div');
      div.innerHTML = html;
      const frag = document.createDocumentFragment();
      while (div.firstChild) frag.appendChild(div.firstChild);
      range.deleteContents();
      range.insertNode(frag);
    } else {
      editor.insertAdjacentHTML('beforeend', html);
    }
    markDirty();
  }

  // ── Image Insert ──────────────────────────────────────────────────────────
  container.querySelector('#write-insert-image').addEventListener('click', () => {
    saveSelection();
    container.querySelector('#write-image-input').click();
  });
  container.querySelector('#write-image-input').addEventListener('change', function () {
    const file = this.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      editor.focus();
      restoreSelection();
      const img = document.createElement('img');
      img.src = e.target.result;
      img.style.maxWidth = '100%';
      img.style.height = 'auto';
      img.style.display = 'block';
      img.style.margin = '8px 0';
      img.alt = file.name;
      const range = getRange();
      if (range) {
        range.deleteContents();
        range.insertNode(img);
        range.collapse(false);
      } else {
        editor.appendChild(img);
      }
      markDirty();
    };
    reader.readAsDataURL(file);
    this.value = '';
  });

  // ── Toolbar commands ──────────────────────────────────────────────────────
  const INLINE_CMDS = { bold: 'STRONG', italic: 'EM', underline: 'U', strikethrough: 'S', superscript: 'SUP', subscript: 'SUB' };
  const ALIGN_CMDS  = { justifyLeft: 'left', justifyCenter: 'center', justifyRight: 'right', justifyFull: 'justify' };

  container.querySelectorAll('.tb-btn[data-cmd]').forEach(btn => {
    btn.addEventListener('mousedown', e => {
      e.preventDefault();
      const cmd = btn.dataset.cmd;
      if (INLINE_CMDS[cmd]) {
        formatInline(INLINE_CMDS[cmd]);
      } else if (ALIGN_CMDS[cmd]) {
        formatAlign(ALIGN_CMDS[cmd]);
      } else if (cmd === 'undo' || cmd === 'redo') {
        editor.focus();
        document.execCommand(cmd, false, null);
        markDirty();
      } else if (cmd === 'clearformat') {
        clearFormatting();
      } else if (cmd === 'orderedList') {
        insertList(true);
      } else if (cmd === 'unorderedList') {
        insertList(false);
      } else if (cmd === 'indent') {
        handleIndent(false);
      } else if (cmd === 'outdent') {
        handleIndent(true);
      } else if (cmd === 'blockquote') {
        insertBlockquote();
      }
    });
  });

  container.querySelector('#write-heading').addEventListener('change', function () {
    formatBlockTag(this.value || 'p');
    this.value = 'p';
  });

  container.querySelector('#write-fontsize').addEventListener('change', function () {
    formatFontSize(Number(this.value));
  });

  container.querySelector('#write-fontfamily').addEventListener('change', function () {
    applySpanStyle('fontFamily', this.value);
  });

  // Font color
  const fontColorInput = container.querySelector('#write-fontcolor');
  const fontColorBar   = container.querySelector('#write-fontcolor-bar');
  fontColorInput.addEventListener('mousedown', () => saveSelection());
  fontColorInput.addEventListener('input', function () {
    fontColorBar.style.background = this.value;
  });
  fontColorInput.addEventListener('change', function () {
    applySpanStyle('color', this.value);
    fontColorBar.style.background = this.value;
  });

  // Highlight color
  const highlightInput = container.querySelector('#write-highlight');
  const highlightBar   = container.querySelector('#write-highlight-bar');
  highlightInput.addEventListener('mousedown', () => saveSelection());
  highlightInput.addEventListener('input', function () {
    highlightBar.style.background = this.value;
  });
  highlightInput.addEventListener('change', function () {
    applySpanStyle('backgroundColor', this.value);
    highlightBar.style.background = this.value;
  });

  // Table insert button
  container.querySelector('#write-insert-table').addEventListener('mousedown', e => {
    e.preventDefault();
    openTableDialog();
  });

  // Zoom
  const zoomInput  = container.querySelector('#write-zoom');
  const zoomValEl  = container.querySelector('#write-zoom-val');
  const writePage  = container.querySelector('#write-editor');
  const scrollEl   = container.querySelector('#write-scroll');
  zoomInput.addEventListener('input', function () {
    currentZoom = Number(this.value) / 100;
    zoomValEl.textContent = this.value + '%';
    writePage.style.transform = `scale(${currentZoom})`;
    writePage.style.transformOrigin = 'top center';
    // Adjust scroll container height to avoid clipping
    scrollEl.style.height = `calc(100% / ${currentZoom})`;
  });

  // Line spacing
  container.querySelector('#write-linespacing').addEventListener('change', function () {
    editor.style.lineHeight = this.value;
  });

  // ── Find & Replace ────────────────────────────────────────────────────────
  function openFindBar(withReplace) {
    findBar.style.display = 'flex';
    findBar.style.flexWrap = 'wrap';
    findBarOpen = true;
    if (withReplace) {
      container.querySelector('#write-replace-row').style.display = 'flex';
    }
    container.querySelector('#write-find-input').focus();
  }

  function closeFindBar() {
    findBar.style.display = 'none';
    findBarOpen = false;
    clearFindHighlights();
    container.querySelector('#write-replace-row').style.display = 'none';
    editor.focus();
  }

  function clearFindHighlights() {
    // Remove all highlight spans we inserted
    findHighlightNodes.forEach(span => {
      const parent = span.parentNode;
      if (!parent) return;
      const frag = document.createDocumentFragment();
      while (span.firstChild) frag.appendChild(span.firstChild);
      parent.replaceChild(frag, span);
    });
    findHighlightNodes = [];
    findResults = [];
    findIndex = 0;
    container.querySelector('#write-find-count').textContent = '';
  }

  function doFind(query) {
    clearFindHighlights();
    if (!query) return;

    // Use TreeWalker to find text nodes
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) textNodes.push(node);

    const lq = query.toLowerCase();
    textNodes.forEach(tn => {
      const text = tn.nodeValue;
      let start = 0;
      let idx;
      const low = text.toLowerCase();
      while ((idx = low.indexOf(lq, start)) !== -1) {
        // Split: before, match, after
        const before = text.slice(0, idx);
        const match  = text.slice(idx, idx + query.length);
        const after  = text.slice(idx + query.length);
        const span   = document.createElement('span');
        span.className = 'write-find-highlight';
        span.textContent = match;
        span.style.cssText = 'background:#ffeb3b;color:#000;border-radius:2px';
        const parent = tn.parentNode;
        const ref    = tn.nextSibling;
        parent.removeChild(tn);
        if (before) parent.insertBefore(document.createTextNode(before), ref);
        parent.insertBefore(span, ref);
        if (after) {
          const afterNode = document.createTextNode(after);
          parent.insertBefore(afterNode, ref);
          // Continue on the remaining text node
          findHighlightNodes.push(span);
          findResults.push(span);
          // Recurse on afterNode to find further matches
          // We simplify: just push span, loop handled by outer while break
          start = idx + query.length;
          // Can't re-loop on the split node easily — break here, next outer loop iteration will catch afterNode
          return; // break from forEach; subsequent nodes handle rest
        } else {
          findHighlightNodes.push(span);
          findResults.push(span);
          return;
        }
      }
    });

    // Simpler approach: replace DOM with innerHTML manipulation (safer for nested)
    // The TreeWalker approach above has issues with split nodes. Use innerHTML:
    // But we can't use innerHTML without losing events. Use a different approach.
    // Redo with execCommand(findAndReplace) is not available. Use selection-based.

    updateFindCount();
    if (findResults.length > 0) {
      findIndex = 0;
      scrollToFind(0);
    }
  }

  // Better find: use innerHTML replacement
  function doFindBetter(query) {
    clearFindHighlights();
    if (!query) return;

    // Escape regex special chars
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'gi');

    // Store original HTML so we can restore
    // We'll walk text nodes directly (careful approach)
    const spans = [];
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);

    nodes.forEach(textNode => {
      const text = textNode.nodeValue;
      const matches = [...text.matchAll(re)];
      if (!matches.length) return;

      const frag = document.createDocumentFragment();
      let last = 0;
      matches.forEach(m => {
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const sp = document.createElement('span');
        sp.className = 'write-find-highlight';
        sp.style.cssText = 'background:#ffeb3b;color:#000;border-radius:2px;outline:none';
        sp.textContent = m[0];
        frag.appendChild(sp);
        spans.push(sp);
        last = m.index + m[0].length;
      });
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      textNode.parentNode.replaceChild(frag, textNode);
    });

    findHighlightNodes = spans;
    findResults = spans;
    updateFindCount();
    if (spans.length > 0) { findIndex = 0; scrollToFind(0); }
  }

  function scrollToFind(idx) {
    findResults.forEach((s, i) => {
      s.style.background = i === idx ? '#ff9800' : '#ffeb3b';
      s.style.outline    = i === idx ? '2px solid #e65100' : 'none';
    });
    if (findResults[idx]) {
      findResults[idx].scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    updateFindCount();
  }

  function updateFindCount() {
    const el = container.querySelector('#write-find-count');
    if (!findResults.length) {
      el.textContent = findResults.length === 0 && container.querySelector('#write-find-input').value ? '0 Treffer' : '';
    } else {
      el.textContent = `${findIndex + 1} / ${findResults.length}`;
    }
  }

  container.querySelector('#write-find-input').addEventListener('input', function () {
    doFindBetter(this.value);
  });
  container.querySelector('#write-find-next').addEventListener('click', () => {
    if (!findResults.length) return;
    findIndex = (findIndex + 1) % findResults.length;
    scrollToFind(findIndex);
  });
  container.querySelector('#write-find-prev').addEventListener('click', () => {
    if (!findResults.length) return;
    findIndex = (findIndex - 1 + findResults.length) % findResults.length;
    scrollToFind(findIndex);
  });
  container.querySelector('#write-find-close').addEventListener('click', closeFindBar);
  container.querySelector('#write-find-replace-toggle').addEventListener('click', () => {
    const row = container.querySelector('#write-replace-row');
    row.style.display = row.style.display === 'none' ? 'flex' : 'none';
  });

  container.querySelector('#write-replace-one').addEventListener('click', () => {
    if (!findResults.length) return;
    const replaceVal = container.querySelector('#write-replace-input').value;
    const span = findResults[findIndex];
    span.textContent = replaceVal;
    span.classList.remove('write-find-highlight');
    span.style.cssText = '';
    findResults.splice(findIndex, 1);
    findHighlightNodes = findHighlightNodes.filter(n => n !== span);
    if (findIndex >= findResults.length) findIndex = 0;
    if (findResults.length) scrollToFind(findIndex);
    updateFindCount();
    markDirty();
  });

  container.querySelector('#write-replace-all').addEventListener('click', () => {
    const replaceVal = container.querySelector('#write-replace-input').value;
    findResults.forEach(span => {
      span.textContent = replaceVal;
      span.classList.remove('write-find-highlight');
      span.style.cssText = '';
    });
    findHighlightNodes = [];
    findResults = [];
    findIndex = 0;
    updateFindCount();
    markDirty();
    showNotify('Alle ersetzt.', 'success');
  });

  // ── Focus Mode ────────────────────────────────────────────────────────────
  function enterFocusMode() {
    focusMode = true;
    toolbar.style.display = 'none';
    writeScroll.classList.add('write-focus');
    container.querySelector('.titlebar').style.display = 'none';
    container.querySelector('.statusbar').style.display = 'none';
    document.body.classList.add('write-focus-active');
    editor.focus();
    showNotify('Fokus-Modus — ESC zum Beenden', 'info');
  }

  function exitFocusMode() {
    focusMode = false;
    toolbar.style.display = '';
    writeScroll.classList.remove('write-focus');
    container.querySelector('.titlebar').style.display = '';
    container.querySelector('.statusbar').style.display = '';
    document.body.classList.remove('write-focus-active');
  }

  container.querySelector('#write-focus-btn').addEventListener('click', () => {
    if (focusMode) exitFocusMode(); else enterFocusMode();
  });

  // ── Markdown Export ────────────────────────────────────────────────────────
  function htmlToMarkdown(html) {
    // Create a temporary DOM to traverse
    const tmp = document.createElement('div');
    tmp.innerHTML = html;

    function nodeToMd(node) {
      if (node.nodeType === 3) return node.nodeValue; // Text
      if (node.nodeType !== 1) return '';
      const tag = node.tagName.toLowerCase();
      const inner = Array.from(node.childNodes).map(nodeToMd).join('');

      switch (tag) {
        case 'h1': return `# ${inner}\n\n`;
        case 'h2': return `## ${inner}\n\n`;
        case 'h3': return `### ${inner}\n\n`;
        case 'h4': return `#### ${inner}\n\n`;
        case 'p':  return `${inner}\n\n`;
        case 'strong': case 'b': return `**${inner}**`;
        case 'em': case 'i': return `*${inner}*`;
        case 'u':  return `__${inner}__`;
        case 's':  return `~~${inner}~~`;
        case 'code': return `\`${inner}\``;
        case 'pre': return `\`\`\`\n${inner}\n\`\`\`\n\n`;
        case 'blockquote': return `> ${inner.replace(/\n/g, '\n> ')}\n\n`;
        case 'br': return '\n';
        case 'hr': return '---\n\n';
        case 'a':  return `[${inner}](${node.getAttribute('href') || ''})`;
        case 'img': return `![${node.getAttribute('alt') || ''}](${node.getAttribute('src') || ''})`;
        case 'ul': {
          return Array.from(node.querySelectorAll(':scope > li'))
            .map(li => `- ${Array.from(li.childNodes).map(nodeToMd).join('')}`)
            .join('\n') + '\n\n';
        }
        case 'ol': {
          return Array.from(node.querySelectorAll(':scope > li'))
            .map((li, i) => `${i + 1}. ${Array.from(li.childNodes).map(nodeToMd).join('')}`)
            .join('\n') + '\n\n';
        }
        case 'li': return inner;
        case 'table': {
          const rows = Array.from(node.querySelectorAll('tr'));
          if (!rows.length) return '';
          const toRow = r => '| ' + Array.from(r.querySelectorAll('th,td')).map(c => c.innerText.trim()).join(' | ') + ' |';
          const header = toRow(rows[0]);
          const sep    = '| ' + Array.from(rows[0].querySelectorAll('th,td')).map(() => '---').join(' | ') + ' |';
          const body   = rows.slice(1).map(toRow).join('\n');
          return `${header}\n${sep}\n${body}\n\n`;
        }
        case 'div': return `${inner}\n`;
        default: return inner;
      }
    }

    return Array.from(tmp.childNodes).map(nodeToMd).join('').trim();
  }

  // ── Keyboard Shortcuts ─────────────────────────────────────────────────────
  document.addEventListener('keydown', function writeKeydown(e) {
    // Check if the event is from within our container
    const target = e.target;
    const inEditor = container.contains(target);
    if (!inEditor) return;

    if (e.key === 'Escape') {
      if (focusMode) { exitFocusMode(); return; }
      if (findBarOpen) { closeFindBar(); return; }
    }

    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      switch (e.key.toLowerCase()) {
        case 's': e.preventDefault(); saveDoc(); break;
        case 'z': /* native undo */ break;
        case 'y': /* native redo */ break;
        case 'f': e.preventDefault(); openFindBar(false); break;
        case 'h': e.preventDefault(); openFindBar(true); break;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
      switch (e.key.toLowerCase()) {
        case 'l': e.preventDefault(); insertList(false); break;
      }
    }

    // Cleanup on component destroy
    if (!document.body.contains(container)) {
      document.removeEventListener('keydown', writeKeydown);
    }
  });

  // ── Document events ───────────────────────────────────────────────────────
  editor.addEventListener('input', () => { markDirty(); updateStatusBar(); });

  container.querySelector('.back-btn').addEventListener('click', () => {
    if (dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
    clearInterval(autoSaveTimer);
    if (focusMode) exitFocusMode();
    goHome();
  });

  container.querySelector('#write-new').addEventListener('click', newDoc);
  container.querySelector('#write-open').addEventListener('click', openDocDialog);
  container.querySelector('#write-save').addEventListener('click', saveDoc);

  container.querySelector('#write-export-html').addEventListener('click', () => {
    downloadFile(
      `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${getTitle()}</title></head><body>${editor.innerHTML}</body></html>`,
      getTitle() + '.html', 'text/html'
    );
  });

  container.querySelector('#write-export-txt').addEventListener('click', () => {
    downloadFile(editor.innerText, getTitle() + '.txt', 'text/plain');
  });

  container.querySelector('#write-export-md').addEventListener('click', () => {
    const md = htmlToMarkdown(editor.innerHTML);
    downloadFile(md, getTitle() + '.md', 'text/markdown');
  });

  container.querySelector('#write-print').addEventListener('click', () => {
    const w = window.open('', '_blank');
    w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${getTitle()}</title>
      <style>body{font-family:Georgia,serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.6}
      table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:6px 10px}
      pre{background:#f5f5f5;padding:12px;border-radius:4px}blockquote{border-left:4px solid #ccc;margin:0;padding-left:16px;color:#666}
      </style></head><body>${editor.innerHTML}</body></html>`);
    w.document.close();
    w.print();
  });

  // Allow inline title rename
  titleEl.addEventListener('input', markDirty);
  titleEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); editor.focus(); } });

  // ── Styles injected once ───────────────────────────────────────────────────
  if (!document.getElementById('write-extra-styles')) {
    const style = document.createElement('style');
    style.id = 'write-extra-styles';
    style.textContent = `
      .write-app { display:flex; flex-direction:column; height:100%; overflow:hidden; }
      .write-toolbar { background:var(--surface-1,#fff); border-bottom:1px solid var(--border,#ddd); padding:4px 8px; flex-shrink:0; }
      .toolbar-row { display:flex; flex-wrap:wrap; align-items:center; gap:2px; padding:2px 0; }
      .tb-select-wide { min-width:120px; }
      .tb-select-font { min-width:130px; }
      .tb-color-btn { display:inline-flex; flex-direction:column; align-items:center; cursor:pointer;
                      position:relative; min-width:28px; min-height:28px; justify-content:center;
                      border:1px solid var(--border,#ddd); border-radius:4px; padding:2px 4px; font-size:13px; font-weight:bold; }
      .tb-color-btn input[type="color"] { position:absolute; opacity:0; width:100%; height:100%; cursor:pointer; border:none; padding:0; }
      .tb-color-bar { width:20px; height:3px; border-radius:2px; margin-top:1px; }
      .tb-range { width:80px; cursor:pointer; }
      .tb-label { font-size:12px; color:var(--text-secondary,#666); white-space:nowrap; }
      .write-scroll { flex:1; overflow-y:auto; padding:32px 16px; background:var(--bg,#f0f0f0); }
      .write-scroll.write-focus { position:fixed; inset:0; z-index:9999; padding:60px 20%; background:var(--bg,#f0f0f0); }
      #write-editor { background:#fff; min-height:800px; max-width:800px; margin:0 auto;
                      padding:60px 72px; box-shadow:0 2px 16px rgba(0,0,0,.12);
                      border-radius:4px; outline:none; word-wrap:break-word; }
      #write-editor p.write-title-style { font-size:2em; font-weight:700; margin-bottom:0; }
      #write-editor p.write-subtitle-style { font-size:1.3em; color:#666; margin-top:4px; }
      #write-editor p.write-caption-style { font-size:.875em; color:#888; font-style:italic; }
      #write-editor blockquote { border-left:4px solid var(--accent,#4f8ef7); margin:0; padding:8px 16px; color:var(--text-secondary,#555); background:var(--surface-1,#f9f9f9); }
      #write-editor pre { background:var(--surface-2,#f5f5f5); padding:12px 16px; border-radius:4px; font-family:'Courier New',monospace; overflow-x:auto; }
      #write-editor table { border-collapse:collapse; width:100%; }
      #write-editor td, #write-editor th { border:1px solid #aaa; padding:6px 10px; }
      #write-editor th { background:var(--surface-2,#f5f5f5); font-weight:600; }
      #write-editor img { max-width:100%; height:auto; }
      .write-find-bar { position:sticky; bottom:0; background:var(--surface-1,#fff);
                        border-top:1px solid var(--border,#ddd); padding:6px 12px;
                        display:flex; align-items:center; gap:6px; flex-wrap:wrap; z-index:100; }
      .find-input { border:1px solid var(--border,#ddd); border-radius:4px; padding:4px 8px; font-size:13px; outline:none; background:var(--bg,#fff); color:inherit; min-width:160px; }
      .find-input:focus { border-color:var(--accent,#4f8ef7); }
      .find-count { font-size:12px; color:var(--text-secondary,#888); min-width:60px; }
      .statusbar { display:flex; gap:16px; padding:4px 12px; font-size:12px; color:var(--text-secondary,#888); background:var(--surface-1,#fff); border-top:1px solid var(--border,#ddd); flex-shrink:0; }
      @media(max-width:600px) {
        #write-editor { padding:24px 20px; }
        .toolbar-row { gap:1px; }
        .tb-select-wide { min-width:90px; }
      }
    `;
    document.head.appendChild(style);
  }

  updateStatusBar();
  editor.focus();
}
