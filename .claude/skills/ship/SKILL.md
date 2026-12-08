---
name: ship
description: Prepara a entrega — formata os arquivos alterados, roda lint, tsc, testes e build, ajusta a version e commita em pt-BR; push (deploy na Vercel) só com OK.
disable-model-invocation: true
argument-hint: "[tema do commit]"
allowed-tools: Bash(git status *) Bash(git diff *) Bash(git log *) Bash(pnpm exec biome check *) Bash(pnpm lint *) Bash(pnpm exec tsc *) Bash(pnpm test *) Bash(pnpm build *)
---

# Entregar (ship)

Tema do commit: $ARGUMENTS

Push no `master` = deploy de produção na Vercel. Não há CI nem hook: estas checagens são o único controle.

## Passos

1. `git status`, `git diff` e `git diff --staged` para entender a mudança. Sem mudança, parar.
2. Formatar e ordenar imports só dos arquivos alterados em `src/`: `pnpm exec biome check --write <arquivos>`. O `pnpm lint` não formata; hoje isso só acontece ao salvar no VS Code.
3. Checagens, parando e corrigindo no primeiro erro: `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm test`, `pnpm build`. O build precisa de `.env.local` (fora do git; em worktree, copiar do checkout principal).
4. `version` do `package.json` (aparece no rodapé do app): se ainda não mudou no diff, propor bump. Patch por padrão; minor para marco visível ou de infra (ex.: 1.10.0 "Novo Visual", 1.11.0 Node 24).
5. Lembretes conforme o diff:
   - `sql/` mudou → o usuário precisa aplicar no SQL Editor do Supabase (skill `supabase-sql`).
   - `src/app/api/sweepstakes/**` ou `plugin/` mudou → contrato do plugin; o web vai antes do plugin (skill `/cs2-plugin`).
   - Rota, env, script, Node ou stack mudou → skill `sync-docs`.
6. Propor a mensagem em português no padrão do histórico: "Tema" ou "Tema N" em séries (ex.: "Atualização de Libs", "Plugin CS2 - 7"), usando o tema passado quando houver. Commitar só com OK.
7. `git push` só com OK explícito, lembrando que publica em produção.

## Nunca

- `git push --force`, `--no-verify` ou commitar `.env*`.
- `pnpm exec biome check --write ./src` inteiro (mexe em arquivos fora da mudança).
- Bump duplo de `version`: conferir o diff antes.
