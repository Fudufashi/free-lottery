(() => {
  'use strict';

  const API = 'api/';
  const STORE_KEY = 'free_lottery_screen_v1';
  const $ = (id) => document.getElementById(id);
  const versionMeta = document.querySelector('meta[name="asset-version"]');
  const CLIENT_VERSION = versionMeta && /^[0-9a-f]{12}$/.test(versionMeta.content) ? versionMeta.content : '';

  const dom = {
    brandLine: $('brandLine'),
    brandName: $('brandName'),
    brandSep: $('brandSep'),
    brandSub: $('brandSub'),
    title: $('eventTitle'),
    pairBlock: $('pairBlock'),
    pairEyebrow: $('pairEyebrow'),
    pairCode: $('pairCode'),
    pairPath: $('pairPath'),
    pairDot: $('pairDot'),
    pairStatus: $('pairStatus'),
    connectCard: $('connectCard'),
    connectInfo: $('connectInfo'),
    connectWifiRow: $('connectWifiRow'),
    connectIpRow: $('connectIpRow'),
    connectWifi: $('connectWifi'),
    connectIp: $('connectIp'),
    connectQr: $('connectQr'),
    connectQrWrap: $('connectQrWrap'),
    heroEyebrow: $('heroEyebrow'),
    heroSub: $('heroSub'),
    numberStage: $('numberStage'),
    idleView: $('idleView'),
    stageCanvas: $('stageCanvas'),
    srStatus: $('srStatus'),
    statPoolLabel: $('statPoolLabel'),
    statRemainLabel: $('statRemainLabel'),
    statDrawnLabel: $('statDrawnLabel'),
    statItemPool: $('statItemPool'),
    statItemRemain: $('statItemRemain'),
    statItemDrawn: $('statItemDrawn'),
    statPool: $('statPool'),
    statRemain: $('statRemain'),
    statDrawn: $('statDrawn'),
    recentWrap: $('recentWrap'),
    recentLabel: $('recentLabel'),
    recentList: $('recentList'),
    fullscreenBtn: $('fullscreenBtn'),
    connToast: $('connToast'),
    confetti: $('confetti'),
  };

  const DISPLAY_DEFAULTS = {
    texts: {
      brand: 'Free lottery',
      brandSub: '免费大屏随机抽奖',
      eventTitle: '幸运抽奖',
      idleEmptyEyebrow: '等待开始',
      idleEmptyText: '等待号码',
      idleEmptySub: '手机端配对后录入号码池',
      idleReadyEyebrow: '准备就绪',
      idleReadyText: '待揭晓',
      idleReadySub: '请在手机端开始抽奖',
      rollingEyebrow: '正在抽取',
      rollingSubSingle: '',
      rollingSubMulti: '同时抽取 {count} 个号码',
      rollingSubSequential: '挨个抽取 · 第 {index}/{total} 个',
      revealedEyebrow: '恭喜中奖',
      revealedSubSingle: '第 {round} 次抽取',
      revealedSubMulti: '第 {round} 次抽取 · {count} 个号码',
      revealedSubSequential: '第 {round} 次抽取 · {count}/{total} 个',
      pairEyebrow: '手机配对码',
      pairPath: '',
      pairWaiting: '等待配对',
      pairConnected: '手机已连接',
      pairConnectedMulti: '{count} 台手机已连接',
      statPoolLabel: '号码池',
      statRemainLabel: '剩余',
      statDrawnLabel: '已抽',
      recentLabel: '最近中奖',
      fullscreenEnter: '全屏',
      fullscreenExit: '退出全屏',
    },
    colors: {
      bg: '#f5f5f7',
      surface: '#ffffff',
      ink: '#0b0c0f',
      muted: '#6e6e73',
      accent: '#b78a3e',
    },
    visibility: {
      brand: true,
      title: true,
      pair: true,
      eyebrow: true,
      idleText: true,
      heroSub: true,
      statPool: true,
      statRemain: true,
      statDrawn: true,
      recent: true,
      fullscreen: true,
      connectWifi: false,
      connectIp: false,
      connectQr: false,
    },
  };

  const NAME_TEXT_MAP = {
    idleEmptyText: '等待名单',
    idleEmptySub: '手机端配对后录入名单',
    rollingSubMulti: '同时抽取 {count} 个姓名',
    revealedSubMulti: '第 {round} 次抽取 · {count} 个姓名',
    statPoolLabel: '名单池',
  };

  function textsForPool(rawTexts, isName) {
    const texts = rawTexts || {};
    if (!isName) return texts;
    const out = Object.assign({}, texts);
    Object.keys(NAME_TEXT_MAP).forEach((key) => {
      if (texts[key] === DISPLAY_DEFAULTS.texts[key]) out[key] = NAME_TEXT_MAP[key];
    });
    return out;
  }

  function poolIsName() {
    return Boolean(state && state.poolType === 'name');
  }

  let session = null;
  let state = null;
  let es = null;
  let builtWidth = 0;
  let batchBuilt = { count: 0, width: 0 };
  let settleToken = 0;
  let settleTimer = 0;
  let spinTimer = 0;
  let spinCells = [];
  let spinDigits = 0;
  let connTimer = 0;
  let verifyTimer = 0;
  let lastSseAt = 0;
  let pollTimer = 0;
  let pollBusy = false;
  let syncListenersBound = false;
  const POLL_INTERVAL_MS = 1500;
  const SSE_STALE_MS = 30000;
  let confettiRaf = 0;
  let confettiParticles = [];
  let confettiCtx = null;
  let confettiClearTimer = 0;
  let currentDisplay = normalizeDisplay(null);
  let autoPairPath = '';
  let fullscreenSupported = false;
  let confettiPalette = ['#e6c17a', '#b78a3e', '#0b0c0f', '#8e8e93', '#d4af6a', '#c7c7cc'];
  let networkInfo = null;
  let networkTimer = 0;
  let networkBusy = false;
  let networkListenersBound = false;
  let lastQrUrl = '';
  const NETWORK_POLL_MS = 4000;

  function normalizeDisplay(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const texts = { ...DISPLAY_DEFAULTS.texts };
    if (src.texts && typeof src.texts === 'object') {
      Object.keys(texts).forEach((key) => {
        if (typeof src.texts[key] === 'string') texts[key] = src.texts[key];
      });
    }
    const colors = { ...DISPLAY_DEFAULTS.colors };
    if (src.colors && typeof src.colors === 'object') {
      Object.keys(colors).forEach((key) => {
        if (typeof src.colors[key] === 'string' && /^#[0-9a-fA-F]{6}$/.test(src.colors[key])) {
          colors[key] = src.colors[key].toLowerCase();
        }
      });
    }
    const visibility = { ...DISPLAY_DEFAULTS.visibility };
    if (src.visibility && typeof src.visibility === 'object') {
      Object.keys(visibility).forEach((key) => {
        if (typeof src.visibility[key] === 'boolean') visibility[key] = src.visibility[key];
      });
    }
    return { texts, colors, visibility };
  }

  function parseHexColor(value, fallback) {
    const raw = typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())
      ? value.trim().slice(1)
      : fallback.slice(1);
    return {
      hex: `#${raw.toLowerCase()}`,
      rgb: [parseInt(raw.slice(0, 2), 16), parseInt(raw.slice(2, 4), 16), parseInt(raw.slice(4, 6), 16)],
    };
  }

  function rgbToHex(rgb) {
    return `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  }

  function mixRgb(a, b, amount) {
    return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * amount);
  }

  function relativeLuminance(rgb) {
    const c = rgb.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function fillTemplate(template, vars) {
    return String(template ?? '').replace(/\{(\w+)\}/g, (match, key) => (
      Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
    ));
  }

  function applyTheme(colors) {
    const bg = parseHexColor(colors.bg, DISPLAY_DEFAULTS.colors.bg);
    const surface = parseHexColor(colors.surface, DISPLAY_DEFAULTS.colors.surface);
    const ink = parseHexColor(colors.ink, DISPLAY_DEFAULTS.colors.ink);
    const muted = parseHexColor(colors.muted, DISPLAY_DEFAULTS.colors.muted);
    const accent = parseHexColor(colors.accent, DISPLAY_DEFAULTS.colors.accent);

    const inkSoft = mixRgb(ink.rgb, bg.rgb, 0.16);
    const faint = mixRgb(muted.rgb, bg.rgb, 0.2);
    const ghost = mixRgb(muted.rgb, bg.rgb, 0.42);
    const accentBright = mixRgb(accent.rgb, [255, 255, 255], 0.35);
    const accentWash = mixRgb(surface.rgb, accent.rgb, 0.12);
    const inkContrast = relativeLuminance(ink.rgb) > 0.45 ? '#0b0c0f' : '#ffffff';

    const contrastRatio = (a, b) => {
      const la = relativeLuminance(a);
      const lb = relativeLuminance(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    let panelInkRgb = ink.rgb;
    if (contrastRatio(ink.rgb, surface.rgb) < 3.2) {
      const fallback = relativeLuminance(surface.rgb) > 0.45 ? [11, 12, 15] : [255, 255, 255];
      panelInkRgb = contrastRatio(fallback, surface.rgb) >= contrastRatio(ink.rgb, surface.rgb) ? fallback : ink.rgb;
    }
    const panelInk = rgbToHex(panelInkRgb);
    const panelSoft = rgbToHex(mixRgb(panelInkRgb, surface.rgb, 0.2));
    const panelMuted = rgbToHex(mixRgb(panelInkRgb, surface.rgb, 0.6));
    const panelInkContrast = relativeLuminance(panelInkRgb) > 0.45 ? '#0b0c0f' : '#ffffff';

    const root = document.documentElement.style;
    root.setProperty('--bg', bg.hex);
    root.setProperty('--bg-rgb', bg.rgb.join(', '));
    root.setProperty('--surface', surface.hex);
    root.setProperty('--surface-rgb', surface.rgb.join(', '));
    root.setProperty('--ink', ink.hex);
    root.setProperty('--ink-rgb', ink.rgb.join(', '));
    root.setProperty('--ink-soft', rgbToHex(inkSoft));
    root.setProperty('--ink-contrast', inkContrast);
    root.setProperty('--panel-ink', panelInk);
    root.setProperty('--panel-ink-rgb', panelInkRgb.join(', '));
    root.setProperty('--panel-ink-contrast', panelInkContrast);
    root.setProperty('--panel-soft', panelSoft);
    root.setProperty('--panel-muted', panelMuted);
    root.setProperty('--muted', muted.hex);
    root.setProperty('--muted-rgb', muted.rgb.join(', '));
    root.setProperty('--faint', rgbToHex(faint));
    root.setProperty('--ghost', rgbToHex(ghost));
    root.setProperty('--line', `rgba(${ink.rgb.join(', ')}, 0.07)`);
    root.setProperty('--gold', accent.hex);
    root.setProperty('--accent-rgb', accent.rgb.join(', '));
    root.setProperty('--gold-bright', rgbToHex(accentBright));
    root.setProperty('--accent-bright-rgb', accentBright.map((v) => Math.round(v)).join(', '));
    root.setProperty('--gold-soft', `rgba(${accent.rgb.join(', ')}, 0.78)`);
    root.setProperty('--accent-wash', rgbToHex(accentWash));

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg.hex);

    confettiPalette = [
      rgbToHex(accentBright),
      accent.hex,
      ink.hex,
      rgbToHex(mixRgb(muted.rgb, bg.rgb, 0.2)),
      rgbToHex(mixRgb(accent.rgb, bg.rgb, 0.18)),
      rgbToHex(mixRgb(ink.rgb, bg.rgb, 0.4)),
    ];
  }

  function renderPairPath() {
    const custom = currentDisplay.texts.pairPath;
    const text = custom || autoPairPath;
    dom.pairPath.textContent = text;
    dom.pairPath.hidden = !text;
  }

  function syncFullscreenLabel() {
    const texts = currentDisplay.texts;
    const visible = currentDisplay.visibility.fullscreen && fullscreenSupported;
    dom.fullscreenBtn.textContent = document.fullscreenElement ? texts.fullscreenExit : texts.fullscreenEnter;
    dom.fullscreenBtn.classList.toggle('is-hidden', !visible);
  }

  function buildQrMarkup(url) {
    if (!url || typeof qrcode !== 'function') return '';
    try {
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 1, scalable: true, alt: '手机扫码打开控制端' });
    } catch (err) {
      return '';
    }
  }

  function renderConnectCard() {
    if (!dom.connectCard) return;
    const vis = currentDisplay.visibility;
    const showWifi = Boolean(vis.connectWifi);
    const showIp = Boolean(vis.connectIp);
    const showQr = Boolean(vis.connectQr);
    const hasData = Boolean(networkInfo);
    const hasInfo = showWifi || showIp;
    dom.connectCard.hidden = !hasData || (!showWifi && !showIp && !showQr);
    dom.connectInfo.hidden = !hasInfo;
    dom.connectWifiRow.hidden = !showWifi;
    dom.connectIpRow.hidden = !showIp;
    if (!hasData) return;
    const wifi = String(networkInfo.wifi || '').trim() || '未连接';
    const ip = String(networkInfo.ip || '').trim();
    const port = Number(networkInfo.port) || 0;
    const ipText = ip ? (port && port !== 80 && port !== 443 ? `${ip}:${port}` : ip) : '未连接';
    dom.connectWifi.textContent = wifi;
    dom.connectIp.textContent = ipText;
    dom.connectWifi.title = wifi;
    dom.connectIp.title = ipText;
    const url = String(networkInfo.controlUrl || '').trim();
    if (showQr && url) {
      if (url !== lastQrUrl) {
        dom.connectQr.innerHTML = buildQrMarkup(url);
        lastQrUrl = url;
      }
      const hasSvg = Boolean(dom.connectQr.querySelector('svg'));
      dom.connectQrWrap.hidden = !hasSvg;
      dom.connectQr.title = url;
      dom.connectQr.setAttribute('aria-label', `手机扫码打开控制端 ${url}`);
    } else {
      dom.connectQrWrap.hidden = true;
    }
    if (!showQr || dom.connectQrWrap.hidden) {
      if (!showWifi && !showIp && dom.connectQrWrap.hidden) dom.connectCard.hidden = true;
    }
  }

  function pageBasePath() {
    const path = location.pathname || '/';
    return path.endsWith('/') ? path : path.replace(/[^/]*$/, '') || '/';
  }

  async function refreshNetwork() {
    if (networkBusy) return;
    networkBusy = true;
    try {
      const base = encodeURIComponent(pageBasePath());
      const data = await api(`network?base=${base}`, { timeoutMs: 5000 });
      if (data && typeof data === 'object') {
        networkInfo = data;
        renderConnectCard();
      }
    } catch (err) {
      /* 保留上一次结果，避免网络接口短暂异常时卡片闪烁 */
    } finally {
      networkBusy = false;
    }
  }

  function startNetworkWatch() {
    if (networkTimer) clearInterval(networkTimer);
    refreshNetwork();
    networkTimer = window.setInterval(() => {
      if (!document.hidden) refreshNetwork();
    }, NETWORK_POLL_MS);
    if (!networkListenersBound) {
      networkListenersBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshNetwork();
      });
      window.addEventListener('online', refreshNetwork);
    }
  }

  let appliedDisplaySig = '';

  function applyDisplayConfig(display, force) {
    const isNamePool = poolIsName();
    const sig = `${isNamePool ? 'name' : 'number'}|${JSON.stringify(display || null)}`;
    if (!force && sig === appliedDisplaySig) return;
    appliedDisplaySig = sig;
    currentDisplay = normalizeDisplay(display);
    const { colors, visibility } = currentDisplay;
    const texts = textsForPool(currentDisplay.texts, isNamePool);
    applyTheme(colors);
    if (stageModel.visible) { glyphAtlases.clear(); drawStage(); }

    dom.brandName.textContent = texts.brand;
    dom.brandSub.textContent = texts.brandSub;
    dom.brandName.hidden = !texts.brand;
    dom.brandSep.hidden = !texts.brand || !texts.brandSub;
    dom.brandSub.hidden = !texts.brandSub;
    dom.brandLine.classList.toggle('is-hidden', !visibility.brand || (!texts.brand && !texts.brandSub));

    dom.title.textContent = texts.eventTitle;
    dom.title.classList.toggle('is-hidden', !visibility.title || !texts.eventTitle);
    document.title = `${texts.eventTitle || DISPLAY_DEFAULTS.texts.eventTitle} · 大屏`;

    dom.pairEyebrow.textContent = texts.pairEyebrow;
    dom.pairEyebrow.hidden = !texts.pairEyebrow;
    renderPairPath();

    dom.heroEyebrow.classList.toggle('is-hidden', !visibility.eyebrow);
    dom.heroSub.classList.toggle('is-hidden', !visibility.heroSub);
    dom.idleView.classList.toggle('is-hidden', !visibility.idleText);

    dom.statPoolLabel.textContent = texts.statPoolLabel;
    dom.statRemainLabel.textContent = texts.statRemainLabel;
    dom.statDrawnLabel.textContent = texts.statDrawnLabel;
    dom.statPoolLabel.hidden = !texts.statPoolLabel;
    dom.statRemainLabel.hidden = !texts.statRemainLabel;
    dom.statDrawnLabel.hidden = !texts.statDrawnLabel;
    dom.statItemPool.classList.toggle('is-hidden', !visibility.statPool);
    dom.statItemRemain.classList.toggle('is-hidden', !visibility.statRemain);
    dom.statItemDrawn.classList.toggle('is-hidden', !visibility.statDrawn);

    dom.recentLabel.textContent = texts.recentLabel;
    dom.recentLabel.hidden = !texts.recentLabel;
    dom.recentWrap.classList.toggle('is-hidden', !visibility.recent);

    syncFullscreenLabel();
    renderConnectCard();
  }

  /* ===== 基础工具 ===== */
  function readStorageWithLegacy(key, suffix) {
    try {
      const current = localStorage.getItem(key);
      if (current !== null) return current;
      for (let i = 0; i < localStorage.length; i += 1) {
        const other = localStorage.key(i);
        if (!other || other === key || !other.endsWith(suffix)) continue;
        const legacy = localStorage.getItem(other);
        if (legacy === null) continue;
        localStorage.setItem(key, legacy);
        return legacy;
      }
    } catch (err) { /* ignore */ }
    return null;
  }

  function loadSession() {
    try {
      const obj = JSON.parse(readStorageWithLegacy(STORE_KEY, '_lottery_screen_v1') || 'null');
      if (obj && obj.sessionId && obj.screenToken) return obj;
    } catch (err) { /* ignore */ }
    return null;
  }

  function saveSession() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(session)); } catch (err) { /* ignore */ }
  }

  function clearSession() {
    try { localStorage.removeItem(STORE_KEY); } catch (err) { /* ignore */ }
  }

  async function api(path, options = {}) {
    const opts = { method: options.method || 'GET', headers: {}, cache: 'no-store' };
    if (options.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = Number(options.timeoutMs) || 6000;
    let timeoutId = 0;
    if (controller) {
      opts.signal = controller.signal;
      timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
    }
    let res;
    try {
      res = await fetch(API + path, opts);
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      const e = new Error(err && err.name === 'AbortError' ? '请求超时，请检查网络' : '无法连接服务');
      e.status = 0;
      throw e;
    }
    if (timeoutId) clearTimeout(timeoutId);
    let data = null;
    try { data = await res.json(); } catch (err) { /* ignore */ }
    if (!res.ok) {
      const e = new Error((data && data.error && data.error.message) || '请求失败');
      e.status = res.status;
      throw e;
    }
    return data;
  }

  function setupPathLabel() {
    const base = location.pathname.replace(/\/[^/]*$/, '');
    const host = location.host.replace(/^www\./, '');
    autoPairPath = `${host}${base}/control`;
    renderPairPath();
  }

  function formatCode(code) {
    const s = String(code || '');
    if (s.length === 6) return `${s.slice(0, 3)} ${s.slice(3)}`;
    return s || '··· ···';
  }

  function fontForWidth(width) {
    const w = Math.max(1, Number(width) || 1);
    return `min(${(86 / w).toFixed(2)}vw, 41vh, 470px)`;
  }

  function currentNumbers(st) {
    if (!st) return [];
    const cur = st.current;
    if (Array.isArray(cur)) return cur.map(String);
    if (cur === null || cur === undefined || cur === '') return [];
    return [String(cur)];
  }

  function sameNumbers(a, b) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }

  function roundOf(st) {
    if (!st) return 0;
    return Number(st.roundCount ?? st.drawSeq ?? 0) || 0;
  }

  function visualMode(st) {
    if (!st) return 'idle';
    const count = Math.max(1, Number(st.drawCount) || 1);
    const sequential = st.revealMode === 'sequential';
    const target = Math.max(count, Number(st.roundTarget) || 0);
    if (st.phase === 'rolling') {
      if (sequential) return target > 1 ? 'batch' : 'single';
      return count > 1 ? 'batch' : 'single';
    }
    const cur = currentNumbers(st);
    if (st.phase === 'revealed') {
      if (sequential) return (target > 1 || cur.length > 1) ? 'batch' : (cur.length ? 'single' : 'idle');
      if (cur.length > 1) return 'batch';
      if (cur.length === 1) return 'single';
    }
    return 'idle';
  }

  function visualNumber(st) {
    const cur = currentNumbers(st);
    if (!cur.length) return null;
    if (st && st.revealMode === 'sequential') return cur[cur.length - 1];
    return cur.length === 1 ? cur[0] : null;
  }

  /* ===== 连接状态提示 ===== */
  function showConn(text) {
    dom.connToast.textContent = text;
    dom.connToast.hidden = false;
  }

  function hideConn() {
    dom.connToast.hidden = true;
  }

  /* ===== 实时事件流与定时校准 ===== */
  function syncPageVersion(remoteVersion) {
    if (!CLIENT_VERSION || !remoteVersion || remoteVersion === CLIENT_VERSION) return;
    // 页面脚本已更新：滚动中不打断，待揭晓或空闲后的下一次同步自动刷新加载新脚本。
    if (state && state.phase === 'rolling') return;
    window.location.reload();
  }

  function stateFingerprint(st) {
    if (!st) return '';
    const online = st.online || {};
    let displaySig = '';
    try { displaySig = JSON.stringify(st.display || null); } catch (err) { displaySig = ''; }
    return [
      st.revision ?? 0, st.updatedAt ?? 0, st.phase || '', st.rollSeq ?? 0, st.drawSeq ?? 0,
      st.drawCount ?? 1, Boolean(st.allowRepeat), st.revealMode || 'together',
      st.roundTarget ?? 0, st.roundDrawn ?? 0,
      st.poolCount ?? 0, st.drawnCount ?? 0, st.eligibleCount ?? 0,
      st.title || '', displaySig,
      online.screens ?? 0, online.controllers ?? 0,
    ].join('|');
  }

  function applyRemoteState(next, initial) {
    if (!next) return;
    if (!initial && state) {
      const prevRev = Number(state.revision ?? -1);
      const nextRev = Number(next.revision ?? -1);
      if (nextRev < prevRev) return;
      if (nextRev === prevRev && Number(next.updatedAt || 0) < Number(state.updatedAt || 0)) return;
      if (stateFingerprint(next) === stateFingerprint(state)) {
        syncPageVersion(next.version);
        return;
      }
    }
    applyState(next, Boolean(initial));
  }

  function connectEvents() {
    if (!session) return;
    if (es) {
      const old = es;
      es = null;
      old.onopen = null;
      old.onerror = null;
      try { old.close(); } catch (err) { /* ignore */ }
    }
    const sid = session.sessionId;
    const token = session.screenToken;
    const source = new EventSource(`${API}sessions/${encodeURIComponent(sid)}/events?token=${encodeURIComponent(token)}`);
    es = source;
    lastSseAt = Date.now();

    source.onopen = () => {
      if (es !== source) return;
      lastSseAt = Date.now();
      hideConn();
      clearTimeout(verifyTimer);
      verifyTimer = 0;
    };

    source.addEventListener('state', (ev) => {
      if (es !== source) return;
      lastSseAt = Date.now();
      hideConn();
      clearTimeout(verifyTimer);
      verifyTimer = 0;
      try {
        applyRemoteState(JSON.parse(ev.data), false);
      } catch (err) { /* ignore malformed frame */ }
    });

    source.addEventListener('ping', () => {
      if (es !== source) return;
      lastSseAt = Date.now();
    });

    source.onerror = () => {
      if (es !== source) return;
      if (connTimer) return;
      connTimer = window.setTimeout(() => {
        connTimer = 0;
        if (es !== source) return;
        if (source.readyState === EventSource.OPEN) {
          lastSseAt = Date.now();
          return;
        }
        showConn('连接中断，正在重新连接');
        scheduleVerify(800);
      }, 1000);
    };
  }

  function eventsNeedReconnect() {
    if (!es || es.readyState === EventSource.CLOSED) return true;
    return Date.now() - lastSseAt > SSE_STALE_MS;
  }

  function scheduleVerify(delay) {
    if (verifyTimer) return;
    verifyTimer = window.setTimeout(() => {
      verifyTimer = 0;
      reconcileState();
    }, delay || 1600);
  }

  async function reconcileState() {
    if (!session || pollBusy) return;
    pollBusy = true;
    const sid = session.sessionId;
    const token = session.screenToken;
    try {
      const data = await api(`sessions/${encodeURIComponent(sid)}/state?token=${encodeURIComponent(token)}`);
      if (!session || session.sessionId !== sid) return;
      hideConn();
      clearTimeout(verifyTimer);
      verifyTimer = 0;
      applyRemoteState(data.state, false);
      if (eventsNeedReconnect()) connectEvents();
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        resetToNewSession();
      } else if (!es || es.readyState !== EventSource.OPEN) {
        showConn('连接中断，正在重新连接');
        scheduleVerify(1800);
      }
    } finally {
      pollBusy = false;
    }
  }

  let watchdogTimer = 0;

  function startReconcile() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = window.setInterval(() => {
      if (!document.hidden && session) reconcileState();
    }, POLL_INTERVAL_MS);
    if (watchdogTimer) clearInterval(watchdogTimer);
    watchdogTimer = window.setInterval(() => {
      if (document.hidden || !session || pollBusy) return;
      if (eventsNeedReconnect()) reconcileState();
    }, 2000);
    if (!syncListenersBound) {
      syncListenersBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && session) reconcileState();
      });
      window.addEventListener('focus', () => { if (session) reconcileState(); });
      window.addEventListener('online', () => { if (session) { reconnectNow(); reconcileState(); } });
      window.addEventListener('pageshow', (event) => {
        if (event.persisted && session) { reconnectNow(); reconcileState(); }
      });
    }
  }

  function reconnectNow() {
    if (!session) return;
    connectEvents();
  }

  function resetToNewSession() {
    if (es) {
      const old = es;
      es = null;
      old.onopen = null;
      old.onerror = null;
      try { old.close(); } catch (err) { /* ignore */ }
    }
    clearTimeout(verifyTimer);
    verifyTimer = 0;
    clearTimeout(connTimer);
    connTimer = 0;
    stopSpin();
    settleToken += 1;
    clearTimeout(settleTimer);
    settleTimer = 0;
    hideStageCanvas();
    session = null;
    state = null;
    clearSession();
    hideConn();
    init();
  }

  /* ===== 初始化 ===== */
  async function init() {
    setupPathLabel();
    bindFullscreen();
    bindResize();

    const saved = loadSession();
    let data = null;

    if (saved) {
      try {
        data = await api(`sessions/${encodeURIComponent(saved.sessionId)}/state?token=${encodeURIComponent(saved.screenToken)}`);
        session = saved;
      } catch (err) {
        if ([401, 403, 404].includes(err.status)) {
          clearSession();
          session = null;
        } else {
          showConn('连接中断，正在重新连接');
          window.setTimeout(init, 1800);
          return;
        }
      }
    }

    if (!session) {
      try {
        const created = await api('sessions', { method: 'POST', body: {} });
        session = { sessionId: created.sessionId, screenToken: created.screenToken, code: created.code };
        saveSession();
        data = { state: created.state };
      } catch (err) {
        showConn('无法连接服务，正在重试');
        window.setTimeout(init, 1800);
        return;
      }
    }

    hideConn();
    applyState(data.state, true);
    connectEvents();
    startReconcile();
    startNetworkWatch();
  }

  /* ===== 状态渲染 ===== */
  function applyState(next, initial) {
    if (!next) return;
    if (!initial && state) {
      const prevRev = Number(state.revision ?? -1);
      const nextRev = Number(next.revision ?? -1);
      if (nextRev < prevRev) return;
      if (nextRev === prevRev && Number(next.updatedAt || 0) < Number(state.updatedAt || 0)) return;
    }
    syncPageVersion(next.version);
    const prev = state;
    const prevPhase = prev ? prev.phase : null;
    const prevCurrent = currentNumbers(prev);
    const prevRollSeq = prev ? prev.rollSeq : -1;
    const prevDrawCount = prev ? Math.max(1, Number(prev.drawCount) || 1) : 1;
    const prevTarget = prev ? Math.max(0, Number(prev.roundTarget) || 0) : 0;
    const nextTarget = Math.max(0, Number(next.roundTarget) || 0);
    const nextCurrent = currentNumbers(next);
    const nextDrawCount = Math.max(1, Number(next.drawCount) || 1);
    const prevRevealMode = prev ? (prev.revealMode === 'sequential' ? 'sequential' : 'together') : 'together';
    const nextRevealMode = next.revealMode === 'sequential' ? 'sequential' : 'together';
    const prevPoolType = prev && prev.poolType === 'name' ? 'name' : 'number';
    const nextPoolType = next.poolType === 'name' ? 'name' : 'number';
    const isNamePool = nextPoolType === 'name';
    const unitLabel = isNamePool ? '姓名' : '号码';
    const prevMode = visualMode(prev);
    const nextMode = visualMode(next);
    state = next;
    applyDisplayConfig(next.display, Boolean(initial));
    const displayTexts = textsForPool(currentDisplay.texts, isNamePool);

    document.body.classList.remove('phase-idle', 'phase-rolling', 'phase-revealed');
    document.body.classList.add(`phase-${next.phase}`);
    document.body.classList.toggle('is-empty', next.poolCount === 0);

    const fromRolling = prevPhase === 'rolling' && prevRollSeq === next.rollSeq;
    const sameFinalReveal = prevPhase === 'revealed'
      && sameNumbers(prevCurrent, nextCurrent)
      && prevRollSeq === next.rollSeq
      && prevRevealMode === nextRevealMode
      && prevPoolType === nextPoolType
      && prevMode === nextMode
      && (prev ? prev.width : next.width) === next.width
      && stageModel.visible && stageModel.mode === nextMode && stageModel.final;

    if (next.phase === 'rolling') {
      const batchCount = nextRevealMode === 'sequential'
        ? Math.max(1, nextTarget || nextDrawCount)
        : nextDrawCount;
      const prevBatchCount = prevRevealMode === 'sequential'
        ? Math.max(1, prevTarget || prevDrawCount)
        : prevDrawCount;
      const needRestart = prevPhase !== 'rolling'
        || prevRollSeq !== next.rollSeq
        || prevMode !== nextMode
        || prevRevealMode !== nextRevealMode
        || prevPoolType !== nextPoolType
        || (prev ? prev.width : -1) !== next.width
        || (nextMode === 'batch' && prevBatchCount !== batchCount)
        || !stageModel.visible || stageModel.mode !== nextMode;
      if (needRestart) {
        if (nextMode === 'batch') {
          startBatchRolling(
            batchCount, Math.max(1, Number(next.width) || 1), next.rollSeq,
            nextRevealMode === 'sequential',
            nextRevealMode === 'sequential' ? nextCurrent : []
          );
        } else {
          startRolling(Math.max(1, Number(next.width) || 1), next.rollSeq);
        }
      } else if (nextRevealMode === 'sequential' && nextMode === 'batch') {
        syncBatchFrozen(nextCurrent);
      }
      const rollRound = roundOf(next) || 1;
      dom.heroEyebrow.textContent = displayTexts.rollingEyebrow;
      if (nextRevealMode === 'sequential') {
        const total = Math.max(1, nextTarget || nextDrawCount);
        const locked = Math.min(total, Math.max(0, Number(next.roundDrawn) || nextCurrent.length));
        const index = Math.min(total, locked + 1);
        dom.heroSub.textContent = fillTemplate(displayTexts.rollingSubSequential, {
          round: rollRound, count: locked, locked, index, total,
        });
        dom.srStatus.textContent = `正在挨个抽取，已暂停 ${locked} 个，共 ${total} 个`;
      } else if (nextMode === 'batch') {
        dom.heroSub.textContent = fillTemplate(displayTexts.rollingSubMulti, {
          count: nextDrawCount, round: rollRound, index: 1, total: nextDrawCount,
        });
        dom.srStatus.textContent = `正在抽取 ${nextDrawCount} 个${unitLabel}`;
      } else {
        dom.heroSub.textContent = fillTemplate(displayTexts.rollingSubSingle, {
          count: 1, round: rollRound, index: 1, total: 1,
        });
        dom.srStatus.textContent = `正在抽取${unitLabel}`;
      }
    } else if (next.phase === 'revealed' && nextCurrent.length > 0) {
      if (!sameFinalReveal) {
        if (nextMode === 'batch') showBatchFinal(nextCurrent, fromRolling);
        else showFinal(visualNumber(next) || nextCurrent[0], fromRolling);
      }
      dom.heroEyebrow.textContent = displayTexts.revealedEyebrow;
      const round = roundOf(next) || 1;
      const total = Math.max(0, Number(next.roundTarget) || 0);
      const drawn = Math.max(nextCurrent.length, Number(next.roundDrawn) || 0);
      const seqActive = nextRevealMode === 'sequential' && total > 0;
      if (seqActive) {
        dom.heroSub.textContent = fillTemplate(displayTexts.revealedSubSequential, {
          round, count: nextCurrent.length, index: nextCurrent.length, total,
        });
        dom.srStatus.textContent = drawn < total
          ? `已抽出 ${nextCurrent.length} 个${unitLabel}，共 ${total} 个`
          : `本轮${unitLabel} ${nextCurrent.join('、')}`;
      } else {
        dom.heroSub.textContent = nextCurrent.length > 1
          ? fillTemplate(displayTexts.revealedSubMulti, {
            round, count: nextCurrent.length, index: 1, total: nextCurrent.length,
          })
          : fillTemplate(displayTexts.revealedSubSingle, {
            round, count: 1, index: 1, total: 1,
          });
        dom.srStatus.textContent = `中奖${unitLabel} ${nextCurrent.join('、')}`;
      }
    } else {
      showIdle(next.poolCount, initial || prevPhase !== 'idle');
      dom.srStatus.textContent = next.poolCount > 0 ? '准备就绪，待揭晓' : `等待设置${isNamePool ? '名单' : '号码池'}`;
    }

    // 面板信息放在舞台渲染之后更新，避免在 20 组滚轮读取布局前写入大量 DOM。
    setText(dom.pairCode, formatCode(next.code));
    dom.pairCode.setAttribute('aria-label', `手机配对码 ${next.code}`);
    const controllers = (next.online && next.online.controllers) || 0;
    dom.pairDot.classList.toggle('off', controllers === 0);
    setText(dom.pairStatus, controllers > 0
      ? fillTemplate(
        controllers === 1 ? displayTexts.pairConnected : displayTexts.pairConnectedMulti,
        { count: controllers }
      )
      : displayTexts.pairWaiting);
    const paired = controllers > 0;
    const pairHidden = paired || !currentDisplay.visibility.pair;
    dom.pairBlock.classList.toggle('is-gone', pairHidden);
    dom.pairBlock.setAttribute('aria-hidden', String(pairHidden));

    setText(dom.statPool, String(next.poolCount));
    setText(dom.statRemain, String(next.eligibleCount));
    setText(dom.statDrawn, String(next.drawnCount));
    renderRecent(next.winners || []);
  }

  function setText(el, value) {
    if (el && el.textContent !== value) el.textContent = value;
  }

  let recentSig = '';

  function renderRecent(winners) {
    const sig = winners.map((w) => `${w.number}:${w.round}:${w.at}`).join('|');
    if (sig === recentSig) return;
    recentSig = sig;
    const recent = winners.slice(-5).reverse();
    dom.recentWrap.hidden = recent.length === 0;
    dom.recentList.textContent = '';
    recent.forEach((w, idx) => {
      const ordinal = winners.length - idx;
      const chip = document.createElement('span');
      chip.className = 'recent-chip';
      const order = document.createElement('i');
      order.textContent = `#${String(ordinal).padStart(2, '0')}`;
      const num = document.createElement('span');
      num.textContent = String(w.number);
      chip.append(order, num);
      dom.recentList.appendChild(chip);
    });
  }

  /* ===== 空闲 / 数字滚动 / 定格 ===== */
  // 大屏舞台改为 Canvas + 数字字形缓存：滚动时仅重绘随机数字，不再实时渲染滚轮 DOM。
  const CANVAS_MAX_PIXEL_WIDTH = 2400;
  const glyphAtlases = new Map();
  let stageCtx = null;
  let stageW = 0;
  let stageH = 0;
  let stageDpr = 1;
  const stageModel = {
    visible: false,
    mode: 'single',
    count: 1,
    digits: 1,
    numbers: [],
    rolling: false,
    final: false,
    sequential: false,
    frozen: 0,
    poolType: 'number',
    nameCtx: null,
    templates: [],
    slotEm: [],
  };

  function randomDigits(length) {
    let out = '';
    for (let i = 0; i < length; i += 1) out += String(Math.floor(Math.random() * 10));
    return out;
  }

  function nameCharKind(ch) {
    if (/^\s$/.test(ch)) return 'space';
    if (/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(ch)) return 'han';
    if (/[A-Za-z]/.test(ch)) return 'latin';
    return 'other';
  }

  function buildNameTemplate(name) {
    const tpl = [];
    for (const ch of Array.from(String(name || ''))) {
      const kind = nameCharKind(ch);
      tpl.push(kind === 'space' ? { type: 'space' } : { type: kind });
    }
    return tpl;
  }

  function templateEmWidth(template, maxEm) {
    if (!template || !template.length) return 1;
    let em = 0;
    for (const part of template) {
      if (part.type === 'space') { em += 0.34; continue; }
      const fallback = part.type === 'han' ? 1 : 0.68;
      em += (maxEm && maxEm[part.type]) || fallback;
    }
    return Math.max(0.6, em);
  }

  let screenNameCache = { key: null, value: null };
  let screenMeasureCtx = null;
  const screenNameEmCache = new Map();

  function screenFontFamily() {
    return getComputedStyle(document.body).fontFamily || 'sans-serif';
  }

  function screenNameEm(text) {
    const key = String(text || '');
    if (screenNameEmCache.has(key)) return screenNameEmCache.get(key);
    if (!screenMeasureCtx) screenMeasureCtx = document.createElement('canvas').getContext('2d');
    screenMeasureCtx.font = `650 100px ${screenFontFamily()}`;
    const em = Math.max(0.6, screenMeasureCtx.measureText(key).width / 100);
    if (screenNameEmCache.size > 1200) screenNameEmCache.clear();
    screenNameEmCache.set(key, em);
    return em;
  }

  function buildScreenNameContext(text) {
    const names = String(text || '').replace(/\r/g, '').split('\n').map((x) => x.trim()).filter(Boolean);
    const templates = [];
    const pools = { han: [], latin: [], other: [] };
    const seen = { han: new Set(), latin: new Set(), other: new Set() };
    names.forEach((name) => {
      const tpl = buildNameTemplate(name);
      if (!tpl.length) return;
      templates.push(tpl);
      for (const ch of Array.from(name)) {
        const kind = nameCharKind(ch);
        if (kind === 'space') continue;
        if (pools[kind] && !seen[kind].has(ch)) {
          seen[kind].add(ch);
          pools[kind].push(ch);
        }
      }
    });
    const maxEm = { han: 1, latin: 0.7, other: 0.8 };
    try {
      if (!screenMeasureCtx) screenMeasureCtx = document.createElement('canvas').getContext('2d');
      screenMeasureCtx.font = `650 100px ${screenFontFamily()}`;
      ['latin', 'other'].forEach((kind) => {
        let widest = maxEm[kind];
        pools[kind].forEach((ch) => {
          widest = Math.max(widest, screenMeasureCtx.measureText(ch).width / 100);
        });
        maxEm[kind] = widest;
      });
    } catch (err) { /* use fallbacks */ }
    templates.forEach((tpl) => { tpl.maxEm = templateEmWidth(tpl, maxEm); });
    return { templates, pools, maxEm };
  }

  function getScreenNameCtx() {
    const text = (state && state.numbersText) || '';
    if (screenNameCache.key === text && screenNameCache.value) return screenNameCache.value;
    screenNameCache = { key: text, value: buildScreenNameContext(text) };
    return screenNameCache.value;
  }

  function pickNameTemplate(ctx) {
    if (!ctx || !ctx.templates.length) return null;
    return ctx.templates[Math.floor(Math.random() * ctx.templates.length)];
  }

  function randomNameFromTemplate(template, ctx) {
    if (!template || !ctx) return '';
    let out = '';
    for (const part of template) {
      if (part.type === 'space') { out += ' '; continue; }
      const pool = ctx.pools[part.type];
      if (pool && pool.length) out += pool[Math.floor(Math.random() * pool.length)];
      else out += '·';
    }
    return out;
  }

  function spinIntervalMs() {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 140;
    } catch (err) { /* ignore */ }
    return 55;
  }

  function stopSpin() {
    if (spinTimer) {
      clearInterval(spinTimer);
      spinTimer = 0;
    }
  }

  function singleFontPx(digits) {
    const w = Math.max(1, Number(digits) || 1);
    const vw = (86 / w) * window.innerWidth / 100;
    const vh = window.innerHeight * 0.41;
    return Math.max(12, Math.min(vw, vh, 470));
  }

  function computeBatchLayout(count, digits) {
    const availW = window.innerWidth * 0.86;
    const availH = window.innerHeight * 0.50;
    const digitEm = 0.725;
    const itemEm = 1.04;
    const gapXEm = 0.65;
    const gapYEm = 0.22;
    if (count <= 3) {
      const totalW = count * digits * digitEm + (count - 1) * gapXEm;
      return { cols: count, size: Math.min(availW / totalW, availH / itemEm, 320) };
    }
    let best = null;
    const maxCols = Math.min(5, count);
    for (let cols = 2; cols <= maxCols; cols += 1) {
      const rows = Math.ceil(count / cols);
      const totalW = cols * digits * digitEm + (cols - 1) * gapXEm;
      const totalH = rows * itemEm + (rows - 1) * gapYEm;
      const size = Math.min(availW / totalW, availH / totalH, 300);
      const empty = rows * cols - count;
      const score = size - rows * 0.9 - empty * 0.25;
      if (!best || score > best.score + 0.01) best = { cols, rows, size, score };
    }
    return best;
  }

  function computeNameBatchLayout(count, slotEm) {
    const availW = stageW * 0.86;
    const availH = stageH * 0.82;
    const gapXEm = 0.7;
    const gapYEm = 0.28;
    const itemEm = 1.06;
    let best = null;
    const maxCols = Math.max(1, Math.min(5, count));
    for (let cols = 1; cols <= maxCols; cols += 1) {
      const rows = Math.ceil(count / cols);
      const colW = new Array(cols).fill(0);
      for (let i = 0; i < count; i += 1) {
        const c = i % cols;
        colW[c] = Math.max(colW[c], slotEm[i] || 1);
      }
      const totalWEm = colW.reduce((a, b) => a + b, 0) + (cols - 1) * gapXEm;
      const totalHEm = rows * itemEm + (rows - 1) * gapYEm;
      const px = Math.min(availW / totalWEm, availH / totalHEm, 300);
      const empty = rows * cols - count;
      const score = px - rows * 1.6 - empty * 0.35;
      if (!best || score > best.score + 0.01) {
        best = { cols, rows, px, score, colW, totalWEm, totalH: totalHEm * px, gapX: gapXEm * px, gapY: gapYEm * px, itemH: itemEm * px };
      }
    }
    return best;
  }

  function resizeStageCanvas(force) {
    const canvas = dom.stageCanvas;
    const rect = dom.numberStage.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (w * dpr > CANVAS_MAX_PIXEL_WIDTH) dpr = CANVAS_MAX_PIXEL_WIDTH / w;
    dpr = Math.max(0.6, dpr);
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (!force && canvas.width === pw && canvas.height === ph && stageCtx) {
      stageW = w;
      stageH = h;
      return;
    }
    stageW = w;
    stageH = h;
    stageDpr = dpr;
    canvas.width = pw;
    canvas.height = ph;
    stageCtx = canvas.getContext('2d');
    glyphAtlases.clear();
  }

  function getGlyphAtlas(px, color, glow) {
    const accent = parseHexColor(currentDisplay.colors.accent, DISPLAY_DEFAULTS.colors.accent);
    const dpr = stageDpr;
    const family = getComputedStyle(document.body).fontFamily || 'sans-serif';
    const key = `${px.toFixed(2)}|${color}|${glow ? 'g' : 'n'}|${accent.hex}|${dpr.toFixed(3)}|${family}`;
    if (glyphAtlases.has(key)) return glyphAtlases.get(key);

    const fontPx = px * dpr;
    const meas = document.createElement('canvas').getContext('2d');
    meas.font = `650 ${fontPx}px ${family}`;
    let maxW = 0;
    let maxAsc = 0;
    let maxDesc = 0;
    for (let d = 0; d <= 9; d += 1) {
      const m = meas.measureText(String(d));
      maxW = Math.max(maxW, m.width);
      maxAsc = Math.max(maxAsc, m.actualBoundingBoxAscent || fontPx * 0.72);
      maxDesc = Math.max(maxDesc, m.actualBoundingBoxDescent || fontPx * 0.2);
    }
    maxW = Math.max(1, maxW);
    maxAsc = Math.max(1, maxAsc);
    maxDesc = Math.max(0, maxDesc);
    const pad = Math.ceil(fontPx * 0.16);
    const cellW = Math.ceil(maxW);
    const cellH = Math.ceil(maxAsc + maxDesc);
    const tileW = cellW + pad * 2;
    const tileH = cellH + pad * 2;
    const atlas = document.createElement('canvas');
    atlas.width = tileW * 10;
    atlas.height = tileH;
    const ctx = atlas.getContext('2d');
    ctx.font = `650 ${fontPx}px ${family}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    if (glow) {
      ctx.shadowColor = `rgba(${accent.rgb.join(', ')}, 0.18)`;
      ctx.shadowBlur = fontPx * 0.11;
      ctx.shadowOffsetY = 0;
    }
    for (let d = 0; d <= 9; d += 1) {
      ctx.fillText(String(d), d * tileW + tileW / 2, pad + maxAsc);
    }
    const built = {
      key,
      canvas: atlas,
      tileW,
      tileH,
      pad,
      glyphW: cellW / dpr,
      glyphH: cellH / dpr,
      tileWCss: tileW / dpr,
      tileHCss: tileH / dpr,
      padCss: pad / dpr,
      cellWPhys: cellW,
    };
    if (glyphAtlases.size >= 6) glyphAtlases.clear();
    glyphAtlases.set(key, built);
    return built;
  }

  function drawNumber(ctx, text, x, y, atlas, spacing) {
    const step = atlas.glyphW + spacing;
    for (let i = 0; i < text.length; i += 1) {
      const d = text.charCodeAt(i) - 48;
      if (d < 0 || d > 9) continue;
      ctx.drawImage(
        atlas.canvas,
        d * atlas.tileW, 0, atlas.tileW, atlas.tileH,
        x + i * step - atlas.padCss, y - atlas.padCss, atlas.tileWCss, atlas.tileHCss
      );
    }
  }

  function drawNameLine(ctx, text, centerX, centerY, px, color, glow, family) {
    const accent = parseHexColor(currentDisplay.colors.accent, DISPLAY_DEFAULTS.colors.accent);
    ctx.font = `650 ${px}px ${family}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    if (glow) {
      ctx.shadowColor = `rgba(${accent.rgb.join(', ')}, 0.20)`;
      ctx.shadowBlur = px * 0.10;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }
    const metrics = ctx.measureText(text);
    const asc = metrics.actualBoundingBoxAscent || px * 0.78;
    const desc = metrics.actualBoundingBoxDescent || px * 0.18;
    ctx.fillText(text, centerX, centerY + (asc - desc) / 2);
    if (glow) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }
  }

  function drawStage() {
    if (!stageModel.visible) return;
    const canvas = dom.stageCanvas;
    if (canvas.hidden) return;
    if (!stageCtx || !stageW || !stageH) resizeStageCanvas();
    if (!stageCtx) return;
    const ctx = stageCtx;
    ctx.setTransform(stageDpr, 0, 0, stageDpr, 0, 0);
    ctx.clearRect(0, 0, stageW, stageH);

    const glow = stageModel.final;
    const ink = currentDisplay.colors.ink;
    const accent = currentDisplay.colors.accent;
    const isName = stageModel.poolType === 'name';

    if (stageModel.mode === 'single') {
      const text = String(stageModel.numbers[0] || '');
      if (isName) {
        const em = Math.max(0.7, stageModel.slotEm[0] || screenNameEm(text));
        const px = Math.max(12, Math.min((stageW * 0.86) / em, stageH * 0.78, 470));
        drawNameLine(ctx, text, stageW / 2, stageH / 2, px, ink, glow, screenFontFamily());
        return;
      }
      const digits = Math.max(1, text.length || stageModel.digits);
      const px = singleFontPx(stageModel.digits);
      const atlas = getGlyphAtlas(px, ink, glow);
      const spacing = px * 0.085;
      const totalW = digits * atlas.glyphW + Math.max(0, digits - 1) * spacing;
      const startX = (stageW - totalW) / 2;
      const y = (stageH - atlas.glyphH) / 2;
      drawNumber(ctx, text, startX, y, atlas, spacing);
      return;
    }

    const count = Math.max(1, stageModel.count);
    if (isName) {
      const slotEm = Array.from({ length: count }, (_, idx) => {
        const stored = stageModel.slotEm[idx];
        if (stored) return stored;
        return screenNameEm(String(stageModel.numbers[idx] || ''));
      });
      const layout = computeNameBatchLayout(count, slotEm);
      if (!layout) return;
      const px = Math.max(12, layout.px);
      const family = screenFontFamily();
      const totalW = layout.totalWEm * px;
      const startX = (stageW - totalW) / 2;
      const startY = (stageH - layout.totalH) / 2;
      const colX = [];
      let cursorX = startX;
      for (let c = 0; c < layout.cols; c += 1) {
        colX.push(cursorX);
        cursorX += layout.colW[c] * px + layout.gapX;
      }
      for (let idx = 0; idx < count; idx += 1) {
        const row = Math.floor(idx / layout.cols);
        const col = idx % layout.cols;
        const centerX = colX[col] + (layout.colW[col] * px) / 2;
        const centerY = startY + row * (layout.itemH + layout.gapY) + layout.itemH / 2;
        const locked = !stageModel.final && stageModel.sequential && idx < stageModel.frozen;
        const color = locked ? accent : ink;
        drawNameLine(
          ctx, String(stageModel.numbers[idx] || ''), centerX, centerY,
          px, color, stageModel.final || locked, family
        );
      }
      return;
    }

    const digits = Math.max(1, stageModel.digits);
    const layout = computeBatchLayout(count, digits);
    const px = Math.max(12, layout.size);
    const normalAtlas = getGlyphAtlas(px, ink, false);
    const glowAtlas = getGlyphAtlas(px, ink, true);
    const lockedAtlas = stageModel.sequential && !stageModel.final && stageModel.frozen > 0
      ? getGlyphAtlas(px, currentDisplay.colors.accent, true)
      : glowAtlas;
    const spacing = px * 0.085;
    const numW = digits * normalAtlas.glyphW + Math.max(0, digits - 1) * spacing;
    const gapX = px * 0.65;
    const gapY = px * 0.22;
    const itemH = Math.max(px * 1.04, normalAtlas.glyphH);
    const cols = Math.max(1, layout.cols);
    const rows = Math.ceil(count / cols);
    const totalH = rows * itemH + Math.max(0, rows - 1) * gapY;
    const startY = (stageH - totalH) / 2;
    for (let idx = 0; idx < count; idx += 1) {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const inRow = Math.min(cols, count - row * cols);
      const rowW = inRow * numW + Math.max(0, inRow - 1) * gapX;
      const rowX = (stageW - rowW) / 2;
      const x = rowX + col * (numW + gapX);
      const y = startY + row * (itemH + gapY) + (itemH - normalAtlas.glyphH) / 2;
      const locked = !stageModel.final && stageModel.sequential && idx < stageModel.frozen;
      const atlas = stageModel.final ? glowAtlas : (locked ? lockedAtlas : normalAtlas);
      drawNumber(ctx, String(stageModel.numbers[idx] || ''), x, y, atlas, spacing);
    }
  }

  function startSpinTimer() {
    stopSpin();
    const isName = stageModel.poolType === 'name';
    const tick = () => {
      if (!stageModel.visible || !stageModel.rolling) return;
      const start = stageModel.sequential ? stageModel.frozen : 0;
      for (let i = start; i < stageModel.count; i += 1) {
        if (isName) {
          const tpl = stageModel.templates[i] || pickNameTemplate(stageModel.nameCtx);
          stageModel.numbers[i] = randomNameFromTemplate(tpl, stageModel.nameCtx);
        } else {
          stageModel.numbers[i] = randomDigits(stageModel.digits);
        }
      }
      drawStage();
    };
    tick();
    spinTimer = window.setInterval(tick, spinIntervalMs());
  }

  function hideStageCanvas() {
    stopSpin();
    stageModel.visible = false;
    stageModel.rolling = false;
    stageModel.final = false;
    stageModel.sequential = false;
    stageModel.frozen = 0;
    stageModel.poolType = 'number';
    stageModel.nameCtx = null;
    stageModel.templates = [];
    stageModel.slotEm = [];
    const canvas = dom.stageCanvas;
    canvas.hidden = true;
    canvas.classList.remove('is-rolling', 'is-final', 'is-pop');
  }

  function showIdle(poolCount, animate) {
    stopSpin();
    settleToken += 1;
    clearTimeout(settleTimer);
    settleTimer = 0;
    clearConfetti();
    hideStageCanvas();
    dom.idleView.hidden = false;

    const texts = textsForPool(currentDisplay.texts, poolIsName());
    const word = poolCount > 0 ? texts.idleReadyText : texts.idleEmptyText;
    const title = poolCount > 0 ? texts.idleReadyEyebrow : texts.idleEmptyEyebrow;
    const sub = poolCount > 0 ? texts.idleReadySub : texts.idleEmptySub;
    const changed = dom.idleView.textContent !== word;
    dom.idleView.textContent = word;
    dom.heroEyebrow.textContent = title;
    dom.heroSub.textContent = sub;

    if (animate || changed) {
      dom.idleView.style.animation = 'none';
      void dom.idleView.offsetWidth;
      dom.idleView.style.animation = '';
    }
  }

  function startRolling(width) {
    settleToken += 1;
    clearTimeout(settleTimer);
    settleTimer = 0;
    clearTimeout(confettiClearTimer);
    clearConfetti();

    const isName = poolIsName();
    const digits = Math.max(1, Number(width) || 1);
    const canvas = dom.stageCanvas;
    dom.idleView.hidden = true;
    canvas.hidden = false;
    canvas.classList.remove('is-final', 'is-pop');
    canvas.classList.add('is-rolling');
    stageModel.visible = true;
    stageModel.mode = 'single';
    stageModel.count = 1;
    stageModel.rolling = true;
    stageModel.final = false;
    stageModel.sequential = false;
    stageModel.frozen = 0;
    stageModel.poolType = isName ? 'name' : 'number';
    if (isName) {
      const ctx = getScreenNameCtx();
      const template = pickNameTemplate(ctx);
      const text = randomNameFromTemplate(template, ctx);
      stageModel.digits = Math.max(1, Array.from(text).length || digits || 2);
      stageModel.nameCtx = ctx;
      stageModel.templates = [template];
      stageModel.slotEm = [template ? templateEmWidth(template, ctx.maxEm) : screenNameEm(text)];
      stageModel.numbers = [text];
    } else {
      stageModel.digits = digits;
      stageModel.nameCtx = null;
      stageModel.templates = [];
      stageModel.slotEm = [];
      stageModel.numbers = [randomDigits(digits)];
    }
    resizeStageCanvas();
    startSpinTimer();
  }

  function startBatchRolling(count, width, rollSeq, sequential = false, frozenNumbers = []) {
    settleToken += 1;
    clearTimeout(settleTimer);
    settleTimer = 0;
    clearTimeout(confettiClearTimer);
    clearConfetti();

    const isName = poolIsName();
    const digits = Math.max(1, Number(width) || 1);
    const n = Math.max(1, Number(count) || 1);
    const nameCtx = isName ? getScreenNameCtx() : null;
    const frozen = sequential
      ? (Array.isArray(frozenNumbers) ? frozenNumbers : [])
        .slice(0, n)
        .map((x) => (isName ? String(x ?? '') : String(x ?? '').padStart(digits, '0')))
      : [];
    const templates = [];
    const slotEm = [];
    const numbers = [];
    for (let idx = 0; idx < n; idx += 1) {
      if (idx < frozen.length) {
        numbers.push(frozen[idx]);
        if (isName) {
          templates.push(null);
          slotEm.push(screenNameEm(frozen[idx]));
        }
      } else if (isName) {
        const tpl = pickNameTemplate(nameCtx);
        templates.push(tpl);
        numbers.push(randomNameFromTemplate(tpl, nameCtx));
        slotEm.push(tpl ? templateEmWidth(tpl, nameCtx.maxEm) : 1);
      } else {
        numbers.push(randomDigits(digits));
      }
    }
    const canvas = dom.stageCanvas;
    dom.idleView.hidden = true;
    canvas.hidden = false;
    canvas.classList.remove('is-final', 'is-pop');
    canvas.classList.add('is-rolling');
    stageModel.visible = true;
    stageModel.mode = 'batch';
    stageModel.count = n;
    stageModel.digits = digits;
    stageModel.sequential = Boolean(sequential);
    stageModel.frozen = frozen.length;
    stageModel.poolType = isName ? 'name' : 'number';
    stageModel.nameCtx = nameCtx;
    stageModel.templates = isName ? templates : [];
    stageModel.slotEm = isName ? slotEm : [];
    stageModel.numbers = numbers;
    stageModel.rolling = true;
    stageModel.final = false;
    resizeStageCanvas();
    startSpinTimer();
  }

  function syncBatchFrozen(frozenNumbers) {
    if (!stageModel.visible || stageModel.mode !== 'batch' || !stageModel.sequential) return;
    const n = stageModel.count;
    const digits = Math.max(1, stageModel.digits);
    const isName = stageModel.poolType === 'name';
    const ctx = isName ? (stageModel.nameCtx || getScreenNameCtx()) : null;
    const frozen = (Array.isArray(frozenNumbers) ? frozenNumbers : [])
      .slice(0, n)
      .map((x) => (isName ? String(x ?? '') : String(x ?? '').padStart(digits, '0')));
    for (let i = 0; i < frozen.length; i += 1) {
      stageModel.numbers[i] = frozen[i];
      if (isName) {
        stageModel.templates[i] = null;
        stageModel.slotEm[i] = screenNameEm(frozen[i]);
      }
    }
    for (let i = frozen.length; i < n; i += 1) {
      if (isName) {
        if (!stageModel.templates[i]) stageModel.templates[i] = pickNameTemplate(ctx);
        if (!stageModel.slotEm[i]) stageModel.slotEm[i] = templateEmWidth(stageModel.templates[i], ctx.maxEm);
        if (!stageModel.numbers[i]) stageModel.numbers[i] = randomNameFromTemplate(stageModel.templates[i], ctx);
      } else if (!stageModel.numbers[i]) {
        stageModel.numbers[i] = randomDigits(digits);
      }
    }
    stageModel.frozen = frozen.length;
    drawStage();
  }

  function restartPopAnimation(el) {
    el.classList.remove('is-pop');
    void el.offsetWidth;
    el.classList.add('is-pop');
  }

  function showFinal(number, animateFromRolling) {
    const isName = poolIsName();
    const text = String(number);
    const width = Math.max(1, text.length);
    stopSpin();
    settleToken += 1;
    const token = settleToken;
    clearTimeout(settleTimer);
    clearTimeout(confettiClearTimer);
    if (!animateFromRolling) clearConfetti();

    const canvas = dom.stageCanvas;
    dom.idleView.hidden = true;
    canvas.hidden = false;
    canvas.classList.remove('is-rolling', 'is-pop');
    canvas.classList.add('is-final');
    stageModel.visible = true;
    stageModel.mode = 'single';
    stageModel.count = 1;
    stageModel.digits = width;
    stageModel.poolType = isName ? 'name' : 'number';
    stageModel.nameCtx = null;
    stageModel.templates = [];
    stageModel.slotEm = isName ? [screenNameEm(text)] : [];
    stageModel.numbers = [text];
    stageModel.rolling = false;
    stageModel.final = true;
    stageModel.sequential = true;
    stageModel.frozen = 1;
    resizeStageCanvas(true);
    drawStage();
    if (animateFromRolling) {
      restartPopAnimation(canvas);
      settleTimer = window.setTimeout(() => {
        if (token === settleToken) burstConfetti();
      }, 480);
    }
  }

  function showBatchFinal(numbers, animateFromRolling) {
    const count = numbers.length;
    const isName = poolIsName();
    const width = Math.max(1, ...numbers.map((n) => String(n).length));
    stopSpin();
    settleToken += 1;
    const token = settleToken;
    clearTimeout(settleTimer);
    clearTimeout(confettiClearTimer);
    if (!animateFromRolling) clearConfetti();

    const canvas = dom.stageCanvas;
    dom.idleView.hidden = true;
    canvas.hidden = false;
    canvas.classList.remove('is-rolling', 'is-pop');
    canvas.classList.add('is-final');
    const texts = numbers.map((n) => String(n ?? ''));
    stageModel.visible = true;
    stageModel.mode = 'batch';
    stageModel.count = Math.max(1, count);
    stageModel.digits = width;
    stageModel.poolType = isName ? 'name' : 'number';
    stageModel.nameCtx = null;
    stageModel.templates = [];
    stageModel.slotEm = isName ? texts.map((n) => screenNameEm(n)) : [];
    stageModel.numbers = isName ? texts : texts.map((n) => n.padStart(width, '0'));
    stageModel.rolling = false;
    stageModel.final = true;
    stageModel.sequential = true;
    stageModel.frozen = stageModel.count;
    resizeStageCanvas(true);
    drawStage();
    if (animateFromRolling) {
      restartPopAnimation(canvas);
      const maxEnd = 420 + Math.max(0, count - 1) * 45;
      settleTimer = window.setTimeout(() => {
        if (token === settleToken) burstConfetti();
      }, maxEnd + 60);
    }
  }

  /* ===== 全屏 ===== */
  function bindFullscreen() {
    const btn = dom.fullscreenBtn;
    fullscreenSupported = Boolean(document.documentElement.requestFullscreen);
    if (!fullscreenSupported) {
      syncFullscreenLabel();
      return;
    }
    const sync = () => syncFullscreenLabel();
    btn.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch (err) { /* ignore */ }
      sync();
    });
    document.addEventListener('fullscreenchange', sync);
    sync();
  }

  /* ===== 礼花 ===== */

  function confettiDpr() {
    return Math.min(window.devicePixelRatio || 1, 1.5);
  }

  function resizeConfettiCanvas() {
    const canvas = dom.confetti;
    const dpr = confettiDpr();
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    if (!confettiCtx) confettiCtx = canvas.getContext('2d');
    if (confettiCtx) confettiCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function bindConfettiResize() {
    window.addEventListener('resize', () => {
      resizeConfettiCanvas();
      if (!confettiRaf) {
        if (confettiCtx) {
          const dpr = confettiDpr();
          confettiCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
          confettiCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      }
    });
  }

  function bindResize() {
    bindConfettiResize();
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      if (resizeTimer) return;
      resizeTimer = window.setTimeout(() => {
        resizeTimer = 0;
        if (!state) return;
        if (state.phase === 'revealed') {
          const nums = currentNumbers(state);
          if (visualMode(state) === 'batch') showBatchFinal(nums, false);
          else if (nums.length >= 1) showFinal(visualNumber(state) || nums[0], false);
        } else if (state.phase === 'rolling') {
          if (stageModel.visible) {
            resizeStageCanvas(true);
            drawStage();
          }
        }
      }, 120);
    });
  }

  function clearConfetti() {
    if (confettiRaf) {
      cancelAnimationFrame(confettiRaf);
      confettiRaf = 0;
    }
    confettiParticles = [];
    if (confettiCtx) {
      const dpr = confettiDpr();
      confettiCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      confettiCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  }

  function burstConfetti() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    resizeConfettiCanvas();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const cx = w / 2;
    const cy = h * 0.46;
    const count = Math.min(140, Math.max(90, Math.round(w / 16)));

    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.2 + Math.random() * 10.5;
      confettiParticles.push({
        x: cx + (Math.random() - 0.5) * w * 0.24,
        y: cy + (Math.random() - 0.5) * h * 0.14,
        vx: Math.cos(angle) * speed * (0.75 + Math.random() * 0.65),
        vy: Math.sin(angle) * speed - 4.2 - Math.random() * 5.6,
        g: 0.16 + Math.random() * 0.13,
        drag: 0.985 + Math.random() * 0.008,
        w: 5 + Math.random() * 7,
        h: 7 + Math.random() * 10,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.32,
        color: confettiPalette[Math.floor(Math.random() * confettiPalette.length)],
        life: 1,
        decay: 0.0058 + Math.random() * 0.0046,
        circle: Math.random() < 0.24,
        flip: Math.random() * Math.PI * 2,
        vflip: (Math.random() - 0.5) * 0.2,
      });
    }
    if (!confettiRaf) confettiRaf = requestAnimationFrame(stepConfetti);
  }

  function stepConfetti() {
    confettiRaf = 0;
    try {
      if (document.hidden) { clearConfetti(); return; }
    } catch (err) { /* ignore */ }
    const ctx = confettiCtx;
    if (!ctx) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const alive = [];
    for (let i = 0; i < confettiParticles.length; i += 1) {
      const p = confettiParticles[i];
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.g;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.flip += p.vflip;
      p.life -= p.decay;
      if (p.life <= 0 || p.y > h + 50 || p.x < -80 || p.x > w + 80) continue;
      alive.push(p);

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.7));
      ctx.fillStyle = p.color;
      if (p.circle) {
        ctx.beginPath();
        ctx.arc(0, 0, p.w * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const scaleY = Math.max(0.16, Math.abs(Math.cos(p.flip)));
        ctx.fillRect(-p.w / 2, -p.h * scaleY / 2, p.w, p.h * scaleY);
      }
      ctx.restore();
    }
    confettiParticles = alive;

    if (alive.length > 0) {
      confettiRaf = requestAnimationFrame(stepConfetti);
    } else {
      ctx.clearRect(0, 0, w, h);
    }
  }

  init();
})();