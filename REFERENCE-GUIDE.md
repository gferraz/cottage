# Guia de referência da planta em JSON

Este guia descreve como escrever arquivos de planta aceitos por [`src/floor-plan.html`](src/floor-plan.html). A estrutura completa de propriedades e tipos está em [`src/floor-plan.schema.json`](src/floor-plan.schema.json); a documentação conceitual e os exemplos adicionais estão no [`README.md`](README.md). O schema ajuda o editor a validar e completar a estrutura, enquanto o carregador também verifica referências, conectividade, ciclos e colisões.

## 1. Formatos aceitos

O carregador aceita JSON estrito, JSONC e JSON5. JSON estrito exige nomes de propriedades entre aspas duplas e não admite comentários nem vírgula final. JSONC/JSON5 também aceitam comentários `//` e `/* ... */`, nomes de propriedades sem aspas, strings com aspas simples e vírgulas finais.

```json5
{
  // Comentário de linha
  title: 'Casa de exemplo',
  floors: [
    { id: "ground", rooms: [], }, // vírgula final
  ],
}
```

Os valores básicos são objetos `{}`, arrays `[]`, strings, números, `true`, `false` e `null`. Coordenadas, dimensões e cotas são dadas em metros, salvo ângulos explicitamente indicados em graus. Para interoperabilidade, prefira números finitos e os campos documentados pelo schema.

## 2. Esqueleto de um projeto

Uma planta de vários níveis normalmente usa `floors`. Cada piso recebe um ID global, uma cota `z0`, ambientes e, opcionalmente, itens, aberturas e outras entidades. O `$schema` aponta para a cópia pública no GitHub Pages, então o exemplo pode ser salvo em qualquer pasta.

```json5
{
  $schema: "https://gferraz.github.io/cottage/floor-plan.schema.json",
  coordinate_system: "cartesian",
  title: "Casa de exemplo",
  summary: "Estudo de dois pavimentos",
  parameters: { altura: 3.0, parede: 0.12 },
  config: {
    floors: { h: "params.altura" },
    walls: { thickness: "params.parede", color: "desejo-ambar" },
    doors: { w: 0.8, h: 2.1, z0: 0 },
    windows: { w: 1.2, h: 1.0, z0: 0.9 },
  },
  floors: [
    {
      id: "ground", label: "Térreo", x0: -4, y0: 2, z0: 0,
      rooms: [
        { id: "living", label: "Sala", pos: ["x0", "y0"], size: [5, 4] },
      ],
    },
    {
      id: "upper", label: "Superior", z0: "ground.z1",
      rooms: [
        { id: "bedroom", label: "Quarto", pos: [0, 0], size: [4, 3] },
      ],
    },
  ],
}
```

Campos frequentes da raiz: `$schema`, `coordinate_system`, `title`, `summary`, `coordinates`, `parameters`, `config`, `viewport`, `terrain`, `building`, `theme`, `solar`, `item-types`, `paths`, `zones`, `floors`, `walls`, `roofs`, `guides`, `stairs`, `slab` e, em planta de nível único, coleções como `rooms`, `items`, `openings`, `windows` e `doors`. O schema lista a estrutura integral.

Uma planta simples, sem coleção de pisos, também pode declarar `rooms`, `items`, `walls`, `roofs`, `stairs`, `doors`, `windows`, `openings`, `z0` e `h` ou `z1` diretamente na raiz. Em projetos com `floors`, as coleções próprias de cada piso ficam em `floors[n]`; paredes, telhados, caminhos e escadas independentes também podem ser coleções de projeto.

## 3. Coordenadas e formas geométricas

O sistema padrão é cartesiano: X cresce para a direita, Y cresce da frente para os fundos e Z cresce para cima. `coordinate_system: "legacy"` identifica o sistema antigo e está depreciado. Coordenadas negativas são válidas.

Várias entidades retangulares aceitam estas formas equivalentes:

```json5
// Origem + dimensões planares
{ pos: [2, 3], size: [4, 5] }

// Caixa com largura (X), comprimento (Y) e altura (Z)
{ pos: [2, 3, 0], size: [4, 5, 2.7] }

// Retângulo por cantos: [x0, y0, x1, y1]
{ rectangle: [2, 3, 6, 8] }

// Forma legada, depreciada mas ainda aceita
{ x: 2, y: 3, w: 4, l: 5, h: 2.7, z0: 0 }

// Limites em cada eixo (forma recomendada)
{ x0: -2, y0: -3, z0: 0, x1: 2, y1: 3, z1: 2.7 }

// Limites podem ser escritos em qualquer sentido; o envelope é normalizado
{ x0: 2, y0: 3, z0: 2.7, x1: -2, y1: -3, z1: 0 }

// Cantos inicial/final
{ from: [2, 3], to: [6, 8] }
```

