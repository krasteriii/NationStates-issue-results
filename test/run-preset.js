// Testa o preset "Melhorar o país" nas páginas de issue, resolução e criação de nação.
// Uso: node test/run-preset.js [pasta para os screenshots]
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');

// Opção 1 melhora o país, opção 3 piora, opção 4 só mexe em fator sem peso.
const row = (n, effects) => `<tr><td>${n}. option ${n}</td><td>${effects.map((e) => `<div>${e}</div>`).join('')}</td><td><div>100</div></td></tr>`;
const fixture = `<h2>#1 Test</h2><table>
${row(1, ['+5 Health', '-40 Crime', '-3 Economy'])}
${row(3, ['+40 Crime', '-5 Health', '+9 Economy'])}
${row(4, ['+9 Economy'])}
</table>`;

(async () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'nationstates-issue-results.user.js'), 'utf8');
  const out = process.argv[2] || '/tmp';
  const browser = await chromium.launch();
  let failed = 0;
  const check = (name, ok, got) => { console.log(ok ? 'OK    ' : 'FALHOU', name, ok ? '' : JSON.stringify(got)); if (!ok) failed++; };

  async function open(url, html) {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
    await page.route('https://www.nationstates.net/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    page.on('pageerror', (e) => check('sem erro na página', false, e.message));
    await page.exposeFunction('__fetchFixture', () => fixture);
    await page.addInitScript(() => {
      window.GM_xmlhttpRequest = ({ onload, url }) => window.__fetchFixture(url).then((t) => onload({ status: 200, responseText: t }));
    });
    await page.goto(url);
    await page.addScriptTag({ content: script });
    return page;
  }
  const use = (page, label) => page.click(`.mwq-preset button:text-is("${label}")`);
  const texts = (page, sel) => page.$$eval(sel, (es) => es.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));

  // Issue
  let page = await open('https://www.nationstates.net/page=show_dilemma/dilemma=1', read('mock-issue.html'));
  await page.waitForSelector('.mwq-panel');
  check('issue começa no foco atual', (await texts(page, '.mwq-panel'))[0].includes('Civil Rights'), await texts(page, '.mwq-panel'));
  await use(page, 'Melhorar o país');
  await page.waitForSelector('.mwq-panel summary:text-is("Nota por tema")');
  const panels = await texts(page, '.mwq-panel');
  check('opção 1 tem nota positiva e mostra o que melhora', /nota \+/.test(panels[0]) && panels[0].includes('Melhora: ') && panels[0].includes('Crime −40'), panels[0]);
  check('opção 3 tem nota negativa e mostra o que piora', /nota −/.test(panels[1]) && panels[1].includes('Piora: '), panels[1]);
  check('Economy não entra na nota', /nota ±0/.test(panels[2]), panels[2]);
  const best = await page.$$eval('.mwq-best', (es) => es.map((e) => e.closest('li').querySelector('button[name^="choice"]').name));
  check('borda dourada só na opção 1', JSON.stringify(best) === '["choice-0"]', best);
  await page.screenshot({ path: path.join(out, 'preset-issue.png'), fullPage: true });
  await use(page, 'Foco atual');
  await page.waitForSelector('.mwq-key b:text-is("Civil Rights")');
  check('volta ao foco atual', !(await texts(page, '.mwq-panel'))[0].includes('nota'), await texts(page, '.mwq-panel'));
  await page.close();

  // Resolução
  page = await open('https://www.nationstates.net/page=WA_past_resolution/id=1/council=1', read('mock-resolution.html'));
  await page.waitForSelector('.mwq-wa');
  await use(page, 'Melhorar o país');
  await page.waitForSelector('.mwq-wa:has-text("melhoram")');
  const wa = await texts(page, '.mwq-wa');
  check('resolução conta bons e ruins', wa.length === 1 && wa[0].includes('1 melhoram · 0 pioram') && wa[0].includes('Political Apathy ▼'), wa);
  await page.screenshot({ path: path.join(out, 'preset-resolution.png'), fullPage: true });
  await page.close();

  // Lista de resoluções
  page = await open('https://www.nationstates.net/page=ga', read('mock-adopt-list.html'));
  await page.waitForSelector('.mwq-wa');
  await use(page, 'Melhorar o país');
  await page.waitForSelector('.mwq-wa:has-text("melhoram")');
  const list = await texts(page, '.card .mwq-wa');
  check('um painel por cartão e um só par de botões', list.length === 4 && (await page.$$('.mwq-preset')).length === 1, list);
  await page.screenshot({ path: path.join(out, 'preset-list.png'), fullPage: true });
  await page.close();

  // Criação de nação
  page = await open('https://www.nationstates.net/page=create_nation', read('mock-create-nation.html'));
  await page.waitForSelector('.mwq-cn-quiz');
  const count = (await page.$$('.mwq-cn-quiz')).length;
  await use(page, 'Melhorar o país');
  await page.waitForSelector('.mwq-cn-quiz:has-text("melhora")');
  check('um selo por resposta', (await page.$$('.mwq-cn-quiz')).length === count && (await page.$$('.mwq-cn-legend')).length === 1, count);
  const free = await texts(page, 'label[for="type08"] .mwq-cn span');
  check('estilos continuam mostrando as liberdades', free.join(' ') === 'CR 97 EC 97 PF 97', free);
  await page.screenshot({ path: path.join(out, 'preset-create.png'), fullPage: true });
  await page.close();

  await browser.close();
  process.exit(failed ? 1 : 0);
})();
