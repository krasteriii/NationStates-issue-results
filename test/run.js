// Testa o userscript numa página falsa do NationStates, com GM_* simulados.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const fixture = fs.readFileSync(path.join(__dirname, 'fixture-1.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, '..', 'nationstates-issue-results.user.js'), 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
  let fetches = 0;
  await page.exposeFunction('__fetchFixture', (url) => { fetches++; return url.endsWith('/1.html') ? fixture : null; });
  await page.route('https://www.nationstates.net/**', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'mock-issue.html'), 'utf8') }));
  await page.addInitScript(() => {
    const store = {};
    window.GM_getValue = (k, d) => (k in store ? store[k] : d);
    window.GM_setValue = (k, v) => { store[k] = v; };
    window.GM_xmlhttpRequest = ({ url, onload, onerror }) => {
      window.__fetchFixture(url).then((t) => (t ? onload({ status: 200, responseText: t }) : onload({ status: 404, responseText: '' })), onerror);
    };
  });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto('https://www.nationstates.net/page=show_dilemma/dilemma=1');
  await page.addScriptTag({ content: script });
  await page.waitForSelector('.mwq-panel');
  const panels = await page.$$eval('.mwq-panel', (ps) => ps.map((p) => p.innerText.replace(/\n+/g, ' | ')));
  panels.forEach((p, i) => console.log(i, p));
  console.log('status:', await page.$eval('.mwq-status', (e) => e.innerText));
  console.log('best chips:', await page.$$eval('.mwq-best', (es) => es.map((e) => e.innerText)));
  console.log('mixed chips:', await page.$$eval('.mwq-mix', (es) => es.map((e) => e.innerText.replace(/\n+/g, ' '))));
  console.log('dismiss has panel:', await page.$eval('button[name="choice--1"]', (b) => !!b.nextElementSibling));
  await page.screenshot({ path: process.argv[2] || '/tmp/shot.png', fullPage: true });
  // Atualizar agora => novo download
  await page.click('.mwq-status button'); await page.waitForTimeout(300);
  console.log('fetches after refresh:', fetches, 'panels:', await page.$$eval('.mwq-panel', (p) => p.length));
  await browser.close();
})();
