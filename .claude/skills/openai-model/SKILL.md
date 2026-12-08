---
name: openai-model
description: Troca o modelo da OpenAI nas rotas de OCR (read-scores) e de comentários (comparative-messages) sem quebrar parâmetros nem o JSON de resposta.
disable-model-invocation: true
argument-hint: "[modelo OCR] [modelo texto]"
allowed-tools: Bash(pnpm lint *) Bash(pnpm exec tsc *) Bash(pnpm test *) Bash(pnpm build *)
---

# Trocar o modelo da OpenAI

Modelos pedidos: $ARGUMENTS (o primeiro vai para o OCR e o segundo para o texto; se vier um só, perguntar onde aplicar). Armadilhas em `.claude/rules/openai.md`.

## Passos

1. Ver os modelos atuais com `grep -rn "model:" src/app/api`. São dois pontos:
   - `src/app/api/read-scores/route.ts`: OCR do print do placar; precisa de visão (`image_url`). Costuma usar o tier menor.
   - `src/app/api/comparative-messages/route.ts`: mensagens do comparativo, só texto.
2. Confirmar na doc da OpenAI (context7 ou web) que o ID existe e que o modelo aceita `response_format: { type: 'json_object' }`, visão (no OCR) e os parâmetros enviados. Modelo de raciocínio não aceita `temperature`.
3. Se o SDK `openai` não conhece o modelo ou os parâmetros, atualizar a lib antes (fluxo da skill `/update-deps`).
4. Trocar só a string `model` e o que for incompatível. Manter a palavra "JSON" nas mensagens e o shape esperado:
   - `read-scores` → `{ game, map, players: [{ name, kills, deaths, assistances, headshot_percentage, damage }] }` (`ILeaderboardAPI`);
   - `comparative-messages` → `{ damage, death, kill, assistance, headshot, quantity }`, uma mensagem por atributo.
5. Checagens: `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm build`.
6. Smoke test só com OK do usuário, porque gasta crédito: `pnpm dev`, importar um print real na tela do sorteio e gerar um comparativo; conferir shape e tempo. Se o modelo for lento, declarar `export const maxDuration = 60` na rota, como em `premier-rank`.
7. Bump patch de `version`; mensagem sugerida "Atualização para o modelo <nome>".

## Nunca

- Modelo sem visão no OCR, ou tirar "JSON" das mensagens.
- Levar a chave para o client (`NEXT_PUBLIC_`, `dangerouslyAllowBrowser`).
