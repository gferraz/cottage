# Guia de referência da planta em JSON

Este guia descreve como escrever arquivos de planta aceitos por [`src/floor-plan.html`](src/floor-plan.html). A estrutura completa de propriedades e tipos está em [`src/floor-plan.schema.json`](src/floor-plan.schema.json); a documentação conceitual e os exemplos adicionais estão no [`README.md`](README.md). O schema ajuda o editor a validar e completar a estrutura, enquanto o carregador também verifica referências, conectividade, ciclos e colisões.

## Fluxo de trabalho para criar uma casa

Toda a geometria e composição da casa são definidas no arquivo JSON ou JSON5 (recomendado). O app não é um editor de desenho: ele carrega a definição, apresenta as vistas e permite exportá-las. Use o seguinte fluxo ao criar uma planta nova:

1. **Organize os requisitos.** Liste os pavimentos, os cômodos, as dimensões desejadas, as conexões entre ambientes, os acessos e os elementos do terreno. Marque as decisões que ainda são estimativas.
2. **Escolha uma referência próxima.** Comece pelo esqueleto desta seção e consulte os exemplos específicos no fim do guia. Use apenas plantas arquivadas em `plans/archive/` como referência de conteúdo. Não edite uma planta existente para representar uma casa independente.
4. **Componha a geometria em camadas.** Defina primeiro os pavimentos e os cômodos principais. Depois acrescente paredes independentes quando necessárias, aberturas, escadas, itens, telhados e elementos do terreno. Prefira expressões e referências geométricas a repetir medidas que devam permanecer relacionadas.
5. **Valide a definição.** Use o JSON Schema para conferir a estrutura e carregue o arquivo no app para executar as validações semânticas e geométricas. Resolva erros antes de avaliar os detalhes visuais.
6. **Inspecione e refine.** Abra `dist/index.html`, escolha **Carregar planta** e selecione o JSON local. Confira a planta baixa, os pavimentos, as elevações e a perspectiva quando disponíveis. Faça correções no JSON e carregue-o novamente. O estado da tela não substitui o arquivo como fonte da planta.
7. **Exporte e entregue.** Use os controles de exportação disponíveis, como HTML, Markdown, DXF e SVG. Entregue o JSON usado na revisão e os formatos solicitados, além de indicar decisões ainda provisórias e avisos não resolvidos.

### Esqueleto inicial

Este esqueleto é um ponto de partida para uma casa térrea. Substitua as dimensões e acrescente os ambientes e elementos necessários. Para mais pavimentos, declare cada nível em `floors` e relacione suas cotas, escadas e aberturas conforme as seções correspondentes.

```json5
{
  $schema: "https://gferraz.github.io/cottage/floor-plan.schema.json",
  title: "Casa nova",
  summary: "Estudo inicial da residência",
  parameters: { wall: 0.12, floor_height: 3.0 },
  config: {
    floors: { h: "params.floor_height" },
    walls: { thickness: "params.wall" },
    doors: { w: 0.8, h: 2.1, z0: 0 },
    windows: { w: 1.2, h: 1.0, z0: 0.9 },
  },
  floors: [{
    id: "ground",
    label: "Térreo",
    z0: 0,
    rooms: [
      { id: "living", label: "Sala", pos: [0, 0], size: [5, 4] },
      { id: "kitchen", label: "Cozinha", pos: [5, 0], size: [3, 4] },
    ],
  }],
}
```

Os dois cômodos ilustram uma disposição lado a lado e não constituem uma planta completa. Defina paredes e passagens coerentes com as relações desejadas. A geometria dos exemplos precisa ser ajustada ao programa de cada projeto.

### Revisão antes da entrega

- [ ] O JSON identifica a casa, usa IDs únicos e declara o sistema de coordenadas esperado.
- [ ] Todos os pavimentos têm cotas e alturas coerentes, sem combinar `h` e `z1` no mesmo piso.
- [ ] As dimensões e posições dos cômodos correspondem ao programa solicitado.
- [ ] Portas, janelas e vãos referenciam paredes existentes, cabem nos limites e conectam os ambientes pretendidos.
- [ ] Escadas e aberturas entre níveis chegam às cotas corretas e têm espaço de circulação compatível.
- [ ] As expressões e referências apontam para parâmetros e elementos existentes, sem ciclos.
- [ ] A planta foi carregada em `dist/index.html`; erros estruturais e avisos foram avaliados.
- [ ] A inspeção visual cobriu sobreposições, continuidade das paredes, rótulos, escala e elementos ocultos.
- [ ] Elevações, perspectiva e quadro técnico foram conferidos quando disponíveis e relevantes.
- [ ] O arquivo JSON final e as exportações solicitadas foram preservados.

