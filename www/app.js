/* ============================================================
   Jatahku — app.js (logika aplikasi, vanilla JS tanpa dependensi)
   ============================================================ */
(function () {
  'use strict';

  // ---------- Konstanta & util ----------
  const STORE_KEY = 'jatahku.v1';
  const DEFAULTS = {
    onboarded: false,
    targetMode: 'amount',
    targetAmount: 0,
    startDate: null,
    totalIn: 0,
    totalOut: 0,
    tx: [],
    theme: 'system',
    celebrated: false,
    reminder: { enabled: false, time: '20:00' }
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const nf = new Intl.NumberFormat('id-ID');
  const fmtNum = (n) => nf.format(Math.round(Number(n) || 0));
  const rp = (n) => 'Rp ' + fmtNum(n);
  const rpSigned = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + 'Rp ' + fmtNum(Math.abs(n));
  const onlyDigits = (s) => String(s == null ? '' : s).replace(/\D+/g, '');
  const groupDigits = (s) => onlyDigits(s).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const numFromInput = (s) => parseInt(onlyDigits(s) || '0', 10) || 0;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Tanggal lokal format YYYY-MM-DD
  function ymd(d = new Date()) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function utcOf(s) {
    const p = String(s).split('-').map(Number);
    return Date.UTC(p[0], p[1] - 1, p[2]);
  }
  function addDays(s, n) {
    const d = new Date(utcOf(s) + n * 86400000);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  function diffDays(a, b) {
    return Math.round((utcOf(b) - utcOf(a)) / 86400000);
  }
  function dateObj(s) {
    const p = String(s).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }

  const fmtFullDate = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const fmtShortDate = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const fmtShortNoYear = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtTime = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });

  // ---------- Jembatan native (Capacitor) ----------
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  function nativePlugin(name) {
    try {
      if (!isNative) return null;
      const cap = window.Capacitor;
      if (!cap) return null;
      // Proxy terdaftar (plugins.js) dipakai dulu; kalau belum ada,
      // daftarkan langsung — penting untuk Android 13+ izin notifikasi.
      if (cap.Plugins && cap.Plugins[name]) return cap.Plugins[name];
      if (typeof cap.registerPlugin === 'function') return cap.registerPlugin(name);
    } catch (e) { /* abaikan */ }
    return null;
  }
  function haptic() {
    if (isNative) {
      try {
        const H = nativePlugin('Haptics');
        if (H && H.impact) { H.impact({ style: 'LIGHT' }).catch(() => {}); return; }
      } catch (e) { /* abaikan */ }
    }
    if (navigator.vibrate) { try { navigator.vibrate(9); } catch (e) { /* abaikan */ } }
  }

  // ---------- State ----------
  let S = load();
  let currentTab = 'home';
  let today = ymd();
  let historyDirty = true;

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return Object.assign({}, DEFAULTS, { tx: [] });
      const p = JSON.parse(raw) || {};
      const out = Object.assign({}, DEFAULTS, p);
      out.tx = Array.isArray(p.tx) ? p.tx.filter((t) => t && typeof t.amount === 'number' && typeof t.date === 'string') : [];
      const rem = p.reminder && typeof p.reminder === 'object' ? p.reminder : {};
      out.reminder = {
        enabled: !!rem.enabled,
        time: /^([01]\d|2[0-3]):[0-5]\d$/.test(rem.time || '') ? rem.time : '20:00'
      };
      return out;
    } catch (e) {
      return Object.assign({}, DEFAULTS, { tx: [] });
    }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* penyimpanan penuh? abaikan */ }
  }

  // ---------- Saldo ----------
  // Model: saldo total yang diisi sendiri. Tidak ada penambahan otomatis
  // per hari — saldo hanya berkurang saat pengeluaran dicatat.
  function saldoNow() {
    return Math.max(0, S.totalIn - S.totalOut);
  }

  function compute() {
    const t = today;
    const balance = saldoNow();
    const spentToday = S.tx.reduce((a, x) => a + (x.date === t ? x.amount : 0), 0);
    const dayIndex = S.startDate ? Math.max(1, diffDays(S.startDate, t) + 1) : 1;

    const target = S.targetMode === 'amount' ? Math.max(0, S.targetAmount) : 0;
    const reached = target > 0 && balance >= target;
    const remain = Math.max(0, target - balance);
    const pct = target > 0 ? Math.min(100, (balance / target) * 100) : 0;

    return {
      today: t, balance, spentToday, dayIndex,
      target, reached, remain, pct
    };
  }

  // ---------- Tema ----------
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function effectiveTheme() {
    if (S.theme === 'dark') return 'dark';
    if (S.theme === 'light') return 'light';
    return mq && mq.matches ? 'dark' : 'light';
  }
  let lastNativeBarStyle = '';
  function applyTheme() {
    const t = effectiveTheme();
    const root = document.documentElement;
    if (root.dataset.theme !== t) root.dataset.theme = t;
    const meta = document.querySelector('meta[name="theme-color"]');
    const color = t === 'dark' ? '#0a110f' : '#f1f5f2';
    if (meta && meta.getAttribute('content') !== color) meta.setAttribute('content', color);
    $$('.seg-btn').forEach((b) => {
      const on = b.dataset.theme === S.theme;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    if (isNative) {
      const style = t === 'dark' ? 'DARK' : 'LIGHT';
      if (lastNativeBarStyle !== style) {
        lastNativeBarStyle = style;
        // Ditunda 1 frame supaya ganti tema tidak tertahan di frame pertama
        requestAnimationFrame(() => {
          try {
            const SB = nativePlugin('SystemBars') || nativePlugin('StatusBar');
            if (SB && SB.setStyle) {
              const p = SB.setStyle({ style: style });
              if (p && p.catch) p.catch(() => {});
            }
          } catch (e) { /* abaikan */ }
        });
      }
    }
  }
  if (mq) {
    const onMq = () => { if (S.theme === 'system') applyTheme(); };
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  }

  // ---------- Animasi angka ----------
  function animateAmount(el, value, dur) {
    const target = Math.max(0, Math.round(value));
    const from = typeof el._val === 'number' ? el._val : 0;
    if (el._raf) { cancelAnimationFrame(el._raf); el._raf = null; }
    if (from === target) {
      if (el.textContent !== fmtNum(target)) el.textContent = fmtNum(target);
      el._val = target;
      return;
    }
    if (!dur) dur = 420;
    const t0 = performance.now();
    const ease = (x) => 1 - Math.pow(1 - x, 3);
    let shown = from;
    el.textContent = fmtNum(from);
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const v = p < 1 ? Math.round(from + (target - from) * ease(p)) : target;
      // Tulis DOM hanya saat angka berubah (hemat layout di HP)
      if (v !== shown) { el.textContent = fmtNum(v); shown = v; }
      if (p < 1) {
        el._raf = requestAnimationFrame(step);
      } else {
        el._val = target;
        el._raf = null;
      }
    };
    el._raf = requestAnimationFrame(step);
  }

  // ---------- Render: Beranda ----------
  function renderHome() {
    const c = compute();
    const hero = $('#hero');
    animateAmount($('#heroBalance'), c.balance);

    const chip = $('#heroDay');
    if (c.reached) {
      chip.textContent = '🎉 Target tercapai';
      chip.classList.add('win');
      hero.classList.add('win');
    } else {
      chip.textContent = 'Hari ke-' + c.dayIndex;
      chip.classList.remove('win');
      hero.classList.remove('win');
    }
    $('#heroSub').textContent = c.reached
      ? 'Saldo sudah mencapai target kamu'
      : (c.spentToday > 0
        ? 'Terpakai hari ini ' + rp(c.spentToday)
        : 'Saldo hanya berkurang saat dipakai — tidak nambah otomatis');

    const targetBox = $('#heroTarget');
    const unlimBox = $('#heroUnlimited');
    if (S.targetMode === 'amount' && c.target > 0) {
      targetBox.hidden = false;
      unlimBox.hidden = true;
      $('#heroTargetLabel').textContent = 'Target ' + rp(c.target);
      $('#heroTargetPct').textContent = pctLabel(c.pct);
      const bar = $('#heroBar');
      bar.style.transform = 'scaleX(' + (c.pct / 100).toFixed(4) + ')';
      if (c.reached) {
        $('#heroTargetFoot').textContent = 'Target tercapai! Saldo ' + rp(c.balance) + ' siap dipakai.';
      } else {
        $('#heroTargetFoot').textContent = 'Kurang ' + rp(c.remain) + ' dari target';
      }
    } else {
      targetBox.hidden = true;
      unlimBox.hidden = false;
      const sp = $('span', unlimBox);
      if (sp) sp.textContent = 'Tanpa batas — ' + rp(c.balance) + ' siap dipakai';
    }

    // Kartu hari ini
    $('#todayDate').textContent = fmtFullDate.format(new Date());
    const st = $('#todayStatus');
    if (c.spentToday > 0) {
      st.textContent = 'Dipakai ' + rp(c.spentToday);
      st.classList.add('used');
    } else {
      st.textContent = 'Belum dipakai';
      st.classList.remove('used');
    }
    $('#bdDaily').textContent = rp(S.totalIn);
    $('#bdSaved').textContent = rp(S.totalOut);
    const spentEl = $('#bdSpent');
    spentEl.textContent = rpSigned(-c.spentToday);
    spentEl.classList.toggle('on', c.spentToday > 0);

    const btn = $('#btnSpend');
    if (c.balance <= 0) {
      btn.disabled = true;
      $('#btnSpendLabel').textContent = 'Saldo kosong — isi saldo dulu';
    } else {
      btn.disabled = false;
      $('#btnSpendLabel').textContent = 'Pakai Uang';
    }

    // Statistik
    $('#statIn').textContent = rp(S.totalIn);
    $('#statOut').textContent = rp(S.totalOut);
    $('#statHemat').textContent = fmtNum(S.tx.length);

    // Riwayat terakhir
    const recent = $('#recentList');
    if (!S.tx.length) {
      recent.innerHTML = emptyStateHTML('Belum ada pengeluaran', 'Tekan "Pakai Uang Hari Ini" saat kamu memakai uangnya.');
    } else {
      recent.innerHTML = S.tx.slice(0, 3).map((t) => txRowHTML(t, false)).join('');
    }
  }

  function emptyStateHTML(title, sub) {
    return '<div class="list-empty"><div class="empty-ic"><svg class="ic"><use href="#i-empty"/></svg></div>' +
      '<div class="empty-title">' + esc(title) + '</div>' +
      '<div class="empty-sub">' + esc(sub) + '</div></div>';
  }

  function txRowHTML(tx, deletable) {
    const d = dateObj(tx.date);
    const isToday = tx.date === today;
    const isYest = tx.date === addDays(today, -1);
    const label = isToday ? 'Hari ini' : isYest ? 'Kemarin' : fmtShortNoYear.format(d);
    return '<div class="tx">' +
      '<span class="tx-ic"><svg class="ic"><use href="#i-wallet"/></svg></span>' +
      '<div class="tx-main"><div class="tx-title">Pakai uang</div>' +
      '<div class="tx-sub">' + esc(label) + ' · ' + esc(fmtTime.format(new Date(tx.ts))) + '</div></div>' +
      '<div class="tx-amt">−' + esc(rp(tx.amount)) + '</div>' +
      (deletable ? '<button class="tx-del" data-del="' + esc(tx.id) + '" aria-label="Hapus catatan"><svg class="ic"><use href="#i-trash"/></svg></button>' : '') +
      '</div>';
  }

  // ---------- Render: Riwayat ----------
  function renderHistory() {
    historyDirty = false;
    const wrap = $('#historyList');
    const total = S.tx.reduce((a, x) => a + x.amount, 0);
    $('#historySummary').textContent = S.tx.length
      ? S.tx.length + ' transaksi · total ' + rp(total)
      : 'Belum ada pengeluaran';

    if (!S.tx.length) {
      wrap.innerHTML = '<div class="list-card">' + emptyStateHTML('Belum ada riwayat', 'Setiap kamu memakai uang, catatannya akan muncul di sini.') + '</div>';
      return;
    }
    const groups = new Map();
    for (const t of S.tx) {
      if (!groups.has(t.date)) groups.set(t.date, []);
      groups.get(t.date).push(t);
    }
    const yest = addDays(today, -1);
    const html = Array.from(groups.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
      .map(([date, items]) => {
        const label = date === today ? 'Hari ini' : date === yest ? 'Kemarin' : fmtShortDate.format(dateObj(date));
        const sum = items.reduce((a, x) => a + x.amount, 0);
        return '<div class="hist-group">' +
          '<div class="hist-head"><span class="hist-date">' + esc(label) + '</span><span class="hist-total">' + esc(rp(sum)) + '</span></div>' +
          '<div class="list-card">' + items.map((t) => txRowHTML(t, true)).join('') + '</div>' +
          '</div>';
      }).join('');
    wrap.innerHTML = html;
  }

  // ---------- Render: Pengaturan ----------
  function pctLabel(pct) {
    if (pct >= 99.95) return '100%';
    if (pct > 0 && pct < 1) return '<1%';
    return Math.round(pct) + '%';
  }

  function renderSettings() {
    const c = compute();
    $('#setDailyVal').textContent = rp(c.balance);
    $('#setDailySub').textContent = 'Ketuk untuk mengubah saldo';
    $('#setTargetVal').textContent = S.targetMode === 'amount' ? rp(S.targetAmount) : 'Tak terbatas';
    if (S.targetMode === 'amount') {
      $('#setTargetSub').textContent = c.reached
        ? 'Target tercapai 🎉'
        : 'Kurang ' + rp(c.remain) + ' (' + pctLabel(c.pct) + ')';
    } else {
      $('#setTargetSub').textContent = 'Tanpa batas waktu';
    }
    const rem = S.reminder || { enabled: false, time: '20:00' };
    $('#setReminderVal').textContent = rem.enabled ? rem.time : 'Nonaktif';
    $('#setReminderSub').textContent = rem.enabled ? 'Tiap hari pukul ' + rem.time : 'Ketuk untuk mengatur jam pengingat';
    $$('.seg-btn').forEach((b) => {
      const on = b.dataset.theme === S.theme;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function renderAll() {
    today = ymd();
    renderHome();
    renderSettings();
    if (currentTab === 'history') {
      renderHistory();
    } else {
      historyDirty = true;
    }
  }

  // ---------- Navigasi tab ----------
  const SUBTITLES = { home: 'Saldo uang & tabungan', history: 'Catatan pemakaianmu', settings: 'Pengaturan aplikasi' };
  function switchTab(name) {
    if (!name || name === currentTab) return;
    currentTab = name;
    if (name === 'history' && historyDirty) renderHistory();
    $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === name));
    $$('.tab').forEach((b, i) => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) $('#tabInd').style.transform = 'translateX(' + (i * 100) + '%)';
    });
    $('#topSub').textContent = SUBTITLES[name] || '';
    window.scrollTo(0, 0);
  }

  // ---------- Toast ----------
  let toastTimer = null;
  function showToast(msg, opts) {
    opts = opts || {};
    const root = $('#toastRoot');
    root.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'toast';
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);
    if (opts.action) {
      const b = document.createElement('button');
      b.className = 'toast-btn';
      b.textContent = opts.action;
      b.addEventListener('click', () => {
        hideToast();
        if (typeof opts.onAction === 'function') opts.onAction();
      });
      el.appendChild(b);
    }
    root.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, opts.ms || 3200);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    const el = $('.toast', $('#toastRoot'));
    if (!el) return;
    el.classList.remove('show');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 340);
  }

  // ---------- Sheet & modal ----------
  function lockBody(on) {
    const locked = on || $('#sheetRoot').classList.contains('open') || $('#modalRoot').classList.contains('open');
    document.body.classList.toggle('lock', !!locked);
  }
  function openSheet(html) {
    $('#sheetBody').innerHTML = html;
    const root = $('#sheetRoot');
    root.classList.add('open');
    root.setAttribute('aria-hidden', 'false');
    lockBody(true);
  }
  function closeSheet() {
    const root = $('#sheetRoot');
    if (!root.classList.contains('open')) return;
    root.classList.remove('open');
    root.setAttribute('aria-hidden', 'true');
    lockBody(false);
    setTimeout(() => { if (!root.classList.contains('open')) $('#sheetBody').innerHTML = ''; }, 380);
  }
  function openModal() {
    const r = $('#modalRoot');
    r.classList.add('open');
    r.setAttribute('aria-hidden', 'false');
    lockBody(true);
  }
  function closeModal() {
    const r = $('#modalRoot');
    if (!r.classList.contains('open')) return;
    r.classList.remove('open');
    r.setAttribute('aria-hidden', 'true');
    lockBody(false);
    setTimeout(() => { if (!r.classList.contains('open')) $('#modal').innerHTML = ''; }, 320);
  }

  // ---------- Input rupiah ----------
  function bindMoneyInput(input, onChange) {
    const apply = () => {
      const grouped = groupDigits(input.value);
      if (input.value !== grouped) input.value = grouped;
      if (onChange) onChange(numFromInput(grouped));
    };
    input.addEventListener('input', apply);
    input.addEventListener('focus', () => {
      setTimeout(() => { try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* abaikan */ } }, 0);
    });
    apply();
  }
  const shortRp = (n) => (n >= 1000000 ? (n / 1000000).toString().replace('.', ',') + ' jt' : (n / 1000) + ' rb');

  function pulseEl(el) {
    if (!el) return;
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
    setTimeout(() => el.classList.remove('pulse'), 700);
  }

  // ---------- Estimasi target ----------
  function estimateFor(mode, target, current) {
    const bal = Math.max(0, current || 0);
    if (mode === 'unlimited') {
      return {
        cls: 'estimate',
        html: '<svg class="ic"><use href="#i-infinity"/></svg><div>Tanpa batas: setiap pengeluaran tercatat, sisanya tetap jadi tabunganmu.</div>'
      };
    }
    if (!target || target < 1) {
      return {
        cls: 'estimate warn',
        html: '<svg class="ic"><use href="#i-info"/></svg><div>Isi nominal target dulu ya. Contoh: <b>Rp 1.000.000</b> untuk dana darurat.</div>'
      };
    }
    const remain = Math.max(0, target - bal);
    if (remain <= 0) {
      return {
        cls: 'estimate',
        html: '<svg class="ic"><use href="#i-sparkle"/></svg><div><b>Target sudah tercapai!</b> Saldo ' + rp(bal) + ' sudah mencapai target ' + rp(target) + '.</div>'
      };
    }
    return {
      cls: 'estimate',
      html: '<svg class="ic"><use href="#i-target"/></svg><div>Sekarang saldo <b>' + rp(bal) + '</b>, kurang <b>' + rp(remain) + '</b> lagi dari target <b>' + rp(target) + '</b>.</div>'
    };
  }

  // ---------- Onboarding ----------
  const OB = { step: 1, saldo: 0, mode: 'amount', target: 0 };
  const LOGO_SVG = '<svg viewBox="0 0 48 48"><defs><linearGradient id="lgOb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#19c78e"/><stop offset="1" stop-color="#0b8f7d"/></linearGradient></defs><rect width="48" height="48" rx="14" fill="url(#lgOb)"/><path d="M13 18.5a3.5 3.5 0 0 1 3.5-3.5h13a3.5 3.5 0 0 1 3.5 3.5v.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/><path d="M13 18.5A3.5 3.5 0 0 1 16.5 15h14a3.5 3.5 0 0 1 3.5 3.5v10A3.5 3.5 0 0 1 30.5 32h-14A3.5 3.5 0 0 1 13 28.5z" fill="none" stroke="#fff" stroke-width="3.2"/><circle cx="30.5" cy="23.5" r="2.2" fill="#fff"/></svg>';

  function showOnboarding() {
    $('#app').hidden = true;
    const ob = $('#onboarding');
    ob.hidden = false;
    ob.classList.remove('hide');
    OB.step = 1; OB.saldo = 0; OB.mode = 'amount'; OB.target = 0;
    renderObStep(0);
  }

  function renderObStep(dir) {
    $$('#obDots i').forEach((d, i) => d.classList.toggle('on', i === OB.step - 1));
    $('#obBack').hidden = OB.step === 1;
    const host = $('#obStep');
    host.innerHTML = OB.step === 1 ? stepDailyHTML() : stepTargetHTML();
    host.style.animation = 'none';
    void host.offsetWidth;
    host.classList.toggle('back', dir < 0);
    host.style.animation = '';
    bindStepEvents();
  }

  function stepDailyHTML() {
    const d = OB.saldo;
    return '<div class="ob-logo">' + LOGO_SVG + '</div>' +
      '<h1 class="ob-title">Berapa saldo uangmu sekarang?</h1>' +
      '<p class="ob-desc">Tulis jumlah uang yang kamu punya saat ini. Saldo hanya berkurang saat kamu mencatat pengeluaran — tidak pernah nambah sendiri.</p>' +
      '<div class="ob-body"><div class="ob-card">' +
      '<label class="field-label" for="obDaily">Saldo uangku</label>' +
      '<div class="money-box on-surface" id="obDailyBox"><span class="cur">Rp</span>' +
      '<input id="obDaily" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="' + (d ? fmtNum(d) : '') + '" aria-label="Saldo uangku"></div>' +
      '<div class="chips" id="obDailyChips">' +
      [10000, 50000, 100000, 500000].map((v) => '<button class="chip' + (d === v ? ' active' : '') + '" data-v="' + v + '">' + shortRp(v) + '</button>').join('') +
      '</div></div>' +
      '<div class="estimate"><svg class="ic"><use href="#i-sparkle"/></svg><div id="obDailyHint">Contoh: isi 40.000 → catat jajan 5.000 → saldo langsung jadi 35.000, besok tetap 35.000.</div></div>' +
      '</div>' +
      '<div class="ob-foot"><button class="btn primary" id="obNext"' + (d < 1 ? ' disabled' : '') + '>Lanjut</button></div>';
  }

  function stepTargetHTML() {
    const isAmount = OB.mode === 'amount';
    return '<h1 class="ob-title">Mau dikumpulkan sampai berapa?</h1>' +
      '<p class="ob-desc">Pilih target nominal kalau punya tujuan, atau tak terbatas kalau ingin menabung bebas.</p>' +
      '<div class="ob-body">' +
      '<button class="opt' + (isAmount ? ' sel' : '') + '" id="obOptAmount" role="radio" aria-checked="' + isAmount + '">' +
      '<span class="opt-ic"><svg class="ic"><use href="#i-target"/></svg></span>' +
      '<span class="opt-text"><span class="opt-title">Target nominal</span><span class="opt-sub">Kumpulkan sampai jumlah tertentu</span></span>' +
      '<span class="radio"></span></button>' +
      '<button class="opt' + (!isAmount ? ' sel' : '') + '" id="obOptUnlimited" role="radio" aria-checked="' + (!isAmount) + '">' +
      '<span class="opt-ic"><svg class="ic"><use href="#i-infinity"/></svg></span>' +
      '<span class="opt-text"><span class="opt-title">Tak terbatas</span><span class="opt-sub">Kumpulkan sebanyak mungkin, tanpa batas</span></span>' +
      '<span class="radio"></span></button>' +
      '<div class="opt-body" id="obTargetBody"' + (isAmount ? '' : ' hidden') + '>' +
      '<div class="ob-card" style="margin-top:12px">' +
      '<label class="field-label" for="obTarget">Nominal target</label>' +
      '<div class="money-box on-surface" id="obTargetBox"><span class="cur">Rp</span>' +
      '<input id="obTarget" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="' + (OB.target ? fmtNum(OB.target) : '') + '" aria-label="Nominal target"></div>' +
      '<div class="chips" id="obTargetChips">' +
      [100000, 500000, 1000000, 5000000].map((v) => '<button class="chip' + (OB.target === v ? ' active' : '') + '" data-v="' + v + '">' + shortRp(v) + '</button>').join('') +
      '</div></div></div>' +
      '<div class="estimate" id="obEstimate"></div>' +
      '</div>' +
      '<div class="ob-foot"><button class="btn primary" id="obFinish">Mulai</button></div>';
  }

  function bindStepEvents() {
    if (OB.step === 1) {
      const input = $('#obDaily');
      const next = $('#obNext');
      const hint = $('#obDailyHint');
      const refresh = () => {
        const v = OB.saldo;
        next.disabled = v < 1;
        $$('#obDailyChips .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.v) === v));
        hint.textContent = v > 0
          ? 'Saldo ' + rp(v) + ' tercatat. Setiap pengeluaran akan langsung mengurangi saldo ini.'
          : 'Contoh: isi 40.000 → catat jajan 5.000 → saldo langsung jadi 35.000, besok tetap 35.000.';
      };
      bindMoneyInput(input, (v) => { OB.saldo = v; refresh(); });
      $$('#obDailyChips .chip').forEach((c) => c.addEventListener('click', () => {
        OB.saldo = Number(c.dataset.v);
        input.value = groupDigits(OB.saldo);
        refresh(); haptic();
      }));
      next.addEventListener('click', () => {
        if (OB.saldo < 1) return;
        OB.step = 2;
        haptic();
        renderObStep(1);
      });
      refresh();
    } else {
      const amountBody = $('#obTargetBody');
      const optAmount = $('#obOptAmount');
      const optUnlim = $('#obOptUnlimited');
      const finish = $('#obFinish');
      const input = $('#obTarget');
      const estimateEl = $('#obEstimate');
      const refresh = () => {
        const isAmount = OB.mode === 'amount';
        optAmount.classList.toggle('sel', isAmount);
        optUnlim.classList.toggle('sel', !isAmount);
        optAmount.setAttribute('aria-checked', isAmount ? 'true' : 'false');
        optUnlim.setAttribute('aria-checked', isAmount ? 'false' : 'true');
        amountBody.hidden = !isAmount;
        const est = estimateFor(OB.mode, OB.target, OB.saldo);
        estimateEl.className = est.cls;
        estimateEl.innerHTML = est.html;
        finish.disabled = isAmount && OB.target < 100;
        if (isAmount) $$('#obTargetChips .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.v) === OB.target));
      };
      optAmount.addEventListener('click', () => { OB.mode = 'amount'; refresh(); haptic(); });
      optUnlim.addEventListener('click', () => { OB.mode = 'unlimited'; refresh(); haptic(); });
      bindMoneyInput(input, (v) => { OB.target = v; refresh(); });
      $$('#obTargetChips .chip').forEach((c) => c.addEventListener('click', () => {
        OB.target = Number(c.dataset.v);
        input.value = groupDigits(OB.target);
        refresh(); haptic();
      }));
      finish.addEventListener('click', finishOnboarding);
      refresh();
    }
  }

  function finishOnboarding() {
    if (OB.saldo < 1) { OB.step = 1; renderObStep(-1); return; }
    if (OB.mode === 'amount' && OB.target < 100) { showToast('Isi nominal target dulu ya'); return; }
    const t = ymd();
    const theme = S.theme || 'system';
    const rem = S.reminder || { enabled: false, time: '20:00' };
    S = Object.assign({}, DEFAULTS, {
      onboarded: true,
      targetMode: OB.mode,
      targetAmount: OB.mode === 'amount' ? OB.target : 0,
      startDate: t,
      totalIn: OB.saldo,
      totalOut: 0,
      tx: [],
      theme: theme,
      celebrated: false,
      reminder: rem
    });
    save();
    today = t;
    haptic();
    $('#app').hidden = false;
    renderAll();
    applyTheme();
    const ob = $('#onboarding');
    ob.classList.add('hide');
    setTimeout(() => { ob.hidden = true; ob.classList.remove('hide'); }, 380);
    showToast('Saldo ' + rp(OB.saldo) + ' tercatat!');
    setTimeout(checkCelebrate, 1100);
  }

  // ---------- Pakai uang ----------
  function openSpendSheet() {
    const c = compute();
    if (c.balance <= 0) { showToast('Saldo kamu sedang kosong. Ubah saldo kalau ada uang masuk.'); return; }
    const all = c.balance;
    openSheet(
      '<h3 class="sheet-title">Pakai uang</h3>' +
      '<p class="sheet-sub">Saldo tersedia <b>' + rp(all) + '</b> · Terpakai hari ini <b>' + rp(c.spentToday) + '</b></p>' +
      '<label class="field-label" for="spendInput">Nominal yang dipakai</label>' +
      '<div class="money-box on-surface" id="spendBox"><span class="cur">Rp</span>' +
      '<input id="spendInput" type="text" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="Nominal yang dipakai"></div>' +
      '<div class="chips" id="spendChips">' +
      [5000, 10000, 20000].filter((v) => v < all).map((v) => '<button class="chip" data-v="' + v + '">' + rp(v) + '</button>').join('') +
      '<button class="chip" data-v="' + all + '">Semua saldo · ' + rp(all) + '</button>' +
      '</div>' +
      '<p class="hint" id="spendHint"></p>' +
      '<div class="sheet-actions"><button class="btn primary" id="spendConfirm" disabled>' +
      '<svg class="ic"><use href="#i-check"/></svg><span id="spendConfirmLabel">Pakai uang</span></button></div>'
    );
    const input = $('#spendInput');
    const confirm = $('#spendConfirm');
    const hint = $('#spendHint');
    const box = $('#spendBox');
    const validate = () => {
      const v = numFromInput(input.value);
      const over = v > all;
      hint.textContent = over ? 'Nominal melebihi saldo tersedia (' + rp(all) + ').' : (v <= 0 ? 'Masukkan nominal lebih dari 0.' : '');
      box.classList.toggle('error', over);
      confirm.disabled = v <= 0 || over;
      $('#spendConfirmLabel').textContent = 'Pakai ' + rp(Math.min(v, all));
      $$('#spendChips .chip').forEach((ch) => ch.classList.toggle('active', Number(ch.dataset.v) === v));
    };
    bindMoneyInput(input, validate);
    $$('#spendChips .chip').forEach((ch) => ch.addEventListener('click', () => {
      input.value = groupDigits(ch.dataset.v);
      validate(); haptic();
    }));
    confirm.addEventListener('click', () => {
      const v = numFromInput(input.value);
      if (v <= 0 || v > all) return;
      doSpend(v);
    });
  }

  function doSpend(amount) {
    const bal = saldoNow();
    if (amount <= 0 || amount > bal) { showToast('Nominal melebihi saldo tersedia'); return; }
    const tx = { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: ymd(), ts: Date.now(), amount: amount };
    S.tx.unshift(tx);
    S.totalOut += amount;
    save();
    haptic();
    closeSheet();
    renderAll();
    scheduleReminderSync();
    pulseEl($('#btnSpend'));
    const remaining = saldoNow();
    showToast('Kamu pakai ' + rp(amount) + ' hari ini' + (remaining === 0 ? ' · saldo habis' : ' · sisa ' + rp(remaining)), {
      action: 'Urungkan',
      onAction: () => removeTx(tx.id, true)
    });
  }

  function removeTx(id, silent) {
    const idx = S.tx.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const tx = S.tx.splice(idx, 1)[0];
    S.totalOut = Math.max(0, S.totalOut - tx.amount);
    save();
    renderAll();
    scheduleReminderSync();
    if (!silent) {
      haptic();
      showToast('Catatan ' + rp(tx.amount) + ' dihapus', { action: 'Urungkan', onAction: () => restoreTx(tx) });
    }
  }

  function restoreTx(tx) {
    S.tx.push(tx);
    S.tx.sort((a, b) => b.ts - a.ts);
    S.totalOut += tx.amount;
    save();
    renderAll();
    scheduleReminderSync();
    showToast('Catatan dikembalikan', { ms: 1800 });
  }

  // ---------- Ubah saldo ----------
  function openBalanceSheet() {
    const c = compute();
    openSheet(
      '<h3 class="sheet-title">Ubah saldo</h3>' +
      '<p class="sheet-sub">Saldo sekarang <b>' + rp(c.balance) + '</b> · Riwayat pengeluaran tetap tersimpan.</p>' +
      '<label class="field-label" for="balanceInput">Saldo terkini</label>' +
      '<div class="money-box on-surface"><span class="cur">Rp</span>' +
      '<input id="balanceInput" type="text" inputmode="numeric" autocomplete="off" value="' + fmtNum(c.balance) + '" aria-label="Saldo terkini"></div>' +
      '<div class="chips" id="balanceChips">' +
      [10000, 50000, 100000].map((v) => '<button class="chip" data-v="' + v + '">' + rp(v) + '</button>').join('') +
      '</div>' +
      '<p class="hint" id="balanceHint"></p>' +
      '<div class="sheet-actions"><button class="btn primary" id="balanceSave">Simpan</button></div>'
    );
    const input = $('#balanceInput');
    const saveBtn = $('#balanceSave');
    const hint = $('#balanceHint');
    const validate = () => {
      const v = numFromInput(input.value);
      const ok = v >= 1;
      hint.textContent = ok ? '' : 'Minimal Rp 1.';
      saveBtn.disabled = !ok;
      $$('#balanceChips .chip').forEach((ch) => ch.classList.toggle('active', Number(ch.dataset.v) === v));
    };
    bindMoneyInput(input, validate);
    $$('#balanceChips .chip').forEach((ch) => ch.addEventListener('click', () => {
      input.value = groupDigits(ch.dataset.v);
      validate(); haptic();
    }));
    saveBtn.addEventListener('click', () => {
      const v = numFromInput(input.value);
      if (v < 1) return;
      S.totalIn = v + S.totalOut;
      if (S.totalIn < S.totalOut) S.totalIn = S.totalOut;
      save();
      haptic();
      closeSheet();
      scheduleReminderSync();
      renderAll();
      showToast('Saldo jadi ' + rp(saldoNow()));
      setTimeout(checkCelebrate, 600);
    });
  }

  // ---------- Ubah target ----------
  function openTargetSheet() {
    const st = { mode: S.targetMode === 'amount' ? 'amount' : 'unlimited', amount: S.targetAmount || 0 };
    openSheet(
      '<h3 class="sheet-title">Target menabung</h3>' +
      '<p class="sheet-sub">Tentukan batas target, atau pilih tak terbatas.</p>' +
      '<button class="opt" id="tOptAmount" role="radio">' +
      '<span class="opt-ic"><svg class="ic"><use href="#i-target"/></svg></span>' +
      '<span class="opt-text"><span class="opt-title">Target nominal</span><span class="opt-sub">Sampai jumlah tertentu</span></span>' +
      '<span class="radio"></span></button>' +
      '<button class="opt" id="tOptUnlimited" role="radio" style="margin-top:10px">' +
      '<span class="opt-ic"><svg class="ic"><use href="#i-infinity"/></svg></span>' +
      '<span class="opt-text"><span class="opt-title">Tak terbatas</span><span class="opt-sub">Kumpulkan sebanyak mungkin</span></span>' +
      '<span class="radio"></span></button>' +
      '<div class="opt-body" id="tBody">' +
      '<label class="field-label" for="targetInput" style="margin-top:14px">Nominal target</label>' +
      '<div class="money-box on-surface"><span class="cur">Rp</span>' +
      '<input id="targetInput" type="text" inputmode="numeric" autocomplete="off" value="' + (st.amount ? fmtNum(st.amount) : '') + '" aria-label="Nominal target"></div>' +
      '<div class="chips" id="targetChips">' +
      [100000, 500000, 1000000, 5000000].map((v) => '<button class="chip" data-v="' + v + '">' + shortRp(v) + '</button>').join('') +
      '</div></div>' +
      '<div class="estimate" id="tEstimate"></div>' +
      '<p class="hint" id="tHint"></p>' +
      '<div class="sheet-actions"><button class="btn primary" id="targetSave">Simpan</button></div>'
    );
    const body = $('#tBody');
    const optA = $('#tOptAmount');
    const optU = $('#tOptUnlimited');
    const input = $('#targetInput');
    const hint = $('#tHint');
    const estimateEl = $('#tEstimate');
    const saveBtn = $('#targetSave');
    const refresh = () => {
      const isAmount = st.mode === 'amount';
      optA.classList.toggle('sel', isAmount);
      optU.classList.toggle('sel', !isAmount);
      optA.setAttribute('aria-checked', isAmount ? 'true' : 'false');
      optU.setAttribute('aria-checked', isAmount ? 'false' : 'true');
      body.hidden = !isAmount;
      const est = estimateFor(st.mode, st.amount, compute().balance);
      estimateEl.className = est.cls;
      estimateEl.innerHTML = est.html;
      const invalid = isAmount && st.amount < 100;
      hint.textContent = invalid ? 'Minimal Rp 100.' : '';
      saveBtn.disabled = invalid;
      if (isAmount) $$('#targetChips .chip').forEach((ch) => ch.classList.toggle('active', Number(ch.dataset.v) === st.amount));
    };
    optA.addEventListener('click', () => { st.mode = 'amount'; refresh(); haptic(); });
    optU.addEventListener('click', () => { st.mode = 'unlimited'; refresh(); haptic(); });
    bindMoneyInput(input, (v) => { st.amount = v; refresh(); });
    $$('#targetChips .chip').forEach((ch) => ch.addEventListener('click', () => {
      st.amount = Number(ch.dataset.v);
      input.value = groupDigits(st.amount);
      refresh(); haptic();
    }));
    saveBtn.addEventListener('click', () => {
      if (st.mode === 'amount' && st.amount < 100) return;
      const newMode = st.mode;
      const newAmount = st.mode === 'amount' ? st.amount : 0;
      const changed = S.targetMode !== newMode || S.targetAmount !== newAmount;
      S.targetMode = newMode;
      S.targetAmount = newAmount;
      if (changed) S.celebrated = false;
      save();
      haptic();
      closeSheet();
      renderAll();
      showToast(newMode === 'amount' ? 'Target diubah ke ' + rp(newAmount) : 'Mode tak terbatas aktif');
      setTimeout(checkCelebrate, 600);
    });
    refresh();
  }

  // ---------- Pengingat harian (notifikasi lokal) ----------
  const REMINDER_NOTIF_ID = 73001;
  const TEST_NOTIF_ID = 73099;
  const REMINDER_CHANNEL = 'jatahku-reminder';
  const REMINDER_CHANNEL_OPTS = {
    id: REMINDER_CHANNEL,
    name: 'Pengingat Harian',
    description: 'Pengingat harian untuk mencatat pengeluaran di Jatahku',
    importance: 4,
    visibility: 1,
    vibration: true,
    lights: true,
    lightColor: '#19C78E'
  };

  async function ensureChannel(LN) {
    try { await LN.createChannel(REMINDER_CHANNEL_OPTS); } catch (e) { /* kanal sudah ada */ }
  }

  async function ensureNotifyPermission(LN, ask) {
    let perm = null;
    try { perm = await LN.checkPermissions(); } catch (e) { perm = null; }
    if (perm && perm.display === 'granted') return true;
    if (!ask) return false;
    try { perm = await LN.requestPermissions(); } catch (e) { perm = null; }
    return !!(perm && perm.display === 'granted');
  }

  async function pendingNotifIds() {
    const LN = nativePlugin('LocalNotifications');
    if (!LN) return null;
    try {
      const res = await LN.getPending();
      const list = res && res.notifications ? res.notifications : [];
      return list.map((n) => n.id);
    } catch (e) { return null; }
  }

  function reminderBody() {
    const spent = compute().spentToday > 0;
    return spent
      ? 'Kamu sudah memakai uang hari ini. Cek sisa saldo dan tabunganmu di Jatahku.'
      : 'Belum ada pengeluaran hari ini. Pengingat untuk mencatat uang yang terpakai.';
  }

  async function syncReminder(askPermission) {
    if (!isNative) return { ok: true, native: false };
    const LN = nativePlugin('LocalNotifications');
    if (!LN) return { ok: false, reason: 'unavailable', native: true };
    try {
      const rem = S.reminder || { enabled: false, time: '20:00' };
      if (!rem.enabled) {
        try { await LN.cancel({ notifications: [{ id: REMINDER_NOTIF_ID }] }); } catch (e) { /* belum ada */ }
        return { ok: true, native: true };
      }
      // Cek izin dulu. Kalau belum dikasih dan ini pemanggilan startup
      // (askPermission=false), jangan jadwalkan supaya tidak ada prompt
      // izin yang muncul tiba-tiba saat aplikasi dibuka.
      const granted = await ensureNotifyPermission(LN, askPermission);
      if (!granted) return { ok: false, reason: 'permission', native: true };
      await ensureChannel(LN);
      // Alarm tepat (Android 12+). Kalau belum diizinkan, minta lewat layar
      // "Alarm & pengingat" saat pengguna menyimpan pengingat. Tanpa izin ini
      // alarm jatuh ke mode inexact yang bisa telat saat HP sedang idle/doze.
      const exactState = async () => {
        try {
          const st = await LN.checkExactNotificationSetting();
          return !(st && st.exact_alarm === 'denied');
        } catch (e) { return true; }
      };
      let exactAllowed = await exactState();
      if (!exactAllowed && askPermission) {
        try {
          await LN.changeExactNotificationSetting();
          exactAllowed = await exactState();
        } catch (e) { /* tetap jalan dengan alarm inexact */ }
      }
      const parts = String(rem.time || '20:00').split(':').map(Number);
      const hour = Math.min(23, Math.max(0, parts[0] || 0));
      const minute = Math.min(59, Math.max(0, parts[1] || 0));
      const body = reminderBody();
      await LN.schedule({
        notifications: [{
          id: REMINDER_NOTIF_ID,
          title: 'Jatahku · Pengingat harian',
          body: body,
          largeBody: body,
          channelId: REMINDER_CHANNEL,
          smallIcon: 'ic_stat_jatahku',
          iconColor: '#0FA96C',
          autoCancel: true,
          foreground: true,
          isExactNotification: exactAllowed,
          schedule: { on: { hour: hour, minute: minute }, allowWhileIdle: true }
        }]
      });
      // Pastikan alarm benar-benar terdaftar di sistem, supaya UI bisa jujur
      // memberi tahu kalau ternyata pengingat tidak terpasang.
      const ids = await pendingNotifIds();
      const pending = ids ? (ids.indexOf(REMINDER_NOTIF_ID) !== -1 ? 1 : 0) : -1;
      return { ok: true, native: true, exact: exactAllowed, pending: pending };
    } catch (e) {
      return { ok: false, reason: 'error', native: true };
    }
  }

  let reminderSyncTimer = null;
  function scheduleReminderSync() {
    if (!isNative || !S.reminder || !S.reminder.enabled) return;
    clearTimeout(reminderSyncTimer);
    reminderSyncTimer = setTimeout(() => { syncReminder(false); }, 900);
  }

  // Alarm bisa hilang setelah aplikasi diperbarui, HP restart, atau dibersihkan
  // penghemat baterai. Karena itu saat aplikasi dibuka/dilanjutkan kita cek
  // apakah alarm masih terpasang, lalu pasang ulang kalau hilang (maks. 1x/3 jam).
  let lastReminderCheck = 0;
  async function refreshReminderAlarm() {
    if (!isNative || !S.reminder || !S.reminder.enabled) return;
    if (Date.now() - lastReminderCheck < 3 * 3600 * 1000) return;
    lastReminderCheck = Date.now();
    const ids = await pendingNotifIds();
    if (ids && ids.indexOf(REMINDER_NOTIF_ID) === -1) syncReminder(false);
  }

  async function sendTestNotification() {
    if (!isNative) return { ok: false, reason: 'web' };
    const LN = nativePlugin('LocalNotifications');
    if (!LN) return { ok: false, reason: 'unavailable' };
    try {
      const granted = await ensureNotifyPermission(LN, true);
      if (!granted) return { ok: false, reason: 'permission' };
      await ensureChannel(LN);
      try { await LN.cancel({ notifications: [{ id: TEST_NOTIF_ID }] }); } catch (e) { /* belum ada */ }
      await LN.schedule({
        notifications: [{
          id: TEST_NOTIF_ID,
          title: 'Jatahku · Uji notifikasi',
          body: 'Kalau pesan ini muncul, notifikasi Jatahku sudah berfungsi.',
          largeBody: 'Kalau pesan ini muncul, notifikasi Jatahku sudah berfungsi.',
          channelId: REMINDER_CHANNEL,
          smallIcon: 'ic_stat_jatahku',
          iconColor: '#0FA96C',
          autoCancel: true,
          isExactNotification: true,
          schedule: { at: new Date(Date.now() + 8000), allowWhileIdle: true }
        }]
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'error' };
    }
  }

  // ---------- Izin latar belakang (plugin native kecil di MainActivity) ----------
  function batteryPlugin() { return nativePlugin('BatteryOpt'); }
  async function batteryIgnoring() {
    const P = batteryPlugin();
    if (!P || !P.status) return null;
    try { const r = await P.status(); return !!(r && r.ignoring); } catch (e) { return null; }
  }
  function requestBatteryExemption() {
    const P = batteryPlugin();
    if (!P || !P.request) { showToast('Pengesetan ini hanya ada di aplikasi Android'); return; }
    try {
      P.request().catch(() => {});
      showToast('Pilih "Izinkan" di layar pengaturan HP', { ms: 3000 });
    } catch (e) { /* abaikan */ }
  }

  function openReminderSheet() {
    const cur = S.reminder || { enabled: false, time: '20:00' };
    const st = { enabled: !!cur.enabled, time: cur.time || '20:00' };
    openSheet(
      '<h3 class="sheet-title">Pengingat harian</h3>' +
      '<p class="sheet-sub">Kami ingatkan sekali sehari supaya kamu mencatat uang yang terpakai.</p>' +
      '<div class="rem-toggle-row">' +
      '<div class="rem-toggle-text"><b>Aktifkan pengingat</b><span class="muted tiny" id="remState">' + (st.enabled ? 'Aktif' : 'Nonaktif') + '</span></div>' +
      '<button class="switch" id="remSwitch" role="switch" aria-checked="' + (st.enabled ? 'true' : 'false') + '" aria-label="Aktifkan pengingat"><i></i></button>' +
      '</div>' +
      '<div id="remTimeWrap"' + (st.enabled ? '' : ' hidden') + '>' +
      '<label class="field-label" for="remTime" style="margin-top:14px">Jam pengingat</label>' +
      '<div class="time-box"><input id="remTime" type="time" value="' + esc(st.time) + '" aria-label="Jam pengingat"></div>' +
      '<p class="sheet-note">Pengingat berbunyi setiap hari pukul <b id="remEcho">' + esc(st.time) + '</b>. Bisa dimatikan kapan saja.</p>' +
      '<p class="sheet-note">Kalau notifikasi tidak muncul saat aplikasi ditutup: izinkan <b>Alarm &amp; pengingat</b> dan matikan <b>optimasi baterai</b> untuk Jatahku di pengaturan HP.</p>' +
      '</div>' +
      (isNative ? ('<div class="rem-actions">' +
        '<button class="btn flat" id="remTest">Kirim notifikasi uji</button>' +
        '<button class="btn flat" id="remBattery">Izinkan latar belakang</button>' +
        '</div>' +
        '<p class="sheet-note" id="remDiag"></p>') : '') +
      '<p class="hint" id="remHint"></p>' +
      '<div class="sheet-actions"><button class="btn primary" id="remSave">Simpan</button></div>'
    );
    const sw = $('#remSwitch');
    const wrap = $('#remTimeWrap');
    const timeInput = $('#remTime');
    const hint = $('#remHint');
    const saveBtn = $('#remSave');
    const echo = $('#remEcho');
    const stateTxt = $('#remState');
    const refresh = () => {
      sw.setAttribute('aria-checked', st.enabled ? 'true' : 'false');
      wrap.hidden = !st.enabled;
      stateTxt.textContent = st.enabled ? 'Aktif' : 'Nonaktif';
      const t = timeInput.value || '20:00';
      if (echo) echo.textContent = t;
      hint.textContent = (!isNative && st.enabled) ? 'Notifikasi hanya berbunyi di aplikasi Android.' : '';
    };
    sw.addEventListener('click', () => { st.enabled = !st.enabled; if (st.enabled) haptic(); refresh(); });
    timeInput.addEventListener('input', refresh);
    timeInput.addEventListener('change', refresh);
    refresh();
    // Diagnosa singkat: apakah izin, alarm, dan izin baterai sudah beres.
    const diag = $('#remDiag');
    const refreshDiag = async () => {
      if (!diag) return;
      const parts = [];
      const LN = nativePlugin('LocalNotifications');
      let perm = null;
      try { perm = LN ? await LN.checkPermissions() : null; } catch (e) { perm = null; }
      parts.push(perm && perm.display === 'granted' ? 'izin notifikasi aktif' : 'izin notifikasi belum aktif');
      if (st.enabled) {
        const ids = await pendingNotifIds();
        if (ids) parts.push(ids.indexOf(REMINDER_NOTIF_ID) !== -1 ? 'pengingat terpasang' : 'pengingat belum terpasang');
      }
      const ign = await batteryIgnoring();
      if (ign === true) parts.push('bebas batas baterai');
      else if (ign === false) parts.push('baterai belum dikecualikan');
      diag.textContent = 'Status: ' + parts.join(' · ') + '.';
    };
    refreshDiag();
    const testBtn = $('#remTest');
    if (testBtn) testBtn.addEventListener('click', async () => {
      haptic();
      testBtn.disabled = true;
      const r = await sendTestNotification();
      testBtn.disabled = false;
      showToast(r.ok
        ? 'Notifikasi uji masuk ±10 detik. Kunci HP untuk mengetes layar mati.'
        : (r.reason === 'permission'
          ? 'Izin notifikasi ditolak. Aktifkan izin notifikasi Jatahku di pengaturan HP.'
          : 'Gagal mengirim notifikasi uji.'), { ms: 3800 });
      refreshDiag();
    });
    const battBtn = $('#remBattery');
    if (battBtn) battBtn.addEventListener('click', () => { haptic(); requestBatteryExemption(); });
    saveBtn.addEventListener('click', async () => {
      const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(timeInput.value || '') ? timeInput.value : '20:00';
      st.time = time;
      S.reminder = { enabled: st.enabled, time: time };
      save();
      haptic();
      let res = { ok: true };
      if (st.enabled) {
        saveBtn.disabled = true;
        res = await syncReminder(true);
        saveBtn.disabled = false;
        if (!res.ok) {
          S.reminder = { enabled: false, time: time };
          save();
          renderSettings();
          hint.textContent = res.reason === 'permission'
            ? 'Izin notifikasi ditolak. Aktifkan izin notifikasi Jatahku di pengaturan HP.'
            : 'Gagal memasang pengingat. Coba lagi.';
          return;
        }
      } else {
        res = await syncReminder(false);
      }
      closeSheet();
      renderSettings();
      if (!isNative) showToast(st.enabled ? 'Pengingat disimpan (berbunyi di aplikasi Android)' : 'Pengingat dimatikan');
      else showToast(st.enabled ? 'Pengingat aktif tiap hari pukul ' + time : 'Pengingat dimatikan');
      if (st.enabled && res.ok && res.exact === false) {
        setTimeout(() => showToast('Sistem tidak mengizinkan alarm tepat — pengingat bisa muncul beberapa menit lebih lambat', { ms: 3800 }), 900);
      }
      if (st.enabled && res.ok && res.pending === 0) {
        setTimeout(() => showToast('Alarm pengingat belum terkunci di sistem. Coba matikan lalu aktifkan lagi.', { ms: 3800 }), 900);
      }
    });
  }

  // ---------- Reset ----------
  function openResetModal() {
    $('#modal').innerHTML =
      '<div class="modal-ic"><svg class="ic"><use href="#i-reset"/></svg></div>' +
      '<h3>Reset semua data?</h3>' +
      '<p>Saldo, riwayat, target, dan pengaturan akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.</p>' +
      '<div class="modal-actions"><button class="btn flat" id="modalCancel">Batal</button>' +
      '<button class="btn danger" id="modalOk">Reset</button></div>';
    openModal();
    $('#modalCancel').addEventListener('click', closeModal);
    $('#modalOk').addEventListener('click', () => {
      closeModal();
      const theme = S.theme;
      try { localStorage.removeItem(STORE_KEY); } catch (e) { /* abaikan */ }
      S = Object.assign({}, DEFAULTS, { tx: [], theme: theme, reminder: { enabled: false, time: '20:00' } });
      if (isNative) syncReminder(false);
      today = ymd();
      currentTab = 'home';
      $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === 'home'));
      $$('.tab').forEach((b) => {
        const on = b.dataset.tab === 'home';
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $('#tabInd').style.transform = 'translateX(0)';
      $('#topSub').textContent = SUBTITLES.home;
      window.scrollTo(0, 0);
      showOnboarding();
      setTimeout(() => showToast('Semua data sudah direset', { ms: 2200 }), 420);
    });
  }

  // ---------- Perayaan target ----------
  let confettiRaf = 0;
  function burstConfetti() {
    const cv = $('#confetti');
    if (!cv || !cv.getContext) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const colors = ['#16c78c', '#0c9e88', '#f3b144', '#ffffff', '#38d9a9', '#ff8a5c'];
    const parts = [];
    for (let i = 0; i < 90; i++) {
      parts.push({
        x: W * (0.18 + Math.random() * 0.64),
        y: H * 0.32 + Math.random() * 50,
        vx: (Math.random() - 0.5) * 9,
        vy: -4 - Math.random() * 8,
        g: 0.22 + Math.random() * 0.1,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        color: colors[i % colors.length]
      });
    }
    const t0 = performance.now();
    if (confettiRaf) cancelAnimationFrame(confettiRaf);
    const tick = (now) => {
      const elapsed = now - t0;
      ctx.clearRect(0, 0, W, H);
      let alive = false;
      ctx.globalAlpha = Math.max(0, Math.min(1, 1 - Math.max(0, elapsed - 1800) / 900));
      for (const p of parts) {
        p.vy += p.g; p.x += p.vx; p.y += p.vy; p.vx *= 0.992; p.rot += p.vr;
        if (p.y < H + 30) alive = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (alive && elapsed < 2800) {
        confettiRaf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, W, H);
        confettiRaf = 0;
      }
    };
    confettiRaf = requestAnimationFrame(tick);
  }

  function checkCelebrate() {
    if (!S.onboarded) return;
    const c = compute();
    if (S.targetMode === 'amount' && S.targetAmount > 0 && c.balance >= S.targetAmount && !S.celebrated) {
      S.celebrated = true;
      save();
      renderHome();
      burstConfetti();
      haptic();
      showToast('🎉 Target kamu tercapai!', { ms: 3800 });
    }
  }

  // ---------- Event & tombol kembali ----------
  function handleBack() {
    if ($('#modalRoot').classList.contains('open')) { closeModal(); return true; }
    if ($('#sheetRoot').classList.contains('open')) { closeSheet(); return true; }
    if (!$('#onboarding').hidden) return true;
    if (currentTab !== 'home') { switchTab('home'); return true; }
    return false;
  }

  function bindNativeBack() {
    const AppP = nativePlugin('App');
    if (AppP && AppP.addListener) {
      try {
        const p = AppP.addListener('backButton', () => {
          if (!handleBack() && AppP.exitApp) AppP.exitApp();
        });
        if (p && p.catch) p.catch(() => {});
      } catch (e) { /* abaikan */ }
    }
    document.addEventListener('backbutton', () => {
      if (!handleBack()) {
        const p = nativePlugin('App');
        if (p && p.exitApp) p.exitApp();
      }
    }, false);
  }

  function bindEvents() {
    $$('.tab').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.tab !== currentTab) haptic();
      switchTab(b.dataset.tab);
    }));
    $('#seeAll').addEventListener('click', () => { haptic(); switchTab('history'); });
    $('#themeToggle').addEventListener('click', () => {
      S.theme = effectiveTheme() === 'dark' ? 'light' : 'dark';
      save();
      applyTheme();
      haptic();
      showToast(S.theme === 'dark' ? 'Mode gelap aktif' : 'Mode terang aktif', { ms: 1700 });
    });
    $('#btnSpend').addEventListener('click', openSpendSheet);
    $('#setDaily').addEventListener('click', openBalanceSheet);
    $('#setTarget').addEventListener('click', openTargetSheet);
    $('#setReminder').addEventListener('click', openReminderSheet);
    $('#resetBtn').addEventListener('click', openResetModal);
    $$('.seg-btn').forEach((b) => b.addEventListener('click', () => {
      if (S.theme === b.dataset.theme) return;
      S.theme = b.dataset.theme;
      save();
      applyTheme();
      haptic();
      showToast('Tema: ' + (S.theme === 'system' ? 'ikut sistem' : S.theme === 'light' ? 'terang' : 'gelap'), { ms: 1700 });
    }));
    $('#historyList').addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-del]') : null;
      if (btn) removeTx(btn.dataset.del, false);
    });
    $('#sheetRoot').addEventListener('click', (e) => {
      if (e.target && e.target.dataset && e.target.dataset.close) closeSheet();
    });
    $('#modalRoot').addEventListener('click', (e) => {
      if (e.target && e.target.dataset && e.target.dataset.mclose) closeModal();
    });
    $('#obBack').addEventListener('click', () => {
      if (OB.step > 1) { OB.step = 1; renderObStep(-1); haptic(); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeModal(); closeSheet(); }
      if (e.key === 'Enter' && !$('#onboarding').hidden) {
        const next = OB.step === 1 ? $('#obNext') : $('#obFinish');
        if (next && !next.disabled) { e.preventDefault(); next.click(); }
      }
    });
    bindNativeBack();
  }

  // ---------- Ganti hari ----------
  // Dengan model saldo total, ganti hari hanya mengganti tanggal untuk
  // penghitungan "terpakai hari ini" — saldo TIDAK bertambah otomatis.
  function checkDayRollover() {
    const t = ymd();
    if (t === today) return;
    today = t;
    renderAll();
    scheduleReminderSync();
    checkCelebrate();
  }

  // ---------- Animasi pembuka & init ----------
  function startMain() {
    if (!S.onboarded) {
      showOnboarding();
      return;
    }
    $('#onboarding').hidden = true;
    $('#app').hidden = false;
    renderAll();
    applyTheme();
    if (S.reminder && S.reminder.enabled) syncReminder(false);
    setTimeout(checkCelebrate, 450);
  }

  // Pengingat dipasang ulang setiap aplikasi kembali aktif, supaya alarm yang
  // terhapus sistem (restart HP, update, hemat baterai) tidak membuat notifikasi
  // diam selamanya.
  function bindReminderWatch() {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshReminderAlarm(); });
    const AppP = nativePlugin('App');
    if (AppP && AppP.addListener) {
      try {
        const p = AppP.addListener('appStateChange', (st) => { if (st && st.isActive) refreshReminderAlarm(); });
        if (p && p.catch) p.catch(() => {});
      } catch (e) { /* abaikan */ }
    }
  }

  function playIntro(done) {
    const el = $('#intro');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!el || reduce) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      done();
      return;
    }
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      el.classList.add('out');
      done();
      setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 420);
    };
    // Total animasi CSS ~1,42 dtk; beri sedikit jeda supaya terasa selesai
    setTimeout(finish, 1650);
  }

  function init() {
    applyTheme();
    $('#tabInd').style.transform = 'translateX(0)';
    bindEvents();
    bindReminderWatch();
    playIntro(startMain);
    setInterval(checkDayRollover, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDayRollover(); });
    window.addEventListener('focus', checkDayRollover);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
