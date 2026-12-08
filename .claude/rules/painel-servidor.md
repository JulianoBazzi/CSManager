---
paths:
  - "server/setup.sh"
  - "server/files/cs2-agent.py"
  - "server/files/cs2common.py"
  - "src/app/server/**"
  - "src/app/api/server/**"
  - "src/services/serverAgent.ts"
  - "src/services/hooks/useServer.ts"
  - "src/utils/serverAgentSignature.ts"
  - "src/utils/cs2Server.ts"
---

# Contrato painel `/server` ↔ agente `server/files/cs2-agent.py`

- Fluxo: browser → `/api/server/[action]` (Next, confere `isServerPanelAdmin`) → `callServerAgent` assina e chama `http://<ip>:CS2_AGENT_PORT` → agente na EC2 (stdlib Python, roda como `cs2agent`). O segredo nunca vai ao browser.
- CSRF: a sessão vem de cookie, então a rota recusa (403) o que não tiver o header `x-csm-panel: 1` (`SERVER_PANEL_HEADER`, enviado pelo `serverApi` de `useServer.ts`), o que vier com `Sec-Fetch-Site` diferente de `same-origin` e POST sem `Content-Type: application/json`. Chamada nova à rota passa pelo `serverApi`; nunca `fetch` solto.
- SSRF: o host passa por `isAllowedAgentHost` (IPv4 público pontuado ou nome DNS) e o `callServerAgent` resolve o nome, confere o IP com `isPublicIpv4`, conecta no IP e não segue redirect. Resposta que não é objeto JSON vira erro 502 (não é o agente).
- Assinatura: HMAC-SHA256 hex de `"{ts}\n{nonce}\n{MÉTODO}\n{path com query já codificada}\n{sha256hex(body)}"` nos headers `X-CSM-Timestamp` (segundos), `X-CSM-Nonce` e `X-CSM-Signature`. O agente recusa relógio fora de ±60 s e nonce repetido. Mudou um lado, mudar o outro e regenerar os vetores de `src/utils/serverAgentSignature.test.ts` a partir do Python.
- Rotas do agente: `GET /status` (inclui `setup` e `config`: nome, slots, mapas e a senha de entrada do `cs2.env`; essa é a única senha que sai do agente, para o botão de copiar montar o `connect …; password …`, e a tela a mostra mascarada), `GET /setup` (etapa, progresso do SteamCMD e fim do log do setup), `GET /logs?after=<cursor do journal>`, `GET /cvars` (cvarlist via RCON, cache 10 min), `POST /command` `{command}` (1 linha, ≤ 512 chars), `POST /service` `{action: start|restart|stop|kill}`. Resposta de erro: `{error}` em pt-BR; com o setup rodando, `/command` e `/service` respondem 409. O 401 do agente (assinatura recusada) chega ao browser como 502: no painel, 401/403 significam sessão expirada ou sem acesso.
- Capa do mapa no cabeçalho: `GET /api/server/cover` não vai ao agente. Pega os itens da coleção e do mapa inicial (`status.config`) na API pública da Steam (`src/services/steamWorkshop.ts`, cache de 6 h em memória) e casa o nome do mapa com o título do item por semelhança (`findWorkshopItem` em `src/utils/workshopCover.ts`). É decorativo: sem item parecido, o cabeçalho fica sem capa; só URL https da Steam chega ao browser (`isSteamImageUrl`).
- Mapas no console: `GET /api/server/maps` devolve os mesmos itens da Workshop (título, ID, capa) em ordem alfabética; os mapas da Valve são a lista fixa de `src/assets/cs2Maps.ts`, com emblema e capa em `public/assets/cs2-maps/` (mapa novo na lista = os dois arquivos; o teste confere). No cabeçalho, mapa da Valve usa essas imagens e não consulta a Steam. O botão "Mapas" abre o seletor (`maps-modal.tsx`), que envia `map <nome>` ou `host_workshop_map <id>` (comandos do próprio CS2, funcionam sem o plugin) pelo `submit` do console, com a confirmação do `getCommandRisk`. No autocomplete, depois de um comando de mapa (`getMapArgument`: `csm_map` aceita os dois tipos, `host_workshop_map` só Workshop, `map`/`changelevel` só Valve) a lista passa a ser de mapas, e completar um da Workshop troca o título pelo ID. Agente antigo sem `config`: `getWorkshopIds` assume os IDs padrão do `setup.sh`.
- Custo estimado no cartão de informações: o agente informa `machine` (tipo e região da EC2, lidos do IMDS) no `/status` e `estimateMachineCost` (`src/utils/ec2Cost.ts`) soma instância, disco gp3 e IPv4 público pela tabela `src/assets/ec2Prices.ts` (preços em dólar copiados da AWS Price List API; tipo ou região fora da tabela = sem estimativa). Agente antigo sem `machine`: assume o padrão da stack (`c8i.large` em `sa-east-1`).
- Progresso do setup: `setup.sh` grava `/var/lib/cs2-setup/status.json` (`write_status`: running | done | failed, etapa `index`/`total`, `pid`, `plugin`: pending | ok | failed) e o agente sobe antes do download do CS2. O total de etapas é a contagem de linhas `step "…"` no próprio `setup.sh`: etapa nova = nova chamada `step`; mensagem que não é etapa usa `log_step`. O agente lê o log `/var/log/cs2-setup.log`, que não pode conter segredos. Por garantia, o agente mascara (`Context.redact`) GSLT, senhas e segredos nas linhas de `/logs` e `/setup`, na saída de `/command` e nos valores de `/cvars` (cvars `*password*` saem sempre mascaradas). Segredo novo no `cs2.env` entra em `secret_keys`.
- Comando que derruba o servidor, quebra o painel ou encerra a partida pede confirmação no console: lista em `getCommandRisk` (`src/utils/cs2Server.ts`).
- As ações de serviço usam `sudo -n systemctl …` e só funcionam com os argumentos exatos do sudoers que `server/setup.sh` gera (`setup_agent`). Nova ação = mudar `SERVICE_COMMANDS` no agente e o sudoers juntos.
- Sem HTTPS (o IP muda toda semana): a integridade vem do HMAC; não mandar segredo no corpo nem na URL. O `cs2.service` roda sem o `CS2_AGENT_SECRET` (`UnsetEnvironment`) e sem acesso ao IMDS (`IPAddressDeny`), porque o processo do jogo carrega plugins e mapas de terceiros.
- O agente vem do `master` na criação da EC2: mudanças nele só chegam depois do push e de uma máquina nova.