O carregamento e a inspeção do app verificam aspectos do modelo e da representação. Não são uma certificação de segurança, conformidade normativa, desempenho ambiental ou aptidão para construção. Ventilação, iluminação, acessibilidade, estrutura e demais requisitos técnicos precisam ser avaliados segundo o escopo do projeto.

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

Campos frequentes da raiz: `$schema`, `title`, `summary`, `parameters`, `config`, `viewport`, `terrain`, `building`, `theme`, `solar`, `item-types`, `zones`, `floors`, `walls`, `roofs`, `guides`, `stairs`, `slab` e, em planta de nível único, coleções como `rooms`, `items`, `openings`, `windows` e `doors`. `paths` na raiz continua aceito por compatibilidade; a forma canônica é `terrain.paths`. O schema lista a estrutura integral.

Uma planta simples, sem coleção de pisos, também pode declarar `rooms`, `items`, `walls`, `roofs`, `stairs`, `doors`, `windows`, `openings`, `z0` e `h` ou `z1` diretamente na raiz. Em projetos com `floors`, as coleções próprias de cada piso ficam em `floors[n]`; paredes, telhados, caminhos e escadas independentes também podem ser coleções de projeto.

## 3. Coordenadas e formas geométricas

O sistema padrão é cartesiano: X cresce para a direita, Y cresce da frente para os fundos e Z cresce para cima. 

Várias entidades retangulares aceitam estas formas equivalentes:

