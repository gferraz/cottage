# Inventário da migração cartesiana

O contrato é X crescente para a direita de quem olha para a fachada, Y crescente da frente para os fundos e Z crescente para cima. A origem de implantação das plantas ativas fica no primeiro vértice frontal do terreno; coordenadas X à esquerda dessa origem são negativas.

## Arquivos em uso

- As cinco plantas JSON5 na raiz já têm implantação cartesiana e usam temporariamente `site_coordinate_system: "cartesian"`.
- Os cinco exemplos carregáveis em `examples/` declaram coordenadas cartesianas e não têm implantação de terreno a converter.

## Arquivos históricos

- `migration/legacy-site/` preserva as cinco implantações anteriores para comparar posição e relevo.
- `examples/legacy/` contém exemplos no sistema anterior para testes de migração.
- `archive/`, incluindo `archive/broken/`, reúne estudos históricos; parte usa geometria ou implantação anteriores. Não são plantas ativas.
- `test/fixtures/`, incluindo `test/fixtures/legacy/` e `test/fixtures/archive/`, guarda entradas históricas para testes; algumas têm implantação anterior.

Esses arquivos permanecem identificados como históricos durante a transição. Antes da retirada definitiva do suporte legado, decidir quais devem ser convertidos e quais devem continuar apenas como registros ou ser substituídos nos testes.

## Verificações pendentes

- Conferir em todas as plantas ativas a planta baixa, fachadas, perspectiva, sobreposições e exportações, comparando com os registros anteriores.
- A planta e a fachada frontal das kitnets foram verificadas no navegador após o ajuste da margem do terreno; a edificação não aparece mais cortada lateralmente.
- Migrar o modelo interno para o contrato cartesiano, revisar as fronteiras de saída e retirar a adaptação temporária de implantação e seu marcador após a conversão.

A primeira troca experimental do modelo interno para o adaptador cartesiano direto apresentou 60 falhas. Após ajustar as verificações para cada referencial e preservar testes explícitos da reflexão histórica, as duas suítes passam: a padrão e a experimental cartesiana. A mudança ainda não foi ativada na aplicação; a validação visual e das exportações no modelo cartesiano permanece pendente.

## Diagnóstico da troca experimental

Na primeira execução experimental com os adaptadores padrão invertidos, 60 testes falharam. A tabela registra o diagnóstico inicial por arquivo; após os ajustes, a suíte experimental completa passa. Isso não substitui a revisão visual nem a comparação das exportações no modelo cartesiano.

| Área | Arquivos com falhas (quantidade) | Situação |
| --- | --- | --- |
| Seleção de referencial e base | `cartesian-coordinates` (2), `coordinate-baseline` (5), `config-defaults` (1) | A seleção do referencial pelo adaptador padrão foi corrigida; revisar expectativas refletidas e comparação física. |
| Cômodos e referências | `geometry-contracts` (6), `item-inner-references` (5), `item-references` (1), `room-items` (4), `parameters-locations` (2), `upper-room-layout` (1) | Testes diretos novos cobrem limites internos, dependências, zonas e aberturas de laje; revisar partes compostas, itens e diagnósticos restantes. |
| Escadas e paredes | `cottage-level-stairs` (2), `split-ground-levels` (1), `stair-anchor-room` (6), `stair-path` (2), `stairs-collection` (1), `stairs-project` (1), `wall-undersides` (8) | Comparar geometria física, direção dos lances e limites de paredes. |
| Aberturas e saídas | `opening-collections` (4), `opening-equivalence` (2), `table-chairs` (1), `paths` (1) | Revisar posições, rotações, lados e caminhos; DXF aparece no grupo de base. |
| Implantação e preparação | `building-placement` (1), `project-preparation` (2) | Substituir comparações dependentes do referencial interno por equivalência de posição física e relevo. |
| Outra falha | 1 resultado sem arquivo de teste identificado no registro | Localizar na próxima execução detalhada. |

A aplicação ainda usa o modelo histórico como padrão. Os testes diretos são executados por injeção e não alteram a convenção do modelo em produção.

### Escadas e paredes: primeira correção

Os testes de `stair-anchor-room.test.js` agora verificam a mesma posição física nos dois referenciais: o eixo histórico troca os nomes internos das paredes laterais, enquanto o cartesiano associa `left` ao menor X. Foram acrescentadas comparações para ancoragem, limites compartilhados, direção do lance e afastamento da escada do cottage em relação à parede do escritório. Os 11 testes do arquivo passam tanto com o padrão atual quanto com o cartesiano experimental:

```sh
node --test test/stair-anchor-room.test.js
node --require ./test/helpers/cartesian-default.js --test test/stair-anchor-room.test.js
```

Os demais grupos de escadas, paredes, cômodos, aberturas, itens, lajes, percursos e DXF também foram adaptados e passam nas duas suítes. Isso não ativa o modelo cartesiano na aplicação.

Para executar toda a suíte no referencial experimental:

```sh
node --require ./test/helpers/cartesian-default.js --test test/*.test.js
```
