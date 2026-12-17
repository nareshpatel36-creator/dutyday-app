(function () {
  const Store = window.DutyDay.Store;
  const Parsers = window.DutyDay.Parsers;
  const Reminders = window.DutyDay.Reminders;

  let state = Store.loadState();
  let selectedDate = Store.toISODate(new Date());
  let calCursor = Store.parseISODate(selectedDate);
  let activeTab = 'day';
  let manualKind = 'class';
  let importKindPref = 'auto';
  let schedView = 'classes';
  let todoFilter = 'pending';
  let deferredInstallPrompt = null;

  let pendingImport = {
    entries: [],
    kind: 'class',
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
    if (tabName === 'manual') renderManualTab();
    if (tabName === 'schedules') renderSchedulesTab();
    if (tabName === 'reminders') renderRemindersTab();
  }

  function openManualFor(kind, prefillDate) {
    setManualKind(kind);
    if (prefillDate) {
      if (kind === 'exam') $('me-date').value = prefillDate;
      if (kind === 'activity') $('ma-start').value = prefillDate;
      if (kind === 'todo') $('mt-date').value = prefillDate;
      if (kind === 'class') $('mc-day').value = Store.getWeekdayName(prefillDate);
    }
    switchTab('manual');
  }

  function updateHeaderAndBadges() {
    const pendingTodos = state.todos.filter(t => !t.completed).length;
    const activeActs = state.activities.filter(a => !a.completed).length;
    $('header-subtitle').textContent = `${state.classes.length} classes • ${state.exams.length} exams • ${activeActs} activities`;

    const badge = $('nav-todo-count');
    if (pendingTodos > 0) {
      badge.textContent = pendingTodos > 99 ? '99+' : String(pendingTodos);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    const today = Store.toISODate(new Date());
    const hasAlertToday = state.todos.some(t => !t.completed && t.date === today) ||
      state.activities.some(a => !a.completed && (a.startDate === today || a.endDate === today));
    $('notif-badge').classList.toggle('hidden', !hasAlertToday);
  }

  // ---------------- DAY TAB ----------------
  function setSelectedDate(iso) {
    selectedDate = iso;
    calCursor = Store.parseISODate(iso);
    renderDayTab();
  }

  function getActivitiesOnDate(iso) {
    return state.activities.filter(act => {
      if (!act.startDate) return false;
      const end = act.endDate || act.startDate;
      return iso >= act.startDate && iso <= end;
    });
  }

  function getDateMarkers(iso) {
    const weekday = Store.getWeekdayName(iso);
    const hasClass = state.classes.some(c => c.day === weekday);
    const hasExam = state.exams.some(e => e.date === iso);
    const hasActivity = getActivitiesOnDate(iso).length > 0;
    return { hasClass, hasExam, hasActivity };
  }

  function renderWeekStrip() {
    const wrap = $('week-strip');
    const center = Store.parseISODate(selectedDate);
    const dayIdx = (center.getDay() + 6) % 7;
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
            ${marks.hasClass ? '<i class="dot dot-lecture"></i>' : ''}
            ${marks.hasExam ? '<i class="dot dot-exam"></i>' : ''}
            ${marks.hasActivity ? '<i class="dot dot-activity"></i>' : ''}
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
    const startOffset = (firstDay.getDay() + 6) % 7;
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
            ${marks.hasClass ? '<i class="dot dot-lecture"></i>' : ''}
            ${marks.hasExam ? '<i class="dot dot-exam"></i>' : ''}
            ${marks.hasActivity ? '<i class="dot dot-activity"></i>' : ''}
          </span>
        </button>`;
    }
    $('month-cal-grid').innerHTML = html;
  }

  function renderActivityCard(act, isoContext) {
    const end = act.endDate || act.startDate;
    let statusBadge = 'Active';
    if (isoContext) {
      if (act.startDate === isoContext && end === isoContext) statusBadge = 'Today';
      else if (act.startDate === isoContext) statusBadge = 'Starts Today';
      else if (end === isoContext) statusBadge = 'Ends Today';
      else statusBadge = 'Ongoing';
    }
    const rangeText = act.endDate && act.endDate !== act.startDate
      ? `${Store.formatDisplayDate(act.startDate)} → ${Store.formatDisplayDate(act.endDate)}`
      : Store.formatDisplayDate(act.startDate);

    return `
      <article class="entry-card is-activity">
        <div class="entry-top">
          <span class="badge badge-purple">${esc(act.category)}</span>
          <span class="badge badge-warn">${esc(statusBadge)}</span>
        </div>
        <h3 class="entry-subject">${esc(act.title)}</h3>
        <div class="entry-meta">
          <span>Dates: <strong>${esc(rangeText)}</strong></span>
          ${act.remindDaysBefore !== 'none' ? `<span>Alert: <strong>${act.remindDaysBefore === '0' ? 'On date' : act.remindDaysBefore + 'd before'}</strong></span>` : ''}
        </div>
        ${act.notes ? `<p class="todo-notes">${esc(act.notes)}</p>` : ''}
      </article>
    `;
  }

  function renderDayTab() {
    const weekday = Store.getWeekdayName(selectedDate);
    $('selected-date-input').value = selectedDate;
    $('selected-date-weekday').textContent = weekday;
    $('selected-date-label').textContent = Store.formatDisplayDate(selectedDate);

    renderWeekStrip();
    renderMonthCalendar();

    // Branch filter options
    const branchSel = $('day-branch-filter');
    const prevBranch = branchSel.value;
    const branches = [...new Set(state.classes.map(c => (c.branch || '').trim()).filter(Boolean))].sort();
    branchSel.innerHTML = `<option value="">All Branches</option>` +
      branches.map(b => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
    if (branches.includes(prevBranch)) branchSel.value = prevBranch;

    const selectedBranch = branchSel.value;
    const dayClasses = state.classes
      .filter(c => c.day === weekday && (!selectedBranch || c.branch === selectedBranch))
      .sort((a, b) => Store.parseTimeMinutes(a.time) - Store.parseTimeMinutes(b.time));

    const dayExams = state.exams
      .filter(e => e.date === selectedDate)
      .sort((a, b) => a.session.localeCompare(b.session));

    const dayActivities = getActivitiesOnDate(selectedDate);
    const dayTodos = state.todos.filter(t => t.date === selectedDate);

    // Summary row
    $('day-summary-row').innerHTML = `
      <div class="summary-tile">
        <strong>${dayClasses.length}</strong>
        <span>Classes</span>
      </div>
      <div class="summary-tile">
        <strong style="color:${dayExams.length ? 'var(--warning)' : 'var(--primary)'}">${dayExams.length}</strong>
        <span>Exams</span>
      </div>
      <div class="summary-tile">
        <strong style="color:${dayActivities.length ? 'var(--purple)' : 'var(--primary)'}">${dayActivities.length + dayTodos.filter(t => !t.completed).length}</strong>
        <span>Activities &amp; Tasks</span>
      </div>
    `;

    // Activities on selected date (or show next upcoming if none on exact date)
    if (dayActivities.length) {
      $('day-activities-list').innerHTML = dayActivities.map(a => renderActivityCard(a, selectedDate)).join('');
    } else {
      const upcoming = state.activities
        .filter(a => !a.completed && (a.endDate || a.startDate) >= selectedDate)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .slice(0, 2);
      if (upcoming.length) {
        $('day-activities-list').innerHTML = `
          <div class="empty-state" style="padding:10px">No activity on this exact date. Next upcoming:</div>
          ${upcoming.map(a => renderActivityCard(a, '')).join('')}
        `;
      } else {
        $('day-activities-list').innerHTML = `<div class="empty-state">No academic activities yet. Tap <strong>+ Activity</strong> to add Exam Forms, Vacations, Semester, or Mid Exam dates.</div>`;
      }
    }

    // Exam Schedule (Only Exam Date + Morning / Evening)
    $('exams-subtitle').textContent = dayExams.length
      ? `${dayExams.length} exam session${dayExams.length > 1 ? 's' : ''} on ${Store.formatDisplayDate(selectedDate)}`
      : 'No exam scheduled on this date';

    if (!dayExams.length) {
      $('day-exams-list').innerHTML = `<div class="empty-state">No exam on ${Store.formatDisplayDate(selectedDate)}.</div>`;
    } else {
      $('day-exams-list').innerHTML = dayExams.map(ex => {
        const isMorning = ex.session === 'Morning';
        return `
          <article class="entry-card is-exam">
            <div class="entry-top">
              <span class="entry-time">${Store.formatDisplayDate(ex.date)}</span>
              <span class="badge ${isMorning ? 'badge-warn' : 'badge-primary'}">${esc(ex.session)} Session</span>
            </div>
            <h3 class="entry-subject">Exam — ${esc(ex.session)}</h3>
            <div class="entry-meta">
              <span>Date: <strong>${esc(ex.date)}</strong></span>
              <span>Shift: <strong>${esc(ex.session)}</strong></span>
            </div>
          </article>
        `;
      }).join('');
    }

    // Class Timetable (Day, Time, Branch, Lecture / Lab)
    $('lectures-subtitle').textContent = `${weekday} schedule`;
    if (!dayClasses.length) {
      $('day-lectures-list').innerHTML = `<div class="empty-state">No classes scheduled on ${esc(weekday)}${selectedBranch ? ' for ' + esc(selectedBranch) : ''}.</div>`;
    } else {
      $('day-lectures-list').innerHTML = dayClasses.map(c => {
        const isLab = c.type === 'Lab';
        return `
          <article class="entry-card ${isLab ? 'is-lab' : ''}">
            <div class="entry-top">
              <span class="entry-time">${esc(c.time || 'Time TBA')}</span>
              <div class="badge-row">
                <span class="badge ${isLab ? 'badge-accent' : 'badge-primary'}">${esc(c.type || 'Lecture')}</span>
                <span class="badge badge-success">${esc(c.branch || 'General')}</span>
              </div>
            </div>
            <div class="entry-meta" style="margin-top:2px">
              <span>Day: <strong>${esc(c.day)}</strong></span>
              <span>Branch: <strong>${esc(c.branch || 'General')}</strong></span>
              <span>Type: <strong>${esc(c.type || 'Lecture')}</strong></span>
            </div>
          </article>
        `;
      }).join('');
    }

    // Tasks for date
    if (!dayTodos.length) {
      $('day-tasks-list').innerHTML = `<div class="empty-state">No tasks due on ${Store.formatDisplayDate(selectedDate)}.</div>`;
    } else {
      $('day-tasks-list').innerHTML = dayTodos.map(renderTodoCard).join('');
    }
  }

  // ---------------- MANUAL ENTRY TAB ----------------
  function setManualKind(kind) {
    manualKind = kind;
    document.querySelectorAll('[data-manual-kind]').forEach(b => b.classList.toggle('active', b.dataset.manualKind === kind));
    $('manual-class-form').classList.toggle('hidden', kind !== 'class');
    $('manual-exam-form').classList.toggle('hidden', kind !== 'exam');
    $('manual-activity-form').classList.toggle('hidden', kind !== 'activity');
    $('manual-todo-form').classList.toggle('hidden', kind !== 'todo');
  }

  function setClassTypeToggle(type) {
    $('mc-type').value = type;
    document.querySelectorAll('[data-mc-type]').forEach(b => b.classList.toggle('active', b.dataset.mcType === type));
  }

  function setExamSessionToggle(session) {
    $('me-session').value = session;
    document.querySelectorAll('[data-me-session]').forEach(b => b.classList.toggle('active', b.dataset.meSession === session));
  }

  function setActivityPreset(preset) {
    $('ma-category').value = preset;
    document.querySelectorAll('[data-act-preset]').forEach(b => b.classList.toggle('active', b.dataset.actPreset === preset));
    if (!$('ma-id').value) {
      const defaults = {
        'Exam Forms': 'Exam Form Submission',
        'Semester': 'Semester Dates',
        'Diwali Vacation': 'Diwali Vacation',
        'Summer Vacation': 'Summer Vacation',
        'Mid Exam': 'Mid-Semester Exam',
        'Custom Activity': ''
      };
      $('ma-title').value = defaults[preset] !== undefined ? defaults[preset] : preset;
    }
  }

  function renderManualTab() {
    if (!$('mc-id').value && !$('mc-time').value) {
      $('mc-day').value = Store.getWeekdayName(selectedDate);
    }
    if (!$('me-id').value && !$('me-date').value) {
      $('me-date').value = selectedDate;
    }
    if (!$('ma-id').value && !$('ma-start').value) {
      $('ma-start').value = selectedDate;
    }
    if (!$('mt-id').value && !$('mt-date').value) {
      $('mt-date').value = selectedDate;
    }
  }

  function resetManualClassForm() {
    $('mc-id').value = '';
    $('mc-time').value = '';
    $('mc-branch').value = '';
    setClassTypeToggle('Lecture');
    $('mc-cancel-edit').classList.add('hidden');
  }

  function resetManualExamForm() {
    $('me-id').value = '';
    $('me-date').value = selectedDate;
    setExamSessionToggle('Morning');
    $('me-cancel-edit').classList.add('hidden');
  }

  function resetManualActivityForm() {
    $('ma-id').value = '';
    $('ma-title').value = '';
    $('ma-start').value = selectedDate;
    $('ma-end').value = '';
    $('ma-remind-days').value = '1';
    $('ma-notes').value = '';
    setActivityPreset('Exam Forms');
    $('ma-cancel-edit').classList.add('hidden');
  }

  function resetManualTodoForm() {
    $('mt-id').value = '';
    $('mt-title').value = '';
    $('mt-date').value = selectedDate;
    $('mt-time').value = '09:00';
    $('mt-category').value = 'Class Work';
    $('mt-priority').value = 'medium';
    $('mt-remind').value = '15';
    $('mt-notes').value = '';
    $('mt-cancel-edit').classList.add('hidden');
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
    const kind = $('preview-target-type').value;
    const fields = kind === 'exam'
      ? [['date', 'Exam Date'], ['session', 'Morning / Evening']]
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
      ? 'Format: Exam Date + Morning / Evening'
      : 'Format: Day, Time, Branch, Lecture / Lab';

    if (!pendingImport.entries.length) {
      $('preview-rows-list').innerHTML = `<div class="empty-state">No rows detected yet. Edit raw text above or add manually in the Manual tab.</div>`;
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
            <input type="text" data-pfield="day" value="${esc(item.day || '')}" placeholder="Day (Monday)" />
            <input type="text" data-pfield="time" value="${esc(item.time || '')}" placeholder="Time (09:00-10:00)" />
            <input type="text" data-pfield="branch" value="${esc(item.branch || '')}" placeholder="Branch (CSE)" />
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

  // ---------------- SCHEDULES TAB ----------------
  function renderSchedulesTab() {
    const q = $('sched-search-input').value.trim().toLowerCase();
    const container = $('schedules-list-container');

    if (schedView === 'classes') {
      const dayOrder = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 };
      const items = state.classes
        .filter(c => !q || `${c.day} ${c.time} ${c.branch} ${c.type}`.toLowerCase().includes(q))
        .sort((a, b) => (dayOrder[a.day] || 9) - (dayOrder[b.day] || 9) || Store.parseTimeMinutes(a.time) - Store.parseTimeMinutes(b.time));

      if (!items.length) {
        container.innerHTML = `<div class="empty-state">No classes found. Tap "+ Add New" or upload a timetable.</div>`;
        return;
      }

      container.innerHTML = items.map(c => `
        <article class="entry-card ${c.type === 'Lab' ? 'is-lab' : ''}">
          <div class="entry-top">
            <span class="entry-time">${esc(c.day)} • ${esc(c.time)}</span>
            <div class="badge-row">
              <span class="badge ${c.type === 'Lab' ? 'badge-accent' : 'badge-primary'}">${esc(c.type || 'Lecture')}</span>
              <span class="badge badge-success">${esc(c.branch || 'General')}</span>
            </div>
          </div>
          <div class="entry-actions">
            <button class="btn-text" type="button" data-edit-sched="class" data-id="${esc(c.id)}">Edit</button>
            <button class="btn-text btn-text-danger" type="button" data-del-sched="class" data-id="${esc(c.id)}">Delete</button>
          </div>
        </article>
      `).join('');
    } else if (schedView === 'exams') {
      const items = state.exams
        .filter(e => !q || `${e.date} ${Store.formatDisplayDate(e.date)} ${e.session}`.toLowerCase().includes(q))
        .sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.session.localeCompare(b.session));

      if (!items.length) {
        container.innerHTML = `<div class="empty-state">No exam dates found. Tap "+ Add New" to add Exam Date + Morning/Evening.</div>`;
        return;
      }

      container.innerHTML = items.map(e => `
        <article class="entry-card is-exam">
          <div class="entry-top">
            <span class="entry-time">${e.date ? Store.formatDisplayDate(e.date) : 'No Date'}</span>
            <span class="badge ${e.session === 'Morning' ? 'badge-warn' : 'badge-primary'}">${esc(e.session)}</span>
          </div>
          <div class="entry-meta">
            <span>Exam Date: <strong>${esc(e.date)}</strong></span>
            <span>Session: <strong>${esc(e.session)}</strong></span>
          </div>
          <div class="entry-actions">
            <button class="btn-text" type="button" data-jump-date="${esc(e.date)}">Open Date</button>
            <button class="btn-text" type="button" data-edit-sched="exam" data-id="${esc(e.id)}">Edit</button>
            <button class="btn-text btn-text-danger" type="button" data-del-sched="exam" data-id="${esc(e.id)}">Delete</button>
          </div>
        </article>
      `).join('');
    } else {
      const items = state.activities
        .filter(a => !q || `${a.category} ${a.title} ${a.startDate} ${a.endDate} ${a.notes}`.toLowerCase().includes(q))
        .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));

      if (!items.length) {
        container.innerHTML = `<div class="empty-state">No academic activities yet. Add Exam Forms, Vacations, Semester, or Mid Exam dates.</div>`;
        return;
      }

      container.innerHTML = items.map(a => `
        <div class="stack-list">
          ${renderActivityCard(a, '')}
          <div class="entry-actions" style="margin-top:-14px;background:var(--surface);padding:6px 12px 10px;border:1px solid var(--border);border-top:none;border-radius:0 0 14px 14px">
            <button class="btn-text" type="button" data-jump-date="${esc(a.startDate)}">Open Start</button>
            <button class="btn-text" type="button" data-edit-sched="activity" data-id="${esc(a.id)}">Edit</button>
            <button class="btn-text btn-text-danger" type="button" data-del-sched="activity" data-id="${esc(a.id)}">Delete</button>
          </div>
        </div>
      `).join('');
    }
  }

  // ---------------- REMINDERS TAB ----------------
  function renderTodoCard(t) {
    const prioClass = t.priority === 'high' ? 'badge-danger' : (t.priority === 'medium' ? 'badge-warn' : 'badge-success');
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
      el.textContent = 'Alerts: Use Export .ICS Calendar';
      return;
    }
    const perm = Notification.permission;
    el.textContent = perm === 'granted'
      ? 'Browser Alerts: Active'
      : (perm === 'denied' ? 'Browser Alerts: Blocked in settings' : 'Browser Alerts: Not enabled yet');
  }

  function renderRemindersTab() {
    updateNotificationStatusLabel();
    const today = Store.toISODate(new Date());

    $('set-morning-time').value = state.settings.examMorningTime || '09:30';
    $('set-evening-time').value = state.settings.examEveningTime || '14:00';
    $('set-lecture-lead').value = String(state.settings.lectureLeadMinutes ?? 15);
    $('set-exam-lead').value = String(state.settings.examLeadMinutes ?? 60);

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
      $('todo-list-container').innerHTML = `<div class="empty-state">No tasks in this view. Tap "+ New Task" to add one.</div>`;
    } else {
      $('todo-list-container').innerHTML = filtered.map(renderTodoCard).join('');
    }
  }

  function importJsonBackup(data) {
    state = {
      version: 2,
      theme: data.theme || state.theme,
      settings: Object.assign({}, state.settings, data.settings || {}),
      classes: Array.isArray(data.classes) ? data.classes : state.classes,
      exams: Array.isArray(data.exams) ? data.exams : state.exams,
      activities: Array.isArray(data.activities) ? data.activities : state.activities,
      todos: Array.isArray(data.todos) ? data.todos : state.todos,
      firedReminders: data.firedReminders || {}
    };
    Store.saveState(state);
    applyTheme();
    updateHeaderAndBadges();
    showToast('Backup restored!');
    switchTab('day');
  }

  function showInAppBanner(title, text) {
    $('reminder-banner-title').textContent = title;
    $('reminder-banner-text').textContent = text;
    $('reminder-banner').classList.remove('hidden');
  }

  // ---------------- EVENTS ----------------
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('btn-quick-manual').addEventListener('click', () => openManualFor('class', selectedDate));

    $('btn-theme-toggle').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      Store.saveState(state);
      applyTheme();
    });

    $('btn-notif-bell').addEventListener('click', () => {
      switchTab('reminders');
      Reminders.checkDueReminders(state, showInAppBanner);
    });

    $('btn-dismiss-banner').addEventListener('click', () => {
      $('reminder-banner').classList.add('hidden');
    });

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

    // Day Tab
    $('btn-prev-day').addEventListener('click', () => setSelectedDate(Store.addDaysISO(selectedDate, -1)));
    $('btn-next-day').addEventListener('click', () => setSelectedDate(Store.addDaysISO(selectedDate, 1)));
    $('selected-date-input').addEventListener('change', e => { if (e.target.value) setSelectedDate(e.target.value); });
    $('day-branch-filter').addEventListener('change', renderDayTab);

    document.querySelectorAll('[data-quick-date]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.quickDate;
        const today = Store.toISODate(new Date());
        if (mode === 'today') setSelectedDate(today);
        if (mode === 'tomorrow') setSelectedDate(Store.addDaysISO(today, 1));
        if (mode === 'next-exam') {
          const upcoming = state.exams.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
          if (upcoming.length) setSelectedDate(upcoming[0].date);
          else showToast('No upcoming exam dates.');
        }
      });
    });

    $('btn-toggle-calendar').addEventListener('click', () => {
      const wrap = $('month-calendar-wrap');
      wrap.classList.toggle('hidden');
      $('btn-toggle-calendar').textContent = wrap.classList.contains('hidden') ? 'Calendar' : 'Hide';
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
      if (pick) { setSelectedDate(pick.dataset.pickDate); return; }
      const jumpMan = e.target.closest('[data-jump-manual]');
      if (jumpMan) { openManualFor(jumpMan.dataset.jumpManual, selectedDate); }
    });

    // Manual Entry Tab
    document.querySelectorAll('[data-manual-kind]').forEach(btn => {
      btn.addEventListener('click', () => setManualKind(btn.dataset.manualKind));
    });
    document.querySelectorAll('[data-mc-type]').forEach(btn => {
      btn.addEventListener('click', () => setClassTypeToggle(btn.dataset.mcType));
    });
    document.querySelectorAll('[data-me-session]').forEach(btn => {
      btn.addEventListener('click', () => setExamSessionToggle(btn.dataset.meSession));
    });
    document.querySelectorAll('[data-act-preset]').forEach(btn => {
      btn.addEventListener('click', () => setActivityPreset(btn.dataset.actPreset));
    });

    $('mc-cancel-edit').addEventListener('click', resetManualClassForm);
    $('me-cancel-edit').addEventListener('click', resetManualExamForm);
    $('ma-cancel-edit').addEventListener('click', resetManualActivityForm);
    $('mt-cancel-edit').addEventListener('click', resetManualTodoForm);

    $('manual-class-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('mc-id').value;
      const item = {
        id: id || Store.uid('cls'),
        day: $('mc-day').value,
        time: $('mc-time').value.trim(),
        branch: $('mc-branch').value.trim(),
        type: $('mc-type').value
      };
      const idx = id ? state.classes.findIndex(c => c.id === id) : -1;
      if (idx !== -1) state.classes[idx] = item;
      else state.classes.push(item);
      Store.saveState(state);
      resetManualClassForm();
      updateHeaderAndBadges();
      showToast('Class saved!');
    });

    $('manual-exam-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('me-id').value;
      const item = {
        id: id || Store.uid('exm'),
        date: $('me-date').value,
        session: $('me-session').value
      };
      const idx = id ? state.exams.findIndex(x => x.id === id) : -1;
      if (idx !== -1) state.exams[idx] = item;
      else state.exams.push(item);
      Store.saveState(state);
      resetManualExamForm();
      updateHeaderAndBadges();
      showToast('Exam date saved!');
    });

    $('manual-activity-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('ma-id').value;
      const start = $('ma-start').value;
      const end = $('ma-end').value;
      const item = {
        id: id || Store.uid('act'),
        category: $('ma-category').value,
        title: $('ma-title').value.trim(),
        startDate: start,
        endDate: end && end >= start ? end : start,
        remindDaysBefore: $('ma-remind-days').value,
        notes: $('ma-notes').value.trim(),
        completed: false
      };
      const idx = id ? state.activities.findIndex(a => a.id === id) : -1;
      if (idx !== -1) state.activities[idx] = item;
      else state.activities.push(item);
      Store.saveState(state);
      resetManualActivityForm();
      updateHeaderAndBadges();
      showToast('Activity reminder saved!');
    });

    $('manual-todo-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = $('mt-id').value;
      const item = {
        id: id || Store.uid('todo'),
        title: $('mt-title').value.trim(),
        date: $('mt-date').value,
        time: $('mt-time').value,
        category: $('mt-category').value,
        priority: $('mt-priority').value,
        remindMinutes: $('mt-remind').value,
        notes: $('mt-notes').value.trim(),
        completed: false,
        firedAt: null
      };
      const idx = id ? state.todos.findIndex(t => t.id === id) : -1;
      if (idx !== -1) {
        item.completed = state.todos[idx].completed;
        state.todos[idx] = item;
      } else {
        state.todos.push(item);
      }
      Store.saveState(state);
      resetManualTodoForm();
      updateHeaderAndBadges();
      showToast('To-Do saved!');
    });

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
      if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFileUpload(e.dataTransfer.files[0]);
    });

    $('timetable-file-input').addEventListener('change', e => {
      if (e.target.files && e.target.files[0]) {
        handleFileUpload(e.target.files[0]);
        e.target.value = '';
      }
    });

    $('btn-parse-text').addEventListener('click', () => {
      const txt = $('paste-schedule-input').value.trim();
      if (!txt) return showToast('Paste schedule text first.');
      const rows = Parsers.textToRows(txt);
      showImportPreview(Parsers.parseRowsToSchedule(rows, importKindPref), txt);
    });

    $('btn-reparse-raw').addEventListener('click', () => {
      const txt = $('raw-extracted-text').value.trim();
      const rows = Parsers.textToRows(txt);
      showImportPreview(Parsers.parseRowsToSchedule(rows, importKindPref), txt, pendingImport.sheets);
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
        const remapped = Parsers.applyMappingToRows(pendingImport.rawRows, pendingImport.mapping, pendingImport.kind);
        pendingImport.entries = remapped.entries;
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
      const remapped = Parsers.applyMappingToRows(pendingImport.rawRows, pendingImport.mapping, $('preview-target-type').value);
      pendingImport.entries = remapped.entries;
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

      if (targetKind === 'class') {
        const formatted = pendingImport.entries.map(e => ({
          id: Store.uid('cls'),
          day: Store.normalizeDayName(e.day) || 'Monday',
          time: e.time || '',
          branch: e.branch || 'General',
          type: Store.normalizeClassType(e.type)
        }));
        state.classes = mode === 'replace' ? formatted : state.classes.concat(formatted);
      } else {
        const formatted = pendingImport.entries.map(e => ({
          id: Store.uid('exm'),
          date: Parsers.normalizeDateString(e.date) || selectedDate,
          session: Store.normalizeSession(e.session)
        }));
        state.exams = mode === 'replace' ? formatted : state.exams.concat(formatted);
      }

      Store.saveState(state);
      updateHeaderAndBadges();
      $('import-preview-card').classList.add('hidden');
      $('sheet-select-card').classList.add('hidden');
      showToast(`Saved ${pendingImport.entries.length} ${targetKind} entries!`);
      switchTab('day');
    });

    $('btn-load-demo').addEventListener('click', () => {
      state = Store.createDemoData();
      Store.saveState(state);
      updateHeaderAndBadges();
      showToast('Sample timetable, exams, and activities loaded!');
      switchTab('day');
    });

    $('btn-dl-class-tpl').addEventListener('click', () => {
      const csv = 'Day,Time,Branch,Lecture / Lab\nMonday,09:00 - 10:00,CSE,Lecture\nMonday,11:00 - 13:00,CSE,Lab\nTuesday,10:00 - 11:00,IT,Lecture\n';
      downloadTextFile('class-timetable-template.csv', csv, 'text/csv');
    });

    $('btn-dl-exam-tpl').addEventListener('click', () => {
      const today = Store.toISODate(new Date());
      const csv = `Exam Date,Morning / Evening\n${today},Morning\n${Store.addDaysISO(today, 2)},Evening\n`;
      downloadTextFile('exam-schedule-template.csv', csv, 'text/csv');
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
    $('btn-sched-add').addEventListener('click', () => {
      const map = { classes: 'class', exams: 'exam', activities: 'activity' };
      openManualFor(map[schedView] || 'class', selectedDate);
    });

    $('schedules-list-container').addEventListener('click', e => {
      const jump = e.target.closest('[data-jump-date]');
      if (jump && jump.dataset.jumpDate) {
        setSelectedDate(jump.dataset.jumpDate);
        switchTab('day');
        return;
      }
      const editBtn = e.target.closest('[data-edit-sched]');
      if (editBtn) {
        const kind = editBtn.dataset.editSched;
        const id = editBtn.dataset.id;
        if (kind === 'class') {
          const item = state.classes.find(x => x.id === id);
          if (!item) return;
          $('mc-id').value = item.id;
          $('mc-day').value = item.day;
          $('mc-time').value = item.time;
          $('mc-branch').value = item.branch;
          setClassTypeToggle(item.type || 'Lecture');
          $('mc-cancel-edit').classList.remove('hidden');
          openManualFor('class');
        } else if (kind === 'exam') {
          const item = state.exams.find(x => x.id === id);
          if (!item) return;
          $('me-id').value = item.id;
          $('me-date').value = item.date;
          setExamSessionToggle(item.session || 'Morning');
          $('me-cancel-edit').classList.remove('hidden');
          openManualFor('exam');
        } else {
          const item = state.activities.find(x => x.id === id);
          if (!item) return;
          $('ma-id').value = item.id;
          setActivityPreset(item.category || 'Custom Activity');
          $('ma-title').value = item.title;
          $('ma-start').value = item.startDate;
          $('ma-end').value = item.endDate || '';
          $('ma-remind-days').value = String(item.remindDaysBefore ?? '1');
          $('ma-notes').value = item.notes || '';
          $('ma-cancel-edit').classList.remove('hidden');
          openManualFor('activity');
        }
        return;
      }
      const delBtn = e.target.closest('[data-del-sched]');
      if (delBtn) {
        const kind = delBtn.dataset.delSched;
        const id = delBtn.dataset.id;
        if (kind === 'class') state.classes = state.classes.filter(x => x.id !== id);
        else if (kind === 'exam') state.exams = state.exams.filter(x => x.id !== id);
        else state.activities = state.activities.filter(x => x.id !== id);
        Store.saveState(state);
        updateHeaderAndBadges();
        renderSchedulesTab();
        showToast('Deleted');
      }
    });

    // Reminders Tab & Day Tasks
    $('btn-new-todo').addEventListener('click', () => {
      resetManualTodoForm();
      openManualFor('todo', selectedDate);
    });

    document.querySelectorAll('[data-todo-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        todoFilter = btn.dataset.todoFilter;
        document.querySelectorAll('[data-todo-filter]').forEach(b => b.classList.toggle('active', b === btn));
        renderRemindersTab();
      });
    });

    $('btn-enable-notifs').addEventListener('click', async () => {
      const res = await Reminders.requestNotificationPermission();
      updateNotificationStatusLabel();
      if (res === 'granted') {
        showToast('Alerts enabled!');
        Reminders.sendAlert('DutyDay Alerts Active', 'You will get reminders for classes, exams, and activities.', showInAppBanner);
      } else {
        showToast('Use Export .ICS Calendar for native phone alarms.');
      }
    });

    $('btn-export-ics').addEventListener('click', () => {
      downloadTextFile('dutyday-calendar.ics', Reminders.generateICS(state), 'text/calendar');
      showToast('Calendar (.ics) exported!');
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
          if (activeTab === 'reminders') renderRemindersTab();
        }
        return;
      }
      const editBtn = e.target.closest('[data-edit-todo]');
      if (editBtn) {
        const t = state.todos.find(x => x.id === editBtn.dataset.editTodo);
        if (!t) return;
        $('mt-id').value = t.id;
        $('mt-title').value = t.title;
        $('mt-date').value = t.date || '';
        $('mt-time').value = t.time || '09:00';
        $('mt-category').value = t.category || 'Class Work';
        $('mt-priority').value = t.priority || 'medium';
        $('mt-remind').value = String(t.remindMinutes ?? '15');
        $('mt-notes').value = t.notes || '';
        $('mt-cancel-edit').classList.remove('hidden');
        openManualFor('todo');
        return;
      }
      const delBtn = e.target.closest('[data-del-todo]');
      if (delBtn) {
        state.todos = state.todos.filter(x => x.id !== delBtn.dataset.delTodo);
        Store.saveState(state);
        updateHeaderAndBadges();
        if (activeTab === 'day') renderDayTab();
        if (activeTab === 'reminders') renderRemindersTab();
        showToast('Task deleted');
      }
    }

    $('todo-list-container').addEventListener('click', handleTodoListClick);
    $('day-tasks-list').addEventListener('click', handleTodoListClick);

    // Settings & Backup
    $('settings-form').addEventListener('submit', e => {
      e.preventDefault();
      state.settings = {
        examMorningTime: $('set-morning-time').value || '09:30',
        examEveningTime: $('set-evening-time').value || '14:00',
        lectureLeadMinutes: parseInt($('set-lecture-lead').value, 10),
        examLeadMinutes: parseInt($('set-exam-lead').value, 10)
      };
      Store.saveState(state);
      showToast('Alert times saved!');
    });

    $('btn-export-backup').addEventListener('click', () => {
      downloadTextFile(`dutyday-backup-${Store.toISODate(new Date())}.json`, JSON.stringify(state, null, 2), 'application/json');
      showToast('Backup downloaded.');
    });

    $('input-import-backup').addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try { importJsonBackup(JSON.parse(await f.text())); }
      catch (_) { showToast('Invalid JSON backup file.'); }
      e.target.value = '';
    });

    $('btn-reset-demo').addEventListener('click', () => {
      if (!confirm('Restore sample timetable, exams, and activities?')) return;
      state = Store.createDemoData();
      Store.saveState(state);
      updateHeaderAndBadges();
      renderRemindersTab();
      showToast('Sample data restored.');
    });

    $('btn-clear-all').addEventListener('click', () => {
      if (!confirm('Clear all classes, exams, activities, and tasks?')) return;
      state.classes = [];
      state.exams = [];
      state.activities = [];
      state.todos = [];
      state.firedReminders = {};
      Store.saveState(state);
      updateHeaderAndBadges();
      renderRemindersTab();
      showToast('All data cleared.');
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
    updateHeaderAndBadges();
    renderDayTab();
    registerServiceWorker();
    Reminders.checkDueReminders(state, showInAppBanner);
    setInterval(() => Reminders.checkDueReminders(state, showInAppBanner), 30000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
