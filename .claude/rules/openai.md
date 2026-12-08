---
paths:
  - "src/app/api/read-scores/**"
  - "src/app/api/comparative-messages/**"
  - "src/config/openai.ts"
  - "src/utils/openai.ts"
---

# Rotas OpenAI

- Os IDs de modelo ficam direto nas rotas: `read-scores` (OCR do print do placar, precisa de visão) e `comparative-messages` (só texto). Troca de modelo: skill `/openai-model`.
- Modelo de raciocínio rejeita `temperature` (quebrou em 8a57333, corrigido em 2ea1647).
- `response_format: { type: 'json_object' }` exige a palavra "JSON" nas mensagens. O parse passa por `parseJsonFromCompletion` (`src/utils/openai.ts`) e as chaves não são validadas: o front confia no shape.
- A chave fica só no servidor (`OPENAI_API_KEY` em `src/config/openai.ts`). Nunca usar `NEXT_PUBLIC_` nem `dangerouslyAllowBrowser` (já vazou assim; corrigido em 7ad737a).
