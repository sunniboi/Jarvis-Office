/* ===== JARVIS OFFICE v2 — MAIL ===== */

function initMail(container) {
  let messages  = JarvisDB.get('mail_messages', []);
  let contacts  = JarvisDB.get('mail_contacts', []);
  let labels    = JarvisDB.get('mail_labels', []);
  let signatures= JarvisDB.get('mail_signatures', []);
  let selected  = null;
  let currentFolder = 'inbox';
  let currentLabel  = null;
  let searchMode    = false;
  let threadView    = JarvisDB.get('mail_thread_view', true);

  const FOLDERS = [
    { id: 'inbox',   label: 'Eingang',    icon: 'mail'    },
    { id: 'starred', label: 'Markiert',   icon: 'star'    },
    { id: 'sent',    label: 'Gesendet',   icon: 'forward' },
    { id: 'drafts',  label: 'Entwürfe',   icon: 'save'    },
    { id: 'trash',   label: 'Papierkorb', icon: 'trash'   },
  ];

  const ME = 'ich@lokal';

  function saveMail()      { JarvisDB.set('mail_messages',   messages);  }
  function saveContacts()  { JarvisDB.set('mail_contacts',   contacts);  }
  function saveLabels()    { JarvisDB.set('mail_labels',     labels);    }
  function saveSignatures(){ JarvisDB.set('mail_signatures', signatures);}

  // Seed demo messages if empty
  if (!messages.length) {
    messages = [
      { id: JarvisDB.genId(), folder: 'inbox', from: 'jarvis@office.local', to: ME, subject: 'Willkommen bei Jarvis Mail', body: 'Das ist dein lokaler Mail-Client.\n\nNachrichten bleiben auf diesem Gerät.\n\nFunktionen:\n• Kontaktbuch\n• Signaturen\n• Labels\n• Thread-Ansicht', date: Date.now(), read: false, threadId: 'welcome' },
    ];
    saveMail();
  }

  // Seed default labels
  if (!labels.length) {
    labels = [
      { id: 'l1', name: 'Wichtig',   color: '#ef4444' },
      { id: 'l2', name: 'Arbeit',    color: '#3b82f6' },
      { id: 'l3', name: 'Privat',    color: '#22c55e' },
    ];
    saveLabels();
  }

  // Seed default signature
  if (!signatures.length) {
    signatures = [{ id: 's1', name: 'Standard', text: '\n\n-- \nMit freundlichen Grüßen' }];
    saveSignatures();
  }

  // ── DOM ──────────────────────────────────────────────────────────────────
  container.innerHTML = `
    <div class="app-chrome mail-app">
      <div class="titlebar">
        <button class="btn-icon back-btn" aria-label="Zurück">${icon('arrowLeft', 18)}</button>
        <span class="app-title">Jarvis Mail</span>
        <div class="titlebar-actions">
          <button class="btn btn-ghost btn-sm" id="mail-contacts-btn">${icon('users', 15)} Kontakte</button>
          <button class="btn btn-ghost btn-sm" id="mail-labels-btn">${icon('tag', 15)} Labels</button>
          <button class="btn btn-ghost btn-sm" id="mail-sig-btn">${icon('edit', 15)} Signatur</button>
          <button class="btn btn-ghost btn-sm hidden" id="mail-empty-trash">${icon('trash', 14)} Papierkorb leeren</button>
          <button class="btn btn-primary btn-sm" id="mail-compose">${icon('filePlus', 15)} Neue Mail</button>
        </div>
      </div>
      <div class="mail-layout">
        <nav class="mail-sidebar" role="navigation" aria-label="Ordner">
          <div class="sidebar-section-label">Ordner</div>
          ${FOLDERS.map(f => `
            <button class="folder-btn${f.id === currentFolder ? ' active' : ''}" data-folder="${f.id}">
              ${icon(f.icon, 15)} ${f.label}
              <span class="folder-badge" id="badge-${f.id}"></span>
            </button>`).join('')}
          <div class="sidebar-section-label mt-8">Labels</div>
          <div id="label-nav"></div>
        </nav>
        <div class="mail-list-area">
          <div class="mail-search-bar">
            <input type="search" id="mail-search" class="tb-search" placeholder="Suchen…" aria-label="Mails durchsuchen" />
            <div class="mail-search-adv" id="mail-adv-toggle" title="Erweiterte Suche">${icon('filter', 14)}</div>
          </div>
          <div class="mail-adv-search hidden" id="mail-adv">
            <div class="adv-row">
              <input type="text" id="adv-from" placeholder="Von" class="tb-input" />
              <input type="text" id="adv-to"   placeholder="An"  class="tb-input" />
            </div>
            <div class="adv-row">
              <input type="date" id="adv-after"  class="tb-input" title="Nach diesem Datum" />
              <input type="date" id="adv-before" class="tb-input" title="Vor diesem Datum" />
              <label class="adv-check"><input type="checkbox" id="adv-unread" /> Nur ungelesen</label>
            </div>
          </div>
          <div class="mail-toolbar">
            <button class="btn btn-ghost btn-xs" id="mail-read-all" title="Alle als gelesen markieren">${icon('check', 13)} Alle gelesen</button>
            <label class="adv-check ml-8"><input type="checkbox" id="mail-thread-toggle" ${threadView?'checked':''} /> Threads</label>
          </div>
          <div class="mail-list" id="mail-list" role="list" aria-label="Nachrichten"></div>
          <div class="mail-detail" id="mail-detail" aria-live="polite"></div>
        </div>
      </div>
      <div class="statusbar">
        <span id="mail-status">Bereit</span>
        <span id="mail-shortcuts" style="font-size:11px;opacity:.6">j/k: navigation · r: antworten · d: löschen · s: markieren</span>
      </div>
    </div>
  `;

  const mailList   = container.querySelector('#mail-list');
  const mailDetail = container.querySelector('#mail-detail');
  const statusEl   = container.querySelector('#mail-status');
  const labelNav   = container.querySelector('#label-nav');

  // ── Badges & Labels nav ───────────────────────────────────────────────────
  function updateBadges() {
    FOLDERS.forEach(f => {
      const unread = messages.filter(m => m.folder === f.id && !m.read).length;
      const badge = container.querySelector(`#badge-${f.id}`);
      if (badge) { badge.textContent = unread || ''; badge.style.display = unread ? '' : 'none'; }
    });
    labelNav.innerHTML = labels.map(l => `
      <button class="folder-btn${currentLabel===l.id?' active':''}" data-label="${sanitize(l.id)}" style="--label-color:${sanitize(l.color)}">
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${sanitize(l.color)};margin-right:6px"></span>
        ${sanitize(l.name)}
        <span class="folder-badge">${messages.filter(m=>m.labels&&m.labels.includes(l.id)&&!m.read).length||''}</span>
      </button>`).join('');
    labelNav.querySelectorAll('.folder-btn[data-label]').forEach(btn => {
      btn.addEventListener('click', () => {
        currentFolder = null; currentLabel = btn.dataset.label;
        container.querySelectorAll('.folder-btn').forEach(b=>b.classList.remove('active'));
        btn.classList.add('active');
        selected = null; mailDetail.innerHTML = '';
        renderList();
      });
    });
  }

  // ── Build thread groups ───────────────────────────────────────────────────
  function getThreadId(m) {
    return m.threadId || m.subject.replace(/^(Re:|Fwd?:|AW:)\s*/gi,'').trim().toLowerCase().replace(/\s+/g,'_').slice(0,40);
  }

  // ── Render list ───────────────────────────────────────────────────────────
  function renderList() {
    const q       = (container.querySelector('#mail-search')?.value || '').trim().toLowerCase();
    const advFrom = (container.querySelector('#adv-from')?.value||'').toLowerCase();
    const advTo   = (container.querySelector('#adv-to')?.value||'').toLowerCase();
    const advAfter  = container.querySelector('#adv-after')?.value;
    const advBefore = container.querySelector('#adv-before')?.value;
    const advUnread = container.querySelector('#adv-unread')?.checked;

    function inFolder(m) {
      if (currentLabel) return m.labels && m.labels.includes(currentLabel);
      if (!currentFolder) return true;
      if (currentFolder === 'starred') return m.starred && m.folder !== 'trash';
      return m.folder === currentFolder;
    }

    let folderMsgs = messages.filter(m => {
      if (!inFolder(m)) return false;
      if (q && ![m.from,m.to,m.subject,m.body].some(v=>String(v||'').toLowerCase().includes(q))) return false;
      if (advFrom && !String(m.from||'').toLowerCase().includes(advFrom)) return false;
      if (advTo   && !String(m.to  ||'').toLowerCase().includes(advTo))   return false;
      if (advAfter  && m.date < new Date(advAfter).getTime())  return false;
      if (advBefore && m.date > new Date(advBefore).getTime()) return false;
      if (advUnread && m.read) return false;
      return true;
    }).sort((a, b) => b.date - a.date);

    container.querySelector('#mail-empty-trash')?.classList.toggle('hidden', currentFolder !== 'trash');
    mailList.innerHTML = '';

    if (!folderMsgs.length) {
      mailList.innerHTML = '<div class="mail-empty">Keine Nachrichten.</div>';
      mailDetail.innerHTML = '';
      statusEl.textContent = '0 Nachrichten';
      updateBadges();
      return;
    }

    if (threadView && !currentLabel) {
      // Group into threads
      const threadMap = new Map();
      folderMsgs.forEach(m => {
        const tid = getThreadId(m);
        if (!threadMap.has(tid)) threadMap.set(tid, []);
        threadMap.get(tid).push(m);
      });
      let rendered = 0;
      threadMap.forEach((msgs, tid) => {
        rendered++;
        const latest = msgs[0];
        const unreadCount = msgs.filter(m=>!m.read).length;
        const div = document.createElement('div');
        div.className = 'mail-item' + (unreadCount ? ' unread' : '') + (latest.id === selected ? ' selected' : '');
        div.setAttribute('role', 'listitem');
        div.setAttribute('tabindex', '0');
        const threadBadge = msgs.length > 1 ? `<span class="thread-count">${msgs.length}</span>` : '';
        const labelChips = renderLabelChips(latest);
        div.innerHTML = `
          <div class="mail-from">${sanitize(latest.from)} ${threadBadge}</div>
          <div class="mail-subject">${sanitize(latest.subject)} ${labelChips}</div>
          <div class="mail-date">${formatDateTime(new Date(latest.date))}</div>
          <div class="mail-preview">${sanitize(String(latest.body||'').slice(0,80))}</div>
        `;
        div.addEventListener('click', () => openThread(msgs));
        div.addEventListener('keydown', e => { if (e.key==='Enter') openThread(msgs); });
        mailList.appendChild(div);
      });
      statusEl.textContent = `${rendered} Thread${rendered!==1?'s':''} (${folderMsgs.length} Nachrichten)`;
    } else {
      folderMsgs.forEach(m => {
        const div = document.createElement('div');
        div.className = 'mail-item' + (m.read ? '' : ' unread') + (m.id === selected ? ' selected' : '');
        div.setAttribute('role', 'listitem');
        div.setAttribute('tabindex', '0');
        const labelChips = renderLabelChips(m);
        div.innerHTML = `
          <div class="mail-from">${sanitize(m.from)}</div>
          <div class="mail-subject">${sanitize(m.subject)} ${labelChips}</div>
          <div class="mail-date">${formatDateTime(new Date(m.date))}</div>
          <div class="mail-preview">${sanitize(String(m.body||'').slice(0,80))}</div>
        `;
        div.addEventListener('click', () => openMessage(m.id));
        div.addEventListener('keydown', e => { if (e.key==='Enter') openMessage(m.id); });
        mailList.appendChild(div);
      });
      statusEl.textContent = `${folderMsgs.length} Nachrichten`;
    }
    updateBadges();
  }

  function renderLabelChips(m) {
    if (!m.labels || !m.labels.length) return '';
    return m.labels.map(lid => {
      const l = labels.find(x=>x.id===lid);
      return l ? `<span class="label-chip" style="background:${sanitize(l.color)}20;color:${sanitize(l.color)};border-color:${sanitize(l.color)}40">${sanitize(l.name)}</span>` : '';
    }).join('');
  }

  // ── Open thread ───────────────────────────────────────────────────────────
  function openThread(msgs) {
    selected = msgs[0].id;
    msgs.forEach(m => { m.read = true; });
    saveMail(); renderList();

    const threadHtml = msgs.map(m => `
      <div class="thread-message">
        <div class="mail-detail-header">
          <div class="mail-detail-subject">${sanitize(m.subject)}</div>
          <div class="mail-detail-meta">
            <span>Von: ${sanitize(m.from)}</span>
            <span>An: ${sanitize(m.to)}</span>
            <span>${formatDateTime(new Date(m.date))}</span>
          </div>
        </div>
        <div class="mail-body">${Strix.sanitizeHTML(sanitize(m.body).replace(/\n/g,'<br>'))}</div>
      </div>`).join('<hr class="thread-divider">');

    const latest = msgs[0];
    mailDetail.innerHTML = `
      <div class="mail-detail-actions">
        <button class="btn btn-ghost btn-sm" id="mail-reply">${icon('reply',14)} Antworten</button>
        <button class="btn btn-ghost btn-sm" id="mail-reply-all">Allen antworten</button>
        <button class="btn btn-ghost btn-sm" id="mail-forward">${icon('forward',14)} Weiterleiten</button>
        <button class="btn btn-ghost btn-sm" id="mail-star">${icon('star',14)} ${latest.starred?'Markiert':'Markieren'}</button>
        <div class="label-assign-wrap">
          <select id="mail-label-sel" class="tb-select" aria-label="Label zuweisen">
            <option value="">Label…</option>
            ${labels.map(l=>`<option value="${sanitize(l.id)}">${sanitize(l.name)}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-ghost btn-sm" id="mail-trash-msg">${icon('trash',14)} Löschen</button>
      </div>
      <div class="thread-view">${threadHtml}</div>
    `;
    bindDetailActions(latest, msgs);
  }

  // ── Open single message ───────────────────────────────────────────────────
  function openMessage(id) {
    selected = id;
    const m = messages.find(msg => msg.id === id);
    if (!m) return;
    m.read = true; saveMail(); renderList();
    mailDetail.innerHTML = `
      <div class="mail-detail-actions">
        <button class="btn btn-ghost btn-sm" id="mail-reply">${icon('reply',14)} Antworten</button>
        <button class="btn btn-ghost btn-sm" id="mail-reply-all">Allen antworten</button>
        <button class="btn btn-ghost btn-sm" id="mail-forward">${icon('forward',14)} Weiterleiten</button>
        <button class="btn btn-ghost btn-sm" id="mail-star">${icon('star',14)} ${m.starred?'Markiert':'Markieren'}</button>
        <div class="label-assign-wrap">
          <select id="mail-label-sel" class="tb-select" aria-label="Label zuweisen">
            <option value="">Label…</option>
            ${labels.map(l=>`<option value="${sanitize(l.id)}"${m.labels&&m.labels.includes(l.id)?' selected':''}}>${sanitize(l.name)}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-ghost btn-sm" id="mail-trash-msg">${icon('trash',14)} Löschen</button>
      </div>
      <div class="mail-detail-header">
        <div class="mail-detail-subject">${sanitize(m.subject)}</div>
        <div class="mail-detail-meta">
          <span>Von: ${sanitize(m.from)}</span>
          <span>An: ${sanitize(m.to)}</span>
          <span>${formatDateTime(new Date(m.date))}</span>
        </div>
      </div>
      <div class="mail-body">${Strix.sanitizeHTML(sanitize(m.body).replace(/\n/g,'<br>'))}</div>
    `;
    bindDetailActions(m, [m]);
  }

  function bindDetailActions(m, allMsgs) {
    container.querySelector('#mail-reply')?.addEventListener('click', () => composeReply(m));
    container.querySelector('#mail-reply-all')?.addEventListener('click', () => composeReplyAll(m));
    container.querySelector('#mail-forward')?.addEventListener('click', () => composeForward(m));
    container.querySelector('#mail-star')?.addEventListener('click', () => {
      m.starred = !m.starred; saveMail();
      threadView ? openThread(allMsgs) : openMessage(m.id);
    });
    container.querySelector('#mail-trash-msg')?.addEventListener('click', () => trashMsg(m.id));
    container.querySelector('#mail-label-sel')?.addEventListener('change', e => {
      const lid = e.target.value;
      if (!lid) return;
      allMsgs.forEach(msg => {
        if (!msg.labels) msg.labels = [];
        if (!msg.labels.includes(lid)) msg.labels.push(lid);
      });
      saveMail(); updateBadges();
      e.target.value = '';
      showNotify('Label zugewiesen.', 'success');
    });
  }

  function trashMsg(id) {
    const m = messages.find(msg => msg.id === id);
    if (!m) return;
    if (m.folder === 'trash') {
      if (!confirm('Endgültig löschen?')) return;
      messages = messages.filter(msg => msg.id !== id);
    } else {
      m.folder = 'trash';
    }
    selected = null; saveMail(); mailDetail.innerHTML = ''; renderList();
  }

  // ── Contact autocomplete helpers ──────────────────────────────────────────
  function matchContacts(query) {
    if (!query || query.length < 2) return [];
    const q = query.toLowerCase();
    return contacts.filter(c => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)).slice(0, 6);
  }

  // ── Compose ───────────────────────────────────────────────────────────────
  function openCompose({ to='', subject='', body='', replyTo=null }={}) {
    const sigOpts = signatures.map(s=>`<option value="${sanitize(s.id)}">${sanitize(s.name)}</option>`).join('');
    const defaultSig = signatures[0]?.text || '';

    showModal(`
      <h3>Neue Nachricht</h3>
      <div class="form-group">
        <label>An</label>
        <input type="text" id="comp-to" value="${sanitize(to)}" placeholder="Name oder E-Mail…" autocomplete="off" />
        <div id="comp-ac" class="autocomplete-list" style="display:none"></div>
      </div>
      <div class="form-group"><label>CC</label><input type="text" id="comp-cc" placeholder="optional" /></div>
      <div class="form-group"><label>Betreff</label><input type="text" id="comp-subject" value="${sanitize(subject)}" /></div>
      <div class="form-group">
        <label>Signatur</label>
        <select id="comp-sig">${sigOpts}</select>
      </div>
      <div class="form-group">
        <label>Nachricht</label>
        <textarea id="comp-body" rows="10" style="resize:vertical;font-family:monospace">${sanitize(body + defaultSig)}</textarea>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Abbrechen</button>
        <button class="btn btn-ghost btn-draft">Entwurf</button>
        <button class="btn btn-primary btn-ok">Senden</button>
      </div>
    `, (modal) => {
      const toVal = modal.querySelector('#comp-to').value.trim();
      // Resolve contact name to email
      const resolvedTo = resolveAddress(toVal);
      const msg = {
        id: JarvisDB.genId(),
        folder: 'sent',
        from: ME,
        to: resolvedTo,
        cc: modal.querySelector('#comp-cc').value.trim(),
        subject: modal.querySelector('#comp-subject').value.trim() || '(kein Betreff)',
        body: modal.querySelector('#comp-body').value,
        date: Date.now(),
        read: true,
        threadId: replyTo ? getThreadId(messages.find(m=>m.id===replyTo)||{subject:subject}) : JarvisDB.genId(),
      };
      if (!msg.to) { showNotify('Empfänger fehlt.', 'warn'); return; }
      messages.push(msg);
      // Add to contacts if unknown
      addContactIfNew(msg.to);
      if (replyTo) { const orig = messages.find(m => m.id === replyTo); if (orig) orig.replied = true; }
      saveMail(); renderList();
      showNotify('Gesendet.', 'success');
    });

    // Autocomplete + signature switch — attached after modal is in DOM
    setTimeout(() => {
      const toEl = document.querySelector('#comp-to');
      const acEl = document.querySelector('#comp-ac');
      const sigEl= document.querySelector('#comp-sig');
      const bodyEl= document.querySelector('#comp-body');

      if (toEl && acEl) {
        toEl.addEventListener('input', () => {
          const matches = matchContacts(toEl.value);
          if (!matches.length) { acEl.style.display = 'none'; return; }
          acEl.style.display = '';
          acEl.innerHTML = matches.map(c=>
            `<div class="ac-item" data-email="${sanitize(c.email)}">${sanitize(c.name)} &lt;${sanitize(c.email)}&gt;</div>`
          ).join('');
          acEl.querySelectorAll('.ac-item').forEach(el => {
            el.addEventListener('click', () => {
              toEl.value = el.dataset.email;
              acEl.style.display = 'none';
            });
          });
        });
        document.addEventListener('click', e => { if (!toEl.contains(e.target)) acEl.style.display='none'; }, {once:true});
      }

      if (sigEl && bodyEl) {
        sigEl.addEventListener('change', () => {
          const sig = signatures.find(s=>s.id===sigEl.value);
          const curBody = bodyEl.value;
          // Replace old sig (after first \n\n-- )
          const sepIdx = curBody.indexOf('\n\n-- ');
          const baseBody = sepIdx >= 0 ? curBody.slice(0, sepIdx) : curBody;
          bodyEl.value = baseBody + (sig ? sig.text : '');
        });
      }

      // Draft button
      document.querySelector('.btn-draft')?.addEventListener('click', () => {
        const modal = document.querySelector('.modal');
        if (!modal) return;
        const msg = {
          id: JarvisDB.genId(), folder: 'drafts', from: ME,
          to:      modal.querySelector('#comp-to').value.trim(),
          subject: modal.querySelector('#comp-subject').value.trim() || '(kein Betreff)',
          body:    modal.querySelector('#comp-body').value,
          date: Date.now(), read: true,
        };
        messages.push(msg); saveMail(); renderList();
        document.querySelector('.modal-overlay')?.remove();
        showNotify('Als Entwurf gespeichert.', 'info');
      });
    }, 0);
  }

  function resolveAddress(val) {
    const c = contacts.find(c => c.name.toLowerCase() === val.toLowerCase());
    return c ? c.email : val;
  }

  function addContactIfNew(email) {
    if (!email || contacts.some(c=>c.email===email)) return;
    contacts.push({ id: JarvisDB.genId(), name: email.split('@')[0], email });
    saveContacts();
  }

  function composeReply(orig) {
    openCompose({
      to: orig.from,
      subject: orig.subject.startsWith('Re:') ? orig.subject : 'Re: ' + orig.subject,
      body: `\n\n--- Original (${formatDateTime(new Date(orig.date))}) ---\nVon: ${orig.from}\n${orig.body}`,
      replyTo: orig.id,
    });
  }

  function composeReplyAll(orig) {
    const others = String(orig.to||'').split(',').map(a=>a.trim()).filter(a=>a&&a!==ME);
    const recipients = [orig.from,...others].filter((a,i,arr)=>a&&arr.indexOf(a)===i&&a!==ME);
    openCompose({
      to: recipients.join(', '),
      subject: orig.subject.startsWith('Re:') ? orig.subject : 'Re: ' + orig.subject,
      body: `\n\n--- Original ---\nVon: ${orig.from}\n${orig.body}`,
      replyTo: orig.id,
    });
  }

  function composeForward(orig) {
    openCompose({
      subject: orig.subject.startsWith('Fwd:') ? orig.subject : 'Fwd: ' + orig.subject,
      body: `\n\n--- Weitergeleitet ---\nVon: ${orig.from}\nAn: ${orig.to}\nDatum: ${formatDateTime(new Date(orig.date))}\n\n${orig.body}`,
    });
  }

  // ── Contacts manager ──────────────────────────────────────────────────────
  function openContactsDialog() {
    const list = contacts.map(c => `
      <div class="doc-row" data-id="${sanitize(c.id)}">
        <span class="doc-row-title">${sanitize(c.name)} &lt;${sanitize(c.email)}&gt;</span>
        <button class="btn btn-ghost btn-sm contact-compose" data-email="${sanitize(c.email)}" title="Mail schreiben">${icon('mail',13)}</button>
        <button class="btn btn-ghost btn-sm contact-delete" data-id="${sanitize(c.id)}" title="Löschen">${icon('trash',13)}</button>
      </div>`).join('') || '<p class="empty-state">Keine Kontakte.</p>';
    showModal(`
      <h3>Kontakte</h3>
      <div class="doc-list" style="max-height:300px">${list}</div>
      <hr/>
      <div class="form-group"><label>Name</label><input type="text" id="new-contact-name" placeholder="Max Mustermann" /></div>
      <div class="form-group"><label>E-Mail</label><input type="email" id="new-contact-email" placeholder="max@example.com" /></div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Schließen</button>
        <button class="btn btn-primary btn-ok">Kontakt hinzufügen</button>
      </div>
    `, (modal) => {
      const name  = modal.querySelector('#new-contact-name').value.trim();
      const email = modal.querySelector('#new-contact-email').value.trim();
      if (!email) { showNotify('E-Mail fehlt.', 'warn'); return; }
      contacts.push({ id: JarvisDB.genId(), name: name||email, email });
      saveContacts();
      showNotify('Kontakt gespeichert.', 'success');
    });
    setTimeout(() => {
      document.querySelectorAll('.contact-delete').forEach(btn => {
        btn.addEventListener('click', () => {
          contacts = contacts.filter(c=>c.id!==btn.dataset.id);
          saveContacts();
          btn.closest('.doc-row').remove();
        });
      });
      document.querySelectorAll('.contact-compose').forEach(btn => {
        btn.addEventListener('click', () => {
          document.querySelector('.modal-overlay')?.remove();
          openCompose({ to: btn.dataset.email });
        });
      });
    }, 0);
  }

  // ── Labels manager ────────────────────────────────────────────────────────
  function openLabelsDialog() {
    const list = labels.map(l => `
      <div class="doc-row" data-id="${sanitize(l.id)}">
        <span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${sanitize(l.color)};margin-right:8px;vertical-align:middle"></span>
        <span class="doc-row-title">${sanitize(l.name)}</span>
        <input type="color" class="label-color-edit" data-id="${sanitize(l.id)}" value="${sanitize(l.color)}" style="width:30px;height:24px;border:none;cursor:pointer" />
        <button class="btn btn-ghost btn-sm label-delete" data-id="${sanitize(l.id)}" title="Löschen">${icon('trash',13)}</button>
      </div>`).join('') || '<p class="empty-state">Keine Labels.</p>';
    showModal(`
      <h3>Labels verwalten</h3>
      <div class="doc-list" style="max-height:250px">${list}</div>
      <hr/>
      <div class="form-group"><label>Name</label><input type="text" id="new-label-name" placeholder="Label-Name" /></div>
      <div class="form-group"><label>Farbe</label><input type="color" id="new-label-color" value="#6366f1" /></div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Schließen</button>
        <button class="btn btn-primary btn-ok">Label hinzufügen</button>
      </div>
    `, (modal) => {
      const name  = modal.querySelector('#new-label-name').value.trim();
      const color = modal.querySelector('#new-label-color').value;
      if (!name) { showNotify('Name fehlt.', 'warn'); return; }
      labels.push({ id: JarvisDB.genId(), name, color });
      saveLabels(); updateBadges();
      showNotify('Label erstellt.', 'success');
    });
    setTimeout(() => {
      document.querySelectorAll('.label-delete').forEach(btn => {
        btn.addEventListener('click', () => {
          labels = labels.filter(l=>l.id!==btn.dataset.id);
          saveLabels(); updateBadges();
          btn.closest('.doc-row').remove();
        });
      });
      document.querySelectorAll('.label-color-edit').forEach(input => {
        input.addEventListener('change', () => {
          const l = labels.find(x=>x.id===input.dataset.id);
          if (l) { l.color = input.value; saveLabels(); updateBadges(); }
        });
      });
    }, 0);
  }

  // ── Signatures manager ────────────────────────────────────────────────────
  function openSignaturesDialog() {
    const list = signatures.map(s => `
      <div class="doc-row" data-id="${sanitize(s.id)}">
        <strong>${sanitize(s.name)}</strong>
        <pre style="font-size:11px;margin:4px 0;white-space:pre-wrap">${sanitize(s.text.slice(0,80))}…</pre>
        <button class="btn btn-ghost btn-sm sig-edit" data-id="${sanitize(s.id)}" title="Bearbeiten">${icon('edit',13)}</button>
        <button class="btn btn-ghost btn-sm sig-delete" data-id="${sanitize(s.id)}" title="Löschen">${icon('trash',13)}</button>
      </div>`).join('') || '<p>Keine Signaturen.</p>';
    showModal(`
      <h3>Signaturen</h3>
      <div class="doc-list" style="max-height:220px">${list}</div>
      <hr/>
      <div class="form-group"><label>Name</label><input type="text" id="new-sig-name" placeholder="Meine Signatur" /></div>
      <div class="form-group"><label>Text</label><textarea id="new-sig-text" rows="4" placeholder="-- &#10;Dein Name"></textarea></div>
      <div class="modal-actions">
        <button class="btn btn-ghost btn-cancel">Schließen</button>
        <button class="btn btn-primary btn-ok">Signatur hinzufügen</button>
      </div>
    `, (modal) => {
      const name = modal.querySelector('#new-sig-name').value.trim();
      const text = modal.querySelector('#new-sig-text').value;
      if (!name) { showNotify('Name fehlt.', 'warn'); return; }
      signatures.push({ id: JarvisDB.genId(), name, text });
      saveSignatures();
      showNotify('Signatur gespeichert.', 'success');
    });
    setTimeout(() => {
      document.querySelectorAll('.sig-delete').forEach(btn => {
        btn.addEventListener('click', () => {
          signatures = signatures.filter(s=>s.id!==btn.dataset.id);
          saveSignatures();
          btn.closest('.doc-row').remove();
        });
      });
    }, 0);
  }

  // ── Keyboard navigation ───────────────────────────────────────────────────
  function getVisibleMsgIds() {
    return [...mailList.querySelectorAll('.mail-item')].map(el => el.dataset.id).filter(Boolean);
  }

  container.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    const ids = [...mailList.querySelectorAll('[data-id]')].map(el => el.dataset.id);
    const idx = ids.indexOf(selected);
    if (e.key === 'j' && idx < ids.length - 1) { openMessage(ids[idx+1]); }
    else if (e.key === 'k' && idx > 0) { openMessage(ids[idx-1]); }
    else if (e.key === 'r' && selected) { const m = messages.find(x=>x.id===selected); if(m) composeReply(m); }
    else if (e.key === 'd' && selected) { trashMsg(selected); }
    else if (e.key === 's' && selected) {
      const m = messages.find(x=>x.id===selected);
      if (m) { m.starred = !m.starred; saveMail(); renderList(); openMessage(m.id); }
    }
    else if ((e.ctrlKey||e.metaKey) && e.key === 'n') { e.preventDefault(); openCompose(); }
  });

  // ── Folder nav ────────────────────────────────────────────────────────────
  container.querySelectorAll('.folder-btn[data-folder]').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.folder-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFolder = btn.dataset.folder;
      currentLabel  = null;
      selected = null; mailDetail.innerHTML = '';
      renderList();
    });
  });

  // ── Wiring ────────────────────────────────────────────────────────────────
  container.querySelector('#mail-compose').addEventListener('click', () => openCompose());
  container.querySelector('#mail-contacts-btn').addEventListener('click', openContactsDialog);
  container.querySelector('#mail-labels-btn').addEventListener('click', openLabelsDialog);
  container.querySelector('#mail-sig-btn').addEventListener('click', openSignaturesDialog);
  container.querySelector('#mail-search').addEventListener('input', () => renderList());
  container.querySelector('#mail-adv-toggle').addEventListener('click', () => {
    container.querySelector('#mail-adv').classList.toggle('hidden');
  });
  container.querySelectorAll('#mail-adv input').forEach(el => el.addEventListener('change', () => renderList()));
  container.querySelector('#mail-read-all').addEventListener('click', () => {
    const inFolder = m => currentLabel ? (m.labels&&m.labels.includes(currentLabel)) : (currentFolder==='starred' ? (m.starred&&m.folder!=='trash') : m.folder===currentFolder);
    messages.filter(inFolder).forEach(m => { m.read = true; });
    saveMail(); renderList();
  });
  container.querySelector('#mail-thread-toggle').addEventListener('change', e => {
    threadView = e.target.checked;
    JarvisDB.set('mail_thread_view', threadView);
    renderList();
  });
  container.querySelector('#mail-empty-trash').addEventListener('click', () => {
    if (!confirm('Papierkorb endgültig leeren?')) return;
    messages = messages.filter(m => m.folder !== 'trash');
    selected = null; saveMail(); mailDetail.innerHTML = ''; renderList();
  });
  container.querySelector('.back-btn').addEventListener('click', goHome);

  updateBadges();
  renderList();
}