```json5
// Origem (x0, y0) + dimensões planares (w, l)
{ pos: [2, 3], size: [4, 5] }

// Caixa com posição inicial (x0, y0, z0) e largura (X), comprimento (Y) e altura (Z)
{ pos: [2, 3, 0], size: [4, 5, 2.7] }

// Retângulo por cantos: [x0, y0, x1, y1]
{ rectangle: [2, 3, 6, 8] }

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

Portas aceitam `hinge: "start" | "end"`, `opens: "inside" | "outside"`, `angle` (maior que 0 e até 180 graus) e `transom`. Janelas aceitam `sashes` com `fixed`, `sliding`, `casement`, `awning` ou `tilt`, `arrangement: "side-by-side" | "stacked"`, `direction` e uma grade `glazing: {columns, rows}`. `model` pode selecionar um modelo local em `models` ou um preset em `lib/windows.json5`. Modelos locais de esquadria usam `type: "door"` ou `type: "window"`.

A precedência para janelas é **padrão interno → `config.windows` → modelo selecionado → instância**. Cada nível substitui os valores anteriores por propriedade. O merge é raso, portanto arrays como `sashes` e objetos como `framing` são substituídos por inteiro. Propriedades de parede, posição e identidade devem permanecer na instância. Modelos reutilizáveis de paredes e telhados não fazem parte do formato atual.

```json5
models: {
  "sliding-pane": {
    type: "window", w: 0.7, h: 1.2, dz: 1.1,
    sashes: ["sliding"], direction: "up"
  }
},
windows: [
  { id: "living-window", wall: "living.front", xc: "living.xc - 0.35",
    model: "sliding-pane" },
],
```

`h` no exemplo é explícito porque difere da altura padrão de 1,5 m; se omitido, a janela herda a altura configurada ou padrão.

Campos `from`, `to`, `x`, `y`, `position` e `z0` ainda são aceitos em algumas coleções por compatibilidade; prefira `wall`, `dx`, `dz`, `w` e `h`. O schema marca explicitamente alguns campos legados como depreciados.

## 9. Itens e catálogos

Itens ficam em `items` no piso ou dentro de `rooms[].items`. O campo `type` referencia um tipo em `lib/items.json`; `item-types` na raiz pode sobrescrever ou adicionar definições. Um objeto pode incluir `id`, `label`, `type`, `pos`, `size`, `rotation`, `color`, `classes`, `visible` e opções próprias do tipo.

Itens que cruzam verticalmente a cota de outro piso são projetados nele automaticamente, conforme `z0` e a altura da geometria. Não há um campo `spansFloors` para habilitar essa projeção.

### Biblioteca de itens existente

A biblioteca compartilhada em [`lib/items.json`](lib/items.json) define os seguintes tipos e dimensões padrão. As dimensões são `[largura X, comprimento Y, altura Z]`, em metros. A posição é o canto de menor X/Y; a rotação e a posição podem ser sobrescritas no item. Se um tipo ou medida não atender ao projeto, sobrescreva-o com `item-types` ou `size` no JSON da planta, sem alterar a biblioteca compartilhada.

| Tipo (`type`) | Rótulo | Dimensões padrão (X × Y × Z) |
| --- | --- | ---: |
| `rug` | Tapete | 2 × 3 × 0,01 |
| `table` | Mesa | 1,8 × 0,9 × 0,75 |
| `round-table` | Mesa redonda | 1,2 × 1,2 × 0,75 |
| `washing-machine` | Lavadora | 0,6 × 0,6 × 0,85 |
| `laundry-chute` | Duto de roupa suja | 0,35 × 0,35 × 2,9 |
| `water-tank-1000l` | Caixa-d’água 1.000 L | 1,52 × 1,52 × 0,97 |
| `queen-bed` | Cama Queen | 1,6 × 2 × 0,55 |
| `twin-bed` | Cama Twin | 0,97 × 1,91 × 0,55 |
| `three-seat-sofa` | Sofá de 3 lugares | 2,3 × 0,9 × 0,85 |
| `armchair` | Poltrona | 0,8 × 0,85 × 0,85 |
| `railing` | Cerca da varanda | 1 × 0,08 × 1,1 |
| `post` | Pilar | 0,15 × 0,15 × 2,7 |
| `stair-railing` | Guarda-corpo da escada | 1 × 0,08 × 1,1 |
| `closet-hangers` | Cabideiro | 1,2 × 0,6 × 1,8 |
| `car` | Carro | 1,8 × 4 × 1,45 |
| `chair` | Cadeira | 0,45 × 0,45 × 0,85 |
| `fireplace` | Lareira (caixa) | 0,5 × 1,4 × 1,8 |
| `toilet` | Vaso sanitário | 0,4 × 0,7 × 0,8 |
| `vanity` | Pia com armário | 0,8 × 0,5 × 0,85 |
| `shower` | Box para chuveiro | 0,9 × 0,9 × 2,1 |
| `range` | Fogão de piso | 0,65 × 0,52 × 0,97 |
| `fridge` | Geladeira | 0,95 × 0,75 × 1,8 |
| `sink` | Cuba de pia | 0,5 × 0,49 × 0,02 |

Alguns tipos têm comportamento adicional. `table` e `round-table` podem gerar cadeiras automaticamente; use `chairs` para definir a quantidade/lados ou desativar essa geração. Camas aceitam `nightstand` para criados-mudos e, no caso de `queen-bed`, `recamier: true`. `range` aceita 4 ou 6 bocas por `burners`. Consulte a seção correspondente do README para regras e exemplos desses recursos.

O catálogo lista 23 tipos padrão. As definições locais em `item-types` permitem criar tipos adicionais ou substituir rótulo, dimensões, cor e classes de apresentação, preservando os demais padrões do catálogo. A tabela descreve o catálogo do repositório e deve ser atualizada quando `lib/items.json` mudar.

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

O terreno (`terrain`) representa a parcela, o relevo e os elementos lineares implantados.
Sua definição é opcional. Defina-o nesta ordem, usando as coordenadas do levantamento:

1. **Escolha os vértices cadastrais.** Dê um ID estável a cada canto ou ponto levantado e registre as coordenadas horizontais em `corners`. Os exemplos atuais usam `easting`, `northing` e `z` em metros. `z` representa a cota vertical dos pontos, no mesmo referencial vertical dos pisos.
2. **Ordene o perímetro.** Liste os IDs em `boundary_order` seguindo o contorno da parcela uma única vez, sem saltos. O primeiro ID define a origem local do terreno. O polígono fecha implicitamente entre o último e o primeiro vértice.
3. **Indique a frente do lote.** Em `front.edge`, informe os IDs dos dois extremos do segmento frontal. A ordem estabelece o sentido positivo de X local, do primeiro extremo ao segundo. `rear.edge` identifica o segmento dos fundos quando conhecido. Posições como `frente` e `rear` são etiquetas descritivas, não coordenadas.
4. **Use o referencial local resultante.** A origem é o primeiro vértice de `boundary_order`. O eixo X acompanha a frente em direção ao segundo vértice. O eixo Y é perpendicular à frente e cresce para dentro do lote. Assim, a frente fica junto de Y igual a zero e os fundos têm Y positivo. O eixo Z mantém as cotas verticais do levantamento. A casa é posicionada nesse referencial por `building`.
5. **Acrescente os dados derivados com cuidado.** `segments` pode registrar distâncias e azimutes do levantamento para consulta. `grading.profile`, `grading.profiles` ou `grading.grid` descreve a superfície do terreno. Confirme que os pontos de relevo usam o mesmo referencial local e que suas cotas são compatíveis com `corners[].z` e os níveis da edificação.

Exemplo esquemático com quatro vértices. Os valores projetados abaixo são ilustrativos; em um projeto real, substitua-os pelos dados cadastrais e confira os comprimentos e orientações:

```json5
terrain: {
  unit: "m",
  boundary_order: ["front-right", "front-left", "rear-left", "rear-right"],
  front: {
    edge: ["front-right", "front-left"],
    position: "frente",
    label: "RUA",
  },
  rear: { edge: ["rear-left", "rear-right"], position: "rear", label: "FUNDOS" },
  corners: {
    "front-right": { easting: 100, northing: 200, z: 0 },
    "front-left":  { easting: 110, northing: 200, z: 0 },
    "rear-left":   { easting: 110, northing: 230, z: -2 },
    "rear-right":  { easting: 100, northing: 230, z: -2 },
  },
  grading: {
    profile: [
      { y: 0, z: 0 },
      { y: 10, z: -0.6 },
      { y: 30, z: -2 },
    ],
  },
},
building: {
  anchor: "terrain.front-start",
  position: { x: 2, y: 3 },
  reference: "envelope",
},
```

Neste exemplo, a origem local coincide com `front-right`. `front-left` fica em X positivo porque é o segundo ponto de `front.edge`; Y cresce da rua em direção aos fundos. O perfil ilustra uma descida uniforme ao longo de Y. `building.position` coloca a âncora da referência indicada a 2 m no sentido X e 3 m para dentro a partir da frente. A origem cadastral projetada (`easting`/`northing`) e as coordenadas locais são representações relacionadas do terreno; não misture valores projetados diretamente com posições locais da casa.

O terreno também aceita `boundary`, além de `corners` e `boundary_order`, conforme o schema. Se o levantamento vier como coordenadas geográficas ou em um sistema projetado, converta os pontos para um sistema cartesiano métrico local coerente antes de calcular distâncias e desenhar a implantação. Não use latitude/longitude como se fossem metros. Preserve os pontos originais do levantamento quando forem necessários para rastreabilidade e documente o método de conversão usado.

`grading.profile` descreve uma seção longitudinal quando todos os pontos usam `y`, ou transversal quando todos usam `x`. `grading.profiles` representa variação lateral com perfis longitudinais em posições X distintas. `grading.grid` permite informar cotas em nós de uma malha. `grading.flatAreas` declara regiões niveladas referenciadas a objetos. A origem local e a interpretação de cada forma devem seguir o README e o schema.

`terrain.walls` contém muros e cercas apoiados no terreno. Sua base é sempre `terrain` e não precisa ser informada; se `base` aparecer explicitamente, seu valor deve ser `"terrain"`. `terrain.paths` contém caminhos e calçadas implantados na parcela. Cercas declaradas em `terrain.paths` continuam aceitas por compatibilidade, mas `terrain.walls` é a forma canônica. A antiga coleção de projeto `paths` na raiz também permanece aceita por compatibilidade.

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

`terrain.paths` define percursos e calçadas com `id`, `type`, `z0`, `thickness`, `height`, `edge/edges`, `color` e `visible`. Para cercas novas, use `terrain.walls`; cercas que ainda estiverem em `terrain.paths` continuam compatíveis. `zones` e `guides` também aceitam geometria retangular referenciável:

```json5
terrain: {
  paths: [{
    id: "walk", type: "sidewalk", thickness: 0.1,
    edges: { a: [[0, 0], [0, -3], [2, -3]], b: [[0.8, 0], [0.8, -3], [2.8, -3]] },
  }],
},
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
- [`plans/archive/cottage-ferraz-cesar-v1.0.json5`](plans/archive/cottage-ferraz-cesar-v1.0.json5): estudo de dois pavimentos em terreno inclinado, com níveis deslocados, escadas, lajes, paredes independentes e cobertura.
- [`plans/cottage-ferraz-cesar-v2.0.json5`](plans/cottage-ferraz-cesar-v2.0.json5): variante com implantação e relevo detalhados, circulação, mobiliário, esquadrias, zonas auxiliares, caminhos e coberturas por volume.
- [`plans/examples/parametros-e-aberturas.json5`](plans/examples/parametros-e-aberturas.json5): parâmetros, defaults, cômodos e aberturas.
- [`plans/examples/portas-janelas-vaos.json5`](plans/examples/portas-janelas-vaos.json5): coleções de portas, janelas e vãos.
- [`plans/examples/itens-por-comodo.json5`](plans/examples/itens-por-comodo.json5): itens locais em cômodos.
- [`plans/examples/copiar-geometria.json5`](plans/examples/copiar-geometria.json5): referências e cópia geométrica.
- [`plans/examples/escadas-percurso.json5`](plans/examples/escadas-percurso.json5): escadas definidas por percurso.

