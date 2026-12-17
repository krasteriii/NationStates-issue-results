// Recalcula INDIRECT_STATS e INDIRECT_POLICIES do userscript a partir do mwq.dds.nl.
// Uso: node tools/build-indirect.js > indirect.json   (Node 18+, precisa acessar mwq.dds.nl)
// Depois copie os dois objetos para o userscript.
//
// Para cada opção de cada issue, lê a média de cada estatística e as políticas
// que ela adiciona ou remove com certeza. Então conta, para cada estatística S,
// quantas vezes Civil Rights / Economy / Political Freedom andaram na mesma
// direção de S, na direção oposta ou ficaram paradas (|média| < 0.05).
const BASE = "http://www.mwq.dds.nl/ns/results/";
const KEYS = ["Civil Rights", "Economy", "Political Freedom"];
const EPS = 0.05;
const NUM = "[-+]?\\d+(?:\\.\\d+)?";
const RANGE = new RegExp("^(" + NUM + ") to (" + NUM + ") (.+?) \\(mean (" + NUM + ")\\)$");
const FIXED = new RegExp("^(" + NUM + ") (.+)$");
const strip = (h) => h.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

function parse(html) {
  const out = [];
  for (const [, tr] of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (tds.length < 2 || !/^[\d/]+\./.test(strip(tds[0]))) continue;
    const o = { s: {}, p: [] };
    for (const [, div] of tds[1].matchAll(/<div[^>]*>([\s\S]*?)<\/div>/gi)) {
      const x = strip(div);
      let m = /^(adds|removes) policy: (.+)$/.exec(x);
      if (m) { o.p.push(m[1] + ":" + m[2]); continue; }
      if (/policy:|notability:/.test(x)) continue;
      if ((m = RANGE.exec(x))) o.s[m[3]] = +m[4];
      else if ((m = FIXED.exec(x))) o.s[m[2]] = +m[1];
    }
    out.push(o);
  }
  return out;
}

(async () => {
  const index = await (await fetch(BASE)).text();
  const ids = [...new Set([...index.matchAll(/href="(\d+)\.html"/g)].map((m) => +m[1]))];
  const opts = [];
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(ids.slice(i, i + 10).map(async (id) => {
      const r = await fetch(BASE + id + ".html").catch(() => null);
      if (r && r.ok) opts.push(...parse(await r.text()));
    }));
  }
  const names = new Set(opts.flatMap((o) => Object.keys(o.s)));
  const stats = {};
  for (const S of names) {
    if (KEYS.includes(S)) continue;
    const row = KEYS.map((K) => {
      let same = 0, opp = 0, zero = 0;
      for (const o of opts) {
        const x = o.s[S];
        if (x === undefined || Math.abs(x) < EPS) continue;
        const y = o.s[K] || 0;
        if (Math.abs(y) < EPS) zero++; else if (Math.sign(x) === Math.sign(y)) same++; else opp++;
      }
      const n = same + opp;
      return n >= 40 && Math.max(same, opp) / n >= 0.8 && n / (n + zero) >= 0.15 ? [same, opp, zero] : 0;
    });
    if (row.some(Boolean)) stats[S] = row;
  }
  const byPolicy = {};
  opts.forEach((o) => o.p.forEach((p) => (byPolicy[p] = byPolicy[p] || []).push(o)));
  const policies = {};
  for (const [P, list] of Object.entries(byPolicy)) {
    if (list.length < 8) continue;
    const row = KEYS.map((K) => {
      let up = 0, down = 0, zero = 0;
      for (const o of list) { const y = o.s[K] || 0; if (Math.abs(y) < EPS) zero++; else if (y > 0) up++; else down++; }
      const n = up + down;
      return n / list.length >= 0.5 && Math.max(up, down) / n >= 0.8 ? [up, down, zero] : 0;
    });
    if (row.some(Boolean)) policies[P] = row;
  }
  console.log(JSON.stringify({ generated: new Date().toISOString().slice(0, 10), options: opts.length, INDIRECT_STATS: stats, INDIRECT_POLICIES: policies }, null, 1));
})();
