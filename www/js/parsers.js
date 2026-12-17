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
      s.onerror = () => reject(new Error('Could not load parser library. Check internet connection for Excel/PDF/OCR.'));
      document.head.appendChild(s);
    });
  }

  function normalizeDateString(raw) {
    if (raw === null || raw === undefined) return '';
    if (typeof raw === 'number' && raw > 30000 && raw < 80000) {
      const utcDays = Math.floor(raw - 25569);
      const dt = new Date(utcDays * 86400 * 1000);
      return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    }
    const s = String(raw).trim();
    if (!s) return '';

    let m = s.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;

    m = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
    if (m) {
      let d = parseInt(m[1], 10);
      let mo = parseInt(m[2], 10);
      let y = parseInt(m[3], 10);
      if (y < 100) y += 2000;
      if (mo > 12 && d <= 12) {
        const tmp = d; d = mo; mo = tmp;
      }
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return `${y}-${pad2(mo)}-${pad2(d)}`;
      }
    }

    m = s.match(/\b(\d{1,2})[\s,-]+([a-zA-Z]{3,9})[\s,-]+(\d{2,4})\b/);
    if (m) {
      const d = parseInt(m[1], 10);
      const mo = MONTHS[m[2].toLowerCase()];
      let y = parseInt(m[3], 10);
      if (y < 100) y += 2000;
      if (mo && d >= 1 && d <= 31) return `${y}-${pad2(mo)}-${pad2(d)}`;
    }

    m = s.match(/\b([a-zA-Z]{3,9})\s+(\d{1,2})[\s,]+(\d{2,4})\b/);
    if (m) {
      const mo = MONTHS[m[1].toLowerCase()];
      const d = parseInt(m[2], 10);
      let y = parseInt(m[3], 10);
      if (y < 100) y += 2000;
      if (mo && d >= 1 && d <= 31) return `${y}-${pad2(mo)}-${pad2(d)}`;
    }

    return '';
  }

  function extractTimeToken(str) {
    if (!str) return '';
    const m = String(str).match(/\b(\d{1,2}[:.]\d{2}\s*(?:am|pm)?(?:\s*[-–to]+\s*\d{1,2}[:.]\d{2}\s*(?:am|pm)?)?)\b/i);
    return m ? m[1].replace(/\s+/g, ' ').trim() : '';
  }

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
    return max === 0 ? 'multi' : best;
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
    headers.forEach((h, idx) => {
      const low = String(h || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
      if (map.date === undefined && (low.includes('date') || low === 'dt')) map.date = idx;
      else if (map.examType === undefined && (low.includes('exam type') || low.includes('type of exam') || low.includes('exam') || low.includes('category'))) map.examType = idx;
      else if (map.session === undefined && (low.includes('session') || low.includes('shift') || low.includes('morning') || low.includes('evening'))) map.session = idx;
      else if (map.day === undefined && low.includes('day')) map.day = idx;
      else if (map.time === undefined && (low.includes('time') || low.includes('slot') || low.includes('period'))) map.time = idx;
      else if (map.branch === undefined && (low.includes('branch') || low.includes('dept') || low.includes('department') || low.includes('class') || low.includes('batch') || low.includes('sem'))) map.branch = idx;
      else if (map.type === undefined && (low.includes('lecture') || low.includes('lab') || low.includes('type') || low.includes('mode'))) map.type = idx;
    });
    return map;
  }

  function looksLikeHeaderRow(row) {
    const joined = row.map(c => String(c || '').toLowerCase()).join(' ');
    const keywords = ['date', 'exam', 'morning', 'evening', 'session', 'day', 'time', 'branch', 'lecture', 'lab', 'type'];
    let hits = 0;
    keywords.forEach(k => { if (joined.includes(k)) hits++; });
    return hits >= 2;
  }

  function tryParseMatrix(rows, preferredKind) {
    if (rows.length < 2 || preferredKind === 'exam') return null;
    const header = rows[0].map(c => String(c || '').trim());
    const timeHeaderCount = header.slice(1).filter(h => !!extractTimeToken(h)).length;
    const dayHeaderCount = header.slice(1).filter(h => !!Store.normalizeDayName(h)).length;

    if (timeHeaderCount >= 2) {
      const entries = [];
      for (let r = 1; r < rows.length; r++) {
        const day = Store.normalizeDayName(rows[r][0]);
        if (!day) continue;
        for (let c = 1; c < header.length; c++) {
          const cell = String(rows[r][c] || '').trim();
          if (!cell || cell === '-' || /^free$/i.test(cell)) continue;
          const slot = extractTimeToken(header[c]) || header[c];
          const type = /\blab\b|\bprac/i.test(cell) ? 'Lab' : 'Lecture';
          const branch = cell.replace(/\b(lecture|lab|practical)\b/gi, '').replace(/[\/|,-]+/g, ' ').trim();
          entries.push({ day, time: slot, branch: branch || 'General', type });
        }
      }
      if (entries.length) {
        return { kind: 'class', entries, headers: null, mapping: null, rawRows: rows };
      }
    }

    if (dayHeaderCount >= 3) {
      const entries = [];
      for (let r = 1; r < rows.length; r++) {
        const slot = extractTimeToken(rows[r][0]) || String(rows[r][0] || '').trim();
        if (!slot) continue;
        for (let c = 1; c < header.length; c++) {
          const day = Store.normalizeDayName(header[c]);
          const cell = String(rows[r][c] || '').trim();
          if (!day || !cell || cell === '-' || /^free$/i.test(cell)) continue;
          const type = /\blab\b|\bprac/i.test(cell) ? 'Lab' : 'Lecture';
          const branch = cell.replace(/\b(lecture|lab|practical)\b/gi, '').replace(/[\/|,-]+/g, ' ').trim();
          entries.push({ day, time: slot, branch: branch || 'General', type });
        }
      }
      if (entries.length) {
        return { kind: 'class', entries, headers: null, mapping: null, rawRows: rows };
      }
    }

    return null;
  }

  function applyMappingToRows(dataRows, mapping, preferredKind) {
    let dateHits = 0;
    let sessionHits = 0;
    const rawItems = [];

    dataRows.forEach(row => {
      if (!row || !row.some(c => String(c || '').trim())) return;
      const get = (field) => (mapping[field] !== undefined && row[mapping[field]] !== undefined ? String(row[mapping[field]]).trim() : '');

      const isoDate = normalizeDateString(get('date'));
      const rawSession = get('session');
      if (isoDate) dateHits++;
      if (/morning|evening|afternoon/i.test(rawSession)) sessionHits++;

      rawItems.push({
        date: isoDate,
        examType: get('examType') || get('type') || 'End Sem',
        session: rawSession ? Store.normalizeSession(rawSession) : 'Morning',
        day: Store.normalizeDayName(get('day')) || (isoDate ? Store.getWeekdayName(isoDate) : ''),
        time: get('time'),
        branch: get('branch'),
        type: Store.normalizeClassType(get('type'))
      });
    });

    const detectedKind = preferredKind !== 'auto'
      ? preferredKind
      : (dateHits > 0 || sessionHits > 0 ? 'exam' : 'class');

    const entries = rawItems.map(item => {
      if (detectedKind === 'exam') {
        return {
          date: item.date,
          examType: item.examType || 'End Sem',
          session: item.session || 'Morning'
        };
      }
      return {
        day: item.day || 'Monday',
        time: item.time,
        branch: item.branch,
        type: item.type || 'Lecture'
      };
    });

    return { kind: detectedKind, entries };
  }

  function parseUnstructuredRows(rows, preferredKind) {
    const classEntries = [];
    const examEntries = [];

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

      const sessionMatch = joined.match(/\b(morning|evening|afternoon)\b/i);
      const time = extractTimeToken(joined);

      if ((iso || sessionMatch) && preferredKind !== 'class') {
        if (iso) {
          const leftovers = [];
          cells.forEach(c => {
            const v = String(c || '').trim();
            if (!v) return;
            if (normalizeDateString(v) === iso) return;
            if (/^(morning|evening|afternoon)$/i.test(v)) return;
            leftovers.push(v);
          });
          let examType = leftovers.join(' ').trim();
          if (cells.length === 1) {
            examType = joined
              .replace(/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/g, '')
              .replace(/\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/g, '')
              .replace(/\b(morning|evening|afternoon)\b/gi, '')
              .replace(/[|]/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
          }
          examEntries.push({
            date: iso,
            examType: examType || 'End Sem',
            session: sessionMatch ? Store.normalizeSession(sessionMatch[1]) : 'Morning'
          });
          return;
        }
      }

      if (day || time) {
        const typeMatch = joined.match(/\b(lab|practical|lecture)\b/i);
        const type = typeMatch ? Store.normalizeClassType(typeMatch[1]) : 'Lecture';
        const leftovers = [];
        cells.forEach(c => {
          const v = String(c || '').trim();
          if (!v) return;
          if (day && Store.normalizeDayName(v) === day) return;
          if (time && extractTimeToken(v) === time && v.length <= time.length + 4) return;
          if (/^(lecture|lab|practical)$/i.test(v)) return;
          leftovers.push(v);
        });
        let branch = leftovers.join(' ').replace(/\b(lecture|lab|practical)\b/gi, '').trim();
        if (cells.length === 1 && branch) {
          branch = branch
            .replace(/\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/gi, '')
            .replace(time || '', '')
            .replace(/\s+/g, ' ')
            .trim();
        }
        classEntries.push({
          day: day || 'Monday',
          time,
          branch: branch || 'General',
          type
        });
      }
    });

    const kind = preferredKind !== 'auto'
      ? preferredKind
      : (examEntries.length > classEntries.length ? 'exam' : 'class');

    return {
      kind,
      entries: kind === 'exam' ? examEntries : classEntries
    };
  }

  function parseRowsToSchedule(rows, preferredKind = 'auto') {
    const cleanRows = (rows || []).filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''));
    if (!cleanRows.length) {
      return { kind: preferredKind === 'auto' ? 'class' : preferredKind, entries: [], headers: null, mapping: null, rawRows: [] };
    }

    const matrixResult = tryParseMatrix(cleanRows, preferredKind);
    if (matrixResult && matrixResult.entries.length > 0) {
      return matrixResult;
    }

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
    onProgress('Enhancing image...', 25);
    const canvas = await preprocessImageForOCR(file);
    const result = await window.Tesseract.recognize(canvas, 'eng', {
      logger: m => {
        if (m && m.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress('Reading text (OCR)...', 30 + Math.round(m.progress * 68));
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