As duas plantas completas são referências de composição, não modelos universais. Elas contêm decisões de projeto e medidas específicas. Reutilize padrões de estrutura e relações paramétricas depois de confirmar que atendem aos novos requisitos. Em especial, examine os comentários no início de cada arquivo, pois registram convenções locais de coordenadas e decisões de modelagem.

## Padrões para compor uma casa completa

Esta seção resume técnicas usadas nas duas plantas completas acima. Consulte as respectivas definições para ver os contextos completos, pois os fragmentos abaixo são esquemáticos.

### Comece com parâmetros e envelopes de referência

Agrupe medidas que controlam vários elementos em `parameters`, como altura de pavimento, espessura de parede, altura de espelho, recuos de telhado e folgas de mobiliário. Defina padrões gerais em `config` e substitua-os apenas onde houver uma necessidade local. Use `zones` invisíveis como retângulos auxiliares para envelopes, eixos de circulação, faixas frontais/traseiras ou implantação. Esses objetos podem receber `copy`, `inset` e `outset` e servir de referência geométrica sem criar cômodos ou paredes.

```json5
parameters: { floor_height: 3, wall: 0.12, hall_half_width: 0.7 },
config: {
  floors: { h: "params.floor_height" },
  walls: { thickness: "params.wall" },
},
zones: [
  { id: "main-envelope", pos: [-8, 2], size: [8, 10], visible: false },
  { id: "hall-axis", from: ["main-envelope.xc", "main-envelope.y0"],
    to: ["main-envelope.xc", "main-envelope.y1"], visible: false },
],
```

