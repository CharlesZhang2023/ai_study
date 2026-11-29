#!/usr/bin/env node
/* 访问统计的回归：真的统计脚本 + 拦下它发出去的请求，看交互版和静态页各报了什么。不会有数据发到外面。

   1. data/site.json 里临时填一个站点ID（随便一个UUID，例如 00000000-0000-4000-8000-000000000000）和 share_url，python3 scripts/build.py
   2. python3 -m http.server 8791 -d docs
   3. curl -sL https://cloud.umami.is/script.js -o <某处>/umami.js
   4. PW_DIR=<装了playwright的目录> REAL_JS=<某处>/umami.js node scripts/stats_test.mjs [chromium|webkit|firefox]
   5. 把 data/site.json 改回去，重新构建
   测的是：进站第一条是带渠道参数的浏览；换页各报一次；五个事件各在什么时候报、带什么；搜得到的词不外传；
   退出统计后不发；不是正式域名不发；统计脚本被拦掉时页面照常。 */
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require = createRequire(process.env.PW_DIR + '/');
const {chromium, webkit, firefox} = require('playwright');
const B = 'http://127.0.0.1:8791/', REAL = readFileSync(process.env.REAL_JS, 'utf8');
const eng = {chromium, webkit, firefox}[process.argv[2] || 'chromium'];
const br = await eng.launch(process.argv[2] === 'webkit' || process.argv[2] === 'firefox' ? {} : {channel: 'chrome'}); let fail = 0;
const ok = (c, m, extra = '') => { if (!c) fail++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c ? '' : '  ' + extra)); };
async function mk(real) {
  const ctx = await br.newContext(); const page = await ctx.newPage(); const sent = [], errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', e => errs.push(String(e)));
  await ctx.route('https://cloud.umami.is/script.js', async r => { await new Promise(f => setTimeout(f, 1200));      // 晚到，顺便测排队
    r.fulfill({contentType: 'application/javascript', body: REAL}); });
  await ctx.route('https://gateway.umami.is/**', r => { try { sent.push(JSON.parse(r.request().postData())); } catch { sent.push({bad: r.request().postData()}); } r.fulfill({contentType: 'application/json', body: '{}'}); });
  if (real) await ctx.route(u => u.href.startsWith(B) && /\.html(\?|$)|\/$/.test(u.pathname + u.search), async r => { const res = await r.fetch(); r.fulfill({response: res, body: (await res.text()).replace(' data-domains="moyunxiang.com"', '')}); });
  return {ctx, page, sent, errs};
}
const P = x => x.payload || {}, names = s => s.map(x => P(x).name || 'PV:' + new URL(P(x).url).pathname + new URL(P(x).url).search);
const wait = (page, ms = 700) => page.waitForTimeout(ms);
{
  const {ctx, page, sent, errs} = await mk(true);
  await page.goto(B + 'index.html?utm_source=xhs#/n/transformer'); await page.waitForSelector('article h1'); await wait(page, 2200);
  ok(sent.length === 2, '进站：一次浏览 + 一次打开讲解', JSON.stringify(names(sent)));
  ok(sent[0] && sent[0].type === 'event' && !P(sent[0]).name && P(sent[0]).url === B + 'n/transformer.html?utm_source=xhs', '第一条是浏览，地址是静态页同款并带渠道参数', JSON.stringify(sent[0]));
  ok(sent[0] && /Transformer/.test(P(sent[0]).title) && P(sent[0]).website === '00000000-0000-4000-8000-000000000000', '带标题和站点ID');
  ok(sent[1] && P(sent[1]).name === '打开讲解' && P(sent[1]).data.分支 === 'LLM' && P(sent[1]).data.形式 === '交互版' && P(sent[1]).url === B + 'n/transformer.html', '打开讲解事件带分支，地址不带渠道参数', JSON.stringify(sent[1]));
  let n = sent.length;
  await page.evaluate(() => { location.hash = '#/from/transformer'; }); await page.waitForSelector('h1:has-text("从零读到")'); await wait(page);
  ok(names(sent.slice(n)).join() === 'PV:/from/transformer,从零读到它', '路线页：浏览 + 从零读到它', names(sent.slice(n)).join());
  ok(P(sent[n]).referrer === '/n/transformer.html', '来源是上一页', P(sent[n]).referrer);
  n = sent.length;
  await page.evaluate(() => { location.hash = '#/from/transformer?full=1'; }); await wait(page, 900);
  ok(sent.length === n, '同一页换参数不重复记', names(sent.slice(n)).join());
  const hasFold = await page.evaluate(() => { const d = document.querySelector('details[data-pre]'); if (d) d.open = true; return !!d; }); await wait(page);
  ok(!hasFold || (P(sent[n]) .name === '查看前置知识' && P(sent[n]).data.方式 === '展开' && P(sent[n]).data.位置 === '路线页'), '展开“还需要的基础”记一次' + (hasFold ? '' : '（这页没有折叠块，跳过）'), JSON.stringify(sent[n]));
  n = sent.length;
  await page.click('p[data-pre] a.chip'); await page.waitForSelector('article .lede'); await wait(page);
  ok(names(sent.slice(n))[0] === '查看前置知识' && P(sent[n]).data.方式 === '点概念' && /^PV:\/c\/.+\.html$/.test(names(sent.slice(n))[1]), '点前置概念：事件 + 词条页浏览', names(sent.slice(n)).join());
  n = sent.length;
  await page.evaluate(() => { location.hash = '#/n/transformer'; }); await page.waitForSelector('.acts.src a'); await wait(page);
  await page.evaluate(() => { const a = document.querySelector('.acts.src a'); a.addEventListener('click', e => e.preventDefault()); a.click(); const c = document.querySelector('p.prereq[data-pre] a.chip'); c.addEventListener('click', e => e.preventDefault()); c.click(); }); await wait(page);
  ok(names(sent.slice(n)).join() === 'PV:/n/transformer.html,打开讲解,打开原文,查看前置知识' && P(sent[n + 3]).data.位置 === '讲解页', '讲解页：打开原文、点前置概念', names(sent.slice(n)).join());
  n = sent.length;
  await page.evaluate(() => { location.hash = '#/search?q=zzqqxxyyw'; }); await page.waitForSelector('#sf'); await wait(page, 4000);
  ok(names(sent.slice(n)).join() === 'PV:/search,搜索,搜不到' && P(sent[n + 1]).data.结果 === '无' && P(sent[n + 2]).data.词 === 'zzqqxxyyw', '搜不到：记下搜索词', JSON.stringify(sent.slice(n).map(x => [P(x).name, P(x).data])));
  n = sent.length;
  await page.evaluate(() => { location.hash = '#/search?q=transformer'; }); await page.waitForSelector('.bests'); await wait(page);
  await page.evaluate(() => { location.hash = '#/search?q=transformer&sort=date'; }); await wait(page, 900);
  ok(names(sent.slice(n)).join() === '搜索' && P(sent[n]).data.结果 === '有' && !JSON.stringify(sent[n]).includes('"transformer"'), '搜得到：只记“有”，不带搜索词；换排序不重复', JSON.stringify(sent.slice(n).map(x => [P(x).name, P(x).data, P(x).url])));
  n = sent.length;
  await page.evaluate(() => { location.hash = '#/'; }); await wait(page);
  await page.fill('#q', 'wqxzzkkp'); await wait(page, 3200);
  ok(names(sent.slice(n)).join() === 'PV:/,搜不到' && P(sent[n + 1]).data.词 === 'wqxzzkkp', '首页浏览；提示栏里停了一会儿还没结果也记搜不到', names(sent.slice(n)).join());
  n = sent.length;
  await page.fill('#q', 'grpo'); await wait(page, 3200);
  ok(sent.length === n, '提示栏里搜得到的不记', names(sent.slice(n)).join());
  ok(await page.evaluate(() => !!document.querySelector('footer.foot a[href*="umami.is/share"]')), '页脚有“使用数据”链接');
  n = sent.length;
  await page.goto(B + 'n/transformer.html?utm_source=wechat'); await wait(page, 2500);
  ok(names(sent.slice(n)).join() === 'PV:/n/transformer.html?utm_source=wechat,打开讲解' && P(sent[n + 1]).data.形式 === '静态页', '静态讲解页：自动浏览 + 打开讲解', names(sent.slice(n)).join());
  n = sent.length;
  await page.goto(B + 'about.html'); await wait(page, 2200);
  ok(names(sent.slice(n)).join() === 'PV:/about.html', '关于页只记浏览', names(sent.slice(n)).join());
  await page.click('#optout'); const off = await page.evaluate(() => [localStorage.getItem('umami.disabled'), document.getElementById('optout').textContent]);
  ok(off[0] === '1' && /恢复/.test(off[1]), '退出统计按钮写入开关', off.join());
  n = sent.length;
  await page.goto(B + 'index.html#/n/bert'); await page.waitForSelector('article h1'); await wait(page, 2200);
  ok(sent.length === n, '退出之后什么都不发', names(sent.slice(n)).join());
  ok(!errs.length, '控制台没有报错', errs.slice(0, 3).join(' | '));
  await ctx.close();
}
{      // 线上的实际配置：只在 moyunxiang.com 上生效，本地不发
  const {ctx, page, sent, errs} = await mk(false);
  await page.goto(B + 'index.html#/n/transformer'); await page.waitForSelector('article h1'); await wait(page, 2200);
  ok(sent.length === 0 && !errs.length, '域名不是正式域名时不发数据', names(sent).join() + errs.join());
  await ctx.close();
}
{      // 统计脚本被拦掉（广告拦截）时页面照常
  const ctx = await br.newContext(), page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(String(e)));
  await ctx.route('https://cloud.umami.is/**', r => r.abort());
  await page.goto(B + 'index.html#/n/transformer'); await page.waitForSelector('article h1');
  await page.evaluate(() => { location.hash = '#/from/transformer'; }); await page.waitForSelector('h1:has-text("从零读到")');
  ok(!errs.length, '统计脚本被拦掉时页面照常能用', errs.join());
  await ctx.close();
}
await br.close(); console.log(fail ? `\n${fail} 项失败` : '\n全部通过'); process.exit(fail ? 1 : 0);
