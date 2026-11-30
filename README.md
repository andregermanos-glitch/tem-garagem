# Garage Check · OCN

App de navegador (instalável no celular) que estima, por endereço, se um imóvel na cidade de São Paulo tem garagem, usando o cadastro imobiliário fiscal (IPTU) publicado em dados abertos no GeoSampa (Decreto municipal nº 56.701/2015).

## Como funciona

| Situação no IPTU | Resultado |
|---|---|
| Há vagas de garagem cadastradas como unidades autônomas no número | **Sim** (90–98%): o edifício tem garagem |
| Prédio residencial sem vagas autônomas | Estimativa por ano de construção, padrão e altura. Vagas vinculadas ao apartamento não aparecem separadas no IPTU |
| Casa | Estimativa por testada, área livre do lote, padrão e ano |
| Terreno sem construção | **Não** |
| Outros usos ou outros municípios | Só verificação visual (Street View) |

As pontuações são heurísticas e ainda não foram calibradas com uma amostra rotulada, por isso o app mostra uma faixa em vez de um número exato.

**Privacidade:** o processamento descarta nome e CPF/CNPJ dos contribuintes. Só atributos do imóvel vão para o site.

## Estrutura

- `app/`: o site (HTML, CSS e JS puros, sem build)
- `scripts/build_data.py`: converte o CSV do IPTU em uma base estática (índice de ruas e 1.024 fragmentos JSON)
- `.github/workflows/atualizar-base.yml`: baixa o IPTU, gera a base e guarda numa Release chamada `dados`
- `.github/workflows/publicar-site.yml`: publica o app e a base no GitHub Pages a cada mudança no código
- `tests/make_sample.py`: gera um IPTU sintético para testes

## Colocar no ar (tudo pela interface do GitHub)

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. No GeoSampa (geosampa.prefeitura.sp.gov.br), baixe o arquivo do IPTU do ano mais recente. No mapa, abra a camada **Lote** (Cadastro Fiscal), toque no botão de informações ao lado do nome e depois em download → IPTU. Na versão em lista, o caminho é **Download de Arquivos → 12_Cadastro → IPTU_INTER → XLS_CSV → IPTU_<ano>**.
3. Neste repositório: **Releases → Draft a new release**, tag **`fonte`**, anexe o arquivo baixado e toque em **Publish release**.
4. Pronto: o workflow **Atualizar base do IPTU** começa sozinho e, em 5 a 15 minutos, o site é republicado com a base.

O site fica em `https://<usuario>.github.io/tem-garagem/`. No celular, use **Adicionar à tela inicial**.

O GeoSampa bloqueia downloads automáticos, por isso o arquivo passa pela Release em vez de ser baixado pelo GitHub direto.

**Atualização anual:** edite a Release `fonte`, troque o anexo pelo arquivo do novo ano e salve. O processamento roda de novo.

## Opcional: foto da fachada

Em **Ajustes** (engrenagem), cole uma chave da Google Maps API com a *Street View Static API* ativa. A foto passa a aparecer no resultado. A chave fica salva só no aparelho.
