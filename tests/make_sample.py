#!/usr/bin/env python3
"""Gera um CSV sintético no layout do IPTU de SP (latin-1, separador ';')
para testar o pipeline e o app sem baixar a base real. Dados fictícios."""
import csv
import random
import sys
import zipfile

random.seed(7)
HEADER = [
    "NUMERO DO CONTRIBUINTE", "ANO DO EXERCICIO", "NUMERO DA NL", "DATA DO CADASTRAMENTO",
    "TIPO DE CONTRIBUINTE 1", "NOME DO CONTRIBUINTE 1", "CPF/CNPJ DO CONTRIBUINTE 1",
    "NUMERO DO CONDOMINIO", "CODLOG DO IMOVEL", "NOME DE LOGRADOURO DO IMOVEL",
    "NUMERO DO IMOVEL", "COMPLEMENTO DO IMOVEL", "BAIRRO DO IMOVEL", "REFERENCIA DO IMOVEL",
    "CEP DO IMOVEL", "QUANTIDADE DE ESQUINAS FRENTES", "FRACAO IDEAL", "AREA DO TERRENO",
    "AREA CONSTRUIDA", "AREA OCUPADA", "VALOR DO M2 DO TERRENO", "VALOR DO M2 DE CONSTRUCAO",
    "ANO DA CONSTRUCAO CORRIGIDO", "QUANTIDADE DE PAVIMENTOS", "TESTADA PARA CALCULO",
    "TIPO DE USO DO IMOVEL", "TIPO DE PADRAO DA CONSTRUCAO", "TIPO DE TERRENO",
    "FATOR DE OBSOLESCENCIA",
]
STREETS = [
    ("123455", "R AUGUSTA", "CONSOLAÇÃO", "01305"),
    ("055301", "AV PAULISTA", "BELA VISTA", "01311"),
    ("061859", "R DR ARNALDO", "CERQUEIRA CÉSAR", "01246"),
    ("200011", "R DAS FLORES", "VILA MARIANA", "04117"),
    ("300022", "R DAS FLORES", "ITAQUERA", "08210"),
    ("401234", "AL SANTOS", "JARDIM PAULISTA", "01418"),
    ("512345", "R SAO BENTO", "CENTRO", "01011"),
]
APT = "Apartamento em condomínio"
GAR = "Garagem (unidade autônoma) em edifício em condomínio de uso exclusivamente residencial"
RES = "Residência"
COM = "Loja"


def row(sql, codlog, nome, num, compl, bairro, cep, at, ac, ao, ano, pav, test, uso, padrao, condo="00-0"):
    return [sql, "2026", "1", "01/01/2000", "PESSOA FISICA (CPF)", "FULANO DE TAL", "XXX.XXX.XXX-XX",
            condo, codlog, nome, str(num), compl, bairro, "", cep, "1", "0,0500", str(at), str(ac),
            str(ao), "1000", "2000", str(ano), str(pav), f"{test:.2f}".replace(".", ","), uso, padrao, "Normal", "0,90"]


def main(path):
    rows = []
    sq = 1000
    for codlog, nome, bairro, cep5 in STREETS:
        for num in range(10, 400, 10):
            sq += 1
            cep = f"{cep5}{random.randint(0,999):03d}"
            kind = random.random()
            if kind < 0.35:  # prédio com vagas autônomas
                for u in range(random.randint(8, 30)):
                    rows.append(row(f"{sq:06d}{u:04d}", codlog, nome, num, f"AP {u+1}", bairro, cep, 1200, 85, 600,
                                    random.choice([1972, 1988, 1999, 2012]), 12, 20.0, APT,
                                    f"Residencial vertical - padrão {random.choice('BCD')}", "12-3"))
                for v in range(random.randint(1, 15)):
                    rows.append(row(f"{sq:06d}9{v:03d}", codlog, nome, num, f"VG {v+1}", bairro, cep, 1200, 12, 600,
                                    1999, 12, 20.0, GAR, "Residencial vertical - padrão C", "12-3"))
            elif kind < 0.55:  # prédio sem vagas autônomas
                for u in range(random.randint(6, 20)):
                    rows.append(row(f"{sq:06d}{u:04d}", codlog, nome, num, f"AP {u+1}", bairro, cep, 800, 70, 500,
                                    random.choice([1955, 1968, 1994, 2015]), random.choice([4, 10, 18]), 15.0, APT,
                                    f"Residencial vertical - padrão {random.choice('ABCDE')}", "34-5"))
            elif kind < 0.9:  # casa
                at = random.choice([90, 125, 250, 400])
                ao = int(at * random.uniform(0.5, 0.95))
                rows.append(row(f"{sq:06d}0000", codlog, nome, num, "", bairro, cep, at, int(ao * 1.6), ao,
                                random.choice([1950, 1978, 1995]), 2, random.choice([4.5, 5.0, 8.0, 10.0, 12.0]), RES,
                                f"Residencial horizontal - padrão {random.choice('ABCDE')}"))
            else:  # loja
                rows.append(row(f"{sq:06d}0000", codlog, nome, num, "", bairro, cep, 300, 280, 280, 1980, 1, 10.0,
                                COM, "Comercial horizontal - padrão B"))
    with open(path.replace(".zip", ".csv"), "w", encoding="latin-1", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(HEADER)
        w.writerows(rows)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(path.replace(".zip", ".csv"), "IPTU_2026.csv")
    print(f"{len(rows)} linhas -> {path}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/tmp/IPTU_sample.zip")
