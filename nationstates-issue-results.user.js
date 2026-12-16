// ==UserScript==
// @name         NationStates Issue Results (mwq.dds.nl)
// @namespace    https://github.com/krasteriii/NationStates-issue-results
// @version      1.1.1
// @description  Mostra, em cada opção de uma issue do NationStates, os efeitos registrados em mwq.dds.nl/ns/results, com destaque para Civil Rights, Economy e Political Freedom. Atualiza o cache uma vez por dia. Nas resoluções da World Assembly, destaca o que a World Census Analysis diz dessas três estatísticas.
// @author       krasteriii
// @match        https://www.nationstates.net/*page=show_dilemma*
// @match        https://www.nationstates.net/*page=dilemmas*
// @match        https://www.nationstates.net/*page=WA_past_resolution*
// @match        https://www.nationstates.net/*page=ga*
// @match        https://www.nationstates.net/*page=sc*
// @connect      www.mwq.dds.nl
// @connect      mwq.dds.nl
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @run-at       document-end
// @noframes
// @downloadURL  https://raw.githubusercontent.com/krasteriii/NationStates-issue-results/main/nationstates-issue-results.user.js
// @updateURL    https://raw.githubusercontent.com/krasteriii/NationStates-issue-results/main/nationstates-issue-results.user.js
// ==/UserScript==

