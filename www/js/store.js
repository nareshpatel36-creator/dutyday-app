(function () {
  const STORAGE_KEY = 'dutyday_state_v3';
  const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const EXAM_TYPE_PRESETS = ['End Sem', 'Mid Exam', 'Practical', 'Internal', 'Remedial', 'Viva'];
  const COLLEGE_PRESETS = [
    'Exam Forms',
    'Semester Start / End',
    'Diwali Vacation',
    'Summer Vacation',
    'Mid Exam',
    'Other'
  ];

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toISODate(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseISODate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return new Date();
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDaysISO(iso, delta) {
    const d = parseISODate(iso);
    d.setDate(d.getDate() + delta);
    return toISODate(d);
  }

  function getWeekdayName(iso) {
    return DAYS_OF_WEEK[parseISODate(iso).getDay()];
  }

  function formatDisplayDate(iso) {
    if (!iso) return '';
    const d = parseISODate(iso);
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function normalizeDayName(raw) {
    if (!raw) return '';
    const s = String(raw).trim().toLowerCase();
    const map = {
      sun: 'Sunday', sunday: 'Sunday',
      mon: 'Monday', monday: 'Monday',
      tue: 'Tuesday', tues: 'Tuesday', tuesday: 'Tuesday',
      wed: 'Wednesday', wednesday: 'Wednesday',
      thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', thursday: 'Thursday',
      fri: 'Friday', friday: 'Friday',
      sat: 'Saturday', saturday: 'Saturday'
    };
    if (map[s]) return map[s];
    for (const full of DAYS_OF_WEEK) {
      if (s.startsWith(full.toLowerCase().slice(0, 3))) return full;
    }
    return '';
  }

  function normalizeSession(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s.startsWith('eve') || s.includes('afternoon') || s.includes('pm') || s.includes('2nd')) {
      return 'Evening';
    }
    return 'Morning';
  }

  function normalizeClassType(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s.includes('lab') || s.includes('prac')) return 'Lab';
    return 'Lecture';
  }

  function parseTimeMinutes(timeStr) {
    if (!timeStr) return 9999;
    const match = String(timeStr).match(/(\d{1,2})[:.](\d{2})\s*(am|pm)?/i);
    if (!match) return 9999;
    let h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const mer = (match[3] || '').toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    return h * 60 + m;
  }

  function extractStartTimeHHMM(timeStr) {
    const mins = parseTimeMinutes(timeStr);
    if (mins === 9999) return '';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${pad2(h)}:${pad2(m)}`;
  }

  function createDemoData() {
    const today = toISODate(new Date());
    const tomorrow = addDaysISO(today, 1);
    const dayPlus2 = addDaysISO(today, 2);
    const dayPlus5 = addDaysISO(today, 5);
    const dayPlus10 = addDaysISO(today, 10);
    const dayPlus18 = addDaysISO(today, 18);
    const todayWeekday = getWeekdayName(today);
    const tomorrowWeekday = getWeekdayName(tomorrow);

    const classes = [
      { id: uid('cls'), day: 'Monday', time: '09:00 - 10:00', branch: 'CSE', type: 'Lecture' },
      { id: uid('cls'), day: 'Monday', time: '11:00 - 13:00', branch: 'CSE', type: 'Lab' },
      { id: uid('cls'), day: 'Tuesday', time: '10:00 - 11:00', branch: 'IT', type: 'Lecture' },
      { id: uid('cls'), day: 'Wednesday', time: '09:00 - 10:00', branch: 'CSE', type: 'Lecture' },
      { id: uid('cls'), day: 'Thursday', time: '14:00 - 16:00', branch: 'ECE', type: 'Lab' },
      { id: uid('cls'), day: 'Friday', time: '10:00 - 11:00', branch: 'CSE', type: 'Lecture' },
      { id: uid('cls'), day: 'Saturday', time: '09:30 - 11:30', branch: 'IT', type: 'Lab' }
    ];

    if (!classes.some(c => c.day === todayWeekday)) {
      classes.push({ id: uid('cls'), day: todayWeekday, time: '10:00 - 11:00', branch: 'CSE', type: 'Lecture' });
      classes.push({ id: uid('cls'), day: todayWeekday, time: '14:00 - 16:00', branch: 'IT', type: 'Lab' });
    }
    if (!classes.some(c => c.day === tomorrowWeekday)) {
      classes.push({ id: uid('cls'), day: tomorrowWeekday, time: '09:00 - 10:00', branch: 'CSE', type: 'Lecture' });
    }

    // Exam: Date of Exam, Type of Exam, Session of Exam
    const exams = [
      { id: uid('exm'), date: today, examType: 'End Sem', session: 'Morning' },
      { id: uid('exm'), date: tomorrow, examType: 'Practical', session: 'Evening' },
      { id: uid('exm'), date: dayPlus2, examType: 'Mid Exam', session: 'Morning' },
      { id: uid('exm'), date: dayPlus5, examType: 'Remedial', session: 'Evening' }
    ];

    // College Reminders
    const collegeReminders = [
      {
        id: uid('col'),
        category: 'Exam Forms',
        title: 'Exam Form Submission',
        startDate: today,
        endDate: dayPlus5,
        remindDaysBefore: 1,
        notes: 'Regular & backlog exam form window',
        completed: false
      },
      {
        id: uid('col'),
        category: 'Mid Exam',
        title: 'Mid Exam Dates',
        startDate: dayPlus10,
        endDate: dayPlus18,
        remindDaysBefore: 2,
        notes: 'Mid-semester exam window',
        completed: false
      }
    ];

    // Personal Reminders
    const personalReminders = [
      {
        id: uid('per'),
        title: 'Finalize question paper seal check',
        date: today,
        time: '09:30',
        priority: 'high',
        remindMinutes: 15,
        notes: 'Before morning session starts',
        completed: false,
        firedAt: null
      },
      {
        id: uid('per'),
        title: 'Check lab attendance register',
        date: tomorrow,
        time: '11:00',
        priority: 'medium',
        remindMinutes: 30,
        notes: '',
        completed: false,
        firedAt: null
      }
    ];

    return {
      version: 3,
      theme: 'light',
      settings: {
        examMorningTime: '09:30',
        examEveningTime: '14:00',
        lectureLeadMinutes: 15,
        examLeadMinutes: 60
      },
      classes,
      exams,
      collegeReminders,
      personalReminders,
      firedReminders: {}
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          version: 3,
          theme: parsed.theme || 'light',
          settings: Object.assign({
            examMorningTime: '09:30',
            examEveningTime: '14:00',
            lectureLeadMinutes: 15,
            examLeadMinutes: 60
          }, parsed.settings || {}),
          classes: Array.isArray(parsed.classes) ? parsed.classes : [],
          exams: Array.isArray(parsed.exams) ? parsed.exams.map(e => ({
            id: e.id || uid('exm'),
            date: e.date || '',
            examType: e.examType || 'Regular',
            session: normalizeSession(e.session)
          })) : [],
          collegeReminders: Array.isArray(parsed.collegeReminders) ? parsed.collegeReminders : [],
          personalReminders: Array.isArray(parsed.personalReminders) ? parsed.personalReminders : [],
          firedReminders: parsed.firedReminders || {}
        };
      }

      // Migrate from v2 if user already saved data
      const v2Raw = localStorage.getItem('dutyday_state_v2');
      if (v2Raw) {
        const v2 = JSON.parse(v2Raw);
        const migrated = {
          version: 3,
          theme: v2.theme || 'light',
          settings: Object.assign({
            examMorningTime: '09:30',
            examEveningTime: '14:00',
            lectureLeadMinutes: 15,
            examLeadMinutes: 60
          }, v2.settings || {}),
          classes: Array.isArray(v2.classes) ? v2.classes : [],
          exams: Array.isArray(v2.exams) ? v2.exams.map(e => ({
            id: e.id || uid('exm'),
            date: e.date || '',
            examType: e.examType || 'Regular',
            session: normalizeSession(e.session)
          })) : [],
          collegeReminders: Array.isArray(v2.activities) ? v2.activities : [],
          personalReminders: Array.isArray(v2.todos) ? v2.todos : [],
          firedReminders: v2.firedReminders || {}
        };
        saveState(migrated);
        return migrated;
      }

      const demo = createDemoData();
      saveState(demo);
      return demo;
    } catch (e) {
      console.error('Failed to load state:', e);
      return createDemoData();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('Failed to save state:', e);
    }
  }

  window.DutyDay = window.DutyDay || {};
  window.DutyDay.Store = {
    DAYS_OF_WEEK,
    SHORT_DAYS,
    EXAM_TYPE_PRESETS,
    COLLEGE_PRESETS,
    toISODate,
    parseISODate,
    addDaysISO,
    getWeekdayName,
    formatDisplayDate,
    uid,
    normalizeDayName,
    normalizeSession,
    normalizeClassType,
    parseTimeMinutes,
    extractStartTimeHHMM,
    createDemoData,
    loadState,
    saveState
  };
})();
