#!/bin/bash
# Modelo de User Data da EC2 (ver server/README.md).
# Copie este conteúdo para o campo "User data" do Launch Template e troque o token.
# NUNCA faça commit do token real: este repositório é público.
# Preencha uma cópia ignorada pelo git: cp server/user-data.sh server/user-data.local.sh

export CS2_GSLT="COLE_SEU_TOKEN_AQUI" # https://steamcommunity.com/dev/managegameservers

# Painel do CSManager (/server): o mesmo valor vai na variável CS2_AGENT_SECRET da Vercel.
# Gere uma vez com: openssl rand -hex 32
export CS2_AGENT_SECRET="COLE_O_SEGREDO_DO_PAINEL_AQUI"

# Opcionais (padrões entre parênteses):
# export CS2_IDLE_MINUTES=60                               # desliga após N min sem jogadores (0 = nunca)
# export CS2_HOSTNAME="COVID-19 - powered by Bazzi"
# export CS2_WORKSHOP_MAP=3070923343
# export CS2_WORKSHOP_COLLECTION=3095446482
# export CS2_MAXPLAYERS=14
# export CS2_RCON_PASSWORD="..."                           # gerada automaticamente se vazia
# export CS2_AGENT_PORT=27080                              # porta TCP do agente do painel

curl -fsSL https://raw.githubusercontent.com/JulianoBazzi/CSManager/master/server/setup.sh -o /root/cs2-setup.sh
bash /root/cs2-setup.sh