As referências podem formar dependências; construa-as em ordem conceitual simples e confira ciclos e nomes inexistentes ao carregar. Não use uma zona como substituto de um cômodo quando o ambiente precisa aparecer nas áreas, listas, paredes ou comunicações do projeto.

### Modele níveis e desníveis como pisos relacionados

Uma planta pode ter vários objetos em `floors` no mesmo pavimento visual. Use cotas `z0`/`z1` relacionadas por expressões para representar níveis diferentes e `storey` para agrupá-los na apresentação. Isso permite manter, por exemplo, salas na cota frontal, garagem ou área de serviço em outra cota e um nível superior relacionado ao térreo. Informe `slab` conforme cada trecho de piso; crie aberturas de laje onde escadas atravessam o pavimento. Não force todos os cômodos a uma cota única quando o projeto prevê desníveis.

Planeje cada transição junto com o percurso da escada. A cota final da escada deve coincidir com o piso de destino, e `risers`, `riser`, `tread`, patamares, paredes e abertura da laje precisam ser compatíveis. As plantas completas ilustram escadas de percurso e ligações entre níveis; [`plans/examples/escadas-percurso.json5`](plans/examples/escadas-percurso.json5) isola a sintaxe de percurso.

### Separe cômodos, divisórias e fechamentos

