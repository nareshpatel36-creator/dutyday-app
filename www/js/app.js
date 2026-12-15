(function () {
  const Store = window.DutyDay.Store;
  const Parsers = window.DutyDay.Parsers;
  const Reminders = window.DutyDay.Reminders;

  let state = Store.loadState();
  let selectedDate = Store.toISODate(new Date());
  let calCursor = Store.parseISODate(selectedDate);
  let activeTab = 'day';
  let importKindPref = 'auto';
  let schedView = 'classes';
  let todoFilter = 'pending';
  let deferredInstallPrompt = null;

  // Pending import workspace
  let pendingImport = {
    entries: [],
    kind: 'class',
    headers: null,
    mapping: null,
    rawRows: [],
    sheets: null
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function $(id) {
    return document.getElementById(id);
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  function applyTheme() {
    document.documentElement.classList.toggle('dark', state.theme === 'dark');
  }

  function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tabName}`));
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    if (tabName === 'day') renderDayTab();
    if (tabName === 'schedules') renderSchedulesTab();
    if (tabName === 'todo') renderTodoTab();
    if (tabName === 'profile') renderProfileTab();
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  function updateHeaderAndBadges() {
    const name = state.profile.name ? state.profile.name : 'Set profile name';
    const pendingTodos = state.todos.filter(t => !t.completed).length;
    $('header-subtitle').textContent = `${name} • ${state.classes.length} classes • ${state.exams.length} duties`;
    const badge = $('nav-todo-count');
    if (pendingTodos > 0) {
      badge.textContent = pendingTodos > 99 ? '99+' : String(pendingTodos);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
    const today = Store.toISODate(new Date());
    const dueToday = state.todos.some(t => !t.completed && t.date === today);
    $('notif-badge').classList.toggle('hidden', !dueToday);
  }

  // ---------------- DAY TAB ----------------
  function setSelectedDate(iso) {
    selectedDate = iso;
    calCursor = Store.parseISODate(iso);
    renderDayTab();
  }

  function getDateMarkers(iso) {
    const weekday = Store.getWeekdayName(iso);
    const hasMyLecture = state.classes.some(c => c.day === weekday && Store.isMine(c.faculty, state.profile));
    const dayExams = state.exams.filter(e => e.date === iso);
    const hasMyDuty = dayExams.some(e => Store.isMine(e.faculty, state.profile));
    const hasAnyExam = dayExams.length > 0;
    return { hasMyLecture, hasMyDuty, hasAnyExam };
  }

  function renderWeekStrip() {
    const wrap = $('week-strip');
    const center = Store.parseISODate(selectedDate);
    // Start week on Monday around selectedDate
    const dayIdx = (center.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const monday = new Date(center);
    monday.setDate(center.getDate() - dayIdx);
    const todayISO = Store.toISODate(new Date());

    let html = '';
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const iso = Store.toISODate(d);
      const marks = getDateMarkers(iso);
      const cls = [
        'week-day-btn',
        iso === selectedDate ? 'selected' : '',
        iso === todayISO ? 'today' : ''
      ].filter(Boolean).join(' ');
      html += `
        <button class="${cls}" type="button" data-pick-date="${iso}">
          <span class="wd-name">${Store.SHORT_DAYS[d.getDay()]}</span>
          <span class="wd-num">${d.getDate()}</span>
          <span class="wd-dots">
            ${marks.hasMyLecture ? '<i class="dot dot-lecture"></i>' : ''}
            ${marks.hasMyDuty ? '<i class="dot dot-my-duty"></i>' : (marks.hasAnyExam ? '<i class="dot dot-exam"></i>' : '')}
          </span>
        </button>`;
    }
    wrap.innerHTML = html;
  }

  function renderMonthCalendar() {
    const wrap = $('month-calendar-wrap');
    if (wrap.classList.contains('hidden')) return;

    const year = calCursor.getFullYear();
    const month = calCursor.getMonth();
    $('cal-month-title').textContent = calCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday start
    const gridStart = new Date(year, month, 1 - startOffset);
    const todayISO = Store.toISODate(new Date());

    let html = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = Store.toISODate(d);
      const marks = getDateMarkers(iso);
      const cls = [
        'cal-cell',
        d.getMonth() !== month ? 'other-month' : '',
        iso === selectedDate ? 'selected' : '',
        iso === todayISO ? 'today' : ''
      ].filter(Boolean).join(' ');

      html += `
        <button class="${cls}" type="button" data-pick-date="${iso}">
          <span>${d.getDate()}</span>
          <span class="cal-dots">
            ${marks.hasMyLecture ? '<i class="dot dot-lecture"></i>' : ''}
            ${marks.hasMyDuty ? '<i class="dot dot-my-duty"></i>' : ''}
            ${!marks.hasMyDuty && marks.hasAnyExam ? '<i class="dot dot-exam"></i>' : ''}
          </span>
        </button>`;
    }
    $('month-cal-grid').innerHTML = html;
  }

  function renderDayTab() {
    const weekday = Store.getWeekdayName(selectedDate);
    $('selected-date-input').value = selectedDate;
    $('selected-date-weekday').textContent = weekday;
    $('selected-date-label').textContent = Store.formatDisplayDate(selectedDate);

    renderWeekStrip();
    renderMonthCalendar();

    const showAllLectures = $('chk-show-all-lectures').checked;
    const allDayClasses = state.classes
      .filter(c => c.day === weekday)
      .sort((a, b) => Store.parseTimeMinutes(a.time) - Store.parseTimeMinutes(b.time));
    const myClasses = allDayClasses.filter(c => Store.isMine(c.faculty, state.profile));
    const displayClasses = showAllLectures ? allDayClasses : (state.profile.name ? myClasses : allDayClasses);

    const dayExams = state.exams
      .filter(e => e.date === selectedDate)
      .sort((a, b) => Store.parseTimeMinutes(a.time) - Store.parseTimeMinutes(b.time));
    const myDuties = dayExams.filter(e => Store.isMine(e.faculty, state.profile));
    const dayTodos = state.todos.filter(t => t.date === selectedDate);

    // Summary row
    $('day-summary-row').innerHTML = `
      <div class="summary-tile">
        <strong>${myClasses.length}</strong>
        <span>My Lectures</span>
      </div>
      <div class="summary-tile">
        <strong style="color:${myDuties.length ? 'var(--danger)' : 'var(--primary)'}">${myDuties.length}</strong>
        <span>My Duties (${dayExams.length} total)</span>
      </div>
      <div class="summary-tile">
        <strong>${dayTodos.filter(t => !t.completed).length}</strong>
        <span>Open Tasks</span>
      </div>
    `;

    // Lectures section
    const hasOverlapNote = state.profile.noteExamOverlap && dayExams.length > 0 && myClasses.length > 0;
    $('lectures-subtitle').textContent = hasOverlapNote
      ? `${weekday} timetable • Exam schedule active on this date`
      : `${weekday} recurring class schedule`;

    if (!displayClasses.length) {
      $('day-lectures-list').innerHTML = `<div class="empty-state">No ${showAllLectures ? '' : 'matching '}lectures scheduled on ${esc(weekday)}.${!showAllLectures && allDayClasses.length ? ` (${allDayClasses.length} department classes hidden — toggle "All Faculty" to view.)` : ''}</div>`;
    } else {
      $('day-lectures-list').innerHTML = displayClasses.map(c => {
        const mine = Store.isMine(c.faculty, state.profile);
        return `
          <article class="entry-card ${mine ? 'is-mine-lecture' : ''}">
            <div class="entry-top">
              <span class="entry-time">${esc(c.time || 'Time TBA')}</span>
              <div class="badge-row">
                ${mine ? '<span class="badge badge-primary">MY LECTURE</span>' : ''}
                ${c.batch ? `<span class="badge badge-accent">${esc(c.batch)}</span>` : ''}
              </div>
            </div>
            <h3 class="entry-subject">${esc(c.subject)}</h3>
            <div class="entry-meta">
              <span>Where: <strong>${esc(c.room || 'Room TBA')}</strong></span>
              <span>Faculty: <strong>${esc(c.faculty || 'TBA')}</strong></span>
            </div>
            <div class="entry-actions">
              <button class="btn-text" type="button" data-remind-entry="class" data-entry-id="${esc(c.id)}">+ Set To-Do / Reminder</button>
            </div>
          </article>
        `;
      }).join('');
    }

    // Exam & Supervision Roster section
    const q = $('roster-search-input').value.trim().toLowerCase();
    const filteredExams = q
      ? dayExams.filter(e =>
          `${e.faculty} ${e.room} ${e.subject} ${e.role} ${e.batch}`.toLowerCase().includes(q)
        )
      : dayExams;

    $('exams-subtitle').textContent = dayExams.length
      ? `${dayExams.length} supervision / exam ${dayExams.length === 1 ? 'duty' : 'duties'} on ${Store.formatDisplayDate(selectedDate)}`
      : 'No exam or supervision roster on this date';

    if (!filteredExams.length) {
      $('day-exams-list').innerHTML = `<div class="empty-state">${dayExams.length ? 'No supervision entries match your search.' : 'No exams or supervision duties scheduled for this date.'}</div>`;
    } else {
      const mineList = filteredExams.filter(e => Store.isMine(e.faculty, state.profile));
      const othersList = filteredExams.filter(e => !Store.isMine(e.faculty, state.profile));

      const renderExamCard = (e, mine) => `
        <article class="entry-card is-exam ${mine ? 'is-my-duty' : ''}">
          <div class="entry-top">
            <span class="entry-time">${esc(e.time || 'Session TBA')}</span>
            <div class="badge-row">
              ${mine ? '<span class="badge badge-mine">MY DUTY</span>' : ''}
              ${e.role ? `<span class="badge badge-warn">${esc(e.role)}</span>` : ''}
              ${e.batch ? `<span class="badge badge-primary">${esc(e.batch)}</span>` : ''}
            </div>
          </div>
          <h3 class="entry-subject">${esc(e.subject)}</h3>
          <div class="entry-meta">
            <span>Supervisor: <strong>${esc(e.faculty || 'Unassigned')}</strong></span>
            <span>Hall / Room: <strong>${esc(e.room || 'TBA')}</strong></span>
          </div>
          <div class="entry-actions">
            <button class="btn-text" type="button" data-remind-entry="exam" data-entry-id="${esc(e.id)}">+ Set Duty Reminder</button>
          </div>
        </article>
      `;

      let examHtml = '';
      if (mineList.length) {
        examHtml += `<div class="group-label">Your Supervision / Exam Duty (${mineList.length})</div>`;
        examHtml += mineList.map(e => renderExamCard(e, true)).join('');
      }
      if (othersList.length) {
        examHtml += `<div class="group-label">${mineList.length ? 'Other Faculty on Supervision & Exam Duty' : 'Faculty on Supervision & Exam Duty'} (${othersList.length})</div>`;
        examHtml += othersList.map(e => renderExamCard(e, false)).join('');
      }
      $('day-exams-list').innerHTML = examHtml;
    }

    // Tasks for selected date
    if (!dayTodos.length) {
      $('day-tasks-list').innerHTML = `<div class="empty-state">No tasks due on ${Store.formatDisplayDate(selectedDate)}. Tap "+ Add Task" to plan work.</div>`;
    } else {
      $('day-tasks-list').innerHTML = dayTodos.map(renderTodoCard).join('');
    }
  }

  // ---------------- UPLOAD TAB ----------------
  function setUploadProgress(visible, label = '', pct = 0) {
    const box = $('upload-progress-box');
    box.classList.toggle('hidden', !visible);
    if (visible) {
      $('upload-progress-label').textContent = label;
      $('upload-progress-pct').textContent = `${pct}%`;
      $('upload-progress-fill').style.width = `${pct}%`;
    }
  }

  function showImportPreview(parsed, rawText = '', sheets = null) {
    pendingImport = {
      entries: parsed.entries || [],
      kind: parsed.kind || 'class',
      headers: parsed.headers || null,
      mapping: parsed.mapping || null,
      rawRows: parsed.rawRows || [],
      sheets: sheets || null
    };

    if (rawText || sheets) {
      $('sheet-select-card').classList.remove('hidden');
      $('raw-extracted-text').value = rawText;
      $('raw-extract-details').classList.toggle('hidden', !rawText);

      const sheetSelect = $('sheet-select');
      if (sheets && Object.keys(sheets).length > 1) {
        sheetSelect.innerHTML = Object.keys(sheets)
          .map(name => `<option value="${esc(name)}">${esc(name)}</option>`)
          .join('');
        sheetSelect.classList.remove('hidden');
      } else {
        sheetSelect.classList.add('hidden');
      }
    } else {
      $('sheet-select-card').classList.add('hidden');
    }

    $('import-preview-card').classList.remove('hidden');
    $('preview-target-type').value = pendingImport.kind;
    renderColumnMapper();
    renderPreviewRows();
  }

  function renderColumnMapper() {
    const wrap = $('column-mapper-wrap');
    if (!pendingImport.headers || !pendingImport.headers.length) {
      wrap.classList.add('hidden');
      wrap.innerHTML = '';
      return;
    }
    wrap.classList.remove('hidden');
    const fields = [
      ['date', 'Date Column'],
      ['day', 'Day Column'],
      ['time', 'Time / Slot'],
      ['subject', 'Subject / Exam'],
      ['room', 'Hall / Room'],
      ['batch', 'Batch / Session'],
      ['faculty', 'Faculty / Supervisor'],
      ['role', 'Duty Role']
    ];
    const options = `<option value="">-- None --</option>` +
      pendingImport.headers.map((h, i) => `<option value="${i}">${esc(h || 'Col ' + (i + 1))}</option>`).join('');

    wrap.innerHTML = fields.map(([key, label]) => {
      const val = pendingImport.mapping[key] !== undefined ? String(pendingImport.mapping[key]) : '';
      return `
        <label class="field">
          <span>${label}</span>
          <select class="select-input map-select" data-map-field="${key}">
            ${options.replace(`value="${val}"`, `value="${val}" selected`)}
          </select>
        </label>
      `;
    }).join('');
  }

  function renderPreviewRows() {
    $('preview-count').textContent = String(pendingImport.entries.length);
    const kind = $('preview-target-type').value;
    $('preview-kind-note').textContent = kind === 'exam'
      ? 'Each entry needs a Date (YYYY-MM-DD), Subject, Hall, and Supervisor.'
      : 'Each entry uses a Weekday (Monday–Saturday), Time, Subject, and Room.';

    if (!pendingImport.entries.length) {
      $('preview-rows-list').innerHTML = `<div class="empty-state">No structured rows detected yet. You can edit the raw text above or add entries manually.</div>`;
      return;
    }

    $('preview-rows-list').innerHTML = pendingImport.entries.map((item, idx) => `
      <div class="preview-row-card" data-preview-idx="${idx}">
        <div class="entry-top">
          <strong style="font-size:12px;color:var(--text-muted)">Row #${idx + 1}</strong>
          <button class="btn-text btn-text-danger" type="button" data-remove-preview="${idx}">Remove</button>
        </div>
        <div class="preview-row-grid">
          <input type="text" data-pfield="${kind === 'exam' ? 'date' : 'day'}" value="${esc(kind === 'exam' ? item.date : item.day)}" placeholder="${kind === 'exam' ? 'YYYY-MM-DD' : 'Monday'}" />
          <input type="text" data-pfield="time" value="${esc(item.time)}" placeholder="Time (e.g. 10:00-13:00)" />
          <input type="text" data-pfield="subject" value="${esc(item.subject)}" placeholder="Subject / Exam" />
          <input type="text" data-pfield="room" value="${esc(item.room)}" placeholder="Room / Hall" />
          <input type="text" data-pfield="faculty" value="${esc(item.faculty)}" placeholder="Faculty / Supervisor" />
          <input type="text" data-pfield="${kind === 'exam' ? 'role' : 'batch'}" value="${esc(kind === 'exam' ? item.role : item.batch)}" placeholder="${kind === 'exam' ? 'Role (Supervisor)' : 'Batch / Class'}" />
        </div>
      </div>
    `).join('');
  }

  async function handleFileUpload(file) {
    if (!file) return;
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.json')) {
        const text = await file.text();
        const data = JSON.parse(text);
        if (Array.isArray(data.classes) || Array.isArray(data.exams)) {
          importJsonBackup(data);
          return;
        }
        if (Array.isArray(data)) {
          showImportPreview({ kind: importKindPref === 'auto' ? 'exam' : importKindPref, entries: data });
          return;
        }
      }

      if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt')) {
        setUploadProgress(true, 'Parsing text table...', 60);
        const text = await file.text();
        const rows = Parsers.textToRows(text);
        const parsed = Parsers.parseRowsToSchedule(rows, importKindPref);
        setUploadProgress(false);
        showImportPreview(parsed, text);
        return;
      }

      if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
        const wbData = await Parsers.parseExcelFile(file, (lbl, pct) => setUploadProgress(true, lbl, pct));
        setUploadProgress(false);
        const firstSheet = wbData.sheetNames[0];
        const rows = wbData.sheets[firstSheet] || [];
        const parsed = Parsers.parseRowsToSchedule(rows, importKindPref);
        showImportPreview(parsed, '', wbData.sheets);
        return;
      }

      if (name.endsWith('.pdf')) {
        const extracted = await Parsers.parsePdfFile(file, (lbl, pct) => setUploadProgress(true, lbl, pct));
        setUploadProgress(false);
        const rows = Parsers.textToRows(extracted);
        const parsed = Parsers.parseRowsToSchedule(rows, importKindPref);
        showImportPreview(parsed, extracted);
        return;
      }

      if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(name)) {
        const ocrText = await Parsers.parseImageFile(file, (lbl, pct) => setUploadProgress(true, lbl, pct));
        setUploadProgress(false);
        const rows = Parsers.textToRows(ocrText);
        const parsed = Parsers.parseRowsToSchedule(rows, importKindPref);
        showImportPreview(parsed, ocrText);
        return;
      }

      showToast('Unsupported file format.');
    } catch (err) {
      setUploadProgress(false);
      console.error(err);
      showToast(err.message || 'Could not parse file.');
    }
  }

  async function downloadTextFile(filename, content, mime = 'text/plain') {
    const blob = new Blob([content], { type: mime });
    if (window.Capacitor && navigator.share && navigator.canShare) {
      try {
        const file = new File([blob], filename, { type: mime });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return;
        }
      } catch (_) {
        // Fall through to anchor download if share cancelled or unsupported
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------------- SCHEDULES TAB ----------------
  function renderSchedulesTab() {
    const q = $('sched-search-input').value.trim().toLowerCase();
    const onlyMine = $('chk-sched-only-mine').checked;
    const container = $('schedules-list-container');

    if (schedView === 'classes') {
      const dayOrder = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 };
      const items = state.classes
        .filter(c => {
          if (onlyMine && !Store.isMine(c.faculty, state.profile)) return false;
          if (!q) return true;
          return `${c.day} ${c.subject} ${c.room} ${c.batch} ${c.faculty} ${c.time}`.toLowerCase().includes(q);
        })
        .sort((a, b) => (dayOrder[a.day] || 9) - (dayOrder[b.day] || 9) || Store.parseTimeMinutes(a.time) - Store.parseTimeMinutes(b.time));

      if (!items.length) {
        container.innerHTML = `<div class="empty-state">No class timetable entries found. Upload a timetable or tap "+ Add Entry".</div>`;
        return;
      }

      container.innerHTML = items.map(c => {
        const mine = Store.isMine(c.faculty, state.profile);
        return `
          <article class="entry-card ${mine ? 'is-mine-lecture' : ''}">
            <div class="entry-top">
              <span class="entry-time">${esc(c.day)} • ${esc(c.time)}</span>
              <div class="badge-row">
                ${mine ? '<span class="badge badge-primary">MINE</span>' : ''}
                ${c.batch ? `<span class="badge badge-accent">${esc(c.batch)}</span>` : ''}
              </div>
            </div>
            <h3 class="entry-subject">${esc(c.subject)}</h3>
            <div class="entry-meta">
              <span>Room: <strong>${esc(c.room || 'TBA')}</strong></span>
              <span>Faculty: <strong>${esc(c.faculty || 'TBA')}</strong></span>
            </div>
            <div class="entry-actions">
              <button class="btn-text" type="button" data-edit-entry="class" data-id="${esc(c.id)}">Edit</button>
              <button class="btn-text btn-text-danger" type="button" data-del-entry="class" data-id="${esc(c.id)}">Delete</button>
            </div>
          </article>
        `;
      }).join('');
    } else {
      const items = state.exams
        .filter(e => {
          if (onlyMine && !Store.isMine(e.faculty, state.profile)) return false;
          if (!q) return true;
          return `${e.date} ${e.subject} ${e.room} ${e.batch} ${e.faculty} ${e.role} ${e.time}`.toLowerCase().includes(q);
        })
        .sort((a, b) => (a.date || '').localeCompare(b.date || '') || Store.parseTimeMinutes(a.time) - Store.parseTimeMinutes(b.time));

      if (!items.length) {
        container.innerHTML = `<div class="empty-state">No exam or supervision entries found. Upload an exam roster or tap "+ Add Entry".</div>`;
        return;
      }

      container.innerHTML = items.map(e => {
        const mine = Store.isMine(e.faculty, state.profile);
        return `
          <article class="entry-card is-exam ${mine ? 'is-my-duty' : ''}">
            <div class="entry-top">
              <span class="entry-time">${e.date ? Store.formatDisplayDate(e.date) : 'Date TBA'} • ${esc(e.time)}</span>
              <div class="badge-row">
                ${mine ? '<span class="badge badge-mine">MY DUTY</span>' : ''}
                ${e.role ? `<span class="badge badge-warn">${esc(e.role)}</span>` : ''}
              </div>
            </div>
            <h3 class="entry-subject">${esc(e.subject)}</h3>
            <div class="entry-meta">
              <span>Supervisor: <strong>${esc(e.faculty || 'TBA')}</strong></span>
              <span>Hall: <strong>${esc(e.room || 'TBA')}</strong></span>
            </div>
            <div class="entry-actions">
              <button class="btn-text" type="button" data-jump-date="${esc(e.date)}">View Date</button>
              <button class="btn-text" type="button" data-edit-entry="exam" data-id="${esc(e.id)}">Edit</button>
              <button class="btn-text btn-text-danger" type="button" data-del-entry="exam" data-id="${esc(e.id)}">Delete</button>
            </div>
          </article>
        `;
      }).join('');
    }
  }

  // ---------------- TO-DO TAB ----------------
  function renderTodoCard(t) {
    const prioClass = t.priority === 'high' ? 'badge-mine' : (t.priority === 'medium' ? 'badge-warn' : 'badge-success');
    return `
      <div class="todo-card ${t.completed ? 'done' : ''}">
        <input class="todo-check" type="checkbox" ${t.completed ? 'checked' : ''} data-toggle-todo="${esc(t.id)}" aria-label="Mark completed" />
        <div class="todo-body">
          <div class="entry-top">
            <span class="badge ${prioClass}">${esc((t.priority || 'medium').toUpperCase())}</span>
            <span class="badge badge-primary">${esc(t.category || 'General')}</span>
          </div>
          <p class="todo-title-text">${esc(t.title)}</p>
          <div class="entry-meta">
            ${t.date ? `<span>Due: <strong>${Store.formatDisplayDate(t.date)}${t.time ? ' ' + esc(t.time) : ''}</strong></span>` : '<span>No due date</span>'}
            ${t.remindMinutes && t.remindMinutes !== 'none' ? `<span>Alert: <strong>${t.remindMinutes === '0' ? 'At time' : t.remindMinutes + 'm before'}</strong></span>` : ''}
          </div>
          ${t.notes ? `<p class="todo-notes">${esc(t.notes)}</p>` : ''}
          <div class="entry-actions">
            <button class="btn-text" type="button" data-edit-todo="${esc(t.id)}">Edit</button>
            <button class="btn-text btn-text-danger" type="button" data-del-todo="${esc(t.id)}">Delete</button>
          </div>
        </div>
      </div>
    `;
  }

  function updateNotificationStatusLabel() {
    const el = $('notif-permission-text');
    if (!('Notification' in window)) {
      el.textContent = 'Browser Alerts: Not supported (use .ICS export)';
      return;
    }
    const perm = Notification.permission;
    el.textContent = perm === 'granted'
      ? 'Browser Alerts: Active'
      : (perm === 'denied' ? 'Browser Alerts: Blocked in browser settings' : 'Browser Alerts: Not enabled yet');
  }

  function renderTodoTab() {
    updateNotificationStatusLabel();
    const today = Store.toISODate(new Date());

    // Suggestions
    const suggestions = Reminders.getSmartSuggestions(state);
    const sugCard = $('suggested-reminders-card');
    if (suggestions.length) {
      sugCard.classList.remove('hidden');
      $('suggested-reminders-list').innerHTML = suggestions.map((s, i) => `
        <div class="preview-row-card">
          <strong style="font-size:13.5px">${esc(s.title)}</strong>
          <div class="entry-top">
            <span class="muted-text" style="margin:0">${Store.formatDisplayDate(s.date)} • ${esc(s.time)}</span>
            <button class="btn-sm btn-primary" type="button" data-accept-suggestion="${i}">+ Add Task</button>
          </div>
        </div>
      `).join('');
      sugCard._suggestions = suggestions;
    } else {
      sugCard.classList.add('hidden');
    }

    const filtered = state.todos
      .filter(t => {
        if (todoFilter === 'pending') return !t.completed;
        if (todoFilter === 'today') return !t.completed && t.date === today;
        if (todoFilter === 'high') return !t.completed && t.priority === 'high';
        if (todoFilter === 'completed') return t.completed;
        return true;
      })
      .sort((a, b) => Number(a.completed) - Number(b.completed) || (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '').localeCompare(b.time || ''));

    if (!filtered.length) {
      $('todo-list-container').innerHTML = `<div class="empty-state">No tasks in this view. Tap "+ New Task" to create a reminder.</div>`;
    } else {
      $('todo-list-container').innerHTML = filtered.map(renderTodoCard).join('');
    }
  }

  // ---------------- PROFILE TAB ----------------
  function renderProfileTab() {
    $('prof-name').value = state.profile.name || '';
    $('prof-aliases').value = state.profile.aliases || '';
    $('prof-dept').value = state.profile.department || '';
    $('prof-lecture-lead').value = String(state.profile.lectureLeadMinutes ?? 15);
    $('prof-exam-lead').value = String(state.profile.examLeadMinutes ?? 60);
    $('prof-hide-classes-on-exam').checked = Boolean(state.profile.noteExamOverlap);
  }

  function importJsonBackup(data) {
    state = {
      version: 1,
      theme: data.theme || state.theme,
      profile: Object.assign({}, state.profile, data.profile || {}),
      classes: Array.isArray(data.classes) ? data.classes : state.classes,
      exams: Array.isArray(data.exams) ? data.exams : state.exams,
      todos: Array.isArray(data.todos) ? data.todos : state.todos,
      firedScheduleReminders: data.firedScheduleReminders || {}
    };
    Store.saveState(state);
    applyTheme();
    updateHeaderAndBadges();
    renderDayTab();
    showToast('Backup restored successfully!');
    switchTab('day');
  }

  // ---------------- MODALS ----------------
  function openTodoModal(todo = null, defaultDate = '') {
    $('modal-todo-title').textContent = todo ? 'Edit Task / Reminder' : 'New Task / Reminder';
    $('todo-id').value = todo ? todo.id : '';
    $('todo-title').value = todo ? todo.title : '';
    $('todo-date').value = todo ? (todo.date || '') : (defaultDate || selectedDate);
    $('todo-time').value = todo ? (todo.time || '') : '09:00';
    $('todo-category').value = todo ? (todo.category || 'Exam Duty') : 'Exam Duty';
    $('todo-priority').value = todo ? (todo.priority || 'medium') : 'medium';
    $('todo-remind').value = todo ? String(todo.remindMinutes ?? '15') : '15';
    $('todo-notes').value = todo ? (todo.notes || '') : '';
    openModal('modal-todo');
  }

  function syncEntryModalKind() {
    const kind = $('entry-kind').value;
    $('entry-day-wrap').classList.toggle('hidden', kind === 'exam');
    $('entry-date-wrap').classList.toggle('hidden', kind !== 'exam');
    $('entry-batch-label').textContent = kind === 'exam' ? 'Session / Exam Batch' : 'Class / Batch';
    $('entry-role-wrap').classList.toggle('hidden', kind !== 'exam');
  }

  function openEntryModal(kind = 'class', entry = null) {
    $('modal-entry-title').textContent = entry ? 'Edit Schedule Entry' : 'Add Schedule Entry';
    $('entry-id').value = entry ? entry.id : '';
    $('entry-kind').value = kind;
    $('entry-day').value = entry && entry.day ? entry.day : Store.getWeekdayName(selectedDate);
    $('entry-date').value = entry && entry.date ? entry.date : selectedDate;
    $('entry-time').value = entry ? (entry.time || '') : '';
    $('entry-subject').value = entry ? (entry.subject || '') : '';
    $('entry-room').value = entry ? (entry.room || '') : '';
    $('entry-batch').value = entry ? (entry.batch || '') : '';
    $('entry-faculty').value = entry ? (entry.faculty || '') : (state.profile.name || '');
    $('entry-role').value = entry ? (entry.role || '') : 'Supervisor';
    syncEntryModalKind();
    openModal('modal-entry');
  }

  // ---------------- EVENTS & INIT ----------------
  function bindEvents() {
    // Navigation tabs
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Theme toggle
    $('btn-theme-toggle').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      Store.saveState(state);
      applyTheme();
    });

    // Notification bell jumps to To-Do tab & requests permission
    $('btn-notif-bell').addEventListener('click', () => {
      switchTab('todo');
      Reminders.checkDueReminders(state, showInAppBanner);
    });

    $('btn-dismiss-banner').addEventListener('click', () => {
      $('reminder-banner').classList.add('hidden');
    });

    // PWA install button
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredInstallPrompt = e;
      $('btn-install-pwa').classList.remove('hidden');
    });

    $('btn-install-pwa').addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      $('btn-install-pwa').classList.add('hidden');
    });

    // Day Tab date controls
    $('btn-prev-day').addEventListener('click', () => setSelectedDate(Store.addDaysISO(selectedDate, -1)));
    $('btn-next-day').addEventListener('click', () => setSelectedDate(Store.addDaysISO(selectedDate, 1)));
    $('selected-date-input').addEventListener('change', e => {
      if (e.target.value) setSelectedDate(e.target.value);
    });

    document.querySelectorAll('[data-quick-date]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.quickDate;
        const today = Store.toISODate(new Date());
        if (mode === 'today') setSelectedDate(today);
        if (mode === 'tomorrow') setSelectedDate(Store.addDaysISO(today, 1));
        if (mode === 'next-exam') {
          const upcoming = state.exams
            .filter(e => e.date >= today)
            .sort((a, b) => a.date.localeCompare(b.date));
          if (upcoming.length) setSelectedDate(upcoming[0].date);
          else showToast('No upcoming exam dates found.');
        }
      });
    });

    $('btn-toggle-calendar').addEventListener('click', () => {
      const wrap = $('month-calendar-wrap');
      wrap.classList.toggle('hidden');
      $('btn-toggle-calendar').textContent = wrap.classList.contains('hidden') ? 'Month View' : 'Hide Calendar';
      renderMonthCalendar();
    });

    $('btn-cal-prev').addEventListener('click', () => {
      calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() - 1, 1);
      renderMonthCalendar();
    });

    $('btn-cal-next').addEventListener('click', () => {
      calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 1);
      renderMonthCalendar();
    });

    $('tab-day').addEventListener('click', e => {
      const pick = e.target.closest('[data-pick-date]');
      if (pick) {
        setSelectedDate(pick.dataset.pickDate);
        return;
      }
      const remBtn = e.target.closest('[data-remind-entry]');
      if (remBtn) {
        const kind = remBtn.dataset.remindEntry;
        const id = remBtn.dataset.entryId;
        const entry = (kind === 'exam' ? state.exams : state.classes).find(x => x.id === id);
        if (entry) {
          openTodoModal({
            id: '',
            title: kind === 'exam'
              ? `${entry.role || 'Exam Duty'} (${entry.room}) — ${entry.subject}`
              : `Lecture Prep: ${entry.subject} (${entry.room})`,
            date: kind === 'exam' ? entry.date : selectedDate,
            time: Store.extractStartTimeHHMM(entry.time) || '09:00',
            category: kind === 'exam' ? 'Exam Duty' : 'Lecture Prep',
            priority: kind === 'exam' ? 'high' : 'medium',
            remindMinutes: kind === 'exam' ? 30 : 15,
            notes: `${entry.time || ''} • ${entry.faculty || ''}`
          });
        }
      }
    });

    $('chk-show-all-lectures').addEventListener('change', renderDayTab);
    $('roster-search-input').addEventListener('input', renderDayTab);
    $('btn-add-task-for-date').addEventListener('click', () => openTodoModal(null, selectedDate));

    // Upload Tab
    document.querySelectorAll('[data-import-kind]').forEach(btn => {
      btn.addEventListener('click', () => {
        importKindPref = btn.dataset.importKind;
        document.querySelectorAll('[data-import-kind]').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

    const dz = $('upload-dropzone');
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', e => {
      e.preventDefault();
      dz.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFileUpload(e.dataTransfer.files[0]);
      }
    });

    $('timetable-file-input').addEventListener('change', e => {
      if (e.target.files && e.target.files[0]) {
        handleFileUpload(e.target.files[0]);
        e.target.value = '';
      }
    });

    $('btn-parse-text').addEventListener('click', () => {
      const txt = $('paste-schedule-input').value.trim();
      if (!txt) return showToast('Paste some schedule lines first.');
      const rows = Parsers.textToRows(txt);
      const parsed = Parsers.parseRowsToSchedule(rows, importKindPref);
      showImportPreview(parsed, txt);
    });

    $('btn-reparse-raw').addEventListener('click', () => {
      const txt = $('raw-extracted-text').value.trim();
      const rows = Parsers.textToRows(txt);
      const parsed = Parsers.parseRowsToSchedule(rows, importKindPref);
      showImportPreview(parsed, txt, pendingImport.sheets);
    });

    $('sheet-select').addEventListener('change', e => {
      const name = e.target.value;
      if (pendingImport.sheets && pendingImport.sheets[name]) {
        const parsed = Parsers.parseRowsToSchedule(pendingImport.sheets[name], importKindPref);
        showImportPreview(parsed, '', pendingImport.sheets);
        $('sheet-select').value = name;
      }
    });

    $('preview-target-type').addEventListener('change', () => {
      pendingImport.kind = $('preview-target-type').value;
      renderPreviewRows();
    });

    $('column-mapper-wrap').addEventListener('change', e => {
      const sel = e.target.closest('.map-select');
      if (!sel) return;
      const field = sel.dataset.mapField;
      if (sel.value === '') delete pendingImport.mapping[field];
      else pendingImport.mapping[field] = parseInt(sel.value, 10);
      const remapped = Parsers.applyMappingToRows(pendingImport.rawRows, pendingImport.mapping, $('preview-target-type').value);
      pendingImport.entries = remapped.entries;
      renderPreviewRows();
    });

    $('preview-rows-list').addEventListener('input', e => {
      const card = e.target.closest('.preview-row-card');
      if (!card) return;
      const idx = parseInt(card.dataset.previewIdx, 10);
      const field = e.target.dataset.pfield;
      if (pendingImport.entries[idx] && field) {
        pendingImport.entries[idx][field] = e.target.value;
      }
    });

    $('preview-rows-list').addEventListener('click', e => {
      const rm = e.target.closest('[data-remove-preview]');
      if (!rm) return;
      const idx = parseInt(rm.dataset.removePreview, 10);
      pendingImport.entries.splice(idx, 1);
      renderPreviewRows();
    });

    $('btn-cancel-import').addEventListener('click', () => {
      $('import-preview-card').classList.add('hidden');
      $('sheet-select-card').classList.add('hidden');
      pendingImport.entries = [];
    });

    $('btn-confirm-import').addEventListener('click', () => {
      const targetKind = $('preview-target-type').value;
      const mode = document.querySelector('input[name="import-merge-mode"]:checked').value;
      const valid = pendingImport.entries.filter(e => e.subject || e.faculty || e.room);
      if (!valid.length) return showToast('No valid entries to save.');

      if (targetKind === 'class') {
        const formatted = valid.map(e => ({
          id: Store.uid('cls'),
          day: Store.normalizeDayName(e.day) || (e.date ? Store.getWeekdayName(e.date) : 'Monday'),
          time: e.time || '',
          subject: e.subject || 'Lecture',
          room: e.room || '',
          batch: e.batch || '',
          faculty: e.faculty || ''
        }));
        state.classes = mode === 'replace' ? formatted : state.classes.concat(formatted);
      } else {
        const formatted = valid.map(e => ({
          id: Store.uid('exm'),
          date: Parsers.normalizeDateString(e.date) || selectedDate,
          time: e.time || '',
          subject: e.subject || 'Exam',
          room: e.room || '',
          batch: e.batch || '',
          faculty: e.faculty || '',
          role: e.role || 'Supervisor'
        }));
        state.exams = mode === 'replace' ? formatted : state.exams.concat(formatted);
      }

      Store.saveState(state);
      updateHeaderAndBadges();
      $('import-preview-card').classList.add('hidden');
      $('sheet-select-card').classList.add('hidden');
      showToast(`Saved ${valid.length} ${targetKind === 'exam' ? 'exam/supervision' : 'class'} entries!`);
      switchTab('day');
    });

    $('btn-load-demo').addEventListener('click', () => {
      state = Store.createDemoData();
      Store.saveState(state);
      updateHeaderAndBadges();
      showToast('Demo timetable & exam roster loaded!');
      switchTab('day');
    });

    $('btn-dl-class-tpl').addEventListener('click', () => {
      const csv = 'Day,Time,Subject,Room,Batch,Faculty\nMonday,09:00 - 10:00,Operating Systems,Room 302,TY-CS A,Prof. A. Sharma\nTuesday,10:00 - 11:00,Data Structures,Room 204,SY-CS A,Prof. A. Sharma\n';
      downloadTextFile('class-timetable-template.csv', csv, 'text/csv');
    });

    $('btn-dl-exam-tpl').addEventListener('click', () => {
      const today = Store.toISODate(new Date());
      const csv = `Date,Time,Subject,Hall,Supervisor,Role,Session\n${today},10:00 - 13:00,Data Structures (Sem III),Hall 204,Prof. A. Sharma,Senior Supervisor,Morning\n${today},10:00 - 13:00,Discrete Math (Sem III),Hall 101,Dr. K. Patel,Supervisor,Morning\n`;
      downloadTextFile('exam-supervision-template.csv', csv, 'text/csv');
    });

    // Schedules Tab
    document.querySelectorAll('[data-sched-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        schedView = btn.dataset.schedView;
        document.querySelectorAll('[data-sched-view]').forEach(b => b.classList.toggle('active', b === btn));
        renderSchedulesTab();
      });
    });
    $('sched-search-input').addEventListener('input', renderSchedulesTab);
    $('chk-sched-only-mine').addEventListener('change', renderSchedulesTab);
    $('btn-quick-add-entry').addEventListener('click', () => openEntryModal(schedView === 'exams' ? 'exam' : 'class'));

    $('schedules-list-container').addEventListener('click', e => {
      const jump = e.target.closest('[data-jump-date]');
      if (jump && jump.dataset.jumpDate) {
        setSelectedDate(jump.dataset.jumpDate);
        switchTab('day');
        return;
      }
      const editBtn = e.target.closest('[data-edit-entry]');
      if (editBtn) {
        const kind = editBtn.dataset.editEntry;
        const item = (kind === 'exam' ? state.exams : state.classes).find(x => x.id === editBtn.dataset.id);
        if (item) openEntryModal(kind, item);
        return;
      }
      const delBtn = e.target.closest('[data-del-entry]');
      if (delBtn) {
        const kind = delBtn.dataset.delEntry;
        const id = delBtn.dataset.id;
        if (kind === 'exam') state.exams = state.exams.filter(x => x.id !== id);
        else state.classes = state.classes.filter(x => x.id !== id);
        Store.saveState(state);
        updateHeaderAndBadges();
        renderSchedulesTab();
        showToast('Entry deleted');
      }
    });

    // To-Do Tab & Day Tasks delegation
    $('btn-new-todo').addEventListener('click', () => openTodoModal(null, selectedDate));
    document.querySelectorAll('[data-todo-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        todoFilter = btn.dataset.todoFilter;
        document.querySelectorAll('[data-todo-filter]').forEach(b => b.classList.toggle('active', b === btn));
        renderTodoTab();
      });
    });

    $('btn-enable-notifs').addEventListener('click', async () => {
      const res = await Reminders.requestNotificationPermission();
      updateNotificationStatusLabel();
      if (res === 'granted') {
        showToast('Browser notifications enabled!');
        Reminders.sendAlert('DutyDay Alerts Active', 'You will receive reminders for upcoming lectures, exam duties, and tasks.', showInAppBanner);
      } else {
        showToast('Permission not granted — you can still use Export .ICS Calendar.');
      }
    });

    $('btn-export-ics').addEventListener('click', () => {
      const ics = Reminders.generateICS(state);
      downloadTextFile('dutyday-schedule-reminders.ics', ics, 'text/calendar');
      showToast('Calendar (.ics) exported! Open it on your phone to add native alarms.');
    });

    $('suggested-reminders-list').addEventListener('click', e => {
      const btn = e.target.closest('[data-accept-suggestion]');
      if (!btn) return;
      const list = $('suggested-reminders-card')._suggestions || [];
      const sug = list[parseInt(btn.dataset.acceptSuggestion, 10)];
      if (!sug) return;
      state.todos.push(Object.assign({ id: Store.uid('todo'), completed: false, firedAt: null }, sug));
      Store.saveState(state);
      updateHeaderAndBadges();
      renderTodoTab();
      showToast('Added to To-Do list!');
    });

    function handleTodoListClick(e) {
      const chk = e.target.closest('[data-toggle-todo]');
      if (chk) {
        const t = state.todos.find(x => x.id === chk.dataset.toggleTodo);
        if (t) {
          t.completed = chk.checked;
          Store.saveState(state);
          updateHeaderAndBadges();
          if (activeTab === 'day') renderDayTab();
          if (activeTab === 'todo') renderTodoTab();
        }
        return;
      }
      const editBtn = e.target.closest('[data-edit-todo]');
      if (editBtn) {
        const t = state.todos.find(x => x.id === editBtn.dataset.editTodo);
        if (t) openTodoModal(t);
        return;
      }
      const delBtn = e.target.closest('[data-del-todo]');
      if (delBtn) {
        state.todos = state.todos.filter(x => x.id !== delBtn.dataset.delTodo);
        Store.saveState(state);
        updateHeaderAndBadges();
        if (activeTab === 'day') renderDayTab();
        if (activeTab === 'todo') renderTodoTab();
        showToast('Task deleted');
      }
    }

    $('todo-list-container').addEventListener('click', handleTodoListClick);
    $('day-tasks-list').addEventListener('click', handleTodoListClick);

    // Modals
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      bd.addEventListener('click', e => {
        if (e.target === bd) closeModal(bd.id);
      });
    });

    $('todo-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('todo-id').value;
      const payload = {
        id: id || Store.uid('todo'),
        title: $('todo-title').value.trim(),
        date: $('todo-date').value,
        time: $('todo-time').value,
        category: $('todo-category').value,
        priority: $('todo-priority').value,
        remindMinutes: $('todo-remind').value,
        notes: $('todo-notes').value.trim(),
        completed: false,
        firedAt: null
      };
      if (id) {
        const idx = state.todos.findIndex(t => t.id === id);
        if (idx !== -1) {
          payload.completed = state.todos[idx].completed;
          state.todos[idx] = payload;
        }
      } else {
        state.todos.push(payload);
      }
      Store.saveState(state);
      closeModal('modal-todo');
      updateHeaderAndBadges();
      if (activeTab === 'day') renderDayTab();
      if (activeTab === 'todo') renderTodoTab();
      showToast('Task saved!');
    });

    $('entry-kind').addEventListener('change', syncEntryModalKind);
    $('entry-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('entry-id').value;
      const kind = $('entry-kind').value;
      if (kind === 'class') {
        const item = {
          id: id || Store.uid('cls'),
          day: $('entry-day').value,
          time: $('entry-time').value.trim(),
          subject: $('entry-subject').value.trim(),
          room: $('entry-room').value.trim(),
          batch: $('entry-batch').value.trim(),
          faculty: $('entry-faculty').value.trim()
        };
        const idx = id ? state.classes.findIndex(c => c.id === id) : -1;
        if (idx !== -1) state.classes[idx] = item;
        else state.classes.push(item);
      } else {
        const item = {
          id: id || Store.uid('exm'),
          date: $('entry-date').value || selectedDate,
          time: $('entry-time').value.trim(),
          subject: $('entry-subject').value.trim(),
          room: $('entry-room').value.trim(),
          batch: $('entry-batch').value.trim(),
          faculty: $('entry-faculty').value.trim(),
          role: $('entry-role').value.trim() || 'Supervisor'
        };
        const idx = id ? state.exams.findIndex(x => x.id === id) : -1;
        if (idx !== -1) state.exams[idx] = item;
        else state.exams.push(item);
      }
      Store.saveState(state);
      closeModal('modal-entry');
      updateHeaderAndBadges();
      if (activeTab === 'schedules') renderSchedulesTab();
      if (activeTab === 'day') renderDayTab();
      showToast('Schedule entry saved!');
    });

    // Profile Tab
    $('profile-form').addEventListener('submit', e => {
      e.preventDefault();
      state.profile = {
        name: $('prof-name').value.trim(),
        aliases: $('prof-aliases').value.trim(),
        department: $('prof-dept').value.trim(),
        lectureLeadMinutes: parseInt($('prof-lecture-lead').value, 10),
        examLeadMinutes: parseInt($('prof-exam-lead').value, 10),
        noteExamOverlap: $('prof-hide-classes-on-exam').checked
      };
      Store.saveState(state);
      updateHeaderAndBadges();
      showToast('Profile saved! Schedules updated.');
    });

    $('btn-export-backup').addEventListener('click', () => {
      downloadTextFile(`dutyday-backup-${Store.toISODate(new Date())}.json`, JSON.stringify(state, null, 2), 'application/json');
      showToast('JSON backup downloaded.');
    });

    $('input-import-backup').addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        importJsonBackup(data);
      } catch (err) {
        showToast('Invalid JSON backup file.');
      }
      e.target.value = '';
    });

    $('btn-reset-demo').addEventListener('click', () => {
      if (!confirm('Replace current schedules with sample demo data?')) return;
      state = Store.createDemoData();
      Store.saveState(state);
      updateHeaderAndBadges();
      renderDayTab();
      renderProfileTab();
      showToast('Demo data restored.');
    });

    $('btn-clear-all').addEventListener('click', () => {
      if (!confirm('Clear all timetables, exam duties, and tasks?')) return;
      state.classes = [];
      state.exams = [];
      state.todos = [];
      state.firedScheduleReminders = {};
      Store.saveState(state);
      updateHeaderAndBadges();
      renderDayTab();
      showToast('All schedule data cleared.');
    });
  }

  function showInAppBanner(title, text) {
    $('reminder-banner-title').textContent = title;
    $('reminder-banner-text').textContent = text;
    $('reminder-banner').classList.remove('hidden');
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.Capacitor) {
      navigator.serviceWorker.register('./sw.js').catch(err => {
        console.warn('SW registration skipped:', err);
      });
    }
  }

  function init() {
    applyTheme();
    bindEvents();
    updateHeaderAndBadges();
    renderDayTab();
    registerServiceWorker();
    Reminders.checkDueReminders(state, showInAppBanner);
    setInterval(() => Reminders.checkDueReminders(state, showInAppBanner), 30000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
