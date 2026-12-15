(function () {
  const Store = window.DutyDay.Store;

  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function loadScriptOnce(url, globalCheck) {
    if (globalCheck()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-src="${url}"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error(`Failed to load ${url}`)));
        return;
      }
      const s = document.createElement('script');
      s.src = url;
      s.async = true;
      s.dataset.src = url;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Could not load library (${url}). Check internet connection for Excel/PDF/OCR.`));
      document.head.appendChild(s);
    });
  }

  // Flexible date normalizer -> YYYY-MM-DD or ''
  function normalizeDateString(raw) {
    if (raw === null || raw === undefined) return '';
    if (typeof raw === 'number' && raw > 30000 && raw < 80000) {
      // Excel serial date
      const utcDays = Math.floor(raw - 25569);
      const dt = new Date(utcDays * 86400 * 1000);
      return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    }
    const s = String(raw).trim();
    if (!s) return '';

    // YYYY-MM-DD or YYYY/MM/DD
    let m = s.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (m) {
      return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
    }

    // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YY
    m = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
    if (m) {
      let d = parseInt(m[1], 10);
      let mo = parseInt(m[2], 10);
      let y = parseInt(m[3], 10);
      if (y < 100) y += 2000;
      if (mo > 12 && d <= 12) {
        // MM/DD/YYYY fallback
        const tmp = d;
        d = mo;
        mo = tmp;
      }
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return `${y}-${pad2(mo)}-${pad2(d)}`;
      }
    }

    // 15 Dec 2026 or 15-Dec-2026
    m = s.match(/\b(\d{1,2})[\s,-]+([a-zA-Z]{3,9})[\s,-]+(\d{2,4})\b/);
    if (m) {
      const d = parseInt(m[1], 10);
      const mo = MONTHS[m[2].toLowerCase()];
      let y = parseInt(m[3], 10);
      if (y < 100) y += 2000;
      if (mo && d >= 1 && d <= 31) {
        return `${y}-${pad2(mo)}-${pad2(d)}`;
      }
    }

    // Dec 15, 2026
    m = s.match(/\b([a-zA-Z]{3,9})\s+(\d{1,2})[\s,]+(\d{2,4})\b/);
    if (m) {
      const mo = MONTHS[m[1].toLowerCase()];
      const d = parseInt(m[2], 10);
      let y = parseInt(m[3], 10);
      if (y < 100) y += 2000;
      if (mo && d >= 1 && d <= 31) {
        return `${y}-${pad2(mo)}-${pad2(d)}`;
      }
    }

    return '';
  }

  function extractTimeToken(str) {
    if (!str) return '';
    const m = String(str).match(/\b(\d{1,2}[:.]\d{2}\s*(?:am|pm)?(?:\s*[-–to]+\s*\d{1,2}[:.]\d{2}\s*(?:am|pm)?)?)\b/i);
    return m ? m[1].replace(/\s+/g, ' ').trim() : '';
  }

  // RFC-friendly CSV/TSV/pipe line parser
  function splitDelimitedLine(line, delimiter) {
    if (delimiter === 'multi') {
      return line.split(/\s{2,}|\t|\|/).map(c => c.trim());
    }
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  function detectDelimiter(lines) {
    const sample = lines.slice(0, 8).join('\n');
    const counts = {
      '\t': (sample.match(/\t/g) || []).length,
      '|': (sample.match(/\|/g) || []).length,
      ',': (sample.match(/,/g) || []).length,
      ';': (sample.match(/;/g) || []).length
    };
    let best = ',';
    let max = 0;
    for (const [delim, cnt] of Object.entries(counts)) {
      if (cnt > max) {
        max = cnt;
        best = delim;
      }
    }
    if (max === 0) return 'multi';
    return best;
  }

  function textToRows(text) {
    const lines = String(text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean);
    if (!lines.length) return [];
    const delim = detectDelimiter(lines);
    return lines.map(l => splitDelimitedLine(l, delim)).filter(r => r.some(Boolean));
  }

  function guessHeaderMapping(headers) {
    const map = {};
    const patterns = {
      date: /^(date|exam\s*date|dt|on)$/i,
      day: /^(day|weekday|day\s*of\s*week)$/i,
      time: /^(time|slot|timing|timings|session|period|hours|duration)$/i,
      subject: /^(subject|course|paper|exam|exam\s*name|title|module)$/i,
      room: /^(room|hall|venue|lab|block|classroom|hall\s*no|room\s*no)$/i,
      batch: /^(batch|class|div|division|semester|sem|section|shift|year|group)$/i,
      faculty: /^(faculty|teacher|professor|prof|invigilator|supervisor|staff|name|duty\s*assigned|assigned\s*to)$/i,
      role: /^(role|duty|duty\s*type|designation|remark|remarks|status)$/i
    };

    headers.forEach((h, idx) => {
      const clean = String(h || '').trim().replace(/[_-]+/g, ' ');
      for (const [field, re] of Object.entries(patterns)) {
        if (map[field] === undefined && re.test(clean)) {
          map[field] = idx;
          return;
        }
      }
      // Fuzzy fallback
      const low = clean.toLowerCase();
      if (map.date === undefined && low.includes('date')) map.date = idx;
      else if (map.day === undefined && low.includes('day')) map.day = idx;
      else if (map.time === undefined && (low.includes('time') || low.includes('slot') || low.includes('session'))) map.time = idx;
      else if (map.subject === undefined && (low.includes('subject') || low.includes('course') || low.includes('paper') || low.includes('exam'))) map.subject = idx;
      else if (map.room === undefined && (low.includes('hall') || low.includes('room') || low.includes('venue') || low.includes('lab'))) map.room = idx;
      else if (map.faculty === undefined && (low.includes('faculty') || low.includes('supervis') || low.includes('invigil') || low.includes('teacher') || low.includes('staff'))) map.faculty = idx;
      else if (map.role === undefined && (low.includes('role') || low.includes('duty'))) map.role = idx;
      else if (map.batch === undefined && (low.includes('batch') || low.includes('class') || low.includes('sem') || low.includes('div'))) map.batch = idx;
    });
    return map;
  }

  function looksLikeHeaderRow(row) {
    const joined = row.map(c => String(c || '').toLowerCase()).join(' ');
    const keywords = ['date', 'day', 'time', 'subject', 'course', 'hall', 'room', 'faculty', 'supervisor', 'invigilator', 'duty', 'batch'];
    let hits = 0;
    keywords.forEach(k => {
      if (joined.includes(k)) hits++;
    });
    return hits >= 2;
  }

  // Detect grid/matrix timetables where top headers are time slots or days
  function tryParseMatrix(rows, preferredKind) {
    if (rows.length < 2) return null;
    const header = rows[0].map(c => String(c || '').trim());
    const timeHeaderCount = header.slice(1).filter(h => !!extractTimeToken(h)).length;
    const dayHeaderCount = header.slice(1).filter(h => !!Store.normalizeDayName(h)).length;

    // Case A: Columns = Time slots, Rows = Days (or Dates)
    if (timeHeaderCount >= 2) {
      const entries = [];
      let hasDates = false;
      for (let r = 1; r < rows.length; r++) {
        const rowLabel = String(rows[r][0] || '').trim();
        const iso = normalizeDateString(rowLabel);
        const day = Store.normalizeDayName(rowLabel);
        if (!iso && !day) continue;
        if (iso) hasDates = true;

        for (let c = 1; c < header.length; c++) {
          const cell = String(rows[r][c] || '').trim();
          if (!cell || cell === '-' || /^free$/i.test(cell)) continue;
          const slot = extractTimeToken(header[c]) || header[c];
          const parsedCell = parseFreeCell(cell);
          entries.push({
            day: day || (iso ? Store.getWeekdayName(iso) : ''),
            date: iso,
            time: slot,
            subject: parsedCell.subject,
            room: parsedCell.room,
            batch: parsedCell.batch,
            faculty: parsedCell.faculty,
            role: parsedCell.role
          });
        }
      }
      if (entries.length) {
        const kind = preferredKind !== 'auto' ? preferredKind : (hasDates ? 'exam' : 'class');
        return { kind, entries, headers: null, mapping: null, rawRows: rows };
      }
    }

    // Case B: Columns = Days of week, Rows = Time slots
    if (dayHeaderCount >= 3) {
      const entries = [];
      for (let r = 1; r < rows.length; r++) {
        const slot = extractTimeToken(rows[r][0]) || String(rows[r][0] || '').trim();
        if (!slot) continue;
        for (let c = 1; c < header.length; c++) {
          const day = Store.normalizeDayName(header[c]);
          const cell = String(rows[r][c] || '').trim();
          if (!day || !cell || cell === '-' || /^free$/i.test(cell)) continue;
          const parsedCell = parseFreeCell(cell);
          entries.push({
            day,
            date: '',
            time: slot,
            subject: parsedCell.subject,
            room: parsedCell.room,
            batch: parsedCell.batch,
            faculty: parsedCell.faculty,
            role: parsedCell.role
          });
        }
      }
      if (entries.length) {
        return { kind: preferredKind === 'exam' ? 'exam' : 'class', entries, headers: null, mapping: null, rawRows: rows };
      }
    }

    return null;
  }

  function parseFreeCell(cellText) {
    const parts = String(cellText).split(/[\/|\n;]+/).map(p => p.trim()).filter(Boolean);
    let subject = parts[0] || cellText;
    let room = '';
    let batch = '';
    let faculty = '';
    let role = '';

    for (let i = 1; i < parts.length; i++) {
      const p = parts[i];
      if (/^(room|hall|lab|r-|h-)/i.test(p) || /\b(hall|room|lab)\b/i.test(p)) {
        room = room ? `${room}, ${p}` : p;
      } else if (/\b(supervis|invigil|reliev|examiner|squad)\b/i.test(p)) {
        role = p;
      } else if (/\b(prof|dr|mr|ms|mrs)\b/i.test(p) || /^[A-Z]{2,4}$/.test(p)) {
        faculty = p;
      } else if (!batch && /\b(fy|sy|ty|be|sem|div|batch|cs|it|ec|me)\b/i.test(p)) {
        batch = p;
      } else if (!room) {
        room = p;
      } else if (!faculty) {
        faculty = p;
      }
    }
    return { subject, room, batch, faculty, role };
  }

  function applyMappingToRows(dataRows, mapping, preferredKind) {
    let dateHits = 0;
    let roleHits = 0;
    const entries = [];

    dataRows.forEach(row => {
      if (!row || !row.some(c => String(c || '').trim())) return;
      const get = (field) => (mapping[field] !== undefined && row[mapping[field]] !== undefined ? String(row[mapping[field]]).trim() : '');

      const rawDate = get('date');
      const isoDate = normalizeDateString(rawDate);
      const rawDay = get('day');
      let day = Store.normalizeDayName(rawDay);
      if (!day && isoDate) day = Store.getWeekdayName(isoDate);

      if (isoDate) dateHits++;
      const role = get('role');
      if (/supervis|invigil|exam|reliev|squad/i.test(role)) roleHits++;

      const entry = {
        date: isoDate || '',
        day: day || '',
        time: get('time'),
        subject: get('subject'),
        room: get('room'),
        batch: get('batch'),
        faculty: get('faculty'),
        role
      };

      if (entry.subject || entry.faculty || entry.room || entry.date || entry.day) {
        entries.push(entry);
      }
    });

    const detectedKind = preferredKind !== 'auto'
      ? preferredKind
      : (dateHits > 0 || roleHits > 0 ? 'exam' : 'class');

    return { kind: detectedKind, entries };
  }

  // Fallback for unstructured lines (e.g. OCR or WhatsApp pasted lines)
  function parseUnstructuredRows(rows, preferredKind) {
    const entries = [];
    let dateHits = 0;
    let roleHits = 0;

    rows.forEach(cells => {
      const joined = cells.join(' | ');
      const iso = normalizeDateString(joined);
      let day = '';
      for (const c of cells) {
        const d = Store.normalizeDayName(c);
        if (d) { day = d; break; }
      }
      if (!day) {
        const dayMatch = joined.match(/\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i);
        if (dayMatch) day = Store.normalizeDayName(dayMatch[1]);
      }
      if (!day && iso) day = Store.getWeekdayName(iso);

      const time = extractTimeToken(joined);
      if (!iso && !day && !time) return; // Likely noise/header text

      if (iso) dateHits++;

      let room = '';
      let faculty = '';
      let role = '';
      let batch = '';
      const leftovers = [];

      cells.forEach(cell => {
        const c = String(cell || '').trim();
        if (!c) return;
        if (iso && normalizeDateString(c) === iso) return;
        if (day && Store.normalizeDayName(c) === day) return;
        if (time && extractTimeToken(c) === time && c.length <= time.length + 4) return;

        if (!role && /\b(senior\s*supervisor|jr\.?\s*supervisor|supervisor|invigilator|reliever|squad|internal\s*examiner|external\s*examiner|exam\s*duty)\b/i.test(c)) {
          role = c;
          roleHits++;
        } else if (!room && /\b(hall|room|lab|block|auditorium|seminar)\b/i.test(c)) {
          room = c;
        } else if (!faculty && (/\b(prof\.?|dr\.?|mr\.?|ms\.?|mrs\.?)\b/i.test(c) || /^[A-Z]{2,4}$/.test(c))) {
          faculty = c;
        } else if (!batch && /\b(fy|sy|ty|be|b\.?tech|m\.?tech|sem|morning|afternoon|evening|div|batch)\b/i.test(c)) {
          batch = c;
        } else {
          leftovers.push(c);
        }
      });

      // If row had few delimiters (like single OCR line), extract embedded tokens
      if (cells.length === 1) {
        let rest = joined;
        if (iso) rest = rest.replace(iso, ' ');
        if (time) rest = rest.replace(time, ' ');
        const hallM = rest.match(/\b((?:hall|room|lab)\s*[a-z0-9-]+)\b/i);
        if (hallM && !room) {
          room = hallM[1];
          rest = rest.replace(hallM[0], ' ');
        }
        const profM = rest.match(/\b((?:prof|dr|mr|ms|mrs)\.?\s+[A-Z][a-zA-Z.]*(?:\s+[A-Z][a-zA-Z.]*)?)/i);
        if (profM && !faculty) {
          faculty = profM[1];
          rest = rest.replace(profM[0], ' ');
        }
        const roleM = rest.match(/\b(senior\s*supervisor|jr\.?\s*supervisor|supervisor|invigilator|reliever|squad|examiner)\b/i);
        if (roleM && !role) {
          role = roleM[1];
          roleHits++;
          rest = rest.replace(roleM[0], ' ');
        }
        rest = rest.replace(/\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/gi, ' ');
        rest = rest.replace(/\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/g, ' ').replace(/\s+/g, ' ').trim();
        if (rest) leftovers.push(rest);
      }

      const subject = leftovers.shift() || 'Untitled Session';
      if (!faculty && leftovers.length) faculty = leftovers.pop();
      if (!room && leftovers.length) room = leftovers.shift();

      entries.push({ date: iso, day, time, subject, room, batch, faculty, role });
    });

    const kind = preferredKind !== 'auto'
      ? preferredKind
      : (dateHits > 0 || roleHits > 0 ? 'exam' : 'class');
    return { kind, entries };
  }

  function parseRowsToSchedule(rows, preferredKind = 'auto') {
    const cleanRows = (rows || []).filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''));
    if (!cleanRows.length) {
      return { kind: preferredKind === 'auto' ? 'class' : preferredKind, entries: [], headers: null, mapping: null, rawRows: [] };
    }

    // 1. Check Matrix Timetable first
    const matrixResult = tryParseMatrix(cleanRows, preferredKind);
    if (matrixResult && matrixResult.entries.length > 0) {
      return matrixResult;
    }

    // 2. Check Header-based Tabular Data
    let headerIdx = -1;
    for (let i = 0; i < Math.min(5, cleanRows.length); i++) {
      if (looksLikeHeaderRow(cleanRows[i])) {
        headerIdx = i;
        break;
      }
    }

    if (headerIdx !== -1 && cleanRows.length > headerIdx + 1) {
      const headers = cleanRows[headerIdx].map(h => String(h || '').trim());
      const mapping = guessHeaderMapping(headers);
      const dataRows = cleanRows.slice(headerIdx + 1);
      const mapped = applyMappingToRows(dataRows, mapping, preferredKind);
      return {
        kind: mapped.kind,
        entries: mapped.entries,
        headers,
        mapping,
        rawRows: dataRows
      };
    }

    // 3. Fallback Heuristic Parser
    const heuristic = parseUnstructuredRows(cleanRows, preferredKind);
    return {
      kind: heuristic.kind,
      entries: heuristic.entries,
      headers: null,
      mapping: null,
      rawRows: cleanRows
    };
  }

  async function parseExcelFile(file, onProgress) {
    onProgress('Loading Excel parser...', 25);
    await loadScriptOnce(
      'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
      () => typeof window.XLSX !== 'undefined'
    );
    onProgress('Reading workbook sheets...', 65);
    const buffer = await file.arrayBuffer();
    const wb = window.XLSX.read(buffer, { type: 'array' });
    const sheets = {};
    wb.SheetNames.forEach(name => {
      const ws = wb.Sheets[name];
      sheets[name] = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    });
    onProgress('Done', 100);
    return { sheetNames: wb.SheetNames, sheets };
  }

  async function parsePdfFile(file, onProgress) {
    onProgress('Loading PDF engine...', 20);
    await loadScriptOnce(
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
      () => typeof window.pdfjsLib !== 'undefined'
    );
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const buffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
    const allLines = [];

    for (let p = 1; p <= pdf.numPages; p++) {
      onProgress(`Extracting PDF page ${p} of ${pdf.numPages}...`, 25 + Math.round((p / pdf.numPages) * 70));
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      // Group text items by Y coordinate so table rows remain intact
      const linesMap = new Map();
      content.items.forEach(item => {
        const str = item.str ? item.str.trim() : '';
        if (!str) return;
        const y = Math.round(item.transform[5] / 4) * 4;
        if (!linesMap.has(y)) linesMap.set(y, []);
        linesMap.get(y).push({ x: item.transform[4], str });
      });

      const sortedYs = [...linesMap.keys()].sort((a, b) => b - a);
      sortedYs.forEach(y => {
        const items = linesMap.get(y).sort((a, b) => a.x - b.x);
        // Join items separated by noticeable horizontal gaps with ' | '
        let line = '';
        let prevEnd = null;
        items.forEach(it => {
          if (prevEnd !== null) {
            const gap = it.x - prevEnd;
            line += gap > 14 ? ' | ' : ' ';
          }
          line += it.str;
          prevEnd = it.x + it.str.length * 4.5;
        });
        if (line.trim()) allLines.push(line.trim());
      });
    }

    onProgress('Done', 100);
    return allLines.join('\n');
  }

  function preprocessImageForOCR(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const scale = img.width < 1200 ? Math.min(2, 1400 / Math.max(img.width, 1)) : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // Simple grayscale + contrast boost for printed timetables
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const contrasted = Math.max(0, Math.min(255, (gray - 128) * 1.35 + 128));
          d[i] = d[i + 1] = d[i + 2] = contrasted;
        }
        ctx.putImageData(imgData, 0, 0);
        URL.revokeObjectURL(url);
        resolve(canvas);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read image file.'));
      };
      img.src = url;
    });
  }

  async function parseImageFile(file, onProgress) {
    onProgress('Loading OCR engine...', 15);
    await loadScriptOnce(
      'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
      () => typeof window.Tesseract !== 'undefined'
    );
    onProgress('Enhancing timetable image...', 25);
    const canvas = await preprocessImageForOCR(file);
    const result = await window.Tesseract.recognize(canvas, 'eng', {
      logger: m => {
        if (m && m.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress('Reading timetable text (OCR)...', 30 + Math.round(m.progress * 68));
        }
      }
    });
    onProgress('Done', 100);
    return (result && result.data && result.data.text) ? result.data.text : '';
  }

  window.DutyDay = window.DutyDay || {};
  window.DutyDay.Parsers = {
    normalizeDateString,
    textToRows,
    parseRowsToSchedule,
    applyMappingToRows,
    parseExcelFile,
    parsePdfFile,
    parseImageFile
  };
})();
