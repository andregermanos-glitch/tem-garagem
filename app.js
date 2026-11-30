import { normStreet, prettyStreet, titleCase, streetType } from "./normalize.js";
import { decode, infer } from "./engine.js";

const $ = (s) => document.querySelector(s);
const DATA = "data/";
const state = { meta: null, streets: null, shards: new Map() };

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ------------------------------------------------------------------ dados
async function loadMeta() {
  try {
    const r = await fetch(DATA + "meta.json", { cache: "no-cache" });
    if (!r.ok) throw 0;
    state.meta = await r.json();
    const m = state.meta;
    $("#base-info").textContent =
      `Base do IPTU${m.exercicio ? " " + m.exercicio : ""}: ${m.registros.toLocaleString("pt-BR")} unidades, ` +
      `${m.enderecos.toLocaleString("pt-BR")} endereços. Atualizada em ${new Date(m.gerado_em + "T12:00").toLocaleDateString("pt-BR")}.`;
  } catch {
    state.meta = null;
    $("#base-info").textContent = "A base do IPTU ainda não foi carregada neste site. Por enquanto, o app oferece só a verificação visual pelo Street View.";
  }
}

async function loadStreets() {
  if (state.streets) return state.streets;
  const r = await fetch(DATA + "streets.json");
  if (!r.ok) throw new Error("Não foi possível carregar o índice de ruas.");
  const raw = await r.json();
  state.streets = raw.map(([key, codlog, nome, bairro, ceps, n]) => ({ key, codlog, nome, bairro, ceps: ceps ? ceps.split(",") : [], n }));
  return state.streets;
}

async function loadRecords(codlog) {
  const i = Number(codlog) % state.meta.shards;
  if (!state.shards.has(i)) {
    const r = await fetch(`${DATA}s/${String(i).padStart(4, "0")}.json`);
    if (!r.ok) throw new Error("Falha ao carregar os dados desta rua.");
    state.shards.set(i, await r.json());
  }
  return state.shards.get(i)[codlog] || {};
}

async function viaCep(cep) {
  const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
  if (!r.ok) throw new Error("Não consegui consultar o CEP agora. Tente pelo nome da rua.");
  const j = await r.json();
  if (j.erro) throw new Error("CEP não encontrado. Confira os números ou digite o nome da rua.");
  return j;
}

// ------------------------------------------------------------------ busca
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length; if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
// Similaridade entre nomes normalizados: média do melhor casamento de cada palavra
// digitada (tolerante a erros de digitação), penalizando palavras sobrando.
function similarity(q, k) {
  if (q === k) return 1;
  const a = q.split(" "), b = k.split(" ");
  let sum = 0;
  for (const t of a) {
    let best = 0;
    for (const u of b) {
      const sim = u.startsWith(t) && t.length >= 3 ? 0.95 : 1 - lev(t, u) / Math.max(t.length, u.length);
      if (sim > best) best = sim;
    }
    sum += best;
  }
  return (sum / a.length) * (0.85 + 0.15 * Math.min(a.length, b.length) / Math.max(a.length, b.length));
}

function findStreets(name, cep, bairro) {
  const key = normStreet(name);
  if (!key) return { exact: [], fuzzy: [] };
  let exact = state.streets.filter((s) => s.key === key);
  const tipo = streetType(name);
  if (tipo && exact.length > 1) {
    const byType = exact.filter((s) => streetType(s.nome) === tipo || s.nome.toUpperCase().startsWith(tipo + " "));
    if (byType.length) exact = byType;
  }
  if (cep && exact.length > 1) {
    const c5 = cep.slice(0, 5);
    const byCep = exact.filter((s) => s.ceps.includes(c5));
    if (byCep.length) exact = byCep;
  }
  if (bairro && exact.length > 1) {
    const b = normStreet(bairro);
    const byB = exact.filter((s) => normStreet(s.bairro) === b);
    if (byB.length) exact = byB;
  }
  if (exact.length) return { exact, fuzzy: [] };
  const scored = [];
  for (const s of state.streets) {
    const sc = similarity(key, s.key);
    if (sc >= 0.6) scored.push([sc + Math.min(s.n, 500) / 50000, s]);
  }
  scored.sort((x, y) => y[0] - x[0]);
  return { exact: [], fuzzy: scored.slice(0, 8).map((x) => x[1]) };
}

