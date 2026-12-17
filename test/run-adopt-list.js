// Testa o userscript numa lista falsa de resoluções (cartões com Winners/Losers/Policies).
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'nationstates-issue-results.user.js'), 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
  await page.route('https://www.nationstates.net/**', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'mock-adopt-list.html'), 'utf8') }));
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto('https://www.nationstates.net/page=ga');
  await page.addScriptTag({ content: script });
  await page.waitForSelector('.mwq-wa');
  const cards = await page.$$eval('.card', (cs) => cs.map((c) => [...c.querySelectorAll('.mwq-chip')].map((x) => x.innerText.replace(/\s+/g, ' ').trim())));
  cards.forEach((c, i) => console.log('card', i, c));
  const expect = [
    ['Civil Rights não listado', 'Economy ▼ provável', 'Political Freedom não listado'],
    ['Civil Rights ▲ provável', 'Economy ▼ provável', 'Political Freedom ▼ talvez'],
    ['Civil Rights não listado', 'Economy ▼ provável', 'Political Freedom não listado'],
    ['Civil Rights ▲ sobe', 'Economy ? sinais opostos', 'Political Freedom ▲ talvez'],
  ];
  const ok = JSON.stringify(cards) === JSON.stringify(expect);
  await page.$$eval('.mwq-wa details', (ds) => ds.forEach((d) => (d.open = true)));
  console.log('why #4:', await page.$eval('.card:nth-child(2) .mwq-wa', (p) => p.innerText));
  console.log(ok ? 'OK' : 'FALHOU');
  await page.screenshot({ path: process.argv[2] || '/tmp/shot-list.png', fullPage: true });
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
