/* ===== JARVIS OFFICE v2 — CALENDAR (Google Calendar/Thunderbird-level) ===== */

function initCalendar(container) {
  let events     = JarvisDB.get('cal_events', []);
  let calendars  = JarvisDB.get('cal_calendars', []);
  let viewDate   = new Date();
  let view       = 'month'; // month | week | day | agenda
  let searchQuery = '';
  let reminderInterval = null;

  if (!calendars.length) {
    calendars = [
      { id: JarvisDB.genId(), name: 'Persönlich', color: '#7c3aed', visible: true },
      { id: JarvisDB.genId(), name: 'Arbeit',     color: '#0ea5e9', visible: true },
    ];
    JarvisDB.set('cal_calendars', calendars);
  }

  function persist() {
    JarvisDB.set('cal_events', events);
    JarvisDB.set('cal_calendars', calendars);
  }

  const DOW    = ['Mo','Di','Mi','Do','Fr','Sa','So'];
  const MONTHS = ['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];

  // ── Date helpers ──────────────────────────────────────────────────────────
  function isoDate(d)  { return d.toISOString().slice(0, 10); }
  function isToday(d)  { return isoDate(d) === isoDate(new Date()); }
  function dateFromIso(s) { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); }

  // ── Recurrence expansion ──────────────────────────────────────────────────
  function expandEvents(startDate, endDate) {
    const result = [];
    const start = typeof startDate === 'string' ? dateFromIso(startDate) : startDate;
    const end   = typeof endDate   === 'string' ? dateFromIso(endDate)   : endDate;

    events.forEach(ev => {
      const cal = calendars.find(c => c.id === ev.calendarId);
      if (cal && !cal.visible) return; // hidden calendar

      if (!ev.recurrence || ev.recurrence.type === 'none') {
        const d = dateFromIso(ev.date);
        if (d >= start && d <= end) result.push({ ...ev, _instance: ev.id });
        return;
      }

      const r = ev.recurrence;
      const originDate = dateFromIso(ev.date);
      let count = 0;
      let cur = new Date(originDate);

      while (cur <= end) {
        if (cur >= start && cur <= end) {
          result.push({ ...ev, date: isoDate(cur), _instance: ev.id + '_' + isoDate(cur) });
        }
        // advance
        if (r.type === 'daily')   cur.setDate(cur.getDate() + (r.interval || 1));
        else if (r.type === 'weekly')  cur.setDate(cur.getDate() + 7 * (r.interval || 1));
        else if (r.type === 'monthly') cur.setMonth(cur.getMonth() + (r.interval || 1));
        else if (r.type === 'yearly')  cur.setFullYear(cur.getFullYear() + (r.interval || 1));
        else break;

        count++;
        if (r.count && count >= r.count) break;
        if (r.endDate && isoDate(cur) > r.endDate) break;
        if (count > 1000) break; // safety
      }
    });
    return result;
  }

  function eventsOnDay(dateStr) {
    const d = dateFromIso(dateStr);
    return expandEvents(d, d).sort((a, b) => {
      if (a.allDay && !b.allDay) return -1;
      if (!a.allDay && b.allDay) return 1;
      return (a.time || '').localeCompare(b.time || '');
    });
  }

  // ── Visible events for a day ───────────────────────────────────────────────
  function eventColor(ev) {
    const cal = calendars.find(c => c.id === ev.calendarId);
    return cal?.color || ev.color || 'var(--accent)';
  }

  // ── DOM ───────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <div class="app-chrome cal-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück">${icon('arrowLeft', 18)}</button>
        <span class="app-title">Jarvis Calendar</span>
        <div class="titlebar-actions">
          <input type="search" id="cal-search" placeholder="Suchen…" style="width:160px" />
          <button class="btn btn-ghost btn-sm" id="cal-export-ics">${icon('download', 14)} .ics</button>
          <button class="btn btn-primary btn-sm" id="cal-new-event">${icon('plus', 15)} Termin</button>
        </div>
      </div>
      <div class="cal-layout">
        <div class="cal-sidebar">
          <div class="cal-mini-wrap">
            <div class="cal-mini-nav">
              <button class="btn-icon btn-xs" id="mini-prev">${icon('chevronLeft', 13)}</button>
              <span id="mini-title" class="cal-mini-title"></span>
              <button class="btn-icon btn-xs" id="mini-next">${icon('chevronRight', 13)}</button>
            </div>
            <div class="cal-mini-grid" id="cal-mini-grid"></div>
          </div>
          <div class="cal-sidebar-section">
            <div class="cal-sidebar-hdr">
              <span>Kalender</span>
              <button class="btn-icon btn-xs" id="cal-add-cal" title="Kalender hinzufügen">${icon('plus', 12)}</button>
            </div>
            <div id="cal-calendars-list"></div>
          </div>
        </div>
        <div class="cal-main">
          <div class="toolbar">
            <div class="toolbar-group">
              <button class="btn btn-ghost btn-sm" id="cal-prev">${icon('chevronLeft', 15)}</button>
              <button class="btn btn-ghost btn-sm" id="cal-today">Heute</button>
              <button class="btn btn-ghost btn-sm" id="cal-next">${icon('chevronRight', 15)}</button>
            </div>
            <div class="toolbar-sep"></div>
            <div class="toolbar-group" role="radiogroup" aria-label="Ansicht">
              <button class="btn btn-ghost btn-sm view-btn active" data-view="month">Monat</button>
              <button class="btn btn-ghost btn-sm view-btn" data-view="week">Woche</button>
              <button class="btn btn-ghost btn-sm view-btn" data-view="day">Tag</button>
              <button class="btn btn-ghost btn-sm view-btn" data-view="agenda">Agenda</button>
            </div>
          </div>
          <div class="cal-title-bar" id="cal-title-bar"></div>
          <div class="cal-body" id="cal-body" role="grid" aria-label="Kalender"></div>
        </div>
      </div>
      <div class="statusbar">
        <span id="cal-event-count">0 Termine</span>
      </div>
    </div>
  `;

  const titleBar = container.querySelector('#cal-title-bar');
  const body     = container.querySelector('#cal-body');
  const countEl  = container.querySelector('#cal-event-count');

  // ── Mini calendar ─────────────────────────────────────────────────────────
  let miniDate = new Date(viewDate);

  function renderMini() {
    const y = miniDate.getFullYear(), m = miniDate.getMonth();
    container.querySelector('#mini-title').textContent = `${MONTHS[m].slice(0,3)} ${y}`;
    const grid = container.querySelector('#cal-mini-grid');

    // Days-with-events set
    const startM = new Date(y, m, 1);
    const endM   = new Date(y, m+1, 0);
    const expanded = expandEvents(startM, endM);
    const daysWithEvents = new Set(expanded.map(e => e.date));

    let html = DOW.map(d => `<div class="mini-dow">${d.slice(0,1)}</div>`).join('');
    const first = new Date(y, m, 1);
    const dow = (first.getDay() + 6) % 7;
    for (let i = 0; i < dow; i++) html += '<div></div>';
    const days = new Date(y, m+1, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const date = new Date(y, m, d);
      const ds = isoDate(date);
      const todayCls = isToday(date) ? ' mini-today' : '';
      const activeCls = isoDate(date) === isoDate(viewDate) ? ' mini-active' : '';
      const dotHtml = daysWithEvents.has(ds) ? '<span class="mini-dot"></span>' : '';
      html += `<div class="mini-day${todayCls}${activeCls}" data-date="${ds}" tabindex="0">${d}${dotHtml}</div>`;
    }
    grid.innerHTML = html;
    grid.querySelectorAll('.mini-day').forEach(el => {
      el.addEventListener('click', () => {
        viewDate = dateFromIso(el.dataset.date);
        view = 'day';
        container.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.view === 'day'));
        render();
        renderMini();
      });
    });
  }

  container.querySelector('#mini-prev').addEventListener('click', () => { miniDate.setMonth(miniDate.getMonth() - 1); renderMini(); });
  container.querySelector('#mini-next').addEventListener('click', () => { miniDate.setMonth(miniDate.getMonth() + 1); renderMini(); });

  // ── Calendars sidebar ─────────────────────────────────────────────────────
  function renderCalendarsList() {
    const list = container.querySelector('#cal-calendars-list');
    list.innerHTML = '';
    calendars.forEach(cal => {
      const div = document.createElement('div');
      div.className = 'cal-cal-item';
      div.innerHTML = `
        <label class="cal-cal-label">
          <input type="checkbox" class="cal-vis-toggle" data-id="${cal.id}" ${cal.visible ? 'checked' : ''} />
          <span class="cal-cal-dot" style="background:${sanitize(cal.color)}"></span>
          <span>${sanitize(cal.name)}</span>
        </label>
        <button class="btn-icon btn-xs cal-cal-edit" data-id="${cal.id}" title="Bearbeiten">${icon('edit', 11)}</button>
        <button class="btn-icon btn-xs cal-cal-del" data-id="${cal.id}" title="Löschen">${icon('trash', 11)}</button>
      `;
      div.querySelector('.cal-vis-toggle').addEventListener('change', e => {
        cal.visible = e.target.checked;
        persist(); render();
      });
      div.querySelector('.cal-cal-edit').addEventListener('click', () => editCalendar(cal));
      div.querySelector('.cal-cal-del').addEventListener('click', () => deleteCalendar(cal));
      list.appendChild(div);
    });
  }

  container.querySelector('#cal-add-cal').addEventListener('click', () => {
    showModal(`<h3>Kalender hinzufügen</h3>
      <div class="form-group"><label>Name</label><input type="text" id="cc-name" placeholder="Mein Kalender" /></div>
      <div class="form-group"><label>Farbe</label><input type="color" id="cc-color" value="#7c3aed" /></div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-primary btn-ok">Erstellen</button>
      </div>`, (modal) => {
      const name = modal.querySelector('#cc-name').value.trim();
      if (!name) return;
      calendars.push({ id: JarvisDB.genId(), name, color: modal.querySelector('#cc-color').value, visible: true });
      persist(); renderCalendarsList();
    });
  });

  function editCalendar(cal) {
    showModal(`<h3>Kalender bearbeiten</h3>
      <div class="form-group"><label>Name</label><input type="text" id="cc-name" value="${sanitize(cal.name)}" /></div>
      <div class="form-group"><label>Farbe</label><input type="color" id="cc-color" value="${sanitize(cal.color)}" /></div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-primary btn-ok">Speichern</button>
      </div>`, (modal) => {
      cal.name  = modal.querySelector('#cc-name').value.trim() || cal.name;
      cal.color = modal.querySelector('#cc-color').value;
      persist(); renderCalendarsList(); render();
    });
  }

  function deleteCalendar(cal) {
    if (!confirm(`Kalender "${cal.name}" löschen? Termine bleiben erhalten.`)) return;
    calendars = calendars.filter(c => c.id !== cal.id);
    persist(); renderCalendarsList(); render();
  }

  // ── Event block HTML ──────────────────────────────────────────────────────
  function evBlock(e, style = '') {
    const color = eventColor(e);
    return `<div class="ev-block" data-id="${e._instance || e.id}" style="background:${color}22;border-left:3px solid ${color};${style}">
      <strong>${sanitize(e.title)}</strong>
      ${e.time ? `<small>${sanitize(e.time)}${e.endTime ? '–'+sanitize(e.endTime) : ''}</small>` : ''}
    </div>`;
  }

  // ── Render month ──────────────────────────────────────────────────────────
  function renderMonth() {
    const y = viewDate.getFullYear(), m = viewDate.getMonth();
    titleBar.textContent = `${MONTHS[m]} ${y}`;
    body.className = 'cal-body cal-month';

    const startM = new Date(y, m, 1);
    const endM   = new Date(y, m+1, 0);

    let html = '<div class="cal-grid">';
    DOW.forEach(d => { html += `<div class="cal-dow">${d}</div>`; });
    const first = new Date(y, m, 1);
    let dow = (first.getDay() + 6) % 7;
    for (let i = 0; i < dow; i++) html += '<div class="cal-day other"></div>';
    const days = new Date(y, m+1, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const date = new Date(y, m, d);
      const ds   = isoDate(date);
      const ev   = eventsOnDay(ds);
      const todayCls = isToday(date) ? ' today' : '';
      html += `<div class="cal-day${todayCls}" data-date="${ds}" tabindex="0" role="gridcell" aria-label="${d}. ${MONTHS[m]}">
        <span class="cal-day-num">${d}</span>
        <div class="cal-events-mini">
          ${ev.slice(0, 3).map(e => `<div class="ev-dot" data-id="${e._instance || e.id}" style="background:${eventColor(e)}" title="${sanitize(e.title)}">${sanitize(e.title)}</div>`).join('')}
          ${ev.length > 3 ? `<div class="ev-more">+${ev.length - 3}</div>` : ''}
        </div>
      </div>`;
    }
    html += '</div>';
    body.innerHTML = html;
    bindDayClicks(); bindEventDots(); updateCount(startM, endM);
  }

  // ── Render week ───────────────────────────────────────────────────────────
  function renderWeek() {
    const dow = (viewDate.getDay() + 6) % 7;
    const monday = new Date(viewDate);
    monday.setDate(viewDate.getDate() - dow);
    titleBar.textContent = `Woche vom ${formatDate(monday)}`;
    body.className = 'cal-body cal-week';

    let html = '<div class="cal-week-grid">';
    for (let i = 0; i < 7; i++) {
      const d  = new Date(monday); d.setDate(monday.getDate() + i);
      const ds = isoDate(d);
      const ev = eventsOnDay(ds);
      const allDayEvs  = ev.filter(e => e.allDay);
      const timedEvs   = ev.filter(e => !e.allDay);
      const todayCls   = isToday(d) ? ' today' : '';
      html += `<div class="cal-week-col${todayCls}" data-date="${ds}" tabindex="0" role="gridcell">
        <div class="cal-week-hdr">${DOW[i]}<br><strong>${d.getDate()}</strong></div>
        ${allDayEvs.length ? `<div class="cal-allday-strip">${allDayEvs.map(e => `<div class="ev-allday" data-id="${e._instance||e.id}" style="background:${eventColor(e)}">${sanitize(e.title)}</div>`).join('')}</div>` : ''}
        <div class="cal-week-events">
          ${timedEvs.map(e => {
            const startMins = timeToMins(e.time);
            const endMins   = e.endTime ? timeToMins(e.endTime) : startMins + 60;
            const top  = (startMins / 60) * 48 + 'px'; // 48px per hour
            const height = Math.max(24, ((endMins - startMins) / 60) * 48) + 'px';
            return evBlock(e, `position:absolute;top:${top};height:${height};left:0;right:0;`);
          }).join('')}
        </div>
      </div>`;
    }
    html += '</div>';
    body.innerHTML = html;
    bindDayClicks(); bindEventDots();
    const startW = monday;
    const endW   = new Date(monday); endW.setDate(monday.getDate() + 6);
    updateCount(startW, endW);
  }

  function timeToMins(timeStr) {
    if (!timeStr) return 0;
    const [h, m] = timeStr.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  // ── Render day ────────────────────────────────────────────────────────────
  function renderDay() {
    const ds = isoDate(viewDate);
    titleBar.textContent = formatDate(viewDate);
    body.className = 'cal-body cal-day-view';
    const ev = eventsOnDay(ds);
    const allDayEvs = ev.filter(e => e.allDay);
    const timedEvs  = ev.filter(e => !e.allDay);

    let html = `<div class="cal-day-header${isToday(viewDate) ? ' today' : ''}">
      <span>${formatDate(viewDate)}</span>
      <button class="btn btn-ghost btn-sm" id="add-day-ev" data-date="${ds}">${icon('plus', 14)} Termin</button>
    </div>`;
    if (allDayEvs.length) {
      html += `<div class="cal-allday-section"><strong>Ganztägig:</strong> ` +
        allDayEvs.map(e => `<span class="ev-allday-inline" data-id="${e._instance||e.id}" style="background:${eventColor(e)}">${sanitize(e.title)}</span>`).join('') +
        `</div>`;
    }
    if (!timedEvs.length && !allDayEvs.length) html += '<div class="cal-no-events">Keine Termine.</div>';
    timedEvs.forEach(e => {
      html += `<div class="ev-card" data-id="${e._instance||e.id}" style="border-left:4px solid ${eventColor(e)}">
        <div class="ev-card-title">${sanitize(e.title)}</div>
        ${e.time ? `<div class="ev-card-time">${sanitize(e.time)}${e.endTime ? ' – ' + sanitize(e.endTime) : ''}</div>` : ''}
        ${e.desc ? `<div class="ev-card-desc">${sanitize(e.desc)}</div>` : ''}
        <button class="btn btn-ghost btn-sm ev-edit" data-id="${e.id}" style="margin-top:6px">${icon('settings', 13)} Bearbeiten</button>
        <button class="btn btn-ghost btn-sm ev-del" data-id="${e.id}">${icon('trash', 13)}</button>
      </div>`;
    });
    body.innerHTML = html;
    container.querySelector('#add-day-ev')?.addEventListener('click', () => openEventForm(ds));
    bindEventDots();
    updateCount(viewDate, viewDate);
  }

  // ── Render agenda ─────────────────────────────────────────────────────────
  function renderAgenda() {
    titleBar.textContent = 'Agenda – nächste 30 Tage';
    body.className = 'cal-body cal-agenda';
    const start = new Date();
    const end   = new Date(); end.setDate(end.getDate() + 30);
    const expanded = expandEvents(start, end).sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.time || '').localeCompare(b.time || '');
    });

    if (!expanded.length) { body.innerHTML = '<div class="cal-no-events">Keine Termine in den nächsten 30 Tagen.</div>'; return; }

    const grouped = {};
    expanded.forEach(e => {
      if (!grouped[e.date]) grouped[e.date] = [];
      grouped[e.date].push(e);
    });

    let html = '';
    Object.keys(grouped).sort().forEach(ds => {
      const d = dateFromIso(ds);
      const todayCls = isToday(d) ? ' agenda-today' : '';
      html += `<div class="agenda-day${todayCls}">
        <div class="agenda-day-hdr">${formatDate(d)}</div>
        ${grouped[ds].map(e => `<div class="ev-card agenda-ev" data-id="${e._instance||e.id}" style="border-left:4px solid ${eventColor(e)}">
          <div class="ev-card-title">${sanitize(e.title)}</div>
          ${!e.allDay && e.time ? `<div class="ev-card-time">${sanitize(e.time)}${e.endTime ? '–'+sanitize(e.endTime) : ''}</div>` : ''}
          ${e.allDay ? `<div class="ev-card-time">Ganztägig</div>` : ''}
          <button class="btn btn-ghost btn-sm ev-edit" data-id="${e.id}">${icon('settings', 12)} Bearbeiten</button>
        </div>`).join('')}
      </div>`;
    });
    body.innerHTML = html;
    bindEventDots();
    updateCount(start, end);
  }

  // ── Search results ────────────────────────────────────────────────────────
  function renderSearch(q) {
    titleBar.textContent = `Suche: "${q}"`;
    body.className = 'cal-body cal-agenda';
    const lq = q.toLowerCase();
    const found = events.filter(e => e.title.toLowerCase().includes(lq) || (e.desc || '').toLowerCase().includes(lq));
    if (!found.length) { body.innerHTML = '<div class="cal-no-events">Keine Treffer.</div>'; return; }
    body.innerHTML = found.map(e => `<div class="ev-card" data-id="${e.id}" style="border-left:4px solid ${eventColor(e)}">
      <div class="ev-card-title">${sanitize(e.title)}</div>
      <div class="ev-card-time">${e.date}${e.time ? ' ' + e.time : ''}</div>
      ${e.desc ? `<div class="ev-card-desc">${sanitize(e.desc)}</div>` : ''}
      <button class="btn btn-ghost btn-sm ev-edit" data-id="${e.id}">${icon('settings', 12)} Bearbeiten</button>
    </div>`).join('');
    bindEventDots();
  }

  // ── Render dispatcher ─────────────────────────────────────────────────────
  function render() {
    if (searchQuery) { renderSearch(searchQuery); return; }
    if (view === 'month')  renderMonth();
    else if (view === 'week') renderWeek();
    else if (view === 'day') renderDay();
    else renderAgenda();
    renderMini();
  }

  function bindDayClicks() {
    body.querySelectorAll('[data-date]').forEach(el => {
      el.addEventListener('click', e => {
        if (e.target.closest('.ev-dot,.ev-block,.ev-allday,.ev-card')) return;
        openEventForm(el.dataset.date);
      });
    });
  }

  function bindEventDots() {
    body.querySelectorAll('.ev-dot,.ev-block,.ev-allday,.ev-allday-inline,.agenda-ev').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        const rawId = el.dataset.id || '';
        // strip recurrence suffix
        const baseId = rawId.includes('_') ? rawId.split('_').slice(0,-1).join('_') : rawId;
        openEventDetail(baseId, rawId);
      });
    });
    body.querySelectorAll('.ev-edit').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); openEventDetail(btn.dataset.id); });
    });
    body.querySelectorAll('.ev-del').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); deleteEvent(btn.dataset.id); });
    });
  }

  function updateCount(startD, endD) {
    const expanded = expandEvents(startD || new Date(0), endD || new Date(9999, 0));
    countEl.textContent = `${expanded.length} Termin${expanded.length !== 1 ? 'e' : ''}`;
  }

  // ── Event form ────────────────────────────────────────────────────────────
  function calOptions(selId) {
    return calendars.map(c => `<option value="${c.id}" ${c.id === selId ? 'selected' : ''}>${sanitize(c.name)}</option>`).join('');
  }

  function openEventForm(dateStr, existingId = null, instanceId = null) {
    const ex = existingId ? events.find(e => e.id === existingId) : null;
    showModal(`
      <h3>${ex ? 'Termin bearbeiten' : 'Neuer Termin'}</h3>
      <div class="form-group"><label>Titel</label><input type="text" id="ev-title" value="${sanitize(ex?.title || '')}" /></div>
      <div class="form-group"><label>Kalender</label><select id="ev-cal">${calOptions(ex?.calendarId || calendars[0]?.id)}</select></div>
      <div class="form-group"><label>Datum</label><input type="date" id="ev-date" value="${ex?.date || dateStr || ''}" /></div>
      <div class="form-group allday-toggle">
        <label><input type="checkbox" id="ev-allday" ${ex?.allDay ? 'checked' : ''} /> Ganztägig</label>
      </div>
      <div class="form-group time-fields">
        <label>Startzeit</label><input type="time" id="ev-time" value="${ex?.time || ''}" />
        <label>Endzeit</label><input type="time" id="ev-endtime" value="${ex?.endTime || ''}" />
      </div>
      <div class="form-group"><label>Beschreibung</label><textarea id="ev-desc" rows="3">${sanitize(ex?.desc || '')}</textarea></div>
      <div class="form-group"><label>Farbe (Fallback)</label><input type="color" id="ev-color" value="${ex?.color || '#7c3aed'}" /></div>
      <div class="form-group">
        <label>Wiederholung</label>
        <select id="ev-recur">
          <option value="none" ${(!ex?.recurrence || ex.recurrence.type==='none') ? 'selected':''}>Einmalig</option>
          <option value="daily" ${ex?.recurrence?.type==='daily' ? 'selected':''}>Täglich</option>
          <option value="weekly" ${ex?.recurrence?.type==='weekly' ? 'selected':''}>Wöchentlich</option>
          <option value="monthly" ${ex?.recurrence?.type==='monthly' ? 'selected':''}>Monatlich</option>
          <option value="yearly" ${ex?.recurrence?.type==='yearly' ? 'selected':''}>Jährlich</option>
        </select>
      </div>
      <div class="form-group recur-end" style="display:none">
        <label>Endet</label>
        <select id="ev-recur-end">
          <option value="never">Nie</option>
          <option value="count">Nach X Vorkommen</option>
          <option value="date">Am Datum</option>
        </select>
        <input type="number" id="ev-recur-count" min="1" max="365" value="${ex?.recurrence?.count||5}" style="width:70px;display:none" />
        <input type="date" id="ev-recur-enddate" value="${ex?.recurrence?.endDate||''}" style="display:none" />
      </div>
      <div class="form-group">
        <label>Erinnerung</label>
        <select id="ev-reminder">
          <option value="" ${!ex?.reminder ? 'selected':''}>Keine</option>
          <option value="5" ${ex?.reminder==5?'selected':''}>5 Minuten vorher</option>
          <option value="15" ${ex?.reminder==15?'selected':''}>15 Minuten vorher</option>
          <option value="30" ${ex?.reminder==30?'selected':''}>30 Minuten vorher</option>
          <option value="60" ${ex?.reminder==60?'selected':''}>1 Stunde vorher</option>
          <option value="1440" ${ex?.reminder==1440?'selected':''}>1 Tag vorher</option>
        </select>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        ${ex ? `<button class="btn btn-danger btn-del-ev" data-id="${ex.id}" data-inst="${instanceId||''}">Löschen</button>` : ''}
        <button class="btn btn-primary btn-ok">${ex ? 'Speichern' : 'Hinzufügen'}</button>
      </div>
    `, (modal) => {
      const title = modal.querySelector('#ev-title').value.trim();
      if (!title) { showNotify('Bitte einen Titel eingeben.', 'warn'); return; }
      const recurType = modal.querySelector('#ev-recur').value;
      const recurEnd  = modal.querySelector('#ev-recur-end').querySelector ? modal.querySelector('#ev-recur-end')?.value : 'never';
      let recurrence = null;
      if (recurType !== 'none') {
        recurrence = { type: recurType };
        if (recurEnd === 'count') recurrence.count = parseInt(modal.querySelector('#ev-recur-count').value) || 5;
        if (recurEnd === 'date') recurrence.endDate = modal.querySelector('#ev-recur-enddate').value;
      }
      const ev = {
        id:          ex?.id || JarvisDB.genId(),
        title,
        calendarId:  modal.querySelector('#ev-cal').value,
        date:        modal.querySelector('#ev-date').value || dateStr,
        allDay:      modal.querySelector('#ev-allday').checked,
        time:        modal.querySelector('#ev-allday').checked ? '' : modal.querySelector('#ev-time').value,
        endTime:     modal.querySelector('#ev-allday').checked ? '' : modal.querySelector('#ev-endtime').value,
        desc:        modal.querySelector('#ev-desc').value,
        color:       modal.querySelector('#ev-color').value,
        recurrence,
        reminder:    modal.querySelector('#ev-reminder').value ? parseInt(modal.querySelector('#ev-reminder').value) : null,
      };
      if (ex) {
        const idx = events.findIndex(e => e.id === ex.id);
        if (idx !== -1) events[idx] = ev;
      } else {
        events.push(ev);
      }
      persist(); render();
    });

    // Wire allday toggle
    setTimeout(() => {
      const allDayChk = document.querySelector('#ev-allday');
      const timeFields = document.querySelector('.time-fields');
      if (allDayChk && timeFields) {
        timeFields.style.display = allDayChk.checked ? 'none' : '';
        allDayChk.addEventListener('change', () => {
          timeFields.style.display = allDayChk.checked ? 'none' : '';
        });
      }
      // recurrence end options
      const recurSel  = document.querySelector('#ev-recur');
      const recurEnd  = document.querySelector('.recur-end');
      const recurEndSel = document.querySelector('#ev-recur-end');
      const recurCount = document.querySelector('#ev-recur-count');
      const recurEndDate = document.querySelector('#ev-recur-enddate');
      function updateRecurUI() {
        if (recurSel && recurEnd) recurEnd.style.display = recurSel.value === 'none' ? 'none' : '';
        if (recurEndSel && recurCount && recurEndDate) {
          recurCount.style.display   = recurEndSel.value === 'count' ? '' : 'none';
          recurEndDate.style.display = recurEndSel.value === 'date'  ? '' : 'none';
        }
      }
      recurSel?.addEventListener('change', updateRecurUI);
      recurEndSel?.addEventListener('change', updateRecurUI);
      updateRecurUI();

      // delete button
      document.querySelector('.btn-del-ev')?.addEventListener('click', () => {
        const id   = document.querySelector('.btn-del-ev').dataset.id;
        const inst = document.querySelector('.btn-del-ev').dataset.inst;
        if (inst && inst !== id) {
          showModal(`<h3>Welche Instanz löschen?</h3>
            <div class="modal-actions">
              <button class="btn btn-ghost btn-cancel">Abbrechen</button>
              <button class="btn btn-danger" id="del-this">Nur diese</button>
              <button class="btn btn-danger" id="del-all">Alle</button>
            </div>`, () => {});
          setTimeout(() => {
            document.querySelector('#del-this')?.addEventListener('click', () => {
              // Add exception date
              const ev = events.find(e => e.id === id);
              if (ev) {
                if (!ev.exdates) ev.exdates = [];
                const dateStr = inst.split('_').pop();
                if (dateStr && dateStr.match(/\d{4}-\d{2}-\d{2}/)) ev.exdates.push(dateStr);
              }
              persist(); render();
              document.querySelectorAll('.modal-overlay').forEach(o => o.remove());
            });
            document.querySelector('#del-all')?.addEventListener('click', () => {
              events = events.filter(e => e.id !== id);
              persist(); render();
              document.querySelectorAll('.modal-overlay').forEach(o => o.remove());
            });
          }, 50);
        } else {
          if (!confirm('Termin löschen?')) return;
          events = events.filter(e => e.id !== id);
          persist(); render();
          document.querySelector('.modal-overlay')?.remove();
        }
      });
    }, 50);
  }

  function openEventDetail(id, instanceId) { openEventForm(null, id, instanceId); }

  function deleteEvent(id) {
    events = events.filter(e => e.id !== id);
    persist(); render();
  }

  // ── Reminders ─────────────────────────────────────────────────────────────
  function checkReminders() {
    const now = new Date();
    const nowIso = isoDate(now);
    const upcoming = expandEvents(now, new Date(now.getTime() + 24 * 60 * 60 * 1000));
    upcoming.forEach(ev => {
      if (!ev.reminder || !ev.time) return;
      const [h, m] = ev.time.split(':').map(Number);
      const evTime = new Date(ev.date + 'T' + ev.time);
      const diff = (evTime - now) / 60000; // minutes
      if (diff > 0 && diff <= ev.reminder && diff <= ev.reminder + 1) {
        const key = 'reminded_' + (ev._instance || ev.id);
        if (!JarvisDB.get(key)) {
          showNotify(`Erinnerung: ${ev.title} in ${Math.round(diff)} min`, 'info');
          JarvisDB.set(key, '1');
          setTimeout(() => JarvisDB.set(key, ''), ev.reminder * 60 * 1000 + 10000);
        }
      }
    });
  }

  window.addEventListener('focus', checkReminders, { passive: true });
  reminderInterval = setInterval(checkReminders, 60000);

  // ── iCal export ───────────────────────────────────────────────────────────
  function exportICS() {
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Jarvis Office//Calendar//DE',
      'CALSCALE:GREGORIAN',
    ];
    events.forEach(ev => {
      const dtStart = ev.allDay
        ? `DTSTART;VALUE=DATE:${ev.date.replace(/-/g, '')}`
        : `DTSTART:${ev.date.replace(/-/g,'')}T${(ev.time||'00:00').replace(':','')}00`;
      const dtEnd = ev.allDay
        ? `DTEND;VALUE=DATE:${ev.date.replace(/-/g, '')}`
        : `DTEND:${ev.date.replace(/-/g,'')}T${(ev.endTime||ev.time||'01:00').replace(':','')}00`;
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${ev.id}@jarvis-office`);
      lines.push(dtStart);
      lines.push(dtEnd);
      lines.push(`SUMMARY:${ev.title}`);
      if (ev.desc) lines.push(`DESCRIPTION:${ev.desc.replace(/\n/g, '\\n')}`);
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    downloadFile(lines.join('\r\n'), 'jarvis-calendar.ics', 'text/calendar');
  }

  container.querySelector('#cal-export-ics').addEventListener('click', exportICS);

  // ── Search ────────────────────────────────────────────────────────────────
  const searchEl = container.querySelector('#cal-search');
  let searchTimer = null;
  searchEl.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = searchEl.value.trim();
      render();
    }, 300);
  });

  // ── Nav ───────────────────────────────────────────────────────────────────
  container.querySelector('#cal-prev').addEventListener('click', () => {
    if (view === 'month') viewDate.setMonth(viewDate.getMonth() - 1);
    else if (view === 'week') viewDate.setDate(viewDate.getDate() - 7);
    else if (view === 'day') viewDate.setDate(viewDate.getDate() - 1);
    else viewDate.setDate(viewDate.getDate() - 30);
    render();
  });
  container.querySelector('#cal-next').addEventListener('click', () => {
    if (view === 'month') viewDate.setMonth(viewDate.getMonth() + 1);
    else if (view === 'week') viewDate.setDate(viewDate.getDate() + 7);
    else if (view === 'day') viewDate.setDate(viewDate.getDate() + 1);
    else viewDate.setDate(viewDate.getDate() + 30);
    render();
  });
  container.querySelector('#cal-today').addEventListener('click', () => { viewDate = new Date(); render(); });

  container.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.view-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      view = btn.dataset.view;
      searchQuery = '';
      searchEl.value = '';
      render();
    });
  });

  container.querySelector('#cal-new-event').addEventListener('click', () => openEventForm(isoDate(viewDate)));
  container.querySelector('.back-btn').addEventListener('click', () => {
    clearInterval(reminderInterval);
    goHome();
  });

  // ── Init ──────────────────────────────────────────────────────────────────
  renderCalendarsList();
  render();
}
