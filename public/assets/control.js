(() => {
  'use strict';

  const API = 'api/';
  const STORE_KEY = 'free_lottery_control_v1';
  const HISTORY_KEY = 'free_lottery_history_v1';
  const HISTORY_LIMIT = 1000;
  const MAX_DRAW_COUNT = 20;
  const $ = (id) => document.getElementById(id);
  const versionMeta = document.querySelector('meta[name="asset-version"]');
  const CLIENT_VERSION = versionMeta && /^[0-9a-f]{12}$/.test(versionMeta.content) ? versionMeta.content : '';
  const STATE_POLL_MS = 5000;
  const SSE_STALE_MS = 32000;

  const dom = {
    pairView: $('pairView'),
    pairForm: $('pairForm'),
    pairInput: $('pairInput'),
    pairBtn: $('pairBtn'),
    pairError: $('pairError'),
    pairHistory: $('pairHistory'),
    pairHistoryMeta: $('pairHistoryMeta'),
    pairHistoryClear: $('pairHistoryClear'),
    pairHistoryEmpty: $('pairHistoryEmpty'),
    pairHistoryList: $('pairHistoryList'),
    consoleView: $('consoleView'),
    consoleTitle: $('consoleTitle'),
    connChip: $('connChip'),
    connText: $('connText'),
    unpairBtn: $('unpairBtn'),
    shareCard: $('shareCard'),
    shareCode: $('shareCode'),
    shareCount: $('shareCount'),
    copyCodeBtn: $('copyCodeBtn'),
    stageCard: $('stageCard'),
    stageStatus: $('stageStatus'),
    stageMeta: $('stageMeta'),
    stageGrid: $('stageGrid'),
    stageNumber: $('stageNumber'),
    stageCaption: $('stageCaption'),
    drawBtn: $('drawBtn'),
    drawBtnText: $('drawBtnText'),
    numbersMeta: $('numbersMeta'),
    quickForm: $('quickForm'),
    quickStart: $('quickStart'),
    quickEnd: $('quickEnd'),
    quickGenerateBtn: $('quickGenerateBtn'),
    quickError: $('quickError'),
    numbersInput: $('numbersInput'),
    numbersError: $('numbersError'),
    saveNumbersBtn: $('saveNumbersBtn'),
    batchState: $('batchState'),
    batchValue: $('batchValue'),
    batchMinus: $('batchMinus'),
    batchPlus: $('batchPlus'),
    modeState: $('modeState'),
    modeTogether: $('modeTogether'),
    modeSequential: $('modeSequential'),
    repeatState: $('repeatState'),
    repeatSwitch: $('repeatSwitch'),
    customCard: $('customCard'),
    customMeta: $('customMeta'),
    saveCustomBtn: $('saveCustomBtn'),
    resetCustomBtn: $('resetCustomBtn'),
    historyMeta: $('historyMeta'),
    historyEmpty: $('historyEmpty'),
    historyList: $('historyList'),
    undoBtn: $('undoBtn'),
    resetBtn: $('resetBtn'),
    toast: $('toast'),
    confirmDialog: $('confirmDialog'),
    confirmTitle: $('confirmTitle'),
    confirmText: $('confirmText'),
    confirmOk: $('confirmOk'),
  };

  let auth = loadAuth();
  let state = null;
  let es = null;
  let connected = false;
  let busy = false;
  let busyType = '';
  let settingsBusy = false;
  let pairBusy = false;
  let unpairBusy = false;
  let numbersDirty = false;
  let syncedNumbersText = null;
  let customDraft = null;
  let customDirty = false;
  let customSignature = '';
  let historySignature = '';
  let stageGridBuilt = { count: 0, width: 0 };
  let previewTimer = 0;
  let toastTimer = 0;
  let verifyTimer = 0;
  let lastEventAt = 0;
  let statePollTimer = 0;
  let statePollBusy = false;
  let syncWatchStarted = false;
  let dialogAction = null;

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
    },
  };

  const TEXT_GROUPS = [
    {
      container: 'customTopFields',
      fields: [
        { key: 'brand', label: '品牌名称', max: 24 },
        { key: 'brandSub', label: '品牌副标', max: 24 },
        { key: 'eventTitle', label: '活动标题', max: 24 },
      ],
    },
    {
      container: 'customIdleFields',
      fields: [
        { key: 'idleEmptyEyebrow', label: '未设置眉标', max: 20 },
        { key: 'idleEmptyText', label: '未设置待机大字', max: 20 },
        { key: 'idleEmptySub', label: '未设置提示', max: 60 },
        { key: 'idleReadyEyebrow', label: '就绪眉标', max: 20 },
        { key: 'idleReadyText', label: '就绪待机大字', max: 20 },
        { key: 'idleReadySub', label: '就绪提示', max: 60 },
      ],
    },
    {
      container: 'customDrawFields',
      fields: [
        { key: 'rollingEyebrow', label: '滚动眉标', max: 20 },
        { key: 'rollingSubSingle', label: '单号滚动副标', max: 60 },
        { key: 'rollingSubMulti', label: '多号滚动副标', max: 60 },
        { key: 'rollingSubSequential', label: '挨个滚动副标', max: 60 },
        { key: 'revealedEyebrow', label: '中奖眉标', max: 20 },
        { key: 'revealedSubSingle', label: '单号中奖副标', max: 60 },
        { key: 'revealedSubMulti', label: '多号中奖副标', max: 60 },
        { key: 'revealedSubSequential', label: '挨个中奖副标', max: 60 },
      ],
    },
    {
      container: 'customLabelFields',
      fields: [
        { key: 'pairEyebrow', label: '配对码标题', max: 20 },
        { key: 'pairPath', label: '配对路径', max: 80 },
        { key: 'pairWaiting', label: '等待配对文字', max: 20 },
        { key: 'pairConnected', label: '单台已连接文字', max: 24 },
        { key: 'pairConnectedMulti', label: '多台已连接文字', max: 30 },
        { key: 'statPoolLabel', label: '号码池标签', max: 16 },
        { key: 'statRemainLabel', label: '剩余标签', max: 16 },
        { key: 'statDrawnLabel', label: '已抽标签', max: 16 },
        { key: 'recentLabel', label: '最近中奖标签', max: 20 },
        { key: 'fullscreenEnter', label: '全屏按钮文字', max: 16 },
        { key: 'fullscreenExit', label: '退出全屏文字', max: 16 },
      ],
    },
  ];

  const COLOR_FIELDS = [
    { key: 'bg', label: '页面背景' },
    { key: 'surface', label: '面板背景' },
    { key: 'ink', label: '主文字颜色' },
    { key: 'muted', label: '次要文字颜色' },
    { key: 'accent', label: '强调色' },
  ];

  const COLOR_PRESETS = {
    light: { ...DISPLAY_DEFAULTS.colors },
    dark: { bg: '#0b0c0f', surface: '#1c1c1e', ink: '#f5f5f7', muted: '#a1a1a6', accent: '#e6c17a' },
  };

  const VIS_FIELDS = [
    { key: 'brand', label: '品牌标识' },
    { key: 'title', label: '活动标题' },
    { key: 'pair', label: '配对码卡片' },
    { key: 'eyebrow', label: '状态眉标' },
    { key: 'idleText', label: '待机大字' },
    { key: 'heroSub', label: '副标题提示' },
    { key: 'statPool', label: '号码池统计' },
    { key: 'statRemain', label: '剩余统计' },
    { key: 'statDrawn', label: '已抽统计' },
    { key: 'recent', label: '最近中奖' },
    { key: 'fullscreen', label: '全屏按钮' },
  ];

  const customRefs = {
    texts: {},
    pickers: {},
    hexes: {},
    visBtn: {},
    visText: {},
    presetBtns: [],
  };

  function cloneDisplay(src) {
    return {
      texts: { ...src.texts },
      colors: { ...src.colors },
      visibility: { ...src.visibility },
    };
  }

  function normalizeHexInput(raw) {
    let value = String(raw || '').trim();
    if (!value.startsWith('#')) value = `#${value}`;
    if (/^#[0-9a-fA-F]{6}$/.test(value)) return value.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(value)) {
      const body = value.slice(1).split('').map((ch) => ch + ch).join('');
      return `#${body}`.toUpperCase();
    }
    return null;
  }

  function normalizeClientDisplay(raw) {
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
        const color = normalizeHexInput(src.colors[key]);
        if (color) colors[key] = color.toLowerCase();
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

  function hasCustomDisplay(display) {
    return JSON.stringify(normalizeClientDisplay(display)) !== JSON.stringify(DISPLAY_DEFAULTS);
  }

  function buildCustomControls() {
    TEXT_GROUPS.forEach((group) => {
      const container = $(group.container);
      if (!container) return;
      group.fields.forEach((field) => {
        const label = document.createElement('label');
        label.className = 'custom-field';
        label.htmlFor = `custom_${field.key}`;
        const caption = document.createElement('span');
        caption.className = 'custom-label';
        caption.textContent = field.label;
        const input = document.createElement('input');
        input.type = 'text';
        input.id = `custom_${field.key}`;
        input.className = 'custom-input';
        input.placeholder = field.key === 'pairPath' ? '留空显示当前地址' : '留空不显示';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.maxLength = field.max;
        const commitText = () => {
          customDraft.texts[field.key] = input.value;
          markCustomDirty();
        };
        input.addEventListener('input', commitText);
        input.addEventListener('change', commitText);
        input.addEventListener('compositionend', commitText);
        input.addEventListener('blur', commitText);
        label.append(caption, input);
        container.appendChild(label);
        customRefs.texts[field.key] = input;
      });
    });

    const colorBox = $('customColorFields');
    const presetRow = document.createElement('div');
    presetRow.className = 'color-presets';
    const presetLabel = document.createElement('span');
    presetLabel.className = 'color-presets-label';
    presetLabel.textContent = '预设';
    presetRow.appendChild(presetLabel);
    [['light', '浅色'], ['dark', '深色']].forEach(([key, text]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-chip';
      btn.textContent = text;
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        Object.assign(customDraft.colors, COLOR_PRESETS[key]);
        renderColorInputs();
        markCustomDirty();
      });
      presetRow.appendChild(btn);
      customRefs.presetBtns.push(btn);
    });
    colorBox.appendChild(presetRow);
    COLOR_FIELDS.forEach((field) => {
      const row = document.createElement('div');
      row.className = 'color-row';
      const name = document.createElement('span');
      name.className = 'color-name';
      name.textContent = field.label;
      const control = document.createElement('div');
      control.className = 'color-control';
      const picker = document.createElement('input');
      picker.type = 'color';
      picker.id = `customColor_${field.key}`;
      picker.className = 'color-picker';
      picker.setAttribute('aria-label', `${field.label}颜色`);
      const hex = document.createElement('input');
      hex.type = 'text';
      hex.id = `customHex_${field.key}`;
      hex.className = 'color-hex';
      hex.maxLength = 7;
      hex.autocomplete = 'off';
      hex.spellcheck = false;
      hex.setAttribute('aria-label', `${field.label}色值`);
      const commitPicker = () => {
        const value = normalizeHexInput(picker.value);
        if (!value) return;
        hex.value = value;
        customDraft.colors[field.key] = value.toLowerCase();
        markCustomDirty();
      };
      const commitHex = () => {
        const value = normalizeHexInput(hex.value);
        if (!value) return;
        hex.value = value;
        picker.value = value.toLowerCase();
        customDraft.colors[field.key] = value.toLowerCase();
        markCustomDirty();
      };
      picker.addEventListener('input', commitPicker);
      picker.addEventListener('change', commitPicker);
      hex.addEventListener('input', commitHex);
      hex.addEventListener('change', commitHex);
      hex.addEventListener('blur', () => {
        const value = normalizeHexInput(hex.value);
        if (value) {
          hex.value = value;
          customDraft.colors[field.key] = value.toLowerCase();
          picker.value = value.toLowerCase();
        } else {
          const current = customDraft.colors[field.key];
          hex.value = current.toUpperCase();
          picker.value = current.toLowerCase();
        }
      });
      control.append(picker, hex);
      row.append(name, control);
      colorBox.appendChild(row);
      customRefs.pickers[field.key] = picker;
      customRefs.hexes[field.key] = hex;
    });

    const visBox = $('customVisFields');
    VIS_FIELDS.forEach((field) => {
      const row = document.createElement('div');
      row.className = 'vis-row';
      const copy = document.createElement('div');
      copy.className = 'vis-copy';
      const name = document.createElement('span');
      name.className = 'vis-name';
      name.textContent = field.label;
      const stateText = document.createElement('span');
      stateText.className = 'vis-state';
      copy.append(name, stateText);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `customVis_${field.key}`;
      btn.className = 'switch';
      btn.setAttribute('role', 'switch');
      btn.setAttribute('aria-label', field.label);
      btn.appendChild(document.createElement('span'));
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        customDraft.visibility[field.key] = !customDraft.visibility[field.key];
        updateVisRow(field.key);
        markCustomDirty();
      });
      row.append(copy, btn);
      visBox.appendChild(row);
      customRefs.visBtn[field.key] = btn;
      customRefs.visText[field.key] = stateText;
    });

    renderCustomInputs();
  }

  function updateVisRow(key) {
    const on = Boolean(customDraft.visibility[key]);
    const btn = customRefs.visBtn[key];
    const stateText = customRefs.visText[key];
    if (btn) btn.setAttribute('aria-checked', String(on));
    if (stateText) stateText.textContent = on ? '显示' : '隐藏';
  }

  function renderColorInputs() {
    COLOR_FIELDS.forEach(({ key }) => {
      const color = customDraft.colors[key];
      customRefs.pickers[key].value = color.toLowerCase();
      customRefs.hexes[key].value = color.toUpperCase();
    });
  }

  function renderCustomInputs() {
    Object.keys(customRefs.texts).forEach((key) => {
      customRefs.texts[key].value = customDraft.texts[key] ?? '';
    });
    renderColorInputs();
    VIS_FIELDS.forEach(({ key }) => updateVisRow(key));
  }

  function refreshCustomDirty() {
    const saved = normalizeClientDisplay(state && state.display);
    customDirty = JSON.stringify(customDraft) !== JSON.stringify(saved);
  }

  function updateCustomMeta() {
    if (!dom.customMeta) return;
    if (customDirty) {
      dom.customMeta.textContent = '有未保存修改';
      return;
    }
    dom.customMeta.textContent = hasCustomDisplay(state && state.display) ? '已生效' : '默认样式';
  }

  function markCustomDirty() {
    refreshCustomDirty();
    updateCustomMeta();
    updateControls();
  }

  function syncCustomFromState(display, force) {
    const incoming = normalizeClientDisplay(display);
    const sig = JSON.stringify(incoming);
    if (!force && customDirty) {
      updateCustomMeta();
      return;
    }
    if (!force && sig === customSignature) {
      updateCustomMeta();
      return;
    }
    customSignature = sig;
    customDraft = cloneDisplay(incoming);
    customDirty = false;
    renderCustomInputs();
    updateCustomMeta();
  }

  function resetCustomLocal() {
    customDirty = false;
    customSignature = '';
    customDraft = cloneDisplay(DISPLAY_DEFAULTS);
    renderCustomInputs();
  }

  customDraft = normalizeClientDisplay(null);

  /* ===== 存储 ===== */
  function loadAuth() {
    try {
      const obj = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (obj && obj.sessionId && obj.token) return obj;
    } catch (err) { /* ignore */ }
    return null;
  }

  function saveAuth() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(auth)); } catch (err) { /* ignore */ }
  }

  function clearAuth() {
    auth = null;
    try { localStorage.removeItem(STORE_KEY); } catch (err) { /* ignore */ }
  }

  /* ===== 本机历史存档（自动保存，退出配对后仍可查看） ===== */
  function archiveKey(sessionId, winner) {
    return `${sessionId}|${Number(winner.round) || 0}|${Number(winner.at) || 0}|${String(winner.number)}`;
  }

  function loadArchive() {
    try {
      const obj = JSON.parse(localStorage.getItem(HISTORY_KEY) || 'null');
      if (obj && Array.isArray(obj.entries)) {
        const entries = obj.entries.filter((e) => (
          e && typeof e.key === 'string' && typeof e.number === 'string'
          && typeof e.sessionId === 'string' && Number.isFinite(Number(e.at))
        )).map((e) => ({
          key: e.key,
          sessionId: e.sessionId,
          code: String(e.code || ''),
          number: String(e.number),
          at: Number(e.at) || 0,
          round: Number(e.round) || 0,
          savedAt: Number(e.savedAt) || 0,
        }));
        return { version: 1, entries };
      }
    } catch (err) { /* ignore */ }
    return { version: 1, entries: [] };
  }

  let archive = loadArchive();
  let archiveKeys = new Set();

  function rebuildArchiveKeys() {
    archiveKeys = new Set(archive.entries.map((e) => e.key));
  }

  function saveArchive() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(archive));
      return true;
    } catch (err) {
      archive.entries = archive.entries.slice(-Math.max(50, Math.floor(HISTORY_LIMIT / 2)));
      rebuildArchiveKeys();
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(archive)); } catch (e2) { /* ignore */ }
      return false;
    }
  }

  function archiveWinners(sessionId, code, winners) {
    if (!sessionId || !Array.isArray(winners) || winners.length === 0) return;
    rebuildArchiveKeys();
    let changed = false;
    const now = Date.now();
    winners.forEach((w) => {
      if (!w || w.number === undefined || w.number === null) return;
      const key = archiveKey(sessionId, w);
      if (archiveKeys.has(key)) return;
      archiveKeys.add(key);
      archive.entries.push({
        key,
        sessionId,
        code: String(code || ''),
        number: String(w.number),
        at: Number(w.at) || now,
        round: Number(w.round) || 0,
        savedAt: now,
      });
      changed = true;
    });
    if (!changed) return;
    while (archive.entries.length > HISTORY_LIMIT) archive.entries.shift();
    rebuildArchiveKeys();
    saveArchive();
    renderPairHistory();
  }

  function removeArchivedWinners(sessionId, winners) {
    if (!sessionId || !Array.isArray(winners) || winners.length === 0) return;
    const removeKeys = new Set(winners.map((w) => archiveKey(sessionId, w)));
    const before = archive.entries.length;
    archive.entries = archive.entries.filter((e) => !removeKeys.has(e.key));
    if (archive.entries.length === before) return;
    rebuildArchiveKeys();
    saveArchive();
    renderPairHistory();
  }

  function formatArchiveTime(ms) {
    const d = new Date(Number(ms) || Date.now());
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
      return `${hm}:${pad(d.getSeconds())}`;
    }
    const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (d.getFullYear() === now.getFullYear()) return `${md} ${hm}`;
    return `${d.getFullYear()}-${md} ${hm}`;
  }

  let pairHistorySig = '';

  function renderPairHistory() {
    if (!dom.pairHistoryList) return;
    const entries = archive.entries.slice();
    entries.sort((a, b) => (a.at - b.at) || (a.savedAt - b.savedAt));
    const total = entries.length;
    const sig = `${total}:${total ? entries[total - 1].key : ''}:${total ? archive.entries[0]?.key || '' : ''}`;
    if (sig === pairHistorySig) return;
    pairHistorySig = sig;
    dom.pairHistoryMeta.textContent = `${total} 条`;
    const has = total > 0;
    dom.pairHistoryEmpty.hidden = has;
    dom.pairHistoryList.hidden = !has;
    dom.pairHistoryClear.hidden = !has;
    dom.pairHistoryList.textContent = '';
    if (!has) return;

    const recent = entries.slice(-200).reverse();
    const frag = document.createDocumentFragment();
    recent.forEach((entry, idx) => {
      const ordinal = total - idx;
      const li = document.createElement('li');
      li.className = 'history-item';

      const order = document.createElement('span');
      order.className = 'history-index';
      order.textContent = `#${String(ordinal).padStart(2, '0')}`;

      const num = document.createElement('span');
      num.className = 'history-number';
      num.textContent = entry.number;

      const right = document.createElement('span');
      right.className = 'pair-history-right';
      const time = document.createElement('span');
      time.className = 'history-time';
      time.textContent = formatArchiveTime(entry.at);
      const code = document.createElement('span');
      code.className = 'pair-history-code';
      code.textContent = entry.code ? `配对码 ${entry.code}` : '';
      right.append(time);
      if (entry.code) right.appendChild(code);

      li.append(order, num, right);
      frag.appendChild(li);
    });
    dom.pairHistoryList.appendChild(frag);
    dom.pairHistoryList.scrollTop = 0;
  }

  /* ===== 网络 ===== */
  async function api(path, options = {}) {
    const opts = { method: options.method || 'GET', headers: {}, cache: 'no-store' };
    if (options.auth !== false && auth && auth.token) {
      opts.headers.Authorization = `Bearer ${auth.token}`;
    }
    if (options.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = Number(options.timeoutMs) || 10000;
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
      const e = new Error(err && err.name === 'AbortError' ? '请求超时，请检查网络' : '无法连接服务，请检查网络');
      e.status = 0;
      throw e;
    }
    if (timeoutId) clearTimeout(timeoutId);
    let data = null;
    try { data = await res.json(); } catch (err) { /* ignore */ }
    if (!res.ok) {
      const e = new Error((data && data.error && data.error.message) || '请求失败，请重试');
      e.status = res.status;
      e.code = data && data.error && data.error.code;
      throw e;
    }
    return data;
  }

  function sessionPath(suffix) {
    return `sessions/${encodeURIComponent(auth.sessionId)}/${suffix}`;
  }

  /* ===== 配对视图 / 控制台视图 ===== */
  function setPairError(message) {
    dom.pairError.textContent = message || '';
    dom.pairError.hidden = !message;
  }

  function showPair() {
    dom.pairView.hidden = false;
    dom.consoleView.hidden = true;
    renderPairHistory();
    document.title = '抽奖控制台';
    clearTimeout(verifyTimer);
    verifyTimer = 0;
    stopPreview();
    connected = false;
    updateConnChip();
  }

  function showConsole() {
    dom.pairView.hidden = true;
    dom.consoleView.hidden = false;
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
  }

  function handleExpired() {
    if (es) {
      es.onopen = null;
      es.onerror = null;
      es.close();
      es = null;
    }
    clearTimeout(verifyTimer);
    verifyTimer = 0;
    clearAuth();
    state = null;
    numbersDirty = false;
    syncedNumbersText = null;
    historySignature = '';
    resetCustomLocal();
    showPair();
    setPairError('配对已失效，请重新输入大屏上的配对码');
    window.setTimeout(() => { try { dom.pairInput.focus(); } catch (err) { /* ignore */ } }, 60);
  }

  /* ===== 实时事件流与定时校准 ===== */
  function stateFingerprint(obj) {
    if (!obj) return '';
    const online = obj.online || {};
    return [
      obj.revision ?? 0, obj.updatedAt ?? 0, obj.phase || '', obj.rollSeq ?? 0, obj.drawSeq ?? 0,
      online.screens ?? 0, online.controllers ?? 0,
    ].join('|');
  }

  function maybeReloadForVersion(remoteVersion) {
    if (!CLIENT_VERSION || !remoteVersion || remoteVersion === CLIENT_VERSION) return;
    if (customDirty || numbersDirty || busy || settingsBusy || pairBusy || unpairBusy) return;
    const dialog = $('confirmDialog');
    if (dialog && dialog.hasAttribute('open')) return;
    if (state && state.phase === 'rolling') return;
    window.location.reload();
  }

  function applyRemoteState(next) {
    if (!next) return false;
    if (state) {
      const prevRev = Number(state.revision ?? -1);
      const nextRev = Number(next.revision ?? -1);
      if (nextRev < prevRev) return false;
      if (nextRev === prevRev && Number(next.updatedAt || 0) < Number(state.updatedAt || 0)) return false;
      if (stateFingerprint(next) === stateFingerprint(state)) {
        maybeReloadForVersion(next.version);
        return false;
      }
    }
    maybeReloadForVersion(next.version);
    return applyState(next, false);
  }

  function connectEvents() {
    if (!auth) return;
    if (es) {
      const old = es;
      es = null;
      old.onopen = null;
      old.onerror = null;
      try { old.close(); } catch (err) { /* ignore */ }
    }
    const url = `${API}sessions/${encodeURIComponent(auth.sessionId)}/events?token=${encodeURIComponent(auth.token)}`;
    const source = new EventSource(url);
    es = source;
    lastEventAt = Date.now();

    source.onopen = () => {
      if (es !== source) return;
      lastEventAt = Date.now();
      clearTimeout(verifyTimer);
      verifyTimer = 0;
      setConnected(true);
    };

    source.addEventListener('state', (ev) => {
      if (es !== source) return;
      lastEventAt = Date.now();
      setConnected(true);
      try { applyRemoteState(JSON.parse(ev.data)); } catch (err) { /* ignore malformed frame */ }
    });

    source.addEventListener('ping', () => {
      if (es !== source) return;
      lastEventAt = Date.now();
    });

    source.onerror = () => {
      if (es !== source) return;
      setConnected(false);
      if (!verifyTimer) verifyTimer = window.setTimeout(verifyConnection, 1400);
    };
  }

  async function verifyConnection() {
    verifyTimer = 0;
    if (!auth) return;
    try {
      const data = await api(sessionPath('state'));
      if (!auth) return;
      setConnected(true);
      applyRemoteState(data.state);
      if (eventStreamStuck()) connectEvents();
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        handleExpired();
        return;
      }
      setConnected(false);
      verifyTimer = window.setTimeout(verifyConnection, 2200);
    }
  }

  function eventStreamStuck() {
    if (!es || es.readyState === EventSource.CLOSED) return true;
    return Date.now() - lastEventAt > SSE_STALE_MS;
  }

  function reconnectIfStale() {
    if (!auth) return;
    if (eventStreamStuck()) connectEvents();
  }

  function syncNow() {
    if (!auth || dom.consoleView.hidden) return;
    reconnectIfStale();
    refreshState({ background: true });
  }

  function startSyncWatch() {
    if (syncWatchStarted) return;
    syncWatchStarted = true;
    statePollTimer = window.setInterval(() => {
      if (document.hidden || !auth || dom.consoleView.hidden) return;
      reconnectIfStale();
      refreshState({ background: true });
    }, STATE_POLL_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) syncNow();
    });
    window.addEventListener('focus', syncNow);
    window.addEventListener('online', syncNow);
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) syncNow();
    });
  }

  function setConnected(value) {
    connected = Boolean(value);
    updateConnChip();
    updateControls();
  }

  function updateConnChip() {
    dom.connChip.classList.toggle('is-off', !connected);
    dom.connText.textContent = connected ? '已连接' : '连接中断';
  }

  /* ===== 启动 ===== */
  async function boot() {
    rebuildArchiveKeys();
    renderPairHistory();
    buildCustomControls();
    bindEvents();
    if (auth && auth.sessionId && auth.token) {
      try {
        const data = await api(sessionPath('state'));
        showConsole();
        applyState(data.state, true);
        setConnected(true);
        connectEvents();
        startSyncWatch();
        return;
      } catch (err) {
        if ([401, 403, 404].includes(err.status)) {
          clearAuth();
          showPair();
          setPairError('配对已失效，请重新输入大屏上的配对码');
          return;
        }
        showPair();
        toast('网络暂不可用，请稍后重试');
        return;
      }
    }
    showPair();
  }

  /* ===== 渲染 ===== */
  function currentNumbers(obj) {
    if (!obj) return [];
    const cur = obj.current;
    if (Array.isArray(cur)) return cur.map(String);
    if (cur === null || cur === undefined || cur === '') return [];
    return [String(cur)];
  }

  function roundOf(obj) {
    if (!obj) return 0;
    return Number(obj.roundCount ?? obj.drawSeq ?? 0) || 0;
  }

  function controlVisualMode(st) {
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

  function applyState(next, initial) {
    if (!next) return false;
    if (!initial && state) {
      const prevRev = Number(state.revision ?? -1);
      const nextRev = Number(next.revision ?? -1);
      if (nextRev < prevRev) return false;
      if (nextRev === prevRev && Number(next.updatedAt || 0) < Number(state.updatedAt || 0)) return false;
    }
    maybeReloadForVersion(next.version);
    const prev = state;
    const prevPhase = prev ? prev.phase : null;
    const prevCurrent = currentNumbers(prev);
    const prevRound = roundOf(prev);
    const nextCurrent = currentNumbers(next);
    state = next;
    archiveWinners(
      next.id || (auth && auth.sessionId),
      next.code || (auth && auth.code),
      next.winners || []
    );
    updateShareCard(next);

    document.title = `${next.title || '幸运抽奖'} · 控制台`;
    dom.stageCard.dataset.phase = next.phase;
    dom.stageMeta.textContent = `号码池 ${next.poolCount} · 剩余 ${next.eligibleCount}`;

    let status = '待抽奖';
    if (next.phase === 'rolling') status = '滚动中';
    else if (next.phase === 'revealed') status = '已揭晓';
    else if (next.poolCount === 0) status = '待设置';
    dom.stageStatus.textContent = status;

    const sequential = next.revealMode === 'sequential';
    if (next.phase === 'rolling') {
      stopPreview();
      const count = Math.max(1, Number(next.drawCount) || 1);
      const total = sequential ? Math.max(1, Number(next.roundTarget) || count) : count;
      const width = Math.max(1, Number(next.width) || 3);
      if (total > 1) {
        dom.stageNumber.classList.remove('is-muted', 'is-rolling', 'is-winner');
        const frozen = sequential ? nextCurrent.slice(0, total) : [];
        const sig = `roll|${next.rollSeq}|${total}|${width}|${sequential ? frozen.join(',') : ''}`;
        if (dom.stageGrid.dataset.sig !== sig || dom.stageGrid.hidden) {
          buildStageGrid(total, width, 'rolling', frozen);
          dom.stageGrid.dataset.sig = sig;
        }
        startGridPreview(width);
        if (sequential) {
          dom.stageCaption.textContent = frozen.length > 0
            ? `挨个抽取 · 已暂停 ${frozen.length}/${total} 个`
            : `挨个抽取 · 共 ${total} 个`;
        } else {
          dom.stageCaption.textContent = `同时抽取 ${total} 个号码`;
        }
      } else {
        dom.stageGrid.hidden = true;
        dom.stageGrid.textContent = '';
        dom.stageGrid.dataset.sig = '';
        stageGridBuilt = { count: 0, width: 0 };
        dom.stageNumber.hidden = false;
        dom.stageNumber.classList.remove('is-muted', 'is-winner');
        dom.stageNumber.classList.add('is-rolling');
        applyNumberFont(width);
        startPreview(width);
        if (sequential) {
          dom.stageCaption.textContent = '挨个抽取 · 1/1 个';
        } else {
          dom.stageCaption.textContent = `第 ${roundOf(next) || 1} 次抽取`;
        }
      }
    } else {
      stopPreview();
      dom.stageNumber.classList.remove('is-rolling', 'is-winner');
      if (next.phase === 'revealed' && nextCurrent.length > 0) {
        if (nextCurrent.length > 1) {
          const width = Math.max(1, ...nextCurrent.map((n) => n.length));
          const sig = `final|${next.rollSeq}|${roundOf(next)}|${nextCurrent.join(',')}`;
          dom.stageNumber.hidden = true;
          if (dom.stageGrid.dataset.sig !== sig || dom.stageGrid.hidden) {
            buildStageGrid(nextCurrent.length, width, 'final', nextCurrent);
            dom.stageGrid.dataset.sig = sig;
          }
          if (sequential) {
            const total = Math.max(nextCurrent.length, Number(next.roundTarget) || 0);
            dom.stageCaption.textContent = `第 ${roundOf(next) || 1} 次抽取 · ${nextCurrent.length}/${total} 个`;
          } else {
            dom.stageCaption.textContent = `第 ${roundOf(next) || 1} 次抽取 · ${nextCurrent.length} 个号码`;
          }
        } else {
          const num = sequential ? nextCurrent[nextCurrent.length - 1] : nextCurrent[0];
          dom.stageGrid.hidden = true;
          dom.stageGrid.textContent = '';
          dom.stageGrid.dataset.sig = '';
          stageGridBuilt = { count: 0, width: 0 };
          dom.stageNumber.hidden = false;
          dom.stageNumber.classList.remove('is-muted');
          dom.stageNumber.textContent = num;
          applyNumberFont(num.length);
          if (initial || prevPhase !== 'revealed' || prevCurrent.length !== 1 || prevCurrent[0] !== num || prevRound !== roundOf(next)) {
            dom.stageNumber.classList.remove('is-winner');
            void dom.stageNumber.offsetWidth;
            dom.stageNumber.classList.add('is-winner');
          }
          if (sequential) {
            const total = Math.max(nextCurrent.length, Number(next.roundTarget) || 0);
            dom.stageCaption.textContent = `第 ${roundOf(next) || 1} 次抽取 · ${nextCurrent.length}/${total} 个`;
          } else {
            dom.stageCaption.textContent = `第 ${roundOf(next) || 1} 次抽取`;
          }
        }
      } else {
        dom.stageGrid.hidden = true;
        dom.stageGrid.textContent = '';
        dom.stageGrid.dataset.sig = '';
        stageGridBuilt = { count: 0, width: 0 };
        dom.stageNumber.hidden = false;
        dom.stageNumber.classList.add('is-muted');
        dom.stageNumber.textContent = '· · ·';
        dom.stageNumber.style.fontSize = '';
        dom.stageCaption.textContent = next.poolCount === 0 ? '等待号码池设置' : '准备就绪';
      }
    }

    dom.repeatSwitch.setAttribute('aria-checked', String(Boolean(next.allowRepeat)));
    dom.repeatState.textContent = next.allowRepeat ? '已开启' : '已关闭';

    if (!numbersDirty) {
      const text = next.numbersText || '';
      if (dom.numbersInput.value !== text) dom.numbersInput.value = text;
      hideNumbersError();
      syncQuickFromSaved(text);
    }

    renderHistory(next.winners || []);
    syncCustomFromState(next.display, Boolean(initial));
    updateControls();
    return true;
  }

  function formatPairCode(code) {
    const digits = String(code || '').replace(/\D/g, '');
    if (digits.length === 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
    return digits || '··· ···';
  }

  function updateShareCard(st) {
    if (!dom.shareCode) return;
    const code = (st && st.code) || (auth && auth.code) || '';
    dom.shareCode.textContent = formatPairCode(code);
    const online = (st && st.online) || {};
    const controllers = Math.max(1, Number(online.controllers) || 1);
    dom.shareCount.textContent = `${controllers} 台已连接`;
  }

  async function copyPairCode() {
    const code = String((state && state.code) || (auth && auth.code) || '').replace(/\D/g, '');
    if (!code) return;
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(code);
        ok = true;
      }
    } catch (err) { /* fallback below */ }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try {
        ta.select();
        ok = document.execCommand('copy');
      } catch (err) { ok = false; }
      ta.remove();
    }
    toast(ok ? '配对码已复制' : '请手动记录配对码');
  }

  function applyNumberFont(width) {
    if (width > 7) dom.stageNumber.style.fontSize = 'clamp(25px, 6.8vw, 44px)';
    else if (width > 5) dom.stageNumber.style.fontSize = 'clamp(36px, 10vw, 56px)';
    else if (width > 4) dom.stageNumber.style.fontSize = 'clamp(48px, 13vw, 68px)';
    else dom.stageNumber.style.fontSize = '';
  }

  function randomDigits(width) {
    let out = '';
    for (let i = 0; i < width; i += 1) out += String(Math.floor(Math.random() * 10));
    return out;
  }

  function controlColumns(count) {
    if (count <= 2) return count;
    if (count === 3) return 3;
    if (count === 4) return 2;
    if (count <= 6) return 3;
    if (count === 7 || count === 8) return 4;
    if (count === 9) return 3;
    if (count <= 16) return 4;
    return 5;
  }

  function layoutStageGrid() {
    const count = stageGridBuilt.count;
    const digits = stageGridBuilt.width;
    if (!count || !digits) return;
    const availW = Math.max(160, dom.stageGrid.clientWidth || (window.innerWidth - 76));
    const availH = 190;
    const cols = controlColumns(count);
    const rows = Math.ceil(count / cols);
    const fontW = (availW - (cols - 1) * 10) / (cols * digits * 0.68);
    const fontH = (availH - (rows - 1) * 8) / (rows * 1.12);
    const font = Math.max(14, Math.min(fontW, fontH, 46));
    dom.stageGrid.style.fontSize = `${font.toFixed(2)}px`;
    dom.stageGrid.style.gridTemplateColumns = `repeat(${cols}, max-content)`;
  }

  function buildStageGrid(count, digits, mode, numbers) {
    const frozen = mode === 'rolling' && Array.isArray(numbers) ? Math.min(count, numbers.length) : 0;
    stageGridBuilt = { count, width: digits, frozen };
    dom.stageNumber.hidden = true;
    dom.stageGrid.hidden = false;
    dom.stageGrid.textContent = '';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const item = document.createElement('span');
      if (mode === 'final') {
        item.className = 'stage-grid-item is-winner';
        item.textContent = String(numbers[i] ?? '');
        item.style.setProperty('--i', String(i));
      } else if (i < frozen) {
        item.className = 'stage-grid-item is-locked';
        item.textContent = String(numbers[i] ?? '');
      } else {
        item.className = 'stage-grid-item is-rolling';
        item.textContent = randomDigits(digits);
      }
      frag.appendChild(item);
    }
    dom.stageGrid.appendChild(frag);
    layoutStageGrid();
  }

  function startPreview(width) {
    stopPreview();
    const tick = () => { dom.stageNumber.textContent = randomDigits(width); };
    tick();
    previewTimer = window.setInterval(tick, 55);
  }

  function startGridPreview(width) {
    stopPreview();
    const tick = () => {
      const cells = dom.stageGrid.querySelectorAll('.stage-grid-item');
      const start = stageGridBuilt.frozen || 0;
      for (let i = start; i < cells.length; i += 1) cells[i].textContent = randomDigits(width);
    };
    tick();
    previewTimer = window.setInterval(tick, 55);
  }

  function stopPreview() {
    if (previewTimer) {
      clearInterval(previewTimer);
      previewTimer = 0;
    }
  }

  function renderHistory(winners) {
    const last = winners.length ? winners[winners.length - 1] : null;
    const signature = `${winners.length}:${last ? `${last.at}:${last.number}` : ''}`;
    dom.historyMeta.textContent = `${winners.length} 条`;
    if (signature === historySignature) return;
    historySignature = signature;

    const has = winners.length > 0;
    dom.historyEmpty.hidden = has;
    dom.historyList.hidden = !has;
    dom.historyList.textContent = '';
    if (!has) return;

    const recent = winners.slice(-200).reverse();
    const frag = document.createDocumentFragment();
    recent.forEach((winner, idx) => {
      const ordinal = winners.length - idx;
      const li = document.createElement('li');
      li.className = 'history-item';

      const order = document.createElement('span');
      order.className = 'history-index';
      order.textContent = `#${String(ordinal).padStart(2, '0')}`;

      const num = document.createElement('span');
      num.className = 'history-number';
      num.textContent = String(winner.number);

      const time = document.createElement('span');
      time.className = 'history-time';
      time.textContent = formatTime(winner.at);

      li.append(order, num, time);
      frag.appendChild(li);
    });
    dom.historyList.appendChild(frag);
    dom.historyList.scrollTop = 0;
  }

  function formatTime(ms) {
    const d = new Date(Number(ms) || Date.now());
    return [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
  }

  function hideNumbersError() {
    dom.numbersError.textContent = '';
    dom.numbersError.hidden = true;
  }

  function showNumbersError(message) {
    dom.numbersError.textContent = message || '';
    dom.numbersError.hidden = !message;
  }

  function hideQuickError() {
    dom.quickError.textContent = '';
    dom.quickError.hidden = true;
  }

  function showQuickError(message) {
    dom.quickError.textContent = message || '';
    dom.quickError.hidden = !message;
  }

  function syncQuickFromSaved(text) {
    const saved = String(text || '').trim();
    if (syncedNumbersText === saved) return;
    syncedNumbersText = saved;
    const range = /^(\d+)\s*[-~—–至]\s*(\d+)$/.exec(saved);
    const single = /^(\d+)$/.exec(saved);
    if (range) {
      dom.quickStart.value = range[1];
      dom.quickEnd.value = range[2];
    } else if (single) {
      dom.quickStart.value = single[1];
      dom.quickEnd.value = single[1];
    } else {
      dom.quickStart.value = '';
      dom.quickEnd.value = '';
    }
    hideQuickError();
  }

  function sanitizeQuickInput(input) {
    const digits = input.value.replace(/\D/g, '').slice(0, 12);
    if (digits !== input.value) input.value = digits;
  }

  function generateQuickRange() {
    if (!state || !connected || busy || settingsBusy || state.phase === 'rolling') return;
    hideQuickError();
    const startRaw = dom.quickStart.value.replace(/\D/g, '');
    const endRaw = dom.quickEnd.value.replace(/\D/g, '');
    if (!startRaw || !endRaw) {
      showQuickError('请输入起始号码和结束号码');
      return;
    }
    if (startRaw.length > 12 || endRaw.length > 12) {
      showQuickError('号码位数不能超过 12 位');
      return;
    }
    const startNum = BigInt(startRaw);
    const endNum = BigInt(endRaw);
    if (startNum > endNum) {
      showQuickError('起始号码不能大于结束号码');
      return;
    }
    const total = endNum - startNum + 1n;
    if (total > 5000n) {
      showQuickError('单次生成的号码不能超过 5000 个');
      return;
    }
    const width = Math.max(startRaw.length, endRaw.length);
    const start = startRaw.padStart(width, '0');
    const end = endRaw.padStart(width, '0');
    const text = startNum === endNum ? start : `${start}-${end}`;
    dom.quickStart.value = start;
    dom.quickEnd.value = end;
    dom.numbersInput.value = text;
    numbersDirty = text !== ((state && state.numbersText) || '');
    hideNumbersError();
    updateControls();
    if (!numbersDirty) {
      toast('号码池已是该区间');
    } else {
      toast(`已生成 ${Number(total)} 个号码，点击保存号码生效`);
    }
  }

  function updateControls() {
    if (!state) return;
    const rolling = state.phase === 'rolling';
    const disabled = !connected;
    const drawCount = Math.max(1, Number(state.drawCount) || 1);
    const eligible = Math.max(0, Number(state.eligibleCount) || 0);
    const sequential = state.revealMode === 'sequential';
    const roundTarget = Math.max(0, Number(state.roundTarget) || 0);
    const partialRound = Boolean(state.partialRound)
      || (sequential && state.phase === 'revealed' && roundTarget > 0
        && currentNumbers(state).length > 0 && currentNumbers(state).length < roundTarget);
    const needNow = partialRound ? Math.max(0, roundTarget - currentNumbers(state).length) : drawCount;
    const notEnough = needNow > eligible;

    dom.modeTogether.setAttribute('aria-checked', String(!sequential));
    dom.modeSequential.setAttribute('aria-checked', String(sequential));
    dom.modeState.textContent = sequential ? '每次暂停锁定一个号码' : '同时揭晓全部号码';

    dom.drawBtn.classList.toggle('is-busy', busy);
    if (busy) {
      dom.drawBtn.disabled = true;
      dom.drawBtnText.textContent = busyType === 'pause'
        ? (sequential ? '正在暂停…' : '正在揭晓…')
        : '正在开始…';
    } else if (disabled) {
      dom.drawBtn.disabled = true;
      dom.drawBtnText.textContent = '连接中断';
    } else if (rolling) {
      dom.drawBtn.disabled = false;
      if (sequential) {
        const total = Math.max(1, roundTarget || drawCount);
        const locked = Math.min(total, Math.max(
          Number(state.roundDrawn) || 0,
          currentNumbers(state).length
        ));
        dom.drawBtnText.textContent = total > 1 ? `暂停第 ${locked + 1}/${total} 个` : '暂停并揭晓';
      } else {
        dom.drawBtnText.textContent = '暂停并揭晓';
      }
    } else if (eligible <= 0) {
      dom.drawBtn.disabled = true;
      dom.drawBtnText.textContent = state.poolCount === 0 ? '等待设置号码' : '号码已抽完';
    } else if (notEnough) {
      dom.drawBtn.disabled = true;
      dom.drawBtnText.textContent = '可抽号码不足';
    } else if (sequential && partialRound) {
      dom.drawBtn.disabled = false;
      dom.drawBtnText.textContent = '继续完成本轮';
    } else {
      dom.drawBtn.disabled = false;
      dom.drawBtnText.textContent = sequential
        ? (state.phase === 'revealed' ? '再抽一次' : '开始挨个抽奖')
        : (state.phase === 'revealed' ? '再抽一次' : '开始抽奖');
    }

    const lockSettings = disabled || rolling || settingsBusy || busy || partialRound;
    dom.modeTogether.disabled = lockSettings;
    dom.modeSequential.disabled = lockSettings;
    dom.numbersInput.disabled = lockSettings;
    dom.quickStart.disabled = lockSettings;
    dom.quickEnd.disabled = lockSettings;
    dom.quickGenerateBtn.disabled = lockSettings;
    dom.saveNumbersBtn.disabled = lockSettings || !numbersDirty;
    dom.repeatSwitch.disabled = lockSettings;
    dom.numbersMeta.textContent = numbersDirty ? '有未保存修改' : `${state.poolCount} 个号码`;

    dom.batchValue.textContent = String(drawCount);
    const batchWarn = !rolling && state.poolCount > 0 && notEnough;
    dom.batchState.classList.toggle('is-warn', batchWarn);
    if (batchWarn) {
      dom.batchState.textContent = partialRound
        ? `还需 ${needNow} 个，当前仅剩 ${eligible} 个`
        : `可抽号码不足，当前仅剩 ${eligible} 个`;
    } else if (sequential) {
      const pool = Math.max(0, Number(state.poolCount) || 0);
      dom.batchState.textContent = pool < drawCount
        ? '号码池数量少于抽取数量'
        : (drawCount > 1 ? `挨个暂停，共 ${drawCount} 个号码` : '单号抽取');
    } else {
      dom.batchState.textContent = drawCount > 1 ? `${drawCount} 个号码同时揭晓` : '单号抽取';
    }
    dom.batchMinus.disabled = lockSettings || drawCount <= 1;
    dom.batchPlus.disabled = lockSettings || drawCount >= MAX_DRAW_COUNT;

    dom.undoBtn.disabled = disabled || busy || rolling || state.winners.length === 0;
    const hasWork = state.winners.length > 0 || state.phase !== 'idle' || currentNumbers(state).length > 0;
    dom.resetBtn.disabled = disabled || busy || !hasWork;

    Object.keys(customRefs.texts).forEach((key) => { customRefs.texts[key].disabled = lockSettings; });
    COLOR_FIELDS.forEach(({ key }) => {
      customRefs.pickers[key].disabled = lockSettings;
      customRefs.hexes[key].disabled = lockSettings;
    });
    VIS_FIELDS.forEach(({ key }) => { customRefs.visBtn[key].disabled = lockSettings; });
    customRefs.presetBtns.forEach((btn) => { btn.disabled = lockSettings; });
    dom.resetCustomBtn.disabled = lockSettings;
    dom.saveCustomBtn.disabled = lockSettings;
    updateCustomMeta();
  }

  /* ===== 操作 ===== */
  async function performAction(type, extra = {}, busyLabel = type) {
    if (busy || !auth) return null;
    busy = true;
    busyType = busyLabel;
    updateControls();
    try {
      const data = await api(sessionPath('action'), {
        method: 'POST',
        body: { type, ...extra },
      });
      applyState(data.state);
      return data.state;
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        handleExpired();
        return null;
      }
      toast(err.message || '操作失败，请重试');
      if (err.status === 409) refreshState();
      return null;
    } finally {
      busy = false;
      busyType = '';
      updateControls();
    }
  }

  async function refreshState(options = {}) {
    if (!auth || statePollBusy) return;
    statePollBusy = true;
    const sid = auth.sessionId;
    try {
      const data = await api(sessionPath('state'));
      if (!auth || auth.sessionId !== sid) return;
      setConnected(true);
      clearTimeout(verifyTimer);
      verifyTimer = 0;
      applyRemoteState(data.state);
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        handleExpired();
      } else if (!options.background) {
        setConnected(false);
      }
    } finally {
      statePollBusy = false;
    }
  }

  async function onDrawClick() {
    if (!state || !connected || busy) return;
    const type = state.phase === 'rolling' ? 'pause' : 'start';
    await performAction(type, {}, type);
  }

  async function saveNumbers() {
    if (!state || !connected || settingsBusy || busy) return;
    if (!numbersDirty) return;
    settingsBusy = true;
    hideNumbersError();
    updateControls();
    try {
      const data = await api(sessionPath('action'), {
        method: 'POST',
        body: { type: 'updateSettings', numbersText: dom.numbersInput.value },
      });
      numbersDirty = false;
      syncedNumbersText = null;
      const applied = applyState(data.state);
      if (!applied && state) {
        const text = state.numbersText || '';
        if (dom.numbersInput.value !== text) dom.numbersInput.value = text;
        hideNumbersError();
        syncQuickFromSaved(text);
        updateControls();
      }
      toast(data.state.poolCount > 0 ? `已保存 ${data.state.poolCount} 个号码` : '号码池已清空');
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        handleExpired();
        return;
      }
      if (err.status === 400) {
        showNumbersError(err.message);
      } else if (err.status === 409) {
        showNumbersError(err.message);
        refreshState();
      } else {
        toast(err.message || '保存失败，请重试');
      }
    } finally {
      settingsBusy = false;
      updateControls();
    }
  }

  async function toggleRepeat() {
    if (!state || !connected || settingsBusy || busy || state.phase === 'rolling') return;
    settingsBusy = true;
    updateControls();
    try {
      const data = await api(sessionPath('action'), {
        method: 'POST',
        body: { type: 'updateSettings', allowRepeat: !state.allowRepeat },
      });
      applyState(data.state);
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        handleExpired();
        return;
      }
      toast(err.message || '设置失败，请重试');
      if (err.status === 409) refreshState();
    } finally {
      settingsBusy = false;
      updateControls();
    }
  }

  async function changeRevealMode(mode) {
    if (!state || !connected || settingsBusy || busy || state.phase === 'rolling') return;
    if (mode !== 'together' && mode !== 'sequential') return;
    if ((state.revealMode || 'together') === mode) return;
    settingsBusy = true;
    updateControls();
    try {
      const data = await api(sessionPath('action'), {
        method: 'POST',
        body: { type: 'updateSettings', revealMode: mode },
      });
      applyState(data.state);
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        handleExpired();
        return;
      }
      toast(err.message || '设置失败，请重试');
      if (err.status === 409) refreshState();
    } finally {
      settingsBusy = false;
      updateControls();
    }
  }

  async function changeDrawCount(delta) {
    if (!state || !connected || settingsBusy || busy || state.phase === 'rolling') return;
    const current = Math.max(1, Number(state.drawCount) || 1);
    const target = Math.max(1, Math.min(MAX_DRAW_COUNT, current + delta));
    if (target === current) return;
    settingsBusy = true;
    updateControls();
    try {
      const data = await api(sessionPath('action'), {
        method: 'POST',
        body: { type: 'updateSettings', drawCount: target },
      });
      applyState(data.state);
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        handleExpired();
        return;
      }
      toast(err.message || '设置失败，请重试');
      if (err.status === 409) refreshState();
    } finally {
      settingsBusy = false;
      updateControls();
    }
  }

  function collectCustomInputs() {
    TEXT_GROUPS.forEach((group) => {
      group.fields.forEach((field) => {
        const input = customRefs.texts[field.key];
        if (input) customDraft.texts[field.key] = input.value;
      });
    });
    COLOR_FIELDS.forEach(({ key }) => {
      const hex = customRefs.hexes[key];
      const picker = customRefs.pickers[key];
      let value = null;
      if (hex) value = normalizeHexInput(hex.value);
      if (!value && picker) value = normalizeHexInput(picker.value);
      if (value) customDraft.colors[key] = value.toLowerCase();
    });
  }

  async function saveCustomSettings() {
    if (!state || !connected || settingsBusy || busy || state.phase === 'rolling') return;
    collectCustomInputs();
    refreshCustomDirty();
    if (!customDirty) {
      updateCustomMeta();
      updateControls();
      toast('大屏设置未发生变化');
      return;
    }
    settingsBusy = true;
    updateControls();
    try {
      const data = await api(sessionPath('action'), {
        method: 'POST',
        body: { type: 'updateSettings', display: cloneDisplay(customDraft) },
      });
      customDirty = false;
      customSignature = '';
      const applied = applyState(data.state);
      if (!applied) syncCustomFromState((state || data.state).display, false);
      toast('大屏设置已保存');
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        handleExpired();
        return;
      }
      toast(err.message || '保存失败，请重试');
      if (err.status === 409) refreshState();
    } finally {
      settingsBusy = false;
      updateControls();
    }
  }

  function resetCustomDraft() {
    if (!state || !connected || settingsBusy || busy || state.phase === 'rolling') return;
    customDraft = cloneDisplay(DISPLAY_DEFAULTS);
    renderCustomInputs();
    refreshCustomDirty();
    updateCustomMeta();
    updateControls();
    toast(customDirty ? '已恢复默认，点击保存生效' : '当前已是默认样式');
  }

  async function onUndo() {
    if (!state || state.phase === 'rolling' || state.winners.length === 0) return;
    const sid = auth && auth.sessionId;
    const before = (state.winners || []).slice();
    const result = await performAction('undo', {}, 'pause');
    if (result && sid) {
      const afterKeys = new Set((result.winners || []).map((w) => archiveKey(sid, w)));
      const removed = before.filter((w) => !afterKeys.has(archiveKey(sid, w)));
      removeArchivedWinners(sid, removed);
      toast('已撤销上一次中奖');
    }
  }

  function openConfirm(opts) {
    dom.confirmTitle.textContent = opts.title;
    dom.confirmText.textContent = opts.text;
    dom.confirmOk.textContent = opts.ok;
    dom.confirmOk.classList.toggle('btn-danger-solid', Boolean(opts.danger));
    dom.confirmOk.classList.toggle('btn-primary', !opts.danger);
    dialogAction = opts.onConfirm || null;
    dom.confirmDialog.returnValue = '';
    if (typeof dom.confirmDialog.showModal === 'function') {
      dom.confirmDialog.showModal();
    } else if (window.confirm(`${opts.title}\n${opts.text}`)) {
      const act = dialogAction;
      dialogAction = null;
      if (act) act();
    }
  }

  async function exitPairing() {
    if (unpairBusy || !auth) return;
    unpairBusy = true;
    dom.unpairBtn.disabled = true;
    let leave = false;
    try {
      await api(sessionPath('unpair'), { method: 'POST', body: {} });
      leave = true;
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) {
        leave = true;
      } else {
        toast(err.message || '退出失败，请重试');
      }
    } finally {
      unpairBusy = false;
      dom.unpairBtn.disabled = false;
    }
    if (leave) {
      disconnectAndPair();
      toast('已退出配对');
    }
  }

  function disconnectAndPair() {
    if (es) {
      es.onopen = null;
      es.onerror = null;
      es.close();
      es = null;
    }
    clearTimeout(verifyTimer);
    verifyTimer = 0;
    lastEventAt = 0;
    clearAuth();
    state = null;
    numbersDirty = false;
    syncedNumbersText = null;
    historySignature = '';
    resetCustomLocal();
    dom.pairInput.value = '';
    setPairError('');
    showPair();
    window.setTimeout(() => { try { dom.pairInput.focus(); } catch (err) { /* ignore */ } }, 60);
  }

  function toast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      dom.toast.classList.remove('is-visible');
    }, 2400);
  }

  /* ===== 事件绑定 ===== */
  function bindEvents() {
    dom.pairInput.addEventListener('input', () => {
      const digits = dom.pairInput.value.replace(/\D/g, '').slice(0, 6);
      if (digits !== dom.pairInput.value) dom.pairInput.value = digits;
      setPairError('');
    });

    dom.pairForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (pairBusy) return;
      const code = dom.pairInput.value.replace(/\D/g, '');
      if (!/^\d{6}$/.test(code)) {
        setPairError('请输入 6 位配对码');
        try { dom.pairInput.focus(); } catch (err) { /* ignore */ }
        return;
      }
      pairBusy = true;
      dom.pairBtn.disabled = true;
      dom.pairBtn.textContent = '连接中…';
      setPairError('');
      try {
        const data = await api('pair', { method: 'POST', body: { code }, auth: false });
        auth = { sessionId: data.sessionId, token: data.token, code: data.code };
        saveAuth();
        dom.pairInput.value = '';
        dom.pairInput.blur();
        numbersDirty = false;
        syncedNumbersText = null;
        historySignature = '';
        resetCustomLocal();
        showConsole();
        applyState(data.state, true);
        setConnected(true);
        connectEvents();
        startSyncWatch();
      } catch (err) {
        setPairError(err.message || '连接失败，请重试');
        if (err.status === 0) toast('网络暂不可用，请稍后重试');
      } finally {
        pairBusy = false;
        dom.pairBtn.disabled = false;
        dom.pairBtn.textContent = '连接大屏';
      }
    });

    dom.drawBtn.addEventListener('click', onDrawClick);

    dom.quickStart.addEventListener('input', () => {
      sanitizeQuickInput(dom.quickStart);
      hideQuickError();
    });
    dom.quickEnd.addEventListener('input', () => {
      sanitizeQuickInput(dom.quickEnd);
      hideQuickError();
    });
    dom.quickForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      generateQuickRange();
    });

    dom.numbersInput.addEventListener('input', () => {
      numbersDirty = dom.numbersInput.value !== ((state && state.numbersText) || '');
      hideNumbersError();
      updateControls();
    });

    dom.saveNumbersBtn.addEventListener('click', saveNumbers);
    dom.repeatSwitch.addEventListener('click', toggleRepeat);
    dom.modeTogether.addEventListener('click', () => changeRevealMode('together'));
    dom.modeSequential.addEventListener('click', () => changeRevealMode('sequential'));
    dom.batchMinus.addEventListener('click', () => changeDrawCount(-1));
    dom.batchPlus.addEventListener('click', () => changeDrawCount(1));
    dom.undoBtn.addEventListener('click', onUndo);
    dom.saveCustomBtn.addEventListener('click', saveCustomSettings);
    dom.resetCustomBtn.addEventListener('click', resetCustomDraft);

    dom.resetBtn.addEventListener('click', () => {
      if (!state || busy) return;
      openConfirm({
        title: '重置本轮？',
        text: '中奖记录将被清空，号码池保持不变。',
        ok: '确认重置',
        danger: true,
        onConfirm: async () => {
          const result = await performAction('reset', {}, 'pause');
          if (result) toast('本轮已重置');
        },
      });
    });

    dom.copyCodeBtn.addEventListener('click', copyPairCode);

    dom.pairHistoryClear.addEventListener('click', () => {
      if (!archive.entries.length) return;
      openConfirm({
        title: '清空历史记录？',
        text: '将清除本机保存的全部抽奖历史，操作不可恢复。',
        ok: '确认清空',
        danger: true,
        onConfirm: () => {
          archive = { version: 1, entries: [] };
          rebuildArchiveKeys();
          saveArchive();
          renderPairHistory();
          toast('历史记录已清空');
        },
      });
    });

    dom.unpairBtn.addEventListener('click', () => {
      if (unpairBusy) return;
      openConfirm({
        title: '退出配对？',
        text: '退出后当前手机将断开与大屏的连接，其他已配对手机不受影响。历史记录会自动保存在本机，可随时查看。',
        ok: '确认退出',
        danger: true,
        onConfirm: exitPairing,
      });
    });

    dom.confirmDialog.addEventListener('close', () => {
      const action = dialogAction;
      dialogAction = null;
      if (dom.confirmDialog.returnValue === 'confirm' && action) action();
    });

    dom.confirmDialog.addEventListener('click', (ev) => {
      if (ev.target !== dom.confirmDialog) return;
      const rect = dom.confirmDialog.getBoundingClientRect();
      const outside = ev.clientX < rect.left || ev.clientX > rect.right
        || ev.clientY < rect.top || ev.clientY > rect.bottom;
      if (outside) dom.confirmDialog.close('cancel');
    });

    window.addEventListener('resize', () => {
      if (!dom.stageGrid.hidden) layoutStageGrid();
    });

    window.addEventListener('pagehide', () => {
      if (es) es.close();
    });
  }

  boot();
})();