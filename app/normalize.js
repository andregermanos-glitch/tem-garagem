// Normalização de logradouros — espelho de scripts/build_data.py (norm_street).
// Qualquer mudança aqui deve ser replicada lá, e vice-versa.
export const STREET_TYPES = new Set([
  "R","RUA","AV","AVENIDA","AL","ALAMEDA","PC","PCA","PRACA","TV","TRAV","TRAVESSA","EST","ESTR",
  "ESTRADA","LGO","LARGO","VD","VIADUTO","ROD","RODOVIA","PS","PSG","PASSAGEM","VIELA","VLA","BC",
  "BECO","PTE","PONTE","VL","VILA","PQ","PARQUE","VIA","ESC","ESCADARIA","PAT","PATIO","PRQ","JD",
  "CJ","CONJUNTO","TUN","TUNEL","COMPLEXO","CPX","ACS","ACESSO","RT","ROTULA","RTL","ESPLANADA","ESP",
]);
export const WORD_CANON = {
  DOUTOR:"DR",DOUTORA:"DRA",PROFESSOR:"PROF",PROFESSORA:"PROFA",GENERAL:"GEN",GAL:"GEN",CORONEL:"CEL",
  ENGENHEIRO:"ENG",PADRE:"PE",PRESIDENTE:"PRES",MARECHAL:"MAL",BRIGADEIRO:"BRIG",CAPITAO:"CAP",
  TENENTE:"TEN",SARGENTO:"SGT",MAJOR:"MAJ",ALMIRANTE:"ALM",DEPUTADO:"DEP",SENADOR:"SEN",VEREADOR:"VER",
  GOVERNADOR:"GOV",MINISTRO:"MIN",DESEMBARGADOR:"DES",COMENDADOR:"COM",CONSELHEIRO:"CONS",
  MONSENHOR:"MONS",SANTO:"STO",SANTA:"STA",NOSSA:"NSA",SENHORA:"SRA",BARAO:"BR",VISCONDE:"VISC",
  CONDE:"CDE",ARCEBISPO:"ARC",CARDEAL:"CARD",MAESTRO:"MTO",DONA:"D",DOM:"D",JORNALISTA:"JORN",
  ARQUITETO:"ARQ",COMANDANTE:"CMTE",DESEMBARGADORA:"DESA",PROFESSORES:"PROFS",SAO:"S",
};
const STOP = new Set(["DE","DA","DO","DAS","DOS","E","D"]);

export const stripAccents = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");

export function normStreet(name) {
  let toks = stripAccents(name).toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  if (toks.length > 1 && STREET_TYPES.has(toks[0])) toks = toks.slice(1);
  return toks.map((t) => WORD_CANON[t] || t).filter((t) => !STOP.has(t)).join(" ");
}

// "R DR ARNALDO" -> "Rua Dr. Arnaldo"
const TYPE_LONG = { R:"Rua",AV:"Avenida",AL:"Alameda",PC:"Praça",PCA:"Praça",TV:"Travessa",EST:"Estrada",
  ESTR:"Estrada",LGO:"Largo",VD:"Viaduto",ROD:"Rodovia",PS:"Passagem",PSG:"Passagem",VL:"Vila",
  BC:"Beco",PTE:"Ponte",PQ:"Parque",ESC:"Escadaria",JD:"Jardim",CJ:"Conjunto" };
const ABBR = new Set(["DR","DRA","PROF","PROFA","GEN","CEL","ENG","PE","PRES","MAL","BRIG","CAP","TEN",
  "SGT","MAJ","ALM","DEP","SEN","VER","GOV","MIN","DES","COM","CONS","MONS","STO","STA","NSA","SRA","VISC","ARQ","CMTE"]);
const LOWER = new Set(["DE","DA","DO","DAS","DOS","E"]);

export function prettyStreet(raw) {
  const toks = (raw || "").trim().split(/\s+/);
  return toks.map((t, i) => {
    const u = t.toUpperCase();
    if (i === 0 && TYPE_LONG[u] && toks.length > 1) return TYPE_LONG[u];
    if (ABBR.has(u)) return u.charAt(0) + u.slice(1).toLowerCase() + ".";
    if (i > 0 && LOWER.has(u)) return u.toLowerCase();
    if (/^[IVXLC]+$/.test(u) && u.length <= 4) return u;
    return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
  }).join(" ");
}

export function titleCase(s) {
  return (s || "").toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (w) => w.toLowerCase());
}
