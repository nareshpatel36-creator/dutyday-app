(function () {
  const STORAGE_KEY = 'dutyday_state_v1';
  const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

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
    const dayPlus4 = addDaysISO(today, 4);
    const todayWeekday = getWeekdayName(today);
    const tomorrowWeekday = getWeekdayName(tomorrow);

    const classes = [
      { id: uid('cls'), day: 'Monday', time: '09:00 - 10:00', subject: 'Operating Systems', room: 'Room 302', batch: 'TY-CS A', faculty: 'Prof. A. Sharma' },
      { id: uid('cls'), day: 'Monday', time: '11:15 - 12:15', subject: 'Computer Networks Lab', room: 'Lab 2', batch: 'TY-CS B1', faculty: 'Prof. A. Sharma' },
      { id: uid('cls'), day: 'Tuesday', time: '10:00 - 11:00', subject: 'Data Structures', room: 'Room 204', batch: 'SY-CS A', faculty: 'Prof. A. Sharma' },
      { id: uid('cls'), day: 'Tuesday', time: '14:00 - 15:00', subject: 'Database Systems', room: 'Room 108', batch: 'SY-IT', faculty: 'Prof. R. Verma' },
      { id: uid('cls'), day: 'Wednesday', time: '09:00 - 10:00', subject: 'Operating Systems', room: 'Room 302', batch: 'TY-CS A', faculty: 'Prof. A. Sharma' },
      { id: uid('cls'), day: 'Thursday', time: '11:15 - 12:15', subject: 'Data Structures', room: 'Room 204', batch: 'SY-CS A', faculty: 'Prof. A. Sharma' },
      { id: uid('cls'), day: 'Friday', time: '10:00 - 11:00', subject: 'OS Practical', room: 'Lab 1', batch: 'TY-CS A2', faculty: 'Prof. A. Sharma' },
      { id: uid('cls'), day: 'Saturday', time: '09:30 - 10:30', subject: 'Project Mentoring', room: 'Seminar Hall', batch: 'BE-CS', faculty: 'Prof. A. Sharma' }
    ];

    // Ensure today & tomorrow have at least one lecture for immediate first-launch clarity
    if (!classes.some(c => c.day === todayWeekday && c.faculty.includes('Sharma'))) {
      classes.push({ id: uid('cls'), day: todayWeekday, time: '10:00 - 11:00', subject: 'Operating Systems', room: 'Room 302', batch: 'TY-CS A', faculty: 'Prof. A. Sharma' });
    }
    if (!classes.some(c => c.day === tomorrowWeekday && c.faculty.includes('Sharma'))) {
      classes.push({ id: uid('cls'), day: tomorrowWeekday, time: '09:00 - 10:00', subject: 'Data Structures', room: 'Room 204', batch: 'SY-CS A', faculty: 'Prof. A. Sharma' });
    }

    const exams = [
      { id: uid('exm'), date: today, time: '10:00 - 13:00', subject: 'Data Structures (Sem III)', room: 'Hall 204', batch: 'Morning Session', faculty: 'Prof. A. Sharma', role: 'Senior Supervisor' },
      { id: uid('exm'), date: today, time: '10:00 - 13:00', subject: 'Data Structures (Sem III)', room: 'Hall 205', batch: 'Morning Session', faculty: 'Prof. R. Verma', role: 'Jr. Supervisor' },
      { id: uid('exm'), date: today, time: '10:00 - 13:00', subject: 'Discrete Math (Sem III)', room: 'Hall 101', batch: 'Morning Session', faculty: 'Dr. K. Patel', role: 'Supervisor' },
      { id: uid('exm'), date: today, time: '14:30 - 17:30', subject: 'Computer Graphics (Sem V)', room: 'Hall 301', batch: 'Afternoon Session', faculty: 'Prof. M. Nair', role: 'Reliever' },

      { id: uid('exm'), date: tomorrow, time: '10:00 - 13:00', subject: 'Operating Systems (Sem V)', room: 'Hall 102', batch: 'Morning Session', faculty: 'Dr. K. Patel', role: 'Senior Supervisor' },
      { id: uid('exm'), date: tomorrow, time: '10:00 - 13:00', subject: 'Operating Systems (Sem V)', room: 'Hall 103', batch: 'Morning Session', faculty: 'Prof. S. Kulkarni', role: 'Supervisor' },

      { id: uid('exm'), date: dayPlus2, time: '14:30 - 17:30', subject: 'Database Management (Sem IV)', room: 'Hall 204', batch: 'Afternoon Session', faculty: 'Prof. A. Sharma', role: 'Supervisor' },
      { id: uid('exm'), date: dayPlus2, time: '14:30 - 17:30', subject: 'Database Management (Sem IV)', room: 'Hall 205', batch: 'Afternoon Session', faculty: 'Prof. N. Joshi', role: 'Jr. Supervisor' },

      { id: uid('exm'), date: dayPlus4, time: '10:00 - 13:00', subject: 'Computer Networks (Sem VI)', room: 'Lab 2', batch: 'Practical Exam', faculty: 'Prof. A. Sharma', role: 'Internal Examiner' }
    ];

    const todos = [
      { id: uid('todo'), title: 'Collect sealed question paper packet (Hall 204)', date: today, time: '09:30', category: 'Exam Duty', priority: 'high', remindMinutes: 15, notes: 'Report to Exam Cell 30 mins early', completed: false, firedAt: null },
      { id: uid('todo'), title: 'Upload OS Unit 4 slides for TY-CS A', date: tomorrow, time: '17:00', category: 'Lecture Prep', priority: 'medium', remindMinutes: 30, notes: 'Include deadlock numericals', completed: false, firedAt: null },
      { id: uid('todo'), title: 'Submit internal practical marks sheet', date: dayPlus2, time: '12:00', category: 'Admin', priority: 'high', remindMinutes: 60, notes: 'Signed copy to HOD office', completed: false, firedAt: null }
    ];

    return {
      version: 1,
      theme: 'light',
      profile: {
        name: 'Prof. A. Sharma',
        aliases: 'AS, A. Sharma, Sharma',
        department: 'Computer Science & Engineering',
        lectureLeadMinutes: 15,
        examLeadMinutes: 60,
        noteExamOverlap: true
      },
      classes,
      exams,
      todos,
      firedScheduleReminders: {}
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const demo = createDemoData();
        saveState(demo);
        return demo;
      }
      const parsed = JSON.parse(raw);
      return {
        version: 1,
        theme: parsed.theme || 'light',
        profile: Object.assign({
          name: '',
          aliases: '',
          department: '',
          lectureLeadMinutes: 15,
          examLeadMinutes: 60,
          noteExamOverlap: true
        }, parsed.profile || {}),
        classes: Array.isArray(parsed.classes) ? parsed.classes : [],
        exams: Array.isArray(parsed.exams) ? parsed.exams : [],
        todos: Array.isArray(parsed.todos) ? parsed.todos : [],
        firedScheduleReminders: parsed.firedScheduleReminders || {}
      };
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

  function getProfileTokens(profile) {
    const tokens = [];
    if (profile && profile.name) tokens.push(profile.name.trim().toLowerCase());
    if (profile && profile.aliases) {
      profile.aliases.split(',').forEach(part => {
        const clean = part.trim().toLowerCase();
        if (clean) tokens.push(clean);
      });
    }
    return [...new Set(tokens)].filter(Boolean);
  }

  function isMine(facultyStr, profile) {
    if (!facultyStr) return false;
    const target = String(facultyStr).trim().toLowerCase();
    if (!target) return false;
    const tokens = getProfileTokens(profile);
    if (!tokens.length) return false;

    for (const token of tokens) {
      if (target === token) return true;
      if (token.length <= 4) {
        // Short initials/code: match whole word boundaries to avoid false positives
        const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
        if (re.test(target)) return true;
      } else if (target.includes(token) || token.includes(target)) {
        return true;
      }
    }
    return false;
  }

  window.DutyDay = window.DutyDay || {};
  window.DutyDay.Store = {
    DAYS_OF_WEEK,
    SHORT_DAYS,
    toISODate,
    parseISODate,
    addDaysISO,
    getWeekdayName,
    formatDisplayDate,
    uid,
    normalizeDayName,
    parseTimeMinutes,
    extractStartTimeHHMM,
    createDemoData,
    loadState,
    saveState,
    isMine
  };
})();
