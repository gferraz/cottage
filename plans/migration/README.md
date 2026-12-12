# Inventário da migração cartesiana

O contrato é X crescente para a direita de quem olha para a fachada, Y crescente da frente para os fundos e Z crescente para cima. A origem de implantação das plantas ativas fica no primeiro vértice frontal do terreno; coordenadas X à esquerda dessa origem são negativas.

## Arquivos em uso

- As plantas atuais estão em `plans/`; o schema compartilhado fica em `src/floor-plan.schema.json`. As plantas usam implantação cartesiana sem marcador separado.
- Os cinco exemplos carregáveis em `plans/examples/` declaram coordenadas cartesianas e não têm implantação de terreno a converter.

## Arquivos históricos

- `plans/migration/legacy-site/` preserva as cinco implantações anteriores para comparar posição e relevo.
- `plans/examples/legacy/` contém exemplos no sistema anterior para testes de migração.
- `plans/archive/`, incluindo `plans/archive/broken/`, reúne estudos históricos; parte usa geometria ou implantação anteriores. Não são plantas ativas.
- `test/fixtures/`, incluindo `test/fixtures/legacy/` e `test/fixtures/archive/`, guarda entradas históricas para testes; algumas têm implantação anterior.

Esses arquivos permanecem identificados como históricos durante a transição. Antes da retirada definitiva do suporte legado, decidir quais devem ser convertidos e quais devem continuar apenas como registros ou ser substituídos nos testes.

## Verificações pendentes

- A revisão visual das cinco plantas ativas no modelo cartesiano experimental foi concluída; a comparação das exportações pertence à próxima etapa.
- A planta e a fachada frontal das kitnets foram verificadas no navegador após o ajuste da margem do terreno; a edificação não aparece mais cortada lateralmente.
- Tratar os arquivos históricos, mantendo a entrada legada durante sua adaptação.

A primeira troca experimental do modelo interno para o adaptador cartesiano direto apresentou 60 falhas. Após ajustar as verificações para cada referencial e preservar testes explícitos da reflexão histórica, as duas suítes passam: a padrão e a experimental cartesiana. O modelo cartesiano passou a ser o padrão da aplicação após a revisão visual e os testes de exportação descritos abaixo.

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

A aplicação usa o modelo cartesiano como padrão; testes históricos continuam usando um adaptador explícito para comparação.

### Escadas e paredes: primeira correção

Os testes de `stair-anchor-room.test.js` agora verificam a mesma posição física nos dois referenciais: o eixo histórico troca os nomes internos das paredes laterais, enquanto o cartesiano associa `left` ao menor X. Foram acrescentadas comparações para ancoragem, limites compartilhados, direção do lance e afastamento da escada do cottage em relação à parede do escritório. Os 11 testes do arquivo passam tanto com o padrão atual quanto com o cartesiano experimental:

```sh
node --test test/stair-anchor-room.test.js
node --require ./test/helpers/cartesian-default.js --test test/stair-anchor-room.test.js
```

Os demais grupos de escadas, paredes, cômodos, aberturas, itens, lajes, percursos e DXF também foram adaptados e passam nas duas suítes. O modelo cartesiano foi posteriormente ativado como padrão.

Para executar toda a suíte no referencial experimental:

```sh
node --require ./test/helpers/cartesian-default.js --test test/*.test.js
```

### Verificação visual do modelo cartesiano

Uma cópia temporária do distribuível com o modelo cartesiano direto foi aberta no navegador. A planta baixa e a fachada frontal de `cottage-left-living.json5` e a fachada e perspectiva de `kitnets-balneario-camboriu.json5` carregaram sem erros de console. As setas das janelas na fachada frontal das kitnets inicialmente apareciam invertidas; a projeção dos símbolos foi corrigida e conferida novamente. A revisão visual foi concluída para as cinco plantas antes da ativação do padrão cartesiano.

### Revisão visual concluída

No navegador, com o modelo cartesiano experimental e a seleção de visibilidade inicial de cada arquivo, foram percorridas a planta baixa, a fachada frontal, as três fachadas secundárias e a perspectiva das cinco plantas:

| Arquivo | Resultado |
| --- | --- |
| `cottage-ferraz-cesar-2-level-floors.json5` | Vistas e terreno carregados; sem erros de console. |
| `cottage-ferraz-cesar-v1.0.json5` | Vistas e terreno carregados; sem erros de console. |
| `cottage-ferraz-cesar-pisos-livres.json5` | Vistas e terreno carregados; sem erros de console. |
| `cottage-left-living.json5` | Vistas e terreno carregados; sem erros de console. |
| `kitnets-balneario-camboriu.json5` | Vistas carregadas; a fachada lateral maior que a área da planta foi reenquadrada e verificada novamente. |

A conferência cobre as vistas apresentadas e as seleções iniciais, não todas as combinações de filtros, dimensões e câmera. A próxima etapa é comparar as exportações HTML e DXF.

### Comparação das exportações

O teste `test/dxf-coordinate-equivalence.test.js` verifica que os DXFs das cinco plantas e os identificadores das aberturas permanecem estáveis após recarregar o modelo cartesiano. Linhas, arcos e textos são comparados por camada e coordenadas físicas, com tolerância de 0,00001 m, sem depender da ordem ou sentido dos segmentos. Também verifica que uma planta legada convertida no carregamento é exportada em coordenadas cartesianas. A comparação encontrou diferenças na posição de criados-mudos, na distribuição das cadeiras de mesas redondas e no fogão de seis bocas; a adaptação temporária foi corrigida. Segmentos de comprimento quase zero deixaram de ser exportados.

Os HTMLs de `cottage-left-living.json5` foram gerados nos dois modelos e abertos no navegador: ambos contêm cinco pavimentos, quatro fachadas e uma imagem de perspectiva, sem scripts. A planta, fachada e perspectiva do HTML cartesiano foram inspecionadas. Os outros quatro HTMLs cartesianos foram gerados e suas fachadas frontais abertas no navegador; a estrutura de pavimentos, fachadas e perspectiva foi conferida. Não foi feita uma comparação visual exaustiva de cada pavimento exportado.

### Padrão cartesiano ativado

O modelo cartesiano foi ativado como padrão. As cinco plantas foram novamente carregadas no distribuível: todas identificaram o referencial `cartesian`, renderizaram cômodos e geraram quatro fachadas. As fachadas frontais do cottage com estar à esquerda e das kitnets foram verificadas no navegador, sem erros de console. A ponte e o marcador de implantação foram removidos; a entrada legada permanece para carregamento e visualização de arquivos históricos.

As exportações têm como alvo apenas o modelo cartesiano. A comparação histórica de DXF foi usada para validar a migração; a reflexão do eixo legado foi removida do exportador DXF. Entradas legadas são convertidas durante o carregamento, antes de qualquer exportação.

A ponte de implantação para o modelo interno histórico e o marcador `site_coordinate_system` foram removidos das plantas ativas e do esquema. O carregamento cartesiano preserva as coordenadas de implantação e relevo sem conversão adicional.

Na verificação da remoção do marcador, `plans/archive/cottage-ferraz-cesar-front-gables.json5`, que declara `coordinate_system: "legacy"` e tem terreno cadastrado, apresentou deslocamento da construção. A posição de `building` ancorada em `terrain.front-start` agora é convertida uma vez na entrada legada, depois da resolução dos limites, sem modificar o arquivo. Planta e fachada foram verificadas no navegador. A conversão de malhas de relevo em arquivos legados declarados como `legacy` não foi validada nesta etapa.
