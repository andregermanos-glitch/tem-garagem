// Normalização de logradouros — espelho de scripts/build_data.py (norm_street).
// Qualquer mudança aqui deve ser replicada lá, e vice-versa.
export const STREET_TYPES = new Set([
  "R","RUA","AV","AVENIDA","AL","ALAMEDA","PC","PCA","PRACA","TV","TRAV","TRAVESSA","EST","ESTR",
  "ESTRADA","LGO","LARGO","VD","VIADUTO","ROD","RODOVIA","PS","PSG","PASSAGEM","VIELA","VLA","BC",
  "BECO","PTE","PONTE","VL","VILA","PQ","PARQUE","VIA","ESC","ESCADARIA","PAT","PATIO","PRQ","JD",
  "CJ","CONJUNTO","TUN","TUNEL","COMPLEXO","CPX","ACS","ACESSO","RT","ROTULA","RTL","ESPLANADA","ESP",
  "LG","ES","VE","VP","RP","TVP","PSP","CM","AC","VCP","RPJ","RV","LD","SV","CP","PCR","TPJ","VEP","VES","CMP","CV","PQM","PT","VLP","LADEIRA","CAMINHO","SERVIDAO",
]);
export const WORD_CANON = {
  DOUTOR:"DR",DOUTORA:"DRA",PROFESSOR:"PROF",PROFESSORA:"PROFA",GENERAL:"GEN",GAL:"GEN",CORONEL:"CEL",
  ENGENHEIRO:"ENG",PADRE:"PDE",PE:"PDE",PRESIDENTE:"PRES",MARECHAL:"MAL",BRIGADEIRO:"BRIG",CAPITAO:"CAP",
  TENENTE:"TTE",TEN:"TTE",SARGENTO:"SARG",SGT:"SARG",SOLDADO:"SOLD",MAJOR:"MAJ",ALMIRANTE:"ALM",DEPUTADO:"DEP",SENADOR:"SEN",VEREADOR:"VER",
  GOVERNADOR:"GOV",MINISTRO:"MIN",DESEMBARGADOR:"DES",COMENDADOR:"COM",CONSELHEIRO:"CONS",
  MONSENHOR:"MONS",SANTO:"STO",SANTA:"STA",NOSSA:"NSA",SENHORA:"SRA",BARAO:"BR",VISCONDE:"VISC",
  CONDE:"CDE",ARCEBISPO:"ARC",CARDEAL:"CARD",MAESTRO:"MTO",DONA:"D",DOM:"D",JORNALISTA:"JORN",
  ARQUITETO:"ARQ",COMANDANTE:"CMTE",DESEMBARGADORA:"DESA",PROFESSORES:"PROFS",SAO:"S",
};
const PHRASES = [[" NSA SRA ", " NSRA "], [" N SRA ", " NSRA "], [" NS SRA ", " NSRA "]];
const STOP = new Set(["DE","DA","DO","DAS","DOS","E","D"]);

export const stripAccents = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");

export function normStreet(name) {
  let toks = stripAccents(name).toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  if (toks.length > 1 && STREET_TYPES.has(toks[0])) toks = toks.slice(1);
  let s = " " + toks.map((t) => WORD_CANON[t] || t).join(" ") + " ";
  for (const [a, b] of PHRASES) s = s.split(a).join(b);
  return s.split(" ").filter((t) => t && !STOP.has(t)).join(" ");
}

// "R DR ARNALDO" -> "Rua Doutor Arnaldo"
const TYPE_LONG = { R:"Rua",AV:"Avenida",AL:"Alameda",PC:"Praça",PCA:"Praça",TV:"Travessa",EST:"Estrada",
  ESTR:"Estrada",ES:"Estrada",LG:"Largo",LGO:"Largo",VD:"Viaduto",ROD:"Rodovia",PS:"Passagem",PSG:"Passagem",
  VL:"Vila",BC:"Beco",PTE:"Ponte",PQ:"Parque",ESC:"Escadaria",JD:"Jardim",CJ:"Conjunto",VE:"Viela",
  LD:"Ladeira",CM:"Caminho",AC:"Acesso",RP:"Rua particular",TVP:"Travessa particular",SV:"Servidão",VIA:"Via" };
const EXPAND = { S:"São",STO:"Santo",STA:"Santa",NSRA:"Nossa Senhora",PDE:"Padre",CARD:"Cardeal",TTE:"Tenente",
  SARG:"Sargento",SOLD:"Soldado",BR:"Barão",VISC:"Visconde",MONS:"Monsenhor",MAL:"Marechal",ALM:"Almirante",
  GEN:"General",CEL:"Coronel",CAP:"Capitão",MAJ:"Major",ENG:"Engenheiro",MIN:"Ministro",SEN:"Senador",
  DEP:"Deputado",PRES:"Presidente",BRIG:"Brigadeiro",PROF:"Professor",PROFA:"Professora",DR:"Doutor",
  DRA:"Doutora",DES:"Desembargador",COM:"Comendador",CONS:"Conselheiro",GOV:"Governador",ARQ:"Arquiteto",
  CMTE:"Comandante",JORN:"Jornalista",MTO:"Maestro",VER:"Vereador" };
const LOWER = new Set(["DE","DA","DO","DAS","DOS","E"]);

export function prettyStreet(raw) {
  const toks = (raw || "").trim().split(/\s+/);
  return toks.map((t, i) => {
    const u = t.toUpperCase();
    if (i === 0 && TYPE_LONG[u] && toks.length > 1) return TYPE_LONG[u];
    if (i > 0 && EXPAND[u]) return EXPAND[u];
    if (i > 0 && LOWER.has(u)) return u.toLowerCase();
    if (/^[IVXLC]+$/.test(u) && u.length <= 4) return u;
    return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
  }).join(" ");
}

// Tipo de logradouro como o IPTU abrevia ("Avenida" -> "AV"), para desempatar homônimos.
const TYPE_ABBR = { RUA:"R",R:"R",AVENIDA:"AV",AV:"AV",ALAMEDA:"AL",AL:"AL",PRACA:"PC",PC:"PC",TRAVESSA:"TV",TV:"TV",
  LARGO:"LG",LG:"LG",ESTRADA:"ES",EST:"ES",ESTR:"ES",ES:"ES",VIELA:"VE",LADEIRA:"LD",CAMINHO:"CM",ACESSO:"AC",
  VIADUTO:"VD",PARQUE:"PQ",VILA:"VL",PASSAGEM:"PS" };
export function streetType(name) {
  const t = stripAccents(name).toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").trim().split(/\s+/)[0] || "";
  return TYPE_ABBR[t] || "";
}

export function titleCase(s) {
  return (s || "").toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (w) => w.toLowerCase());
}
