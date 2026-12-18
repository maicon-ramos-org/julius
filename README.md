# 🥬 Julius — Smart Grocery

App de monitoramento inteligente de preços de supermercado. Acompanhe promoções, compare preços entre mercados e otimize suas compras.

## Stack

- **Next.js 15** (App Router)
- **TypeScript**
- **Tailwind CSS** + **shadcn/ui**
- **Drizzle ORM** + **PostgreSQL** (Neon.tech)
- **Recharts** para gráficos
- **Lucide React** para ícones

## Setup

### 1. Instalar dependências

```bash
pnpm install
```

### 2. Configurar variáveis de ambiente

```bash
cp .env.example .env
```

Edite o `.env` com suas credenciais do Neon.tech.

### Ofertas públicas

A página `/` mostra ofertas vigentes e tem o botão **Entrar**. O painel pessoal continua atrás do login em `/painel`.
`/ofertas/embutido` mostra a mesma consulta em modo somente leitura e permite incorporação apenas por `https://os.maiconramos.com`.

Para publicar uma oferta confirmada, o coletor autorizado envia `source: "promo"`, `publicFlyer: true`, `productName` e `marketName` como no encarte, e `promoValidUntil` (ou `promoEnd`/`validUntil`) em `AAAA-MM-DD` diretamente a `POST /api/prices`, com a chave do Julius. Pode enviar `promoStart` quando o encarte indicar o início. Os nomes publicados são guardados junto ao preço; renomear no catálogo privado não os atualiza. O MCP preserva o registro privado, mas não aceita publicação. Não marque notas, preços privados, informação de compras ou prazos calculados. A validade inclui o último dia no horário de São Paulo.

Antes de publicar a versão do Julius, aplique `drizzle/0002_public_flyer_window.sql` e `drizzle/0003_public_flyer_labels.sql` no banco de destino pelo fluxo de migração do projeto. As colunas são aditivas e começam nulas; **não faça preenchimento retroativo indiscriminado**. Registros legados continuam no painel privado; somente os encartes conferidos e enviados com o sinalizador aparecem nas páginas públicas. Valide pelo menos uma oferta real de encarte antes de publicar a interface do Agent OS.

Configure no servidor `JULIUS_PRIVATE_USER_IDS` com os IDs existentes das contas autorizadas no Better Auth (separados por vírgulas). Sem essa configuração, sessões de navegador não abrem o painel. O autocadastro foi desativado porque o painel e as APIs usam um acervo pessoal comum. Cada operação privada também confere autorização antes de acessar o acervo, independentemente do proxy. A chave usada pelos coletores continua independente da sessão do navegador. Valide primeiro o acesso da conta existente em ambiente controlado.

### 3. Gerar e aplicar migrations

```bash
pnpm drizzle-kit generate
pnpm drizzle-kit push
```

### 4. Seed dos mercados iniciais

```bash
pnpm tsx src/db/seed.ts
```

### 5. Rodar o dev server

```bash
pnpm dev
```

