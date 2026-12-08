# Servidor CS2 na AWS

O `setup.sh` transforma uma EC2 Ubuntu ou Debian recém-criada num servidor de CS2 pronto para jogar. Não usa AMP. Ele instala:

- CS2 via SteamCMD;
- Metamod:Source 2.x e CounterStrikeSharp, sempre a última versão;
- o plugin CSManager, compilado do `master` deste repositório (ou da branch em `CS2_REPO_REF`);
- os CFGs de [`cfg/`](cfg/): `server.cfg`, `mix.cfg`, `x1.cfg` e `x2.cfg`;
- um serviço systemd que **desliga a máquina depois de 60 minutos sem jogadores** (ela só para; excluir é manual);
- o agente do painel (`cs2-agent`), que deixa acompanhar a instalação e controlar o servidor pela página `/server` do CSManager.

A instalação numa máquina nova leva cerca de 40 minutos; o que mais demora é baixar os ~66 GB do CS2. Depois disso a mesma máquina é reaproveitada: ligar de novo leva 2 a 3 minutos.

## Configuração única

### 1. Token do servidor (GSLT)

Gere o token em <https://steamcommunity.com/dev/managegameservers>, com o App ID **730**. Ele fica **só** na AWS, nunca neste repositório, que é público. A Steam expira o token que fica muito tempo sem uso; nesse caso é só clicar em **Regenerate token** na mesma página e trocar o valor na AWS (veja *Problemas comuns*).

Na AWS, o token e o segredo do painel ficam em texto puro no User Data do Launch Template. Quem tem acesso de leitura ao EC2 da conta consegue ver os dois; se mais alguém usa a conta, considere isso.

### 2. Segredo do painel e Vercel

1. Gere o segredo uma vez com `openssl rand -hex 32`. Ele fica na AWS (passo 3) e na Vercel, nunca no repositório.
2. Na Vercel › Settings › Environment Variables, crie:
   - `CS2_AGENT_SECRET`: o segredo;
   - `CS2_PANEL_ADMIN_EMAILS`: os e-mails de login que podem usar o painel, separados por vírgula. Liste só e-mails que **já têm conta** no CSManager: se o cadastro estiver aberto no Supabase, quem registrar um e-mail da lista ganha o acesso;
   - `CS2_AGENT_PORT`: só se mudar a porta do agente (padrão `27080`).
3. Faça um redeploy. O item **Servidor** aparece no menu só para esses e-mails.

### 3. Launch Template pelo CloudFormation

O arquivo [`aws-cloudformation.yaml`](aws-cloudformation.yaml) cria o Security Group e o Launch Template de uma vez:

1. No console da AWS, abra **CloudFormation › Create stack › With new resources (standard)**.
2. Escolha **Upload a template file** e envie o `server/aws-cloudformation.yaml`.
3. **Stack name:** `cs2-server`. Esse também vai ser o nome do Launch Template; se já existir um com esse nome na região, exclua o antigo antes, senão a stack falha.
4. Preencha os parâmetros:
   - **Token do servidor (GSLT)** e **Segredo do painel**: os dos passos 1 e 2. Ficam ocultos na tela do CloudFormation.
   - **Senha para entrar no servidor:** opcional. Vazia, o servidor fica aberto para quem tiver o IP.
   - **VPC:** a VPC padrão da conta. **Subnet:** qualquer uma dessa VPC.
   - **IP para SSH** e **Key pair** são opcionais. Deixe vazios se não for entrar na máquina.
   - O resto já vem preenchido: `c8i.large`, 14 jogadores, 60 min de ociosidade e branch `master`.
5. Clique em Next, Next e **Submit**. Em cerca de 1 minuto a stack fica `CREATE_COMPLETE`.

O que o template configura:

| Item | Valor |
|---|---|
| AMI | Ubuntu 24.04 LTS x86 mais recente, buscado a cada launch (parâmetro público da Canonical) |
| Disco | 120 GB gp3 criptografado, excluído junto com a máquina |
| Shutdown behavior | `Stop`: o auto-desligar só para a máquina; excluir (Terminate) é manual |
| Security Group | UDP 27015 (jogo), TCP 27080 (painel) e, se informado, TCP 22 do seu IP |
| User Data | exporta o token e o segredo e roda o `setup.sh` do GitHub. Se o download falhar, a máquina desliga em 30 min |

As portas do Security Group são fixas: se mudar `CS2_PORT` ou `CS2_AGENT_PORT`, ajuste o Security Group à mão.

A porta 27080 fica aberta para qualquer origem porque a Vercel não tem IP fixo. O agente só aceita requisições assinadas com o `CS2_AGENT_SECRET` e recusa as repetidas ou com mais de 60 segundos. O RCON é usado só de dentro da máquina, então a porta TCP 27015 fica fechada.

