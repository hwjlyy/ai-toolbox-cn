/* ai-toolbox-cn 前端逻辑（原创）：账号档案、API 检测、Token 计算、导航。数据只存 localStorage。 */
(function () {
  'use strict';
  var Core = window.AiToolboxCore;
  var PROFILE_KEY = 'ai-toolbox-cn-profiles-v1';
  var API_KEY_STORE = 'ai-toolbox-cn-api-v1';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2600);
  }
  function uid() { return 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }

  /* ---------- 标签切换 ---------- */
  $('tabs').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('active', b === btn); });
    ['accounts', 'api', 'token', 'nav'].forEach(function (t) {
      $('panel-' + t).classList.toggle('hidden', t !== btn.dataset.tab);
    });
  });

  /* ---------- 账号档案 ---------- */
  function loadProfiles() {
    try {
      var raw = localStorage.getItem(PROFILE_KEY);
      if (raw) { var arr = JSON.parse(raw); if (Array.isArray(arr)) return arr; }
    } catch (e) { /* 损坏则重新开始 */ }
    var now = Date.now();
    return [
      { id: uid(), platform: 'antigravity', account: 'zhangsan@example.com', plan: '免费版（示例）',
        resetAt: new Date(now - 3600e3).toISOString(), expiresAt: '', note: '示例账号，额度已重置，可删除' },
      { id: uid(), platform: 'cursor', account: 'lisi@example.com', plan: 'Pro（示例）',
        resetAt: new Date(now + 26 * 3600e3).toISOString(), expiresAt: '', note: '示例账号，冷却中' }
    ];
  }
  var profiles = loadProfiles();
  function saveProfiles() {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profiles)); }
    catch (e) { toast('本地保存失败：浏览器存储可能已满'); }
  }
  saveProfiles();

  function renderProfiles() {
    var q = $('search').value.trim().toLowerCase();
    var now = Date.now();
    var list = profiles.filter(function (p) {
      if (!q) return true;
      var hay = (Core.platformById(p.platform).name + ' ' + p.account + ' ' + (p.plan || '') + ' ' + (p.note || '')).toLowerCase();
      return hay.indexOf(q) !== -1;
    }).sort(function (a, b) {
      var rank = { ready: 0, soon: 1, cooling: 2 };
      var ra = rank[Core.cooldownStatus(a, now).state], rb = rank[Core.cooldownStatus(b, now).state];
      if (ra !== rb) return ra - rb;
      return (a.resetAt ? new Date(a.resetAt).getTime() : 0) - (b.resetAt ? new Date(b.resetAt).getTime() : 0);
    });
    $('emptyTip').classList.toggle('hidden', list.length > 0);
    $('profileList').innerHTML = list.map(function (p) {
      var plat = Core.platformById(p.platform);
      var cd = Core.cooldownStatus(p, now);
      var exp = Core.expiryStatus(p, now);
      return '<article class="profile ' + cd.state + '" data-id="' + p.id + '">' +
        '<div class="p-platform">' + esc(plat.name) + '</div>' +
        '<div class="p-account">' + esc(p.account) + '</div>' +
        '<div class="p-meta">' +
          (p.plan ? '套餐：' + esc(p.plan) + '<br>' : '') +
          (exp ? esc(exp.label) + '<br>' : '') +
          (p.note ? esc(p.note) : '') +
        '</div>' +
        '<div class="p-status">' + esc(cd.label) + '</div>' +
        '<div class="p-btns">' +
          (plat.loginUrl ? '<a class="btn small primary" href="' + esc(plat.loginUrl) + '" target="_blank" rel="noopener noreferrer">打开官方页登录</a>' : '') +
          '<button type="button" class="btn small" data-act="copy">复制账号</button>' +
          '<button type="button" class="btn small" data-act="used">标记刚用完</button>' +
          '<button type="button" class="btn small" data-act="edit">编辑</button>' +
          '<button type="button" class="btn small danger" data-act="del">删除</button>' +
        '</div></article>';
    }).join('');
  }
  $('search').addEventListener('input', renderProfiles);
  setInterval(renderProfiles, 30000); // 倒计时刷新

  $('profileList').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var id = e.target.closest('.profile').dataset.id;
    var p = profiles.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    if (btn.dataset.act === 'copy') {
      var text = p.account;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('已复制账号：' + text); },
          function () { toast('复制失败，请手动复制'); });
      } else toast('当前浏览器不支持自动复制');
    } else if (btn.dataset.act === 'used') {
      openEdit(p, true);
      toast('在弹窗里选额度重置时间（如 5 小时后）再保存');
    } else if (btn.dataset.act === 'edit') {
      openEdit(p);
    } else if (btn.dataset.act === 'del') {
      if (window.confirm('确定删除账号档案「' + p.account + '」吗？')) {
        profiles = profiles.filter(function (x) { return x.id !== id; });
        saveProfiles(); renderProfiles(); toast('已删除');
      }
    }
  });

  /* 编辑弹窗 */
  var editingId = null;
  $('fPlatform').innerHTML = Core.PLATFORMS.map(function (p) {
    return '<option value="' + p.id + '">' + esc(p.name) + '</option>';
  }).join('');
  function toLocalInput(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    function pad(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function openEdit(p, focusReset) {
    editingId = p ? p.id : null;
    $('editTitle').textContent = p ? '编辑账号' : '添加账号';
    $('fPlatform').value = p ? p.platform : 'antigravity';
    $('fAccount').value = p ? p.account : '';
    $('fPlan').value = p ? (p.plan || '') : '';
    $('fReset').value = p ? toLocalInput(p.resetAt) : '';
    $('fExpires').value = p && p.expiresAt ? String(p.expiresAt).slice(0, 10) : '';
    $('fNote').value = p ? (p.note || '') : '';
    $('editError').textContent = '';
    $('editMask').classList.remove('hidden');
    if (!focusReset) $('fAccount').focus();
  }
  $('btnAdd').addEventListener('click', function () { openEdit(null); });
  $('btnCancelEdit').addEventListener('click', function () { $('editMask').classList.add('hidden'); });
  document.querySelectorAll('.quick-reset').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var t = new Date(Date.now() + Number(btn.dataset.hours) * 3600e3);
      $('fReset').value = toLocalInput(t.toISOString());
    });
  });
  $('btnClearReset').addEventListener('click', function () { $('fReset').value = ''; });
  $('btnSaveEdit').addEventListener('click', function () {
    var data = {
      id: editingId || uid(),
      platform: $('fPlatform').value,
      account: $('fAccount').value.trim(),
      plan: $('fPlan').value.trim(),
      resetAt: $('fReset').value ? new Date($('fReset').value).toISOString() : '',
      expiresAt: $('fExpires').value || '',
      note: $('fNote').value.trim()
    };
    var errors = Core.validateProfile(data);
    if (errors.length) { $('editError').textContent = errors.join(' '); return; }
    if (editingId) {
      profiles = profiles.map(function (x) { return x.id === editingId ? data : x; });
    } else profiles.push(data);
    saveProfiles(); renderProfiles();
    $('editMask').classList.add('hidden');
    toast('已保存');
  });
  renderProfiles();

  /* ---------- API 检测 ---------- */
  try {
    var savedApi = JSON.parse(localStorage.getItem(API_KEY_STORE) || 'null');
    if (savedApi) {
      $('apiBase').value = savedApi.baseUrl || '';
      $('apiKey').value = savedApi.apiKey || '';
      $('apiRemember').checked = true;
    }
  } catch (e) { /* 忽略 */ }
  document.querySelectorAll('.preset').forEach(function (btn) {
    btn.addEventListener('click', function () { $('apiBase').value = btn.dataset.url; });
  });
  $('btnClearKey').addEventListener('click', function () {
    localStorage.removeItem(API_KEY_STORE);
    $('apiKey').value = '';
    $('apiRemember').checked = false;
    toast('已清除保存的 Key');
  });
  $('btnCheck').addEventListener('click', async function () {
    var baseUrl = $('apiBase').value.trim();
    var apiKey = $('apiKey').value.trim();
    var box = $('apiResult');
    if (!baseUrl) { box.innerHTML = '<span class="fail">请先填写接口地址。</span>'; return; }
    if ($('apiRemember').checked) {
      try { localStorage.setItem(API_KEY_STORE, JSON.stringify({ baseUrl: baseUrl, apiKey: apiKey })); } catch (e) { /* 忽略 */ }
    } else {
      localStorage.removeItem(API_KEY_STORE);
    }
    box.textContent = '检测中…';
    $('btnCheck').disabled = true;
    try {
      var r = await Core.checkApi({ baseUrl: baseUrl, apiKey: apiKey });
      box.innerHTML = '<span class="ok">✅ 连接成功</span>，延迟约 ' + r.latencyMs + ' 毫秒。' +
        (r.models.length
          ? '<br>可用模型（' + r.models.length + ' 个）：<br>' + r.models.map(function (m) { return '<code>' + esc(m) + '</code>'; }).join('')
          : '<br>接口通了，但没有返回模型列表。');
    } catch (err) {
      box.innerHTML = '<span class="fail">❌ ' + esc(err.message) + '</span>';
    } finally {
      $('btnCheck').disabled = false;
    }
  });

  /* ---------- Token 计算 ---------- */
  $('pricePreset').innerHTML = Core.MODEL_PRICES.map(function (p, i) {
    return '<option value="' + i + '">' + esc(p.name) + '</option>';
  }).join('');
  function applyPricePreset() {
    var p = Core.MODEL_PRICES[Number($('pricePreset').value)];
    $('priceIn').value = p.input;
    $('priceOut').value = p.output;
    renderToken();
  }
  function renderToken() {
    var input = Core.estimateTokens($('tokInput').value);
    var output = Core.estimateTokens($('tokOutput').value);
    var times = Math.max(1, Number($('tokTimes').value) || 1);
    var cost = Core.calcCost(input.tokens, output.tokens,
      Number($('priceIn').value) || 0, Number($('priceOut').value) || 0) * times;
    $('tokResult').innerHTML =
      '输入约 <b>' + input.tokens + '</b> token（' + input.totalChars + ' 字符），' +
      '输出约 <b>' + output.tokens + '</b> token。<br>' +
      '按当前价格调用 ' + times + ' 次，预计花费约 <b>' + cost.toFixed(4) + ' 元</b>。';
  }
  $('pricePreset').addEventListener('change', applyPricePreset);
  ['tokInput', 'tokOutput', 'tokTimes', 'priceIn', 'priceOut'].forEach(function (id) {
    $(id).addEventListener('input', renderToken);
  });
  applyPricePreset();

  /* ---------- 导航 ---------- */
  $('navList').innerHTML = Core.NAV.map(function (cat) {
    return '<h3 class="nav-cat">' + esc(cat.category) + '</h3><div class="nav-grid">' +
      cat.links.map(function (l) {
        return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.name) + '</a>';
      }).join('') + '</div>';
  }).join('');
})();
