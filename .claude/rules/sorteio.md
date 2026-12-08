---
paths:
  - "src/utils/balanceTeams*"
  - "src/app/sweepstakes/**"
  - "src/services/hooks/useSweepstake*"
  - "src/services/hooks/usePlayerScoresOnMaps.ts"
  - "src/models/Entity/Sweepstake/**"
  - "sql/functions/get_player_scores_on_maps.sql"
---

# Domínio do sorteio (sweepstake)

- O sorteio usa **somente o motor Ranking** (decisão de produto; não reintroduzir o motor Premier). Score = dano médio do jogador nos mapas selecionados (RPC `get_player_scores_on_maps`, ponderado por nº de partidas, com fallback para a média geral).
- `src/utils/balanceTeams.ts` divide em 2 times: força = score + estrelas normalizados (50/50), imputação da média do grupo para quem não tem score, partição de soma ótima (exaustiva até 20 jogadores, heurística acima), dois melhores sempre separados, time 1 contém o mais forte. É determinístico; as invariantes estão cobertas em `balanceTeams.test.ts`.
- `balanceTeams` **retorna os mesmos objetos da entrada**: o chamador persiste `player.score` cru em `sweepstake_players` e nas somas `score_team_one/two`. Não clonar nem gravar valores imputados.
- Adicionar, remover ou trocar jogador de time depois do sorteio não rebalanceia: `score_team_one/two` e `quantity_players` são ajustados à mão em `src/app/sweepstakes/[id]/components/form.tsx`, e todo fluxo novo precisa manter essas somas.
- O campo `premier` do jogador continua existindo para a tela de jogadores/badges, e o enum `SeepstakeEngineEnum` (typo proposital mantido) permanece para renderizar sorteios antigos criados com o motor Premier.