Para trocar o token, o segredo, a senha, o máximo de jogadores ou a ociosidade: **CloudFormation › cs2-server › Update › Use existing template** e mude os parâmetros. Isso cria uma versão nova do Launch Template; ao lançar, confira se a versão escolhida é a mais nova. A mudança só vale para máquinas criadas depois: na que já existe, edite o `/etc/cs2/cs2.env` (veja *Configuração*).

<details>
<summary>Sem CloudFormation (manual)</summary>

Crie um Security Group com as portas da tabela acima e um Launch Template com:

- **AMI:** Ubuntu Server 24.04 LTS ou Debian 12, arquitetura **64-bit (x86)**.
- **Tipo:** `c8i.large`.
- **Armazenamento:** volume raiz de **120 GB gp3**. O padrão de 8 GB não comporta o CS2 e o setup recusa.
- **Advanced details › Shutdown behavior: `Stop`**. Com `Terminate`, o auto-desligar exclui a máquina e o disco, e a próxima jogatina reinstala tudo.
- **Advanced details › User data:** o conteúdo de [`user-data.sh`](user-data.sh), com o token no lugar de `COLE_SEU_TOKEN_AQUI` e o segredo no lugar de `COLE_O_SEGREDO_DO_PAINEL_AQUI`. Para preencher, use a cópia `server/user-data.local.sh`, que o git ignora; o `user-data.sh` fica só com os textos de exemplo.

</details>

## Rotina de segunda

1. Ligue a máquina: **EC2 › Instances › cs2-server › Instance state › Start instance.** Se ela ainda não existe (primeira vez, ou depois de excluir): **EC2 › Launch Templates › cs2-server › Actions › Launch instance from template › Launch instance.**
2. Copie o **Public IPv4 address** da instância (EC2 › Instances) e cole na página **Servidor** do CSManager. O IP muda cada vez que a máquina liga.
3. O painel responde 2 a 3 minutos depois. Numa máquina nova, acompanhe a instalação por lá: ele mostra a etapa atual, o download do CS2 (%, velocidade e tempo restante) e o log ao vivo. Numa máquina que já estava instalada, o servidor sobe direto, depois de conferir se há atualização do CS2 e dos mods.
4. Com o servidor no ar, o painel mostra o console. Passe o `connect <ip>:27015` para a galera (com senha: `connect <ip>:27015; password <senha>`); o botão de copiar do painel já monta esse comando, com a senha se houver.
5. Jogue.
6. Quando todo mundo sair, a máquina se desliga sozinha depois de 60 minutos. Ela fica parada (*Stopped*), pronta para a próxima segunda.

### Custo e exclusão

- **Ligada:** instância, disco e IP público, o valor que o painel mostra em *Custo estimado*.
- **Parada:** só o disco, cerca de US$ 18 por mês pelos 120 GB (gp3 em `sa-east-1`). O IP público é devolvido e não é cobrado.
- **Excluir é manual:** EC2 › Instances › cs2-server › Instance state › **Terminate (delete) instance**. O disco vai junto e a cobrança zera. A próxima máquina sai do Launch Template e refaz a instalação.

Sem o painel, o progresso também aparece em EC2 › instância › Actions › Monitor and troubleshoot › **Get system log**, ou via SSH com `tail -f /var/log/cs2-setup.log`.

## Atualizações

A cada start do servidor, o `cs2-prestart` verifica e baixa o que tiver de novo. Isso acontece no boot da máquina e no **Reiniciar** do painel:

- **CS2:** `app_update 730` pelo SteamCMD;
- **Metamod:Source:** o dev build 2.x mais novo, o mesmo de *Latest downloads for version 2.0* em metamodsource.net. Não dá para usar o "Latest" do GitHub, que aponta para a 1.x do CS:GO;
- **CounterStrikeSharp:** a última release do GitHub, com o runtime .NET.

Cada mod só é baixado quando a versão muda; a instalada fica anotada em `addons/.csm-*-version`. Se a rede falhar, o servidor sobe com a versão que já tem.

Saiu update da Valve no meio da jogatina? Clique em **Reiniciar** no painel. Se o update quebrar o Metamod ou o CounterStrikeSharp e ainda não houver correção, veja *Problemas comuns*.

O plugin CSManager, os CFGs, o agente do painel e os scripts do servidor vêm do `master` no setup. Como a máquina é reaproveitada, ligar de novo **não** traz o que mudou no repositório: para atualizar, rode `sudo bash /root/cs2-setup.sh` (veja os efeitos em *Mudanças no plugin e nos CFGs*) ou exclua a máquina e crie outra.

