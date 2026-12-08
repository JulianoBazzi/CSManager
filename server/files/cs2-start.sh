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

# Sempre com +map: é ao subir um mapa que o CS2 abre a porta e faz login na Steam. Só com
# +host_workshop_map ele fica parado em "Idle (console)", sem porta, sem RCON e sem mensagem de erro.
# O mapa da Workshop é pedido logo depois e entra quando o download termina; se a Steam recusar o login
# (GSLT expirado, por exemplo), o servidor continua no mapa da Valve e dá para ver o motivo no painel.
args+=(+map "${CS2_START_MAP:-de_dust2}")

if [[ -n "${CS2_WORKSHOP_COLLECTION:-}" ]]; then
  args+=(+host_workshop_collection "$CS2_WORKSHOP_COLLECTION")
fi

if [[ -n "${CS2_WORKSHOP_MAP:-}" ]]; then
  args+=(+host_workshop_map "$CS2_WORKSHOP_MAP")
fi

# Saída linha a linha: fora de um terminal o CS2 segura o log em blocos de 4 KiB, e o console do painel
# (que lê o journal) ficava minutos sem mostrar nada.
unbuffered=()
if command -v stdbuf >/dev/null; then
  unbuffered=(stdbuf -oL -eL)
fi

# O jeito oficial de subir o servidor é o cs2.sh da Valve, que põe game/bin/linuxsteamrt64 no
# LD_LIBRARY_PATH antes de chamar o binário. Sem isso o Metamod não consegue carregar o libserver.so do
# jogo e o CS2 morre com "Unable to create interface Source2ServerConfig001 from server".
launcher="$CS2_DIR/game/cs2.sh"
if [[ -f "$launcher" ]]; then
  exec "${unbuffered[@]}" bash "$launcher" "${args[@]}"
fi

# Sem o cs2.sh (não deveria acontecer): mesmo ambiente que ele monta, chamando o binário direto.
echo "[cs2-start] AVISO: $launcher não existe; iniciando o binário direto." >&2
export LD_LIBRARY_PATH="$CS2_DIR/game/bin/linuxsteamrt64${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export ENABLE_PATHMATCH=1
cd "$CS2_DIR/game"
exec "${unbuffered[@]}" "$CS2_DIR/game/bin/linuxsteamrt64/cs2" "${args[@]}"