Use `rooms` para os espaços que precisam de área, rótulo, lista de programa e comunicação. Cômodos retangulares podem compartilhar limites. Use `parts` quando um ambiente tem planta composta. `walls` nos próprios cômodos controlam quais lados geram paredes. Para paredes de contorno, joelhos sob telhado, paredes em cotas diferentes, muretas, plintos ou segmentos que não correspondam aos lados de um cômodo, use paredes independentes na raiz e restrinja-as com `scope`, `base`, `top`, `from`/`to` ou `path`.

Evite duplicar uma parede de cômodo com uma parede independente coincidente, a menos que a sobreposição seja intencional e compreendida. Em projetos com vários níveis e coberturas, declare explicitamente quais paredes pertencem a cada nível e quais seguem o telhado. `top: "roofs"` pode fazer o topo acompanhar as superfícies de cobertura onde essa relação for desejada.

### Derive portas, janelas e itens da geometria dos ambientes

Posicione portas e janelas na parede proprietária usando `wall`, `dx` ou `dy`, dimensões e cota de peitoril. Use referências a cômodos para alinhar aberturas em fachadas opostas ou posicioná-las em função de outro ambiente. Para padrões repetidos, declare a esquadria em `config.windows` e personalize `sashes`, `glazing` ou `framing` por abertura quando necessário. A dimensão final precisa caber no segmento de parede e entre as cotas do piso.

Coloque mobiliário em `rooms[].items` quando quiser coordenadas locais ao cômodo. Use expressões como `"x0 + 0.2"`, `"xc - 0.8"` e referências a outros cômodos para manter folgas quando os ambientes mudarem. Diferencie itens fixos ou arquitetônicos de mobiliário solto por tipo, `classes` e escopo. Os exemplos completos mostram banheiros, cozinhas, lavanderia, dormitórios, sala e varanda equipados.

### Divida a cobertura por volumes

Para uma casa composta, modele um telhado por volume ou por plano de cobertura, em vez de presumir que um único retângulo cubra toda a edificação. Use `base` para relacionar a cobertura a uma cota ou superfície e selecione `gable` ou `shed` conforme a forma. Ajuste `pitch`, `eave`, `rake`, `eaves` e `slope` de acordo com orientação e beirais pretendidos. Telhados sobrepostos precisam ter limites, cotas e ordem de visibilidade conferidos em planta, elevação e perspectiva.

Em sótãos ou pavimentos sob cobertura, relacione as paredes e aberturas à geometria real dos telhados. Paredes de joelho independentes e janelas com cotas derivadas de `z0` ajudam a representar a área útil sem presumir altura integral até a cumeeira.

### Relacione a casa ao terreno e aos acessos

Quando houver levantamento, estabeleça primeiro `terrain` e seu referencial local, conforme a seção 12. Use `building.anchor`, `building.position` e `building.reference` para implantar a referência escolhida da casa no lote. Mantenha cercas, caminhos, calçadas e zonas auxiliares no referencial do terreno e derive pontos da geometria da casa por expressões quando o acesso precisar acompanhar portas, garagem ou escadas.

Separe o relevo cadastral da solução de implantação. `terrain.corners` registra os vértices e cotas do lote; `terrain.grading` descreve a superfície de estudo. Patamares, transições e áreas planas podem ser aproximados por perfis ou malha, mas precisam ser conferidos contra os níveis de pisos, escadas de acesso e a perspectiva. Os comentários das plantas de referência identificam cotas provisórias que não devem ser tomadas como dados de execução.

### Faça revisão por vista e por sistema

Depois de carregar a planta, revise cada pavimento isoladamente e em conjunto. Confira a sequência dos ambientes, portas e circulação em planta. Nas elevações, confira alturas de paredes, peitoris, beirais e encontros de cobertura. Na perspectiva, observe implantação, terreno, escadas, lajes e volumes sobrepostos. Use o quadro técnico e a lista de erros para localizar inconsistências, e volte ao JSON para corrigir a causa.

As plantas de referência são estudos extensos, mas a interface não garante por si só a qualidade arquitetônica. Confirme os requisitos do novo projeto e não herde silenciosamente medidas, orientação, materiais, cotas ou decisões funcionais dos exemplos.

## Índice remissivo

Use os termos em inglês para localizar diretamente os nomes dos campos do JSON. Os equivalentes em português também aparecem para facilitar a consulta.