O plugin é compilado uma vez, no setup. Se o CounterStrikeSharp mudar de versão num **Reiniciar** e o plugin parar de carregar (`css_plugins list`), rode o setup de novo para recompilar.

## Comandos do plugin (console do CS2)

Dentro do jogo, só os SteamIDs autorizados em `plugin/CSManagerPlugin.cs` podem usar. Pelo console do servidor (painel ou RCON) não há essa restrição.

| Comando | O que faz |
|---|---|
| `csm_start_mix` | executa `mix.cfg`. Atenção: ele remove todos os bots |
| `csm_start_x1` | executa `x1.cfg` |
| `csm_map <mapa ou id da workshop>` | troca o mapa. O nome precisa ser o completo (`de_dust2`); se o mapa não existe, avisa e não troca |
| `csm_score <id do sorteio>` | mostra o placar do sorteio no chat |
| `csm_bot <ct\|tr> [quantidade] [easy\|normal\|hard\|expert]` | adiciona bots (`t` também vale para TR). Padrão: 1 bot expert. Ex.: `csm_bot ct 2` |
| `csm_bot_kick [ct\|tr]` | remove os bots de um lado ou, sem argumento, de todos |

Detalhes que pegam:

- Num mix com bots, rode o `csm_bot` **depois** do `csm_start_mix`, que remove os bots.
- Depois de trocar de mapa (`csm_map`), rode o `csm_start_mix` de novo: ao carregar um mapa, o CS2 volta a aplicar a configuração padrão do modo competitivo.
- O `csm_bot` desliga o balanceamento de times (`mp_limitteams 0`, `mp_autoteambalance 0`, os mesmos valores do `mix.cfg`) e muda o `bot_difficulty` para a dificuldade pedida. Os valores ficam assim até outra configuração mudar.
- Mensagens de uso e de erro aparecem só para quem digitou o comando (e na resposta do painel).

## Painel `/server`

Na página **Servidor** do CSManager, informe o IP da máquina (fica salvo no navegador; muda cada vez que ela liga). Dá para:

- ver o console do CS2 ao vivo e mandar comandos, com autocomplete (↑↓ navega, Tab completa, Enter envia). A lista junta os comandos comentados em pt-BR com o `cvarlist` do próprio servidor; depois de `csm_map`, ela mostra os mapas da Valve e os da coleção da Workshop (estes completam com o ID). Com o nome do mapa pela metade, o Enter envia o mapa destacado na lista, e o que não parece com nenhum mapa não é enviado;
- escolher o mapa pelo botão **Mapas**, que lista os mapas da Valve e a coleção da Workshop, todos com capa;
- comandos que derrubam o servidor ou encerram a partida (`quit`, troca de mapa, `csm_start_mix`…) pedem confirmação;
- acompanhar a instalação de uma máquina nova (etapas, download do CS2 e log);
- **Iniciar**, **Reiniciar** (já atualiza o CS2 e os mods), **Parar** e **Forçar** (mata o processo) o serviço `cs2`;
- acompanhar CPU, memória, disco, rede, jogadores e mapa;
- ver o custo estimado da máquina desde que ligou, em dólar (instância, disco e IP público, pelos preços de tabela da AWS; sem impostos nem tráfego de saída).

