// Testa o userscript numa página falsa de criação de nação.
// Uso: node test/run-create-nation.js [screenshot.png] [página.html]
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'nationstates-issue-results.user.js'), 'utf8');
  const html = fs.readFileSync(process.argv[3] || path.join(__dirname, 'mock-create-nation.html'), 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
  await page.route('https://www.nationstates.net/**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto('https://www.nationstates.net/page=create_nation');
  await page.addScriptTag({ content: script });
  await page.waitForSelector('.mwq-cn');
  const get = (id) => page.$eval(`label[for="${id}"] .mwq-cn`, (b) => [...b.children].map((c) => c.textContent).join(' '));
  const r = { anarchic: await get('type08'), q0sd: await get('q0sd'), q1a: await get('q1a'), q2sa: await get('q2sa'), q2sd: await get('q2sd') };
  console.log(r);
  console.log('tooltip q1a:', await page.$eval('label[for="q1a"] .mwq-cn', (b) => b.title));
  const ok = r.anarchic === 'CR 97 EC 97 PF 97' && r.q0sd.startsWith('CR – EC ▲') && r.q1a.includes('EC (▲)') && r.q2sa.startsWith('CR ▲') && r.q2sd.startsWith('CR ▼');
  console.log(ok ? 'OK' : 'FALHOU');
  await page.screenshot({ path: process.argv[2] || '/tmp/shot-cn.png', fullPage: true });
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
