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

A troca experimental do modelo interno para o adaptador cartesiano direto apresentou 60 falhas na suíte: há expectativas e consumidores ainda vinculados ao eixo histórico. A mudança não foi ativada; cada falha deve ser analisada para distinguir expectativas a atualizar de regressões reais antes da virada.