Acesse [http://localhost:3000](http://localhost:3000)

## Páginas

| Rota | Descrição |
|------|-----------| 
| `/` | Dashboard com gráficos de gastos e preços |
| `/produtos` | Lista de produtos com melhor preço por mercado |
| `/promocoes` | Feed de promoções dos últimos 7 dias |
| `/notas` | Histórico de notas fiscais processadas |
| `/lista` | Lista de compras inteligente agrupada por mercado |

## API Routes

### Preços

```
POST /api/prices
```

Body (objeto ou array):
```json
{
  "productName": "Arroz Tio João 5kg",
  "marketName": "Atacadão",
  "price": 22.90,
  "source": "promo",
  "promoValidUntil": "2025-03-20",
  "brand": "Tio João",
  "category": "Grãos",
  "unit": "5kg"
}
```

```
GET /api/prices
```
Retorna preços dos últimos 7 dias.

```
GET /api/prices/history/[productId]
```
Histórico completo de preço de um produto.

### Recomendações pessoais (v1)

`GET /api/recomendacoes` é uma consulta privada, sem CORS e com `Cache-Control: private, no-store`. O consumidor servidor-a-servidor usa `Authorization: Bearer <JULIUS_RECOMENDACOES_KEY>`; configure uma chave aleatória e exclusiva, com pelo menos 32 caracteres ASCII imprimíveis sem espaços (por exemplo, 32 bytes aleatórios codificados em hex), diferente de `JULIUS_API_KEY`. Essa chave não dá acesso às demais APIs. Uma sessão válida de conta em `JULIUS_PRIVATE_USER_IDS` também pode consultar. Não exponha a chave ao navegador.

A resposta contém `versao`, `dia`, `mercados` e `itens` (até 25, sem preencher com encarte). `mercados` cobre as lojas com preços vigentes regulares ou de clube examinados, inclusive sem item selecionado. Cada sugestão contém produto, mercado, preço, validade inclusiva, condição, prioridade (`hoje` se vence hoje ou já é hora de repor; senão `semana`), motivo, unidade e percentual estimado de economia. Não retorna notas fiscais, nomes/observações de necessidades, IDs, referências de preço ou pontuações internas.

- **Validade comprovada:** o dia é civil de São Paulo e a data final é inclusiva. Entram primeiro os snapshots privados vigentes de cada produto/filial; encartes públicos confirmados `regular` servem de fallback quando não há comprovação privada vigente para o mesmo produto/filial. O `loyalty` público legado é ambíguo (podia ter vindo de `bulk`) e não entra sem comprovação privada. Nenhum timestamp legado, nem mesmo à meia-noite UTC, comprova validade. Ofertas futuras, vencidas, de atacado ou condicionadas a quantidade (como `2 por R$ 20`) não são sugeridas.
- **Meta e histórico:** um vínculo ativo só conta com expressão literal no início do nome (inclusive após a marca), ou identidade explícita corroborada pela categoria; categorias conhecidas divergentes e correspondências só por sabor/recheio não contam. A meta precisa ser da embalagem equivalente, sem rateio (ex.: `0,5 kg` = `500 g`; `lata 350 mL` exige lata). Usa-se a menor meta compatível. Um preço histórico exige nome e marca identificável no título, tamanho explícito na oferta, apresentação equivalente no snapshot da linha, quantidades inteiras e totais coerentes. São pelo menos três dias distintos com compras compatíveis nos últimos 180 dias, sem hábito já antigo; usa-se a mediana dos preços medianos diários. Notas sem snapshot só podem ajudar a estimar frequência para um SKU reconhecível, nunca preço ou percentual: sem histórico comprovado, precisa haver meta compatível. Se há meta e histórico, vale a menor referência; a economia estimada precisa ficar entre 5% e 65%.
- **Hoje ou semana:** a cadência é a mediana do intervalo entre compras; `reposicao` significa que já chegou a hora de repor ou que ela chega em até sete dias. Na escolha da mesma embalagem para o mesmo produto/necessidade, vence o menor custo comparável, com acréscimo de 8% ao preço de clube somente para a comparação. Como todas as alternativas já estão vigentes, expirar hoje ou a urgência de outro SKU não faz vencer a alternativa mais cara. Só depois da escolha a exibição prioriza `hoje`: a oferta vence no dia ou a reposição já é devida. O preço normalizado, quando gravado, precisa reproduzir o preço da embalagem.

#### Integração privada dos coletores

Aplique `drizzle/0004_verified_offer_and_receipt_snapshot.sql` depois de `0003` e antes de usar a versão nova. A migração adiciona `prices.verified_offer` e `receipt_items.product_snapshot` como JSONB anuláveis, sem padrão e sem preenchimento retroativo.

Envie a `POST /api/prices`, com `Content-Type: application/json` e `Authorization: Bearer <JULIUS_API_KEY>` (não serve sessão nem chave de recomendações):

```json
{
  "source": "promo",
  "productName": "Café Marca Exemplo 500g",
  "marketName": "Mercado Exemplo - Filial Centro",
  "price": 18.90,
  "priceType": "regular",
  "promoStart": "2028-02-22",
  "promoEnd": "2028-02-29",
  "verifiedOffer": { "reference": "encarte-20280222-centro-p3" },
  "unit": "un",
  "unitType": "g",
  "unitQuantity": 500,
  "publicFlyer": false
}
```

Use `verifiedOffer` apenas quando a fonte comprovar a apresentação, a filial, a condição (`regular` ou `loyalty`) e as duas datas reais `AAAA-MM-DD`. Produto e filial são obrigatórios, até 255 caracteres cada, mesmo que envie IDs (os IDs precisam corresponder aos nomes). `promoValidUntil` pode substituir `promoEnd`; se enviar ambos, precisam ser idênticos. `reference` é o único campo de `verifiedOffer`: 1–120 caracteres, começa com letra/dígito ASCII e permite apenas letras/dígitos ASCII, `.`, `_` e `-` (identificador de lote, arquivo ou página; não envie URL, caminho ou segredo). O objeto persistido é `{startsOn, endsOn, product, market, condition, reference}`. Um item inválido devolve `data[i].error` e não é rebaixado a legado; um lote com `verifiedOffer` de uma sessão autenticada sem a chave do serviço recebe 403. Sem comprovação, omita `verifiedOffer`, não invente o prazo e não marque `publicFlyer`. O snapshot privado não dá permissão de publicação nem muda o fluxo público.

Em `POST /api/receipts`, passe `items[].productName` como aparece na linha, e `brand`, `unit`, `unitType` e `unitQuantity` somente quando forem identificáveis na compra. O snapshot é `{name, brand, unit, unitType, unitQuantity}`; só informar `productId` não cria snapshot. Não complete esses campos com o catálogo. A unidade pode constar no próprio título (`500g`, por exemplo).

Os testes SQL são opt-in: crie um contêiner PostgreSQL descartável (nome `julius-recomendacoes-test-*`, banco `julius_test`, usuário `postgres`, sem portas publicadas), aplique nele as migrações de `drizzle/` em ordem e rode `JULIUS_TEST_PG_CONTAINER=<nome> npm test` com as dependências instaladas. Os testes não usam `DATABASE_URL`; o teste de ingestão escreve dados fictícios, então descarte o contêiner ao terminar.

### Notas Fiscais

```
POST /api/receipts
```

```json
{
  "marketName": "Assaí",
  "total": 350.75,
  "date": "2025-03-14",
  "imageUrl": "https://...",
  "items": [
    {
      "productName": "Arroz Tio João 5kg",
      "quantity": 2,
      "unitPrice": 22.90,
      "totalPrice": 45.80
    }
  ]
}
```

```
GET /api/receipts
```
Lista notas fiscais com mercado.

### Produtos

```
GET /api/products?search=arroz&limit=20
```
Lista produtos com melhor preço.

### Dashboard

```
GET /api/dashboard
```
Estatísticas gerais, gastos por mercado, últimos preços.

### Lista de Compras

```
POST /api/shopping-list
```
```json
{ "productName": "Leite Integral", "quantity": 2, "notes": "Preferência Itambé" }
```

```
PATCH /api/shopping-list
```
```json
{ "id": 1, "checked": true }
```

```
DELETE /api/shopping-list
```
```json
{ "id": 1 }
```

## Mercados Iniciais (Seed)

- Atacadão
- Tenda
- Assaí
- Arena
- Morete
- São Vicente

## Deploy (Vercel)

1. Push para GitHub
2. Conectar repo na Vercel
3. Adicionar variáveis de ambiente
4. Deploy automático

## Database Schema

```
markets (id, name, phone, created_at)
products (id, name, brand, category, unit, created_at)
prices (id, product_id, market_id, price, source, promo_valid_until, created_at)
receipts (id, market_id, total, date, image_url, created_at)
receipt_items (id, receipt_id, product_id, quantity, unit_price, total_price)
shopping_list (id, product_id, quantity, notes, checked, created_at)
```

---

Feito com 💚 pelo Elliot para o projeto Julius.