function parseQuery(q, n) {
  q = q.trim();
  const cep = q.replace(/\D/g, "");
  if (/^\d{5}-?\d{3}$/.test(q) || (cep.length === 8 && /^[\d.\-\s]+$/.test(q))) return { cep, num: n };
  let num = n, street = q, bairro = "";
  const m = q.match(/^(.*?)[,\s]+(?:n[ºo°.]?\s*)?(\d{1,5})(?:\s*[-,]\s*(.*))?$/i);
  if (m && m[1].trim().length > 2) { street = m[1]; num = num || m[2]; bairro = (m[3] || "").trim(); }
  else if (num) street = q.replace(/,.*$/, "");
  return { street: street.trim(), num, bairro };
}

// ------------------------------------------------------------------ UI
const status = (msg, err = false) => { const el = $("#status"); el.textContent = msg || ""; el.classList.toggle("err", err); };

function show(id, html) {
  for (const s of ["#choices", "#result"]) { $(s).hidden = s !== id; if (s !== id) $(s).innerHTML = ""; }
  if (id) { $(id).innerHTML = html; $(id).hidden = false; }
}

const BAIRRO_ABBR = [[/\bVL\b/g, "VILA"], [/\bJDS\b/g, "JARDINS"], [/\bJD\b/g, "JARDIM"], [/\bPQ\b/g, "PARQUE"],
  [/\bCJ\b/g, "CONJUNTO"], [/\bSTO\b/g, "SANTO"], [/\bSTA\b/g, "SANTA"], [/\bS\b/g, "SÃO"], [/\bCD\b/g, "CIDADE"],
  [/\bRES\b/g, "RESIDENCIAL"], [/\bCHAC\b/g, "CHÁCARA"], [/\bN\s?SRA\b/g, "NOSSA SENHORA"]];
const prettyBairro = (b) => titleCase(BAIRRO_ABBR.reduce((acc, [re, v]) => acc.replace(re, v), (b || "").toUpperCase()));

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function splitStreet(nome) {
  const p = prettyStreet(nome);
  const m = p.match(/^(Rua particular|Travessa particular|Rua|Avenida|Alameda|Praça|Travessa|Estrada|Largo|Viaduto|Rodovia|Passagem|Vila|Beco|Ponte|Parque|Escadaria|Jardim|Conjunto|Viela|Ladeira|Caminho|Acesso|Servidão|Via)\s+(.+)$/);
  return m ? { tipo: m[1], nome: m[2], full: p } : { tipo: "", nome: p, full: p };
}

function placaHTML(nome, num, bairro, cep) {
  const s = splitStreet(nome);
  const cepTxt = cep ? `CEP ${cep.slice(0, 5)}-${cep.slice(5)}` : "";
  return `<div class="placa" role="img" aria-label="${esc(s.full)}, ${esc(num)}">
    ${s.tipo ? `<div class="tipo">${esc(s.tipo)}</div>` : ""}
    <div class="numero">${esc(num)}</div>
    <div class="nome">${esc(s.nome)}</div>
    <div class="rodape"><span>${esc(prettyBairro(bairro || ""))}</span><span>${esc(cepTxt)}</span></div>
  </div>`;
}

function mapsLinks(addr, geo) {
  const q = encodeURIComponent(addr);
  const sv = geo ? `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${geo.lat},${geo.lon}`
                 : `https://www.google.com/maps/search/?api=1&query=${q}`;
  return { sv, map: `https://www.google.com/maps/search/?api=1&query=${q}` };
}

