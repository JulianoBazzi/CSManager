# Servidor CS2 na AWS

O `setup.sh` transforma uma EC2 Ubuntu ou Debian recém-criada num servidor de CS2 pronto para jogar. Não usa AMP. Ele instala:

- CS2 via SteamCMD;
- Metamod:Source 2.x e CounterStrikeSharp, sempre a última versão;
- o plugin CSManager, compilado do `master` deste repositório;
- os CFGs de [`cfg/`](cfg/): `server.cfg`, `mix.cfg`, `x1.cfg` e `x2.cfg`;
- um serviço systemd que **desliga a máquina depois de 60 minutos sem jogadores**;
- o agente do painel (`cs2-agent`), que deixa acompanhar a instalação e controlar o servidor pela página `/server` do CSManager.

A máquina sobe pronta em cerca de 10 a 20 minutos. O que mais demora é baixar os ~60 GB do CS2.

## Configuração única

### 1. Token do servidor (GSLT)

Gere o token em <https://steamcommunity.com/dev/managegameservers>, com o App ID **730**. Ele fica **só** na AWS, nunca neste repositório, que é público.

### 2. Segredo do painel e Vercel

1. Gere o segredo uma vez com `openssl rand -hex 32`. Ele fica na AWS (passo 3) e na Vercel, nunca no repositório.
2. Na Vercel › Settings › Environment Variables, crie:
   - `CS2_AGENT_SECRET`: o segredo;
   - `CS2_PANEL_ADMIN_EMAILS`: os e-mails de login que podem usar o painel, separados por vírgula;
   - `CS2_AGENT_PORT`: só se mudar a porta do agente (padrão `27080`).
3. Faça um redeploy. O item **Servidor** aparece no menu só para esses e-mails.

### 3. Launch Template pelo CloudFormation

O arquivo [`aws-cloudformation.yaml`](aws-cloudformation.yaml) cria o Security Group e o Launch Template de uma vez:

1. No console da AWS, abra **CloudFormation › Create stack › With new resources (standard)**.
2. Escolha **Upload a template file** e envie o `server/aws-cloudformation.yaml`.
3. **Stack name:** `cs2-server`. Esse também vai ser o nome do Launch Template.
4. Preencha os parâmetros:
   - **Token do servidor (GSLT)** e **Segredo do painel**: os dos passos 1 e 2. Ficam ocultos no console.
   - **VPC:** a VPC padrão da conta. **Subnet:** qualquer uma dessa VPC.
   - **IP para SSH** e **Key pair** são opcionais. Deixe vazios se não for entrar na máquina.
   - O resto já vem preenchido: `c8i.large`, 60 min de ociosidade, branch `master` e o Ubuntu 24.04 mais recente.
5. Clique em Next, Next e **Submit**. Em cerca de 1 minuto a stack fica `CREATE_COMPLETE`.

O que o template configura:

| Item | Valor |
|---|---|
| AMI | Ubuntu 24.04 LTS x86 (parâmetro público da Canonical) |
| Disco | 80 GB gp3, excluído junto com a máquina |
| Shutdown behavior | `Terminate`: o auto-desligar exclui a máquina e o disco |
| Security Group | UDP 27015 (jogo), TCP 27080 (painel) e, se informado, TCP 22 do seu IP |
| User Data | exporta o token e o segredo e roda o `setup.sh` do GitHub |

A porta 27080 fica aberta para qualquer origem porque a Vercel não tem IP fixo. O agente só aceita requisições assinadas com o `CS2_AGENT_SECRET` e recusa as repetidas ou com mais de 60 segundos. O RCON é usado só de dentro da máquina, então a porta TCP 27015 fica fechada.

Para trocar o token, o segredo ou a ociosidade: **CloudFormation › cs2-server › Update › Use existing template** e mude os parâmetros. Isso cria uma versão nova do Launch Template; ao lançar, confira se a versão escolhida é a mais nova.

<details>
<summary>Sem CloudFormation (manual)</summary>

Crie um Security Group com as portas da tabela acima e um Launch Template com:

- **AMI:** Ubuntu Server 24.04 LTS ou Debian 12, arquitetura **64-bit (x86)**.
- **Tipo:** `c8i.large`.
- **Armazenamento:** volume raiz de **80 GB gp3**. O padrão de 8 GB não comporta o CS2 e o setup recusa.
- **Advanced details › Shutdown behavior: `Terminate`**. Sem isso, o auto-desligar só *para* a máquina, e o disco continua sendo cobrado.
- **Advanced details › User data:** o conteúdo de [`user-data.sh`](user-data.sh), com o token no lugar de `COLE_SEU_TOKEN_AQUI` e o segredo no lugar de `COLE_O_SEGREDO_DO_PAINEL_AQUI`. Para preencher, use a cópia `server/user-data.local.sh`, que o git ignora; o `user-data.sh` fica só com os textos de exemplo.

</details>

## Rotina de segunda

1. **EC2 › Launch Templates › cs2-server › Actions › Launch instance from template › Launch instance.**
2. Copie o **Public IPv4 address** da instância (EC2 › Instances) e cole na página **Servidor** do CSManager.
3. Acompanhe a instalação por lá. O painel responde 2 a 3 minutos depois de criar a máquina e mostra a etapa atual, o download do CS2 (%, velocidade e tempo restante) e o log ao vivo.
4. Quando terminar, o painel troca para o console. Passe o `connect <ip>:27015` para a galera. O IP muda toda semana.
5. Jogue.
6. Quando todo mundo sair, a máquina se desliga e se exclui sozinha depois de 60 minutos. Se quiser excluir antes, use Terminate no console.

Sem o painel, o progresso também aparece em EC2 › instância › Actions › Monitor and troubleshoot › **Get system log**, ou via SSH com `tail -f /var/log/cs2-setup.log`.

## Atualizações

A cada start do servidor, o `cs2-prestart` verifica e baixa o que tiver de novo. Isso acontece no boot da máquina e no **Reiniciar** do painel:

- **CS2:** `app_update 730` pelo SteamCMD;
- **Metamod:Source:** o dev build 2.x mais novo, o mesmo de *Latest downloads for version 2.0* em metamodsource.net. Não dá para usar o "Latest" do GitHub, que aponta para a 1.x do CS:GO;
- **CounterStrikeSharp:** a última release do GitHub, com o runtime .NET.

Cada mod só é baixado quando a versão muda; a instalada fica anotada em `addons/.csm-*-version`. Se a rede falhar, o servidor sobe com a versão que já tem.

Saiu update da Valve no meio da jogatina? Clique em **Reiniciar** no painel. Se o update quebrar o Metamod ou o CounterStrikeSharp e ainda não houver correção, veja *Problemas comuns*.

O plugin CSManager e os CFGs vêm do `master` no setup. Para atualizá-los numa máquina já no ar, rode `sudo bash /root/cs2-setup.sh`.

## Comandos do plugin (console do CS2)

Só os SteamIDs autorizados em `plugin/CSManagerPlugin.cs` podem usar.

| Comando | O que faz |
|---|---|
| `csm_start_mix` | executa `mix.cfg`. Atenção: ele remove todos os bots |
| `csm_start_x1` | executa `x1.cfg` |
| `csm_map <mapa ou id da workshop>` | troca o mapa |
| `csm_score <id do sorteio>` | mostra o placar do sorteio no chat |
| `csm_bot <ct\|tr> [quantidade] [easy\|normal\|hard\|expert]` | adiciona bots. Padrão: 1 bot expert. Ex.: `csm_bot ct 2` |
| `csm_bot_kick [ct\|tr]` | remove os bots de um lado ou, sem argumento, de todos |

Num mix com bots, rode o `csm_bot` **depois** do `csm_start_mix`.

## Painel `/server`

Na página **Servidor** do CSManager, informe o IP da semana (fica salvo no navegador). Dá para:

- ver o console do CS2 ao vivo e mandar comandos, com autocomplete (↑↓ navega, Tab completa, Enter envia). A lista junta os comandos comentados em pt-BR com o `cvarlist` do próprio servidor;
- acompanhar a instalação de uma máquina nova (etapas, download do CS2 e log);
- **Iniciar**, **Reiniciar** (já atualiza o CS2 e os mods), **Parar** e **Forçar** (mata o processo) o serviço `cs2`;
- acompanhar CPU, memória, disco, rede, jogadores e mapa.

O painel não liga nem desliga a EC2: só controla o CS2 dentro dela.

## Comandos úteis (SSH)