Na forma por limites, `x0/y0/z0` e `x1/y1/z1` são coordenadas, não dimensões. O envelope final usa os menores valores como início e os maiores como fim; assim, qualquer coordenada pode ser negativa e os limites podem ser declarados em ordem inversa. `w = |x1 - x0|`, `l = |y1 - y0|` e `h = |z1 - z0|` são sempre comprimentos não negativos. Também se pode posicionar pelos centros: `xc` com `w`, `yc` com `l`, e `zc` com `z0` e `h` ou `z1`. Um centro pode ser combinado com um limite e a dimensão correspondente para calcular o limite oposto. Se centro e dois limites forem informados, eles precisam concordar. Os campos `x` e `y` da forma `x/y/w/l` continuam aceitos por compatibilidade, mas estão depreciados; migre para `x0/y0/x1/y1` ou `pos/size`. Não combine a forma por limites/centros com `pos/size`, `from/to`, `rectangle`, `inset` ou `outset`.

```json5
// Caixa centrada em (xc, yc, zc), com dimensões 4 × 3 × 2
{ xc: 2, yc: 1.5, z0: 0, zc: 1, w: 4, l: 3, h: 2 }
```

`rotation` gira a geometria em graus. `inset: ["id", dx, dy]` cria uma forma recuada em relação a uma referência; `outset: ["id", dx, dy]` a amplia. `copy: "id"` reutiliza a geometria retangular de outro elemento. `copy` não deve ser combinado com outra forma geométrica. Entidades compostas podem aceitar `parts`; cada parte tem seu próprio ID e geometria.

Pontos de caminho aceitam pares/trios numéricos ou formas nomeadas como `{x, y, z}`. Os detalhes de cada coleção (por exemplo, `terrain`, `paths` e `stairs`) estão tipados no schema e exemplificados nas seções abaixo.

## 4. Parâmetros, expressões e referências

`parameters` define medidas reutilizáveis. Os nomes começam com letra ou `_` e podem conter letras, números, `_` e `-`. Um parâmetro pode ser número ou expressão de outros parâmetros.

```json5
parameters: {
  wall: 0.12,
  floor_height: 3.0,
  upper_height: "params.floor_height - 0.15",
  room_width: 4.2,
},
config: {
  walls: { thickness: "params.wall" },
  floors: { h: "params.floor_height" },
},
```

Uma expressão é uma string. Operadores suportados: `+`, `-`, `*`, `/` e parênteses. Use `params.nome` para parâmetros e `id.propriedade` para referências geométricas.

```json5
{ id: "living", pos: [0, 0], size: [5, 4] }
{ id: "dining", pos: ["living.x1 + 0.2", "living.y0"], size: [3, 3] }
{ id: "desk", pos: ["params.room_width / 2", 1] }
{ id: "upper", z0: "ground.z1 + 0.1", h: 2.7 }
```

Propriedades geométricas comuns: `x0`, `x1`, `xc`, `y0`, `y1`, `yc`, `z0`, `z1`, `zc`, `w`, `l`, `h` e `area`. Referências podem depender de outras referências, mas ciclos, IDs ausentes, nomes de parâmetros desconhecidos e divisões inválidas produzem erros. Parâmetros não podem usar referências a cômodos.

Dentro de `rooms[].items`, coordenadas numéricas são locais ao canto mínimo do cômodo; use expressões para endereços absolutos ou atalhos do cômodo, por exemplo `"xc - 0.8"`. No restante das coleções, números representam coordenadas absolutas conforme o campo.

## 5. Padrões em `config` e aparência

`config` define valores padrão, que uma propriedade explícita do elemento pode substituir. Grupos comuns incluem `walls`, `roofs`, `floors`, `doors`, `windows`, `openings` e `stairs`.

```json5
config: {
  floors: { h: 3 },
  walls: { base: 0, thickness: 0.12, top: "roofs", color: "desejo-ambar" },
  roofs: { type: "gable", pitch: 30, eave: 0.3, rake: 0.2 },
  doors: { w: 0.8, h: 2.1, z0: 0 },
  windows: { w: 1.2, h: 1.0, z0: 0.9, sashes: ["sliding"] },
  openings: { w: 1.0, h: 2.1, z0: 0 },
},
theme: { colors: { wall: "#38332e", furniture: "#a98260" } },
```