(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Configuração
  // ---------------------------------------------------------------------------

  // Estatísticas mostradas em destaque, na ordem em que aparecem.
  // Os nomes precisam ser iguais aos de mwq.dds.nl (em inglês).
  const KEY_STATS = ["Civil Rights", "Economy", "Political Freedom"];

  // O site atualiza "por volta da meia-noite GMT". Consideramos os dados
  // velhos a partir desta hora UTC de cada dia, para dar margem ao upload.
  const DAILY_REFRESH_HOUR_UTC = 1;

  // Nunca usa um cache mais velho que isto, mesmo que a regra acima falhe.
  const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000;

  // Na página de lista (page=dilemmas), já baixa os dados de cada issue
  // para que a página da issue abra sem esperar.
  const PREFETCH_ON_LIST_PAGE = true;

  const BASE_URL = "http://www.mwq.dds.nl/ns/results/";
  const CACHE_PREFIX = "mwq-issue-v1:";

  // ---------------------------------------------------------------------------
  // Wrappers para GM (Tampermonkey/Violentmonkey usam GM_*, Greasemonkey 4 usa GM.*)
  // ---------------------------------------------------------------------------

  async function gmGet(key, fallback) {
    if (typeof GM !== "undefined" && GM.getValue) return GM.getValue(key, fallback);
    if (typeof GM_getValue === "function") return GM_getValue(key, fallback);
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw;
  }

  async function gmSet(key, value) {
    if (typeof GM !== "undefined" && GM.setValue) return GM.setValue(key, value);
    if (typeof GM_setValue === "function") return GM_setValue(key, value);
    localStorage.setItem(key, value);
  }

  function httpGet(url) {
    return new Promise((resolve, reject) => {
      const xhr =
        typeof GM_xmlhttpRequest === "function"
          ? GM_xmlhttpRequest
          : typeof GM !== "undefined" && GM.xmlHttpRequest
          ? GM.xmlHttpRequest
          : null;
      if (!xhr) {
        reject(new Error("GM_xmlhttpRequest indisponível (o gerenciador de userscripts precisa permitir @connect mwq.dds.nl)"));
        return;
      }
      xhr({
        method: "GET",
        url,
        timeout: 20000,
        onload: (r) => (r.status === 200 ? resolve(r.responseText) : reject(new Error("HTTP " + r.status))),
        onerror: () => reject(new Error("falha de rede")),
        ontimeout: () => reject(new Error("tempo esgotado")),
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Cache diário
  // ---------------------------------------------------------------------------

  // Último instante em que o site deve ter publicado dados novos.
  function lastPublishBoundary(now = new Date()) {
    const b = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), DAILY_REFRESH_HOUR_UTC));
    if (b > now) b.setUTCDate(b.getUTCDate() - 1);
    return b.getTime();
  }

  function isFresh(entry, now = Date.now()) {
    if (!entry || !entry.fetchedAt) return false;
    if (now - entry.fetchedAt > MAX_CACHE_AGE_MS) return false;
    return entry.fetchedAt >= lastPublishBoundary(new Date(now));
  }

  async function readCache(issueId) {
    const raw = await gmGet(CACHE_PREFIX + issueId, null);
    if (!raw) return null;
    try {
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (e) {
      return null;
    }
  }

  async function loadIssue(issueId, { force = false } = {}) {
    const cached = await readCache(issueId);
    if (!force && isFresh(cached)) return cached;
    try {
      const html = await httpGet(BASE_URL + issueId + ".html");
      const entry = { fetchedAt: Date.now(), ...parseIssuePage(html) };
      await gmSet(CACHE_PREFIX + issueId, JSON.stringify(entry));
      return entry;
    } catch (err) {
      // Sem rede ou site fora do ar: usa o cache velho, se houver.
      if (cached) return { ...cached, stale: true, error: String(err.message || err) };
      throw err;
    }
  }

  // ---------------------------------------------------------------------------
  // Leitura das páginas de mwq.dds.nl
  // ---------------------------------------------------------------------------

  const NUM = "[+-]?\\d+(?:\\.\\d+)?";
  const RANGE_RE = new RegExp("^(" + NUM + ") to (" + NUM + ") (.+?) \\(mean (" + NUM + ")\\)$");
  const FIXED_RE = new RegExp("^(" + NUM + ") (.+)$");

  function parseEffect(text) {
    let m = RANGE_RE.exec(text);
    if (m) return { kind: "stat", stat: m[3], min: +m[1], max: +m[2], mean: +m[4], text };
    m = FIXED_RE.exec(text);
    if (m) return { kind: "stat", stat: m[2], min: +m[1], max: +m[1], mean: +m[1], text };
    if (/\bpolicy:/.test(text)) return { kind: "policy", text };
    if (/\bnotability:/.test(text)) return { kind: "notability", text };
    return { kind: "other", text };
  }

  // Devolve { title, options: { "<número no mwq>": { label, effects, dataPoints } } }.
  // Números no mwq começam em 1 e seguem os IDs internos do jogo
  // (botão "choice-0" = opção 1). "1/2." vale para as opções 1 e 2.
  function parseIssuePage(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const title = (doc.querySelector("h2") || doc.querySelector("title") || {}).textContent || "";
    const options = {};
    doc.querySelectorAll("tr").forEach((tr) => {
      const cells = tr.querySelectorAll("td");
      if (cells.length < 2) return;
      const first = cells[0].textContent.replace(/\s+/g, " ").trim();
      const m = /^([\d/]+)\.\s*(.*)$/.exec(first);
      if (!m) return;
      const nums = m[1].split("/").filter(Boolean);
      const effects = [...cells[1].querySelectorAll("div")]
        .map((d) => d.textContent.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .map(parseEffect);
      const dp = cells[2] ? cells[2].querySelector("div") : null;
      const dataPoints = dp && /^\d+$/.test(dp.textContent.trim()) ? +dp.textContent.trim() : null;
      const option = { label: m[2], effects, dataPoints, shared: nums.length > 1 ? m[1] : null };
      nums.forEach((n) => (options[n] = option));
    });
    return { title: title.trim(), options };
  }

  // ---------------------------------------------------------------------------
  // Visual
  // ---------------------------------------------------------------------------

  function addStyle() {
    const css = `
      .mwq-panel { margin: .6em 0 1.2em; padding: .55em .75em; border: 1px solid #d6d6d6; border-left: 4px solid #8a8a8a;
        border-radius: 4px; background: #fafafa; font: 13px/1.45 -apple-system, "Segoe UI", Roboto, sans-serif; color: #222; max-width: 60em; }
      .mwq-effect { font-style: italic; color: #444; margin-bottom: .35em; }
      .mwq-key { display: flex; flex-wrap: wrap; gap: .4em; margin: .3em 0; }
      .mwq-chip { display: inline-flex; align-items: baseline; gap: .35em; padding: .2em .55em; border-radius: 999px;
        border: 1px solid transparent; white-space: nowrap; }
      .mwq-chip b { font-weight: 600; }
      .mwq-chip small { color: #555; }
      .mwq-pos { background: #e6f4ea; border-color: #b7dfc2; color: #135c2a; }
      .mwq-neg { background: #fde8e8; border-color: #f2b8b8; color: #8a1c1c; }
      .mwq-neu { background: #eee; border-color: #ddd; color: #444; }
      .mwq-best { box-shadow: 0 0 0 2px #e0b400 inset; }
      .mwq-policies { margin: .3em 0; }
      .mwq-policies div { margin: .1em 0; }
      .mwq-adds { color: #135c2a; } .mwq-removes { color: #8a1c1c; } .mwq-maybe { color: #6b5800; }
      .mwq-meta { color: #777; font-size: 11px; }
      .mwq-panel details { margin-top: .3em; }
      .mwq-panel summary { cursor: pointer; color: #2a5db0; }
      .mwq-all { columns: 2 22em; margin-top: .3em; }
      .mwq-all div { break-inside: avoid; }
      .mwq-status { margin: .5em 0 1em; padding: .4em .7em; background: #f3f6fb; border: 1px solid #d5deed; border-radius: 4px;
        font: 12px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; color: #333; }
      .mwq-status button { margin-left: .6em; font-size: 12px; cursor: pointer; }
      .mwq-warn { color: #8a1c1c; }
      .mwq-listlink { margin-left: .5em; font-size: 11px; color: #777; }
      .mwq-wa { margin: 1em auto; text-align: left; }
      .mwq-wa .mwq-title { font-weight: 600; margin-bottom: .2em; }
      .mwq-wa .mwq-others div { margin: .1em 0; }
    `;
    const s = document.createElement("style");
    s.textContent = css;
    document.head.appendChild(s);
  }

  function el(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") e.className = v;
      else e.setAttribute(k, v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  }

  const fmt = (n) => {
    const r = Math.round(n * 100) / 100;
    return (r > 0 ? "+" : r < 0 ? "−" : "±") + Math.abs(r).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  };

  function signClass(mean) {
    if (mean >= 0.05) return "mwq-pos";
    if (mean <= -0.05) return "mwq-neg";
    return "mwq-neu";
  }

  function statChip(name, eff, isBest) {
    if (!eff) return el("span", { class: "mwq-chip mwq-neu", title: "Sem efeito registrado" }, el("b", {}, name), "sem efeito");
    const range = eff.min === eff.max ? "" : `(${fmt(eff.min)} a ${fmt(eff.max)})`;
    return el(
      "span",
      {
        class: `mwq-chip ${signClass(eff.mean)}${isBest ? " mwq-best" : ""}`,
        title: (isBest ? "Melhor média entre as opções desta issue. " : "") + "Média " + fmt(eff.mean) + ", faixa " + (range || "fixa"),
      },
      el("b", {}, name),
      fmt(eff.mean),
      range ? el("small", {}, range) : null
    );
  }

  function policyLine(eff) {
    const t = eff.text;
    const cls = /may add or remove/.test(t) ? "mwq-maybe" : /removes/.test(t) ? "mwq-removes" : "mwq-adds";
    const pt = t
      .replace(/^may add or remove policy:/, "pode adicionar ou remover política:")
      .replace(/^sometimes adds policy:/, "às vezes adiciona política:")
      .replace(/^sometimes removes policy:/, "às vezes remove política:")
      .replace(/^adds policy:/, "adiciona política:")
      .replace(/^removes policy:/, "remove política:");
    return el("div", { class: cls }, pt);
  }

  function buildPanel(issueId, option, bestByStat, choiceId) {
    const panel = el("div", { class: "mwq-panel" });
    if (!option) {
      panel.append(el("div", { class: "mwq-meta" }, "Sem dados em mwq.dds.nl para esta opção ainda."));
      return panel;
    }
    if (option.label) panel.append(el("div", { class: "mwq-effect" }, "“" + option.label + "”"));

    const byStat = new Map(option.effects.filter((e) => e.kind === "stat").map((e) => [e.stat, e]));
    const key = el("div", { class: "mwq-key" });
    KEY_STATS.forEach((s) => key.append(statChip(s, byStat.get(s), bestByStat[s] === choiceId)));
    panel.append(key);

    const policies = option.effects.filter((e) => e.kind === "policy");
    if (policies.length) {
      const box = el("div", { class: "mwq-policies" });
      policies.forEach((p) => box.append(policyLine(p)));
      panel.append(box);
    }

    const all = el("div", { class: "mwq-all" });
    option.effects.forEach((e) => all.append(el("div", {}, e.text)));
    panel.append(
      el("details", {}, el("summary", {}, `Todos os efeitos (${option.effects.length})`), all),
      el(
        "div",
        { class: "mwq-meta" },
        [
          option.dataPoints != null ? `${option.dataPoints.toLocaleString("pt-BR")} registros` : null,
          option.shared ? `dados combinados das opções ${option.shared} do site` : null,
        ]
          .filter(Boolean)
          .join(" · ") + " · ",
        el("a", { href: BASE_URL + issueId + ".html", target: "_blank", rel: "noopener" }, "ver no mwq.dds.nl")
      )
    );
    return panel;
  }

  // Para cada estatística-chave, qual opção visível tem a maior média.
  function computeBest(entries) {
    const best = {};
    KEY_STATS.forEach((s) => {
      let top = null;
      let topMean = -Infinity;
      entries.forEach(({ choiceId, option }) => {
        const eff = option && option.effects.find((e) => e.kind === "stat" && e.stat === s);
        const mean = eff ? eff.mean : 0;
        if (mean > topMean + 1e-9) {
          topMean = mean;
          top = choiceId;
        }
      });
      if (top !== null && topMean >= 0.05) best[s] = top;
    });
    return best;
  }

  // ---------------------------------------------------------------------------
  // Página de uma issue (page=show_dilemma)
  // ---------------------------------------------------------------------------

  function getIssueId() {
    const form = document.querySelector('form[action*="enact_dilemma"]');
    const fromForm = form && /dilemma=(\d+)/.exec(form.getAttribute("action"));
    if (fromForm) return fromForm[1];
    const fromUrl = /dilemma=(\d+)/.exec(location.href);
    return fromUrl ? fromUrl[1] : null;
  }

  function choiceButtons() {
    return [...document.querySelectorAll('button[name^="choice-"]')]
      .map((b) => ({ button: b, choiceId: parseInt(b.name.slice("choice-".length), 10) }))
      .filter((x) => x.choiceId >= 0);
  }

  function renderStatus(anchor, issueId, data, onRefresh) {
    const old = document.querySelector(".mwq-status");
    if (old) old.remove();
    const when = data && data.fetchedAt ? new Date(data.fetchedAt).toLocaleString("pt-BR") : "—";
    const bar = el(
      "div",
      { class: "mwq-status" },
      "📊 Resultados de ",
      el("a", { href: BASE_URL + issueId + ".html", target: "_blank", rel: "noopener" }, "mwq.dds.nl #" + issueId),
      ` · baixado em ${when}`,
      data && data.stale ? el("span", { class: "mwq-warn" }, ` · usando cache antigo (${data.error})`) : null
    );
    const btn = el("button", { type: "button" }, "Atualizar agora");
    btn.addEventListener("click", onRefresh);
    bar.append(btn);
    anchor.parentNode.insertBefore(bar, anchor);
    return bar;
  }

  async function runIssuePage() {
    const issueId = getIssueId();
    const buttons = choiceButtons();
    if (!issueId || !buttons.length) return;

    const anchor = buttons[0].button.closest("ol, ul, form") || buttons[0].button;

    const render = async (force) => {
      document.querySelectorAll(".mwq-panel").forEach((p) => p.remove());
      let data;
      try {
        data = await loadIssue(issueId, { force });
      } catch (err) {
        renderStatus(anchor, issueId, null, () => render(true)).append(
          el("span", { class: "mwq-warn" }, " · não foi possível baixar: " + (err.message || err))
        );
        return;
      }
      renderStatus(anchor, issueId, data, () => render(true));
      const entries = buttons.map(({ button, choiceId }) => ({
        button,
        choiceId,
        option: data.options[String(choiceId + 1)],
      }));
      const best = computeBest(entries);
      entries.forEach(({ button, choiceId, option }) => {
        button.insertAdjacentElement("afterend", buildPanel(issueId, option, best, choiceId));
      });
    };

    addStyle();
    await render(false);
  }

  // ---------------------------------------------------------------------------
  // Lista de issues (page=dilemmas)
  // ---------------------------------------------------------------------------

  async function runListPage() {
    const links = [...document.querySelectorAll('a[href*="show_dilemma"][href*="dilemma="]')];
    const ids = [];
    links.forEach((a) => {
      const m = /dilemma=(\d+)/.exec(a.getAttribute("href"));
      if (!m || a.dataset.mwq) return;
      a.dataset.mwq = "1";
      ids.push(m[1]);
      a.insertAdjacentElement(
        "afterend",
        el("a", { class: "mwq-listlink", href: BASE_URL + m[1] + ".html", target: "_blank", rel: "noopener", title: "Resultados no mwq.dds.nl" }, "📊")
      );
    });
    addStyle();
    if (!PREFETCH_ON_LIST_PAGE) return;
    for (const id of [...new Set(ids)]) {
      try {
        await loadIssue(id);
      } catch (e) {
        /* tenta de novo quando abrir a issue */
      }
    }
  }


  // ---------------------------------------------------------------------------
  // Resoluções da World Assembly (page=WA_past_resolution, page=ga, page=sc)
  // ---------------------------------------------------------------------------

  // O jogo não publica números para resoluções: o bloco "World Census Analysis"
  // só lista as estatísticas que sobem (Winners) e as que caem (Losers) numa
  // nação típica. Lemos esse bloco e mostramos KEY_STATS em destaque.

  const norm = (t) => t.replace(/\s+/g, " ").trim();

  function findCensusBox() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let title = null;
    while (walker.nextNode()) {
      if (/^World Census Analysis$/i.test(norm(walker.currentNode.nodeValue))) {
        title = walker.currentNode.parentElement;
        break;
      }
    }
    if (!title) return null;
    // Sobe até o primeiro ancestral que contém os rótulos Winners/Losers.
    let box = title;
    while (box && box !== document.body && !/\b(winners|losers)\b/i.test(box.textContent)) box = box.parentElement;
    return box && box !== document.body ? { box, title } : null;
  }

  // Lê os textos do bloco na ordem do documento. "Winners"/"Losers" trocam o
  // grupo atual; os outros textos curtos são nomes de estatísticas.
  function parseCensusBox(box) {
    const result = { winners: [], losers: [] };
    let group = null;
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement.closest(".mwq-panel, script, style")) continue;
      const t = norm(node.nodeValue);
      if (!t) continue;
      if (/^winners:?$/i.test(t)) group = "winners";
      else if (/^losers:?$/i.test(t)) group = "losers";
      else if (/^World Census Analysis$/i.test(t) || /assumes|individual results/i.test(t)) continue;
      else if (group && t.length <= 60 && !result[group].includes(t)) result[group].push(t);
    }
    return result;
  }

  function waChip(name, dir) {
    const cls = dir === "up" ? "mwq-pos" : dir === "down" ? "mwq-neg" : "mwq-neu";
    const label = dir === "up" ? "▲ sobe" : dir === "down" ? "▼ cai" : "não listado";
    const title = dir ? "Listada em " + (dir === "up" ? "Winners" : "Losers") + " na World Census Analysis" : "Não aparece na World Census Analysis. Ela só lista as maiores mudanças, então esta estatística ainda pode subir ou cair um pouco.";
    return el("span", { class: "mwq-chip " + cls, title }, el("b", {}, name), label);
  }

  function buildResolutionPanel({ winners, losers }) {
    const has = (list, s) => list.some((x) => x.toLowerCase() === s.toLowerCase());
    const panel = el("div", { class: "mwq-panel mwq-wa" }, el("div", { class: "mwq-title" }, "📊 Efeito desta resolução (World Census Analysis)"));
    const key = el("div", { class: "mwq-key" });
    KEY_STATS.forEach((s) => key.append(waChip(s, has(winners, s) ? "up" : has(losers, s) ? "down" : null)));
    panel.append(key);

    const notKey = (x) => !KEY_STATS.some((s) => s.toLowerCase() === x.toLowerCase());
    const up = winners.filter(notKey);
    const down = losers.filter(notKey);
    if (up.length || down.length) {
      const others = el("div", { class: "mwq-others" });
      if (up.length) others.append(el("div", { class: "mwq-adds" }, "Também sobem: " + up.join(", ")));
      if (down.length) others.append(el("div", { class: "mwq-removes" }, "Também caem: " + down.join(", ")));
      panel.append(others);
    }
    panel.append(el("div", { class: "mwq-meta" }, "Só para membros da WA. O jogo lista só as maiores mudanças numa nação típica, sem dizer o tamanho; uma estatística “não listada” ainda pode mudar um pouco."));
    return panel;
  }

  function runResolutionPage() {
    const found = findCensusBox();
    if (!found || document.querySelector(".mwq-wa")) return;
    const data = parseCensusBox(found.box);
    if (!data.winners.length && !data.losers.length) return;
    addStyle();
    found.box.parentNode.insertBefore(buildResolutionPanel(data), found.box);
  }

  // ---------------------------------------------------------------------------

  if (/page=show_dilemma/.test(location.href)) runIssuePage();
  else if (/page=dilemmas/.test(location.href)) runListPage();
  else if (/page=(WA_past_resolution|ga|sc)\b/i.test(location.href)) runResolutionPage();
})();
