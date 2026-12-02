(function () {
  "use strict";

  const STORAGE_KEY = "fitness_tracker_db_v1";
  const BACKUP_META_KEY = "fitness_tracker_backup_meta_v1";
  const IDB_NAME = "fitness_tracker_idb";
  const IDB_STORE = "kv";
  const BACKUP_INTERVAL_DAYS = 5;
  const WEEKDAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
  const DAY_SHORT = {
    MONDAY: "Mon", TUESDAY: "Tue", WEDNESDAY: "Wed", THURSDAY: "Thu",
    FRIDAY: "Fri", SATURDAY: "Sat", SUNDAY: "Sun"
  };
  const DAY_FULL = {
    MONDAY: "Monday", TUESDAY: "Tuesday", WEDNESDAY: "Wednesday", THURSDAY: "Thursday",
    FRIDAY: "Friday", SATURDAY: "Saturday", SUNDAY: "Sunday"
  };
  const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTHS_FULL = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const QUICK_REST_REASONS = [
    "Emergency", "Soreness / Recovery", "Travel", "Work / Busy", "Not Feeling Well"
  ];

  // --- Date Helpers (local timezone safe) ---
  function todayIso() {
    const now = new Date();
    return toIsoDate(now);
  }

  function toIsoDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function parseIsoDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function addDaysIso(iso, delta) {
    const d = parseIsoDate(iso);
    d.setDate(d.getDate() + delta);
    return toIsoDate(d);
  }

  function dayOfWeekFromIso(iso) {
    const d = parseIsoDate(iso);
    const jsDay = d.getDay(); // 0=Sun..6=Sat
    return jsDay === 0 ? "SUNDAY" : WEEKDAYS[jsDay - 1];
  }

  function startOfWeekMondayIso(iso) {
    const d = parseIsoDate(iso);
    const jsDay = d.getDay();
    const diff = jsDay === 0 ? -6 : 1 - jsDay;
    d.setDate(d.getDate() + diff);
    return toIsoDate(d);
  }

  function formatHeaderDate(iso) {
    const d = parseIsoDate(iso);
    const dow = DAY_FULL[dayOfWeekFromIso(iso)];
    return `${dow}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  }

  function formatShortDate(iso) {
    const d = parseIsoDate(iso);
    return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
  }

  function formatHistoryDate(iso) {
    const d = parseIsoDate(iso);
    const dow = DAY_SHORT[dayOfWeekFromIso(iso)];
    return `${dow}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  }

  function formatWeekRange(weekStartIso) {
    const endIso = addDaysIso(weekStartIso, 6);
    const s = parseIsoDate(weekStartIso);
    const e = parseIsoDate(endIso);
    if (s.getFullYear() === e.getFullYear()) {
      return `${formatShortDate(weekStartIso)} \u2013 ${formatShortDate(endIso)}, ${e.getFullYear()}`;
    }
    return `${formatShortDate(weekStartIso)}, ${s.getFullYear()} \u2013 ${formatShortDate(endIso)}, ${e.getFullYear()}`;
  }

  function formatWeight(w) {
    const rounded = Math.round(w * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
  }

  function formatVolume(vol) {
    const rounded = Math.round(vol * 100) / 100;
    return `${rounded.toLocaleString("en-US", { maximumFractionDigits: 2 })} kg`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function uid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "id_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
  }

  // --- Pre-Seeded Default 5-Day Split ---
  function createDefaultDb() {
    const chest = [
      "Flat Bench Press", "Incline Dumbbell Press", "Cable Crossover / Pec Deck",
      "Tricep Rope Pushdown", "Overhead Tricep Extension"
    ];
    const back = [
      "Lat Pulldown", "Seated Cable Row", "Barbell / Dumbbell Row",
      "Barbell / Dumbbell Bicep Curl", "Hammer Curl"
    ];
    const legs = [
      "Overhead Shoulder Press", "Lateral Raises", "Barbell Squats", "Leg Press", "Leg Curl"
    ];

    const schedules = {
      MONDAY: { dayOfWeek: "MONDAY", workoutTitle: "Chest & Triceps", isRestDay: false },
      TUESDAY: { dayOfWeek: "TUESDAY", workoutTitle: "Back & Biceps", isRestDay: false },
      WEDNESDAY: { dayOfWeek: "WEDNESDAY", workoutTitle: "Rest & Recovery", isRestDay: true },
      THURSDAY: { dayOfWeek: "THURSDAY", workoutTitle: "Chest & Triceps", isRestDay: false },
      FRIDAY: { dayOfWeek: "FRIDAY", workoutTitle: "Back & Biceps", isRestDay: false },
      SATURDAY: { dayOfWeek: "SATURDAY", workoutTitle: "Shoulders & Legs", isRestDay: false },
      SUNDAY: { dayOfWeek: "SUNDAY", workoutTitle: "Rest & Recovery", isRestDay: true }
    };

    const routineExercises = [];
    const addDay = (day, list) => {
      list.forEach((name, idx) => {
        routineExercises.push({
          id: uid(),
          dayOfWeek: day,
          exerciseName: name,
          targetSets: 3,
          orderIndex: idx
        });
      });
    };
    addDay("MONDAY", chest);
    addDay("TUESDAY", back);
    addDay("THURSDAY", chest);
    addDay("FRIDAY", back);
    addDay("SATURDAY", legs);

    return {
      schedules,
      routineExercises,
      workoutLogs: [],
      dateOverrides: {} // { [dateString]: { dateString, swappedFromDay, isMarkedRest, restReason } }
    };
  }

  function loadDb() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seeded = createDefaultDb();
        saveDb(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw);
      if (!parsed.schedules) return createDefaultDb();
      parsed.routineExercises = parsed.routineExercises || [];
      parsed.workoutLogs = parsed.workoutLogs || [];
      parsed.dateOverrides = parsed.dateOverrides || {};
      return parsed;
    } catch (_) {
      return createDefaultDb();
    }
  }

  function daysBetweenIso(fromIso, toIso) {
    if (!fromIso || !toIso) return 0;
    const ms = parseIsoDate(toIso).getTime() - parseIsoDate(fromIso).getTime();
    return Math.floor(ms / (1000 * 60 * 60 * 24));
  }

  function loadBackupMeta() {
    try {
      const raw = localStorage.getItem(BACKUP_META_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    const meta = { lastBackupDate: todayIso(), snoozedUntilDate: null };
    saveBackupMeta(meta);
    return meta;
  }

  function saveBackupMeta(meta) {
    try {
      localStorage.setItem(BACKUP_META_KEY, JSON.stringify(meta));
    } catch (_) {}
    idbSet(BACKUP_META_KEY, meta);
  }

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") return reject(new Error("No IDB"));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function idbSet(key, value) {
    openIdb().then((database) => {
      const tx = database.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(value, key);
    }).catch(() => {});
  }

  function idbGet(key) {
    return openIdb().then((database) => new Promise((resolve) => {
      const tx = database.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    })).catch(() => null);
  }

  function saveDb(db) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (_) {}
    idbSet(STORAGE_KEY, db);
  }

  // --- App State ---
  let hadLocalStorageAtBoot = false;
  try {
    hadLocalStorageAtBoot = Boolean(localStorage.getItem(STORAGE_KEY));
  } catch (_) {}

  let db = loadDb();
  let backupMeta = loadBackupMeta();
  const sysToday = todayIso();
  const state = {
    activeTab: "today",
    systemToday: sysToday,
    selectedDate: sysToday,
    extraExercisesByDate: {},
    draftInputs: {}, // { [date_ex]: { weight, reps, initialized } }
    routineSelectedDay: dayOfWeekFromIso(sysToday),
    routineTitleDraft: "",
    historySubTab: "sessions",
    historyMonthYear: (() => {
      const d = parseIsoDate(sysToday);
      return { year: d.getFullYear(), month: d.getMonth() };
    })(),
    historySelectedDate: null,
    historyWeekStart: startOfWeekMondayIso(sysToday),
    historyProgressExercise: null,
    historyProgressMetric: "maxWeight",
    backupStatus: null
  };

  // --- Calculations ---
  function getExerciseCatalog() {
    const seen = new Set();
    const list = [];
    const pushName = (n) => {
      const clean = (n || "").trim();
      const k = clean.toLowerCase();
      if (clean && !seen.has(k)) {
        seen.add(k);
        list.push(clean);
      }
    };
    db.routineExercises.forEach((e) => pushName(e.exerciseName));
    db.workoutLogs.forEach((l) => pushName(l.exerciseName));
    return list.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  }

  function getPreviousSessionLogs(exerciseName, beforeDate) {
    const key = exerciseName.trim().toLowerCase();
    const prev = db.workoutLogs.filter(
      (l) => l.exerciseName.trim().toLowerCase() === key && l.dateString < beforeDate
    );
    if (!prev.length) return [];
    const latestDate = prev.reduce((max, l) => (l.dateString > max ? l.dateString : max), prev[0].dateString);
    return prev.filter((l) => l.dateString === latestDate).sort((a, b) => a.setNumber - b.setNumber);
  }

  function getHistoricalMaxWeight(exerciseName, beforeDate) {
    const key = exerciseName.trim().toLowerCase();
    const weights = db.workoutLogs
      .filter((l) => l.exerciseName.trim().toLowerCase() === key && l.dateString < beforeDate)
      .map((l) => l.weightKg);
    return weights.length ? Math.max(...weights) : null;
  }

  function formatPreviousBadge(prevSets) {
    if (!prevSets.length) return null;
    return "Last: " + prevSets.map((s) => `${formatWeight(s.weightKg)} kg \u00D7 ${s.reps}`).join(", ");
  }

  function buildWeeklyReport(weekStartIso) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const dateString = addDaysIso(weekStartIso, i);
      const dow = dayOfWeekFromIso(dateString);
      const sched = db.schedules[dow];
      const scheduledTitle = sched ? sched.workoutTitle : "Workout";
      const isNaturalRest = sched ? sched.isRestDay : false;
      const dayLogs = db.workoutLogs.filter((l) => l.dateString === dateString);
      const override = db.dateOverrides[dateString];

      if (dayLogs.length > 0) {
        const exCount = new Set(dayLogs.map((l) => l.exerciseName.trim().toLowerCase())).size;
        const totalSets = dayLogs.length;
        const totalVolume = dayLogs.reduce((s, l) => s + l.weightKg * l.reps, 0);
        let note = scheduledTitle;
        if (override && override.swappedFromDay && override.swappedFromDay !== dow) {
          const swTitle = db.schedules[override.swappedFromDay]?.workoutTitle || "";
          note = `Trained ${DAY_SHORT[override.swappedFromDay]} split (${swTitle})`;
        } else if (isNaturalRest) {
          note = "Extra session on Rest Day";
        }
        days.push({
          dateString, dow, scheduledTitle, status: "TRAINED",
          exercisesCount: exCount, totalSets, totalVolume, detailNote: note, restReason: null
        });
      } else if (override && override.isMarkedRest) {
        days.push({
          dateString, dow, scheduledTitle, status: "REST_WITH_REASON",
          exercisesCount: 0, totalSets: 0, totalVolume: 0, detailNote: "Rest Day",
          restReason: (override.restReason || "").trim() || "Rest day"
        });
      } else if (isNaturalRest) {
        days.push({
          dateString, dow, scheduledTitle, status: "SCHEDULED_REST",
          exercisesCount: 0, totalSets: 0, totalVolume: 0, detailNote: "Scheduled Rest", restReason: null
        });
      } else if (dateString > state.systemToday) {
        days.push({
          dateString, dow, scheduledTitle, status: "UPCOMING",
          exercisesCount: 0, totalSets: 0, totalVolume: 0, detailNote: scheduledTitle, restReason: null
        });
      } else if (dateString === state.systemToday) {
        days.push({
          dateString, dow, scheduledTitle, status: "PENDING_TODAY",
          exercisesCount: 0, totalSets: 0, totalVolume: 0, detailNote: scheduledTitle, restReason: null
        });
      } else {
        days.push({
          dateString, dow, scheduledTitle, status: "MISSED",
          exercisesCount: 0, totalSets: 0, totalVolume: 0, detailNote: "No workout logged", restReason: null
        });
      }
    }

    const scheduledTrainingDays = days.filter((d) => db.schedules[d.dow] && !db.schedules[d.dow].isRestDay).length;
    return {
      weekStartIso,
      daysAttended: days.filter((d) => d.status === "TRAINED").length,
      scheduledTrainingDays,
      restWithReasonCount: days.filter((d) => d.status === "REST_WITH_REASON").length,
      missedCount: days.filter((d) => d.status === "MISSED").length,
      totalSets: days.reduce((s, d) => s + d.totalSets, 0),
      totalVolume: days.reduce((s, d) => s + d.totalVolume, 0),
      days
    };
  }

  function buildDateSummaries() {
    const grouped = {};
    db.workoutLogs.forEach((l) => {
      if (!grouped[l.dateString]) grouped[l.dateString] = [];
      grouped[l.dateString].push(l);
    });
    return Object.keys(grouped).sort((a, b) => b.localeCompare(a)).map((dateString) => {
      const logs = grouped[dateString].slice().sort((a, b) => (a.timestamp - b.timestamp) || (a.setNumber - b.setNumber));
      const exOrder = [];
      const byEx = {};
      logs.forEach((l) => {
        if (!byEx[l.exerciseName]) {
          exOrder.push(l.exerciseName);
          byEx[l.exerciseName] = [];
        }
        byEx[l.exerciseName].push(l);
      });
      const exercises = exOrder.map((name) => {
        const sets = byEx[name].slice().sort((a, b) => a.setNumber - b.setNumber);
        return {
          exerciseName: name,
          totalSets: sets.length,
          totalReps: sets.reduce((s, x) => s + x.reps, 0),
          totalVolume: sets.reduce((s, x) => s + x.weightKg * x.reps, 0),
          sets
        };
      });
      return {
        dateString,
        totalSets: logs.length,
        totalReps: logs.reduce((s, x) => s + x.reps, 0),
        totalVolume: logs.reduce((s, x) => s + x.weightKg * x.reps, 0),
        exercises
      };
    });
  }

  function buildProgressPoints(exerciseName) {
    if (!exerciseName) return [];
    const key = exerciseName.trim().toLowerCase();
    const grouped = {};
    db.workoutLogs
      .filter((l) => l.exerciseName.trim().toLowerCase() === key)
      .forEach((l) => {
        if (!grouped[l.dateString]) grouped[l.dateString] = [];
        grouped[l.dateString].push(l);
      });
    let bestWeight = -Infinity;
    return Object.keys(grouped).sort().map((dateString) => {
      const logs = grouped[dateString];
      const maxWeightKg = Math.max(...logs.map((l) => l.weightKg));
      const totalVolume = logs.reduce((s, l) => s + l.weightKg * l.reps, 0);
      const isWeightPr = maxWeightKg > bestWeight;
      if (maxWeightKg > bestWeight) bestWeight = maxWeightKg;
      return { dateString, maxWeightKg, totalVolume, totalSets: logs.length, isWeightPr };
    });
  }

  // --- Mutations ---
  function logSet(dateString, exerciseName, weightKg, reps) {
    const clean = exerciseName.trim();
    if (!clean || !(reps > 0) || !(weightKg >= 0)) return;
    const ov = db.dateOverrides[dateString];
    if (ov && ov.isMarkedRest) {
      if (ov.swappedFromDay) {
        ov.isMarkedRest = false;
        ov.restReason = null;
      } else {
        delete db.dateOverrides[dateString];
      }
    }
    const existing = db.workoutLogs.filter((l) => l.dateString === dateString && l.exerciseName === clean);
    const nextNum = existing.reduce((m, l) => Math.max(m, l.setNumber), 0) + 1;
    db.workoutLogs.push({
      id: uid(),
      dateString,
      dayOfWeek: dayOfWeekFromIso(dateString),
      exerciseName: clean,
      setNumber: nextNum,
      weightKg,
      reps,
      timestamp: Date.now()
    });
    saveDb(db);
    render();
  }

  function updateSet(logId, weightKg, reps) {
    const log = db.workoutLogs.find((l) => l.id === logId);
    if (!log || !(reps > 0) || !(weightKg >= 0)) return;
    log.weightKg = weightKg;
    log.reps = reps;
    saveDb(db);
    render();
  }

  function deleteSetAndRenumber(logId) {
    const target = db.workoutLogs.find((l) => l.id === logId);
    if (!target) return;
    db.workoutLogs = db.workoutLogs.filter((l) => l.id !== logId);
    const remaining = db.workoutLogs
      .filter((l) => l.dateString === target.dateString && l.exerciseName === target.exerciseName)
      .sort((a, b) => a.setNumber - b.setNumber);
    remaining.forEach((l, i) => { l.setNumber = i + 1; });
    saveDb(db);
    render();
  }

  function setSwappedDay(dateString, swappedDay) {
    const natural = dayOfWeekFromIso(dateString);
    if (!swappedDay || swappedDay === natural) {
      delete db.dateOverrides[dateString];
    } else {
      db.dateOverrides[dateString] = {
        dateString,
        swappedFromDay: swappedDay,
        isMarkedRest: false,
        restReason: null
      };
    }
    saveDb(db);
    render();
  }

  function markRestDay(dateString, reason) {
    db.dateOverrides[dateString] = {
      dateString,
      swappedFromDay: null,
      isMarkedRest: true,
      restReason: (reason || "").trim() || "Rest day"
    };
    saveDb(db);
    render();
  }

  function clearRestMark(dateString) {
    const ov = db.dateOverrides[dateString];
    if (!ov) return;
    if (ov.swappedFromDay) {
      ov.isMarkedRest = false;
      ov.restReason = null;
    } else {
      delete db.dateOverrides[dateString];
    }
    saveDb(db);
    render();
  }

  // --- SVG Icons ---
  const ICONS = {
    calendar: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/></svg>`,
    chevLeft: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 18-6-6 6-6"/></svg>`,
    chevRight: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg>`,
    chevDown: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>`,
    chevUp: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m18 15-6-6-6 6"/></svg>`,
    swap: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m16 3 4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16"/></svg>`,
    moon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
    check: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>`,
    edit: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
    trash: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`
  };

  // --- Render Screens ---
  function render() {
    const main = document.getElementById("main-content");
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === state.activeTab);
    });

    if (state.activeTab === "today") renderToday(main);
    else if (state.activeTab === "routine") renderRoutine(main);
    else renderHistory(main);
  }

  function renderToday(main) {
    const dateIso = state.selectedDate;
    const isPast = dateIso < state.systemToday;
    const naturalDay = dayOfWeekFromIso(dateIso);
    const override = db.dateOverrides[dateIso];
    const activeDay = (override && override.swappedFromDay) || naturalDay;
    const isOverridden = Boolean(override && override.swappedFromDay && override.swappedFromDay !== naturalDay);
    const dateLogs = db.workoutLogs.filter((l) => l.dateString === dateIso);
    const isMarkedRest = Boolean(override && override.isMarkedRest && dateLogs.length === 0);
    const naturalSched = db.schedules[naturalDay];
    const activeSched = db.schedules[activeDay];
    const isSchedRest = Boolean((activeSched && activeSched.isRestDay) || isMarkedRest);

    const scheduledList = isSchedRest
      ? []
      : db.routineExercises.filter((e) => e.dayOfWeek === activeDay).sort((a, b) => a.orderIndex - b.orderIndex);
    const extraList = state.extraExercisesByDate[dateIso] || [];

    const seen = new Set();
    const slots = [];
    scheduledList.forEach((item) => {
      const k = item.exerciseName.trim().toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        slots.push({ exerciseName: item.exerciseName.trim(), targetSets: item.targetSets, isOffSchedule: false });
      }
    });
    extraList.forEach((name) => {
      const k = name.trim().toLowerCase();
      if (k && !seen.has(k)) {
        seen.add(k);
        slots.push({ exerciseName: name.trim(), targetSets: null, isOffSchedule: true });
      }
    });
    dateLogs.forEach((l) => {
      const k = l.exerciseName.trim().toLowerCase();
      if (k && !seen.has(k)) {
        seen.add(k);
        slots.push({ exerciseName: l.exerciseName.trim(), targetSets: null, isOffSchedule: true });
      }
    });

    const isRestDay = isSchedRest && slots.length === 0;
    const title = isMarkedRest ? "Rest Day" : (activeSched ? activeSched.workoutTitle : "Workout");
    const totalSets = dateLogs.length;
    const targetSets = slots.reduce((s, x) => s + (x.targetSets || 0), 0);
    const totalVolume = dateLogs.reduce((s, l) => s + l.weightKg * l.reps, 0);
    const pct = targetSets > 0 ? Math.min(100, Math.round((totalSets / targetSets) * 100)) : (totalSets > 0 ? 100 : 0);
    const isComplete = targetSets > 0 && totalSets >= targetSets;

    let html = `
      <div>
        <div class="date-bar">
          <div class="date-pill-wrap ${isPast ? "past" : ""}">
            ${ICONS.calendar}
            <span class="tnum">${escapeHtml(formatHeaderDate(dateIso))}</span>
            <input id="today-date-input" class="date-native-input" type="date" value="${dateIso}" max="${state.systemToday}" />
          </div>
          <div class="date-nav-controls">
            ${isPast ? `<button id="btn-back-today" class="pill-today" type="button">Today</button>` : ""}
            <button id="btn-prev-day" class="icon-btn" type="button" aria-label="Previous day">${ICONS.chevLeft}</button>
            <button id="btn-next-day" class="icon-btn" type="button" aria-label="Next day" ${isPast ? "" : "disabled"}>${ICONS.chevRight}</button>
          </div>
        </div>
        <h1 class="page-title">${escapeHtml(title)}</h1>
        <div class="action-row">
          <button id="btn-swap-day" class="chip-btn grow ${isOverridden ? "active" : ""}" type="button">
            ${ICONS.swap} <span>Train Another Day</span> ${ICONS.chevDown}
          </button>
          ${!isMarkedRest ? `<button id="btn-mark-rest" class="chip-btn" type="button">${ICONS.moon} <span>Mark Rest Day</span></button>` : ""}
        </div>
      </div>
    `;

    if (isOverridden) {
      html += `
        <div class="banner override">
          <span class="tnum">Using ${DAY_SHORT[activeDay]} split \u00B7 Saving to ${formatShortDate(dateIso)}</span>
          <button id="btn-reset-swap" class="link-btn" type="button">Reset</button>
        </div>
      `;
    }

    if (isPast) {
      html += `
        <div class="banner past">
          <span class="tnum">Logging past date (${formatShortDate(dateIso)})</span>
          <button id="btn-past-back-today" class="link-btn" type="button">Back to Today</button>
        </div>
      `;
    }

    const daysSinceBackup = daysBetweenIso(backupMeta.lastBackupDate, state.systemToday);
    const isBackupDue = db.workoutLogs.length > 0 &&
      daysSinceBackup >= BACKUP_INTERVAL_DAYS &&
      (!backupMeta.snoozedUntilDate || state.systemToday >= backupMeta.snoozedUntilDate);

    if (isBackupDue) {
      html += `
        <div class="banner past">
          <span class="tnum">${daysSinceBackup}-day safety backup due</span>
          <div style="display:flex;gap:8px;align-items:center">
            <button id="btn-banner-snooze" class="link-btn" style="color:var(--text-secondary)" type="button">Later</button>
            <button id="btn-banner-backup" class="link-btn" type="button">Save JSON</button>
          </div>
        </div>
      `;
    }

    if (!isRestDay && slots.length > 0) {
      html += `
        <div class="card">
          <div class="card-title-row">
            <span class="tnum" style="font-size:12px;font-weight:600;color:${isComplete ? "var(--emerald-pr)" : "var(--text-primary)"}">
              ${targetSets > 0 ? `${totalSets} / ${targetSets} target sets` : `${totalSets} sets logged`}
            </span>
            <span class="tnum" style="font-size:12px;color:var(--text-secondary)">Vol: ${formatVolume(totalVolume)}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${isComplete ? "complete" : ""}" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    }

    if (isRestDay) {
      if (isMarkedRest) {
        html += `
          <div class="card">
            <div class="card-title-row">
              <strong style="font-size:16px">Rest Day Logged</strong>
              <span class="badge badge-amber">REST OVERRIDE</span>
            </div>
            <div style="margin-top:8px;font-weight:500">Reason: ${escapeHtml(override.restReason || "Rest day")}</div>
            <div style="margin-top:4px;font-size:12px;color:var(--text-secondary)">
              Recorded for ${formatShortDate(dateIso)}. Permanent ${DAY_FULL[naturalDay]} (${escapeHtml(naturalSched?.workoutTitle || "")}) schedule is unchanged.
            </div>
            <div class="action-row" style="margin-top:14px">
              <button id="btn-edit-rest-reason" class="btn-outline" style="flex:1" type="button">Edit Reason</button>
              <button id="btn-undo-rest" class="btn-outline" style="flex:1;color:var(--accent-blue)" type="button">Restore Workout</button>
            </div>
          </div>
        `;
      } else {
        html += `
          <div class="card">
            <strong style="font-size:16px">Scheduled Rest Day</strong>
            <div style="margin-top:6px;font-size:12px;color:var(--text-secondary)">
              Recovery is scheduled for ${DAY_FULL[naturalDay]}. If you trained instead, tap Train Another Day above or add any exercise below.
            </div>
            <div class="action-row" style="margin-top:14px">
              <button id="btn-rest-add-ex" class="btn-primary-contrast" style="flex:1" type="button">+ Add Exercise</button>
            </div>
          </div>
        `;
      }
    } else {
      slots.forEach((slot, idx) => {
        const exLogs = dateLogs
          .filter((l) => l.exerciseName.trim().toLowerCase() === slot.exerciseName.toLowerCase())
          .sort((a, b) => a.setNumber - b.setNumber);
        const prevLogs = getPreviousSessionLogs(slot.exerciseName, dateIso);
        const prevBadge = formatPreviousBadge(prevLogs);
        const histMax = getHistoricalMaxWeight(slot.exerciseName, dateIso);
        const maxToday = exLogs.length ? Math.max(...exLogs.map((l) => l.weightKg)) : null;
        const hasPr = histMax !== null && maxToday !== null && maxToday > histMax;
        const targetDone = slot.targetSets !== null && exLogs.length >= slot.targetSets;

        const draftKey = `${dateIso}__${slot.exerciseName}`;
        if (!state.draftInputs[draftKey]) {
          const last = exLogs[exLogs.length - 1];
          state.draftInputs[draftKey] = {
            weight: last ? formatWeight(last.weightKg) : "",
            reps: last ? String(last.reps) : ""
          };
        }
        const draft = state.draftInputs[draftKey];
        const canLog = draft.weight !== "" && !isNaN(Number(draft.weight)) && Number(draft.weight) >= 0 &&
          draft.reps !== "" && /^\d+$/.test(draft.reps) && Number(draft.reps) > 0;

        let setsHtml = "";
        if (exLogs.length > 0) {
          setsHtml = `
            <div class="set-table">
              <div class="set-table-header tnum">
                <span>SET</span><span>KG</span><span>REPS</span><span class="text-right">ACTION</span>
              </div>
              ${exLogs.map((s) => {
                const isSetPr = histMax !== null && s.weightKg > histMax;
                return `
                  <div class="set-table-row tnum">
                    <span style="color:var(--text-secondary)">${s.setNumber}</span>
                    <span style="font-weight:500;color:${isSetPr ? "var(--emerald-pr)" : "var(--text-primary)"}">
                      ${formatWeight(s.weightKg)} ${isSetPr ? `<span class="badge badge-pr">PR</span>` : ""}
                    </span>
                    <span>${s.reps}</span>
                    <div class="set-actions">
                      <button class="icon-btn icon-btn-muted btn-edit-set" data-id="${s.id}" type="button" aria-label="Edit set">${ICONS.edit}</button>
                      <button class="icon-btn icon-btn-muted btn-del-set" data-id="${s.id}" type="button" aria-label="Delete set">${ICONS.trash}</button>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          `;
        }

        html += `
          <div class="card ${targetDone ? "complete-border" : ""}">
            <div class="card-title-row">
              <div class="exercise-name">
                ${targetDone ? `<span style="color:var(--emerald-pr);display:inline-flex">${ICONS.check}</span>` : ""}
                <span>${escapeHtml(slot.exerciseName)}</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px">
                ${hasPr ? `<span class="badge badge-pr">PR</span>` : ""}
                ${slot.isOffSchedule
                  ? `<span class="badge badge-extra">EXTRA</span>`
                  : `<span class="sets-counter tnum ${targetDone ? "complete" : ""}">${exLogs.length}/${slot.targetSets} sets</span>`
                }
              </div>
            </div>
            <div class="last-session tnum">${escapeHtml(prevBadge || "No previous session recorded")}</div>
            <div class="log-input-row">
              <input class="field tnum input-weight" data-key="${escapeHtml(draftKey)}" data-idx="${idx}" type="text" inputmode="decimal" placeholder="kg" value="${escapeHtml(draft.weight)}" />
              <input class="field tnum input-reps" data-key="${escapeHtml(draftKey)}" data-idx="${idx}" type="text" inputmode="numeric" placeholder="Reps" value="${escapeHtml(draft.reps)}" />
              <button class="btn-primary-contrast btn-log-set" data-idx="${idx}" data-ex="${escapeHtml(slot.exerciseName)}" data-key="${escapeHtml(draftKey)}" type="button" ${canLog ? "" : "disabled"}>+ Log</button>
            </div>
            ${setsHtml}
          </div>
        `;
      });

      html += `<button id="btn-add-any-ex" class="cta-add-any" type="button">+ Add Any Exercise to Today</button>`;
    }

    main.innerHTML = html;

    // Bind Today Listeners
    document.getElementById("today-date-input")?.addEventListener("change", (e) => {
      if (e.target.value && e.target.value <= state.systemToday) {
        state.selectedDate = e.target.value;
        render();
      }
    });
    document.getElementById("btn-prev-day")?.addEventListener("click", () => {
      state.selectedDate = addDaysIso(state.selectedDate, -1);
      render();
    });
    document.getElementById("btn-next-day")?.addEventListener("click", () => {
      const next = addDaysIso(state.selectedDate, 1);
      if (next <= state.systemToday) {
        state.selectedDate = next;
        render();
      }
    });
    document.getElementById("btn-back-today")?.addEventListener("click", () => {
      state.selectedDate = state.systemToday;
      render();
    });
    document.getElementById("btn-past-back-today")?.addEventListener("click", () => {
      state.selectedDate = state.systemToday;
      render();
    });
    document.getElementById("btn-banner-backup")?.addEventListener("click", () => exportBackupJson());
    document.getElementById("btn-banner-snooze")?.addEventListener("click", () => {
      backupMeta.snoozedUntilDate = addDaysIso(state.systemToday, 1);
      saveBackupMeta(backupMeta);
      render();
    });
    document.getElementById("btn-swap-day")?.addEventListener("click", () => openDaySwapModal(dateIso, activeDay, isOverridden));
    document.getElementById("btn-reset-swap")?.addEventListener("click", () => setSwappedDay(dateIso, null));
    document.getElementById("btn-mark-rest")?.addEventListener("click", () => openRestReasonModal(dateIso, override?.restReason || ""));
    document.getElementById("btn-edit-rest-reason")?.addEventListener("click", () => openRestReasonModal(dateIso, override?.restReason || ""));
    document.getElementById("btn-undo-rest")?.addEventListener("click", () => clearRestMark(dateIso));
    document.getElementById("btn-rest-add-ex")?.addEventListener("click", () => openExercisePickerModal(dateIso, slots.map((s) => s.exerciseName)));
    document.getElementById("btn-add-any-ex")?.addEventListener("click", () => openExercisePickerModal(dateIso, slots.map((s) => s.exerciseName)));

    main.querySelectorAll(".input-weight").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        const val = e.target.value;
        if (val !== "" && !/^\d*\.?\d{0,2}$/.test(val)) {
          e.target.value = state.draftInputs[e.target.dataset.key].weight;
          return;
        }
        state.draftInputs[e.target.dataset.key].weight = val;
        syncLogButtonState(e.target.dataset.idx);
      });
    });

    main.querySelectorAll(".input-reps").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        const val = e.target.value;
        if (val !== "" && !/^\d+$/.test(val)) {
          e.target.value = state.draftInputs[e.target.dataset.key].reps;
          return;
        }
        state.draftInputs[e.target.dataset.key].reps = val;
        syncLogButtonState(e.target.dataset.idx);
      });
    });

    main.querySelectorAll(".btn-log-set").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = state.draftInputs[btn.dataset.key];
        logSet(dateIso, btn.dataset.ex, Number(d.weight), Number(d.reps));
      });
    });

    main.querySelectorAll(".btn-edit-set").forEach((btn) => {
      btn.addEventListener("click", () => openEditSetModal(btn.dataset.id));
    });

    main.querySelectorAll(".btn-del-set").forEach((btn) => {
      btn.addEventListener("click", () => deleteSetAndRenumber(btn.dataset.id));
    });
  }

  function syncLogButtonState(idx) {
    const btn = document.querySelector(`.btn-log-set[data-idx="${idx}"]`);
    if (!btn) return;
    const d = state.draftInputs[btn.dataset.key];
    const ok = d && d.weight !== "" && !isNaN(Number(d.weight)) && Number(d.weight) >= 0 &&
      d.reps !== "" && /^\d+$/.test(d.reps) && Number(d.reps) > 0;
    btn.disabled = !ok;
  }

  // --- Screen 2: Routine ---
  function renderRoutine(main) {
    const day = state.routineSelectedDay;
    const sched = db.schedules[day];
    if (!state.routineTitleDraftInitialized || state.routineDraftDay !== day) {
      state.routineTitleDraft = sched ? sched.workoutTitle : "";
      state.routineDraftDay = day;
      state.routineTitleDraftInitialized = true;
    }

    const dayExercises = db.routineExercises
      .filter((e) => e.dayOfWeek === day)
      .sort((a, b) => a.orderIndex - b.orderIndex);

    const isRest = Boolean(sched && sched.isRestDay);
    const isDirty = state.routineTitleDraft.trim() !== "" &&
      state.routineTitleDraft.trim() !== (sched?.workoutTitle || "").trim();

    let html = `
      <div>
        <div class="page-eyebrow">Weekly Split</div>
        <h1 class="page-title">Routine Setup</h1>
      </div>

      <div class="day-strip">
        ${WEEKDAYS.map((d) => {
          const s = db.schedules[d];
          return `
            <button class="day-chip ${d === day ? "selected" : ""}" data-day="${d}" type="button">
              <span class="day-chip-top">${DAY_SHORT[d]}</span>
              <span class="day-chip-sub">${s?.isRestDay ? "Rest" : "Train"}</span>
            </button>
          `;
        }).join("")}
      </div>

      <div class="card">
        <div class="card-title-row">
          <strong style="font-size:16px">${DAY_FULL[day]}</strong>
          <label class="switch-wrap">
            <span>Rest Day</span>
            <input id="chk-rest-day" class="switch-input" type="checkbox" ${isRest ? "checked" : ""} />
          </label>
        </div>
        <div class="action-row" style="margin-top:10px">
          <input id="inp-routine-title" class="field" style="flex:1" type="text" placeholder="Workout Title" value="${escapeHtml(state.routineTitleDraft)}" />
          <button id="btn-save-routine-title" class="btn-blue" type="button" ${isDirty ? "" : "disabled"}>${isDirty ? "Save" : "Saved"}</button>
        </div>
      </div>

      <div class="card-title-row">
        <span class="tnum" style="font-size:14px;color:var(--text-secondary)">Assigned Exercises (${dayExercises.length})</span>
        <button id="btn-add-routine-ex" class="btn-primary-contrast" type="button">+ Add Exercise</button>
      </div>
    `;

    if (isRest) {
      html += `
        <div class="card">
          <div style="font-size:13px;font-weight:600;color:var(--accent-blue)">Rest Day Enabled</div>
          <div style="font-size:12px;color:var(--text-secondary);margin-top:4px">
            Today screen shows Rest &amp; Recovery on ${DAY_FULL[day]} while keeping any exercises below saved.
          </div>
        </div>
      `;
    }

    if (dayExercises.length === 0) {
      html += `<div class="card" style="color:var(--text-secondary)">No exercises assigned to ${DAY_FULL[day]}.</div>`;
    } else {
      dayExercises.forEach((ex, idx) => {
        html += `
          <div class="card">
            <div class="card-title-row">
              <div style="display:flex;align-items:center;gap:8px;flex:1">
                <span class="tnum" style="color:var(--text-secondary);width:22px">${idx + 1}.</span>
                <div>
                  <div style="font-weight:600">${escapeHtml(ex.exerciseName)}</div>
                  <div class="tnum" style="font-size:12px;color:var(--text-secondary)">Target: ${ex.targetSets} sets</div>
                </div>
              </div>
              <div style="display:flex;gap:2px">
                <button class="icon-btn btn-move-up" data-idx="${idx}" type="button" ${idx === 0 ? "disabled" : ""}>${ICONS.chevUp}</button>
                <button class="icon-btn btn-move-down" data-idx="${idx}" type="button" ${idx === dayExercises.length - 1 ? "disabled" : ""}>${ICONS.chevDown}</button>
                <button class="icon-btn icon-btn-muted btn-edit-routine-ex" data-id="${ex.id}" type="button">${ICONS.edit}</button>
                <button class="icon-btn icon-btn-muted btn-del-routine-ex" data-id="${ex.id}" type="button">${ICONS.trash}</button>
              </div>
            </div>
          </div>
        `;
      });
    }

    html += `
      <div class="card" style="margin-top:6px">
        <strong style="font-size:15px">Offline Backup &amp; Restore</strong>
        <div style="font-size:12px;color:var(--text-secondary);margin-top:4px">
          Workouts auto-save instantly on every tap (dual localStorage + IndexedDB). Export a JSON copy to iPhone Files (Downloads) every ${BACKUP_INTERVAL_DAYS} days for extra safety.
        </div>
        <div class="tnum" style="font-size:11px;color:var(--text-secondary);margin-top:6px">
          Last JSON backup: ${backupMeta.lastBackupDate ? formatShortDate(backupMeta.lastBackupDate) : "Not exported yet"}
        </div>
        <div class="action-row" style="margin-top:10px">
          <button id="btn-export-backup" class="btn-outline" style="flex:1" type="button">Export Backup (.json)</button>
          <label class="btn-outline" style="flex:1;text-align:center;cursor:pointer;position:relative">
            <span>Restore Backup</span>
            <input id="inp-import-backup" type="file" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;cursor:pointer" />
          </label>
        </div>
        ${state.backupStatus ? `<div style="margin-top:8px;font-size:12px;color:${state.backupStatus.ok ? "var(--emerald-pr)" : "var(--destructive)"}">${escapeHtml(state.backupStatus.text)}</div>` : ""}
      </div>
    `;

    main.innerHTML = html;

    main.querySelectorAll(".day-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.routineSelectedDay = chip.dataset.day;
        state.routineTitleDraftInitialized = false;
        render();
      });
    });

    document.getElementById("chk-rest-day")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      sched.isRestDay = checked;
      if (checked && !sched.workoutTitle.trim()) sched.workoutTitle = "Rest & Recovery";
      else if (!checked && sched.workoutTitle.toLowerCase() === "rest & recovery") sched.workoutTitle = "Custom Workout";
      state.routineTitleDraft = sched.workoutTitle;
      saveDb(db);
      render();
    });

    document.getElementById("inp-routine-title")?.addEventListener("input", (e) => {
      state.routineTitleDraft = e.target.value;
      const btn = document.getElementById("btn-save-routine-title");
      const dirty = state.routineTitleDraft.trim() !== "" &&
        state.routineTitleDraft.trim() !== (sched?.workoutTitle || "").trim();
      btn.disabled = !dirty;
      btn.textContent = dirty ? "Save" : "Saved";
    });

    document.getElementById("btn-save-routine-title")?.addEventListener("click", () => {
      const clean = state.routineTitleDraft.trim();
      if (clean) {
        sched.workoutTitle = clean;
        saveDb(db);
        render();
      }
    });

    document.getElementById("btn-add-routine-ex")?.addEventListener("click", () => {
      openRoutineExerciseModal(null);
    });

    main.querySelectorAll(".btn-move-up").forEach((btn) => {
      btn.addEventListener("click", () => moveRoutineExercise(day, Number(btn.dataset.idx), -1));
    });
    main.querySelectorAll(".btn-move-down").forEach((btn) => {
      btn.addEventListener("click", () => moveRoutineExercise(day, Number(btn.dataset.idx), 1));
    });
    main.querySelectorAll(".btn-edit-routine-ex").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ex = db.routineExercises.find((x) => x.id === btn.dataset.id);
        if (ex) openRoutineExerciseModal(ex);
      });
    });
    main.querySelectorAll(".btn-del-routine-ex").forEach((btn) => {
      btn.addEventListener("click", () => {
        db.routineExercises = db.routineExercises.filter((x) => x.id !== btn.dataset.id);
        db.routineExercises
          .filter((x) => x.dayOfWeek === day)
          .sort((a, b) => a.orderIndex - b.orderIndex)
          .forEach((x, i) => { x.orderIndex = i; });
        saveDb(db);
        render();
      });
    });

    document.getElementById("btn-export-backup")?.addEventListener("click", () => {
      exportBackupJson();
    });

    document.getElementById("inp-import-backup")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          const candidate = parsed.data || parsed;
          if (!candidate || !candidate.schedules || !Array.isArray(candidate.routineExercises) || !Array.isArray(candidate.workoutLogs)) {
            throw new Error("Invalid backup file");
          }
          db = {
            schedules: candidate.schedules,
            routineExercises: candidate.routineExercises,
            workoutLogs: candidate.workoutLogs,
            dateOverrides: candidate.dateOverrides || {}
          };
          saveDb(db);
          state.routineTitleDraftInitialized = false;
          state.backupStatus = { ok: true, text: `Restored ${db.workoutLogs.length} sets and ${db.routineExercises.length} routine exercises.` };
        } catch (_) {
          state.backupStatus = { ok: false, text: "Could not restore: invalid backup JSON file." };
        }
        render();
      };
      reader.readAsText(file);
    });
  }

  function moveRoutineExercise(day, idx, delta) {
    const list = db.routineExercises.filter((e) => e.dayOfWeek === day).sort((a, b) => a.orderIndex - b.orderIndex);
    const to = idx + delta;
    if (to < 0 || to >= list.length) return;
    const [moved] = list.splice(idx, 1);
    list.splice(to, 0, moved);
    list.forEach((item, i) => { item.orderIndex = i; });
    saveDb(db);
    render();
  }

  // --- Screen 3: History ---
  function renderHistory(main) {
    let html = `
      <div>
        <div class="page-eyebrow">Analytics &amp; Logs</div>
        <h1 class="page-title">History &amp; Progress</h1>
      </div>

      <div class="segmented">
        <button class="seg-btn ${state.historySubTab === "sessions" ? "active" : ""}" data-sub="sessions" type="button">Sessions</button>
        <button class="seg-btn ${state.historySubTab === "weekly" ? "active" : ""}" data-sub="weekly" type="button">Weekly</button>
        <button class="seg-btn ${state.historySubTab === "progress" ? "active" : ""}" data-sub="progress" type="button">Progress</button>
      </div>
    `;

    if (state.historySubTab === "sessions") {
      html += renderHistorySessionsHtml();
    } else if (state.historySubTab === "weekly") {
      html += renderHistoryWeeklyHtml();
    } else {
      html += renderHistoryProgressHtml();
    }

    main.innerHTML = html;

    main.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.historySubTab = btn.dataset.sub;
        render();
      });
    });

    if (state.historySubTab === "sessions") bindSessionsListeners(main);
    else if (state.historySubTab === "weekly") bindWeeklyListeners(main);
    else bindProgressListeners(main);
  }

  function renderHistorySessionsHtml() {
    const summaries = buildDateSummaries();
    const loggedSet = new Set(summaries.map((s) => s.dateString));
    const activeDate = (state.historySelectedDate && loggedSet.has(state.historySelectedDate))
      ? state.historySelectedDate
      : (summaries[0]?.dateString || null);
    const activeSummary = summaries.find((s) => s.dateString === activeDate) || null;

    const { year, month } = state.historyMonthYear;
    const first = new Date(year, month, 1);
    const jsDay = first.getDay();
    const leading = jsDay === 0 ? 6 : jsDay - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((leading + daysInMonth) / 7) * 7;

    let cellsHtml = "";
    for (let i = 0; i < totalCells; i++) {
      const dayNum = i - leading + 1;
      if (dayNum >= 1 && dayNum <= daysInMonth) {
        const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
        const hasLogs = loggedSet.has(iso);
        const isSel = iso === activeDate;
        cellsHtml += `
          <button class="cal-cell tnum ${hasLogs ? "has-logs" : ""} ${isSel ? "selected" : ""}" data-iso="${iso}" type="button" ${hasLogs ? "" : "disabled"}>
            <span>${dayNum}</span>
            ${hasLogs ? `<span class="cal-dot"></span>` : `<span style="height:4px"></span>`}
          </button>
        `;
      } else {
        cellsHtml += `<div></div>`;
      }
    }

    let html = `
      <div class="card">
        <div class="card-title-row">
          <strong class="tnum" style="font-size:16px">${MONTHS_FULL[month]} ${year}</strong>
          <div>
            <button id="btn-prev-month" class="icon-btn" type="button">${ICONS.chevLeft}</button>
            <button id="btn-next-month" class="icon-btn" type="button">${ICONS.chevRight}</button>
          </div>
        </div>
        <div class="cal-weekdays" style="margin-top:8px">
          ${["M", "T", "W", "T", "F", "S", "S"].map((l) => `<div class="cal-weekday">${l}</div>`).join("")}
        </div>
        <div class="cal-grid" style="margin-top:4px">${cellsHtml}</div>
      </div>
    `;

    if (summaries.length === 0) {
      html += `
        <div class="card">
          <strong style="font-size:16px">No Workouts Logged Yet</strong>
          <div style="margin-top:4px;font-size:12px;color:var(--text-secondary)">
            Log sets on the Today tab to see date-wise volume summaries and edit history here.
          </div>
        </div>
      `;
      return html;
    }

    if (activeSummary) {
      html += `
        <div class="card">
          <strong class="tnum" style="font-size:16px">${formatHistoryDate(activeSummary.dateString)}</strong>
          <div class="tnum" style="font-size:12px;color:var(--text-secondary);margin-top:2px">
            ${activeSummary.totalSets} sets \u00B7 ${activeSummary.totalReps} reps \u00B7 ${formatVolume(activeSummary.totalVolume)}
          </div>
          <div class="summary-table-row summary-table-header tnum" style="margin-top:12px">
            <span>EXERCISE</span><span class="text-right">SETS</span><span class="text-right">REPS</span><span class="text-right">VOLUME</span>
          </div>
          ${activeSummary.exercises.map((ex) => `
            <div class="summary-table-row tnum">
              <span style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:6px">${escapeHtml(ex.exerciseName)}</span>
              <span class="text-right">${ex.totalSets}</span>
              <span class="text-right">${ex.totalReps}</span>
              <span class="text-right">${formatVolume(ex.totalVolume)}</span>
            </div>
          `).join("")}
          <div style="margin-top:12px;font-size:11px;color:var(--text-secondary)">Logged Sets</div>
          ${activeSummary.exercises.map((ex) => `
            <div style="margin-top:8px;font-weight:600">${escapeHtml(ex.exerciseName)}</div>
            <div class="set-table-header tnum"><span>SET</span><span>KG</span><span>REPS</span><span class="text-right">ACTION</span></div>
            ${ex.sets.map((s) => `
              <div class="set-table-row tnum">
                <span style="color:var(--text-secondary)">${s.setNumber}</span>
                <span>${formatWeight(s.weightKg)}</span>
                <span>${s.reps}</span>
                <div class="set-actions">
                  <button class="icon-btn icon-btn-muted btn-edit-set" data-id="${s.id}" type="button">${ICONS.edit}</button>
                  <button class="icon-btn icon-btn-muted btn-del-set" data-id="${s.id}" type="button">${ICONS.trash}</button>
                </div>
              </div>
            `).join("")}
          `).join("")}
        </div>
      `;
    }

    html += `<div class="tnum" style="font-size:13px;font-weight:500;color:var(--text-secondary)">All Workout Dates (${summaries.length})</div>`;
    summaries.forEach((s) => {
      const sel = s.dateString === activeDate;
      html += `
        <button class="card btn-select-summary" data-iso="${s.dateString}" type="button" style="text-align:left;cursor:pointer;border-color:${sel ? "var(--accent-blue)" : "var(--border)"}">
          <div class="card-title-row">
            <div>
              <div class="tnum" style="font-weight:600;color:${sel ? "var(--accent-blue)" : "var(--text-primary)"}">${formatHistoryDate(s.dateString)}</div>
              <div class="tnum" style="font-size:12px;color:var(--text-secondary);margin-top:2px">${s.exercises.length} exercises \u00B7 ${s.totalSets} sets \u00B7 ${s.totalReps} reps</div>
            </div>
            <span class="tnum" style="font-weight:600">${formatVolume(s.totalVolume)}</span>
          </div>
        </button>
      `;
    });

    return html;
  }

  function bindSessionsListeners(main) {
    document.getElementById("btn-prev-month")?.addEventListener("click", () => {
      let { year, month } = state.historyMonthYear;
      month -= 1;
      if (month < 0) { month = 11; year -= 1; }
      state.historyMonthYear = { year, month };
      render();
    });
    document.getElementById("btn-next-month")?.addEventListener("click", () => {
      let { year, month } = state.historyMonthYear;
      month += 1;
      if (month > 11) { month = 0; year += 1; }
      state.historyMonthYear = { year, month };
      render();
    });
    main.querySelectorAll(".cal-cell.has-logs, .btn-select-summary").forEach((el) => {
      el.addEventListener("click", () => {
        state.historySelectedDate = el.dataset.iso;
        render();
      });
    });
    main.querySelectorAll(".btn-edit-set").forEach((btn) => {
      btn.addEventListener("click", () => openEditSetModal(btn.dataset.id));
    });
    main.querySelectorAll(".btn-del-set").forEach((btn) => {
      btn.addEventListener("click", () => deleteSetAndRenumber(btn.dataset.id));
    });
  }

  function renderHistoryWeeklyHtml() {
    const currentWeekMonday = startOfWeekMondayIso(state.systemToday);
    const canNext = state.historyWeekStart < currentWeekMonday;
    const report = buildWeeklyReport(state.historyWeekStart);
    const allDone = report.scheduledTrainingDays > 0 && report.daysAttended >= report.scheduledTrainingDays;
    const skippedTotal = report.restWithReasonCount + report.missedCount;

    const badgeFor = (status) => {
      if (status === "TRAINED") return ["TRAINED", "badge-pr"];
      if (status === "REST_WITH_REASON") return ["REST LOGGED", "badge-amber"];
      if (status === "SCHEDULED_REST") return ["REST", "badge-muted"];
      if (status === "MISSED") return ["MISSED", "badge-missed"];
      if (status === "PENDING_TODAY") return ["TODAY", "badge-extra"];
      return ["UPCOMING", "badge-muted"];
    };

    return `
      <div class="card">
        <div class="card-title-row">
          <button id="btn-prev-week" class="icon-btn" type="button">${ICONS.chevLeft}</button>
          <div style="text-align:center">
            <div class="tnum" style="font-weight:600">${formatWeekRange(state.historyWeekStart)}</div>
            ${canNext
              ? `<button id="btn-this-week" class="link-btn" style="font-size:11px" type="button">Jump to This Week</button>`
              : `<div style="font-size:11px;color:var(--text-secondary)">Current Week</div>`
            }
          </div>
          <button id="btn-next-week" class="icon-btn" type="button" ${canNext ? "" : "disabled"}>${ICONS.chevRight}</button>
        </div>
      </div>

      <div class="card">
        <strong style="font-size:16px">Weekly Summary</strong>
        <div class="kpi-grid">
          <div class="stat-pill">
            <div class="stat-pill-label">GYM DAYS</div>
            <div class="stat-pill-val tnum" style="color:${allDone ? "var(--emerald-pr)" : "var(--accent-blue)"}">${report.daysAttended}/${report.scheduledTrainingDays}</div>
          </div>
          <div class="stat-pill">
            <div class="stat-pill-label">SKIPPED / REST</div>
            <div class="stat-pill-val tnum" style="color:${skippedTotal > 0 ? "var(--amber-muted)" : "var(--text-primary)"}">${skippedTotal}</div>
          </div>
          <div class="stat-pill">
            <div class="stat-pill-label">VOLUME</div>
            <div class="stat-pill-val tnum">${formatVolume(report.totalVolume)}</div>
          </div>
        </div>
      </div>

      <div class="card">
        <strong style="font-size:16px">Day-by-Day Attendance &amp; Reasons</strong>
        <div style="border-bottom:1px solid var(--border);margin-top:8px"></div>
        ${report.days.map((d) => {
          const [bLabel, bClass] = badgeFor(d.status);
          let body = "";
          if (d.status === "TRAINED") {
            body = `<div class="tnum" style="font-size:12px;margin-top:4px">${escapeHtml(d.detailNote)} \u00B7 ${d.exercisesCount} ex \u00B7 ${d.totalSets} sets \u00B7 ${formatVolume(d.totalVolume)}</div>`;
          } else if (d.status === "REST_WITH_REASON") {
            body = `
              <div style="font-size:12px;color:var(--text-secondary);margin-top:4px">Scheduled: ${escapeHtml(d.scheduledTitle)}</div>
              <div class="card-title-row" style="margin-top:2px">
                <span style="font-size:12px;font-weight:500">Reason: ${escapeHtml(d.restReason)}</span>
                <div style="display:flex;gap:10px">
                  <button class="link-btn btn-week-reason" data-iso="${d.dateString}" data-reason="${escapeHtml(d.restReason)}" style="font-size:11px" type="button">Edit</button>
                  <button class="link-btn btn-week-clear" data-iso="${d.dateString}" style="font-size:11px;color:var(--text-secondary)" type="button">Clear</button>
                </div>
              </div>
            `;
          } else if (d.status === "SCHEDULED_REST") {
            body = `<div style="font-size:12px;color:var(--text-secondary);margin-top:4px">Scheduled Rest &amp; Recovery</div>`;
          } else if (d.status === "MISSED") {
            body = `
              <div class="card-title-row" style="margin-top:4px">
                <span style="font-size:12px;color:var(--text-secondary)">${escapeHtml(d.scheduledTitle)} \u00B7 Not logged</span>
                <div style="display:flex;gap:6px">
                  <button class="btn-outline btn-week-reason" data-iso="${d.dateString}" data-reason="" style="padding:4px 8px;font-size:11px;color:var(--amber-muted)" type="button">+ Reason</button>
                  <button class="btn-outline btn-week-log" data-iso="${d.dateString}" style="padding:4px 8px;font-size:11px;color:var(--accent-blue);border-color:var(--accent-blue)" type="button">Log</button>
                </div>
              </div>
            `;
          } else if (d.status === "PENDING_TODAY") {
            body = `
              <div class="card-title-row" style="margin-top:4px">
                <span style="font-size:12px;color:var(--text-secondary)">${escapeHtml(d.scheduledTitle)} \u00B7 Not logged yet</span>
                <button class="link-btn btn-week-log" data-iso="${d.dateString}" style="font-size:11px" type="button">Open Today</button>
              </div>
            `;
          } else {
            body = `<div style="font-size:12px;color:var(--text-secondary);margin-top:4px">${escapeHtml(d.scheduledTitle)}</div>`;
          }
          return `
            <div class="weekly-row">
              <div class="card-title-row">
                <span class="tnum" style="font-weight:600">${DAY_SHORT[d.dow]}, ${formatShortDate(d.dateString)}</span>
                <span class="badge ${bClass}">${bLabel}</span>
              </div>
              ${body}
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function bindWeeklyListeners(main) {
    document.getElementById("btn-prev-week")?.addEventListener("click", () => {
      state.historyWeekStart = addDaysIso(state.historyWeekStart, -7);
      render();
    });
    document.getElementById("btn-next-week")?.addEventListener("click", () => {
      const next = addDaysIso(state.historyWeekStart, 7);
      if (next <= startOfWeekMondayIso(state.systemToday)) {
        state.historyWeekStart = next;
        render();
      }
    });
    document.getElementById("btn-this-week")?.addEventListener("click", () => {
      state.historyWeekStart = startOfWeekMondayIso(state.systemToday);
      render();
    });
    main.querySelectorAll(".btn-week-reason").forEach((btn) => {
      btn.addEventListener("click", () => openRestReasonModal(btn.dataset.iso, btn.dataset.reason || ""));
    });
    main.querySelectorAll(".btn-week-clear").forEach((btn) => {
      btn.addEventListener("click", () => clearRestMark(btn.dataset.iso));
    });
    main.querySelectorAll(".btn-week-log").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedDate = btn.dataset.iso;
        state.activeTab = "today";
        render();
      });
    });
  }

  function renderHistoryProgressHtml() {
    const catalog = getExerciseCatalog();
    const activeEx = (state.historyProgressExercise && catalog.includes(state.historyProgressExercise))
      ? state.historyProgressExercise
      : (db.workoutLogs[0]?.exerciseName || catalog[0] || null);
    state.historyProgressExercise = activeEx;
    const points = buildProgressPoints(activeEx);
    const metric = state.historyProgressMetric;

    let chartHtml = `<div style="padding:20px 0;font-size:12px;color:var(--text-secondary)">No logged sessions yet for this exercise.</div>`;
    let tableHtml = "";

    if (points.length > 0) {
      const bestW = Math.max(...points.map((p) => p.maxWeightKg));
      const bestV = Math.max(...points.map((p) => p.totalVolume));
      const vals = points.map((p) => (metric === "maxWeight" ? p.maxWeightKg : p.totalVolume));
      const rawMin = Math.min(...vals);
      const rawMax = Math.max(...vals);
      const pad = Math.max((rawMax - rawMin) * 0.15, rawMax === 0 ? 10 : rawMax * 0.1);
      const yMin = Math.max(0, rawMin - pad);
      const yMax = rawMax + pad;
      const yMid = (yMin + yMax) / 2;

      chartHtml = `
        <div class="kpi-grid">
          <div class="stat-pill"><div class="stat-pill-label">SESSIONS</div><div class="stat-pill-val tnum">${points.length}</div></div>
          <div class="stat-pill"><div class="stat-pill-label">BEST WEIGHT</div><div class="stat-pill-val tnum" style="color:var(--emerald-pr)">${formatWeight(bestW)} kg</div></div>
          <div class="stat-pill"><div class="stat-pill-label">BEST VOLUME</div><div class="stat-pill-val tnum">${formatVolume(bestV)}</div></div>
        </div>
        <div class="chart-wrap">
          <div class="chart-yaxis tnum">
            <span>${formatWeight(yMax)}</span>
            <span>${formatWeight(yMid)}</span>
            <span>${formatWeight(yMin)}</span>
          </div>
          <canvas id="progress-canvas" class="chart-canvas"></canvas>
        </div>
        <div class="chart-xaxis tnum">
          <span>${formatShortDate(points[0].dateString)}</span>
          ${points.length > 2 ? `<span>${formatShortDate(points[Math.floor(points.length / 2)].dateString)}</span>` : ""}
          ${points.length > 1 ? `<span>${formatShortDate(points[points.length - 1].dateString)}</span>` : ""}
        </div>
      `;

      tableHtml = `
        <div class="card">
          <strong style="font-size:16px">Session History</strong>
          <div class="summary-table-row summary-table-header tnum" style="margin-top:8px">
            <span>DATE</span><span class="text-right">MAX KG</span><span class="text-right">SETS</span><span class="text-right">VOLUME</span>
          </div>
          ${points.slice().reverse().map((p) => `
            <div class="summary-table-row tnum">
              <span>${formatShortDate(p.dateString)}</span>
              <span class="text-right" style="color:${p.isWeightPr ? "var(--emerald-pr)" : "var(--text-primary)"};font-weight:${p.isWeightPr ? "600" : "400"}">${formatWeight(p.maxWeightKg)} kg</span>
              <span class="text-right">${p.totalSets}</span>
              <span class="text-right">${formatVolume(p.totalVolume)}</span>
            </div>
          `).join("")}
        </div>
      `;
    }

    return `
      <div class="card">
        <div style="font-size:11px;color:var(--text-secondary);margin-bottom:6px">Exercise</div>
        <select id="sel-progress-ex" class="field">
          ${catalog.map((name) => `<option value="${escapeHtml(name)}" ${name === activeEx ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}
        </select>
        <div class="action-row" style="margin-top:10px">
          <button class="chip-btn grow btn-metric ${metric === "maxWeight" ? "active" : ""}" data-metric="maxWeight" type="button">Max Weight (kg)</button>
          <button class="chip-btn grow btn-metric ${metric === "totalVolume" ? "active" : ""}" data-metric="totalVolume" type="button">Total Volume (kg)</button>
        </div>
      </div>

      <div class="card">
        <strong style="font-size:16px">${metric === "maxWeight" ? "Max Weight Progression" : "Session Volume Progression"}</strong>
        ${activeEx ? `<div style="font-size:12px;color:var(--text-secondary);margin-top:2px">${escapeHtml(activeEx)}</div>` : ""}
        ${chartHtml}
      </div>

      ${tableHtml}
    `;
  }

  function bindProgressListeners(main) {
    document.getElementById("sel-progress-ex")?.addEventListener("change", (e) => {
      state.historyProgressExercise = e.target.value;
      render();
    });
    main.querySelectorAll(".btn-metric").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.historyProgressMetric = btn.dataset.metric;
        render();
      });
    });

    const canvas = document.getElementById("progress-canvas");
    if (!canvas || !state.historyProgressExercise) return;
    const points = buildProgressPoints(state.historyProgressExercise);
    if (!points.length) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(200, Math.floor(rect.width * dpr));
    canvas.height = Math.floor(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    const padY = 8;
    const drawH = h - padY * 2;
    const metric = state.historyProgressMetric;
    const vals = points.map((p) => (metric === "maxWeight" ? p.maxWeightKg : p.totalVolume));
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const pad = Math.max((rawMax - rawMin) * 0.15, rawMax === 0 ? 10 : rawMax * 0.1);
    const yMin = Math.max(0, rawMin - pad);
    const yMax = rawMax + pad;
    const range = Math.max(yMax - yMin, 1);

    ctx.strokeStyle = "#262B35";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padY + (drawH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const coords = vals.map((v, idx) => {
      const x = vals.length === 1 ? w / 2 : 6 + ((w - 12) * idx) / (vals.length - 1);
      const norm = Math.min(1, Math.max(0, (v - yMin) / range));
      const y = padY + drawH - norm * drawH;
      return { x, y };
    });

    if (coords.length > 1) {
      ctx.strokeStyle = "#3B82F6";
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(coords[0].x, coords[0].y);
      for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i].x, coords[i].y);
      ctx.stroke();
    }

    coords.forEach((pt, idx) => {
      const isPr = points[idx].isWeightPr && metric === "maxWeight";
      ctx.fillStyle = "#16191F";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isPr ? "#10B981" : "#3B82F6";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // --- Modals / Bottom Sheets ---
  function closeModal() {
    document.getElementById("modal-root").innerHTML = "";
  }

  function openDaySwapModal(dateIso, activeDay, isOverridden) {
    const natural = dayOfWeekFromIso(dateIso);
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal-sheet">
          <div class="card-title-row">
            <strong style="font-size:16px">Train Another Day</strong>
            <button id="modal-close" class="link-btn" type="button">Close</button>
          </div>
          <div class="picker-list">
            ${isOverridden ? `
              <button class="picker-item" data-swap="" type="button">
                <span style="color:var(--accent-blue);font-weight:600">Reset to ${DAY_FULL[natural]}</span>
              </button>
            ` : ""}
            ${WEEKDAYS.map((d) => {
              const s = db.schedules[d];
              const isSel = d === activeDay;
              const suffix = d === natural ? " (Default)" : "";
              return `
                <button class="picker-item" data-swap="${d}" type="button">
                  <span style="color:${isSel ? "var(--accent-blue)" : "var(--text-primary)"};font-weight:${isSel ? "600" : "400"}">
                    ${DAY_SHORT[d]}${suffix} \u2014 ${escapeHtml(s.workoutTitle)}
                  </span>
                </button>
              `;
            }).join("")}
          </div>
        </div>
      </div>
    `;
    document.getElementById("modal-bg").addEventListener("click", (e) => { if (e.target.id === "modal-bg") closeModal(); });
    document.getElementById("modal-close").addEventListener("click", closeModal);
    root.querySelectorAll("[data-swap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeModal();
        setSwappedDay(dateIso, btn.dataset.swap || null);
      });
    });
  }

  function openExercisePickerModal(dateIso, alreadyListed) {
    const catalog = getExerciseCatalog();
    const alreadySet = new Set(alreadyListed.map((x) => x.toLowerCase()));
    const root = document.getElementById("modal-root");

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal-sheet">
          <div class="card-title-row">
            <strong style="font-size:16px">Add Exercise to Workout</strong>
            <button id="modal-close" class="link-btn" type="button">Close</button>
          </div>
          <input id="picker-search" class="field" type="text" placeholder="Search exercises or type custom name" />
          <div id="picker-items" class="picker-list"></div>
        </div>
      </div>
    `;

    const addPicked = (name) => {
      const clean = name.trim();
      if (!clean) return;
      if (!state.extraExercisesByDate[dateIso]) state.extraExercisesByDate[dateIso] = [];
      if (!state.extraExercisesByDate[dateIso].some((x) => x.toLowerCase() === clean.toLowerCase())) {
        state.extraExercisesByDate[dateIso].push(clean);
      }
      clearRestMark(dateIso);
      closeModal();
      render();
    };

    const drawList = (q) => {
      const trimmed = q.trim();
      const filtered = trimmed ? catalog.filter((n) => n.toLowerCase().includes(trimmed.toLowerCase())) : catalog;
      const exact = catalog.some((n) => n.toLowerCase() === trimmed.toLowerCase());
      const box = document.getElementById("picker-items");
      box.innerHTML = `
        ${trimmed && !exact ? `
          <button class="picker-item" data-pick="${escapeHtml(trimmed)}" type="button">
            <span style="color:var(--accent-blue);font-weight:600">+ Add "${escapeHtml(trimmed)}"</span>
          </button>
        ` : ""}
        ${filtered.map((n) => {
          const added = alreadySet.has(n.toLowerCase());
          return `
            <button class="picker-item" data-pick="${escapeHtml(n)}" type="button">
              <span style="color:${added ? "var(--text-secondary)" : "var(--text-primary)"}">${escapeHtml(n)}</span>
              <span style="font-size:12px;color:${added ? "var(--text-secondary)" : "var(--accent-blue)"}">${added ? "Added" : "Add"}</span>
            </button>
          `;
        }).join("")}
      `;
      box.querySelectorAll("[data-pick]").forEach((btn) => {
        btn.addEventListener("click", () => addPicked(btn.dataset.pick));
      });
    };

    drawList("");
    document.getElementById("picker-search").addEventListener("input", (e) => drawList(e.target.value));
    document.getElementById("modal-bg").addEventListener("click", (e) => { if (e.target.id === "modal-bg") closeModal(); });
    document.getElementById("modal-close").addEventListener("click", closeModal);
  }

  function openRestReasonModal(dateIso, initialReason) {
    const root = document.getElementById("modal-root");
    let reason = initialReason || "";
    root.innerHTML = `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal-dialog">
          <strong style="font-size:16px">Mark Rest Day</strong>
          <div class="tnum" style="font-size:12px;color:var(--text-secondary)">
            For ${formatHeaderDate(dateIso)} (does not alter your permanent weekly split)
          </div>
          <div class="preset-grid">
            ${QUICK_REST_REASONS.map((p) => `
              <button class="preset-chip ${reason.trim().toLowerCase() === p.toLowerCase() ? "selected" : ""}" data-preset="${escapeHtml(p)}" type="button">${escapeHtml(p)}</button>
            `).join("")}
          </div>
          <input id="inp-rest-reason" class="field" type="text" placeholder="Reason (e.g., Family emergency)" value="${escapeHtml(reason)}" />
          <div class="action-row" style="justify-content:flex-end;margin-top:4px">
            <button id="modal-cancel" class="btn-outline" type="button">Cancel</button>
            <button id="modal-save" class="btn-primary-contrast" type="button">Save Rest Day</button>
          </div>
        </div>
      </div>
    `;
    const inp = document.getElementById("inp-rest-reason");
    root.querySelectorAll(".preset-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        inp.value = chip.dataset.preset;
        root.querySelectorAll(".preset-chip").forEach((c) => c.classList.remove("selected"));
        chip.classList.add("selected");
      });
    });
    document.getElementById("modal-bg").addEventListener("click", (e) => { if (e.target.id === "modal-bg") closeModal(); });
    document.getElementById("modal-cancel").addEventListener("click", closeModal);
    document.getElementById("modal-save").addEventListener("click", () => {
      const val = inp.value;
      closeModal();
      markRestDay(dateIso, val);
    });
  }

  function openEditSetModal(logId) {
    const log = db.workoutLogs.find((l) => l.id === logId);
    if (!log) return;
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal-dialog">
          <strong class="tnum" style="font-size:16px">Edit Set ${log.setNumber}</strong>
          <div style="font-size:12px;color:var(--text-secondary)">${escapeHtml(log.exerciseName)}</div>
          <div class="action-row" style="margin-top:0">
            <input id="edit-w" class="field tnum" type="text" inputmode="decimal" value="${formatWeight(log.weightKg)}" placeholder="Weight (kg)" />
            <input id="edit-r" class="field tnum" type="text" inputmode="numeric" value="${log.reps}" placeholder="Reps" />
          </div>
          <div class="action-row" style="justify-content:flex-end;margin-top:4px">
            <button id="modal-cancel" class="btn-outline" type="button">Cancel</button>
            <button id="modal-save" class="btn-primary-contrast" type="button">Save</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById("modal-bg").addEventListener("click", (e) => { if (e.target.id === "modal-bg") closeModal(); });
    document.getElementById("modal-cancel").addEventListener("click", closeModal);
    document.getElementById("modal-save").addEventListener("click", () => {
      const w = Number(document.getElementById("edit-w").value);
      const r = Number(document.getElementById("edit-r").value);
      if (!isNaN(w) && w >= 0 && Number.isInteger(r) && r > 0) {
        closeModal();
        updateSet(logId, w, r);
      }
    });
  }

  function openRoutineExerciseModal(existing) {
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal-dialog">
          <strong style="font-size:16px">${existing ? "Edit Exercise" : `Add Exercise to ${DAY_SHORT[state.routineSelectedDay]}`}</strong>
          <input id="rt-name" class="field" type="text" placeholder="Exercise Name" value="${escapeHtml(existing?.exerciseName || "")}" />
          <input id="rt-sets" class="field tnum" type="text" inputmode="numeric" placeholder="Target Sets (1-20)" value="${existing?.targetSets || 3}" />
          <div class="action-row" style="justify-content:flex-end;margin-top:4px">
            <button id="modal-cancel" class="btn-outline" type="button">Cancel</button>
            <button id="modal-save" class="btn-primary-contrast" type="button">${existing ? "Save" : "Add"}</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById("modal-bg").addEventListener("click", (e) => { if (e.target.id === "modal-bg") closeModal(); });
    document.getElementById("modal-cancel").addEventListener("click", closeModal);
    document.getElementById("modal-save").addEventListener("click", () => {
      const name = document.getElementById("rt-name").value.trim();
      const sets = Math.min(20, Math.max(1, parseInt(document.getElementById("rt-sets").value, 10) || 3));
      if (!name) return;
      if (existing) {
        existing.exerciseName = name;
        existing.targetSets = sets;
      } else {
        const day = state.routineSelectedDay;
        const maxIdx = db.routineExercises
          .filter((e) => e.dayOfWeek === day)
          .reduce((m, e) => Math.max(m, e.orderIndex), -1);
        db.routineExercises.push({
          id: uid(),
          dayOfWeek: day,
          exerciseName: name,
          targetSets: sets,
          orderIndex: maxIdx + 1
        });
      }
      saveDb(db);
      closeModal();
      render();
    });
  }

  function exportBackupJson() {
    const payload = {
      app: "Fitness Tracker",
      version: 1,
      exportedAt: new Date().toISOString(),
      data: db
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fitness-tracker-backup-${todayIso()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    backupMeta.lastBackupDate = todayIso();
    backupMeta.snoozedUntilDate = null;
    saveBackupMeta(backupMeta);
    state.backupStatus = { ok: true, text: `Exported ${db.workoutLogs.length} logged sets to Downloads.` };
    render();
  }

  // --- Boot & Midnight Refresh ---
  function refreshSystemDate() {
    const latest = todayIso();
    if (latest !== state.systemToday) {
      const prev = state.systemToday;
      state.systemToday = latest;
      if (state.selectedDate === prev || state.selectedDate > latest) {
        state.selectedDate = latest;
      }
      render();
    }
  }

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      render();
    });
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshSystemDate();
  });
  window.addEventListener("focus", refreshSystemDate);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  if (!hadLocalStorageAtBoot) {
    idbGet(STORAGE_KEY).then((storedDb) => {
      if (storedDb && storedDb.schedules && Array.isArray(storedDb.workoutLogs)) {
        db = storedDb;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); } catch (_) {}
        render();
      }
    });
    idbGet(BACKUP_META_KEY).then((storedMeta) => {
      if (storedMeta && storedMeta.lastBackupDate) {
        backupMeta = storedMeta;
        render();
      }
    });
  }

  render();
})();
