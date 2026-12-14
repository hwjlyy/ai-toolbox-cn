/* ai-toolbox-cn 核心测试：node tests/core.test.js */
'use strict';
const assert = require('assert');
const Core = require('../core.js');

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('✓', name); }

(async () => {
  await test('平台预设含 Antigravity 等且有官方链接', () => {
    const ids = Core.PLATFORMS.map(p => p.id);
    ['antigravity', 'cursor', 'windsurf', 'trae', 'chatgpt', 'claude', 'gemini'].forEach(id =>
      assert.ok(ids.includes(id), id));
    assert.ok(Core.platformById('antigravity').loginUrl.startsWith('https://'));
  });

  await test('档案校验：空账号/写密码被拦', () => {
    assert.ok(Core.validateProfile({ account: '' }).length > 0);
    assert.ok(Core.validateProfile({ account: 'zhangsan@example.com', note: '密码：123456' }).length > 0);
    assert.deepStrictEqual(Core.validateProfile({ account: 'zhangsan@example.com' }), []);
    assert.ok(Core.validateProfile({ account: 'a@example.com', resetAt: '不是时间' }).length > 0);
  });

  await test('冷却倒计时状态', () => {
    const now = new Date('2026-01-01T00:00:00').getTime();
    assert.strictEqual(Core.cooldownStatus({}, now).state, 'ready');
    assert.strictEqual(Core.cooldownStatus({ resetAt: '2025-12-31T00:00:00' }, now).state, 'ready');
    assert.strictEqual(Core.cooldownStatus({ resetAt: '2026-01-01T00:30:00' }, now).state, 'soon');
    const cooling = Core.cooldownStatus({ resetAt: '2026-01-03T00:00:00' }, now);
    assert.strictEqual(cooling.state, 'cooling');
    assert.ok(cooling.label.includes('2 天'));
    assert.strictEqual(Core.formatCountdown(3661000), '1 小时 1 分');
    assert.strictEqual(Core.expiryStatus({ expiresAt: '2025-12-01' }, now).state, 'expired');
    assert.strictEqual(Core.expiryStatus({ expiresAt: '2026-01-02' }, now).state, 'expiring');
  });

  await test('Token 估算中英文', () => {
    const cn = Core.estimateTokens('你好世界'); // 4 中文字 *0.6=2.4 -> 3
    assert.strictEqual(cn.cjkChars, 4);
    assert.strictEqual(cn.tokens, 3);
    const en = Core.estimateTokens('hello world'); // 10 非空字符*0.3=3
    assert.strictEqual(en.tokens, 3);
    assert.strictEqual(Core.estimateTokens('').tokens, 0);
  });

  await test('成本计算', () => {
    // 输入 100万 token *2元 + 输出 50万*8元 = 2+4=6 元
    assert.strictEqual(Core.calcCost(1e6, 5e5, 2, 8), 6);
    assert.strictEqual(Core.calcCost(0, 0, 2, 8), 0);
  });

  await test('API 检测成功：列模型+延迟（mock fetch）', async () => {
    let t = 1000;
    const result = await Core.checkApi(
      { baseUrl: 'https://api.example.com/v1', apiKey: 'test-key' },
      { nowFn: () => t,
        fetchFn: async (url, opts) => {
          t = 1250;
          assert.strictEqual(url, 'https://api.example.com/v1/models');
          assert.strictEqual(opts.headers.Authorization, 'Bearer test-key');
          return { ok: true, status: 200, async json() { return { data: [{ id: 'model-a' }, { id: 'model-b' }] }; } };
        } });
    assert.strictEqual(result.latencyMs, 250);
    assert.deepStrictEqual(result.models, ['model-a', 'model-b']);
  });

  await test('API 检测错误如实显示', async () => {
    await assert.rejects(
      () => Core.checkApi({ baseUrl: 'https://api.example.com/v1', apiKey: 'bad' },
        { fetchFn: async () => ({ ok: false, status: 401, async text() { return 'unauthorized'; } }) }),
      /401.*API Key 无效/);
    await assert.rejects(
      () => Core.checkApi({ baseUrl: 'https://api.example.com/v1' },
        { fetchFn: async () => { throw new TypeError('Failed to fetch'); } }),
      /跨域限制/);
    assert.strictEqual(Core.modelsEndpoint('https://x.example.com/v1/chat/completions'), 'https://x.example.com/v1/models');
  });

  await test('导航链接全为 https 官方地址', () => {
    Core.NAV.forEach(cat => cat.links.forEach(l => assert.ok(l.url.startsWith('https://'), l.name)));
  });

  console.log('\n全部 ' + passed + ' 项测试通过');
})().catch((e) => { console.error('✗', e); process.exit(1); });