`color` pode ser token do catálogo (por exemplo `blue`, `furniture`, `desejo-ambar`) ou cor CSS. `classes` é uma string de classes visuais. `visible: false` inicia um elemento oculto. A documentação de cores disponíveis e demais padrões está em `src/config/catalog.js` e `lib/items.json`.

## 6. Pavimentos

Cada objeto de `floors` define `id`, `label`, `z0`, `rooms` e pode conter `items`, `doors`, `windows`, `openings`, `roofs`, `zones`, `guides`, `stairs`, `slab`, `visible`, `storey` e `h` ou `z1`.

```json5
{
  id: "mezzanine", label: "Mezanino", storey: "upper",
  z0: "ground.z1 + 0.15", z1: 5.8,
  rooms: [], visible: true,
  slab: { id: "mezzanine-slab", thickness: 0.15 },
}
```

`x0`, `y0` e `z0` do piso são origens disponíveis nas expressões dos elementos filhos, incluindo cômodos, escadas, itens, portas, janelas, vãos, zonas, guias e telhados. Por exemplo, `pos: ["x0", "y0"]` posiciona um cômodo nas origens horizontais do piso; `"x0 + 1"` e `"y0 + 2"` expressam afastamentos a partir delas. `x0` e `y0` são opcionais e valem `0` quando omitidos. São referências para fórmulas, não transformações: coordenadas numéricas existentes permanecem absolutas e não são deslocadas. Contextos locais mais específicos continuam prevalecendo: em `from`/`to`, `x0` e `y0` referem-se ao ponto inicial; dentro dos itens de um cômodo, as coordenadas numéricas são relativas ao cômodo e expressões podem referenciá-lo pelo ID.

Use `z0` para a cota inferior e `h` para a altura; o sistema calcula `z1 = z0 + h`. Alternativamente, informe `z1` e o sistema calcula `h = z1 - z0`. Não declare `h` e `z1` simultaneamente no mesmo piso. `config.floors.h` define uma altura padrão. `ceiling_height` e `wall_max_height` ainda são aceitos, mas estão depreciados e geram avisos. Cotas de outros pisos são resolvidas independente da ordem no arquivo. `storey` agrupa níveis relacionados na apresentação.

Uma laje é definida por `slab: { id?, label?, thickness?, openings? }`; `slab: false` omite a laje. Uma abertura de laje pode ter `id` e `rectangle`, ou `parts` com retângulos:

```json5
slab: {
  id: "upper-slab", thickness: 0.15,
  openings: [{ id: "stair-well", parts: [
    { rectangle: [0, 0, 1.2, 3] },
    { rectangle: [0, 1.8, 3, 3] },
  ] }],
}
```

## 7. Cômodos, partes e paredes

Um cômodo usa `id`, `label`, geometria, `walls`, `items`, `doors`, `windows`, `openings`, `parts`, `color`, `type`, `visible` e propriedades específicas de zonas ou escadas quando aplicáveis.

```json5
{
  id: "kitchen", label: "Cozinha", pos: [0, 0], size: [4, 3.5],
  walls: ["front", "left", "rear", "right"],
  doors: [{ id: "kitchen-door", wall: "right", dx: 0.4, w: 0.8 }],
  windows: [{ id: "kitchen-window", wall: "front", dx: 1, w: 1.4 }],
}
```

`walls` aceita `"solid"`, `"none"`/`[]` ou uma lista de lados (`front`, `rear`, `left`, `right`); as paredes de cômodos podem receber configurações por lado. Partes de cômodo são formas compostas independentes:

Em planta, `front`/`rear` indicam os lados no eixo Y e `left`/`right` os lados no eixo X. `top`/`bottom` são nomes para direção vertical no eixo Z e não devem ser usados como lados horizontais.

```json5
{
  id: "living-dining", parts: [
    { id: "living", rectangle: [0, 0, 5, 4] },
    { id: "dining", from: [5, 1], to: [8, 4] },
  ],
}
```

IDs devem ser únicos no projeto. Colisões entre partes ou cômodos podem ser reportadas pela validação. Consulte `type: "bay-window"` no README para a geometria trapezoidal com janelas automáticas.

Paredes independentes ficam em `walls` na raiz e aceitam `id`, `from/to` ou `path`, `base`, `top`, `thickness`, `color`, `scope`, `alignment` e `inset`.

```json5
walls: [
  { id: "garden-wall", from: [-2, 0], to: [-2, 4], base: 0, top: 1.2, thickness: 0.15 },
  { id: "knee-wall", scope: "upper", from: [0, 0], to: [4, 0], base: "upper.z0", top: "roofs" },
]
```

`top` pode ser uma cota, expressão, ID de superfície ou `"roofs"`. `scope` pode restringir visualização a um piso ou cômodo.