```bash
journalctl -u cs2 -f                    # log do servidor ao vivo
sudo cs2-rcon status                    # qualquer comando de console via RCON
sudo cs2-rcon "meta list"               # Metamod carregado?
sudo cs2-rcon "css_plugins list"        # plugin CSManager carregado?
sudo systemctl restart cs2              # reinicia e atualiza CS2, Metamod e CounterStrikeSharp
sudo systemctl stop cs2-idle.timer      # pausa o auto-desligar
cs2-idle-check --dry-run                # quantos jogadores e bots estão online
journalctl -u cs2-agent -f              # log do agente do painel
sudo nano /etc/cs2/cs2.env              # muda a configuração (depois: restart cs2)
```

## Configuração (`/etc/cs2/cs2.env` ou `export` no User Data)

| Variável | Padrão | Descrição |
|---|---|---|
| `CS2_GSLT` | — | **obrigatória**: token do servidor |
| `CS2_HOSTNAME` | `COVID-19 - powered by Bazzi` | nome do servidor |
| `CS2_WORKSHOP_MAP` | `3070923343` | mapa inicial da Workshop |
| `CS2_WORKSHOP_COLLECTION` | `3095446482` | coleção da Workshop |
| `CS2_MAXPLAYERS` | `14` | máximo de jogadores, também liberado no competitivo |
| `CS2_PORT` | `27015` | porta do jogo |
| `CS2_IDLE_MINUTES` | `60` | minutos sem jogadores até desligar; `0` desativa |
| `CS2_RCON_PASSWORD` | gerada | senha do RCON |
| `CS2_STEAM_API_KEY` | — | opcional; vira o `-authkey`, se a coleção não carregar sem ele |
| `CS2_DISABLE_MODS` | `0` | `1` sobe o servidor sem Metamod/CounterStrikeSharp |
| `CS2_SKIP_UPDATE` | `0` | `1` não procura atualização do CS2 e dos mods a cada start |
| `CS2_REPO_REF` | `master` | branch de onde vêm o plugin, os CFGs e o agente |
| `CS2_AGENT_SECRET` | — | segredo do painel `/server` (≥ 16 caracteres, igual ao da Vercel); sem ele o agente fica desligado |
| `CS2_AGENT_PORT` | `27080` | porta TCP do agente do painel |

## Mudanças no plugin e nos CFGs

O servidor baixa tudo do GitHub na hora do setup. Por isso, faça **push no `master` antes de segunda**:

- **CFGs:** edite em [`cfg/`](cfg/). Não coloque segredos neles.
- **Plugin:** veja a skill `/cs2-plugin`. Ele exige o **.NET 10**, porque o CounterStrikeSharp.API ≥ 1.0.381 só suporta `net10.0`.

Com a máquina já no ar, dá para reaplicar tudo com `sudo bash /root/cs2-setup.sh`. A configuração salva é reaproveitada.

## Problemas comuns

- **Setup falhou:** o painel mostra a etapa e o fim do log; o log completo fica em `/var/log/cs2-setup.log`. A máquina agenda o desligamento para daqui a `CS2_IDLE_MINUTES` minutos, para não ficar cobrando. Para cancelar e investigar, rode `sudo shutdown -c`.
- **O CS2 não sobe depois de um update da Valve**, o que costuma quebrar o Metamod ou o CounterStrikeSharp por algumas horas: primeiro tente **Reiniciar**, que já baixa a correção se ela tiver saído. Se ainda não saiu, troque `CS2_DISABLE_MODS="1"` em `/etc/cs2/cs2.env` e rode `sudo systemctl restart cs2`. O servidor sobe sem plugin.
- **O plugin não compilou:** o servidor sobe sem ele. O log fica em `/var/log/cs2-plugin-build.log`.
- **Painel sem resposta:** numa máquina recém-criada, espere 2 a 3 minutos (o agente sobe depois dos pacotes do sistema). Depois disso, confira se a porta TCP 27080 está liberada no Security Group, se o `CS2_AGENT_SECRET` da Vercel é igual ao do User Data e se o agente está rodando (`systemctl status cs2-agent`). Uma assinatura recusada aparece no `journalctl -u cs2-agent`.
- **Limite de 10 jogadores no competitivo:** confira `game/csgo/gamemodes_server.txt`, que é gerado pelo setup.
