#!/usr/bin/env python3
"""
Tem Garagem? — preparo da base do IPTU (Município de São Paulo).

Lê o arquivo aberto do cadastro imobiliário fiscal (IPTU-EG / TPCL), publicado
no GeoSampa (Decreto municipal nº 56.701/2015), e gera uma base estática
compacta para o app:

  out/meta.json          dicionários (tipos de uso, padrões) e metadados
  out/streets.json       índice de logradouros (nome normalizado -> CODLOG)
  out/s/NNNN.json        fragmentos por CODLOG, agregados por número do imóvel

Privacidade (LGPD): nome e CPF/CNPJ de contribuintes NUNCA são lidos para a
saída — só atributos do imóvel. Uso:

  python scripts/build_data.py --input IPTU_2026.zip --out out
  python scripts/build_data.py --url https://.../IPTU_2026.zip --out out
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import os
import re
import shutil
import sys
import time
import unicodedata
import urllib.request
import zipfile
from collections import Counter, defaultdict

N_SHARDS = 1024
# Complemento que indica vaga de garagem junto da unidade residencial ("AP 11 E VG", "APTO 3 + 2 VAGAS").
RE_VAGA = re.compile(r"\b(VG|VGS|VAGA|VAGAS|GAR|GARAG|GARAGEM|GARAGE|BOX|BX|ESTAC|ESTACIONAMENTO)\b")

# ------------------------------------------------------------------ normalização
# Mantenha idêntico a app/normalize.js
STREET_TYPES = {
    "R", "RUA", "AV", "AVENIDA", "AL", "ALAMEDA", "PC", "PCA", "PRACA", "TV",
    "TRAV", "TRAVESSA", "EST", "ESTR", "ESTRADA", "LGO", "LARGO", "VD",
    "VIADUTO", "ROD", "RODOVIA", "PS", "PSG", "PASSAGEM", "VIELA", "VLA", "BC",
    "BECO", "PTE", "PONTE", "VL", "VILA", "PQ", "PARQUE", "VIA", "ESC",
    "ESCADARIA", "PAT", "PATIO", "PRQ", "JD", "CJ", "CONJUNTO", "TUN", "TUNEL",
    "COMPLEXO", "CPX", "ACS", "ACESSO", "RT", "ROTULA", "RTL", "ESPLANADA", "ESP",
    "LG", "ES", "VE", "VP", "RP", "TVP", "PSP", "CM", "AC", "VCP", "RPJ", "RV", "LD", "SV", "CP", "PCR", "TPJ", "VEP", "VES", "CMP", "CV", "PQM", "PT", "VLP", "LADEIRA", "CAMINHO", "SERVIDAO",
}
WORD_CANON = {
    "DOUTOR": "DR", "DOUTORA": "DRA", "PROFESSOR": "PROF", "PROFESSORA": "PROFA",
    "GENERAL": "GEN", "GAL": "GEN", "CORONEL": "CEL", "ENGENHEIRO": "ENG",
    "PADRE": "PDE", "PE": "PDE", "PRESIDENTE": "PRES", "MARECHAL": "MAL", "BRIGADEIRO": "BRIG",
    "CAPITAO": "CAP", "TENENTE": "TTE", "TEN": "TTE", "SARGENTO": "SARG", "SGT": "SARG", "SOLDADO": "SOLD", "MAJOR": "MAJ",
    "ALMIRANTE": "ALM", "DEPUTADO": "DEP", "SENADOR": "SEN", "VEREADOR": "VER",
    "GOVERNADOR": "GOV", "MINISTRO": "MIN", "DESEMBARGADOR": "DES",
    "COMENDADOR": "COM", "CONSELHEIRO": "CONS", "MONSENHOR": "MONS",
    "SANTO": "STO", "SANTA": "STA", "NOSSA": "NSA", "SENHORA": "SRA",
    "BARAO": "BR", "VISCONDE": "VISC", "CONDE": "CDE", "ARCEBISPO": "ARC",
    "CARDEAL": "CARD", "MAESTRO": "MTO", "DONA": "D", "DOM": "D",
    "JORNALISTA": "JORN", "ARQUITETO": "ARQ", "COMANDANTE": "CMTE",
    "DESEMBARGADORA": "DESA", "PROFESSORES": "PROFS", "SAO": "S",
}
PHRASES = [(" NSA SRA ", " NSRA "), (" N SRA ", " NSRA "), (" NS SRA ", " NSRA ")]
STOP_WORDS = {"DE", "DA", "DO", "DAS", "DOS", "E", "D"}


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def norm_street(name: str) -> str:
    s = strip_accents(name or "").upper()
    s = re.sub(r"[^A-Z0-9 ]+", " ", s)
    toks = s.split()
    if len(toks) > 1 and toks[0] in STREET_TYPES:
        toks = toks[1:]
    toks = [WORD_CANON.get(t, t) for t in toks]
    s = " " + " ".join(toks) + " "
    for a, b in PHRASES:
        s = s.replace(a, b)
    toks = [t for t in s.split() if t not in STOP_WORDS]
    return " ".join(toks)


def norm_header(h: str) -> str:
    s = strip_accents(h or "").upper().replace("﻿", "")
    return re.sub(r"\s+", " ", re.sub(r"[^A-Z0-9/ ]+", " ", s)).strip()


# ------------------------------------------------------------------ colunas
COLS = {
    "sql": ["NUMERO DO CONTRIBUINTE"],
    "condo": ["NUMERO DO CONDOMINIO"],
    "codlog": ["CODLOG DO IMOVEL", "CODLOG"],
    "tipolog": ["TIPO DE LOGRADOURO DO IMOVEL", "TIPO DE LOGRADOURO"],
    "logr": ["NOME DE LOGRADOURO DO IMOVEL", "NOME DO LOGRADOURO DO IMOVEL", "NOME DE LOGRADOURO", "LOGRADOURO DO IMOVEL"],
    "num": ["NUMERO DO IMOVEL"],
    "compl": ["COMPLEMENTO DO IMOVEL"],
    "bairro": ["BAIRRO DO IMOVEL"],
    "cep": ["CEP DO IMOVEL"],
    "at": ["AREA DO TERRENO"],
    "ac": ["AREA CONSTRUIDA"],
    "ao": ["AREA OCUPADA"],
    "ano": ["ANO DA CONSTRUCAO CORRIGIDO", "ANO DA CONSTRUCAO"],
    "pav": ["QUANTIDADE DE PAVIMENTOS"],
    "testada": ["TESTADA PARA CALCULO", "TESTADA"],
    "uso": ["TIPO DE USO DO IMOVEL", "TIPO DE USO"],
    "padrao": ["TIPO DE PADRAO DA CONSTRUCAO", "TIPO DE PADRAO"],
}
REQUIRED = ["codlog", "logr", "num", "uso"]


def map_columns(header: list[str]) -> dict[str, int]:
    nh = [norm_header(h) for h in header]
    out: dict[str, int] = {}
    for key, options in COLS.items():
        for opt in options:
            hit = next((i for i, h in enumerate(nh) if h == opt), None)
            if hit is None:
                hit = next((i for i, h in enumerate(nh) if h.startswith(opt)), None)
            if hit is not None:
                out[key] = hit
                break
    missing = [k for k in REQUIRED if k not in out]
    if missing:
        raise SystemExit(f"Colunas obrigatórias não encontradas: {missing}\nCabeçalho lido: {header}")
    return out


# ------------------------------------------------------------------ leitura
def num(s: str) -> float:
    s = (s or "").strip()
    if not s:
        return 0.0
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return 0.0


def digits(s: str) -> str:
    return re.sub(r"\D", "", s or "")


def download(url: str, dest: str) -> None:
    print(f"Baixando {url}", flush=True)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (tem-garagem data build)"})
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=600) as r, open(dest, "wb") as f:
        shutil.copyfileobj(r, f, 1 << 20)
    print(f"  {os.path.getsize(dest)/1e6:.1f} MB em {time.time()-t0:.0f}s", flush=True)


def open_csv_text(path: str):
    """Devolve (stream de texto, nome) para o CSV, aceitando .zip ou .csv."""
    raw = None
    name = os.path.basename(path)
    if zipfile.is_zipfile(path):
        z = zipfile.ZipFile(path)
        csvs = [i for i in z.infolist() if i.filename.lower().endswith((".csv", ".txt"))]
        if not csvs:
            raise SystemExit(f"Nenhum CSV dentro do ZIP: {[i.filename for i in z.infolist()]}")
        info = max(csvs, key=lambda i: i.file_size)
        name = info.filename
        raw = z.open(info)
        head = z.open(info).read(200_000)
    else:
        raw = open(path, "rb")
        head = open(path, "rb").read(200_000)
    try:
        head.decode("utf-8")
        enc = "utf-8-sig"
    except UnicodeDecodeError:
        enc = "latin-1"
    text = io.TextIOWrapper(raw, encoding=enc, errors="replace", newline="")
    first = head.decode(enc, errors="replace").splitlines()[0]
    delim = ";" if first.count(";") >= first.count(",") else ","
    print(f"Lendo {name} (encoding={enc}, separador='{delim}')", flush=True)
    return text, delim


def build(src: str, out: str) -> None:
    text, delim = open_csv_text(src)
    reader = csv.reader(text, delimiter=delim)
    header = next(reader)
    col = map_columns(header)
    print("Colunas mapeadas:", {k: header[i] for k, i in col.items()}, flush=True)
    year = None
    for i, h in enumerate(header):
        if norm_header(h).startswith("ANO DO EXERCICIO"):
            col["exerc"] = i

    def g(row, key):
        i = col.get(key)
        return row[i].strip() if i is not None and i < len(row) else ""

    usos: dict[str, int] = {}
    padroes: dict[str, int] = {}

    def idx(d, v):
        if v not in d:
            d[v] = len(d)
        return d[v]

    # agg[codlog][numero] = dict
    agg: dict[str, dict[int, dict]] = defaultdict(dict)
    streets: dict[str, dict] = {}
    n_rows = 0
    t0 = time.time()
    for row in reader:
        if not row or len(row) < 4:
            continue
        n_rows += 1
        if n_rows % 500_000 == 0:
            print(f"  {n_rows:,} linhas ({time.time()-t0:.0f}s)", flush=True)
        if year is None and "exerc" in col:
            year = g(row, "exerc") or None
        codlog = digits(g(row, "codlog"))
        if not codlog:
            continue
        numero = int(num(g(row, "num")))
        uso = g(row, "uso")
        padrao = g(row, "padrao")
        uso_n = strip_accents(uso).upper()
        is_gar = "GARAGEM" in uso_n
        is_res = not is_gar and (("RESIDENC" in uso_n) or ("APARTAMENTO" in uso_n))
        cep = digits(g(row, "cep"))[:8]

        a = agg[codlog].get(numero)
        if a is None:
            a = agg[codlog][numero] = {
                "n": 0, "gar": 0, "res": 0, "usos": Counter(), "pads": Counter(),
                "ano": 0, "pav": 0, "at": 0.0, "ac": 0.0, "ao": 0.0, "test": 0.0,
                "condo": 0, "ceps": Counter(), "sql": digits(g(row, "sql")), "resvg": 0,
            }
        a["n"] += 1
        if is_gar:
            a["gar"] += 1
        else:
            a["usos"][idx(usos, uso)] += 1
            if padrao:
                a["pads"][idx(padroes, padrao)] += 1
        if is_res and RE_VAGA.search(strip_accents(g(row, "compl")).upper()):
            a["resvg"] += 1
        if is_res:
            a["res"] += 1
        ano = int(num(g(row, "ano")))
        if ano > 1800 and (a["ano"] == 0 or ano < a["ano"]):
            a["ano"] = ano
        a["pav"] = max(a["pav"], int(num(g(row, "pav"))))
        a["at"] = max(a["at"], num(g(row, "at")))
        a["ac"] += num(g(row, "ac"))
        a["ao"] = max(a["ao"], num(g(row, "ao")))
        a["test"] = max(a["test"], num(g(row, "testada")))
        if digits(g(row, "condo")).strip("0"):
            a["condo"] = 1
        if cep:
            a["ceps"][cep] += 1

        if codlog not in streets:
            tipo = g(row, "tipolog")
            nome = g(row, "logr")
            disp = f"{tipo} {nome}".strip() if tipo and not nome.upper().startswith(tipo.upper()) else nome
            streets[codlog] = {"nome": disp, "bairros": Counter(), "cep5": Counter(), "n": 0}
        s = streets[codlog]
        s["n"] += 1
        b = g(row, "bairro")
        if b:
            s["bairros"][b] += 1
        if cep:
            s["cep5"][cep[:5]] += 1

    print(f"Total: {n_rows:,} registros, {len(streets):,} logradouros, "
          f"{sum(len(v) for v in agg.values()):,} endereços", flush=True)
    if n_rows == 0:
        raise SystemExit("Arquivo vazio.")

    # -------------------------------------------------------------- escrita
    if os.path.exists(out):
        shutil.rmtree(out)
    os.makedirs(os.path.join(out, "s"))

    shards: list[dict] = [dict() for _ in range(N_SHARDS)]
    for codlog, nums in agg.items():
        sh = shards[int(codlog) % N_SHARDS]
        recs = {}
        for numero, a in nums.items():
            uso_i = a["usos"].most_common(1)[0][0] if a["usos"] else -1
            pad_i = a["pads"].most_common(1)[0][0] if a["pads"] else -1
            cep = a["ceps"].most_common(1)[0][0] if a["ceps"] else ""
            recs[str(numero)] = [
                a["n"], a["gar"], a["res"], uso_i, pad_i, a["ano"], a["pav"],
                round(a["at"]), round(a["ac"]), round(a["ao"]), round(a["test"], 1),
                a["condo"], cep, a["sql"], a["resvg"],
            ]
        sh[codlog] = recs
    for i, sh in enumerate(shards):
        with open(os.path.join(out, "s", f"{i:04d}.json"), "w", encoding="utf-8") as f:
            json.dump(sh, f, ensure_ascii=False, separators=(",", ":"))

    st = []
    for codlog, s in streets.items():
        bairro = s["bairros"].most_common(1)[0][0] if s["bairros"] else ""
        ceps = ",".join(c for c, _ in s["cep5"].most_common(6))
        st.append([norm_street(s["nome"]), codlog, s["nome"], bairro, ceps, len(agg[codlog])])
    st.sort()
    with open(os.path.join(out, "streets.json"), "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, separators=(",", ":"))

    meta = {
        "versao": 2,
        "fonte": "Cadastro imobiliário fiscal (IPTU) — Prefeitura de São Paulo / GeoSampa",
        "exercicio": year,
        "gerado_em": time.strftime("%Y-%m-%d"),
        "registros": n_rows,
        "logradouros": len(streets),
        "enderecos": sum(len(v) for v in agg.values()),
        "shards": N_SHARDS,
        "usos": [k for k, _ in sorted(usos.items(), key=lambda kv: kv[1])],
        "padroes": [k for k, _ in sorted(padroes.items(), key=lambda kv: kv[1])],
        "campos": ["unidades", "garagens", "residenciais", "uso", "padrao", "ano",
                   "pavimentos", "area_terreno", "area_construida", "area_ocupada",
                   "testada", "condominio", "cep", "sql", "residenciais_com_vaga"],
    }
    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    total = sum(os.path.getsize(os.path.join(dp, fn)) for dp, _, fns in os.walk(out) for fn in fns)
    print(f"Base gerada em {out}/ ({total/1e6:.1f} MB)", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", help="arquivo local .zip ou .csv")
    ap.add_argument("--url", help="URL para baixar o .zip/.csv do IPTU")
    ap.add_argument("--out", default="out")
    args = ap.parse_args()
    src = args.input
    if args.url:
        src = "iptu_download.bin"
        download(args.url, src)
    if not src:
        ap.error("informe --input ou --url")
    build(src, args.out)


if __name__ == "__main__":
    sys.exit(main())