O painel não liga nem desliga a EC2: só controla o CS2 dentro dela. Tokens e senhas aparecem como `••••••` no console, no log da instalação e no autocomplete.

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
sudo nano /etc/cs2/cs2.env              # muda a configuração (depois: restart cs2 e cs2-agent)
```

## Configuração (`/etc/cs2/cs2.env` ou `export` no User Data)

| Variável | Padrão | Descrição |
|---|---|---|
| `CS2_GSLT` | — | **obrigatória**: token do servidor |
| `CS2_HOSTNAME` | `COVID-19 - powered by Bazzi` | nome do servidor |
| `CS2_WORKSHOP_MAP` | `3070923343` | mapa da Workshop carregado logo depois do start (vazio = fica no `CS2_START_MAP`) |
| `CS2_WORKSHOP_COLLECTION` | `3095446482` | coleção da Workshop |
| `CS2_START_MAP` | `de_dust2` | mapa da Valve com que o servidor sobe; fica nele enquanto o da Workshop baixa, ou se o download falhar |
| `CS2_MAXPLAYERS` | `14` | máximo de jogadores, também liberado no competitivo. Mudar depois do setup exige rodar o setup de novo |
| `CS2_PORT` | `27015` | porta do jogo |
| `CS2_SERVER_PASSWORD` | — | senha para entrar no servidor (letras, números, `_` e `-`); vazia = aberto |
| `CS2_IDLE_MINUTES` | `60` | minutos sem jogadores até desligar; `0` desativa (inclusive o desligamento quando o setup falha) |
| `CS2_RCON_PASSWORD` | gerada | senha do RCON |
| `CS2_STEAM_API_KEY` | — | opcional; vira o `-authkey`, se a coleção não carregar sem ele |
| `CS2_DISABLE_MODS` | `0` | `1` sobe o servidor sem Metamod/CounterStrikeSharp |
| `CS2_SKIP_UPDATE` | `0` | `1` não procura atualização do CS2 e dos mods a cada start |
| `CS2_REPO_REF` | `master` | branch de onde vêm o setup, o plugin, os CFGs e o agente |
| `CS2_REPO_URL` | este repositório | repositório git usado pelo setup (para forks) |
| `CS2_AGENT_SECRET` | — | segredo do painel `/server` (≥ 16 caracteres `[A-Za-z0-9_-]`, igual ao da Vercel); sem ele o agente fica desligado |
| `CS2_AGENT_PORT` | `27080` | porta TCP do agente do painel |

## Mudanças no plugin e nos CFGs

O servidor baixa tudo do GitHub na hora do setup. Por isso, faça **push no `master`** e depois rode o setup de novo na máquina (ou crie uma nova):

- **CFGs:** edite em [`cfg/`](cfg/). Não coloque segredos neles.
- **Plugin:** veja a skill `/cs2-plugin`. Ele exige o **.NET 10**, porque o CounterStrikeSharp.API ≥ 1.0.381 só suporta `net10.0`.

Com a máquina já no ar, dá para reaplicar tudo com `sudo bash /root/cs2-setup.sh`. A configuração salva é reaproveitada. Antes de rodar, saiba que ele:

- **reinicia o CS2** no fim (todo mundo é desconectado) e bloqueia os comandos do painel enquanto roda;
- confere os ~60 GB do jogo de novo, o que leva alguns minutos;
- usa a cópia do `setup.sh` baixada quando a máquina foi criada. Para pegar um setup novo, baixe o arquivo de novo antes;
- não apaga um valor salvo com uma variável vazia: para limpar, edite o `/etc/cs2/cs2.env`.

## Problemas comuns

- **Setup falhou:** o painel mostra a etapa e o fim do log; o log completo fica em `/var/log/cs2-setup.log`. A máquina agenda o desligamento para daqui a `CS2_IDLE_MINUTES` minutos, para não ficar ligada à toa, mesmo quando a falha é logo no início (token de exemplo, disco pequeno). Ela só para: o disco continua sendo cobrado até você excluir a instância. Para cancelar e investigar, rode `sudo shutdown -c`; rodar o setup de novo também cancela. Se a falha for antes de o agente subir, o painel fica sem resposta: veja o motivo em EC2 › **Get system log**.
- **Sem SSH configurado** não há como entrar na máquina: os comandos desta página que usam `sudo` precisam do IP para SSH e do key pair informados na stack.
- **O CS2 não sobe depois de um update da Valve**, o que costuma quebrar o Metamod ou o CounterStrikeSharp por algumas horas: primeiro tente **Reiniciar**, que já baixa a correção se ela tiver saído. Se ainda não saiu, troque `CS2_DISABLE_MODS="1"` em `/etc/cs2/cs2.env` e rode `sudo systemctl restart cs2`. O servidor sobe sem plugin.
- **O servidor sobe no `de_dust2` e não troca para o mapa da Workshop, ou ninguém consegue entrar:** quase sempre é o login na Steam. No console do painel aparece `Could not establish connection to Steam servers` e o `status` mostra `disconnected from Steam3`. O motivo exato fica em `sudo grep -i "token\|logon" /home/steam/Steam/logs/connection_log_27015.txt`; `Gameserver login token expired` é o GSLT expirado. Gere outro (passo 1), troque `CS2_GSLT` em `/etc/cs2/cs2.env`, rode `sudo systemctl restart cs2` e atualize também o parâmetro da stack, para as próximas máquinas.
- **O plugin não compilou:** o servidor sobe sem ele e o painel mostra um aviso. O log fica em `/var/log/cs2-plugin-build.log`.
- **Painel sem resposta:** numa máquina recém-criada, espere 2 a 3 minutos (o agente sobe depois dos pacotes do sistema). Depois disso, confira se a porta TCP 27080 está liberada no Security Group e se o agente está rodando (`systemctl status cs2-agent`). Se o `CS2_AGENT_SECRET` da Vercel for diferente do informado na AWS, o painel avisa que o agente recusou a assinatura.
- **Desconhecidos entrando no servidor:** defina `CS2_SERVER_PASSWORD`. Quem entra conta como jogador e impede o auto-desligar.
- **Limite de 10 jogadores no competitivo:** confira `game/csgo/gamemodes_server.txt`, que é gerado pelo setup.
