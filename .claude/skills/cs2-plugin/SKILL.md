---
name: cs2-plugin
description: Edita, compila e prepara o deploy do plugin CounterStrikeSharp em plugin/, mantendo o contrato com GET /api/sweepstakes/[id].
disable-model-invocation: true
---

# Plugin CS2 (CounterStrikeSharp)

Contrato com a rota em `.claude/rules/plugin-cs2.md`: ler antes de mudar qualquer lado.

## Passos

1. Mudança que envolve `src/app/api/sweepstakes/[id]/route.ts`: só aditiva; publicar o web primeiro (skill `/ship`), porque o plugin chama a URL de produção.
2. Editar `plugin/CSManagerPlugin.cs` e `plugin/Models/*.cs`. Comandos atuais: `csm_score <sweepstake_id>`, `csm_start_mix`, `csm_start_x1`, `csm_map <mapa>`, `csm_bot <ct|tr> [qtd] [dificuldade]` e `csm_bot_kick [ct|tr]`. Só os SteamIDs de `_authorizedSteamIds` podem usar (console/RCON também). Texto digitado pelo jogador só vai para `Server.ExecuteCommand` depois de validado (`;` encadeia comandos); uso e erro respondem com `command.ReplyToCommand`, anúncio para todos com `Server.PrintToChatAll`. Comando novo ou alterado: atualizar a tabela de `server/README.md`, `src/assets/cs2Commands.ts` (autocomplete do painel) e, se couber, os botões rápidos (`QUICK_COMMANDS`) e `getCommandRisk`.
3. Subir `ModuleVersion` em `plugin/CSManagerPlugin.cs`.
4. Compilar de dentro da pasta: `cd plugin && ./build.sh`. Requer o **.NET 10**, porque o CounterStrikeSharp.API ≥ 1.0.381 só suporta `net10.0`. O script limpa `bin/obj/publish`, faz restore, build Release e publish, e para no primeiro erro. A DLL sai em `plugin/publish/CSManagerPlugin.dll`, fora do git.
5. Deploy: o `server/setup.sh` compila o `master` na própria EC2. Então basta fazer push antes de subir o servidor. Para um hotfix num servidor que já está no ar, copiar só `CSManagerPlugin.dll` para `game/csgo/addons/counterstrikesharp/plugins/CSManagerPlugin/` e rodar `sudo systemctl restart cs2`. Passar ao usuário o checklist:
   - `csm_score <id>` mostra o placar e o status no chat;
   - `csm_start_mix`, `csm_start_x1`, `csm_map`, `csm_bot` e `csm_bot_kick` respondem.

## Armadilhas

- `CounterStrikeSharp.API Version="*"` no `.csproj`: cada build pode puxar uma API nova. É intencional, porque o servidor instala sempre o CounterStrikeSharp mais novo e os dois precisam bater. A 1.0.381 já obrigou a trocar o `TargetFramework` para `net10.0`. Se quebrar de novo, conferir o target suportado no NuGet antes de fixar a versão.
- O `.csproj` ainda referencia `Config\config.json`, que não existe mais.
- `build.sh` usa caminhos relativos: rodar de dentro de `plugin/`.
