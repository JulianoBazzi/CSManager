---
name: update-deps
description: Atualiza dependências do package.json com pnpm (versões exatas), trata o minimumReleaseAge e roda as checagens. Passe a saída do pnpm outdated.
disable-model-invocation: true
argument-hint: "[saída do pnpm outdated]"
allowed-tools: Bash(pnpm outdated *) Bash(npm view *) Bash(pnpm lint *) Bash(pnpm exec tsc *) Bash(pnpm test *) Bash(pnpm build *) Bash(pnpm list *)
---

# Atualizar dependências

Libs pedidas: $ARGUMENTS

Se vier vazio, rodar `pnpm outdated` e confirmar com o usuário o que atualizar.

## Passos

1. Para cada lib, ver quando a versão nova saiu: `npm view <pkg> time --json` (a chave é a versão).
   - O pnpm barra versão publicada há menos de 24h (`minimumReleaseAge`; já exigiu exceção em 3d85656). Se o usuário liberar uma versão assim, adicionar `'<pkg>@<versão>'` em `minimumReleaseAgeExclude` no `pnpm-workspace.yaml`.
   - No fim, deixar em `minimumReleaseAgeExclude` só o que está no lockfile e ainda tem menos de 24h; apagar a chave quando esvaziar (como em df7499a).
2. Editar as versões **exatas** no `package.json` (sem `^`/`~`) e rodar `pnpm install`.
3. Major, ou minor com mudança de API: ler o changelog (context7 ou GitHub) antes de mexer no código. Quebras que já aconteceram aqui:
   - TanStack Table v9 (0c64ce3): `useTable` + `tableFeatures` só em `src/components/Form/Table.tsx`; as telas usam o `TableColumnDef` exportado de lá.
   - TanStack Query v5 (8d8b4bd): `useQuery({ queryKey, queryFn })`, `invalidateQueries({ queryKey })`, sem `keepPreviousData`, `onError(error: Error)`.
   - `@hookform/resolvers` + yup (e9cd7a3 → 414b21f): `useForm({ resolver: yupResolver(schema) })` sem genérico, `SubmitHandler<InferType<typeof schema>>` e `data as IX`; id de select com `yup.lazy` (c9d74dc). Modelo atual: `src/app/maps/components/modal.tsx`.
   - supabase-js com join: `as unknown as I…[]` (c899ef5, e732e8c).
4. Checagens, nesta ordem, corrigindo o que quebrar: `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm test`, `pnpm build` (precisa de `.env.local`). Os commits "Correção no build da Vercel" foram erros de tipo que essas checagens pegariam.
5. Bump de `version` no `package.json`: patch; minor quando muda o Node ou um major da stack.
6. Mudou Node, major da stack ou script: seguir a skill `sync-docs`.
7. Resumir de → para por lib e o resultado das checagens. Não commitar: o usuário commita ("Atualização de Libs").

## Nunca

- `npm install`/`npm i` (o projeto é pnpm; cria `package-lock.json`) nem `pnpm add` sem `-E` (grava `^`).
- `pnpm update --latest` às cegas ou subir major que o usuário não pediu.
- Deixar exceção velha em `minimumReleaseAgeExclude`.
