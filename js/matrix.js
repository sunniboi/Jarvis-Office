/* ===== JARVIS OFFICE v2 — MATRIX (Smart-Tabellen) ===== */

function initMatrix(container) {
  let docId = null;
  let isDirty = false;
  let currentView = 'table'; // 'table' | 'kanban'
  let sortCol = null, sortDir = 1;
  let filterCol = null, filterVal = '';

  const DEFAULT_COLS = [
    { id: 'c1', label: 'Name',    type: 'text'   },
    { id: 'c2', label: 'Status',  type: 'select', options: ['Offen','In Arbeit','Erledigt'] },
    { id: 'c3', label: 'Datum',   type: 'date'   },
    { id: 'c4', label: 'Notiz',   type: 'text'   },
  ];

  let schema = DEFAULT_COLS.map(c => ({ ...c }));
  let rows   = [];

  // ── DOM ──────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <div class="app-chrome matrix-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück">${icon('arrowLeft', 18)}</button>
        <span class="app-title" id="matrix-title" contenteditable="true">Matrix1</span>
        <div class="titlebar-actions">
          <button class="btn btn-ghost btn-sm" id="mx-new">${icon('filePlus', 15)} Neu</button>
          <button class="btn btn-ghost btn-sm" id="mx-open">${icon('folderOpen', 15)} Öffnen</button>
          <button class="btn btn-primary btn-sm" id="mx-save">${icon('save', 15)} Speichern</button>
        </div>
      </div>
      <div class="toolbar">
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="mx-add-row">${icon('plus', 15)} Zeile</button>
          <button class="btn btn-ghost btn-sm" id="mx-add-col">${icon('table', 15)} Spalte</button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="mx-view-table" title="Tabellenansicht">${icon('table', 15)} Tabelle</button>
          <button class="btn btn-ghost btn-sm" id="mx-view-kanban" title="Kanban-Ansicht">${icon('columns', 15)} Kanban</button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <select id="mx-filter-col" class="tb-select" aria-label="Filterspalte">
            <option value="">Filter: Alle</option>
          </select>
          <input type="text" id="mx-filter-val" class="tb-search" placeholder="Filterwert…" style="width:120px" />
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <input type="search" id="mx-search" class="tb-search" placeholder="Suchen…" aria-label="Suchen" />
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="mx-import">${icon('upload', 15)} CSV import</button>
          <button class="btn btn-ghost btn-sm" id="mx-export">${icon('download', 15)} CSV export</button>
        </div>
      </div>
      <div class="matrix-content">
        <div class="matrix-scroll" id="mx-table-wrap">
          <table class="matrix-table" id="mx-table" role="grid"></table>
        </div>
        <div class="matrix-kanban hidden" id="mx-kanban"></div>
      </div>
      <div class="statusbar">
        <span id="mx-count">0 Einträge</span>
        <span id="mx-stats"></span>
        <span id="mx-dirty"></span>
      </div>
    </div>
    <input type="file" id="mx-csv-input" accept=".csv" style="display:none" />
  `;

  const tableEl    = container.querySelector('#mx-table');
  const kanbanEl   = container.querySelector('#mx-kanban');
  const tableWrap  = container.querySelector('#mx-table-wrap');
  const titleEl    = container.querySelector('#matrix-title');
  const dirtyEl    = container.querySelector('#mx-dirty');
  const countEl    = container.querySelector('#mx-count');
  const statsEl    = container.querySelector('#mx-stats');
  const searchEl   = container.querySelector('#mx-search');
  const filterColEl= container.querySelector('#mx-filter-col');
  const filterValEl= container.querySelector('#mx-filter-val');
  const csvInput   = container.querySelector('#mx-csv-input');

  function markDirty() { isDirty = true; dirtyEl.textContent = '● Ungespeichert'; }
  function markClean() { isDirty = false; dirtyEl.textContent = ''; }

  // ── Filter options ────────────────────────────────────────────────────────
  function rebuildFilterOptions() {
    filterColEl.innerHTML = '<option value="">Filter: Alle</option>' +
      schema.map(c => `<option value="${sanitize(c.id)}">${sanitize(c.label)}</option>`).join('');
    if (filterCol) filterColEl.value = filterCol;
  }

  // ── Visible rows ──────────────────────────────────────────────────────────
  function getVisible() {
    const q = (searchEl.value || '').toLowerCase().trim();
    return rows.filter(r => {
      if (q && !Object.values(r.data).some(v => String(v||'').toLowerCase().includes(q))) return false;
      if (filterCol && filterVal) {
        const v = String(r.data[filterCol]||'').toLowerCase();
        if (!v.includes(filterVal.toLowerCase())) return false;
      }
      return true;
    }).sort((a, b) => {
      if (!sortCol) return 0;
      const av = String(a.data[sortCol]||''), bv = String(b.data[sortCol]||'');
      return av.localeCompare(bv, undefined, { numeric: true }) * sortDir;
    });
  }

  // ── Render table ──────────────────────────────────────────────────────────
  function renderTable() {
    const visible = getVisible();
    // stats for number cols
    const numCols = schema.filter(c => c.type === 'number');
    const statsText = numCols.map(col => {
      const vals = visible.map(r => parseFloat(r.data[col.id])||0);
      const sum = vals.reduce((s,v)=>s+v,0);
      return `${col.label}: Σ ${sum.toFixed(2)}`;
    }).join(' | ');
    statsEl.textContent = statsText;

    let html = '<thead><tr><th class="row-num">#</th>';
    schema.forEach(col => {
      const isSorted = sortCol === col.id;
      const arrow = isSorted ? (sortDir === 1 ? ' ▲' : ' ▼') : '';
      html += `<th data-col="${sanitize(col.id)}" class="col-header" title="Klick: sortieren">
        <span class="col-label">${sanitize(col.label)}${arrow}</span>
        <button class="col-menu" data-col="${sanitize(col.id)}" title="Spalte bearbeiten" tabindex="-1">…</button>
      </th>`;
    });
    html += '<th style="width:32px"></th></thead><tbody>';

    visible.forEach((row, idx) => {
      html += `<tr data-rid="${sanitize(row.id)}"><td class="row-num">${idx+1}</td>`;
      schema.forEach(col => {
        const val = row.data[col.id] ?? '';
        html += `<td>${renderCell(col, val, row.id)}</td>`;
      });
      html += `<td><button class="btn-icon row-delete" data-rid="${sanitize(row.id)}" aria-label="Zeile löschen">${icon('trash', 13)}</button></td></tr>`;
    });

    // Stats row
    if (visible.length && numCols.length) {
      html += '<tr class="stats-row"><td></td>';
      schema.forEach(col => {
        if (col.type === 'number') {
          const vals = visible.map(r => parseFloat(r.data[col.id])||0);
          const sum = vals.reduce((s,v)=>s+v,0);
          const avg = sum / vals.length;
          html += `<td class="stats-cell" title="Σ ${sum.toFixed(2)} | Ø ${avg.toFixed(2)}">Σ ${sum.toFixed(1)}</td>`;
        } else {
          html += '<td></td>';
        }
      });
      html += '<td></td></tr>';
    }

    html += '</tbody>';
    tableEl.innerHTML = html;
    countEl.textContent = `${visible.length} / ${rows.length} Einträge`;
    bindCellEvents();
  }

  function renderCell(col, val, rowId) {
    const rid = sanitize(rowId), cid = sanitize(col.id);
    switch (col.type) {
      case 'select': {
        const opts = (col.options||[]).map(o=>`<option${o===val?' selected':''}>${sanitize(o)}</option>`).join('');
        return `<select class="cell-select" data-row="${rid}" data-col="${cid}">${opts}</select>`;
      }
      case 'date':
        return `<input type="date" class="cell-input" value="${sanitize(val)}" data-row="${rid}" data-col="${cid}" />`;
      case 'number':
        return `<input type="number" class="cell-input" value="${sanitize(String(val))}" data-row="${rid}" data-col="${cid}" step="any" />`;
      case 'checkbox': {
        const checked = val === true || val === 'true' || val === '1' ? 'checked' : '';
        return `<input type="checkbox" class="cell-check" data-row="${rid}" data-col="${cid}" ${checked} />`;
      }
      case 'rating': {
        const n = parseInt(val)||0;
        let stars = '';
        for (let i=1;i<=5;i++) stars += `<span class="star${i<=n?' active':''}" data-row="${rid}" data-col="${cid}" data-val="${i}" title="${i} Sterne">★</span>`;
        return `<span class="rating-cell">${stars}</span>`;
      }
      case 'tags': {
        const tags = val ? String(val).split(',').map(t=>t.trim()).filter(Boolean) : [];
        const chips = tags.map(t=>`<span class="tag-chip">${sanitize(t)}<button class="tag-rm" data-row="${rid}" data-col="${cid}" data-tag="${sanitize(t)}">×</button></span>`).join('');
        return `<span class="tags-cell" data-row="${rid}" data-col="${cid}">${chips}<input type="text" class="tag-input" placeholder="Tag+Enter" data-row="${rid}" data-col="${cid}" /></span>`;
      }
      case 'progress': {
        const pct = Math.min(100, Math.max(0, parseInt(val)||0));
        return `<span class="progress-cell"><input type="range" class="cell-range" min="0" max="100" value="${pct}" data-row="${rid}" data-col="${cid}" /><span class="progress-val">${pct}%</span></span>`;
      }
      case 'url': {
        const href = sanitize(val);
        const link = href ? `<a href="${href}" target="_blank" rel="noopener" class="url-preview" title="${href}">${icon('externalLink',12)}</a>` : '';
        return `<span class="url-cell">${link}<input type="url" class="cell-input" value="${sanitize(String(val))}" data-row="${rid}" data-col="${cid}" placeholder="https://…" /></span>`;
      }
      default:
        return `<input type="text" class="cell-input" value="${sanitize(String(val))}" data-row="${rid}" data-col="${cid}" />`;
    }
  }

  function bindCellEvents() {
    // text/number/date/url inputs
    tableEl.querySelectorAll('.cell-input').forEach(el => {
      el.addEventListener('change', e => {
        const row = rows.find(r => r.id === e.target.dataset.row);
        if (row) { row.data[e.target.dataset.col] = e.target.value; markDirty(); }
      });
    });
    // selects
    tableEl.querySelectorAll('.cell-select').forEach(el => {
      el.addEventListener('change', e => {
        const row = rows.find(r => r.id === e.target.dataset.row);
        if (row) { row.data[e.target.dataset.col] = e.target.value; markDirty(); }
      });
    });
    // checkboxes
    tableEl.querySelectorAll('.cell-check').forEach(el => {
      el.addEventListener('change', e => {
        const row = rows.find(r => r.id === e.target.dataset.row);
        if (row) { row.data[e.target.dataset.col] = e.target.checked; markDirty(); }
      });
    });
    // rating stars
    tableEl.querySelectorAll('.star').forEach(el => {
      el.addEventListener('click', e => {
        const row = rows.find(r => r.id === e.target.dataset.row);
        if (row) {
          row.data[e.target.dataset.col] = parseInt(e.target.dataset.val);
          markDirty(); renderTable();
        }
      });
    });
    // tag input
    tableEl.querySelectorAll('.tag-input').forEach(el => {
      el.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const tag = e.target.value.trim();
        if (!tag) return;
        const row = rows.find(r => r.id === e.target.dataset.row);
        if (row) {
          const existing = String(row.data[e.target.dataset.col]||'').split(',').map(t=>t.trim()).filter(Boolean);
          if (!existing.includes(tag)) existing.push(tag);
          row.data[e.target.dataset.col] = existing.join(', ');
          markDirty(); renderTable();
        }
      });
    });
    tableEl.querySelectorAll('.tag-rm').forEach(el => {
      el.addEventListener('click', e => {
        const row = rows.find(r => r.id === e.target.dataset.row);
        if (row) {
          const tags = String(row.data[e.target.dataset.col]||'').split(',').map(t=>t.trim()).filter(t=>t&&t!==e.target.dataset.tag);
          row.data[e.target.dataset.col] = tags.join(', ');
          markDirty(); renderTable();
        }
      });
    });
    // progress range
    tableEl.querySelectorAll('.cell-range').forEach(el => {
      el.addEventListener('input', e => {
        const row = rows.find(r => r.id === e.target.dataset.row);
        if (row) {
          row.data[e.target.dataset.col] = parseInt(e.target.value)||0;
          const pctEl = e.target.closest('.progress-cell')?.querySelector('.progress-val');
          if (pctEl) pctEl.textContent = e.target.value + '%';
          markDirty();
        }
      });
    });
    // delete row
    tableEl.querySelectorAll('.row-delete').forEach(btn => {
      btn.addEventListener('click', () => {
        rows = rows.filter(r => r.id !== btn.dataset.rid);
        markDirty(); render();
      });
    });
    // column menu
    tableEl.querySelectorAll('.col-menu').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); editColumn(btn.dataset.col); });
    });
    // sort on header click
    tableEl.querySelectorAll('.col-header').forEach(th => {
      th.addEventListener('click', e => {
        if (e.target.closest('.col-menu')) return;
        const col = th.dataset.col;
        if (sortCol === col) sortDir *= -1; else { sortCol = col; sortDir = 1; }
        renderTable();
      });
    });
  }

  // ── Kanban render ─────────────────────────────────────────────────────────
  function renderKanban() {
    const selectCol = schema.find(c => c.type === 'select');
    if (!selectCol) {
      kanbanEl.innerHTML = '<p class="empty-state">Für Kanban wird eine Auswahl-Spalte benötigt.</p>';
      return;
    }
    const groups = {};
    (selectCol.options||[]).forEach(opt => { groups[opt] = []; });
    rows.forEach(r => {
      const val = r.data[selectCol.id] || (selectCol.options||[])[0] || '';
      if (!groups[val]) groups[val] = [];
      groups[val].push(r);
    });
    const q = (searchEl.value||'').toLowerCase();
    let html = '<div class="kanban-board">';
    Object.entries(groups).forEach(([grp, grpRows]) => {
      const visible = q ? grpRows.filter(r => Object.values(r.data).some(v=>String(v||'').toLowerCase().includes(q))) : grpRows;
      html += `<div class="kanban-col" data-group="${sanitize(grp)}">
        <div class="kanban-col-header">${sanitize(grp)} <span class="kanban-count">${visible.length}</span></div>
        <div class="kanban-cards">`;
      visible.forEach(row => {
        const title = row.data[schema[0]?.id] || row.id;
        const sub = schema.slice(1,3).map(c => row.data[c.id] ? `<span>${sanitize(String(row.data[c.id]))}</span>` : '').join('');
        html += `<div class="kanban-card" data-rid="${sanitize(row.id)}">
          <div class="kanban-card-title">${sanitize(String(title))}</div>
          <div class="kanban-card-sub">${sub}</div>
          <button class="btn-icon row-delete" data-rid="${sanitize(row.id)}" title="Löschen">${icon('trash',12)}</button>
        </div>`;
      });
      html += `</div><button class="btn btn-ghost btn-sm kanban-add-btn" data-group="${sanitize(grp)}">${icon('plus',13)} Hinzufügen</button></div>`;
    });
    html += '</div>';
    kanbanEl.innerHTML = html;
    countEl.textContent = `${rows.length} Einträge`;

    kanbanEl.querySelectorAll('.row-delete').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); rows = rows.filter(r=>r.id!==btn.dataset.rid); markDirty(); render(); });
    });
    kanbanEl.querySelectorAll('.kanban-add-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const row = { id: JarvisDB.genId(), data: {} };
        row.data[selectCol.id] = btn.dataset.group;
        rows.push(row); markDirty(); render();
      });
    });
  }

  // ── Render dispatcher ─────────────────────────────────────────────────────
  function render() {
    rebuildFilterOptions();
    if (currentView === 'kanban') {
      tableWrap.classList.add('hidden');
      kanbanEl.classList.remove('hidden');
      renderKanban();
    } else {
      kanbanEl.classList.add('hidden');
      tableWrap.classList.remove('hidden');
      renderTable();
    }
  }

  // ── View switcher ─────────────────────────────────────────────────────────
  container.querySelector('#mx-view-table').addEventListener('click', () => {
    currentView = 'table';
    container.querySelector('#mx-view-table').classList.add('active');
    container.querySelector('#mx-view-kanban').classList.remove('active');
    render();
  });
  container.querySelector('#mx-view-kanban').addEventListener('click', () => {
    currentView = 'kanban';
    container.querySelector('#mx-view-kanban').classList.add('active');
    container.querySelector('#mx-view-table').classList.remove('active');
    render();
  });

  // ── Add row ───────────────────────────────────────────────────────────────
  function addRow() {
    const row = { id: JarvisDB.genId(), data: {} };
    rows.push(row);
    markDirty();
    render();
  }

  // ── Column types ──────────────────────────────────────────────────────────
  const COL_TYPES = [
    { value: 'text',     label: 'Text' },
    { value: 'number',   label: 'Zahl' },
    { value: 'select',   label: 'Auswahl' },
    { value: 'date',     label: 'Datum' },
    { value: 'checkbox', label: 'Checkbox' },
    { value: 'rating',   label: 'Bewertung (1-5★)' },
    { value: 'tags',     label: 'Tags' },
    { value: 'progress', label: 'Fortschritt (%)' },
    { value: 'url',      label: 'URL' },
  ];

  // ── Add / Edit column ─────────────────────────────────────────────────────
  function addColumn() {
    const typeOpts = COL_TYPES.map(t=>`<option value="${t.value}">${t.label}</option>`).join('');
    showModal(`
      <h3>Spalte hinzufügen</h3>
      <div class="form-group"><label>Name</label><input type="text" id="col-name" value="Neue Spalte" /></div>
      <div class="form-group">
        <label>Typ</label>
        <select id="col-type">${typeOpts}</select>
      </div>
      <div class="form-group" id="col-opts-wrap" style="display:none">
        <label>Optionen (kommagetrennt)</label>
        <input type="text" id="col-opts" placeholder="Option1, Option2" />
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-primary btn-ok">Hinzufügen</button>
      </div>
    `, (modal) => {
      const label   = modal.querySelector('#col-name').value.trim() || 'Spalte';
      const type    = modal.querySelector('#col-type').value;
      const optsRaw = modal.querySelector('#col-opts').value;
      const options = type === 'select' ? optsRaw.split(',').map(o => o.trim()).filter(Boolean) : undefined;
      schema.push({ id: JarvisDB.genId(), label, type, options });
      markDirty();
      render();
    });
    setTimeout(() => {
      const typeEl = document.querySelector('#col-type');
      const wrap   = document.querySelector('#col-opts-wrap');
      if (typeEl && wrap) {
        typeEl.addEventListener('change', () => { wrap.style.display = typeEl.value === 'select' ? '' : 'none'; });
      }
    }, 0);
  }

  function editColumn(colId) {
    const col = schema.find(c => c.id === colId);
    if (!col) return;
    const typeOpts = COL_TYPES.map(t=>`<option value="${t.value}"${t.value===col.type?' selected':''}>${t.label}</option>`).join('');
    const isSelect = col.type === 'select';
    showModal(`
      <h3>Spalte bearbeiten</h3>
      <div class="form-group"><label>Name</label><input type="text" id="col-name" value="${sanitize(col.label)}" /></div>
      <div class="form-group"><label>Typ</label><select id="col-type">${typeOpts}</select></div>
      <div class="form-group" id="col-opts-wrap" style="display:${isSelect?'':'none'}">
        <label>Optionen (kommagetrennt)</label>
        <input type="text" id="col-opts" value="${isSelect?(col.options||[]).join(', '):''}" />
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-danger btn-delete" style="margin-right:auto">Löschen</button>
        <button class="btn btn-primary btn-ok">Speichern</button>
      </div>
    `, (modal) => {
      col.label = modal.querySelector('#col-name').value.trim() || col.label;
      col.type  = modal.querySelector('#col-type').value;
      if (col.type === 'select') col.options = modal.querySelector('#col-opts').value.split(',').map(o=>o.trim()).filter(Boolean);
      markDirty();
      render();
    });
    setTimeout(() => {
      const typeEl = document.querySelector('#col-type');
      const wrap   = document.querySelector('#col-opts-wrap');
      if (typeEl && wrap) typeEl.addEventListener('change', ()=>{ wrap.style.display = typeEl.value === 'select' ? '' : 'none'; });
      document.querySelector('.btn-delete')?.addEventListener('click', () => {
        if (!confirm('Spalte löschen?')) return;
        schema = schema.filter(c => c.id !== colId);
        rows.forEach(r => delete r.data[colId]);
        markDirty(); render();
        document.querySelector('.modal-overlay')?.remove();
      });
    }, 0);
  }

  // ── CSV Import ────────────────────────────────────────────────────────────
  function importCSV(text) {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) { showNotify('CSV muss mindestens Header + 1 Zeile haben.', 'warn'); return; }
    const headers = lines[0].split(',').map(h => h.replace(/^"|"$/g,'').trim());
    // Build schema from CSV headers
    schema = headers.map((h, i) => ({ id: 'c' + (i+1), label: h, type: 'text' }));
    rows = [];
    for (let i = 1; i < lines.length; i++) {
      const vals = parseCSVLine(lines[i]);
      const row = { id: JarvisDB.genId(), data: {} };
      headers.forEach((h, j) => { row.data[schema[j].id] = vals[j] || ''; });
      rows.push(row);
    }
    markDirty(); render();
    showNotify(`${rows.length} Zeilen importiert.`, 'success');
  }

  function parseCSVLine(line) {
    const vals = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { inQ = !inQ; continue; }
      if (ch === ',' && !inQ) { vals.push(cur); cur = ''; continue; }
      cur += ch;
    }
    vals.push(cur);
    return vals;
  }

  // ── CSV Export ────────────────────────────────────────────────────────────
  function exportCSV() {
    const header = schema.map(c => c.label).join(',');
    const body   = rows.map(r => schema.map(c => {
      const v = String(r.data[c.id] ?? '');
      return v.includes(',') || v.includes('"') ? `"${v.replace(/"/g,'""')}"` : v;
    }).join(',')).join('\n');
    downloadFile(header + '\n' + body, (titleEl.textContent.trim() || 'Matrix') + '.csv', 'text/csv');
  }

  // ── Save / Load ───────────────────────────────────────────────────────────
  function saveDoc() {
    const title = titleEl.textContent.trim() || 'Matrix1';
    if (!docId) docId = JarvisDB.genId();
    JarvisDB.saveDoc('matrix', docId, { title, schema, rows });
    markClean();
    showNotify('Gespeichert: ' + title, 'success');
  }

  function loadDocById(id) {
    const d = JarvisDB.loadDoc('matrix', id);
    if (!d) return;
    docId = id;
    titleEl.textContent = d.title || 'Matrix1';
    schema = d.schema || DEFAULT_COLS.map(c=>({...c}));
    rows   = d.rows   || [];
    markClean();
    render();
  }

  function newDoc() {
    if (isDirty && !confirm('Verwerfen?')) return;
    docId = null;
    schema = DEFAULT_COLS.map(c => ({ ...c }));
    rows   = [];
    titleEl.textContent = 'Matrix1';
    sortCol = null; filterCol = null; filterVal = '';
    markClean();
    render();
  }

  function openDocDialog() {
    const docs = JarvisDB.listDocs('matrix');
    if (!docs.length) { showNotify('Keine Matrizen gefunden.', 'info'); return; }
    const rowsHtml = docs.map(d => `
      <div class="doc-row" data-id="${sanitize(d.id)}" tabindex="0" role="button">
        <span class="doc-row-title">${sanitize(d.title)}</span>
        <span class="doc-row-date">${formatDateTime(new Date(d.modified))}</span>
        <button class="btn btn-ghost btn-sm doc-delete" data-id="${sanitize(d.id)}">${icon('trash', 14)}</button>
      </div>`).join('');
    showModal(`<h3>Matrix öffnen</h3><div class="doc-list">${rowsHtml}</div><div class="modal-actions"><button class="btn btn-ghost btn-cancel">Abbrechen</button></div>`, null);
    container.querySelectorAll('.doc-row').forEach(r => {
      r.addEventListener('click', e => {
        if (e.target.closest('.doc-delete')) return;
        if (isDirty && !confirm('Verwerfen?')) return;
        loadDocById(r.dataset.id);
        r.closest('.modal-overlay')?.remove();
      });
    });
    container.querySelectorAll('.doc-delete').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Löschen?')) return;
        JarvisDB.deleteDoc('matrix', btn.dataset.id);
        btn.closest('.doc-row').remove();
      });
    });
  }

  // ── Wiring ────────────────────────────────────────────────────────────────
  container.querySelector('.back-btn').addEventListener('click', () => {
    if (isDirty && !confirm('Verwerfen?')) return;
    goHome();
  });
  container.querySelector('#mx-new').addEventListener('click', newDoc);
  container.querySelector('#mx-open').addEventListener('click', openDocDialog);
  container.querySelector('#mx-save').addEventListener('click', saveDoc);
  container.querySelector('#mx-add-row').addEventListener('click', addRow);
  container.querySelector('#mx-add-col').addEventListener('click', addColumn);
  container.querySelector('#mx-export').addEventListener('click', exportCSV);
  container.querySelector('#mx-import').addEventListener('click', () => csvInput.click());
  csvInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => importCSV(ev.target.result);
    reader.readAsText(file, 'UTF-8');
    csvInput.value = '';
  });
  searchEl.addEventListener('input', () => render());
  filterColEl.addEventListener('change', e => { filterCol = e.target.value; render(); });
  filterValEl.addEventListener('input', e => { filterVal = e.target.value; render(); });
  titleEl.addEventListener('input', markDirty);
  container.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveDoc(); }
  });

  render();
}
