---
name: sync-docs
description: Use quando mudar rota de API, variável de ambiente, script, gerenciador de pacotes, versão do Node ou da stack; sincroniza README.md, README.pt-BR.md, CLAUDE.md e .env.example.
---

# Sincronizar documentação

`README.md` (inglês) e `README.pt-BR.md` têm a mesma estrutura, seção por seção; mudar sempre os dois juntos.

| Mudou | Seção nos READMEs (en / pt-BR) | Outros arquivos |
|---|---|---|
| Rota de API | "API Routes" / "Rotas da API" | CLAUDE.md (Rotas de API) e a regra da área em `.claude/rules/` |
| Variável de ambiente | "Environment Variables" / "Variáveis de Ambiente" | `.env.example`; CLAUDE.md (Setup) |
| Script do `package.json` | "Scripts" | CLAUDE.md (Comandos) |
| Gerenciador de pacotes | "Getting Started" / "Como Rodar" e "Scripts" | CLAUDE.md (Comandos) |
| Node ou major da stack | "Tech Stack" / "Tecnologias" (aviso de Node) e badges de versão no topo | CLAUDE.md (Setup e Stack) |

## Passos

1. Levantar o que mudou de fato: `git diff`, `package.json`, `src/app/api/`, `src/config/constants.ts`, `.env.example`.
2. Atualizar as seções nos dois READMEs mantendo a estrutura 1:1. Traduzir o texto, não os nomes de rota, variável ou comando.
3. CLAUDE.md: só a regra ou o comando atual, sem histórico; detalhe de nicho vai para `.claude/rules/`.
4. Conferir que os dois READMEs têm as mesmas seções (`grep -n '^#' README.md README.pt-BR.md`) e as mesmas variáveis e scripts.

## Nunca

- Segredo com prefixo `NEXT_PUBLIC_` (vai para o browser) ou valor real no `.env.example`.
- Atualizar só um dos READMEs.
