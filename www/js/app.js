(function () {
  const Store = window.DutyDay.Store;
  const Parsers = window.DutyDay.Parsers;
  const Reminders = window.DutyDay.Reminders;

  let state = Store.loadState();
  let activeView = 'home';
  let uploadReturnView = 'exam';
  let homeDate = Store.toISODate(new Date());
  let examFilter = 'upcoming';
  let classDayFilter = 'today';
  let personalFilter = 'pending';
  let importKindPref = 'auto';
  let deferredInstallPrompt = null;

  let pendingImport = {
    entries: [],
    kind: 'exam',
    headers: null,
    mapping: null,
    rawRows: [],
    sheets: null
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function applyTheme() {
    document.documentElement.classList.toggle('dark', state.theme === 'dark');
  }

  const VIEW_META = {
    home: { title: 'Exam & Class Hub', sub: 'Tap any square to open' },
    exam: { title: '1. Exam Schedule', sub: 'Date, Type & Session' },
    class: { title: '2. Class Time Table', sub: 'Day, Time, Branch, Lecture / Lab' },
    college: { title: '3. College Reminders', sub: 'Forms, Vacations, Sem & Mid Exam' },
    personal: { title: '4. Personal Reminders', sub: 'Tasks & Quick Alerts' },
    upload: { title: 'Upload Schedule', sub: 'Excel, CSV, PDF, Photo or Text' },
    settings: { title: 'Settings & Alerts', sub: 'Times, Calendar Sync & Backup' }
  };

  function openView(viewName) {
    activeView = viewName;
    document.querySelectorAll('.view-panel').forEach(p => p.classList.toggle('active', p.id === `view-${viewName}`));

    const isHome = viewName === 'home';
    $('btn-back-home').classList.toggle('hidden', isHome);
    $('brand-badge').classList.toggle('hidden', !isHome);

    const meta = VIEW_META[viewName] || VIEW_META.home;
    $('top-bar-title').textContent = meta.title;
    $('header-subtitle').textContent = meta.sub;

    if (viewName === 'home') renderHome();
    if (viewName === 'exam') renderExamView();
    if (viewName === 'class') renderClassView();
    if (viewName === 'college') renderCollegeView();
    if (viewName === 'personal') renderPersonalView();
    if (viewName === 'settings') renderSettingsView();
  }

  function updateNotificationBadge() {
    const today = Store.toISODate(new Date());
    const hasAlertToday = state.personalReminders.some(t => !t.completed && t.date === today) ||
      state.collegeReminders.some(a => !a.completed && (a.startDate === today || a.endDate === today));
    $('notif-badge').classList.toggle('hidden', !hasAlertToday);
  }

  // ---------------- HOME (4 SQUARES + QUICK DATE GLANCE) ----------------
  function getCollegeOnDate(iso) {
    return state.collegeReminders.filter(c => {
      if (!c.startDate) return false;
      const end = c.endDate || c.startDate;
      return iso >= c.startDate && iso <= end;
    });
  }

  function renderHome() {
    const today = Store.toISODate(new Date());
    const todayWeekday = Store.getWeekdayName(today);

    const upcomingExams = state.exams.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
    $('tile-exam-meta').textContent = upcomingExams.length
      ? `Next: ${Store.formatDisplayDate(upcomingExams[0].date)} (${upcomingExams[0].session})`
      : `${state.exams.length} total`;

    const todayClassesCount = state.classes.filter(c => c.day === todayWeekday).length;
    $('tile-class-meta').textContent = `${todayClassesCount} today • ${state.classes.length} total`;

    const activeCollege = state.collegeReminders.filter(c => !c.completed && (c.endDate || c.startDate) >= today);
    $('tile-college-meta').textContent = activeCollege.length
      ? `${activeCollege.length} active`
      : 'None active';

    const pendingPersonal = state.personalReminders.filter(p => !p.completed);
    $('tile-personal-meta').textContent = `${pendingPersonal.length} pending`;

    // Date Glance
    const weekday = Store.getWeekdayName(homeDate);
    $('home-date-input').value = homeDate;
    $('home-date-weekday').textContent = weekday;
    $('home-date-label').textContent = Store.formatDisplayDate(homeDate);

    const dExams = state.exams.filter(e => e.date === homeDate);
    const dClasses = state.classes.filter(c => c.day === weekday).sort((a, b) => Store.parseTimeMinutes(a.time) - Store.parseTimeMinutes(b.time));
    const dCollege = getCollegeOnDate(homeDate);
    const dPersonal = state.personalReminders.filter(p => !p.completed && p.date === homeDate);

    let html = '';
    dExams.forEach(ex => {
      html += `<div class="glance-row"><div><strong>${esc(ex.examType || 'Exam')}</strong> (${esc(ex.session)})</div><span class="badge badge-warn">Exam</span></div>`;
    });
    dCollege.forEach(co => {
      html += `<div class="glance-row"><div><strong>${esc(co.title)}</strong></div><span class="badge badge-purple">${esc(co.category)}</span></div>`;
    });
    dClasses.forEach(cl => {
      html += `<div class="glance-row"><div><strong>${esc(cl.time || 'Class')}</strong> • ${esc(cl.branch)}</div><span class="badge ${cl.type === 'Lab' ? 'badge-accent' : 'badge-primary'}">${esc(cl.type)}</span></div>`;
    });
    dPersonal.forEach(pe => {
      html += `<div class="glance-row"><div><strong>${esc(pe.title)}</strong>${pe.time ? ' • ' + esc(pe.time) : ''}</div><span class="badge badge-success">Personal</span></div>`;
    });

    $('home-day-glance').innerHTML = html || `<div class="empty-state" style="padding:10px">Nothing scheduled on ${Store.formatDisplayDate(homeDate)}.</div>`;
    updateNotificationBadge();
  }

  // ---------------- 1. EXAM VIEW ----------------
  function setExamType(typeVal) {
    $('ex-type').value = typeVal;
    document.querySelectorAll('[data-exam-type]').forEach(b => b.classList.toggle('active', b.dataset.examType === typeVal));
  }

  function setExamSession(session) {
    $('ex-session').value = session;
    document.querySelectorAll('[data-ex-session]').forEach(b => b.classList.toggle('active', b.dataset.exSession === session));
  }

  function resetExamForm() {
    $('ex-id').value = '';
    $('ex-date').value = homeDate;
    setExamType('End Sem');
    setExamSession('Morning');
    $('exam-form-title').textContent = 'Add Exam';
    $('btn-cancel-exam-edit').classList.add('hidden');
  }

  function renderExamView() {
    if (!$('ex-id').value && !$('ex-date').value) $('ex-date').value = homeDate;
    const today = Store.toISODate(new Date());
    const dateFilter = $('exam-filter-date').value;
    $('btn-clear-exam-date-filter').classList.toggle('hidden', !dateFilter);

    const list = state.exams
      .filter(e => {
        if (dateFilter) return e.date === dateFilter;
        if (examFilter === 'upcoming') return (e.date || '') >= today;
        if (examFilter === 'morning') return e.session === 'Morning';
        if (examFilter === 'evening') return e.session === 'Evening';
        return true;
      })
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.session.localeCompare(b.session));

    if (!list.length) {
      $('exam-list-container').innerHTML = `<div class="empty-state">No exams match this filter. Add an exam above or upload an exam sheet.</div>`;
      return;
    }

    $('exam-list-container').innerHTML = list.map(ex => {
      const isMorning = ex.session === 'Morning';
      const defaultTime = isMorning ? (state.settings.examMorningTime || '09:30') : (state.settings.examEveningTime || '14:00');
      return `
        <article class="entry-card is-exam">
          <div class="entry-top">
            <span class="entry-time">${ex.date ? Store.formatDisplayDate(ex.date) : 'No Date'} (${Store.getWeekdayName(ex.date)})</span>
            <span class="badge ${isMorning ? 'badge-warn' : 'badge-primary'}">${esc(ex.session)}</span>
          </div>
          <h3 class="entry-subject">${esc(ex.examType || 'Exam')}</h3>
          <div class="entry-meta">
            <span>Date: <strong>${esc(ex.date)}</strong></span>
            <span>Session: <strong>${esc(ex.session)} (${esc(defaultTime)})</strong></span>
          </div>
          <div class="entry-actions">
            <button class="btn-text" type="button" data-edit-exam="${esc(ex.id)}">Edit</button>
            <button class="btn-text btn-text-danger" type="button" data-del-exam="${esc(ex.id)}">Delete</button>
          </div>
        </article>
      `;
    }).join('');
  }

  // ---------------- 2. CLASS TIME TABLE VIEW ----------------
  function setClassType(type) {
    $('cl-type').value = type;
    document.querySelectorAll('[data-cl-type]').forEach(b => b.classList.toggle('active', b.dataset.clType === type));
  }

  function resetClassForm() {
    $('cl-id').value = '';
    $('cl-day').value = Store.getWeekdayName(homeDate);
    $('cl-time').value = '';
    $('cl-branch').value = '';
    setClassType('Lecture');
    $('class-form-title').textContent = 'Add Class';
    $('btn-cancel-class-edit').classList.add('hidden');
  }

  function renderClassView() {
    if (!$('cl-id').value && !$('cl-time').value) $('cl-day').value = Store.getWeekdayName(homeDate);

    const branchSel = $('class-branch-filter');
    const prevBranch = branchSel.value;
    const branches = [...new Set(state.classes.map(c => (c.branch || '').trim()).filter(Boolean))].sort();
    branchSel.innerHTML = `<option value="">All Branches</option>` +
      branches.map(b => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
    if (branches.includes(prevBranch)) branchSel.value = prevBranch;

    const selectedBranch = branchSel.value;
    const targetDay = classDayFilter === 'today' ? Store.getWeekdayName(Store.toISODate(new Date())) : classDayFilter;
    const dayOrder = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 };

    const list = state.classes
      .filter(c => (targetDay === 'all' || c.day === targetDay) && (!selectedBranch || c.branch === selectedBranch))
      .sort((a, b) => (dayOrder[a.day] || 9) - (dayOrder[b.day] || 9) || Store.parseTimeMinutes(a.time) - Store.parseTimeMinutes(b.time));

    if (!list.length) {
      $('class-list-container').innerHTML = `<div class="empty-state">No classes found for this filter.</div>`;
      return;
    }

    $('class-list-container').innerHTML = list.map(c => `
      <article class="entry-card ${c.type === 'Lab' ? 'is-lab' : ''}">
        <div class="entry-top">
          <span class="entry-time">${esc(c.day)} • ${esc(c.time || 'Time TBA')}</span>
          <div class="badge-row">
            <span class="badge ${c.type === 'Lab' ? 'badge-accent' : 'badge-primary'}">${esc(c.type || 'Lecture')}</span>
            <span class="badge badge-success">${esc(c.branch || 'General')}</span>
          </div>
        </div>
        <div class="entry-meta">
          <span>Branch: <strong>${esc(c.branch || 'General')}</strong></span>
          <span>Mode: <strong>${esc(c.type || 'Lecture')}</strong></span>
        </div>
        <div class="entry-actions">
          <button class="btn-text" type="button" data-edit-class="${esc(c.id)}">Edit</button>
          <button class="btn-text btn-text-danger" type="button" data-del-class="${esc(c.id)}">Delete</button>
        </div>
      </article>
    `).join('');
  }

  // ---------------- 3. COLLEGE REMINDERS VIEW ----------------
  function setCollegePreset(preset) {
    $('co-category').value = preset;
    document.querySelectorAll('[data-col-preset]').forEach(b => b.classList.toggle('active', b.dataset.colPreset === preset));
    if (!$('co-id').value) {
      const defaults = {
        'Exam Forms': 'Exam Form Submission',
        'Semester Start / End': 'Semester Dates',
        'Diwali Vacation': 'Diwali Vacation',
        'Summer Vacation': 'Summer Vacation',
        'Mid Exam': 'Mid Exam Dates',
        'Other': ''
      };
      $('co-title').value = defaults[preset] !== undefined ? defaults[preset] : preset;
    }
  }

  function resetCollegeForm() {
    $('co-id').value = '';
    setCollegePreset('Exam Forms');
    $('co-start').value = homeDate;
    $('co-end').value = '';
    $('co-remind-days').value = '1';
    $('co-notes').value = '';
    $('college-form-title').textContent = 'Add College Reminder';
    $('btn-cancel-college-edit').classList.add('hidden');
  }

  function renderCollegeView() {
    if (!$('co-id').value && !$('co-start').value) $('co-start').value = homeDate;

    const list = state.collegeReminders.slice().sort((a, b) => Number(a.completed) - Number(b.completed) || (a.startDate || '').localeCompare(b.startDate || ''));
    if (!list.length) {
      $('college-list-container').innerHTML = `<div class="empty-state">No college reminders yet. Add Exam Forms, Diwali Vacation, Summer Vacation, Semester, or Mid Exam dates above.</div>`;
      return;
    }

    $('college-list-container').innerHTML = list.map(col => {
      const rangeText = col.endDate && col.endDate !== col.startDate
        ? `${Store.formatDisplayDate(col.startDate)} → ${Store.formatDisplayDate(col.endDate)}`
        : Store.formatDisplayDate(col.startDate);
      return `
        <article class="entry-card is-activity ${col.completed ? 'done' : ''}" style="${col.completed ? 'opacity:0.65' : ''}">
          <div class="entry-top">
            <span class="badge badge-purple">${esc(col.category)}</span>
            ${col.remindDaysBefore !== 'none' ? `<span class="badge badge-warn">Alert: ${col.remindDaysBefore === '0' ? 'On date' : col.remindDaysBefore + 'd before'}</span>` : ''}
          </div>
          <h3 class="entry-subject">${esc(col.title)}</h3>
          <div class="entry-meta">
            <span>Dates: <strong>${esc(rangeText)}</strong></span>
          </div>
          ${col.notes ? `<p class="todo-notes">${esc(col.notes)}</p>` : ''}
          <div class="entry-actions">
            <button class="btn-text" type="button" data-toggle-college="${esc(col.id)}">${col.completed ? 'Reopen' : 'Mark Done'}</button>
            <button class="btn-text" type="button" data-edit-college="${esc(col.id)}">Edit</button>
            <button class="btn-text btn-text-danger" type="button" data-del-college="${esc(col.id)}">Delete</button>
          </div>
        </article>
      `;
    }).join('');
  }

  // ---------------- 4. PERSONAL REMINDERS VIEW ----------------
  function resetPersonalForm() {
    $('pe-id').value = '';
    $('pe-title').value = '';
    $('pe-date').value = homeDate;
    $('pe-time').value = '09:00';
    $('pe-priority').value = 'medium';
    $('pe-remind').value = '15';
    $('pe-notes').value = '';
    $('personal-form-title').textContent = 'Add Personal Reminder';
    $('btn-cancel-personal-edit').classList.add('hidden');
  }

  function renderPersonalView() {
    if (!$('pe-id').value && !$('pe-date').value) $('pe-date').value = homeDate;
    const today = Store.toISODate(new Date());

    const list = state.personalReminders
      .filter(t => {
        if (personalFilter === 'pending') return !t.completed;
        if (personalFilter === 'today') return !t.completed && t.date === today;
        if (personalFilter === 'high') return !t.completed && t.priority === 'high';
        if (personalFilter === 'completed') return t.completed;
        return true;
      })
      .sort((a, b) => Number(a.completed) - Number(b.completed) || (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '').localeCompare(b.time || ''));

    if (!list.length) {
      $('personal-list-container').innerHTML = `<div class="empty-state">No personal reminders in this filter.</div>`;
      return;
    }

    $('personal-list-container').innerHTML = list.map(t => {
      const prioClass = t.priority === 'high' ? 'badge-danger' : (t.priority === 'medium' ? 'badge-warn' : 'badge-success');
      return `
        <div class="todo-card ${t.completed ? 'done' : ''}">
          <input class="todo-check" type="checkbox" ${t.completed ? 'checked' : ''} data-toggle-personal="${esc(t.id)}" aria-label="Mark completed" />
          <div class="todo-body">
            <div class="entry-top">
              <span class="badge ${prioClass}">${esc((t.priority || 'medium').toUpperCase())}</span>
              ${t.remindMinutes && t.remindMinutes !== 'none' ? `<span class="badge badge-primary">${t.remindMinutes === '0' ? 'At time' : t.remindMinutes + 'm before'}</span>` : ''}
            </div>
            <p class="todo-title-text">${esc(t.title)}</p>
            <div class="entry-meta">
              ${t.date ? `<span>Date: <strong>${Store.formatDisplayDate(t.date)}${t.time ? ' ' + esc(t.time) : ''}</strong></span>` : '<span>No date set</span>'}
            </div>
            ${t.notes ? `<p class="todo-notes">${esc(t.notes)}</p>` : ''}
            <div class="entry-actions">
              <button class="btn-text" type="button" data-edit-personal="${esc(t.id)}">Edit</button>
              <button class="btn-text btn-text-danger" type="button" data-del-personal="${esc(t.id)}">Delete</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // ---------------- 5. UPLOAD VIEW ----------------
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
      kind: parsed.kind || 'exam',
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
        sheetSelect.innerHTML = Object.keys(sheets).map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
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
    const kind = $('preview-target-type').value;
    const fields = kind === 'exam'
      ? [['date', 'Date of Exam'], ['examType', 'Type of Exam'], ['session', 'Morning / Evening']]
      : [['day', 'Day'], ['time', 'Time'], ['branch', 'Branch'], ['type', 'Lecture / Lab']];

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
      ? 'Date of Exam, Type of Exam, Morning / Evening'
      : 'Day, Time, Branch, Lecture / Lab';

    if (!pendingImport.entries.length) {
      $('preview-rows-list').innerHTML = `<div class="empty-state">No rows detected. Edit raw text above or add manually.</div>`;
      return;
    }

    if (kind === 'exam') {
      $('preview-rows-list').innerHTML = pendingImport.entries.map((item, idx) => `
        <div class="preview-row-card" data-preview-idx="${idx}">
          <div class="entry-top">
            <strong style="font-size:12px;color:var(--text-muted)">Exam #${idx + 1}</strong>
            <button class="btn-text btn-text-danger" type="button" data-remove-preview="${idx}">Remove</button>
          </div>
          <div class="preview-row-grid">
            <input type="date" data-pfield="date" value="${esc(item.date || '')}" />
            <input type="text" data-pfield="examType" value="${esc(item.examType || 'End Sem')}" placeholder="Type of Exam" />
            <select data-pfield="session">
              <option value="Morning" ${item.session !== 'Evening' ? 'selected' : ''}>Morning</option>
              <option value="Evening" ${item.session === 'Evening' ? 'selected' : ''}>Evening</option>
            </select>
          </div>
        </div>
      `).join('');
    } else {
      $('preview-rows-list').innerHTML = pendingImport.entries.map((item, idx) => `
        <div class="preview-row-card" data-preview-idx="${idx}">
          <div class="entry-top">
            <strong style="font-size:12px;color:var(--text-muted)">Class #${idx + 1}</strong>
            <button class="btn-text btn-text-danger" type="button" data-remove-preview="${idx}">Remove</button>
          </div>
          <div class="preview-row-grid">
            <input type="text" data-pfield="day" value="${esc(item.day || '')}" placeholder="Day" />
            <input type="text" data-pfield="time" value="${esc(item.time || '')}" placeholder="Time" />
            <input type="text" data-pfield="branch" value="${esc(item.branch || '')}" placeholder="Branch" />
            <select data-pfield="type">
              <option value="Lecture" ${item.type !== 'Lab' ? 'selected' : ''}>Lecture</option>
              <option value="Lab" ${item.type === 'Lab' ? 'selected' : ''}>Lab</option>
            </select>
          </div>
        </div>
      `).join('');
    }
  }

  async function handleFileUpload(file) {
    if (!file) return;
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.json')) {
        const data = JSON.parse(await file.text());
        if (Array.isArray(data.classes) || Array.isArray(data.exams)) {
          importJsonBackup(data);
          return;
        }
      }
      if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt')) {
        setUploadProgress(true, 'Parsing file...', 60);
        const text = await file.text();
        showImportPreview(Parsers.parseRowsToSchedule(Parsers.textToRows(text), importKindPref), text);
        setUploadProgress(false);
        return;
      }
      if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
        const wbData = await Parsers.parseExcelFile(file, (lbl, pct) => setUploadProgress(true, lbl, pct));
        setUploadProgress(false);
        const firstSheet = wbData.sheetNames[0];
        showImportPreview(Parsers.parseRowsToSchedule(wbData.sheets[firstSheet] || [], importKindPref), '', wbData.sheets);
        return;
      }
      if (name.endsWith('.pdf')) {
        const extracted = await Parsers.parsePdfFile(file, (lbl, pct) => setUploadProgress(true, lbl, pct));
        setUploadProgress(false);
        showImportPreview(Parsers.parseRowsToSchedule(Parsers.textToRows(extracted), importKindPref), extracted);
        return;
      }
      if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(name)) {
        const ocrText = await Parsers.parseImageFile(file, (lbl, pct) => setUploadProgress(true, lbl, pct));
        setUploadProgress(false);
        showImportPreview(Parsers.parseRowsToSchedule(Parsers.textToRows(ocrText), importKindPref), ocrText);
        return;
      }
      showToast('Unsupported file format.');
    } catch (err) {
      setUploadProgress(false);
      console.error(err);
      showToast(err.message || 'Could not parse file.');
    }
  }

  // ---------------- 6. SETTINGS VIEW ----------------
  function updateNotificationStatusLabel() {
    const el = $('notif-permission-text');
    if (!('Notification' in window)) {
      el.textContent = 'Browser notifications unavailable here — use Export .ICS Calendar.';
      return;
    }
    const perm = Notification.permission;
    el.textContent = perm === 'granted'
      ? 'Phone/Browser Alerts: Active'
      : (perm === 'denied' ? 'Alerts blocked in browser settings — use Export .ICS Calendar.' : 'Alerts not enabled yet.');
  }

  function renderSettingsView() {
    updateNotificationStatusLabel();
    $('set-morning-time').value = state.settings.examMorningTime || '09:30';
    $('set-evening-time').value = state.settings.examEveningTime || '14:00';
    $('set-lecture-lead').value = String(state.settings.lectureLeadMinutes ?? 15);
    $('set-exam-lead').value = String(state.settings.examLeadMinutes ?? 60);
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
      } catch (_) {}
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

  function importJsonBackup(data) {
    state = {
      version: 3,
      theme: data.theme || state.theme,
      settings: Object.assign({}, state.settings, data.settings || {}),
      classes: Array.isArray(data.classes) ? data.classes : state.classes,
      exams: Array.isArray(data.exams) ? data.exams : state.exams,
      collegeReminders: Array.isArray(data.collegeReminders) ? data.collegeReminders : state.collegeReminders,
      personalReminders: Array.isArray(data.personalReminders) ? data.personalReminders : state.personalReminders,
      firedReminders: data.firedReminders || {}
    };
    Store.saveState(state);
    applyTheme();
    showToast('Backup restored!');
    openView('home');
  }

  function showInAppBanner(title, text) {
    $('reminder-banner-title').textContent = title;
    $('reminder-banner-text').textContent = text;
    $('reminder-banner').classList.remove('hidden');
  }

  // ---------------- EVENTS ----------------
  function bindEvents() {
    // 4 Squares Navigation
    document.querySelectorAll('[data-open-view]').forEach(btn => {
      btn.addEventListener('click', () => openView(btn.dataset.openView));
    });
    $('btn-back-home').addEventListener('click', () => openView('home'));
    $('btn-open-settings').addEventListener('click', () => openView('settings'));

    $('btn-theme-toggle').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      Store.saveState(state);
      applyTheme();
    });

    $('btn-dismiss-banner').addEventListener('click', () => $('reminder-banner').classList.add('hidden'));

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

    // Home Quick Date Glance
    $('btn-home-prev-day').addEventListener('click', () => { homeDate = Store.addDaysISO(homeDate, -1); renderHome(); });
    $('btn-home-next-day').addEventListener('click', () => { homeDate = Store.addDaysISO(homeDate, 1); renderHome(); });
    $('home-date-input').addEventListener('change', e => { if (e.target.value) { homeDate = e.target.value; renderHome(); } });

    document.querySelectorAll('[data-home-date]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.homeDate;
        const today = Store.toISODate(new Date());
        if (mode === 'today') homeDate = today;
        if (mode === 'tomorrow') homeDate = Store.addDaysISO(today, 1);
        if (mode === 'next-exam') {
          const up = state.exams.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
          if (up.length) homeDate = up[0].date;
          else return showToast('No upcoming exams.');
        }
        renderHome();
      });
    });

    // 1. EXAM VIEW EVENTS
    $('btn-toggle-exam-form').addEventListener('click', () => {
      resetExamForm();
      $('exam-form').classList.toggle('hidden');
    });
    $('btn-upload-exam').addEventListener('click', () => {
      uploadReturnView = 'exam';
      importKindPref = 'exam';
      document.querySelectorAll('[data-import-kind]').forEach(b => b.classList.toggle('active', b.dataset.importKind === 'exam'));
      openView('upload');
    });

    document.querySelectorAll('[data-exam-type]').forEach(btn => {
      btn.addEventListener('click', () => setExamType(btn.dataset.examType));
    });
    document.querySelectorAll('[data-ex-session]').forEach(btn => {
      btn.addEventListener('click', () => setExamSession(btn.dataset.exSession));
    });
    $('btn-cancel-exam-edit').addEventListener('click', resetExamForm);

    $('exam-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('ex-id').value;
      const item = {
        id: id || Store.uid('exm'),
        date: $('ex-date').value,
        examType: $('ex-type').value.trim() || 'End Sem',
        session: $('ex-session').value
      };
      const idx = id ? state.exams.findIndex(x => x.id === id) : -1;
      if (idx !== -1) state.exams[idx] = item;
      else state.exams.push(item);
      Store.saveState(state);
      resetExamForm();
      renderExamView();
      showToast('Exam saved!');
    });

    document.querySelectorAll('[data-exam-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        examFilter = btn.dataset.examFilter;
        document.querySelectorAll('[data-exam-filter]').forEach(b => b.classList.toggle('active', b === btn));
        renderExamView();
      });
    });
    $('exam-filter-date').addEventListener('change', renderExamView);
    $('btn-clear-exam-date-filter').addEventListener('click', () => { $('exam-filter-date').value = ''; renderExamView(); });

    $('exam-list-container').addEventListener('click', e => {
      const ed = e.target.closest('[data-edit-exam]');
      if (ed) {
        const ex = state.exams.find(x => x.id === ed.dataset.editExam);
        if (!ex) return;
        $('exam-form').classList.remove('hidden');
        $('ex-id').value = ex.id;
        $('ex-date').value = ex.date;
        setExamType(ex.examType || 'End Sem');
        setExamSession(ex.session || 'Morning');
        $('exam-form-title').textContent = 'Edit Exam';
        $('btn-cancel-exam-edit').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const dl = e.target.closest('[data-del-exam]');
      if (dl) {
        state.exams = state.exams.filter(x => x.id !== dl.dataset.delExam);
        Store.saveState(state);
        renderExamView();
        showToast('Exam deleted');
      }
    });

    // 2. CLASS VIEW EVENTS
    $('btn-toggle-class-form').addEventListener('click', () => {
      resetClassForm();
      $('class-form').classList.toggle('hidden');
    });
    $('btn-upload-class').addEventListener('click', () => {
      uploadReturnView = 'class';
      importKindPref = 'class';
      document.querySelectorAll('[data-import-kind]').forEach(b => b.classList.toggle('active', b.dataset.importKind === 'class'));
      openView('upload');
    });

    document.querySelectorAll('[data-cl-type]').forEach(btn => {
      btn.addEventListener('click', () => setClassType(btn.dataset.clType));
    });
    $('btn-cancel-class-edit').addEventListener('click', resetClassForm);

    $('class-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('cl-id').value;
      const item = {
        id: id || Store.uid('cls'),
        day: $('cl-day').value,
        time: $('cl-time').value.trim(),
        branch: $('cl-branch').value.trim(),
        type: $('cl-type').value
      };
      const idx = id ? state.classes.findIndex(x => x.id === id) : -1;
      if (idx !== -1) state.classes[idx] = item;
      else state.classes.push(item);
      Store.saveState(state);
      resetClassForm();
      renderClassView();
      showToast('Class saved!');
    });

    document.querySelectorAll('[data-class-day]').forEach(btn => {
      btn.addEventListener('click', () => {
        classDayFilter = btn.dataset.classDay;
        document.querySelectorAll('[data-class-day]').forEach(b => b.classList.toggle('active', b === btn));
        renderClassView();
      });
    });
    $('class-branch-filter').addEventListener('change', renderClassView);

    $('class-list-container').addEventListener('click', e => {
      const ed = e.target.closest('[data-edit-class]');
      if (ed) {
        const cl = state.classes.find(x => x.id === ed.dataset.editClass);
        if (!cl) return;
        $('class-form').classList.remove('hidden');
        $('cl-id').value = cl.id;
        $('cl-day').value = cl.day;
        $('cl-time').value = cl.time;
        $('cl-branch').value = cl.branch;
        setClassType(cl.type || 'Lecture');
        $('class-form-title').textContent = 'Edit Class';
        $('btn-cancel-class-edit').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const dl = e.target.closest('[data-del-class]');
      if (dl) {
        state.classes = state.classes.filter(x => x.id !== dl.dataset.delClass);
        Store.saveState(state);
        renderClassView();
        showToast('Class deleted');
      }
    });

    // 3. COLLEGE REMINDERS EVENTS
    document.querySelectorAll('[data-col-preset]').forEach(btn => {
      btn.addEventListener('click', () => setCollegePreset(btn.dataset.colPreset));
    });
    $('btn-cancel-college-edit').addEventListener('click', resetCollegeForm);

    $('college-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('co-id').value;
      const start = $('co-start').value;
      const end = $('co-end').value;
      const item = {
        id: id || Store.uid('col'),
        category: $('co-category').value,
        title: $('co-title').value.trim(),
        startDate: start,
        endDate: end && end >= start ? end : start,
        remindDaysBefore: $('co-remind-days').value,
        notes: $('co-notes').value.trim(),
        completed: false
      };
      const idx = id ? state.collegeReminders.findIndex(x => x.id === id) : -1;
      if (idx !== -1) {
        item.completed = state.collegeReminders[idx].completed;
        state.collegeReminders[idx] = item;
      } else {
        state.collegeReminders.push(item);
      }
      Store.saveState(state);
      resetCollegeForm();
      renderCollegeView();
      showToast('College reminder saved!');
    });

    $('college-list-container').addEventListener('click', e => {
      const tg = e.target.closest('[data-toggle-college]');
      if (tg) {
        const col = state.collegeReminders.find(x => x.id === tg.dataset.toggleCollege);
        if (col) { col.completed = !col.completed; Store.saveState(state); renderCollegeView(); }
        return;
      }
      const ed = e.target.closest('[data-edit-college]');
      if (ed) {
        const col = state.collegeReminders.find(x => x.id === ed.dataset.editCollege);
        if (!col) return;
        $('co-id').value = col.id;
        setCollegePreset(col.category || 'Other');
        $('co-title').value = col.title;
        $('co-start').value = col.startDate;
        $('co-end').value = col.endDate || '';
        $('co-remind-days').value = String(col.remindDaysBefore ?? '1');
        $('co-notes').value = col.notes || '';
        $('college-form-title').textContent = 'Edit College Reminder';
        $('btn-cancel-college-edit').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const dl = e.target.closest('[data-del-college]');
      if (dl) {
        state.collegeReminders = state.collegeReminders.filter(x => x.id !== dl.dataset.delCollege);
        Store.saveState(state);
        renderCollegeView();
        showToast('Deleted');
      }
    });

    // 4. PERSONAL REMINDERS EVENTS
    $('btn-cancel-personal-edit').addEventListener('click', resetPersonalForm);

    $('personal-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('pe-id').value;
      const item = {
        id: id || Store.uid('per'),
        title: $('pe-title').value.trim(),
        date: $('pe-date').value,
        time: $('pe-time').value,
        priority: $('pe-priority').value,
        remindMinutes: $('pe-remind').value,
        notes: $('pe-notes').value.trim(),
        completed: false,
        firedAt: null
      };
      const idx = id ? state.personalReminders.findIndex(x => x.id === id) : -1;
      if (idx !== -1) {
        item.completed = state.personalReminders[idx].completed;
        state.personalReminders[idx] = item;
      } else {
        state.personalReminders.push(item);
      }
      Store.saveState(state);
      resetPersonalForm();
      renderPersonalView();
      showToast('Personal reminder saved!');
    });

    document.querySelectorAll('[data-personal-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        personalFilter = btn.dataset.personalFilter;
        document.querySelectorAll('[data-personal-filter]').forEach(b => b.classList.toggle('active', b === btn));
        renderPersonalView();
      });
    });

    $('personal-list-container').addEventListener('click', e => {
      const chk = e.target.closest('[data-toggle-personal]');
      if (chk) {
        const t = state.personalReminders.find(x => x.id === chk.dataset.togglePersonal);
        if (t) { t.completed = chk.checked; Store.saveState(state); renderPersonalView(); }
        return;
      }
      const ed = e.target.closest('[data-edit-personal]');
      if (ed) {
        const t = state.personalReminders.find(x => x.id === ed.dataset.editPersonal);
        if (!t) return;
        $('pe-id').value = t.id;
        $('pe-title').value = t.title;
        $('pe-date').value = t.date || '';
        $('pe-time').value = t.time || '09:00';
        $('pe-priority').value = t.priority || 'medium';
        $('pe-remind').value = String(t.remindMinutes ?? '15');
        $('pe-notes').value = t.notes || '';
        $('personal-form-title').textContent = 'Edit Personal Reminder';
        $('btn-cancel-personal-edit').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const dl = e.target.closest('[data-del-personal]');
      if (dl) {
        state.personalReminders = state.personalReminders.filter(x => x.id !== dl.dataset.delPersonal);
        Store.saveState(state);
        renderPersonalView();
        showToast('Deleted');
      }
    });

    // UPLOAD VIEW EVENTS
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
      if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFileUpload(e.dataTransfer.files[0]);
    });

    $('timetable-file-input').addEventListener('change', e => {
      if (e.target.files && e.target.files[0]) { handleFileUpload(e.target.files[0]); e.target.value = ''; }
    });

    $('btn-parse-text').addEventListener('click', () => {
      const txt = $('paste-schedule-input').value.trim();
      if (!txt) return showToast('Paste schedule text first.');
      showImportPreview(Parsers.parseRowsToSchedule(Parsers.textToRows(txt), importKindPref), txt);
    });

    $('btn-reparse-raw').addEventListener('click', () => {
      const txt = $('raw-extracted-text').value.trim();
      showImportPreview(Parsers.parseRowsToSchedule(Parsers.textToRows(txt), importKindPref), txt, pendingImport.sheets);
    });

    $('sheet-select').addEventListener('change', e => {
      const name = e.target.value;
      if (pendingImport.sheets && pendingImport.sheets[name]) {
        showImportPreview(Parsers.parseRowsToSchedule(pendingImport.sheets[name], importKindPref), '', pendingImport.sheets);
        $('sheet-select').value = name;
      }
    });

    $('preview-target-type').addEventListener('change', () => {
      pendingImport.kind = $('preview-target-type').value;
      if (pendingImport.rawRows.length && pendingImport.headers) {
        pendingImport.entries = Parsers.applyMappingToRows(pendingImport.rawRows, pendingImport.mapping, pendingImport.kind).entries;
      }
      renderColumnMapper();
      renderPreviewRows();
    });

    $('column-mapper-wrap').addEventListener('change', e => {
      const sel = e.target.closest('.map-select');
      if (!sel) return;
      const field = sel.dataset.mapField;
      if (sel.value === '') delete pendingImport.mapping[field];
      else pendingImport.mapping[field] = parseInt(sel.value, 10);
      pendingImport.entries = Parsers.applyMappingToRows(pendingImport.rawRows, pendingImport.mapping, $('preview-target-type').value).entries;
      renderPreviewRows();
    });

    function updatePreviewField(e) {
      const card = e.target.closest('.preview-row-card');
      if (!card) return;
      const idx = parseInt(card.dataset.previewIdx, 10);
      const field = e.target.dataset.pfield;
      if (pendingImport.entries[idx] && field) pendingImport.entries[idx][field] = e.target.value;
    }
    $('preview-rows-list').addEventListener('input', updatePreviewField);
    $('preview-rows-list').addEventListener('change', updatePreviewField);

    $('preview-rows-list').addEventListener('click', e => {
      const rm = e.target.closest('[data-remove-preview]');
      if (!rm) return;
      pendingImport.entries.splice(parseInt(rm.dataset.removePreview, 10), 1);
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
      if (!pendingImport.entries.length) return showToast('No entries to save.');

      if (targetKind === 'exam') {
        const formatted = pendingImport.entries.map(e => ({
          id: Store.uid('exm'),
          date: Parsers.normalizeDateString(e.date) || homeDate,
          examType: e.examType || 'End Sem',
          session: Store.normalizeSession(e.session)
        }));
        state.exams = mode === 'replace' ? formatted : state.exams.concat(formatted);
      } else {
        const formatted = pendingImport.entries.map(e => ({
          id: Store.uid('cls'),
          day: Store.normalizeDayName(e.day) || 'Monday',
          time: e.time || '',
          branch: e.branch || 'General',
          type: Store.normalizeClassType(e.type)
        }));
        state.classes = mode === 'replace' ? formatted : state.classes.concat(formatted);
      }

      Store.saveState(state);
      $('import-preview-card').classList.add('hidden');
      $('sheet-select-card').classList.add('hidden');
      showToast(`Saved ${pendingImport.entries.length} ${targetKind} entries!`);
      openView(targetKind === 'exam' ? 'exam' : 'class');
    });

    $('btn-dl-exam-tpl').addEventListener('click', () => {
      const today = Store.toISODate(new Date());
      const csv = `Date of Exam,Type of Exam,Session\n${today},End Sem,Morning\n${Store.addDaysISO(today, 2)},Mid Exam,Evening\n`;
      downloadTextFile('exam-schedule-template.csv', csv, 'text/csv');
    });

    $('btn-dl-class-tpl').addEventListener('click', () => {
      const csv = 'Day,Time,Branch,Lecture / Lab\nMonday,09:00 - 10:00,CSE,Lecture\nMonday,11:00 - 13:00,CSE,Lab\n';
      downloadTextFile('class-timetable-template.csv', csv, 'text/csv');
    });

    // SETTINGS VIEW EVENTS
    $('btn-enable-notifs').addEventListener('click', async () => {
      const res = await Reminders.requestNotificationPermission();
      updateNotificationStatusLabel();
      if (res === 'granted') {
        showToast('Alerts enabled!');
        Reminders.sendAlert('ExamHub Alerts Active', 'Reminders are active.', showInAppBanner);
      } else {
        showToast('Use Export .ICS Calendar for phone alarms.');
      }
    });

    $('btn-export-ics').addEventListener('click', () => {
      downloadTextFile('examhub-calendar.ics', Reminders.generateICS(state), 'text/calendar');
      showToast('Calendar (.ics) exported!');
    });

    $('settings-form').addEventListener('submit', e => {
      e.preventDefault();
      state.settings = {
        examMorningTime: $('set-morning-time').value || '09:30',
        examEveningTime: $('set-evening-time').value || '14:00',
        lectureLeadMinutes: parseInt($('set-lecture-lead').value, 10),
        examLeadMinutes: parseInt($('set-exam-lead').value, 10)
      };
      Store.saveState(state);
      showToast('Settings saved!');
    });

    $('btn-export-backup').addEventListener('click', () => {
      downloadTextFile(`examhub-backup-${Store.toISODate(new Date())}.json`, JSON.stringify(state, null, 2), 'application/json');
      showToast('Backup downloaded.');
    });

    $('input-import-backup').addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try { importJsonBackup(JSON.parse(await f.text())); }
      catch (_) { showToast('Invalid JSON backup.'); }
      e.target.value = '';
    });

    $('btn-reset-demo').addEventListener('click', () => {
      if (!confirm('Load sample exam, class, and reminder data?')) return;
      state = Store.createDemoData();
      Store.saveState(state);
      showToast('Sample data loaded.');
      openView('home');
    });

    $('btn-clear-all').addEventListener('click', () => {
      if (!confirm('Clear all exams, classes, and reminders?')) return;
      state.classes = [];
      state.exams = [];
      state.collegeReminders = [];
      state.personalReminders = [];
      state.firedReminders = {};
      Store.saveState(state);
      showToast('All data cleared.');
      openView('home');
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.Capacitor) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function init() {
    applyTheme();
    bindEvents();
    openView('home');
    registerServiceWorker();
    Reminders.checkDueReminders(state, showInAppBanner);
    setInterval(() => Reminders.checkDueReminders(state, showInAppBanner), 30000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
