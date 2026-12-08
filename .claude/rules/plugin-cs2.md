---
paths:
  - "plugin/**"
  - "src/app/api/sweepstakes/**"
  - "src/utils/sweepstake.ts"
  - "src/assets/maps.ts"
---

# Contrato plugin CS2 ↔ `GET /api/sweepstakes/[id]`

- O plugin (CounterStrikeSharp, `plugin/CSManagerPlugin.cs`) chama a URL de produção fixa no código (`https://csmanager.vercel.app/api/sweepstakes/{id}`), então mudança na rota só chega ao servidor de CS depois do deploy. Fazer só mudanças aditivas e publicar o web antes do plugin.
- Shape: `{ id, departure_at: "DD/MM/YY", team_start_from_terrorist: "team_one" | "team_two", maps: [{ id, map_type, name, team_one_score_1, team_one_score_2, team_two_score_1, team_two_score_2, status }] }`, com os mapas ordenados por `order`.
- Os models C# (`plugin/Models/*.cs`) leem as chaves snake_case exatas, os scores como `int` não-nulo e `status` como `draw | team_one | team_two | pending` (vem de `calculateMapStatus` em `src/utils/sweepstake.ts`).
- `map_type` `bomb`/`hostage` vira o prefixo `de_`/`cs_` no plugin (`GetMapPrefix`); os ids vêm de `src/assets/maps.ts` e também nomeiam as imagens do `MapBadge`.
- Build e deploy: skill `/cs2-plugin`.
