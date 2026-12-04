/* ===== JARVIS OFFICE v2 — NOTES (Obsidian/Notion-level) ===== */

function initNotes(container) {
  let notes     = JarvisDB.get('notes_list', []);
  let notebooks = JarvisDB.get('notes_notebooks', []);
  let selectedId      = null;
  let selectedNotebook = null; // null = Alle
  let activeTagFilter  = null;
  let saveTimer        = null;
  let editorMode       = 'split'; // 'editor' | 'preview' | 'split'
  let editorFontSize   = parseInt(JarvisDB.get('notes_fontsize', '14'));
  let editorLineHeight = parseFloat(JarvisDB.get('notes_lineheight', '1.6'));

  if (!notebooks.length) {
    notebooks = [{ id: JarvisDB.genId(), name: 'Persönlich', color: '#7c3aed' }];
    JarvisDB.set('notes_notebooks', notebooks);
  }
  if (!notes.length) {
    notes = [{
      id: JarvisDB.genId(),
      title: 'Willkommen bei Jarvis Notes',
      content: '# Willkommen\n\nDas ist deine erste Notiz. Du kannst **Markdown** verwenden.\n\n## Features\n\n- `[[Notizname]]` → Wiki-Links\n- `- [ ]` Aufgaben\n- Tabellen mit `| col | col |`\n\n> Blockquote Beispiel\n\n---\n\nViel Spaß!',
      modified: Date.now(),
      pinned: false,
      tags: [],
      notebook: notebooks[0].id,
      history: []
    }];
    persist();
  }

  function persist() {
    JarvisDB.set('notes_list', notes);
    JarvisDB.set('notes_notebooks', notebooks);
  }

  // ── Markdown Parser ───────────────────────────────────────────────────────
  function parseMarkdown(md) {
    if (!md) return '';
    let lines = md.replace(/\r\n/g, '\n').split('\n');
    let html = '';
    let i = 0;
    let inUl = false, inOl = false, inBlockquote = false, inCodeBlock = false, codeBlockLang = '';

    function closeList() {
      if (inUl) { html += '</ul>'; inUl = false; }
      if (inOl) { html += '</ol>'; inOl = false; }
    }
    function closeBlockquote() {
      if (inBlockquote) { html += '</blockquote>'; inBlockquote = false; }
    }

    function inlineFormat(text) {
      // Wiki-links
      text = text.replace(/\[\[([^\]]+)\]\]/g, (_, name) =>
        `<a href="#" class="wiki-link" data-note="${sanitize(name)}">${sanitize(name)}</a>`);
      // Links
      text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (_, t, u) =>
        `<a href="${sanitize(u)}" target="_blank" rel="noopener">${sanitize(t)}</a>`);
      // Bold+Italic
      text = text.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
      // Bold
      text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      // Italic
      text = text.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>');
      // Strikethrough
      text = text.replace(/~~(.+?)~~/g, '<del>$1</del>');
      // Inline code
      text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
      return text;
    }

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      const fenceMatch = line.match(/^```(\w*)$/);
      if (fenceMatch && !inCodeBlock) {
        closeList(); closeBlockquote();
        inCodeBlock = true;
        codeBlockLang = fenceMatch[1] || '';
        html += `<pre class="code-block">${codeBlockLang ? `<span class="code-lang">${sanitize(codeBlockLang)}</span>` : ''}`;
        i++; continue;
      }
      if (inCodeBlock) {
        if (line.trim() === '```') { html += '</pre>'; inCodeBlock = false; }
        else { html += sanitize(line) + '\n'; }
        i++; continue;
      }

      // Heading
      const hMatch = line.match(/^(#{1,6})\s+(.+)/);
      if (hMatch) {
        closeList(); closeBlockquote();
        const level = hMatch[1].length;
        html += `<h${level}>${inlineFormat(sanitize(hMatch[2]))}</h${level}>`;
        i++; continue;
      }

      // HR
      if (/^---+$/.test(line.trim())) {
        closeList(); closeBlockquote();
        html += '<hr>';
        i++; continue;
      }

      // Table detection
      if (line.includes('|') && i + 1 < lines.length && lines[i+1].match(/^\|?[-:| ]+\|?$/)) {
        closeList(); closeBlockquote();
        const headers = line.split('|').filter((_, idx, arr) => idx > 0 && idx < arr.length - 1 || (idx === 0 && arr[0] !== '') || (idx === arr.length -1 && arr[arr.length-1] !== '')).map(h => h.trim()).filter(h => h !== '');
        // simpler: split by | and remove empty first/last
        const rawHeaders = line.split('|');
        const cleanHeaders = rawHeaders.slice(rawHeaders[0].trim() === '' ? 1 : 0, rawHeaders[rawHeaders.length-1].trim() === '' ? -1 : undefined);
        html += '<table><thead><tr>' + cleanHeaders.map(h => `<th>${inlineFormat(sanitize(h.trim()))}</th>`).join('') + '</tr></thead><tbody>';
        i += 2; // skip header and separator
        while (i < lines.length && lines[i].includes('|')) {
          const rawCells = lines[i].split('|');
          const cells = rawCells.slice(rawCells[0].trim() === '' ? 1 : 0, rawCells[rawCells.length-1].trim() === '' ? -1 : undefined);
          html += '<tr>' + cells.map(c => `<td>${inlineFormat(sanitize(c.trim()))}</td>`).join('') + '</tr>';
          i++;
        }
        html += '</tbody></table>';
        continue;
      }

      // Blockquote
      const bqMatch = line.match(/^>\s*(.*)/);
      if (bqMatch) {
        closeList();
        if (!inBlockquote) { html += '<blockquote>'; inBlockquote = true; }
        html += '<p>' + inlineFormat(sanitize(bqMatch[1])) + '</p>';
        i++; continue;
      } else {
        closeBlockquote();
      }

      // Checkbox list
      const cbMatch = line.match(/^[-*]\s+\[( |x)\]\s+(.*)/i);
      if (cbMatch) {
        if (!inUl) { closeList(); html += '<ul class="task-list">'; inUl = true; }
        const checked = cbMatch[1].toLowerCase() === 'x';
        const noteId = selectedId || '';
        const lineIdx = i;
        html += `<li class="task-item"><input type="checkbox"${checked ? ' checked' : ''} data-line="${lineIdx}" data-note="${noteId}" class="task-checkbox"> <span>${inlineFormat(sanitize(cbMatch[2]))}</span></li>`;
        i++; continue;
      }

      // Unordered list
      const ulMatch = line.match(/^[-*]\s+(.*)/);
      if (ulMatch) {
        if (inOl) { html += '</ol>'; inOl = false; }
        if (!inUl) { html += '<ul>'; inUl = true; }
        html += `<li>${inlineFormat(sanitize(ulMatch[1]))}</li>`;
        i++; continue;
      }

      // Ordered list
      const olMatch = line.match(/^\d+\.\s+(.*)/);
      if (olMatch) {
        if (inUl) { html += '</ul>'; inUl = false; }
        if (!inOl) { html += '<ol>'; inOl = true; }
        html += `<li>${inlineFormat(sanitize(olMatch[1]))}</li>`;
        i++; continue;
      }

      closeList();

      // Empty line → paragraph break
      if (line.trim() === '') {
        html += '<br>';
        i++; continue;
      }

      // Paragraph
      html += '<p>' + inlineFormat(sanitize(line)) + '</p>';
      i++;
    }

    closeList();
    closeBlockquote();
    if (inCodeBlock) html += '</pre>';
    return html;
  }

  // ── All tags ──────────────────────────────────────────────────────────────
  function allTags() {
    const set = new Set();
    notes.forEach(n => (n.tags || []).forEach(t => set.add(t)));
    return [...set].sort();
  }

  // ── Backlinks ─────────────────────────────────────────────────────────────
  function backlinksFor(note) {
    return notes.filter(n => n.id !== note.id && n.content.includes(`[[${note.title}]]`));
  }

  // ── DOM ──────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <div class="app-chrome notes-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück">${icon('arrowLeft', 18)}</button>
        <span class="app-title">Jarvis Notes</span>
        <div class="titlebar-actions">
          <button class="btn btn-primary btn-sm" id="notes-new">${icon('plus', 15)} Neue Notiz</button>
        </div>
      </div>
      <div class="notes-layout">
        <div class="notes-sidebar">
          <div class="notes-search-wrap">
            <input type="search" id="notes-search" placeholder="Suchen…" aria-label="Notizen durchsuchen" />
          </div>
          <div class="notes-sidebar-section">
            <div class="notes-section-hdr">
              <span>Notizbücher</span>
              <button class="btn-icon btn-sm" id="notes-add-nb" title="Notizbuch erstellen">${icon('plus', 13)}</button>
            </div>
            <div id="notes-notebooks-list"></div>
          </div>
          <div class="notes-sidebar-section">
            <div class="notes-section-hdr"><span>Tags</span></div>
            <div id="notes-tags-filter"></div>
          </div>
          <div class="notes-sidebar-section notes-list-section">
            <div class="notes-section-hdr"><span id="notes-list-heading">Alle Notizen</span></div>
            <div class="notes-list" id="notes-list" role="list" aria-label="Notizen"></div>
          </div>
        </div>
        <div class="notes-editor-area">
          <div class="notes-toolbar">
            <input type="text" id="notes-title-in" class="notes-title-in" placeholder="Titel" aria-label="Notiz-Titel" />
            <div class="notes-toolbar-actions">
              <button class="btn-icon btn-sm view-toggle-btn active" data-mode="editor" title="Editor">${icon('edit', 14)}</button>
              <button class="btn-icon btn-sm view-toggle-btn" data-mode="split" title="Split">${icon('columns', 14)}</button>
              <button class="btn-icon btn-sm view-toggle-btn" data-mode="preview" title="Vorschau">${icon('eye', 14)}</button>
              <div class="toolbar-sep-v"></div>
              <button class="btn-icon" id="notes-pin" title="Anheften">${icon('pin', 16)}</button>
              <button class="btn-icon" id="notes-history" title="Versionen">${icon('clock', 16)}</button>
              <button class="btn-icon" id="notes-settings-btn" title="Einstellungen">${icon('settings', 16)}</button>
              <button class="btn-icon" id="notes-delete" title="Löschen">${icon('trash', 16)}</button>
              <div class="dropdown-wrap">
                <button class="btn btn-ghost btn-sm" id="notes-export-btn">${icon('download', 14)} Export</button>
                <div class="dropdown-menu" id="notes-export-menu" style="display:none">
                  <div class="dropdown-item" data-fmt="txt">TXT exportieren</div>
                  <div class="dropdown-item" data-fmt="md">Markdown (.md)</div>
                  <div class="dropdown-item" data-fmt="html">HTML exportieren</div>
                </div>
              </div>
            </div>
          </div>
          <div class="notes-properties">
            <div class="notes-prop-row">
              <label>Notizbuch:</label>
              <select id="notes-nb-select"></select>
            </div>
            <div class="notes-prop-row">
              <label>Tags:</label>
              <div class="tags-input-wrap">
                <div id="notes-tags-chips"></div>
                <input type="text" id="notes-tag-input" placeholder="Tag + Enter" />
              </div>
            </div>
          </div>
          <div class="notes-editor-wrap" id="notes-editor-wrap">
            <textarea id="notes-content" class="notes-content" placeholder="Notiz beginnen…" aria-label="Notizinhalt" spellcheck="true"></textarea>
            <div id="notes-preview" class="notes-preview markdown-body"></div>
          </div>
          <div class="notes-backlinks" id="notes-backlinks"></div>
        </div>
      </div>
      <div class="statusbar">
        <span id="notes-count">0 Notizen</span>
        <span id="notes-saved"></span>
      </div>
    </div>
  `;

  const listEl      = container.querySelector('#notes-list');
  const titleIn     = container.querySelector('#notes-title-in');
  const contentEl   = container.querySelector('#notes-content');
  const previewEl   = container.querySelector('#notes-preview');
  const searchEl    = container.querySelector('#notes-search');
  const countEl     = container.querySelector('#notes-count');
  const savedEl     = container.querySelector('#notes-saved');
  const pinBtn      = container.querySelector('#notes-pin');
  const editorWrap  = container.querySelector('#notes-editor-wrap');
  const nbSelect    = container.querySelector('#notes-nb-select');

  // Editor style
  function applyEditorStyle() {
    contentEl.style.fontSize   = editorFontSize + 'px';
    contentEl.style.lineHeight = editorLineHeight;
  }
  applyEditorStyle();

  // ── View mode ─────────────────────────────────────────────────────────────
  function setEditorMode(mode) {
    editorMode = mode;
    editorWrap.classList.remove('mode-editor', 'mode-split', 'mode-preview');
    editorWrap.classList.add('mode-' + mode);
    container.querySelectorAll('.view-toggle-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    if (mode !== 'editor') updatePreview();
  }

  container.querySelectorAll('.view-toggle-btn').forEach(b => {
    b.addEventListener('click', () => setEditorMode(b.dataset.mode));
  });

  setEditorMode(editorMode);

  // ── Preview update ────────────────────────────────────────────────────────
  function updatePreview() {
    previewEl.innerHTML = parseMarkdown(contentEl.value);
    // Wiki-link clicks
    previewEl.querySelectorAll('.wiki-link').forEach(a => {
      a.addEventListener('click', e => {
        e.preventDefault();
        const name = a.dataset.note;
        const target = notes.find(n => n.title === name);
        if (target) selectNote(target.id);
        else {
          const n = { id: JarvisDB.genId(), title: name, content: '', modified: Date.now(), pinned: false, tags: [], notebook: selectedNoteObj()?.notebook || null, history: [] };
          notes.unshift(n);
          persist();
          selectNote(n.id);
        }
      });
    });
    // Checkbox toggle
    previewEl.querySelectorAll('.task-checkbox').forEach(cb => {
      cb.addEventListener('change', () => {
        const lineIdx = parseInt(cb.dataset.line);
        const lines = contentEl.value.split('\n');
        if (lines[lineIdx]) {
          lines[lineIdx] = lines[lineIdx].replace(/\[( |x)\]/i, cb.checked ? '[x]' : '[ ]');
          contentEl.value = lines.join('\n');
          scheduleAutoSave();
          updatePreview();
        }
      });
    });
  }

  contentEl.addEventListener('input', () => {
    if (editorMode !== 'editor') updatePreview();
    scheduleAutoSave();
  });

  // ── Notebook selector in editor ───────────────────────────────────────────
  function rebuildNbSelect() {
    nbSelect.innerHTML = '<option value="">Kein Notizbuch</option>' +
      notebooks.map(nb => `<option value="${nb.id}">${sanitize(nb.name)}</option>`).join('');
  }

  nbSelect.addEventListener('change', () => {
    const n = selectedNoteObj();
    if (!n) return;
    n.notebook = nbSelect.value || null;
    n.modified = Date.now();
    persist();
    renderNotebooks();
  });

  // ── Tags ──────────────────────────────────────────────────────────────────
  function renderTagChips() {
    const n = selectedNoteObj();
    const chips = container.querySelector('#notes-tags-chips');
    chips.innerHTML = '';
    if (!n) return;
    (n.tags || []).forEach(tag => {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      chip.innerHTML = sanitize(tag) + ` <button class="tag-remove" data-tag="${sanitize(tag)}" aria-label="Tag entfernen">×</button>`;
      chip.querySelector('.tag-remove').addEventListener('click', () => {
        n.tags = n.tags.filter(t => t !== tag);
        persist();
        renderTagChips();
        renderTagsFilter();
      });
      chips.appendChild(chip);
    });
  }

  const tagInput = container.querySelector('#notes-tag-input');
  tagInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = tagInput.value.trim().toLowerCase().replace(/\s+/g, '-');
      if (!val) return;
      const n = selectedNoteObj();
      if (!n) return;
      if (!n.tags) n.tags = [];
      if (!n.tags.includes(val)) {
        n.tags.push(val);
        persist();
        renderTagChips();
        renderTagsFilter();
      }
      tagInput.value = '';
    }
  });

  // ── Sidebar: notebooks ────────────────────────────────────────────────────
  function renderNotebooks() {
    const nbList = container.querySelector('#notes-notebooks-list');
    nbList.innerHTML = '';
    // "Alle Notizen"
    const allDiv = document.createElement('div');
    allDiv.className = 'nb-item' + (selectedNotebook === null && activeTagFilter === null ? ' active' : '');
    allDiv.textContent = 'Alle Notizen';
    allDiv.tabIndex = 0;
    allDiv.addEventListener('click', () => { selectedNotebook = null; activeTagFilter = null; renderList(searchEl.value); renderNotebooks(); renderTagsFilter(); });
    nbList.appendChild(allDiv);

    notebooks.forEach(nb => {
      const div = document.createElement('div');
      div.className = 'nb-item' + (selectedNotebook === nb.id ? ' active' : '');
      div.tabIndex = 0;
      div.innerHTML = `<span class="nb-dot" style="background:${sanitize(nb.color)}"></span><span class="nb-name">${sanitize(nb.name)}</span>
        <button class="btn-icon btn-xs nb-edit" title="Umbenennen">${icon('edit', 11)}</button>
        <button class="btn-icon btn-xs nb-del" title="Löschen">${icon('trash', 11)}</button>`;
      div.addEventListener('click', e => {
        if (e.target.closest('.nb-edit, .nb-del')) return;
        selectedNotebook = nb.id; activeTagFilter = null;
        renderList(searchEl.value); renderNotebooks(); renderTagsFilter();
      });
      div.querySelector('.nb-edit').addEventListener('click', e => { e.stopPropagation(); renameNotebook(nb); });
      div.querySelector('.nb-del').addEventListener('click', e => { e.stopPropagation(); deleteNotebook(nb); });
      nbList.appendChild(div);
    });
  }

  container.querySelector('#notes-add-nb').addEventListener('click', () => {
    showModal(`<h3>Notizbuch erstellen</h3>
      <div class="form-group"><label>Name</label><input type="text" id="nb-name" placeholder="Mein Notizbuch" /></div>
      <div class="form-group"><label>Farbe</label><input type="color" id="nb-color" value="#7c3aed" /></div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-primary btn-ok">Erstellen</button>
      </div>`, (modal) => {
      const name = modal.querySelector('#nb-name').value.trim();
      if (!name) return;
      const nb = { id: JarvisDB.genId(), name, color: modal.querySelector('#nb-color').value };
      notebooks.push(nb);
      persist();
      renderNotebooks();
      rebuildNbSelect();
    });
  });

  function renameNotebook(nb) {
    showModal(`<h3>Notizbuch umbenennen</h3>
      <div class="form-group"><label>Name</label><input type="text" id="nb-name" value="${sanitize(nb.name)}" /></div>
      <div class="form-group"><label>Farbe</label><input type="color" id="nb-color" value="${sanitize(nb.color)}" /></div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-primary btn-ok">Speichern</button>
      </div>`, (modal) => {
      nb.name = modal.querySelector('#nb-name').value.trim() || nb.name;
      nb.color = modal.querySelector('#nb-color').value;
      persist();
      renderNotebooks();
      rebuildNbSelect();
    });
  }

  function deleteNotebook(nb) {
    if (!confirm(`Notizbuch "${nb.name}" löschen? Notizen bleiben erhalten.`)) return;
    notebooks = notebooks.filter(n => n.id !== nb.id);
    notes.forEach(n => { if (n.notebook === nb.id) n.notebook = null; });
    if (selectedNotebook === nb.id) selectedNotebook = null;
    persist();
    renderNotebooks();
    rebuildNbSelect();
    renderList(searchEl.value);
  }

  // ── Tags filter sidebar ───────────────────────────────────────────────────
  function renderTagsFilter() {
    const wrap = container.querySelector('#notes-tags-filter');
    wrap.innerHTML = '';
    allTags().forEach(tag => {
      const div = document.createElement('div');
      div.className = 'nb-item tag-filter-item' + (activeTagFilter === tag ? ' active' : '');
      div.innerHTML = `<span class="tag-mini">${sanitize(tag)}</span>`;
      div.addEventListener('click', () => {
        activeTagFilter = activeTagFilter === tag ? null : tag;
        selectedNotebook = null;
        renderTagsFilter();
        renderNotebooks();
        renderList(searchEl.value);
      });
      wrap.appendChild(div);
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  function selectedNoteObj() { return notes.find(n => n.id === selectedId) || null; }

  function sorted(list) {
    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.modified - a.modified;
    });
  }

  function filtered(q) {
    let list = notes;
    if (selectedNotebook) list = list.filter(n => n.notebook === selectedNotebook);
    if (activeTagFilter) list = list.filter(n => (n.tags || []).includes(activeTagFilter));
    if (q) {
      const lq = q.toLowerCase();
      list = list.filter(n => n.title.toLowerCase().includes(lq) || n.content.toLowerCase().includes(lq));
    }
    return sorted(list);
  }

  // ── Render list ───────────────────────────────────────────────────────────
  function renderList(q = '') {
    const vis = filtered(q);
    listEl.innerHTML = '';
    countEl.textContent = `${notes.length} Notiz${notes.length !== 1 ? 'en' : ''}`;
    const heading = container.querySelector('#notes-list-heading');
    if (activeTagFilter) heading.textContent = '#' + activeTagFilter;
    else if (selectedNotebook) heading.textContent = notebooks.find(n => n.id === selectedNotebook)?.name || 'Notizen';
    else heading.textContent = 'Alle Notizen';

    vis.forEach(n => {
      const div = document.createElement('div');
      div.className = 'note-item' + (n.id === selectedId ? ' active' : '') + (n.pinned ? ' pinned' : '');
      div.setAttribute('role', 'listitem');
      div.setAttribute('tabindex', '0');
      const tagHtml = (n.tags || []).slice(0, 3).map(t => `<span class="tag-mini-sm">${sanitize(t)}</span>`).join('');
      div.innerHTML = `
        <div class="note-item-title">${sanitize(n.title) || '(kein Titel)'}${n.pinned ? ' ' + icon('pin', 11) : ''}</div>
        <div class="note-item-preview">${sanitize(n.content.replace(/[#*`>~\[\]]/g, '').slice(0, 60))}</div>
        <div class="note-item-footer">${tagHtml}<span class="note-item-date">${formatDate(new Date(n.modified))}</span></div>
      `;
      div.addEventListener('click', () => selectNote(n.id));
      div.addEventListener('keydown', e => { if (e.key === 'Enter') selectNote(n.id); });
      listEl.appendChild(div);
    });
  }

  // ── Select note ───────────────────────────────────────────────────────────
  function selectNote(id) {
    selectedId = id;
    const n = selectedNoteObj();
    if (!n) return;
    titleIn.value   = n.title;
    contentEl.value = n.content;
    pinBtn.classList.toggle('active', !!n.pinned);
    nbSelect.value = n.notebook || '';
    renderTagChips();
    renderList(searchEl.value);
    renderBacklinks();
    if (editorMode !== 'editor') updatePreview();
    if (editorMode !== 'preview') contentEl.focus();
  }

  // ── Backlinks ─────────────────────────────────────────────────────────────
  function renderBacklinks() {
    const n = selectedNoteObj();
    const wrap = container.querySelector('#notes-backlinks');
    if (!n) { wrap.innerHTML = ''; return; }
    const bl = backlinksFor(n);
    if (!bl.length) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = `<div class="backlinks-hdr">Verlinkt von:</div>` +
      bl.map(b => `<span class="backlink-item" data-id="${b.id}" tabindex="0">${sanitize(b.title)}</span>`).join('');
    wrap.querySelectorAll('.backlink-item').forEach(el => {
      el.addEventListener('click', () => selectNote(el.dataset.id));
    });
  }

  // ── Auto-save ─────────────────────────────────────────────────────────────
  function scheduleAutoSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, 1000);
  }

  function doSave() {
    const n = selectedNoteObj();
    if (!n) return;
    // history
    if (!n.history) n.history = [];
    if (n.content !== contentEl.value) {
      n.history.unshift({ content: n.content, date: Date.now() });
      if (n.history.length > 10) n.history.length = 10;
    }
    n.title    = titleIn.value;
    n.content  = contentEl.value;
    n.modified = Date.now();
    persist();
    savedEl.textContent = 'Gespeichert';
    setTimeout(() => { savedEl.textContent = ''; }, 1500);
    renderList(searchEl.value);
  }

  titleIn.addEventListener('input', scheduleAutoSave);

  // ── New note ──────────────────────────────────────────────────────────────
  function newNote() {
    const n = { id: JarvisDB.genId(), title: 'Neue Notiz', content: '', modified: Date.now(), pinned: false, tags: [], notebook: selectedNotebook || null, history: [] };
    notes.unshift(n);
    persist();
    selectNote(n.id);
    titleIn.select();
  }

  // ── Delete ────────────────────────────────────────────────────────────────
  function deleteNote() {
    if (!selectedId) return;
    if (!confirm('Notiz löschen?')) return;
    notes = notes.filter(n => n.id !== selectedId);
    persist();
    selectedId = notes.length ? notes[0].id : null;
    if (selectedId) selectNote(selectedId);
    else { titleIn.value = ''; contentEl.value = ''; previewEl.innerHTML = ''; renderList(); }
  }

  // ── Pin ───────────────────────────────────────────────────────────────────
  function togglePin() {
    const n = selectedNoteObj();
    if (!n) return;
    n.pinned = !n.pinned;
    n.modified = Date.now();
    persist();
    pinBtn.classList.toggle('active', n.pinned);
    renderList(searchEl.value);
  }

  // ── Version history ───────────────────────────────────────────────────────
  container.querySelector('#notes-history').addEventListener('click', () => {
    const n = selectedNoteObj();
    if (!n || !(n.history || []).length) { showNotify('Kein Verlauf vorhanden.', 'info'); return; }
    const rows = n.history.map((h, i) =>
      `<div class="history-item" data-idx="${i}">
        <span class="history-date">${formatDateTime(new Date(h.date))}</span>
        <button class="btn btn-ghost btn-xs restore-btn" data-idx="${i}">Wiederherstellen</button>
        <div class="history-preview">${sanitize(h.content.slice(0, 120))}…</div>
       </div>`
    ).join('');
    showModal(`<h3>Versionsverlauf</h3><div class="history-list">${rows}</div>
      <div class="modal-actions"><button class="btn btn-ghost btn-cancel">Schließen</button></div>`,
      () => {});
    setTimeout(() => {
      document.querySelectorAll('.restore-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.dataset.idx);
          const old = n.history[idx];
          if (!old) return;
          contentEl.value = old.content;
          doSave();
          if (editorMode !== 'editor') updatePreview();
          document.querySelector('.modal-overlay')?.remove();
          showNotify('Version wiederhergestellt.', 'success');
        });
      });
    }, 0);
  });

  // ── Settings ──────────────────────────────────────────────────────────────
  container.querySelector('#notes-settings-btn').addEventListener('click', () => {
    showModal(`<h3>Editor-Einstellungen</h3>
      <div class="form-group"><label>Schriftgröße (${editorFontSize}px)</label>
        <input type="range" id="s-fontsize" min="12" max="20" step="1" value="${editorFontSize}" /></div>
      <div class="form-group"><label>Zeilenabstand</label>
        <select id="s-lineheight">
          <option value="1.4" ${editorLineHeight == 1.4 ? 'selected' : ''}>1.4 – kompakt</option>
          <option value="1.6" ${editorLineHeight == 1.6 ? 'selected' : ''}>1.6 – normal</option>
          <option value="1.8" ${editorLineHeight == 1.8 ? 'selected' : ''}>1.8 – luftig</option>
          <option value="2.0" ${editorLineHeight == 2.0 ? 'selected' : ''}>2.0 – sehr luftig</option>
        </select>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-primary btn-ok">Speichern</button>
      </div>`, (modal) => {
      editorFontSize   = parseInt(modal.querySelector('#s-fontsize').value);
      editorLineHeight = parseFloat(modal.querySelector('#s-lineheight').value);
      JarvisDB.set('notes_fontsize', String(editorFontSize));
      JarvisDB.set('notes_lineheight', String(editorLineHeight));
      applyEditorStyle();
    });
  });

  // ── Export ────────────────────────────────────────────────────────────────
  const exportBtn  = container.querySelector('#notes-export-btn');
  const exportMenu = container.querySelector('#notes-export-menu');
  exportBtn.addEventListener('click', e => {
    e.stopPropagation();
    exportMenu.style.display = exportMenu.style.display === 'none' ? 'block' : 'none';
  });
  document.addEventListener('click', () => { exportMenu.style.display = 'none'; }, { passive: true });

  exportMenu.querySelectorAll('.dropdown-item').forEach(item => {
    item.addEventListener('click', () => {
      const n = selectedNoteObj();
      if (!n) return;
      const fmt = item.dataset.fmt;
      if (fmt === 'txt') {
        downloadFile(n.title + '\n' + '='.repeat(n.title.length) + '\n\n' + n.content, (n.title || 'Notiz') + '.txt', 'text/plain');
      } else if (fmt === 'md') {
        downloadFile(n.content, (n.title || 'Notiz') + '.md', 'text/markdown');
      } else if (fmt === 'html') {
        const css = `body{font-family:system-ui,sans-serif;max-width:800px;margin:2rem auto;padding:0 1rem;line-height:1.6}h1,h2,h3{margin-top:1.5em}code{background:#f1f1f1;padding:2px 5px;border-radius:3px}pre{background:#f1f1f1;padding:1em;border-radius:6px;overflow:auto}blockquote{border-left:4px solid #ccc;margin:0;padding-left:1em;color:#555}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ddd;padding:8px}`;
        const rendered = parseMarkdown(n.content);
        const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${sanitize(n.title)}</title><style>${css}</style></head><body><h1>${sanitize(n.title)}</h1>${rendered}</body></html>`;
        downloadFile(fullHtml, (n.title || 'Notiz') + '.html', 'text/html');
      }
      exportMenu.style.display = 'none';
    });
  });

  // ── Wiring ────────────────────────────────────────────────────────────────
  container.querySelector('#notes-new').addEventListener('click', newNote);
  container.querySelector('#notes-delete').addEventListener('click', deleteNote);
  pinBtn.addEventListener('click', togglePin);
  searchEl.addEventListener('input', () => renderList(searchEl.value));
  container.querySelector('.back-btn').addEventListener('click', () => {
    clearTimeout(saveTimer); doSave(); goHome();
  });

  // ── Init render ───────────────────────────────────────────────────────────
  rebuildNbSelect();
  renderNotebooks();
  renderTagsFilter();
  if (notes.length) selectNote(notes[0].id);
  else renderList();
}
