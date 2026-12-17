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
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    return await Notification.requestPermission();
  }

  async function sendAlert(title, body, onInAppBanner) {
    if (onInAppBanner) onInAppBanner(title, body);
    if ('vibrate' in navigator) {
      try { navigator.vibrate([180, 80, 180]); } catch (_) {}
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        if ('serviceWorker' in navigator && !window.Capacitor) {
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

    // 1. To-Do reminders
    state.todos.forEach(todo => {
      if (todo.completed || todo.firedAt || !todo.date) return;
      if (todo.remindMinutes === 'none' || todo.remindMinutes === null || todo.remindMinutes === undefined) return;
      const hhmm = todo.time || '09:00';
      const dueMs = buildEventTimestamp(todo.date, hhmm);
      if (!dueMs) return;
      const offsetMs = Number(todo.remindMinutes) * 60 * 1000;
      const triggerMs = dueMs - offsetMs;
      if (now >= triggerMs && now <= dueMs + 12 * 3600 * 1000) {
        todo.firedAt = now;
        dirty = true;
        sendAlert(`To-Do: ${todo.title}`, `${todo.date} at ${hhmm}${todo.notes ? ' — ' + todo.notes : ''}`, onInAppBanner);
      }
    });

    // 2. Class Timetable reminders
    const lecLead = Number(state.settings.lectureLeadMinutes || 0);
    if (lecLead > 0) {
      state.classes.forEach(cls => {
        if (cls.day !== todayWeekday) return;
        const hhmm = Store.extractStartTimeHHMM(cls.time);
        if (!hhmm) return;
        const startMs = buildEventTimestamp(todayISO, hhmm);
        const triggerMs = startMs - lecLead * 60 * 1000;
        const fireKey = `cls_${todayISO}_${cls.id}`;
        if (!state.firedReminders[fireKey] && now >= triggerMs && now <= startMs + 10 * 60 * 1000) {
          state.firedReminders[fireKey] = now;
          dirty = true;
          sendAlert(
            `${cls.type || 'Lecture'} (${cls.branch || 'Class'})`,
            `${cls.time} • Starting soon`,
            onInAppBanner
          );
        }
      });
    }

    // 3. Exam Schedule reminders (Date + Morning/Evening)
    const examLead = Number(state.settings.examLeadMinutes || 0);
    if (examLead > 0) {
      state.exams.forEach(ex => {
        if (!ex.date) return;
        const hhmm = ex.session === 'Evening'
          ? (state.settings.examEveningTime || '14:00')
          : (state.settings.examMorningTime || '09:30');
        const startMs = buildEventTimestamp(ex.date, hhmm);
        if (!startMs) return;
        const triggerMs = startMs - examLead * 60 * 1000;
        const fireKey = `exm_${ex.date}_${ex.id}`;
        if (!state.firedReminders[fireKey] && now >= triggerMs && now <= startMs + 30 * 60 * 1000) {
          state.firedReminders[fireKey] = now;
          dirty = true;
          sendAlert(
            `Exam Schedule (${ex.session})`,
            `${Store.formatDisplayDate(ex.date)} • ${ex.session} Session (${hhmm})`,
            onInAppBanner
          );
        }
      });
    }

    // 4. Academic Activity reminders (Start & End dates)
    state.activities.forEach(act => {
      if (act.completed || act.remindDaysBefore === 'none' || act.remindDaysBefore === undefined) return;
      const daysBefore = Number(act.remindDaysBefore || 0);

      const milestones = [];
      if (act.startDate) milestones.push({ kind: 'start', date: act.startDate, label: 'starts' });
      if (act.endDate && act.endDate !== act.startDate) milestones.push({ kind: 'end', date: act.endDate, label: 'ends' });

      milestones.forEach(ms => {
        const targetMs = buildEventTimestamp(ms.date, '09:00');
        if (!targetMs) return;
        const triggerMs = targetMs - daysBefore * 86400 * 1000;
        const fireKey = `act_${ms.kind}_${ms.date}_${act.id}`;
        if (!state.firedReminders[fireKey] && now >= triggerMs && now <= targetMs + 12 * 3600 * 1000) {
          state.firedReminders[fireKey] = now;
          dirty = true;
          const whenText = daysBefore === 0 ? 'today' : `on ${Store.formatDisplayDate(ms.date)}`;
          sendAlert(
            `${act.category}: ${act.title}`,
            `${act.title} ${ms.label} ${whenText}.${act.notes ? ' ' + act.notes : ''}`,
            onInAppBanner
          );
        }
      });
    });

    if (dirty) Store.saveState(state);
  }

  function generateICS(state) {
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//DutyDay//Timetable & Academic Planner//EN',
      'CALSCALE:GREGORIAN'
    ];

    // Exams
    state.exams.filter(ex => ex.date).forEach(ex => {
      const hhmm = ex.session === 'Evening'
        ? (state.settings.examEveningTime || '14:00')
        : (state.settings.examMorningTime || '09:30');
      const dStart = new Date(buildEventTimestamp(ex.date, hhmm));
      const dEnd = new Date(dStart.getTime() + 3 * 3600 * 1000);
      const alarmMin = Number(state.settings.examLeadMinutes || 60);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${ex.id}@dutyday.local`);
      lines.push(`DTSTART:${toICSDateTime(dStart)}`);
      lines.push(`DTEND:${toICSDateTime(dEnd)}`);
      lines.push(`SUMMARY:${escapeICS(`Exam (${ex.session})`)}`);
      if (alarmMin > 0) {
        lines.push('BEGIN:VALARM');
        lines.push(`TRIGGER:-PT${alarmMin}M`);
        lines.push('ACTION:DISPLAY');
        lines.push(`DESCRIPTION:${escapeICS(`Exam ${ex.session} session`)}`);
        lines.push('END:VALARM');
      }
      lines.push('END:VEVENT');
    });

    // Academic Activities (Start & End)
    state.activities.forEach(act => {
      if (!act.startDate) return;
      const dStart = new Date(buildEventTimestamp(act.startDate, '09:00'));
      const dEnd = new Date(buildEventTimestamp(act.endDate || act.startDate, '18:00'));
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${act.id}@dutyday.local`);
      lines.push(`DTSTART:${toICSDateTime(dStart)}`);
      lines.push(`DTEND:${toICSDateTime(dEnd)}`);
      lines.push(`SUMMARY:${escapeICS(`[${act.category}] ${act.title}`)}`);
      if (act.notes) lines.push(`DESCRIPTION:${escapeICS(act.notes)}`);
      if (act.remindDaysBefore !== 'none') {
        const mins = Math.max(15, Number(act.remindDaysBefore || 1) * 1440);
        lines.push('BEGIN:VALARM');
        lines.push(`TRIGGER:-PT${mins}M`);
        lines.push('ACTION:DISPLAY');
        lines.push(`DESCRIPTION:${escapeICS(act.title)}`);
        lines.push('END:VALARM');
      }
      lines.push('END:VEVENT');
    });

    // To-Dos
    state.todos.filter(t => !t.completed && t.date).forEach(t => {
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
    generateICS,
    sendAlert
  };
})();
