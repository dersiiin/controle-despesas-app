# Controle de Despesas (Local)

Sistema local para controle financeiro pessoal com foco em:

- gastos de cartao de credito
- parcelas
- ciclo de fatura (fechamento, vencimento e pagamento)

## Stack

- Next.js + TypeScript
- Prisma ORM
- SQLite (arquivo local)

## Requisitos

- Node.js 20+
- npm 10+

## Como rodar

```bash
npm install
npm run db:generate
npm run db:migrate
npm run dev
```

Aplicacao: `http://localhost:3000`

## Scripts uteis

- `npm run db:generate`: gera o cliente Prisma
- `npm run db:migrate`: cria/aplica migracoes no SQLite local
- `npm run db:studio`: abre interface visual do banco
- `npm run lint`: valida o codigo

## Banco local

- Conexao: `DATABASE_URL` em `.env`
- Arquivo SQLite padrao: `dev.db`

## Documentacao do projeto

- Etapas: `docs/ETAPAS_PROJETO.md`
- Regras de negocio: `docs/REGRAS_NEGOCIO.md`

## APIs atuais

- `GET /api/cards`: lista cartoes.
- `POST /api/cards`: cria cartao.
- `GET /api/cards/:cardId/cycles`: lista faturas do cartao.
- `POST /api/cards/:cardId/cycles`: cria/recalcula fatura de um mes especifico.
- `POST /api/cards/:cardId/transactions`: cria lancamento manual (gasto, estorno e parcela).
- `GET /api/cards/:cardId/recurring-rules`: lista recorrencias do cartao (com sincronizacao).
- `POST /api/cards/:cardId/recurring-rules`: cria recorrencia.
- `PATCH /api/cards/:cardId/recurring-rules/:ruleId`: atualiza recorrencia.
- `DELETE /api/cards/:cardId/recurring-rules/:ruleId`: remove recorrencia.
- `POST /api/cards/:cardId/recurring-rules/sync`: sincroniza ocorrencias recorrentes.
- `PATCH /api/recurring-occurrences/:occurrenceId`: atualiza status de ocorrencia (`PLANNED`, `COMPLETED`, `SKIPPED`).
- `POST /api/statements/:statementId/close`: fecha a fatura.
- `POST /api/statements/:statementId/pay`: registra pagamento da fatura.
- `GET /api/categories`: lista categorias.
- `POST /api/categories`: cria categoria.
- `GET /api/goals`: lista metas por categoria com progresso.
- `POST /api/goals`: cria meta por categoria.
- `PATCH /api/goals/:goalId`: atualiza meta.
- `DELETE /api/goals/:goalId`: remove meta.
- `GET /api/watchlists`: lista watchlists com progresso mensal.
- `POST /api/watchlists`: cria watchlist.
- `PATCH /api/watchlists/:watchlistId`: atualiza watchlist.
- `DELETE /api/watchlists/:watchlistId`: remove watchlist.
- `PATCH /api/transactions/:transactionId/category`: classifica transacao em categoria.
- `PATCH /api/transactions/:transactionId/note`: atualiza observacao da transacao.
- `GET /api/transactions/:transactionId/attachments`: lista anexos referenciais da transacao.
- `POST /api/transactions/:transactionId/attachments`: cria anexo referencial da transacao.
- `DELETE /api/transactions/:transactionId/attachments/:attachmentId`: remove anexo referencial.
- `PATCH /api/transactions/:transactionId/review`: marca/desmarca transacao como revisada.
- `GET /api/reconciliation/weekly`: lista conciliacao semanal (pendentes e revisados).
- `PATCH /api/installment-plans/:planId/category`: define categoria do plano de parcelas.
- `GET /api/maintenance/export?format=json`: exporta backup completo em JSON.
- `GET /api/maintenance/export?format=csv&dataset=transactions`: exporta dataset CSV.
- `POST /api/maintenance/snapshot-db`: cria snapshot do arquivo SQLite em `backups/`.
- `POST /api/maintenance/restore`: restaura backup completo (substitui os dados atuais).
- `POST /api/maintenance/purge-old-paid-statements`: remove faturas pagas antigas e dados vinculados.

## Novidades de controle

- Recorrencias manuais com calendario e status (`planejada`, `concluida`, `pulada`).
- Metas por categoria com periodo `mensal`, `anual` ou `data alvo`, em modo `cheio` ou `top-up`.
- Watchlists para monitorar grupos de categorias com limite mensal e projecao.
- Projecao de caixa para 60 dias (faturas + recorrencias).
- Observacoes e anexos referenciais por transacao.
- Conciliacao semanal com marcacao de transacoes revisadas.

### Exemplo `POST /api/cards`

```json
{
  "name": "Nubank",
  "issuer": "Nubank",
  "closeDay": 30,
  "dueDay": 30,
  "paymentDay": 5,
  "creditLimitCents": 500000
}
```

### Exemplo `POST /api/cards/:cardId/transactions`

```json
{
  "occurredAt": "2026-02-17",
  "description": "Supermercado",
  "merchant": "Assai",
  "amount": "189,90",
  "categoryId": null,
  "totalInstallments": 3,
  "installmentSequence": 1
}
```

### Fluxo rapido via API (PowerShell)

1. Criar cartao:

```powershell
$card = Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/cards" -ContentType "application/json" -Body '{
  "name": "Nubank",
  "issuer": "Nubank",
  "closeDay": 30,
  "dueDay": 30,
  "paymentDay": 5
}'
$card.card.id
```

2. Gerar/recalcular ciclo:

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/cards/<CARD_ID>/cycles" -ContentType "application/json" -Body '{
  "year": 2026,
  "month": 3
}'
```

3. Lancamento manual:

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/cards/<CARD_ID>/transactions" -ContentType "application/json" -Body '{
  "occurredAt": "2026-03-02",
  "description": "Mercado",
  "merchant": "Assai",
  "amount": "289,90",
  "totalInstallments": 1
}'
```

4. Fechar e pagar uma fatura:

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/statements/<STATEMENT_ID>/close"

Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/statements/<STATEMENT_ID>/pay" -ContentType "application/json" -Body '{
  "amount": 1200.50,
  "method": "PIX"
}'
```

5. Exportar backup JSON e CSV:

```powershell
Invoke-WebRequest -Uri "http://localhost:3000/api/maintenance/export?format=json" -OutFile ".\backup.json"
Invoke-WebRequest -Uri "http://localhost:3000/api/maintenance/export?format=csv&dataset=transactions" -OutFile ".\transactions.csv"
```

6. Criar snapshot do banco SQLite:

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/maintenance/snapshot-db"
```

7. Restaurar backup JSON:

```powershell
$backup = Get-Content ".\backup.json" -Raw | ConvertFrom-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/maintenance/restore" -ContentType "application/json" -Body (@{
  backup = $backup
} | ConvertTo-Json -Depth 100)
```

8. Simular ou executar limpeza de faturas pagas antigas:

```powershell
# Simulacao (nao apaga nada)
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/maintenance/purge-old-paid-statements" -ContentType "application/json" -Body '{
  "keepMonths": 12,
  "dryRun": true
}'

# Execucao definitiva
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/maintenance/purge-old-paid-statements" -ContentType "application/json" -Body '{
  "keepMonths": 12,
  "dryRun": false,
  "confirm": "PURGE"
}'
```