function fachadaHTML(addr) {
  const key = store.get("gkey", "");
  if (!key) return "";
  const src = `https://maps.googleapis.com/maps/api/streetview?size=640x400&fov=85&source=outdoor&location=${encodeURIComponent(addr)}&key=${encodeURIComponent(key)}`;
  return `<figure class="fachada"><img src="${esc(src)}" alt="Fachada aproximada pelo Street View" loading="lazy" onerror="this.parentNode.remove()"></figure>`;
}

const fmtSQL = (d) => d && d.length === 11 ? `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,10)}-${d.slice(10)}` : d;
const n0 = (x) => Number(x).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function renderResult({ nome, num, bairro, cep, rec, verdict, neighbors, note }) {
  const addr = `${splitStreet(nome).full}, ${num} - ${prettyBairro(bairro || "")}, São Paulo - SP`;
  const links = mapsLinks(addr);
  const v = verdict;
  let meter = "";
  if (v.range) meter = `<div class="medidor" aria-hidden="true"><i style="left:${v.range[0]}%;right:${100 - v.range[1]}%"></i></div>`;
  const faixa = v.range ? `${v.range[0]}–${v.range[1]}%<small>probabilidade estimada</small>` : `<small>sem base para estimar</small>`;
  const evid = v.ev.map(([t, w]) => `<li class="${w === "+" ? "mais" : w === "-" ? "menos" : "neutro"}">${esc(t)}</li>`).join("");
  const dados = rec ? `<details class="dados"><summary>Dados do IPTU</summary><dl>
      <dt>Uso principal</dt><dd>${esc(rec.usoTxt || "—")}</dd>
      <dt>Padrão</dt><dd>${esc(rec.padTxt || "—")}</dd>
      <dt>Unidades no número</dt><dd>${rec.n}</dd>
      <dt>Vagas autônomas</dt><dd>${rec.gar}</dd>
      <dt>Ano de construção</dt><dd>${rec.ano || "—"}</dd>
      <dt>Pavimentos</dt><dd>${rec.pav || "—"}</dd>
      <dt>Área do terreno</dt><dd>${rec.at ? n0(rec.at) + " m²" : "—"}</dd>
      <dt>Área construída (soma)</dt><dd>${rec.ac ? n0(rec.ac) + " m²" : "—"}</dd>
      <dt>Área ocupada</dt><dd>${rec.ao ? n0(rec.ao) + " m²" : "—"}</dd>
      <dt>Testada</dt><dd>${rec.test ? n0(rec.test) + " m" : "—"}</dd>
      <dt>Contribuinte (SQL)</dt><dd>${esc(fmtSQL(rec.sql) || "—")}</dd>
    </dl></details>` : "";
  const viz = neighbors && neighbors.length
    ? `<h3>Números cadastrados nesta rua mais próximos</h3><div class="vizinhos">${neighbors.map((x) => `<button type="button" data-num="${x}">${x}</button>`).join("")}</div>` : "";

  show("#result", `
    ${placaHTML(nome, num, bairro, cep || rec?.cep)}
    <div class="verdict v-${v.code}">
      <div class="palavra">${esc(v.label)}</div>
      <div class="faixa">${faixa}</div>
      ${meter}
    </div>
    <p class="headline">${esc(v.headline)}</p>
    ${note ? `<p class="note">${esc(note)}</p>` : ""}
    ${evid ? `<ul class="evid">${evid}</ul>` : ""}
    ${v.notes.map((t) => `<p class="note">${esc(t)}</p>`).join("")}
    ${viz}
    ${fachadaHTML(addr)}
    <div class="acoes">
      <a class="cheio" id="lnk-sv" href="${links.sv}" target="_blank" rel="noopener">Ver a fachada no Street View</a>
      <a href="${links.map}" target="_blank" rel="noopener">Abrir no mapa</a>
      <button type="button" id="btn-share">Compartilhar</button>
    </div>
    ${dados}`);
  const res = $("#result");
  res.classList.remove("entra"); void res.offsetWidth; res.classList.add("entra");
  res.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });

  $("#btn-share").onclick = async () => {
    const text = `${splitStreet(nome).full}, ${num}: ${v.label}${v.range ? ` (${v.range[0]}–${v.range[1]}%)` : ""}. ${v.headline}`;
    try { if (navigator.share) await navigator.share({ title: "Garage Check", text, url: location.href }); else { await navigator.clipboard.writeText(text); status("Resumo copiado."); } } catch {}
  };
  // Geocodifica para abrir o Street View já no ponto certo.
  geocode(addr).then((g) => { const a = $("#lnk-sv"); if (g && a) a.href = mapsLinks(addr, g).sv; });
}

