#!/usr/bin/env bash
# ExecStart do cs2.service (roda como steam). Lê as variáveis de /etc/cs2/cs2.env (via systemd),
# gera o csm_runtime.cfg (nome do servidor, senha do RCON e senha de entrada) e inicia o CS2.
set -euo pipefail

CS2_DIR="${CS2_DIR:-/home/steam/cs2}"
CSGO_DIR="$CS2_DIR/game/csgo"
: "${CS2_GSLT:?CS2_GSLT não definido em /etc/cs2/cs2.env}"

# Nome com espaços vai por cfg em vez de argumento, para não depender do parse da linha de comando.
# Executado no start (+exec) e a cada troca de mapa (server.cfg faz exec dele).
(
  umask 077 # tem as senhas do RCON e do servidor
  {
    echo "// Gerado pelo cs2-start a cada start. Não editar: mudar em /etc/cs2/cs2.env."
    printf 'hostname "%s"\n' "${CS2_HOSTNAME:-CS2 CSManager}"
    if [[ -n "${CS2_RCON_PASSWORD:-}" ]]; then
      printf 'rcon_password "%s"\n' "$CS2_RCON_PASSWORD"
    fi
    # Sempre gravada: vazia = servidor aberto (e limpa uma senha definida antes pelo console).
    printf 'sv_password "%s"\n' "${CS2_SERVER_PASSWORD:-}"
  } >"$CSGO_DIR/cfg/csm_runtime.cfg"
)

args=(
  -dedicated -console -usercon
  -ip 0.0.0.0 -port "${CS2_PORT:-27015}"
  -maxplayers "${CS2_MAXPLAYERS:-14}"
  +game_type 0 +game_mode 1 # competitivo
  +sv_setsteamaccount "$CS2_GSLT"
  +exec csm_runtime.cfg
  +sv_workshop_allow_other_maps 1 # "Allow Other Map By Players" do AMP
)

if [[ -n "${CS2_STEAM_API_KEY:-}" ]]; then
  args+=(-authkey "$CS2_STEAM_API_KEY")
fi

if [[ -n "${CS2_WORKSHOP_COLLECTION:-}" ]]; then
  args+=(+host_workshop_collection "$CS2_WORKSHOP_COLLECTION")
fi

if [[ -n "${CS2_WORKSHOP_MAP:-}" ]]; then
  args+=(+host_workshop_map "$CS2_WORKSHOP_MAP")
else
  args+=(+map "${CS2_START_MAP:-de_dust2}")
fi

cd "$CS2_DIR"
exec "$CS2_DIR/game/bin/linuxsteamrt64/cs2" "${args[@]}"
