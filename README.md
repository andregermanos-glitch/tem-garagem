# Tem garagem?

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
2. No GeoSampa (geosampa.prefeitura.sp.gov.br), abra **Download de arquivos → Cadastro → IPTU**, segure (ou clique com o botão direito) sobre o arquivo do ano mais recente e escolha **Copiar link**.
3. **Actions → Atualizar base do IPTU → Run workflow**, cole o link e confirme. Leva de 5 a 15 minutos.
4. O site fica em `https://<usuario>.github.io/tem-garagem/`. No celular, use **Adicionar à tela inicial**.

Se o GeoSampa recusar o download feito pelo GitHub, baixe o arquivo no computador, crie uma Release (**Releases → Draft a new release**, tag `fonte`), anexe o ZIP e use o link desse anexo no passo 3.

Para atualizar a base no ano seguinte, repita os passos 2 e 3 com o novo arquivo.

## Opcional: foto da fachada

Em **Ajustes** (engrenagem), cole uma chave da Google Maps API com a *Street View Static API* ativa. A foto passa a aparecer no resultado. A chave fica salva só no aparelho.
