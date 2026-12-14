/*
 * ai-toolbox-cn 核心逻辑（原创实现，无第三方库）
 * 账号档案校验、额度冷却倒计时、Token 估算与成本、API 连通性检测。
 * 边界：本工具只做本地记录与提醒，不读取/修改任何软件的登录态，不存密码、不提取 token。
 * 浏览器与 Node 通用。绝不内置任何 API Key。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AiToolboxCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PLATFORMS = [
    { id: 'antigravity', name: 'Antigravity（反重力）', loginUrl: 'https://antigravity.google/' },
    { id: 'cursor', name: 'Cursor', loginUrl: 'https://cursor.com/' },
    { id: 'windsurf', name: 'Windsurf', loginUrl: 'https://windsurf.com/' },
    { id: 'trae', name: 'Trae', loginUrl: 'https://www.trae.ai/' },
    { id: 'chatgpt', name: 'ChatGPT', loginUrl: 'https://chatgpt.com/' },
    { id: 'claude', name: 'Claude', loginUrl: 'https://claude.ai/' },
    { id: 'gemini', name: 'Gemini', loginUrl: 'https://gemini.google.com/' },
    { id: 'deepseek', name: 'DeepSeek', loginUrl: 'https://chat.deepseek.com/' },
    { id: 'kimi', name: 'Kimi', loginUrl: 'https://www.kimi.com/' },
    { id: 'qwen', name: '通义千问', loginUrl: 'https://www.qianwen.com/' },
    { id: 'other', name: '其他', loginUrl: '' }
  ];
  function platformById(id) {
    return PLATFORMS.filter(function (p) { return p.id === id; })[0] || PLATFORMS[PLATFORMS.length - 1];
  }

  var NAV = [
    { category: '💬 AI 对话', links: [
      { name: 'ChatGPT', url: 'https://chatgpt.com/' },
      { name: 'Claude', url: 'https://claude.ai/' },
      { name: 'Gemini', url: 'https://gemini.google.com/' },
      { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
      { name: 'Kimi', url: 'https://www.kimi.com/' },
      { name: '通义千问', url: 'https://www.qianwen.com/' }
    ] },
    { category: '💻 AI 编程', links: [
      { name: 'Antigravity（反重力）', url: 'https://antigravity.google/' },
      { name: 'Cursor', url: 'https://cursor.com/' },
      { name: 'Windsurf', url: 'https://windsurf.com/' },
      { name: 'Trae', url: 'https://www.trae.ai/' },
      { name: 'Muse', url: 'https://github.com/features/copilot' }
    ] },
    { category: '🔌 模型开放平台', links: [
      { name: 'DeepSeek 开放平台', url: 'https://platform.deepseek.com/' },
      { name: 'Kimi 开放平台', url: 'https://platform.moonshot.cn/' },
      { name: '阿里云百炼', url: 'https://bailian.console.aliyun.com/' },
      { name: '智谱开放平台', url: 'https://open.bigmodel.cn/' },
      { name: 'OpenAI 平台', url: 'https://platform.openai.com/' }
    ] },
    { category: '🎨 AI 创作', links: [
      { name: '即梦 AI', url: 'https://jimeng.jianying.com/' },
      { name: '可灵 AI', url: 'https://klingai.com/' }
    ] }
  ];

  /* ---------- 账号档案 ---------- */
  function validateProfile(p) {
    var errors = [];
    if (!p || !String(p.account || '').trim()) errors.push('账号备注不能为空（填邮箱或昵称都行，不要填密码）。');
    if (p && /password|密码\s*[:：]/i.test(String(p.note || ''))) errors.push('备注里不要写密码，本工具不保存密码。');
    if (p && p.resetAt && isNaN(new Date(p.resetAt).getTime())) errors.push('额度重置时间格式不对。');
    if (p && p.expiresAt && isNaN(new Date(p.expiresAt).getTime())) errors.push('套餐到期时间格式不对。');
    return errors;
  }

  // 冷却状态：ready=额度已重置可用；cooling=冷却中；soon=1小时内重置
  function cooldownStatus(profile, now) {
    now = now || Date.now();
    if (!profile.resetAt) return { state: 'ready', remainMs: 0, label: '未设重置时间' };
    var target = new Date(profile.resetAt).getTime();
    var remain = target - now;
    if (remain <= 0) return { state: 'ready', remainMs: 0, label: '✅ 额度已重置，可用' };
    if (remain <= 3600 * 1000) return { state: 'soon', remainMs: remain, label: '⏰ ' + formatCountdown(remain) + ' 后重置' };
    return { state: 'cooling', remainMs: remain, label: '🧊 冷却中，' + formatCountdown(remain) + ' 后重置' };
  }
  function expiryStatus(profile, now) {
    now = now || Date.now();
    if (!profile.expiresAt) return null;
    var remain = new Date(profile.expiresAt).getTime() - now;
    if (remain <= 0) return { state: 'expired', label: '⚠️ 套餐已到期' };
    if (remain <= 3 * 24 * 3600 * 1000) return { state: 'expiring', label: '⚠️ 套餐 ' + formatCountdown(remain) + ' 后到期' };
    return { state: 'ok', label: '套餐到期：' + new Date(profile.expiresAt).toLocaleDateString('zh-CN') };
  }
  function formatCountdown(ms) {
    if (ms <= 0) return '0 秒';
    var s = Math.floor(ms / 1000);
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
        m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (d > 0) return d + ' 天 ' + h + ' 小时';
    if (h > 0) return h + ' 小时 ' + m + ' 分';
    if (m > 0) return m + ' 分 ' + sec + ' 秒';
    return sec + ' 秒';
  }

  /* ---------- Token 估算与成本 ---------- */
  // 经验估算：中文字符约 0.6 token/字，英文等 ASCII 约 0.3 token/字符（与主流模型官方口径接近，仅供估算）
  function estimateTokens(text) {
    var s = String(text || '');
    var cjk = 0, other = 0;
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) ||
          (code >= 0x3000 && code <= 0x30ff) || (code >= 0xff00 && code <= 0xffef)) cjk++;
      else if (!/\s/.test(s[i])) other++;
    }
    return {
      tokens: Math.ceil(cjk * 0.6 + other * 0.3),
      cjkChars: cjk,
      otherChars: other,
      totalChars: s.length
    };
  }
  // 价格预设：元 / 每百万 token（输入/输出），仅供参考，以各官方最新定价为准，可自行修改
  var MODEL_PRICES = [
    { name: 'DeepSeek Chat', input: 2, output: 8 },
    { name: 'Kimi moonshot-v1', input: 12, output: 12 },
    { name: '通义千问 qwen-plus', input: 0.8, output: 2 },
    { name: '智谱 glm-4-flash', input: 0, output: 0 },
    { name: 'GPT-4o mini（约，美元换算）', input: 1.1, output: 4.3 },
    { name: '自定义价格', input: 0, output: 0 }
  ];
  function calcCost(inputTokens, outputTokens, inputPricePerM, outputPricePerM) {
    var cost = (inputTokens / 1e6) * inputPricePerM + (outputTokens / 1e6) * outputPricePerM;
    return Math.round(cost * 1e6) / 1e6;
  }

  /* ---------- API 连通性检测 ---------- */
  function modelsEndpoint(baseUrl) {
    var u = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!u) throw new Error('请填写接口地址。');
    if (/\/chat\/completions$/i.test(u)) u = u.replace(/\/chat\/completions$/i, '');
    if (/\/models$/i.test(u)) return u;
    return u + '/models';
  }
  async function checkApi(config, options) {
    options = options || {};
    var fetchFn = options.fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchFn) throw new Error('当前环境不支持网络请求。');
    var url = modelsEndpoint(config.baseUrl);
    var nowFn = options.nowFn || function () { return Date.now(); };
    var start = nowFn();
    var response;
    try {
      response = await fetchFn(url, {
        method: 'GET',
        headers: config.apiKey ? { 'Authorization': 'Bearer ' + config.apiKey } : {},
        signal: options.signal
      });
    } catch (e) {
      throw new Error('连接失败：' + (e && e.message ? e.message : e) +
        '。可能是地址不对、网络不通，或该服务商不允许浏览器直连（跨域限制），可换官方开放平台核对。');
    }
    var latencyMs = nowFn() - start;
    if (!response.ok) {
      var detail = '';
      try { detail = String(await response.text()).slice(0, 200); } catch (e2) { /* 忽略 */ }
      var hint = response.status === 401 ? '（API Key 无效）'
        : response.status === 404 ? '（接口地址不对）' : '';
      throw new Error('接口返回 ' + response.status + hint + (detail ? '：' + detail : ''));
    }
    var json = await response.json();
    var models = [];
    if (json && Array.isArray(json.data)) {
      models = json.data.map(function (m) { return m && m.id ? String(m.id) : ''; }).filter(Boolean);
    }
    return { ok: true, latencyMs: latencyMs, models: models, url: url };
  }

  return {
    PLATFORMS: PLATFORMS,
    platformById: platformById,
    NAV: NAV,
    validateProfile: validateProfile,
    cooldownStatus: cooldownStatus,
    expiryStatus: expiryStatus,
    formatCountdown: formatCountdown,
    estimateTokens: estimateTokens,
    MODEL_PRICES: MODEL_PRICES,
    calcCost: calcCost,
    modelsEndpoint: modelsEndpoint,
    checkApi: checkApi
  };
});
