---
paths:
  - "src/app/api/premier-rank/**"
  - "src/utils/premier*"
---

# Premier (scraping)

- Fonte: página `csstats.gg/player/{steam_id}` via **scrape.do** (`super=true`; o site fica atrás de Cloudflare). O pico é o maior `cs2rating` da página (`extractPeak`). Lotes de 5, 2 tentativas, `maxDuration = 60`.
- Não trocar a fonte por espelho/cache: `csst.at` via scrape.do devolve cache de **outro** jogador, e a API do Leetify só cobre quem linkou conta lá.
- Contrato: `{ results: [{ steam_id, premier: number | null }] }`. `null` = falha (a tela de jogadores não sobrescreve); `0` = jogador sem rank (sobrescreve).