async function geocode(addr) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(addr)}`, { headers: { "Accept-Language": "pt-BR" } });
    const j = await r.json();
    return j[0] ? { lat: (+j[0].lat).toFixed(6), lon: (+j[0].lon).toFixed(6) } : null;
  } catch { return null; }
}

function renderChoices(list, num, fuzzy) {
  const items = list.map((s, i) => `<li><button type="button" data-i="${i}">
      <span>${esc(prettyStreet(s.nome))}</span><small>${esc(prettyBairro(s.bairro))}${s.ceps[0] ? `, CEP ${s.ceps[0]}-xxx` : ""}</small></button></li>`).join("");
  show("#choices", `<h2>${fuzzy ? "Você quis dizer" : "Há mais de uma rua com esse nome. Qual delas?"}</h2><ul>${items}</ul>`);
  $("#choices").querySelectorAll("button[data-i]").forEach((b) => b.onclick = () => lookup(list[+b.dataset.i], num));
}

async function lookup(street, num, cep) {
  status("Consultando o cadastro…");
  try {
    const recs = await loadRecords(street.codlog);
    const arr = recs[String(+num)];
    const nums = Object.keys(recs).map(Number).filter((x) => x > 0);
    if (!arr) {
      const near = nums.sort((a, b) => Math.abs(a - num) - Math.abs(b - num)).slice(0, 6).sort((a, b) => a - b);
      renderResult({ nome: street.nome, num, bairro: street.bairro, cep,
        verdict: { code: "indet", label: "Não encontrado", range: null, ev: [], notes: [],
          headline: "Este número não aparece no cadastro do IPTU para esta rua." },
        note: "Prédios de esquina e lotes grandes costumam estar cadastrados com outro número. Tente um dos números próximos ou confira pela fachada.",
        neighbors: near });
      wireNeighbors(street, cep);
      status("");
      return;
    }
    const rec = decode(arr, state.meta);
    const verdict = infer(rec);
    renderResult({ nome: street.nome, num: +num, bairro: street.bairro, cep, rec, verdict });
    saveRecent(street, +num, verdict);
    status("");
  } catch (e) { status(e.message || "Algo falhou na consulta. Tente de novo.", true); }
}

function wireNeighbors(street, cep) {
  $("#result").querySelectorAll("button[data-num]").forEach((b) => b.onclick = () => { $("#n").value = b.dataset.num; lookup(street, b.dataset.num, cep); });
}

function renderVisualOnly({ nome, num, bairro, cep, cidade }) {
  renderResult({ nome, num, bairro, cep,
    verdict: { code: "indet", label: "Só visual", range: null, ev: [], notes: [],
      headline: cidade ? `${cidade} não publica o cadastro imobiliário em dados abertos.` : "A base do IPTU ainda não foi carregada." },
    note: "Confira a fachada no Street View: portão de garagem, rampa ou guia rebaixada na calçada indicam vaga para carro." });
}

// ------------------------------------------------------------------ recentes
function saveRecent(s, num, v) {
  const list = store.get("recent", []).filter((x) => !(x.codlog === s.codlog && x.num === num));
  list.unshift({ codlog: s.codlog, nome: s.nome, bairro: s.bairro, num, label: v.label });
  store.set("recent", list.slice(0, 8));
  renderRecent();
}
function renderRecent() {
  const list = store.get("recent", []);
  $("#recent-list").innerHTML = list.map((x, i) => `<li><button type="button" data-i="${i}">
    <span>${esc(prettyStreet(x.nome))}, ${x.num}</span><small>${esc(prettyBairro(x.bairro))}: ${esc(x.label)}</small></button></li>`).join("");
  $("#recent-list").querySelectorAll("button").forEach((b) => b.onclick = async () => {
    const x = list[+b.dataset.i]; $("#q").value = prettyStreet(x.nome); $("#n").value = x.num; selectTab("consultar");
    await loadStreets(); lookup(state.streets.find((s) => s.codlog === x.codlog) || x, x.num);
  });
}

// ------------------------------------------------------------------ submit
$("#search").addEventListener("submit", async (e) => {
  e.preventDefault();
  const go = $("#go"); go.disabled = true;
  try {
    let { street, cep, num, bairro = "" } = parseQuery($("#q").value, $("#n").value.replace(/\D/g, ""));
    let cidade = "";
    if (cep) {
      status("Consultando o CEP…");
      const c = await viaCep(cep);
      street = c.logradouro; bairro = c.bairro; cidade = c.localidade;
      if (!street) throw new Error("Este CEP é geral da cidade. Digite o nome da rua.");
      if (cidade !== "São Paulo") {
        if (!num) throw new Error("Informe o número do imóvel.");
        renderVisualOnly({ nome: street, num, bairro, cep, cidade: `${cidade} (${c.uf})` }); status(""); return;
      }
    }
    if (!num) { $("#n").focus(); throw new Error("Informe o número do imóvel."); }
    if (!state.meta) { renderVisualOnly({ nome: street, num, bairro, cep }); status(""); return; }
    status("Procurando a rua…");
    await loadStreets();
    const { exact, fuzzy } = findStreets(street, cep, bairro);
    if (exact.length === 1) return await lookup(exact[0], num, cep);
    if (exact.length > 1) { status(""); return renderChoices(exact, num, false); }
    if (fuzzy.length) { status(""); return renderChoices(fuzzy, num, true); }
    show(null); throw new Error("Rua não encontrada no cadastro da capital. Confira a grafia ou tente pelo CEP.");
  } catch (err) {
    show(null);
    status(err.message || "Algo falhou na consulta. Tente de novo.", true);
  } finally { go.disabled = false; }
});

// ------------------------------------------------------------------ abas
const TABS = ["consultar", "recentes", "sobre"];
function selectTab(name, focus = false) {
  for (const t of TABS) {
    const on = t === name, tab = $("#aba-" + t);
    tab.setAttribute("aria-selected", on); tab.tabIndex = on ? 0 : -1;
    $("#painel-" + t).hidden = !on;
    if (on && focus) tab.focus();
  }
}
TABS.forEach((t, i) => {
  const tab = $("#aba-" + t);
  tab.onclick = () => selectTab(t);
  tab.onkeydown = (e) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (d) { e.preventDefault(); selectTab(TABS[(i + d + TABS.length) % TABS.length], true); }
  };
});

// ------------------------------------------------------------------ ajustes
$("#btn-settings").onclick = () => { $("#gkey").value = store.get("gkey", ""); $("#settings").showModal(); };
$("#settings").addEventListener("close", () => {
  if ($("#settings").returnValue === "ok") { store.set("gkey", $("#gkey").value.trim()); status("Ajustes salvos."); }
});

// ------------------------------------------------------------------ início
(async () => {
  await loadMeta();
  renderRecent();
  if (state.meta && "requestIdleCallback" in window) requestIdleCallback(() => loadStreets().catch(() => {}));
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
