// ==UserScript==
// @name         NationStates Issue Results (mwq.dds.nl)
// @namespace    https://github.com/krasteriii/NationStates-issue-results
// @version      1.4.0
// @description  Mostra, em cada opção de uma issue do NationStates, os efeitos registrados em mwq.dds.nl/ns/results, com destaque para Civil Rights, Economy e Political Freedom. Atualiza o cache uma vez por dia. Nas resoluções da World Assembly, mostra se essas três estatísticas sobem ou caem, inclusive por tabela (via estatísticas e políticas ligadas). Na criação de nação, mostra o efeito de cada resposta do questionário.
// @author       krasteriii
// @match        https://www.nationstates.net/*page=show_dilemma*
// @match        https://www.nationstates.net/*page=dilemmas*
// @match        https://www.nationstates.net/*page=WA_past_resolution*
// @match        https://www.nationstates.net/*page=ga*
// @match        https://www.nationstates.net/*page=sc*
// @match        https://www.nationstates.net/*page=create_nation*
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
      .mwq-mix { background: #fff3c4; border-color: #e6c65a; color: #333; }
      .mwq-mean-up { color: #135c2a; font-weight: 700; } .mwq-mean-down { color: #8a1c1c; font-weight: 700; }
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
      .mwq-inferred { border-style: dashed; }
      .mwq-weak { opacity: .75; }
      .mwq-cn { display: block; margin-top: .25em; font: 10px/1.3 -apple-system, "Segoe UI", Roboto, sans-serif; font-weight: 600; white-space: nowrap; }
      .mwq-cn span { margin: 0 .2em; }
      .mwq-cn-up { color: #135c2a; } .mwq-cn-down { color: #8a1c1c; } .mwq-cn-neu { color: #888; }
      .mwq-cn-inf { font-weight: 400; font-style: italic; }
      .mwq-cn-style { color: #555; font-weight: 400; }
      .mwq-cn-legend { font-size: 12px; }
      .mwq-compact { margin: .5em 0; padding: .35em .6em; }
      .mwq-compact .mwq-key { margin: 0; }
      .mwq-why-head { font-weight: 600; margin-top: .35em; }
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

  // Faixa dos dois lados do zero: há nações em que a estatística subiu e outras
  // em que caiu, então a média não garante o que vai acontecer com a sua.
  function isMixed(eff) {
    return eff.min < 0 && eff.max > 0;
  }

  function statChip(name, eff, isBest) {
    if (!eff) return el("span", { class: "mwq-chip mwq-neu", title: "Sem efeito registrado" }, el("b", {}, name), "sem efeito");
    const range = eff.min === eff.max ? "" : `(${fmt(eff.min)} a ${fmt(eff.max)})`;
    const mixed = isMixed(eff);
    const note = mixed
      ? "Pode subir ou cair: há registros nos dois sentidos. "
      : isBest
      ? "Maior média entre as opções que nunca fizeram esta estatística cair. "
      : "";
    const meanClass = eff.mean >= 0.05 ? "mwq-mean-up" : eff.mean <= -0.05 ? "mwq-mean-down" : "";
    return el(
      "span",
      {
        class: `mwq-chip ${mixed ? "mwq-mix" : signClass(eff.mean)}${isBest ? " mwq-best" : ""}`,
        title: note + "Média " + fmt(eff.mean) + ", faixa " + (range || "fixa"),
      },
      el("b", {}, name),
      mixed ? el("span", { class: meanClass }, "média " + fmt(eff.mean)) : fmt(eff.mean),
      mixed ? "· sobe ou cai" : null,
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

  // Para cada estatística-chave, qual opção visível tem a maior média entre as
  // que nunca a fizeram cair.
  function computeBest(entries) {
    const best = {};
    KEY_STATS.forEach((s) => {
      let top = null;
      let topMean = -Infinity;
      entries.forEach(({ choiceId, option }) => {
        const eff = option && option.effects.find((e) => e.kind === "stat" && e.stat === s);
        const mean = eff && !isMixed(eff) ? eff.mean : 0;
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
  // Resoluções da World Assembly
  // ---------------------------------------------------------------------------

  // O jogo não publica números para resoluções: ele só lista as estatísticas
  // que sobem (Winners) e as que caem (Losers) numa nação típica, e as
  // políticas que a resolução mexe. Isso aparece no bloco "World Census
  // Analysis" da página de cada resolução e nos cartões da lista de adoção.
  //
  // Civil Rights, Economy e Political Freedom quase nunca aparecem ali, mas
  // mudam por tabela. Por exemplo, Economy cai junto com Economic Freedom.
  // INDIRECT_STATS e INDIRECT_POLICIES dizem, para cada estatística ou
  // política, como as três se moveram nas opções de issues do mwq.dds.nl.
  // Formato: [Civil Rights, Economy, Political Freedom], cada um
  // [vezes na mesma direção, vezes na direção oposta, vezes sem mudar]
  // (para políticas: [subiu, caiu, não mudou]); 0 = relação fraca demais.
  // Gerado por tools/build-indirect.js em 2026-12-17, com 6.868 opções.
  // Só entram relações com ≥ 80% de concordância de direção.

  const INDIRECT_STATS = {
    "Wealth Gaps": [0, [2130, 118, 258], 0],
    "Compassion": [0, [99, 400, 1050], 0],
    "Social Conservatism": [[1, 2843, 2], 0, 0],
    "Nudity": [[2727, 22, 46], 0, 0],
    "Income Equality": [0, [101, 2218, 216], 0],
    "Rudeness": [0, [2206, 168, 2203], [851, 31, 3695]],
    "Intelligence": [[1965, 225, 1500], 0, [750, 61, 2879]],
    "Ignorance": [[214, 1999, 1388], 0, [56, 750, 2795]],
    "Cheerfulness": [[257, 35, 211], 0, 0],
    "Compliance": [0, [232, 1400, 2421], 0],
    "Safety": [0, [290, 1742, 2659], 0],
    "Ideological Radicality": [[246, 1869, 1389], [234, 1459, 1811], 0],
    "Pacifism": [0, [356, 1522, 2991], 0],
    "Economic Freedom": [0, [2228, 88, 225], 0],
    "Corruption": [[125, 562, 992], 0, [115, 751, 813]],
    "Integrity": [[503, 109, 904], 0, [618, 108, 790]],
    "Authoritarianism": [[167, 2682, 2740], [229, 2225, 3135], [40, 847, 4702]],
    "Employment": [0, [1773, 232, 1511], 0],
    "Weaponization": [0, [159, 17, 273], 0],
    "Recreational Drug Use": [[2720, 66, 2107], 0, 0],
    "Obesity": [0, [965, 170, 661], 0],
    "Averageness": [[1869, 246, 1389], [1459, 234, 1811], 0],
    "Human Development Index": [0, [1515, 377, 1276], 0],
    "Inclusiveness": [[596, 139, 497], 0, 0],
    "Average Income": [0, [2150, 490, 4199], 0],
    "Average Income of Rich": [0, [2538, 102, 4202], 0],
    "Crime": [0, [960, 150, 1552], 0],
    "Average Disposable Income": [0, [2327, 313, 4196], 0],
    "Youth Rebelliousness": [[153, 22, 53], 0, 0],
  };

  const INDIRECT_POLICIES = {
    "removes:Native Representation": [0, 0, [2, 28, 0]],
    "removes:Proportional Representation": [0, 0, [0, 29, 0]],
    "removes:Referendums": [0, 0, [0, 28, 0]],
    "removes:Term Limits": [0, 0, [1, 27, 0]],
    "removes:Capitalism": [0, [0, 24, 0], 0],
    "adds:Socialism": [0, [0, 24, 0], 0],
    "removes:No Gambling": [0, [25, 0, 0], 0],
    "adds:No Automobiles": [[0, 16, 0], [1, 14, 1], 0],
    "removes:Theocracy": [[76, 9, 1], 0, 0],
    "removes:Heterosexuality": [[12, 0, 1], 0, 0],
    "removes:Cannibalism": [[0, 14, 0], [0, 13, 1], 0],
    "adds:Vegetarianism": [[0, 13, 0], [0, 12, 1], 0],
    "removes:No Dissent": [[25, 5, 29], 0, [58, 1, 0]],
    "adds:Capital Punishment": [[1, 81, 0], 0, 0],
    "removes:Public Protest": [[1, 30, 11], 0, [0, 42, 0]],
    "removes:Compulsory Vote": [0, 0, [1, 28, 0]],
    "adds:Corporal Punishment": [[0, 23, 0], 0, 0],
    "adds:Gun Control": [[0, 13, 0], [0, 8, 5], 0],
    "removes:Gun Ownership": [[3, 14, 0], 0, 0],
    "removes:Marriage Equality": [[0, 14, 0], 0, 0],
    "adds:Permanent Marriage": [[0, 8, 0], 0, 0],
    "removes:Digital Money": [0, [3, 21, 3], 0],
    "adds:No Internet": [[0, 13, 3], [1, 13, 2], 0],
    "adds:Capitalism": [0, [24, 0, 0], 0],
    "removes:Socialism": [0, [24, 0, 0], 0],
    "adds:No Smoking": [[0, 8, 0], [0, 5, 3], 0],
    "adds:State Press": [[0, 17, 1], [0, 11, 7], [0, 15, 3]],
    "adds:Universal Health Care": [0, [0, 8, 6], 0],
    "removes:AI Personhood": [[1, 15, 10], 0, 0],
    "removes:ID Chips": [0, [0, 11, 1], 0],
    "adds:No Computers": [0, [0, 11, 0], 0],
    "adds:No Immigration": [[0, 18, 0], [0, 10, 8], 0],
    "adds:Prohibition": [[0, 9, 0], [0, 7, 2], 0],
    "removes:Gun Control": [[16, 1, 0], [11, 0, 6], 0],
    "adds:No Emigration": [[0, 11, 0], 0, 0],
    "adds:Theocracy": [[0, 9, 0], 0, 0],
    "adds:Atheism": [[0, 8, 0], 0, 0],
    "removes:No Drugs": [[60, 1, 2], 0, 0],
    "removes:No Automobiles": [[10, 0, 0], [9, 0, 1], 0],
    "adds:Conscription": [[0, 16, 0], 0, 0],
    "removes:Cannabis": [[0, 9, 0], 0, 0],
    "removes:Free Tertiary Education": [[0, 5, 3], 0, 0],
    "adds:Autarky": [0, [1, 8, 0], 0],
    "removes:Sex Education": [[1, 8, 0], 0, 0],
    "removes:No Immigration": [[19, 0, 0], 0, 0],
    "adds:Slavery": [[1, 14, 0], [13, 1, 1], 0],
    "removes:No Smoking": [[8, 0, 0], 0, 0],
    "adds:Cannabis": [[8, 0, 0], [5, 0, 3], 0],
    "removes:Prohibition": [[6, 0, 3], [5, 0, 4], 0],
    "removes:No Contraception": [[8, 1, 1], 0, 0],
    "removes:No Abortion": [[8, 0, 0], 0, 0],
    "removes:Vegetarianism": [[8, 1, 0], [8, 0, 1], 0],
    "removes:No Computers": [[4, 1, 3], [7, 0, 1], 0],
    "adds:No Aircraft": [[0, 8, 0], [1, 5, 2], 0],
    "removes:Polygamy": [[0, 10, 0], 0, 0],
    "removes:State Press": [[8, 0, 2], 0, [8, 0, 2]],
    "adds:Child Labor": [[0, 11, 1], [11, 1, 0], 0],
    "removes:Capital Punishment": [[8, 0, 1], 0, 0],
    "removes:No Marriage": [[9, 2, 0], 0, 0],
    "removes:Monarchy": [0, 0, [7, 0, 1]],
    "removes:Autarky": [0, [13, 0, 1], 0],
  };

  // Nomes de estatísticas do World Census que podem aparecer em Winners/Losers.
  // Serve para não confundir com outros textos do cartão (votos, "Adopted" etc.).
  const CENSUS_NAMES = new Set(
    [
      ...KEY_STATS, ...Object.keys(INDIRECT_STATS),
      "Eco-Friendliness", "Death Rate", "Industry: Automobile Manufacturing", "Industry: Cheese Exports",
      "Industry: Basket Weaving", "Industry: Information Technology", "Industry: Pizza Delivery",
      "Industry: Trout Fishing", "Industry: Arms Manufacturing", "Sector: Agriculture", "Industry: Beverage Sales",
      "Industry: Timber Woodchipping", "Industry: Mining", "Industry: Insurance", "Industry: Furniture Restoration",
      "Industry: Retail", "Industry: Book Publishing", "Industry: Gambling", "Sector: Manufacturing", "Government Size",
      "Welfare", "Public Healthcare", "Law Enforcement", "Business Subsidization", "Religiousness", "Niceness",
      "Political Apathy", "Health", "Weather", "Lifespan", "Defense Forces", "Taxation", "Freedom From Taxation",
      "Public Transport", "Tourism", "Secularism", "Environmental Beauty", "Charmlessness", "Primitiveness",
      "Scientific Advancement", "Average Income of Poor", "Public Education", "Foreign Aid", "Patriotism",
      "Food Quality", "Accessibility", "Culture", "Population", "Economic Output", "Residency", "Influence",
      "World Assembly Endorsements", "Survivors", "Zombies", "Dead",
    ].map((s) => s.toLowerCase())
  );

  const norm = (t) => t.replace(/\s+/g, " ").trim();
  const LABEL_RE = /^(winners|losers|policies):?$/i;

  // "Cancel: Slavery" -> { action: "removes", name: "Slavery" }.
  function parsePolicyLabel(text) {
    const m = /^[^A-Za-z]*([A-Za-z][A-Za-z ]*?)\s*:\s*(.+)$/.exec(text);
    if (!m) return null;
    const verb = m[1].toLowerCase();
    const action = /cancel|remove|repeal|abolish|ban|end|revoke/.test(verb) ? "removes" : "adds";
    return { action, verb: m[1], name: norm(m[2]) };
  }

  // Lê, na ordem do documento, os rótulos Winners/Losers/Policies de um bloco
  // e o que vem depois de cada um.
  function parseEffectsBox(box) {
    const result = { winners: [], losers: [], policies: [] };
    let group = null;
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement.closest(".mwq-panel, script, style")) continue;
      const t = norm(node.nodeValue);
      if (!t) continue;
      const label = LABEL_RE.exec(t);
      if (label) { group = label[1].toLowerCase(); continue; }
      if (!group) continue;
      if (group === "policies") {
        const p = parsePolicyLabel(t);
        if (p && t.length <= 80 && !result.policies.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) result.policies.push(p);
        continue;
      }
      const inCensusLink = node.parentElement.closest('a[href*="censusid"], a[href*="list_nations"]');
      if (!(CENSUS_NAMES.has(t.toLowerCase()) || (inCensusLink && t.length <= 60))) continue;
      if (!result[group].includes(t)) result[group].push(t);
    }
    return result;
  }

  const pct = (x) => Math.round(x * 100) + "%";
  const findKey = (obj, name) => Object.keys(obj).find((k) => k.toLowerCase() === name.toLowerCase());

  // Junta as pistas indiretas para cada estatística de KEY_STATS.
  // Cada pista: { dir: +1/-1, weight, text }.
  function indirectEvidence({ winners, losers, policies }) {
    const ev = KEY_STATS.map(() => []);
    const addStat = (name, moved) => {
      const k = findKey(INDIRECT_STATS, name);
      if (!k) return;
      INDIRECT_STATS[k].forEach((cell, i) => {
        if (!cell) return;
        const [same, opp, zero] = cell;
        const n = same + opp;
        const agree = Math.max(same, opp) / n;
        const freq = n / (n + zero);
        const dir = moved * (same >= opp ? 1 : -1);
        const how = same >= opp ? "na mesma direção" : "na direção oposta";
        ev[i].push({
          dir,
          weight: (2 * agree - 1) * freq,
          text: `${k} ${moved > 0 ? "sobe" : "cai"} → ${KEY_STATS[i]} ${dir > 0 ? "sobe" : "cai"}. Nas issues, quando ${k} muda, ${KEY_STATS[i]} muda em ${pct(freq)} das vezes, ${how} em ${pct(agree)} delas.`,
        });
      });
    };
    winners.forEach((s) => addStat(s, 1));
    losers.forEach((s) => addStat(s, -1));

    policies.forEach((p) => {
      const other = p.action === "removes" ? "adds" : "removes";
      let k = findKey(INDIRECT_POLICIES, p.action + ":" + p.name);
      let flip = 1;
      if (!k) { k = findKey(INDIRECT_POLICIES, other + ":" + p.name); flip = -1; }
      if (!k) return;
      const total = INDIRECT_POLICIES[k].reduce((a, c) => (c ? c[0] + c[1] + c[2] : a), 0);
      INDIRECT_POLICIES[k].forEach((cell, i) => {
        if (!cell) return;
        const [up, down] = cell;
        const n = up + down;
        const agree = Math.max(up, down) / n;
        const freq = n / total;
        const dir = flip * (up >= down ? 1 : -1);
        const verb = k.startsWith("adds") ? "adotam" : "removem";
        const raw = up >= down ? "subiu" : "caiu";
        const base = `nas ${total} opções de issues que ${verb} a política ${k.split(":")[1]}, ${KEY_STATS[i]} ${raw} em ${Math.max(up, down)}`;
        ev[i].push({
          dir,
          weight: (2 * agree - 1) * freq,
          text: `Política “${p.verb}: ${p.name}” → ${KEY_STATS[i]} ${dir > 0 ? "sobe" : "cai"}. Base: ${base}${flip < 0 ? " (aqui é o contrário, então o efeito se inverte)" : ""}.`,
        });
      });
    });
    return ev;
  }

  // Decide o que mostrar para uma estatística: listada direto, provável por
  // tabela, sinais opostos ou nada.
  function verdict(name, data, evidence) {
    const has = (list) => list.some((x) => x.toLowerCase() === name.toLowerCase());
    if (has(data.winners)) return { state: "up", evidence };
    if (has(data.losers)) return { state: "down", evidence };
    const up = evidence.filter((e) => e.dir > 0).reduce((a, e) => a + e.weight, 0);
    const down = evidence.filter((e) => e.dir < 0).reduce((a, e) => a + e.weight, 0);
    if (!up && !down) return { state: null, evidence };
    // Peso baixo = a estatística ligada só às vezes puxa esta (ex.: Rudeness
    // mexe em Political Freedom em só ~1 de cada 5 issues): "talvez".
    if (up >= 2 * down) return { state: up >= 0.3 ? "likely-up" : "maybe-up", evidence };
    if (down >= 2 * up) return { state: down >= 0.3 ? "likely-down" : "maybe-down", evidence };
    return { state: "mixed", evidence };
  }

  const CHIP = {
    up: ["mwq-pos", "▲ sobe", "Listada em Winners pelo jogo."],
    down: ["mwq-neg", "▼ cai", "Listada em Losers pelo jogo."],
    "likely-up": ["mwq-pos mwq-inferred", "▲ provável", "O jogo não lista, mas estatísticas ou políticas ligadas a ela sobem/caem. Veja “Por quê?”."],
    "likely-down": ["mwq-neg mwq-inferred", "▼ provável", "O jogo não lista, mas estatísticas ou políticas ligadas a ela sobem/caem. Veja “Por quê?”."],
    "maybe-up": ["mwq-pos mwq-inferred mwq-weak", "▲ talvez", "Pista indireta fraca: o que está ligado a ela só às vezes a puxa. Veja “Por quê?”."],
    "maybe-down": ["mwq-neg mwq-inferred mwq-weak", "▼ talvez", "Pista indireta fraca: o que está ligado a ela só às vezes a puxa. Veja “Por quê?”."],
    mixed: ["mwq-neu mwq-inferred", "? sinais opostos", "Há pistas indiretas nos dois sentidos. Veja “Por quê?”."],
    null: ["mwq-neu", "não listado", "O jogo não lista e nada do que ele lista costuma puxar esta estatística. Ainda pode mudar um pouco."],
  };

  function waChip(name, v) {
    const [cls, label, title] = CHIP[v.state];
    return el("span", { class: "mwq-chip " + cls, title }, el("b", {}, name), label);
  }

  function buildResolutionPanel(data, { compact = false } = {}) {
    const ev = indirectEvidence(data);
    const verdicts = KEY_STATS.map((s, i) => verdict(s, data, ev[i]));
    const panel = el("div", { class: "mwq-panel mwq-wa" + (compact ? " mwq-compact" : "") });
    if (!compact) panel.append(el("div", { class: "mwq-title" }, "📊 Efeito desta resolução"));
    const key = el("div", { class: "mwq-key" });
    KEY_STATS.forEach((s, i) => key.append(waChip(s, verdicts[i])));
    panel.append(key);

    const reasons = [];
    verdicts.forEach((v, i) => {
      if (!v.evidence.length) return;
      const sorted = [...v.evidence].sort((a, b) => b.weight - a.weight);
      reasons.push(el("div", { class: "mwq-why-head" }, KEY_STATS[i] + (v.state === "up" || v.state === "down" ? " (já listada pelo jogo)" : "")));
      sorted.forEach((e) => reasons.push(el("div", { class: e.dir > 0 ? "mwq-adds" : "mwq-removes" }, (e.dir > 0 ? "▲ " : "▼ ") + e.text)));
    });
    if (reasons.length) {
      const det = el("details", {}, el("summary", {}, "Por quê?"));
      reasons.forEach((r) => det.append(r));
      det.append(el("div", { class: "mwq-meta" }, "Relações medidas em 6.868 opções de issues do mwq.dds.nl. As resoluções mexem nas mesmas estatísticas do jogo, então a tendência deve valer, mas o tamanho não é conhecido."));
      panel.append(det);
    }

    if (!compact) {
      const notKey = (x) => !KEY_STATS.some((s) => s.toLowerCase() === x.toLowerCase());
      const up = data.winners.filter(notKey);
      const down = data.losers.filter(notKey);
      if (up.length || down.length) {
        const others = el("div", { class: "mwq-others" });
        if (up.length) others.append(el("div", { class: "mwq-adds" }, "Também sobem: " + up.join(", ")));
        if (down.length) others.append(el("div", { class: "mwq-removes" }, "Também caem: " + down.join(", ")));
        panel.append(others);
      }
      panel.append(el("div", { class: "mwq-meta" }, "Só para membros da WA. O jogo lista só as maiores mudanças numa nação típica, sem dizer o tamanho. “Provável” e “talvez” vêm de estatísticas e políticas que costumam puxar a de cima."));
    }
    return panel;
  }

  // Página de uma resolução: bloco "World Census Analysis".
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
    let box = title;
    while (box && box !== document.body && !/\b(winners|losers)\b/i.test(box.textContent)) box = box.parentElement;
    return box && box !== document.body ? box : null;
  }

  // Lista de resoluções (cartões com Winners/Losers/Policies cada um).
  function findLabels(root = document.body) {
    const labels = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (n.parentElement.closest(".mwq-panel, script, style")) continue;
      const m = LABEL_RE.exec(norm(n.nodeValue));
      if (m) labels.push({ el: n.parentElement, kind: m[1].toLowerCase() });
    }
    return labels;
  }

  // O cartão de um rótulo é o maior ancestral que não tem dois rótulos do mesmo tipo.
  function findCards(labels) {
    const cards = new Map();
    for (const l of labels) {
      let card = l.el;
      for (let p = card.parentElement; p && p !== document.body; p = p.parentElement) {
        const inside = labels.filter((x) => p.contains(x.el));
        const kinds = inside.map((x) => x.kind);
        if (new Set(kinds).size !== kinds.length) break;
        card = p;
      }
      if (!cards.has(card)) cards.set(card, []);
      cards.get(card).push(l);
    }
    return cards;
  }

  // Põe o painel logo depois da última linha de rótulo do cartão.
  function insertAfterRows(card, labels, panel) {
    let lca = labels[0].el.parentElement;
    while (lca && !labels.every((l) => lca.contains(l.el))) lca = lca.parentElement;
    if (labels.length === 1 && lca.parentElement && card.contains(lca.parentElement)) lca = lca.parentElement;
    let row = labels[labels.length - 1].el;
    while (row.parentElement && row.parentElement !== lca) row = row.parentElement;
    row.after(panel);
  }

  function runResolutionPage() {
    if (document.querySelector(".mwq-wa")) return;
    const box = findCensusBox();
    if (box) {
      const data = parseEffectsBox(box);
      if (!data.winners.length && !data.losers.length && !data.policies.length) return;
      addStyle();
      box.parentNode.insertBefore(buildResolutionPanel(data), box);
      return;
    }
    const labels = findLabels();
    if (!labels.length) return;
    addStyle();
    for (const [card, ls] of findCards(labels)) {
      const data = parseEffectsBox(card);
      if (!data.winners.length && !data.losers.length && !data.policies.length) continue;
      insertAfterRows(card, ls, buildResolutionPanel(data, { compact: true }));
    }
  }

  // ---------------------------------------------------------------------------
  // Criação de nação (page=create_nation)
  // ---------------------------------------------------------------------------

  // A página traz, num <script>, a variável quizData com as estatísticas que
  // cada resposta sobe (1) ou desce (0), mas só mostra as da resposta marcada.
  // Os botões de estilo (Anarchic… Tyrannical) têm value="P.E.Po": quanto o
  // governo restringe as liberdades Personal, Economic e Political. O gráfico
  // Freedom mostra 100 menos isso, ou seja, Civil Rights, Economy e Political
  // Freedom de partida.

  // Nomes curtos do questionário -> nomes do World Census (como no mwq.dds.nl).
  const QUIZ_NAMES = {
    Pizza: "Industry: Pizza Delivery", Education: "Public Education", Manufacturing: "Sector: Manufacturing",
    Spirituality: "Religiousness", Defense: "Defense Forces", Apathy: "Political Apathy",
    Fishing: "Industry: Trout Fishing", Weaving: "Industry: Basket Weaving", Healthcare: "Public Healthcare",
    Insurance: "Industry: Insurance", Retail: "Industry: Retail", Gambling: "Industry: Gambling",
    Mining: "Industry: Mining", "Information Technology": "Industry: Information Technology",
    "Book Publishing": "Industry: Book Publishing", "Arms Manufacturing": "Industry: Arms Manufacturing",
  };

  // Lê quizData do texto do <script>, sem executar nada da página.
  function parseQuizData() {
    const src = [...document.scripts].map((x) => x.textContent).find((t) => /var\s+quizData\s*=/.test(t));
    if (!src) return null;
    const body = src.slice(src.search(/var\s+quizData\s*=/));
    const data = {};
    const keyRe = /'(q\d+[a-z]+)'\s*:\s*\[/g;
    const keys = [...body.matchAll(keyRe)];
    keys.forEach((k, i) => {
      const chunk = body.slice(k.index + k[0].length, i + 1 < keys.length ? keys[i + 1].index : undefined);
      data[k[1]] = [...chunk.matchAll(/\[\s*'([^']+)'\s*,\s*'[^']*'\s*,\s*([01])\s*\]/g)].map((m) => ({ name: m[1], up: m[2] === "1" }));
    });
    return Object.keys(data).length ? data : null;
  }

  const SHORT = { "Civil Rights": "CR", Economy: "EC", "Political Freedom": "PF" };
  const QUIZ_MARK = { up: "▲", down: "▼", "likely-up": "(▲)", "likely-down": "(▼)", "maybe-up": "(▲)", "maybe-down": "(▼)", mixed: "?", null: "–" };

  function quizBadge(effects) {
    const census = (n) => QUIZ_NAMES[n] || n;
    const data = {
      winners: effects.filter((e) => e.up).map((e) => census(e.name)),
      losers: effects.filter((e) => !e.up).map((e) => census(e.name)),
      policies: [],
    };
    const ev = indirectEvidence(data);
    const box = el("span", { class: "mwq-cn" });
    const tips = [];
    KEY_STATS.forEach((s, i) => {
      const v = verdict(s, data, ev[i]);
      const cls = /up/.test(v.state || "") ? "mwq-cn-up" : /down/.test(v.state || "") ? "mwq-cn-down" : "mwq-cn-neu";
      box.append(el("span", { class: cls + (/likely|maybe|mixed/.test(v.state || "") ? " mwq-cn-inf" : "") }, SHORT[s] + " " + QUIZ_MARK[v.state]));
      const head = s + ": " + CHIP[v.state][1];
      const why = v.state === "up" || v.state === "down" ? " (o jogo lista)" : "";
      tips.push(head + why + [...v.evidence].sort((a, b) => b.weight - a.weight).slice(0, 3).map((e) => "\n  • " + e.text).join(""));
    });
    box.title = tips.join("\n\n");
    return box;
  }

  function runCreateNationPage() {
    if (document.querySelector(".mwq-cn")) return;
    const quiz = parseQuizData();
    const styles = document.querySelectorAll('input[type=radio][name="style"]');
    if (!quiz && !styles.length) return;
    addStyle();

    // Estilos: mostra Civil Rights / Economy / Political Freedom de partida.
    styles.forEach((input) => {
      const label = document.querySelector('label[for="' + input.id + '"]');
      const parts = String(input.value).split(".").map(Number);
      if (!label || parts.length !== 3 || parts.some(isNaN)) return;
      const free = parts.map((x) => 100 - x);
      label.append(el("span", { class: "mwq-cn mwq-cn-style", title: "Ponto de partida, o mesmo que o gráfico Freedom mostra: Civil Rights " + free[0] + ", Economy " + free[1] + ", Political Freedom " + free[2] + " (de 0 a 100)." },
        ...free.map((f, i) => el("span", {}, Object.values(SHORT)[i] + " " + f))));
    });

    if (quiz) {
      Object.entries(quiz).forEach(([id, effects]) => {
        const label = document.querySelector('label[for="' + id + '"]');
        if (label) label.append(quizBadge(effects));
      });
      const first = document.querySelector("p.question");
      if (first) {
        first.parentNode.insertBefore(el("div", { class: "mwq-panel mwq-cn-legend" },
          "📊 Embaixo de cada resposta: CR = Civil Rights, EC = Economy, PF = Political Freedom. ",
          "▲/▼ = o jogo lista esse efeito; (▲)/(▼) = efeito indireto provável, medido nas issues do mwq.dds.nl; ? = sinais opostos; – = nada indica mudança. ",
          "Passe o mouse para ver o porquê. Os botões de estilo mostram o ponto de partida de cada liberdade (0 a 100)."), first);
      }
    }
  }

  // ---------------------------------------------------------------------------

  if (/page=show_dilemma/.test(location.href)) runIssuePage();
  else if (/page=dilemmas/.test(location.href)) runListPage();
  else if (/page=create_nation/.test(location.href)) runCreateNationPage();
  else runResolutionPage();
})();
