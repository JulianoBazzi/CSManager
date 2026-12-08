---
name: new-crud
description: Use ao criar uma nova entidade ou tela de cadastro (tabela Supabase, página, listagem, modal, hook e models) seguindo o padrão de Mapas.
---

# Nova entidade (CRUD)

Modelo a copiar: Mapas. Padrão geral no CLAUDE.md ("Padrão de páginas").

## Referências

- `src/app/maps/page.tsx`: server component com `createMetadata` + `ensureAuthenticatedUser()` → `<MapsForm user={user} />`.
- `src/app/maps/components/form.tsx`: listagem com `useMaps`, `SearchBar` + filtro com `removeAccents`, `Table` com `TableColumnDef<IMapAPI>[]` e `orderBy` numa coluna existente, `AddIconButton`, modal aberto por `ref`.
- `src/app/maps/components/modal.tsx`: `ref` como prop + `useImperativeHandle` expondo `onOpenModal(recordModal)`; yup + `yupResolver`; select com `yup.lazy` e `findOptionById`; `useMutation` + `invalidateQueries({ queryKey: [TABLE_MAPS] })`; toasts de `useFeedback()`.
- `src/services/hooks/useMaps.ts`: `formatMap` (campos `format_*`), `getMaps`/`getMap` com `.eq('user_id', userId)` e `if (error) throw error`, `useMaps` com queryKey `[TABLE_MAPS, userId, params]`.
- `src/models/Entity/Map/IMap.ts` (formulário) e `IMapAPI.ts` (registro + `format_*`).

## Passos

1. Tabela: o schema não é versionado. Escrever o `CREATE TABLE` com coluna `user_id` (toda consulta filtra por ela) para o usuário aplicar à mão, e combinar com ele as policies de RLS (skill `supabase-sql`).
2. Constante `TABLE_<X>` em `src/config/constants.ts`.
3. Models `src/models/Entity/<X>/I<X>.ts` e `I<X>API.ts`.
4. Hook `src/services/hooks/use<Entidade>.ts` no molde de `useMaps.ts`.
5. `src/app/<área>/page.tsx`, `components/form.tsx` e `components/modal.tsx` no molde de Mapas.
6. Item em `NAV_ITEMS` (`src/components/Template/index.tsx`), com `auth: true` se a página for privada.
7. Checagens: `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm build`.

## Cuidados (o código atual nem sempre faz)

- Mutação: checar `{ error }` do `upsert/insert/update/delete` e lançar. O supabase-js não lança sozinho; sem isso aparece toast de sucesso numa falha. O modal de Mapas não checa, então não copiar esse ponto.
- Buscar registro que pode não existir: `.maybeSingle()`, porque `.single()` lança erro com 0 linhas.
- No `upsert`, desestruturar os campos do formulário em vez de espalhar o objeto (que traz `format_*`).
- Jogador aparece com `PlayerName`, sem avatar; badges de `src/components/Badge/`.