## 8. Portas, janelas e vãos

Portas, janelas e aberturas livres podem estar no cômodo ou na coleção própria do piso/projeto. Use `wall` para indicar uma parede proprietária (`front`, `rear`, `left`, `right`) ou uma referência qualificada (`living.front`). `dx` percorre o comprimento da parede; `dz` dá a altura do peitoril a partir do piso.

```json5
doors: [
  { id: "entry", wall: "living.front", dx: 0.6, w: 0.9, h: 2.1,
    hinge: "start", opens: "inside", angle: 90, transom: true },
],
windows: [
  { id: "living-window", wall: "living.rear", dx: "living.w / 2 - 0.75",
    w: 1.5, h: 1.2, dz: 0.9, sashes: ["sliding", "fixed"],
    arrangement: "side-by-side", glazing: { columns: 2, rows: 3 } },
],
openings: [
  { id: "passage", wall: "living.right", dx: 1.0, w: 1.1, h: 2.1, dz: 0 },
],
```

Portas aceitam `hinge: "start" | "end"`, `opens: "inside" | "outside"`, `angle` (maior que 0 e até 180 graus) e `transom`. Janelas aceitam `sashes` com `fixed`, `sliding`, `casement`, `awning` ou `tilt`, `arrangement: "side-by-side" | "stacked"`, `direction` e uma grade `glazing: {columns, rows}`. `model` pode selecionar um preset em `lib/windows.json5`. `w`, `h`, `dx`, `dz` e aparências locais sobrescrevem o padrão configurado.

Campos `from`, `to`, `x`, `y`, `position` e `z0` ainda são aceitos em algumas coleções por compatibilidade; prefira `wall`, `dx`, `dz`, `w` e `h`. O schema marca explicitamente alguns campos legados como depreciados.

## 9. Itens e catálogos

Itens ficam em `items` no piso ou dentro de `rooms[].items`. O campo `type` referencia um tipo em `lib/items.json`; `item-types` na raiz pode sobrescrever ou adicionar definições. Um objeto pode incluir `id`, `label`, `type`, `pos`, `size`, `rotation`, `color`, `classes`, `visible` e opções próprias do tipo.

```json5
item-types: {
  bookcase: { label: "Estante", size: [0.35, 1.8, 2.0], color: "#8c6649" },
},
floors: [{
  id: "ground", z0: 0,
  rooms: [{
    id: "office", pos: [0, 0], size: [4, 3],
    items: [
      { id: "desk", type: "table", pos: [0.8, 0.4], size: [1.6, 0.8, 0.75], chairs: 0 },
      { id: "shelf", type: "bookcase", pos: [0.1, 0.2], rotation: 90 },
    ],
  }],
}],
```

`size` normalmente é `[w, l, h]`. Recursos reconhecidos por determinados itens incluem `chairs`, `nightstand`, `recamier`, `burners`, `risers`, `steps` e `colors`; cada opção depende do tipo e sua forma exata está no schema ou no README.

## 10. Telhados

Telhados são definidos em `roofs` na raiz ou em `floors[n].roofs`. Campos comuns: `id`, geometria, `type`, `pitch`, `eave`, `rake`, `slope`, `base`, `openings`, `windows`, `thickness`, `eaves`, `color` e `visible`.

```json5
roofs: [
  { id: "main-roof", from: [0, 0], to: [8, 6], base: 3,
    type: "gable", pitch: 30, eave: 0.35, rake: 0.2, thickness: 0.12 },
  { id: "porch-roof", pos: [0, -1], size: [3, 1], base: 2.6,
    type: "shed", pitch: 8, slope: "front", eave: [0.1, 0.2] },
]
```

Tipos aceitos: `gable` (duas águas) e `shed` (uma água). A inclinação é em graus. `slope` indica a borda baixa do shed: `left`/`right` para orientação longitudinal e `front`/`rear` para orientação transversal. Beirais e rincões (`eave`, `rake`) aceitam um número ou par de números conforme o eixo. `eaves: {left, right, pitch}` configura beirais separadamente.

## 11. Escadas

Prefira a coleção de projeto `stairs`. Escadas podem ter `id`, `label`, geometria, `kind`, `type`, `scope`, `orientation`, `risers`, `parts`, `walls`, `anchor`, `width`, `riser` e `tread`.

```json5
stairs: [
  { id: "entry-stairs", kind: "flight", from: [0, 0, 0], to: [0, 2.8, 1.4],
    orientation: "longitudinal", risers: 9, width: 1.1 },
  { id: "landing", kind: "landing", from: [0, 2.8, 1.4], to: [1.1, 4, 1.4] },
]
```

