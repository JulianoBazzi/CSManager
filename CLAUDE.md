# CLAUDE.md

App web (Next.js) para gerenciar partidas de Counter-Strike entre amigos: jogadores, mapas, sorteios de times balanceados, placares por mapa e rankings. Idioma do projeto (UI, comentários, commits) é **português**.

## Comandos (pnpm)

```bash
pnpm dev                                   # localhost:3000
pnpm build                                 # next build --webpack
pnpm test                                  # vitest run (pnpm test:watch em watch)
pnpm test src/utils/balanceTeams.test.ts   # um arquivo de teste
pnpm lint                                  # biome lint ./src (pnpm lint:fix corrige)
pnpm exec tsc --noEmit                     # typecheck (não há script)
```

Setup: `cp .env.example .env.local` e preencher `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `OPENAI_API_KEY` e `SCRAPE_DO_TOKEN`; sem elas, importar `src/config/constants.ts` ou `src/config/openai.ts` lança erro (build e testes que puxam esses módulos falham). O painel `/server` usa também `CS2_AGENT_SECRET`, `CS2_AGENT_PORT` e `CS2_PANEL_ADMIN_EMAILS` (opcionais; sem elas o painel fica inacessível). Node ≥ 24. Testes: Vitest em `node`, só `src/**/*.test.ts` (utils puros). Alias `~/` → `src/`.

## Arquitetura

**Stack**: Next.js 16 App Router + React 19 + TypeScript strict, Chakra UI v3, TanStack Query v5 e Table v9, react-hook-form + yup (`yup-locale-pt`), Biome (2 espaços, aspas simples, 120 colunas). Preferir helpers de `@julianobazzi/utils` (ex.: `safeDivide`, `getLabelById`, `findOptionById`, `removeAccents`) e `@julianobazzi/nextjs-utils` (`useDebounce`, `allowNumericKeyDown`) a reimplementar.

**Dados — Supabase sem ORM e sem migração**: client anon em `src/services/supabase.ts`; nomes de tabelas/views/RPCs são constantes em `src/config/constants.ts`. O schema das tabelas não está versionado; `sql/` versiona views e functions, que são aplicadas à mão no Supabase (ver `.claude/rules/sql.md`). Auth por e-mail/senha do Supabase, sessão no cookie `csm.token` (nookies); páginas privadas chamam `ensureAuthenticatedUser()` e públicas `getAuthUser()` (`src/utils/auth.ts`).

**Padrão de páginas**: `src/app/<área>/page.tsx` é um server component fino que injeta o `user` e delega para `components/form.tsx` (client component com toda a lógica); modais ficam ao lado em `components/`. Services em `src/services/hooks/use<Entidade>.ts` expõem funções `get*` (query Supabase) + hooks React Query; queryKey = `[CONSTANTE, ...params]` (tabela, view ou RPC), invalidação via `queryClient.invalidateQueries`. Models em `src/models/`: `I<Nome>` (formulário) vs `I<Nome>API` (registro do banco + campos `format_*` calculados nos hooks).

**Rotas de API** (dinâmicas, sem cache): `POST /api/read-scores` (OCR de print de placar) e `POST /api/comparative-messages` (comentários do comparativo) via OpenAI; `POST /api/premier-rank` (pico do Premier por scraping do csstats.gg via scrape.do); `GET /api/sweepstakes/[id]`, pública e **consumida pelo plugin C# de servidor CS2 em `plugin/`** — não mudar o shape sem atualizar o plugin. `GET|POST /api/server/[action]` é o proxy do painel `/server` (só e-mails de `CS2_PANEL_ADMIN_EMAILS`) para o agente da EC2, com assinatura HMAC (as ações `cover` e `maps` não vão ao agente: buscam a capa e a lista de mapas na Steam Workshop); exige o header `x-csm-panel` (CSRF), então o front só a chama pelo `serverApi` de `useServer.ts` (ver `.claude/rules/painel-servidor.md`).

**Servidor CS2 (`server/`)**: provisiona uma EC2 Ubuntu/Debian sem AMP. O `setup.sh` (rodado pelo User Data, modelo em `user-data.sh`) instala SteamCMD/CS2, Metamod e CounterStrikeSharp, compila o plugin do `master` no próprio servidor (.NET 10) e copia `server/cfg/`. Sobe o serviço systemd `cs2` (a cada start atualiza CS2, Metamod 2.x e CounterStrikeSharp via `cs2-prestart`/`cs2-update-mods`), um timer que desliga a máquina quando fica ociosa e o `cs2-agent` (HTTP na porta 27080, usado pelo painel `/server`, que também mostra o progresso do setup). O Launch Template sai do `server/aws-cloudformation.yaml`. O token GSLT e o `CS2_AGENT_SECRET` ficam só no User Data (e o segredo também na Vercel), porque o repo é público. Passo a passo em `server/README.md`.

**Sorteio (sweepstake)**: usa **somente o motor Ranking** (decisão de produto; não reintroduzir o motor Premier). As invariantes do `balanceTeams` estão em `.claude/rules/sorteio.md`.

**Convenções de UI**: sem avatar/foto de jogador (o sistema não tem foto); exibir com `PlayerName` (`~/components/PlayerName`, nome + Steam). Badges em `src/components/Badge/` (`StarBadge`, `PremierBadge`, `ScoreBadge`, `MapBadge`…). Tabelas com `Table`/`TableColumnDef` de `~/components/Form/Table` (não importar `@tanstack/react-table` direto). Feedback via `useFeedback()` (toasts em pt-BR).

## Regras e skills

Regras por pasta em `.claude/rules/` carregam sozinhas ao mexer nos arquivos. Skills em `.claude/skills/`: `/update-deps`, `/ship`, `/openai-model` e `/cs2-plugin` (só por comando); `supabase-sql`, `sync-docs` e `new-crud`.
