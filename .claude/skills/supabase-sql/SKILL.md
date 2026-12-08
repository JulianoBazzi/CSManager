---
name: supabase-sql
description: Use ao criar ou alterar view/function SQL do Supabase (pasta sql/) ou coluna de tabela; gera o SQL para o usuário aplicar à mão e ajusta constantes, models e hooks.
---

# Mudança de SQL no Supabase

Regras em `.claude/rules/sql.md`. Não há migração: quem aplica é o usuário, no SQL Editor do Supabase.

## Passos

1. Ler o arquivo em `sql/views/` ou `sql/functions/` e quem consome (grep pela constante em `src/`).
2. Editar o arquivo:
   - view: `drop view if exists <nome>;` + `create view ...`. `v_map_ranking` é lida por `get_player_scores_on_maps`: manter as colunas que a função usa;
   - function: mudou só o corpo → `create or replace`; mudou parâmetro ou `RETURNS TABLE` → `DROP FUNCTION <nome>(<tipos>);` antes;
   - nunca renomear parâmetro existente; em `language sql`, qualificar parâmetro homônimo de coluna (`<função>.<parâmetro>`).
3. Coluna nova em tabela: escrever o `ALTER TABLE` (o schema não é versionado) e revisar views/functions que listam colunas.
4. Propagar no TS:
   - nome novo → constante em `src/config/constants.ts` (`TABLE_*`, `VIEW_*`, `FUNCTION_*`);
   - model `I…API` em `src/models/Entity/`;
   - hook em `src/services/hooks/`: `supabase.rpc(CONSTANTE, { parâmetros por nome })` ou `.from(VIEW_…)`, sempre com `if (error) throw error`;
   - queryKey `[CONSTANTE, ...params]` e invalidação por quem grava os dados lidos (ex.: `src/app/sweepstakes/[id]/components/import-image-leaderboard-modal.tsx` grava `ranking`).
5. Checagens: `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm test`.
6. Entregar o bloco SQL exato para colar no SQL Editor, na ordem certa, mais uma query de validação (ex.: `select * from get_ranking_by_year('<user_id>', 2026);`). Deixar claro que o app só funciona depois de aplicado.
7. Se o usuário não confirmar que aplicou, registrar a pendência numa memória de projeto e apagá-la quando ele confirmar.

## Nunca

- Assumir que o SQL foi aplicado, ou apagar coluna/view sem conferir quem usa.
- `DROP FUNCTION` sem `;`: o `sql/functions/get_ranking_by_year.sql` atual tem esse problema na linha 1 e falha se colado inteiro.
