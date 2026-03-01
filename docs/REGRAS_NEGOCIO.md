# Regras de Negocio Iniciais

## Objetivo

Sistema local para controle pessoal de gastos, com foco em cartao de credito e parcelamentos.

## Regras do ciclo do cartao

1. Cada cartao tem 3 configuracoes separadas:
   - `closeDay`: dia de fechamento da fatura.
   - `dueDay`: dia de vencimento da fatura.
   - `paymentDay`: dia em que voce planeja pagar.
2. Quando o dia configurado nao existe no mes (ex.: dia 30 em fevereiro), o sistema usa o ultimo dia do mes.
3. A data de vencimento sempre precisa ser posterior ao fechamento do ciclo.
4. A data de pagamento planejado tambem precisa ser posterior ao fechamento do ciclo.
5. O fechamento define o mes de referencia da fatura (`referenceYear` + `referenceMonth`).

## Regra de parcelas

1. Uma compra parcelada gera um `InstallmentPlan`.
2. Cada parcela vira um registro de `Installment` com numero da parcela e valor.
3. Cada parcela pode ser associada a uma `Transaction` cadastrada manualmente.
4. Parcelas futuras ficam visiveis no planejamento, mesmo antes de chegarem na fatura.

## Regra de pagamento

1. Pagamentos reais do cartao sao registrados em `Payment`.
2. O sistema permite vincular pagamento a uma fatura especifica.
3. Fatura pode estar em estados: `OPEN`, `CLOSED`, `PAID`.

## Regra de recorrencias

1. Recorrencias sao cadastradas por cartao em `RecurringRule`.
2. O sistema gera ocorrencias em `RecurringOccurrence` no horizonte de planejamento.
3. Ocorrencias podem ficar com status `PLANNED`, `COMPLETED` ou `SKIPPED`.
4. Lancamento manual compativel pode ser vinculado automaticamente a uma ocorrencia planejada.

## Regra de metas e watchlists

1. Metas (`CategoryGoal`) sao por categoria e podem ser `MONTHLY`, `ANNUAL` ou `TARGET_DATE`.
2. O modo da meta pode ser `FULL` (cheio) ou `TOP_UP` (completar).
3. Watchlists agrupam categorias para monitoramento mensal de limite e projecao.

## Regra de conciliacao

1. Lancamentos podem ser marcados com `reviewedAt`.
2. Conciliacao semanal lista pendencias da semana e pendencias antigas nao revisadas.

## Configuracao inicial sugerida (ajustavel)

- `closeDay = 30`
- `paymentDay = 5`
- `dueDay = 30` (definido conforme sua mensagem; validar depois se o vencimento real nao e dia 5)
