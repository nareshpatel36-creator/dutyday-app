(function () {
  const Store = window.DutyDay.Store;

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toICSDateTime(dateObj) {
    return `${dateObj.getFullYear()}${pad2(dateObj.getMonth() + 1)}${pad2(dateObj.getDate())}T${pad2(dateObj.getHours())}${pad2(dateObj.getMinutes())}00`;
  }

  function escapeICS(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  }

  function buildEventTimestamp(isoDate, hhmm) {
    if (!isoDate || !hhmm) return null;
    const d = Store.parseISODate(isoDate);
    const [h, m] = hhmm.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    d.setHours(h, m, 0, 0);
    return d.getTime();
  }

  async function requestNotificationPermission() {
    if (!('Notification' in window)) {
      return 'unsupported';
    }
    if (Notification.permission === 'granted') return 'granted';
    return await Notification.requestPermission();
  }

  async function sendAlert(title, body, onInAppBanner) {
    if (onInAppBanner) {
      onInAppBanner(title, body);
    }
    if ('vibrate' in navigator) {
      try { navigator.vibrate([180, 80, 180]); } catch (_) {}
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && reg.showNotification) {
            await reg.showNotification(title, {
              body,
              icon: './icons/icon-192.svg',
              badge: './icons/icon-192.svg',
              tag: `dutyday-${title}`
            });
            return;
          }
        }
        new Notification(title, { body, icon: './icons/icon-192.svg' });
      } catch (e) {
        console.warn('Notification error:', e);
      }
    }
  }

  function checkDueReminders(state, onInAppBanner) {
    const now = Date.now();
    const todayISO = Store.toISODate(new Date());
    const todayWeekday = Store.getWeekdayName(todayISO);
    let dirty = false;

    // 1. Check To-Do reminders
    state.todos.forEach(todo => {
      if (todo.completed || todo.firedAt || !todo.date) return;
      if (todo.remindMinutes === 'none' || todo.remindMinutes === null || todo.remindMinutes === undefined) return;
      const hhmm = todo.time || '09:00';
      const dueMs = buildEventTimestamp(todo.date, hhmm);
      if (!dueMs) return;
      const offsetMs = Number(todo.remindMinutes) * 60 * 1000;
      const triggerMs = dueMs - offsetMs;
      // Trigger if within [triggerMs, dueMs + 12 hours]
      if (now >= triggerMs && now <= dueMs + 12 * 3600 * 1000) {
        todo.firedAt = now;
        dirty = true;
        sendAlert(`To-Do: ${todo.title}`, `${todo.date} at ${hhmm}${todo.notes ? ' — ' + todo.notes : ''}`, onInAppBanner);
      }
    });

    // 2. Check Today's My Lectures
    const lecLead = Number(state.profile.lectureLeadMinutes || 0);
    if (lecLead > 0) {
      state.classes.forEach(cls => {
        if (cls.day !== todayWeekday) return;
        if (!Store.isMine(cls.faculty, state.profile)) return;
        const hhmm = Store.extractStartTimeHHMM(cls.time);
        if (!hhmm) return;
        const startMs = buildEventTimestamp(todayISO, hhmm);
        const triggerMs = startMs - lecLead * 60 * 1000;
        const fireKey = `cls_${todayISO}_${cls.id}`;
        if (!state.firedScheduleReminders[fireKey] && now >= triggerMs && now <= startMs + 10 * 60 * 1000) {
          state.firedScheduleReminders[fireKey] = now;
          dirty = true;
          sendAlert(
            `Lecture in ${cls.room || 'Class'}: ${cls.subject}`,
            `${cls.time}${cls.batch ? ' • ' + cls.batch : ''}`,
            onInAppBanner
          );
        }
      });
    }

    // 3. Check Today's & Tomorrow's My Exam Duties
    const examLead = Number(state.profile.examLeadMinutes || 0);
    if (examLead > 0) {
      state.exams.forEach(ex => {
        if (!Store.isMine(ex.faculty, state.profile)) return;
        const hhmm = Store.extractStartTimeHHMM(ex.time);
        if (!ex.date || !hhmm) return;
        const startMs = buildEventTimestamp(ex.date, hhmm);
        const triggerMs = startMs - examLead * 60 * 1000;
        const fireKey = `exm_${ex.date}_${ex.id}`;
        if (!state.firedScheduleReminders[fireKey] && now >= triggerMs && now <= startMs + 30 * 60 * 1000) {
          state.firedScheduleReminders[fireKey] = now;
          dirty = true;
          sendAlert(
            `Exam Duty (${ex.role || 'Supervisor'}): ${ex.room || 'Hall'}`,
            `${ex.subject} • ${ex.date} ${ex.time}`,
            onInAppBanner
          );
        }
      });
    }

    if (dirty) {
      Store.saveState(state);
    }
  }

  // Generate smart suggested To-Do items from upcoming exam duties
  function getSmartSuggestions(state) {
    const today = Store.toISODate(new Date());
    const horizon = Store.addDaysISO(today, 7);
    const existingTitles = new Set(state.todos.map(t => t.title.toLowerCase()));
    const suggestions = [];

    state.exams
      .filter(ex => ex.date >= today && ex.date <= horizon && Store.isMine(ex.faculty, state.profile))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 3)
      .forEach(ex => {
        const title = `Report for ${ex.role || 'Exam Duty'} (${ex.room || 'Hall'}) — ${ex.subject}`;
        if (!existingTitles.has(title.toLowerCase())) {
          suggestions.push({
            title,
            date: ex.date,
            time: Store.extractStartTimeHHMM(ex.time) || '09:30',
            category: 'Exam Duty',
            priority: 'high',
            remindMinutes: 30,
            notes: `Session: ${ex.time}${ex.batch ? ' • ' + ex.batch : ''}`
          });
        }
      });

    return suggestions;
  }

  function generateICS(state) {
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//DutyDay//Timetable & Exam Duty//EN',
      'CALSCALE:GREGORIAN'
    ];

    // Add My Exam Duties
    state.exams
      .filter(ex => Store.isMine(ex.faculty, state.profile) && ex.date)
      .forEach(ex => {
        const startHHMM = Store.extractStartTimeHHMM(ex.time) || '10:00';
        const dStart = new Date(buildEventTimestamp(ex.date, startHHMM));
        const dEnd = new Date(dStart.getTime() + 3 * 3600 * 1000);
        const alarmMin = Number(state.profile.examLeadMinutes || 60);
        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${ex.id}@dutyday.local`);
        lines.push(`DTSTART:${toICSDateTime(dStart)}`);
        lines.push(`DTEND:${toICSDateTime(dEnd)}`);
        lines.push(`SUMMARY:${escapeICS(`${ex.role || 'Exam Duty'}: ${ex.subject}`)}`);
        lines.push(`LOCATION:${escapeICS(ex.room)}`);
        lines.push(`DESCRIPTION:${escapeICS(`Faculty: ${ex.faculty} | Time: ${ex.time} | ${ex.batch || ''}`)}`);
        if (alarmMin > 0) {
          lines.push('BEGIN:VALARM');
          lines.push(`TRIGGER:-PT${alarmMin}M`);
          lines.push('ACTION:DISPLAY');
          lines.push(`DESCRIPTION:${escapeICS(`Upcoming Exam Duty in ${ex.room}`)}`);
          lines.push('END:VALARM');
        }
        lines.push('END:VEVENT');
      });

    // Add Pending To-Dos with due dates
    state.todos
      .filter(t => !t.completed && t.date)
      .forEach(t => {
        const hhmm = t.time || '09:00';
        const dStart = new Date(buildEventTimestamp(t.date, hhmm));
        const dEnd = new Date(dStart.getTime() + 30 * 60 * 1000);
        const alarmMin = t.remindMinutes !== 'none' ? Number(t.remindMinutes || 15) : 0;
        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${t.id}@dutyday.local`);
        lines.push(`DTSTART:${toICSDateTime(dStart)}`);
        lines.push(`DTEND:${toICSDateTime(dEnd)}`);
        lines.push(`SUMMARY:${escapeICS(`[To-Do] ${t.title}`)}`);
        if (t.notes) lines.push(`DESCRIPTION:${escapeICS(t.notes)}`);
        if (alarmMin > 0) {
          lines.push('BEGIN:VALARM');
          lines.push(`TRIGGER:-PT${alarmMin}M`);
          lines.push('ACTION:DISPLAY');
          lines.push(`DESCRIPTION:${escapeICS(t.title)}`);
          lines.push('END:VALARM');
        }
        lines.push('END:VEVENT');
      });

    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }

  window.DutyDay = window.DutyDay || {};
  window.DutyDay.Reminders = {
    requestNotificationPermission,
    checkDueReminders,
    getSmartSuggestions,
    generateICS,
    sendAlert
  };
})();