| Palavra-chave | Consulte |
| --- | --- |
| `building`, implantação da edificação | [Terreno, caminhos, zonas e guias](#12-terreno-caminhos-zonas-e-guias) |
| `ceiling_height`, altura do teto, `wall_max_height` | [Pavimentos](#6-pavimentos) · [Validação e erros comuns](#13-validação-e-erros-comuns) |
| `comfort_zones`, zonas de conforto | [Esqueleto de um projeto](#2-esqueleto-de-um-projeto) · [`README.md`](README.md) |
| `config`, padrões, defaults | [Padrões em `config` e aparência](#5-padrões-em-config-e-aparência) |
| `doors`, portas, `hinge`, `opens`, `transom` | [Portas, janelas e vãos](#8-portas-janelas-e-vãos) · [Exemplo de portas/janelas/vãos](plans/examples/portas-janelas-vaos.json5) |
| `expressions`, expressões, `parameters`, parâmetros, `copy`, `inset`, `outset` | [Parâmetros, expressões e referências](#4-parâmetros-expressões-e-referências) · [Exemplo de cópia geométrica](plans/examples/copiar-geometria.json5) |
| `floors`, pavimentos, níveis, `storey`, `slab`, `slabs` | [Pavimentos](#6-pavimentos) |
| `geometry`, geometria, `pos`, `size`, `rectangle`, `from`, `to`, `parts` | [Coordenadas e formas geométricas](#3-coordenadas-e-formas-geométricas) · [Cômodos, partes e paredes](#7-cômodos-partes-e-paredes) |
| `guides`, guias | [Terreno, caminhos, zonas e guias](#12-terreno-caminhos-zonas-e-guias) |
| `items`, mobiliário, catálogo, `item-types`, biblioteca | [Itens e catálogos](#9-itens-e-catálogos) · [Exemplo de itens por cômodo](plans/examples/itens-por-comodo.json5) |
| `JSON Schema`, validação estrutural | [Referências e exemplos do repositório](#14-referências-e-exemplos-do-repositório) |
| `openings`, vãos, passagens | [Portas, janelas e vãos](#8-portas-janelas-e-vãos) · [Exemplo de portas/janelas/vãos](plans/examples/portas-janelas-vaos.json5) |
| `paths`, caminhos, calçadas | [Terreno, caminhos, zonas e guias](#12-terreno-caminhos-zonas-e-guias) |
| `roofs`, telhados, cobertura, `pitch`, `eave`, `rake`, `slope` | [Telhados](#10-telhados) |
| `rooms`, cômodos, ambientes, paredes de cômodos, `room_wall_sides` | [Cômodos, partes e paredes](#7-cômodos-partes-e-paredes) · [Exemplo de parâmetros e aberturas](plans/examples/parametros-e-aberturas.json5) |
| `solar`, sol, orientação solar | [Esqueleto de um projeto](#2-esqueleto-de-um-projeto) · [`README.md`](README.md) |
| `stairs`, escadas, percurso, patamares, `risers`, `tread`, `handrails` | [Escadas](#11-escadas) · [Exemplo de escadas por percurso](plans/examples/escadas-percurso.json5) |
| `terrain`, terreno, relevo, limites do lote, `boundary`, `boundary_order`, `grading`, `building` | [Terreno, caminhos, zonas e guias](#12-terreno-caminhos-zonas-e-guias) |
| tema, cores, `theme`, `color`, `classes`, `visible` | [Padrões em `config` e aparência](#5-padrões-em-config-e-aparência) |
| validação, erros, avisos, depreciação | [Validação e erros comuns](#13-validação-e-erros-comuns) |
| `viewport`, enquadramento, área visível | [Esqueleto de um projeto](#2-esqueleto-de-um-projeto) · [`README.md`](README.md) |
| `walls`, paredes independentes, espessura, alinhamento | [Cômodos, partes e paredes](#7-cômodos-partes-e-paredes) |
| `windows`, janelas, esquadrias, `sashes`, `glazing` | [Portas, janelas e vãos](#8-portas-janelas-e-vãos) · [Exemplo de portas/janelas/vãos](plans/examples/portas-janelas-vaos.json5) |
| `zones`, zonas | [Terreno, caminhos, zonas e guias](#12-terreno-caminhos-zonas-e-guias) |