Para composições, `parts` contém lances (`kind: "flight"`) e patamares (`kind: "landing"`). Também há sintaxe por percurso, que usa `anchor` e partes direcionais:

```json5
{
  id: "staircase",
  anchor: { x1: 4, y0: 7, z0: "ground.z0" },
  width: 1.2,
  parts: [
    { id: "flight-1", direction: "-y", to: 1.02 },
    { id: "landing-1" },
    { id: "flight-2", direction: "-x", to: "upper.z0" },
  ],
}
```

O percurso usa direções `+x`, `-x`, `+y` ou `-y`; propriedades opcionais incluem `run`, `width`, `riser`, `tread` e `steps`. Para escadas em blocos sólidos, use `type: "solid-flared"` e `steps: { widths: [...] }`. Exemplos completos em [`plans/examples/escadas-percurso.json5`](plans/examples/escadas-percurso.json5).

## 12. Terreno, caminhos, zonas e guias

O terreno (`terrain`) representa a parcela e o relevo; seus campos principais incluem `boundary`, `boundary_order`, `profile`, `grading` e `visible`. Perfis podem ser listas de pares coordenada/cota ou objetos de pontos. `grading.flatAreas` declara regiões niveladas referenciadas a objetos.

```json5
terrain: {
  // Relevo longitudinal (coordenadas locais do terreno).
  grading: {
    profile: [
      { y: 0, z: 0 },
      { y: 3, z: -0.45 },
      { y: 24, z: -1.2 },
    ],
    flatAreas: [{ reference: "front-stairs", margin: 0.15, transition: 0.5 }],
  },
},
building: { reference: "main-footprint" },
```

`paths` definem percursos com `id`, `type`, `points`, `z0`, `thickness`, `height`, `edge/edges`, `color` e `visible`. `zones` e `guides` também aceitam geometria retangular referenciável:

```json5
paths: [{
  id: "walk", type: "sidewalk", thickness: 0.1,
  edges: { a: [[0, 0], [0, -3], [2, -3]], b: [[0.8, 0], [0.8, -3], [2.8, -3]] },
}],
zones: [{ id: "garden", rectangle: [-3, 0, 0, 4], color: "#8caa70" }],
guides: [{ id: "axis", from: [0, 0], to: [8, 0], label: "Eixo" }],
```

Os nomes de campo específicos e enumerações de terreno, caminhos, zonas e guias estão definidos no JSON Schema; consulte também as seções “Caminhos externos” e “Perfil de cotas do terreno” do README.

## 13. Validação e erros comuns

- IDs usados em referências devem existir e ser únicos quando a coleção exigir identidade.
- Arrays de coordenadas precisam ter a quantidade esperada pelo campo (em geral pares X/Y; alguns aceitam X/Y/Z).
- Dimensões como largura, altura, espessura e passo precisam respeitar os limites indicados no schema.
- Expressões são strings: escreva `"params.wall * 2"`, não `params.wall * 2`.
- Strings de referência e enums são sensíveis à grafia: use, por exemplo, `"cartesian"`, `"gable"`, `"sliding"`.
- Não combine `z1` e `h` no mesmo piso.
- Referências circulares de geometria ou parâmetros são inválidas.
- Paredes, portas e janelas devem caber na geometria e nos limites verticais correspondentes.
- A sintaxe depreciada ainda pode ser carregada, mas o aplicativo pode exibir aviso de migração.

Erros de carregamento incluem arquivo, linha, coluna e caminho de propriedade, como `planta.json5:12:5 · floors[0].rooms[1]`. Erros sintáticos são apontados pelo parser; tipos e propriedades são documentados no schema; validações geométricas e referências são feitas pela aplicação.

## 14. Referências e exemplos do repositório

- [`src/floor-plan.schema.json`](src/floor-plan.schema.json): contrato estrutural exaustivo para autocompletar e validação.
- [`README.md`](README.md): regras semânticas completas, migrações e opções avançadas.
- [`plans/examples/parametros-e-aberturas.json5`](plans/examples/parametros-e-aberturas.json5): parâmetros, defaults, cômodos e aberturas.
- [`plans/examples/portas-janelas-vaos.json5`](plans/examples/portas-janelas-vaos.json5): coleções de portas, janelas e vãos.
- [`plans/examples/itens-por-comodo.json5`](plans/examples/itens-por-comodo.json5): itens locais em cômodos.
- [`plans/examples/copiar-geometria.json5`](plans/examples/copiar-geometria.json5): referências e cópia geométrica.
- [`plans/examples/escadas-percurso.json5`](plans/examples/escadas-percurso.json5): escadas definidas por percurso.
