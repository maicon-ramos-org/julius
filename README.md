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

Na página inicial (`/`), o dono autenticado vê **O que comprar** antes da vitrine, que fica em **Encarte público** recolhido por padrão. Visitantes sem essa sessão continuam recebendo somente a vitrine pública. A página não aceita chaves de serviço e sua resposta HTML ou RSC não deve ficar em cache. O quadro público `/ofertas/embutido` não consulta recomendações.

A resposta da API contém `versao`, `dia`, `mercados` e `itens` (até 25, sem preencher com encarte). `mercados` cobre as lojas com preços vigentes regulares ou de clube examinados, inclusive sem item selecionado. Cada sugestão contém produto, mercado, preço, validade inclusiva, condição, prioridade (`hoje` se vence hoje ou já é hora de repor; senão `semana`), motivo, unidade e percentual estimado de economia. Não retorna notas fiscais, nomes/observações de necessidades, IDs, referências de preço ou pontuações internas.

- **Validade comprovada:** o dia é civil de São Paulo. Só entram provas privadas com vigência inclusiva entre início e fim confirmados, ou no próprio dia da observação se o início é desconhecido. Neste segundo caso, `validade` na resposta é o dia observado, mesmo que a fonte anuncie um fim posterior. Encarte público, preço legado e prazo calculado não servem de fallback. Não entram atacado ou preços condicionados a quantidade.
- **Meta e histórico:** a necessidade ativa precisa identificar a mesma variante pelo nome, contando o nome com ou sem a marca capturada, mas sem descartar qualificadores (ex.: `Café descafeinado` ≠ `Café extra forte`). Categorias conhecidas divergentes são recusadas. Palavras-chave e associações aproximadas não comprovam uma meta. A embalagem deve ser equivalente, sem rateio (`0,5 kg` = `500 g`; `lata 350 mL` exige lata). Histórico requer pelo menos três dias distintos de compras compatíveis nos últimos 180 dias, sem hábito já antigo. Usa-se a mediana das medianas diárias, sem repetir o mesmo preço comparável no mesmo dia. Notas sem snapshot não influenciam preço nem cadência. Se houver meta e histórico, vale a menor referência; a economia estimada precisa ficar entre 5% e 65%.
- **Meta genérica de café:** apenas uma meta chamada `Café`, com vínculo ao cadastro, pode considerar uma oferta individual de café comum tradicional ou extraforte com marca identificada e tamanho exato. Não se usa essa equivalência para solúvel, descafeinado, aromatizado, anúncio com várias variantes ou para uma meta específica.
- **Hoje ou semana:** a cadência é a mediana do intervalo entre compras; `reposicao` significa que já chegou a hora de repor ou que ela chega em até sete dias. Na escolha da mesma embalagem para o mesmo produto/necessidade, vence o menor custo comparável, com acréscimo de 8% ao preço de clube somente para a comparação. Só depois da escolha a exibição prioriza `hoje`: a prova termina no dia ou a reposição já é devida.

#### Integração privada dos coletores

Aplique a versão atual de `drizzle/0004_verified_offer_and_receipt_snapshot.sql` depois de `0003` e antes de usar a versão nova. Ela cria `verified_offers` e adiciona `receipt_items.product_snapshot` anulável, sem preenchimento retroativo. Não altera `prices`. Se um ambiente de teste já recebeu a versão anterior de `0004`, recrie-o; não trate esta revisão como uma segunda aplicação da mesma migração.

Envie a `POST /api/prices`, com `Content-Type: application/json` e `Authorization: Bearer <JULIUS_API_KEY>` (não serve sessão nem chave de recomendações):

```json
{
  "source": "promo",
  "productId": 123,
  "marketId": 456,
  "productName": "Café Marca Exemplo 500g",
  "brand": "Marca Exemplo",
  "marketName": "Mercado Exemplo - Filial Centro",
  "price": 18.90,
  "priceType": "regular",
  "promoStart": "2028-02-22",
  "promoEnd": "2028-02-29",
  "verifiedOffer": { "reference": "encarte-20280222-centro-p3", "priceBasis": "per_unit", "minQuantity": 1 },
  "unit": "un",
  "unitType": "g",
  "unitQuantity": 500,
  "publicFlyer": false
}
```

Para homologar, substitua IDs, rótulos, preço e datas pelos da amostra. Os IDs precisam existir e corresponder ao produto e à filial (nomes até 255 caracteres); o modo privado não cria nem altera cadastro. Envie a marca e a apresentação **da fonte**, não do catálogo: `unitType` (`g`, `kg`, `mL`, `L`, `un`) e `unitQuantity` são obrigatórios. Use `unit` para a unidade de venda/embalagem (`un`, `lata`, `pacote` etc.), não para preço a granel. O preço é o de **uma embalagem** em reais, com até duas casas decimais. `priceType` é explícito: `regular` sem condição ou `loyalty` somente para clube, sem exigência de quantidade. `priceBasis: "per_unit"` e `minQuantity: 1` são obrigatórios; não use esses valores para ofertas de quantidade mínima, packs promocionais ou condições não confirmadas.

- `promoEnd` (ou `promoValidUntil`, se igual quando ambos forem enviados) é o vencimento explícito da fonte, em `AAAA-MM-DD`. Informe **exatamente um**: `promoStart` para início oficial conhecido, ou `verifiedOffer.observedOn` para o dia em que a oferta foi efetivamente observada. `observedOn` não pode estar no futuro nem depois do vencimento e só comprova aquele dia; não envie `promoStart` nesse caso. Um `promoStart` futuro confirmado fica programado, não visível antecipadamente.
- `verifiedOffer.reference` tem 1–120 caracteres ASCII, começa com letra/dígito e só permite letras, dígitos, `.`, `_` e `-`. Use um identificador de evidência arquivada; não envie URL, caminho ou segredo. A API valida o formato e a coerência da declaração, não consulta a fonte. `publicFlyer` deve ser `false` ou omitido.
- A resposta continua `{ success, data }`; confira cada `data[i]`. Uma prova aceita tem `id: null` e `_verifiedOfferId` (ID privado, não utilizável em `/api/prices?id=...`). Reenvio da mesma observação devolve o mesmo ID com `_deduplicated: true` e não renova a captura. Um item inválido devolve `data[i].error` sem cair no legado; sessão autorizada sem a chave de escrita recebe 403 ao enviar prova. Provas não entram no encarte público, histórico, alertas ou logs de inserção legados. Sem comprovação, não envie `verifiedOffer` nem marque `publicFlyer`.

Em `POST /api/receipts`, só vira evidência a linha com `productName`, `brand`, unidade de venda `unit`, embalagem legível no título ou explicitada em `unitType`/`unitQuantity`, além de `quantity` inteira, `unitPrice` e `totalPrice` **presentes na fonte**, com total exatamente igual a quantidade × preço em centavos. Envie números JSON ou strings decimais com ponto para os valores da nota. Não calcule um total ausente, não presuma quantidade 1 nem complete apresentação com o catálogo. As rotas legadas de nota conservam seus preenchimentos usuais, mas eles não criam prova. No MCP, `register_receipt` aceita `unitType` e `unitQuantity` além de `unit`, quando constarem na fonte. A leitura automática de QR não é uma confirmação da apresentação e não substitui o lançamento conferido.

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
