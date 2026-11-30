// Motor de inferência: transforma o registro agregado do IPTU em um veredito.
// As pontuações são heurísticas (ainda não calibradas com amostra rotulada) —
// por isso o app sempre exibe uma faixa e não um número exato.
import { stripAccents } from "./normalize.js";

const F = ["n","gar","res","uso","pad","ano","pav","at","ac","ao","test","condo","cep","sql","resvg"];

export function decode(arr, meta) {
  const r = Object.fromEntries(F.map((k, i) => [k, arr[i] ?? 0]));
  r.usoTxt = r.uso >= 0 ? meta.usos[r.uso] : "";
  r.padTxt = r.pad >= 0 ? meta.padroes[r.pad] : "";
  const pn = stripAccents(r.padTxt).toUpperCase();
  const m = pn.match(/PADRAO\s*([A-F])\b/);
  r.padLetter = m ? m[1] : "";
  r.padLevel = m ? "ABCDEF".indexOf(m[1]) + 1 : 0;
  const un = stripAccents(r.usoTxt).toUpperCase();
  r.vertical = /APARTAMENTO/.test(un) || /VERTICAL/.test(pn);
  r.horizontalRes = !r.vertical && (/RESIDENC/.test(un) || /RESIDENCIAL HORIZONTAL/.test(pn));
  r.terreno = /TERRENO/.test(un) && r.ac === 0;
  r.livre = Math.max(0, r.at - r.ao);
  return r;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const band = (s) => [clamp(s - 10, 3, 90), clamp(s + 10, 10, 90)];

function level(score) {
  if (score >= 70) return { code: "provavel", label: "Provável" };
  if (score >= 45) return { code: "possivel", label: "Possível" };
  return { code: "improvavel", label: "Improvável" };
}

export function infer(r) {
  const ev = [];   // evidências [texto, peso: +|-|0]
  const notes = [];

  if (r.gar > 0) {
    const s = r.gar === 1 ? "1 vaga de garagem registrada" : `${r.gar} vagas de garagem registradas`;
    ev.push([`${s} como unidade autônoma no IPTU deste endereço`, "+"]);
    if (r.resvg > 0) ev.push([`${r.resvg} de ${r.res} unidades residenciais cadastradas com vaga no complemento`, "+"]);
    if (r.vertical && !r.resvg) ev.push([`Edifício residencial com ${r.res} ${r.res === 1 ? "unidade" : "unidades"}`, "0"]);
    notes.push("Isso confirma que o edifício tem garagem. Não garante vaga para uma unidade específica: confira a matrícula do imóvel ou a convenção do condomínio.");
    return { code: "sim", label: "Sim", score: 95, range: [90, 98], ev, notes,
      headline: r.vertical ? "O edifício tem garagem." : "Há garagem registrada neste endereço." };
  }

  if (r.resvg > 0) {
    const all = r.resvg >= r.res;
    ev.push([r.res === 1 ? "A unidade está cadastrada com vaga no complemento do endereço (por exemplo, “AP 11 E VG”)"
      : `${r.resvg} de ${r.res} unidades residenciais estão cadastradas com vaga no complemento (por exemplo, “AP 11 E VG”)`, "+"]);
    notes.push(all ? "A vaga consta do próprio cadastro das unidades. A matrícula do imóvel continua sendo a prova definitiva."
      : "Nem todas as unidades trazem a vaga no cadastro: para um apartamento específico, confira a matrícula.");
    return { code: "sim", label: "Sim", score: 92, range: [85, 97], ev, notes,
      headline: r.vertical ? "O edifício tem garagem, com vagas vinculadas às unidades." : "O imóvel tem vaga de garagem cadastrada." };
  }

  if (r.terreno || (r.ac === 0 && r.n === 1)) {
    ev.push(["Cadastrado como terreno, sem área construída", "-"]);
    return { code: "nao", label: "Não", score: 8, range: [3, 15], ev, notes,
      headline: "Não há edificação cadastrada neste lote." };
  }

  if (r.vertical) {
    let s = 50;
    ev.push(["Edifício residencial vertical sem vagas autônomas no IPTU", "0"]);
    if (r.ano >= 1990) { s += 20; ev.push([`Construído em ${r.ano} — prédios desta época quase sempre têm garagem`, "+"]); }
    else if (r.ano >= 1975) { s += 10; ev.push([`Construído em ${r.ano}`, "+"]); }
    else if (r.ano && r.ano < 1960) { s -= 20; ev.push([`Construído em ${r.ano} — prédios antigos muitas vezes não têm garagem`, "-"]); }
    else if (r.ano) ev.push([`Construído em ${r.ano}`, "0"]);
    if (r.padLevel >= 4) { s += 15; ev.push([`Padrão construtivo ${r.padLetter} (alto)`, "+"]); }
    else if (r.padLevel === 3) { s += 5; ev.push([`Padrão construtivo ${r.padLetter} (médio)`, "+"]); }
    else if (r.padLevel === 1) { s -= 15; ev.push([`Padrão construtivo ${r.padLetter} (econômico)`, "-"]); }
    else if (r.padLevel) ev.push([`Padrão construtivo ${r.padLetter}`, "0"]);
    if (r.pav >= 8) { s += 5; ev.push([`${r.pav} pavimentos`, "+"]); }
    s = clamp(s, 10, 88);
    notes.push("Vagas vinculadas ao apartamento (acessórias) não aparecem separadas no IPTU. Por isso o resultado é uma estimativa: confirme pela fachada ou pela matrícula.");
    const l = level(s);
    return { ...l, score: s, range: band(s), ev, notes,
      headline: l.code === "provavel" ? "O edifício provavelmente tem garagem, com vagas vinculadas às unidades."
        : l.code === "possivel" ? "Pode haver garagem; os dados cadastrais não permitem afirmar."
        : "É pouco provável que o edifício tenha garagem." };
  }

  if (r.horizontalRes) {
    let s = 40;
    ev.push(["Residência (casa)", "0"]);
    if (r.test >= 8) { s += 15; ev.push([`Frente do lote com ${fmt(r.test)} m — comporta portão de garagem`, "+"]); }
    else if (r.test >= 6) { s += 8; ev.push([`Frente do lote com ${fmt(r.test)} m`, "+"]); }
    else if (r.test > 0 && r.test < 5) { s -= 15; ev.push([`Frente estreita (${fmt(r.test)} m)`, "-"]); }
    if (r.at) {
      if (r.livre >= 40) { s += 10; ev.push([`${fmt(r.livre)} m² de terreno livre (lote de ${fmt(r.at)} m²)`, "+"]); }
      else if (r.livre >= 20) { s += 5; ev.push([`${fmt(r.livre)} m² de terreno livre`, "+"]); }
      else if (r.livre < 10) { s -= 10; ev.push([`Lote quase todo ocupado (${fmt(r.livre)} m² livres)`, "-"]); }
      if (r.at >= 250) { s += 10; ev.push([`Terreno amplo (${fmt(r.at)} m²)`, "+"]); }
    }
    if (r.padLevel >= 3) { s += 15; ev.push([`Padrão construtivo ${r.padLetter}`, "+"]); }
    else if (r.padLevel === 2) { s += 5; ev.push([`Padrão construtivo ${r.padLetter}`, "0"]); }
    else if (r.padLevel === 1) { s -= 10; ev.push([`Padrão construtivo ${r.padLetter} (econômico)`, "-"]); }
    if (r.ano >= 1980) { s += 5; ev.push([`Construída em ${r.ano}`, "+"]); }
    else if (r.ano) ev.push([`Construída em ${r.ano}`, "0"]);
    s = clamp(s, 10, 85);
    notes.push("Em casas o IPTU não informa garagem. A estimativa usa frente, área livre e padrão do lote; garagem coberta conta como área ocupada. A fachada no Street View costuma resolver a dúvida.");
    const l = level(s);
    return { ...l, score: s, range: band(s), ev, notes,
      headline: l.code === "provavel" ? "A casa provavelmente tem espaço para carro."
        : l.code === "possivel" ? "Pode ter garagem. Vale conferir a fachada."
        : "É pouco provável que haja garagem." };
  }

  ev.push([`Uso cadastrado: ${r.usoTxt || "não informado"}`, "0"]);
  notes.push("Para este tipo de uso, o cadastro não permite inferir a existência de garagem. Confira pela fachada.");
  return { code: "indet", label: "Indeterminado", score: null, range: null, ev, notes,
    headline: "Os dados não permitem concluir." };
}

const fmt = (x) => Number(x).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
