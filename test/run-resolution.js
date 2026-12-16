// Testa o userscript numa página falsa de resolução da World Assembly.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'nationstates-issue-results.user.js'), 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 });
  await page.route('https://www.nationstates.net/**', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'mock-resolution.html'), 'utf8') }));
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto('https://www.nationstates.net/page=WA_past_resolution/id=1/council=1');
  await page.addScriptTag({ content: script });
  await page.waitForSelector('.mwq-wa');
  const chips = await page.$$eval('.mwq-wa .mwq-chip', (cs) => cs.map((c) => c.className.replace('mwq-chip ', '') + ' ' + c.innerText));
  console.log('chips:', chips);
  console.log('panel:', await page.$eval('.mwq-wa', (p) => p.innerText.replace(/\n+/g, ' | ')));
  const ok = chips[0].startsWith('mwq-pos') && chips[1].startsWith('mwq-neg') && chips[2].startsWith('mwq-neu') && chips[2].includes('não listado');
  console.log(ok ? 'OK' : 'FALHOU');
  await page.screenshot({ path: process.argv[2] || '/tmp/shot-wa.png', fullPage: true });
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
