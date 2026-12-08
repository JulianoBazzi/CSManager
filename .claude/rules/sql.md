---
paths:
  - "sql/**"
  - "src/services/hooks/usePlayerScoresOnMaps.ts"
  - "src/services/hooks/useRanking.ts"
---

# SQL do Supabase

- `sql/` versiona as views (`v_ranking`, `v_map_ranking`, `v_sweepstake_ranking`) e functions (`get_player_scores_on_maps`, `get_ranking_by_year`). Não há pipeline de migração: **toda mudança nesses arquivos precisa ser aplicada à mão no SQL Editor do Supabase**. Avisar o usuário sempre e entregar o bloco pronto (fluxo completo na skill `supabase-sql`).
- O schema das tabelas não está versionado: coluna nova exige `ALTER TABLE` manual e revisão das views/functions que listam colunas.
- Em funções `language sql`, qualificar parâmetro homônimo de coluna (ex.: `get_player_scores_on_maps.user_id`); senão a coluna tem precedência e o filtro vira no-op.
- Não renomear parâmetros de RPC: o supabase-js chama por nome (`map_ids`/`player_ids`/`user_id` e `p_user_id`/`p_year`).
- Mudar parâmetros ou `RETURNS TABLE` exige `DROP FUNCTION nome(tipos);` (com `;`) antes do `CREATE`; `create or replace` não troca a assinatura.
