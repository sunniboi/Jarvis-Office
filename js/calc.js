/* ===== JARVIS OFFICE v2 — CALC ===== */
/* Extended: 40+ Formeln, Multi-Sheet, Zellformatierung, Sort, Suchen/Ersetzen, CSV-Import */

function initCalc(container) {
  const ROWS = 200, COLS = 52;

  // ── Multi-Sheet ───────────────────────────────────────────────────────────
  let sheets = [
    { name: 'Tabelle1', cells: {}, colWidths: {} },
    { name: 'Tabelle2', cells: {}, colWidths: {} },
    { name: 'Tabelle3', cells: {}, colWidths: {} },
  ];
  let currentSheet = 0;
  let cells    = sheets[0].cells;
  let colWidths = sheets[0].colWidths;

  let dirty      = new Set();
  let selected   = { r: 0, c: 0 };
  let selRange   = null;   // { r1,c1,r2,c2 }
  let clipboard  = null;   // { data:{}, rows, cols, isCut }
  let docId      = null;
  let isDirty    = false;
  let findBar    = null;
  let colHdrEls  = [];     // colHdrEls[c] → <th>

  // ── DOM ──────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <div class="app-chrome calc-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück">${icon('arrowLeft', 18)}</button>
        <span class="app-title" id="calc-title" contenteditable="true">Tabelle1</span>
        <div class="titlebar-actions">
          <button class="btn btn-ghost btn-sm" id="calc-new">${icon('filePlus', 15)} Neu</button>
          <button class="btn btn-ghost btn-sm" id="calc-open">${icon('folderOpen', 15)} Öffnen</button>
          <button class="btn btn-primary btn-sm" id="calc-save">${icon('save', 15)} Speichern</button>
        </div>
      </div>
      <div class="toolbar format-toolbar">
        <div class="toolbar-group">
          <button class="btn-icon fmt-btn" id="calc-bold" title="Fett (Ctrl+B)" style="font-weight:bold">B</button>
          <button class="btn-icon fmt-btn" id="calc-italic" title="Kursiv (Ctrl+I)" style="font-style:italic">I</button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <button class="btn-icon fmt-btn" id="calc-align-left"   title="Linksbündig"  style="font-size:11px">L≡</button>
          <button class="btn-icon fmt-btn" id="calc-align-center" title="Zentriert"     style="font-size:11px">≡</button>
          <button class="btn-icon fmt-btn" id="calc-align-right"  title="Rechtsbündig" style="font-size:11px">≡R</button>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <select id="calc-numfmt" class="select-sm" title="Zahlenformat">
            <option value="">Standard</option>
            <option value="number">Zahl (0.00)</option>
            <option value="currency">Währung (€)</option>
            <option value="percent">Prozent (%)</option>
            <option value="date">Datum</option>
            <option value="time">Uhrzeit</option>
          </select>
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <label class="color-btn" title="Hintergrundfarbe" style="cursor:pointer;display:flex;align-items:center;gap:2px">
            🎨<input type="color" id="calc-bg-color" value="#ffffff" style="width:20px;height:20px;border:none;padding:0;cursor:pointer">
          </label>
          <label class="color-btn" title="Textfarbe" style="cursor:pointer;display:flex;align-items:center;gap:2px">
            <b>A</b><input type="color" id="calc-text-color" value="#000000" style="width:20px;height:20px;border:none;padding:0;cursor:pointer">
          </label>
        </div>
      </div>
      <div class="toolbar formula-toolbar">
        <div class="toolbar-group">
          <span class="cell-ref-box" id="calc-ref">A1</span>
          <input type="text" id="calc-formula" class="formula-bar" aria-label="Formelleiste" placeholder="Wert oder =Formel" />
        </div>
        <div class="toolbar-sep"></div>
        <div class="toolbar-group">
          <button class="btn btn-ghost btn-sm" id="calc-sort">${icon('list', 15)} Sort</button>
          <button class="btn btn-ghost btn-sm" id="calc-find-btn">${icon('search', 15)} Suchen</button>
          <button class="btn btn-ghost btn-sm" id="calc-replace-btn">H Ersetzen</button>
          <button class="btn btn-ghost btn-sm" id="calc-import-csv">${icon('upload', 15)} CSV↑</button>
          <button class="btn btn-ghost btn-sm" id="calc-export">${icon('download', 15)} CSV↓</button>
          <button class="btn btn-ghost btn-sm" id="calc-insert-chart">${icon('barChart', 15)} Chart</button>
        </div>
      </div>
      <div class="calc-scroll">
        <table class="calc-table" id="calc-table" role="grid" aria-label="Tabellenkalkulation"></table>
      </div>
      <div class="sheet-tabs" id="sheet-tabs"></div>
      <div class="statusbar">
        <span id="calc-status">Bereit</span>
        <span id="calc-dirty"></span>
      </div>
    </div>
    <input type="file" id="calc-csv-file" accept=".csv,text/csv" style="display:none">
  `;

  const table     = container.querySelector('#calc-table');
  const formulaBar = container.querySelector('#calc-formula');
  const refBox    = container.querySelector('#calc-ref');
  const titleEl   = container.querySelector('#calc-title');
  const dirtyEl   = container.querySelector('#calc-dirty');
  const statusEl  = container.querySelector('#calc-status');
  const sheetTabsEl = container.querySelector('#sheet-tabs');
  let cellEls = [];

  // ── Build table ───────────────────────────────────────────────────────────
  function buildTable() {
    const frag = document.createDocumentFragment();
    cellEls  = [];
    colHdrEls = [];

    // Column resize state
    let resizing = false, resizeCol = -1, resizeStartX = 0, resizeStartW = 0;

    const hrow = document.createElement('tr');
    const corner = document.createElement('th');
    corner.style.cssText = 'min-width:46px;width:46px';
    hrow.appendChild(corner);
    for (let c = 0; c < COLS; c++) {
      const th = document.createElement('th');
      th.style.position = 'relative';
      th.style.width = (colWidths[c] || 80) + 'px';
      const lbl = document.createElement('span');
      lbl.textContent = colToLetter(c);
      th.appendChild(lbl);
      const handle = document.createElement('div');
      handle.style.cssText = 'position:absolute;right:0;top:0;width:5px;height:100%;cursor:col-resize;z-index:1';
      handle.dataset.col = c;
      handle.addEventListener('mousedown', e => {
        resizing = true; resizeCol = c;
        resizeStartX = e.clientX;
        resizeStartW = colWidths[c] || 80;
        e.preventDefault();
      });
      th.appendChild(handle);
      colHdrEls[c] = th;
      hrow.appendChild(th);
    }
    frag.appendChild(hrow);

    for (let r = 0; r < ROWS; r++) {
      cellEls[r] = [];
      const row = document.createElement('tr');
      const rh  = document.createElement('th');
      rh.textContent = r + 1;
      rh.setAttribute('scope', 'row');
      row.appendChild(rh);
      for (let c = 0; c < COLS; c++) {
        const td = document.createElement('td');
        td.dataset.r = r; td.dataset.c = c;
        td.setAttribute('tabindex', '-1');
        td.setAttribute('role', 'gridcell');
        row.appendChild(td);
        cellEls[r][c] = td;
      }
      frag.appendChild(row);
    }
    table.innerHTML = '';
    table.appendChild(frag);

    // Global mousemove/up for column resize
    document.addEventListener('mousemove', e => {
      if (!resizing) return;
      const w = Math.max(40, Math.min(400, resizeStartW + e.clientX - resizeStartX));
      colWidths[resizeCol] = w;
      colHdrEls[resizeCol].style.width = w + 'px';
      // Update all cells in that column
      for (let r = 0; r < ROWS; r++) {
        const td = cellEls[r][resizeCol];
        if (td) td.style.width = w + 'px';
      }
    });
    document.addEventListener('mouseup', () => { resizing = false; });
  }

  function getCellEl(r, c) { return cellEls[r]?.[c] ?? null; }
  function key(r, c) { return cellRef(r, c); }

  // ── Formula evaluation ────────────────────────────────────────────────────
  function getCellValue(ref) {
    const v = cells[ref.toUpperCase()]?.val;
    return v === undefined ? '' : v;
  }

  function getCellNum(ref) {
    const v = getCellValue(ref);
    const n = Number(v);
    return isNaN(n) ? 0 : n;
  }

  function refToRC(ref) {
    const m = ref.toUpperCase().match(/^([A-Z]+)(\d+)$/);
    return m ? [parseInt(m[2]) - 1, letterToCol(m[1])] : [0, 0];
  }

  function rangeVals(a, b) {
    const [r1, c1] = refToRC(a), [r2, c2] = refToRC(b);
    const vals = [];
    for (let r = r1; r <= r2; r++)
      for (let c = c1; c <= c2; c++)
        vals.push(getCellValue(cellRef(r, c)));
    return vals;
  }

  function rangeRC(rangeStr) {
    // Returns { r1,c1,r2,c2 } for a range string like "A1:C10"
    const [a, b] = rangeStr.toUpperCase().split(':');
    const [r1, c1] = refToRC(a), [r2, c2] = refToRC(b);
    return { r1, c1, r2, c2 };
  }

  function parseCriterion(criterion) {
    if (typeof criterion === 'number') return v => Number(v) === criterion;
    const s = String(criterion).trim();
    const m = s.match(/^(>=|<=|<>|>|<|=)?(.*)$/);
    const op  = m[1] || '=';
    const raw = m[2];
    const num = Number(raw);
    const val = isNaN(num) ? raw : num;
    switch (op) {
      case '>':  return v => Number(v) >  Number(val);
      case '<':  return v => Number(v) <  Number(val);
      case '>=': return v => Number(v) >= Number(val);
      case '<=': return v => Number(v) <= Number(val);
      case '<>': return v => String(v) !== String(val);
      default:   return v => String(v) === String(val) || Number(v) === Number(val);
    }
  }

  function formatCellDisplay(val, numFmt) {
    if (val === '' || val === undefined || val === null) return '';
    const s = String(val);
    const n = Number(val);
    switch (numFmt) {
      case 'number':
        return isNaN(n) ? s : n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      case 'currency':
        return isNaN(n) ? s : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
      case 'percent':
        return isNaN(n) ? s : (n * 100).toFixed(2) + '%';
      case 'date': {
        const d = new Date(val);
        return isNaN(d) ? s : d.toLocaleDateString('de-DE');
      }
      case 'time': {
        const d = new Date(val);
        return isNaN(d) ? s : d.toLocaleTimeString('de-DE');
      }
      default: return s;
    }
  }

  // ── FormulaParser ─────────────────────────────────────────────────────────
  class FormulaParser {
    constructor(src) {
      // Tokenize preserving string literals (don't uppercase yet)
      const re = />=|<=|<>|"[^"]*"|[A-Za-z]+\d+:[A-Za-z]+\d+|[A-Za-z]+\d+|[A-Za-z]+|\d+(?:\.\d+)?|[+\-*\/^(),=<>&]/g;
      this.tokens = src.match(re) || [];
      this.i = 0;
    }
    peek()  { return this.tokens[this.i]; }
    next()  { return this.tokens[this.i++]; }
    parse() {
      if (this.tokens.length === 0) return '';
      const v = this.comparison();
      if (this.i !== this.tokens.length) throw new Error('trailing');
      return v;
    }

    comparison() {
      let v = this.additive();
      const t = this.peek();
      if (t === '>' || t === '<' || t === '>=' || t === '<=' || t === '<>' || t === '=') {
        this.next();
        const r = this.additive();
        const nv = typeof v === 'string' ? v : Number(v);
        const nr = typeof r === 'string' ? r : Number(r);
        switch (t) {
          case '>':  return nv >  nr ? 1 : 0;
          case '<':  return nv <  nr ? 1 : 0;
          case '>=': return nv >= nr ? 1 : 0;
          case '<=': return nv <= nr ? 1 : 0;
          case '<>': return String(v) !== String(r) ? 1 : 0;
          case '=':  return String(v) === String(r) || Number(v) === Number(r) ? 1 : 0;
        }
      }
      return v;
    }

    additive() {
      let v = this.term();
      while (this.peek() === '+' || this.peek() === '-' || this.peek() === '&') {
        const op = this.next();
        const r  = this.term();
        if (op === '+') v = (typeof v === 'string' || typeof r === 'string') ? String(v) + String(r) : Number(v) + Number(r);
        else if (op === '-') v = Number(v) - Number(r);
        else v = String(v) + String(r); // &
      }
      return v;
    }

    term() {
      let v = this.power();
      while (this.peek() === '*' || this.peek() === '/') {
        const op = this.next(); const r = this.power();
        v = op === '*' ? Number(v) * Number(r) : Number(v) / Number(r);
      }
      return v;
    }

    power() {
      const base = this.unary();
      if (this.peek() === '^') { this.next(); return Math.pow(Number(base), Number(this.power())); }
      return base;
    }

    unary() {
      if (this.peek() === '-') { this.next(); return -Number(this.unary()); }
      if (this.peek() === '+') { this.next(); return this.unary(); }
      return this.primary();
    }

    primary() {
      const t = this.next();
      if (t === undefined) throw new Error('eof');

      // Parenthesized expression
      if (t === '(') {
        const v = this.comparison();
        if (this.next() !== ')') throw new Error('paren');
        return v;
      }

      // String literal
      if (t.startsWith('"')) return t.slice(1, -1);

      // Number literal
      if (/^\d/.test(t)) return Number(t);

      const tU = t.toUpperCase();

      // Range outside function (error)
      if (/^[A-Z]+\d+:[A-Z]+\d+$/.test(tU)) throw new Error('bare range');

      // Cell reference
      if (/^[A-Z]+\d+$/.test(tU)) return getCellValue(tU);

      // Zero-arg functions
      if (tU === 'TODAY' && this.peek() === '(') {
        this.next(); if (this.next() !== ')') throw new Error('TODAY');
        return new Date().toISOString().split('T')[0];
      }
      if (tU === 'NOW' && this.peek() === '(') {
        this.next(); if (this.next() !== ')') throw new Error('NOW');
        return new Date().toLocaleString('de-DE');
      }

      // IFERROR — lazy eval first arg
      if (tU === 'IFERROR' && this.peek() === '(') {
        this.next();
        let v;
        try { v = this.comparison(); } catch { v = '#ERR'; }
        if (this.next() !== ',') throw new Error('IFERROR ,');
        const fb = this.comparison();
        if (this.next() !== ')') throw new Error('IFERROR )');
        return (typeof v === 'string' && v.startsWith('#')) ? fb : v;
      }

      // VLOOKUP — range arg stays as string
      if (tU === 'VLOOKUP' && this.peek() === '(') {
        return this.callVLOOKUP();
      }

      // COUNTIF / SUMIF — range arg stays as string
      if ((tU === 'COUNTIF' || tU === 'SUMIF') && this.peek() === '(') {
        return this.callCOUNTIF_SUMIF(tU);
      }

      // Generic function
      if (/^[A-Z]+$/.test(tU) && this.peek() === '(') {
        return this.call(tU);
      }

      throw new Error('unknown token: ' + t);
    }

    // Collect args (handles nested parens/commas correctly)
    collectArg() {
      let depth = 0;
      let result = '';
      while (this.i < this.tokens.length) {
        const t = this.tokens[this.i];
        if ((t === ')' || t === ',') && depth === 0) break;
        if (t === '(') depth++;
        if (t === ')') depth--;
        result += t;
        this.i++;
      }
      return result;
    }

    callVLOOKUP() {
      this.next(); // '('
      const lookupVal = this.comparison();
      if (this.next() !== ',') throw new Error('VLOOKUP ,');
      const rangeTok = this.next().toUpperCase();
      if (!/^[A-Z]+\d+:[A-Z]+\d+$/.test(rangeTok)) throw new Error('VLOOKUP range');
      if (this.next() !== ',') throw new Error('VLOOKUP ,');
      const colIdx = Math.floor(Number(this.comparison()));
      let exactMatch = true;
      if (this.peek() === ',') {
        this.next();
        const ev = this.comparison();
        exactMatch = ev === 1 || String(ev).toUpperCase() === 'TRUE' || ev === 'true';
      }
      if (this.next() !== ')') throw new Error('VLOOKUP )');
      const { r1, c1, r2, c2 } = rangeRC(rangeTok);
      const lookupStr = String(lookupVal);
      const lookupNum = Number(lookupVal);
      for (let r = r1; r <= r2; r++) {
        const cv = getCellValue(cellRef(r, c1));
        const matches = exactMatch
          ? (String(cv) === lookupStr || (!isNaN(lookupNum) && Number(cv) === lookupNum))
          : Number(cv) <= lookupNum;
        if (matches) {
          const tc = c1 + colIdx - 1;
          if (tc > c2) throw new Error('VLOOKUP col_idx');
          return getCellValue(cellRef(r, tc));
        }
      }
      return '#N/A';
    }

    callCOUNTIF_SUMIF(name) {
      this.next(); // '('
      const rangeTok = this.next().toUpperCase();
      if (!/^[A-Z]+\d+:[A-Z]+\d+$/.test(rangeTok)) throw new Error(name + ' range');
      if (this.next() !== ',') throw new Error(name + ' ,');
      const criterion = this.comparison(); // might be string or number
      let sumRangeTok = null;
      if (name === 'SUMIF' && this.peek() === ',') {
        this.next();
        sumRangeTok = this.next().toUpperCase();
      }
      if (this.next() !== ')') throw new Error(name + ' )');

      const { r1, c1, r2, c2 } = rangeRC(rangeTok);
      const test = parseCriterion(criterion);
      let result = 0;
      let srIdx = 0;
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          const v = getCellValue(cellRef(r, c));
          if (test(v)) {
            if (name === 'COUNTIF') {
              result++;
            } else { // SUMIF
              if (sumRangeTok) {
                const { r1: sr1, c1: sc1 } = rangeRC(sumRangeTok);
                const totalCols = c2 - c1 + 1;
                const dr = Math.floor(srIdx / totalCols);
                const dc = srIdx % totalCols;
                result += getCellNum(cellRef(sr1 + dr, sc1 + dc));
              } else {
                result += Number(v) || 0;
              }
            }
          }
          srIdx++;
        }
      }
      return result;
    }

    call(name) {
      this.next(); // '('
      const vals = [];
      if (this.peek() !== ')') {
        do {
          const t = this.peek();
          if (t && /^[A-Za-z]+\d+:[A-Za-z]+\d+$/i.test(t)) {
            this.next();
            rangeVals(t.split(':')[0], t.split(':')[1]).forEach(x => vals.push(x));
          } else {
            vals.push(this.comparison());
          }
        } while (this.peek() === ',' && this.next());
      }
      if (this.next() !== ')') throw new Error('call )');

      const nums  = vals.map(Number).filter(n => !isNaN(n));
      const allNums = vals.map(Number);

      switch (name) {
        // Aggregates
        case 'SUM':     return nums.reduce((a, b) => a + b, 0);
        case 'AVERAGE': case 'AVG':
          return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
        case 'COUNT':   return nums.length;
        case 'COUNTA':  return vals.filter(v => v !== '' && v !== undefined).length;
        case 'MAX':     return nums.length ? Math.max(...nums) : 0;
        case 'MIN':     return nums.length ? Math.min(...nums) : 0;

        // Logic
        case 'IF':
          if (vals.length < 2) throw new Error('IF args');
          return vals[0] ? vals[1] : (vals.length > 2 ? vals[2] : '');
        case 'AND':  return vals.every(v => !!v && v !== 0 && v !== '') ? 1 : 0;
        case 'OR':   return vals.some(v => !!v && v !== 0 && v !== '')  ? 1 : 0;
        case 'NOT':  return (!vals[0] || vals[0] === 0 || vals[0] === '') ? 1 : 0;

        // Math
        case 'ROUND':   return Number((Number(vals[0])).toFixed(Number(vals[1]) || 0));
        case 'ABS':     return Math.abs(Number(vals[0]));
        case 'SQRT':    return Math.sqrt(Number(vals[0]));
        case 'MOD':     return Number(vals[0]) % Number(vals[1]);
        case 'INT':     return Math.trunc(Number(vals[0]));
        case 'CEILING': return Math.ceil(Number(vals[0]));
        case 'FLOOR':   return Math.floor(Number(vals[0]));
        case 'POWER':   return Math.pow(Number(vals[0]), Number(vals[1]));
        case 'PI':      return Math.PI;
        case 'EXP':     return Math.exp(Number(vals[0]));
        case 'LN':      return Math.log(Number(vals[0]));
        case 'LOG':     return Math.log10(Number(vals[0]));
        case 'LOG10':   return Math.log10(Number(vals[0]));
        case 'SIN':     return Math.sin(Number(vals[0]));
        case 'COS':     return Math.cos(Number(vals[0]));
        case 'TAN':     return Math.tan(Number(vals[0]));
        case 'RAND':    return Math.random();
        case 'RANDBETWEEN': return Math.floor(Math.random() * (Number(vals[1]) - Number(vals[0]) + 1)) + Number(vals[0]);

        // String
        case 'CONCAT':  return vals.map(String).join('');
        case 'LEFT':    return String(vals[0]).slice(0, Number(vals[1]) || 1);
        case 'RIGHT': { const s = String(vals[0]); const n = Number(vals[1]) || 1; return s.slice(Math.max(0, s.length - n)); }
        case 'MID':     return String(vals[0]).slice(Number(vals[1]) - 1, Number(vals[1]) - 1 + Number(vals[2]));
        case 'LEN':     return String(vals[0]).length;
        case 'UPPER':   return String(vals[0]).toUpperCase();
        case 'LOWER':   return String(vals[0]).toLowerCase();
        case 'TRIM':    return String(vals[0]).trim();
        case 'SUBSTITUTE': return String(vals[0]).split(String(vals[1])).join(String(vals[2]));
        case 'REPT':    return String(vals[0]).repeat(Number(vals[1]) || 0);
        case 'TEXT':    return formatCellDisplay(vals[0], vals[1]);

        // Lookup / info
        case 'ISNUMBER': return typeof vals[0] === 'number' || (!isNaN(Number(vals[0])) && vals[0] !== '') ? 1 : 0;
        case 'ISTEXT':   return typeof vals[0] === 'string' && isNaN(Number(vals[0])) ? 1 : 0;
        case 'ISBLANK':  return vals[0] === '' || vals[0] === undefined ? 1 : 0;

        default: throw new Error('unknown fn: ' + name);
      }
    }
  }

  function evalFormula(expr) {
    if (typeof expr !== 'string') return expr;
    if (!expr.startsWith('=')) {
      if (expr !== '' && !isNaN(expr)) return Number(expr);
      return expr;
    }
    try {
      const p = new FormulaParser(expr.slice(1));
      const v = p.parse();
      if (v === null || v === undefined) return '';
      if (typeof v === 'string') return v;
      if (!isFinite(v)) return '#ERR';
      return parseFloat(v.toFixed(10));
    } catch { return '#ERR'; }
  }

  // ── Dirty rendering ───────────────────────────────────────────────────────
  let rafPending = false;
  function scheduleRender() {
    if (!rafPending) { rafPending = true; requestAnimationFrame(() => { flushDirty(); rafPending = false; }); }
  }

  function flushDirty() {
    for (const k of dirty) {
      const cell = cells[k];
      const [r, c] = refToRC(k);
      const td = getCellEl(r, c);
      if (!td) continue;
      const fmt     = cell?.fmt || {};
      const rawVal  = cell?.val;
      const display = rawVal !== undefined ? formatCellDisplay(rawVal, fmt.numFmt) : '';
      td.textContent = display;
      td.classList.toggle('cell-error',   display === '#ERR' || display === '#N/A');
      td.classList.toggle('cell-formula', !!(cell?.raw?.startsWith('=')));
      // Format styles
      td.style.fontWeight    = fmt.bold    ? 'bold'   : '';
      td.style.fontStyle     = fmt.italic  ? 'italic' : '';
      td.style.textAlign     = fmt.align   || '';
      td.style.background    = fmt.bg      || '';
      td.style.color         = fmt.color   || '';
    }
    dirty.clear();
  }

  function setCellRaw(r, c, raw) {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
    const k = key(r, c);
    if (raw === '' || raw === undefined) {
      if (cells[k]) {
        const fmt = cells[k].fmt;
        if (fmt && Object.keys(fmt).length > 0) {
          cells[k] = { raw: '', val: '', fmt };
        } else {
          delete cells[k];
        }
      }
    } else {
      const existing = cells[k];
      cells[k] = { raw, val: evalFormula(raw), fmt: existing?.fmt || {} };
    }
    dirty.add(k);
    markDirty();
    scheduleRender();
  }

  function applyFormat(r, c, fmtPatch) {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
    const k = key(r, c);
    if (!cells[k]) cells[k] = { raw: '', val: '', fmt: {} };
    cells[k].fmt = { ...cells[k].fmt, ...fmtPatch };
    dirty.add(k);
    markDirty();
    scheduleRender();
  }

  function markDirty() {
    isDirty = true;
    dirtyEl.textContent = '● Ungespeichert';
  }

  // ── Selection ─────────────────────────────────────────────────────────────
  function selectCell(r, c, keepRange = false) {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
    const prev = getCellEl(selected.r, selected.c);
    prev?.classList.remove('selected');
    selected = { r, c };
    if (!keepRange) {
      clearRangeHighlight();
      selRange = null;
    }
    const td = getCellEl(r, c);
    if (td) { td.classList.add('selected'); td.focus(); }
    const k = key(r, c);
    refBox.textContent = k;
    formulaBar.value = cells[k]?.raw || '';
    updateStatus();
  }

  function clearRangeHighlight() {
    table.querySelectorAll('td.in-range').forEach(td => td.classList.remove('in-range'));
  }

  function highlightRange(r1, c1, r2, c2) {
    clearRangeHighlight();
    for (let r = r1; r <= r2; r++)
      for (let c = c1; c <= c2; c++)
        getCellEl(r, c)?.classList.add('in-range');
  }

  function updateStatus() {
    const k = key(selected.r, selected.c);
    const val = cells[k]?.val;
    statusEl.textContent = val !== undefined && val !== '' ? String(val) : 'Bereit';
  }

  function getSelR1C1() {
    if (selRange) return { r1: Math.min(selected.r, selRange.r2), c1: Math.min(selected.c, selRange.c2), r2: Math.max(selected.r, selRange.r2), c2: Math.max(selected.c, selRange.c2) };
    return { r1: selected.r, c1: selected.c, r2: selected.r, c2: selected.c };
  }

  // ── Multi-select via mouse drag ───────────────────────────────────────────
  let mouseDown = false;
  table.addEventListener('mousedown', e => {
    const td = e.target.closest('td');
    if (!td) return;
    mouseDown = true;
    selectCell(Number(td.dataset.r), Number(td.dataset.c));
  });
  table.addEventListener('mousemove', e => {
    if (!mouseDown) return;
    const td = e.target.closest('td');
    if (!td) return;
    const r2 = Number(td.dataset.r), c2 = Number(td.dataset.c);
    selRange = { r2, c2 };
    highlightRange(Math.min(selected.r, r2), Math.min(selected.c, c2), Math.max(selected.r, r2), Math.max(selected.c, c2));
  });
  document.addEventListener('mouseup', () => { mouseDown = false; });

  // ── Keyboard navigation ───────────────────────────────────────────────────
  table.addEventListener('keydown', e => {
    const { r, c } = selected;
    if (e.key === 'ArrowRight' && !e.shiftKey) { e.preventDefault(); selectCell(r, c + 1); }
    else if (e.key === 'ArrowLeft'  && !e.shiftKey) { e.preventDefault(); selectCell(r, c - 1); }
    else if ((e.key === 'ArrowDown' || e.key === 'Enter') && !e.shiftKey) { e.preventDefault(); selectCell(r + 1, c); }
    else if (e.key === 'ArrowUp'   && !e.shiftKey) { e.preventDefault(); selectCell(r - 1, c); }
    else if (e.key === 'Tab')  { e.preventDefault(); selectCell(r, c + (e.shiftKey ? -1 : 1)); }
    else if (e.key === 'F2')   { e.preventDefault(); formulaBar.focus(); formulaBar.setSelectionRange(formulaBar.value.length, formulaBar.value.length); }
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (e.target.tagName === 'TD') {
        const { r1, c1, r2, c2 } = getSelR1C1();
        for (let rr = r1; rr <= r2; rr++) for (let cc = c1; cc <= c2; cc++) setCellRaw(rr, cc, '');
        formulaBar.value = '';
      }
    }
    else if (e.ctrlKey || e.metaKey) {
      if (e.key === 'c') { e.preventDefault(); copyRange(false); }
      else if (e.key === 'x') { e.preventDefault(); copyRange(true); }
      else if (e.key === 'v') { e.preventDefault(); pasteRange(); }
      else if (e.key === 'f') { e.preventDefault(); showFindBar(false); }
      else if (e.key === 'h') { e.preventDefault(); showFindBar(true); }
      else if (e.key === 'End' && e.shiftKey) {
        e.preventDefault();
        let maxR = 0, maxC = 0;
        for (const k of Object.keys(cells)) { const [rr, cc] = refToRC(k); if (rr > maxR) maxR = rr; if (cc > maxC) maxC = cc; }
        selectCell(maxR, maxC);
      }
      else if (e.key === 'b') { e.preventDefault(); toggleFmt('bold'); }
      else if (e.key === 'i') { e.preventDefault(); toggleFmt('italic'); }
    }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      formulaBar.value = e.key;
      formulaBar.focus();
    }
  });

  // ── Formula bar ───────────────────────────────────────────────────────────
  formulaBar.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.ctrlKey) {
      e.preventDefault();
      commitFormula();
    } else if (e.key === 'Enter') {
      commitFormula();
      selectCell(selected.r + 1, selected.c);
    } else if (e.key === 'Escape') {
      formulaBar.value = cells[key(selected.r, selected.c)]?.raw || '';
      getCellEl(selected.r, selected.c)?.focus();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commitFormula();
      selectCell(selected.r, selected.c + (e.shiftKey ? -1 : 1));
    }
  });

  function commitFormula() {
    setCellRaw(selected.r, selected.c, formulaBar.value);
    getCellEl(selected.r, selected.c)?.focus();
  }

  // ── Formatting ────────────────────────────────────────────────────────────
  function toggleFmt(prop) {
    const { r1, c1, r2, c2 } = getSelR1C1();
    const k0 = key(r1, c1);
    const current = cells[k0]?.fmt?.[prop];
    const val = prop === 'bold' || prop === 'italic' ? !current : undefined;
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) applyFormat(r, c, { [prop]: val });
  }

  container.querySelector('#calc-bold').addEventListener('click', () => toggleFmt('bold'));
  container.querySelector('#calc-italic').addEventListener('click', () => toggleFmt('italic'));

  container.querySelector('#calc-align-left').addEventListener('click', () => { const { r1,c1,r2,c2 } = getSelR1C1(); for (let r=r1;r<=r2;r++) for (let c=c1;c<=c2;c++) applyFormat(r,c,{align:'left'}); });
  container.querySelector('#calc-align-center').addEventListener('click', () => { const { r1,c1,r2,c2 } = getSelR1C1(); for (let r=r1;r<=r2;r++) for (let c=c1;c<=c2;c++) applyFormat(r,c,{align:'center'}); });
  container.querySelector('#calc-align-right').addEventListener('click', () => { const { r1,c1,r2,c2 } = getSelR1C1(); for (let r=r1;r<=r2;r++) for (let c=c1;c<=c2;c++) applyFormat(r,c,{align:'right'}); });

  container.querySelector('#calc-numfmt').addEventListener('change', e => {
    const { r1,c1,r2,c2 } = getSelR1C1();
    for (let r=r1;r<=r2;r++) for (let c=c1;c<=c2;c++) applyFormat(r,c,{numFmt:e.target.value});
  });

  container.querySelector('#calc-bg-color').addEventListener('input', e => {
    const { r1,c1,r2,c2 } = getSelR1C1();
    for (let r=r1;r<=r2;r++) for (let c=c1;c<=c2;c++) applyFormat(r,c,{bg:e.target.value});
  });
  container.querySelector('#calc-text-color').addEventListener('input', e => {
    const { r1,c1,r2,c2 } = getSelR1C1();
    for (let r=r1;r<=r2;r++) for (let c=c1;c<=c2;c++) applyFormat(r,c,{color:e.target.value});
  });

  // ── Copy / Cut / Paste ────────────────────────────────────────────────────
  function copyRange(isCut) {
    const { r1, c1, r2, c2 } = getSelR1C1();
    const data = {};
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
      const k = key(r, c);
      if (cells[k]) data[`${r - r1},${c - c1}`] = { ...cells[k], fmt: { ...(cells[k].fmt || {}) } };
    }
    clipboard = { data, rows: r2 - r1 + 1, cols: c2 - c1 + 1, isCut };
    if (isCut) { for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) setCellRaw(r, c, ''); }
    showNotify(isCut ? 'Ausgeschnitten' : 'Kopiert', 'info');
  }

  function pasteRange() {
    if (!clipboard) return;
    for (const [offset, cell] of Object.entries(clipboard.data)) {
      const [dr, dc] = offset.split(',').map(Number);
      const r = selected.r + dr, c = selected.c + dc;
      if (r < ROWS && c < COLS) {
        setCellRaw(r, c, cell.raw);
        if (cell.fmt && Object.keys(cell.fmt).length) applyFormat(r, c, cell.fmt);
      }
    }
  }

  // ── Sort ──────────────────────────────────────────────────────────────────
  function showSortDialog() {
    const opts = Array.from({ length: COLS }, (_, i) => `<option value="${i}">${colToLetter(i)}</option>`).join('');
    showModal(`
      <h3>Sortieren</h3>
      <div class="form-group" style="margin-bottom:12px">
        <label>Spalte:&nbsp;</label>
        <select id="sort-col-sel">${opts}</select>
      </div>
      <div class="form-group" style="margin-bottom:16px">
        <label>Reihenfolge:&nbsp;</label>
        <select id="sort-dir-sel">
          <option value="asc">Aufsteigend ↑</option>
          <option value="desc">Absteigend ↓</option>
        </select>
      </div>
      <div class="modal-actions">
        <button class="btn btn-primary" id="sort-ok-btn">Sortieren</button>
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
      </div>
    `, null);
    document.getElementById('sort-ok-btn')?.addEventListener('click', () => {
      sortByColumn(Number(document.getElementById('sort-col-sel').value), document.getElementById('sort-dir-sel').value);
      document.querySelector('.modal-overlay')?.remove();
    });
  }

  function sortByColumn(col, dir) {
    let maxRow = 0;
    for (const k of Object.keys(cells)) { const [r] = refToRC(k); if (r > maxRow) maxRow = r; }
    if (maxRow === 0 && !Object.keys(cells).length) return;
    const rows = [];
    for (let r = 0; r <= maxRow; r++) {
      const row = {};
      for (let c = 0; c < COLS; c++) { const k = key(r, c); if (cells[k]) row[c] = { ...cells[k] }; }
      rows.push(row);
    }
    rows.sort((a, b) => {
      const va = a[col]?.val ?? '', vb = b[col]?.val ?? '';
      const na = Number(va), nb = Number(vb);
      let cmp = (!isNaN(na) && !isNaN(nb)) ? na - nb : String(va).localeCompare(String(vb));
      return dir === 'desc' ? -cmp : cmp;
    });
    // Clear and write back
    for (let r = 0; r <= maxRow; r++) for (let c = 0; c < COLS; c++) { const k = key(r, c); delete cells[k]; dirty.add(k); }
    for (let r = 0; r < rows.length; r++) for (const [c, cell] of Object.entries(rows[r])) { const k = key(r, Number(c)); cells[k] = cell; dirty.add(k); }
    scheduleRender();
    markDirty();
    showNotify('Sortiert', 'success');
  }

  // ── Find & Replace ────────────────────────────────────────────────────────
  function showFindBar(withReplace) {
    if (findBar) {
      if (!withReplace) { findBar.remove(); findBar = null; return; }
      findBar.remove(); findBar = null;
    }
    findBar = document.createElement('div');
    findBar.className = 'find-bar';
    findBar.style.cssText = 'display:flex;align-items:center;gap:6px;padding:4px 8px;background:var(--surface-2,#f0f0f0);border-bottom:1px solid var(--border,#ddd);flex-wrap:wrap';
    findBar.innerHTML = `
      <input type="text" id="find-q" placeholder="Suchen…" style="flex:1;min-width:120px;padding:3px 6px;border:1px solid var(--border,#ccc);border-radius:4px">
      ${withReplace ? `<input type="text" id="replace-q" placeholder="Ersetzen durch…" style="flex:1;min-width:120px;padding:3px 6px;border:1px solid var(--border,#ccc);border-radius:4px">` : ''}
      <button class="btn btn-ghost btn-sm" id="find-prev-btn">◀</button>
      <button class="btn btn-ghost btn-sm" id="find-next-btn">▶</button>
      <span id="find-count" style="font-size:12px;color:var(--text-muted,#666)"></span>
      ${withReplace ? `<button class="btn btn-ghost btn-sm" id="rep-one-btn">Ersetzen</button><button class="btn btn-ghost btn-sm" id="rep-all-btn">Alle</button>` : ''}
      <button class="btn-icon" id="find-close-btn" style="margin-left:4px">✕</button>
    `;
    container.querySelector('.calc-scroll').insertAdjacentElement('beforebegin', findBar);

    let results = [], idx = 0;

    function doSearch() {
      const q = findBar.querySelector('#find-q').value.toLowerCase();
      results = [];
      if (!q) { findBar.querySelector('#find-count').textContent = ''; return; }
      for (const [k, cell] of Object.entries(cells)) {
        if (String(cell.raw).toLowerCase().includes(q) || String(cell.val).toLowerCase().includes(q)) results.push(k);
      }
      findBar.querySelector('#find-count').textContent = results.length ? `${idx + 1}/${results.length}` : 'Keine Treffer';
    }

    function goTo(i) {
      if (!results.length) return;
      idx = ((i % results.length) + results.length) % results.length;
      const [r, c] = refToRC(results[idx]);
      selectCell(r, c);
      findBar.querySelector('#find-count').textContent = `${idx + 1}/${results.length}`;
    }

    findBar.querySelector('#find-q').addEventListener('input', () => { doSearch(); if (results.length) goTo(0); });
    findBar.querySelector('#find-prev-btn').addEventListener('click', () => goTo(idx - 1));
    findBar.querySelector('#find-next-btn').addEventListener('click', () => goTo(idx + 1));
    findBar.querySelector('#find-close-btn').addEventListener('click', () => { findBar.remove(); findBar = null; });

    if (withReplace) {
      findBar.querySelector('#rep-one-btn').addEventListener('click', () => {
        if (!results.length) return;
        const k = results[idx];
        const [r, c] = refToRC(k);
        const rq = findBar.querySelector('#replace-q').value;
        const fq = findBar.querySelector('#find-q').value;
        const newRaw = String(cells[k]?.raw || '').replaceAll(fq, rq);
        setCellRaw(r, c, newRaw);
        doSearch(); goTo(idx);
      });
      findBar.querySelector('#rep-all-btn').addEventListener('click', () => {
        const fq = findBar.querySelector('#find-q').value;
        const rq = findBar.querySelector('#replace-q').value;
        if (!fq) return;
        let count = 0;
        for (const [k, cell] of Object.entries(cells)) {
          if (String(cell.raw).toLowerCase().includes(fq.toLowerCase())) {
            const [r, c] = refToRC(k);
            const newRaw = String(cell.raw).replaceAll(fq, rq);
            setCellRaw(r, c, newRaw);
            count++;
          }
        }
        showNotify(`${count} Ersetzung(en)`, 'success');
        doSearch();
      });
    }

    findBar.querySelector('#find-q').focus();
  }

  // ── CSV Import ────────────────────────────────────────────────────────────
  container.querySelector('#calc-import-csv').addEventListener('click', () => container.querySelector('#calc-csv-file').click());
  container.querySelector('#calc-csv-file').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const lines = ev.target.result.split(/\r?\n/);
      lines.forEach((line, r) => {
        if (!line.trim()) return;
        parseCSVLine(line).forEach((val, c) => {
          if (c < COLS && r < ROWS) setCellRaw(r, c, val);
        });
      });
      showNotify('CSV importiert', 'success');
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  function parseCSVLine(line) {
    const result = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (line[i] === ',' && !inQ) {
        result.push(cur); cur = '';
      } else {
        cur += line[i];
      }
    }
    result.push(cur);
    return result;
  }

  // ── CSV Export ────────────────────────────────────────────────────────────
  container.querySelector('#calc-export').addEventListener('click', () => {
    const rows = [];
    for (let r = 0; r < ROWS; r++) {
      const row = [];
      for (let c = 0; c < COLS; c++) {
        const v = cells[key(r, c)]?.val ?? '';
        row.push(typeof v === 'string' && (v.includes(',') || v.includes('"')) ? `"${v.replace(/"/g, '""')}"` : v);
      }
      while (row.length && row[row.length - 1] === '') row.pop();
      if (row.length) rows.push(row.join(','));
    }
    downloadFile(rows.join('\n'), (titleEl.textContent.trim() || 'Tabelle') + '.csv', 'text/csv');
  });

  // ── Sheet Tabs ────────────────────────────────────────────────────────────
  function renderSheetTabs() {
    sheetTabsEl.innerHTML = '';
    sheets.forEach((sh, idx) => {
      const btn = document.createElement('button');
      btn.className = 'sheet-tab' + (idx === currentSheet ? ' active' : '');
      btn.textContent = sh.name;
      btn.title = 'Doppelklick: umbenennen | Rechtsklick: löschen';
      btn.addEventListener('click', () => switchToSheet(idx));
      btn.addEventListener('dblclick', e => { e.preventDefault(); renameSheet(idx, btn); });
      btn.addEventListener('contextmenu', e => { e.preventDefault(); if (sheets.length > 1) deleteSheet(idx); });
      sheetTabsEl.appendChild(btn);
    });
    const addBtn = document.createElement('button');
    addBtn.className = 'sheet-tab sheet-add-btn';
    addBtn.textContent = '+';
    addBtn.title = 'Neues Sheet';
    addBtn.addEventListener('click', addSheet);
    sheetTabsEl.appendChild(addBtn);
  }

  function switchToSheet(idx) {
    // Save current cellEls state implicitly (cells object updated in place)
    currentSheet = idx;
    cells    = sheets[currentSheet].cells;
    colWidths = sheets[currentSheet].colWidths;
    renderSheetTabs();
    // Re-render all cells for new sheet
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const td = getCellEl(r, c);
      if (!td) continue;
      const k = key(r, c);
      const cell = cells[k];
      td.textContent = cell ? formatCellDisplay(cell.val, cell.fmt?.numFmt) : '';
      td.className = '';
      if (cell?.fmt) {
        td.style.fontWeight = cell.fmt.bold ? 'bold' : '';
        td.style.fontStyle  = cell.fmt.italic ? 'italic' : '';
        td.style.textAlign  = cell.fmt.align || '';
        td.style.background = cell.fmt.bg || '';
        td.style.color      = cell.fmt.color || '';
      } else {
        td.style.cssText = '';
      }
      if (cell?.raw?.startsWith('=')) td.classList.add('cell-formula');
      if (cell?.val === '#ERR' || cell?.val === '#N/A') td.classList.add('cell-error');
    }
    selectCell(0, 0);
  }

  function addSheet() {
    const n = sheets.length + 1;
    sheets.push({ name: `Tabelle${n}`, cells: {}, colWidths: {} });
    switchToSheet(sheets.length - 1);
  }

  function renameSheet(idx, btn) {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = sheets[idx].name;
    inp.style.cssText = 'width:80px;font-size:12px;border:1px solid var(--accent,#4a9eff);border-radius:2px;padding:1px 4px';
    btn.replaceWith(inp);
    inp.focus(); inp.select();
    const done = () => {
      const name = inp.value.trim() || sheets[idx].name;
      sheets[idx].name = name;
      renderSheetTabs();
      markDirty();
    };
    inp.addEventListener('blur', done);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = sheets[idx].name; inp.blur(); } });
  }

  function deleteSheet(idx) {
    if (!confirm(`Sheet "${sheets[idx].name}" löschen?`)) return;
    sheets.splice(idx, 1);
    if (currentSheet >= sheets.length) currentSheet = sheets.length - 1;
    cells    = sheets[currentSheet].cells;
    colWidths = sheets[currentSheet].colWidths;
    switchToSheet(currentSheet);
    markDirty();
  }

  // ── Save / Load ───────────────────────────────────────────────────────────
  function saveDoc() {
    const title = titleEl.textContent.trim() || 'Tabelle1';
    if (!docId) docId = JarvisDB.genId();
    JarvisDB.saveDoc('calc', docId, { title, sheets, currentSheet });
    isDirty = false;
    dirtyEl.textContent = '';
    showNotify('Gespeichert: ' + title, 'success');
  }

  function loadDocById(id) {
    const d = JarvisDB.loadDoc('calc', id);
    if (!d) return;
    docId = id;
    titleEl.textContent = d.title || 'Tabelle1';
    if (d.sheets && d.sheets.length) {
      sheets = d.sheets;
    } else if (d.cells) {
      // Legacy: single-sheet doc
      sheets = [{ name: d.title || 'Tabelle1', cells: d.cells, colWidths: {} }];
    }
    currentSheet = d.currentSheet || 0;
    if (currentSheet >= sheets.length) currentSheet = 0;
    // Ensure colWidths present
    sheets.forEach(sh => { if (!sh.colWidths) sh.colWidths = {}; });
    cells    = sheets[currentSheet].cells;
    colWidths = sheets[currentSheet].colWidths;
    renderSheetTabs();
    switchToSheet(currentSheet);
    isDirty = false;
    dirtyEl.textContent = '';
  }

  function newDoc() {
    if (isDirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
    docId = null;
    sheets = [
      { name: 'Tabelle1', cells: {}, colWidths: {} },
      { name: 'Tabelle2', cells: {}, colWidths: {} },
      { name: 'Tabelle3', cells: {}, colWidths: {} },
    ];
    currentSheet = 0;
    cells    = sheets[0].cells;
    colWidths = sheets[0].colWidths;
    titleEl.textContent = 'Tabelle1';
    isDirty = false;
    dirtyEl.textContent = '';
    renderSheetTabs();
    switchToSheet(0);
  }

  function openDocDialog() {
    const docs = JarvisDB.listDocs('calc');
    if (!docs.length) { showNotify('Keine gespeicherten Tabellen.', 'info'); return; }
    const rows = docs.map(d => `
      <div class="doc-row" data-id="${sanitize(d.id)}" tabindex="0" role="button">
        <span class="doc-row-title">${sanitize(d.title)}</span>
        <span class="doc-row-date">${formatDateTime(new Date(d.modified))}</span>
        <button class="btn btn-ghost btn-sm doc-delete" data-id="${sanitize(d.id)}" aria-label="Löschen">${icon('trash', 14)}</button>
      </div>`).join('');
    showModal(`<h3>Tabelle öffnen</h3><div class="doc-list">${rows}</div><div class="modal-actions"><button class="btn btn-ghost btn-cancel">Abbrechen</button></div>`, null);
    container.querySelectorAll('.doc-row').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('.doc-delete')) return;
        if (isDirty && !confirm('Verwerfen?')) return;
        loadDocById(row.dataset.id);
        row.closest('.modal-overlay')?.remove();
      });
    });
    container.querySelectorAll('.doc-delete').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Löschen?')) return;
        JarvisDB.deleteDoc('calc', btn.dataset.id);
        btn.closest('.doc-row').remove();
      });
    });
  }

  // ── Wiring ────────────────────────────────────────────────────────────────
  container.querySelector('.back-btn').addEventListener('click', () => { if (isDirty && !confirm('Verwerfen?')) return; goHome(); });
  container.querySelector('#calc-new').addEventListener('click', newDoc);
  container.querySelector('#calc-open').addEventListener('click', openDocDialog);
  container.querySelector('#calc-save').addEventListener('click', saveDoc);
  container.querySelector('#calc-sort').addEventListener('click', showSortDialog);
  container.querySelector('#calc-find-btn').addEventListener('click', () => showFindBar(false));
  container.querySelector('#calc-replace-btn').addEventListener('click', () => showFindBar(true));
  container.querySelector('#calc-insert-chart').addEventListener('click', () => showNotify('Diagramm-Funktion folgt in v2.1', 'info'));
  titleEl.addEventListener('input', () => markDirty());

  container.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveDoc(); }
  });

  // ── Init ──────────────────────────────────────────────────────────────────
  buildTable();
  renderSheetTabs();
  selectCell(0, 0);
}
