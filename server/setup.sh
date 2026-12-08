#!/usr/bin/env bash
# Provisiona o servidor dedicado de CS2 do CSManager numa VM Ubuntu/Debian recém-criada (ex.: EC2 c8i.large).
#
# Instala SteamCMD + CS2, Metamod:Source, CounterStrikeSharp, o plugin CSManager (compilado do GitHub),
# os CFGs de server/cfg e os serviços systemd (cs2 + auto-desligar quando ocioso).
#
# Uso (detalhes em server/README.md):
#   - User Data da EC2: ver server/user-data.sh
#   - Manual, via SSH:  sudo CS2_GSLT=<token> bash setup.sh
#
# Pode rodar de novo na mesma máquina: atualiza repo, CS2, Metamod, CounterStrikeSharp, plugin e CFGs,
# reaproveitando a configuração salva em /etc/cs2/cs2.env.
#
# O agente do painel sobe logo depois do download do repositório, antes do CS2 (~60 GB): o painel /server
# acompanha as etapas pelo $SETUP_STATUS_FILE e mostra este log (que não contém segredos) ao vivo.
set -Eeuo pipefail

LOG_FILE=/var/log/cs2-setup.log
PLUGIN_LOG=/var/log/cs2-plugin-build.log
ENV_FILE=/etc/cs2/cs2.env
SETUP_STATUS_DIR=/var/lib/cs2-setup
SETUP_STATUS_FILE="$SETUP_STATUS_DIR/status.json"

STEAM_USER=steam
STEAM_HOME=/home/steam
STEAMCMD_DIR="$STEAM_HOME/steamcmd"
CS2_DIR="$STEAM_HOME/cs2"
CSGO_DIR="$CS2_DIR/game/csgo"
CS2_BIN="$CS2_DIR/game/bin/linuxsteamrt64/cs2"
REPO_DIR=/opt/csmanager
TOOLS_DIR=/opt/cs2
AGENT_USER=cs2agent
DOTNET_DIR=/opt/dotnet
DOTNET_CHANNEL=10.0 # CounterStrikeSharp.API >= 1.0.381 exige net10.0
MIN_FREE_GB=70

CONFIG_VARS=(
  CS2_GSLT CS2_HOSTNAME CS2_WORKSHOP_MAP CS2_WORKSHOP_COLLECTION CS2_START_MAP CS2_MAXPLAYERS CS2_PORT
  CS2_SERVER_PASSWORD CS2_IDLE_MINUTES CS2_RCON_PASSWORD CS2_STEAM_API_KEY CS2_DISABLE_MODS CS2_SKIP_UPDATE
  CS2_REPO_URL CS2_REPO_REF CS2_AGENT_SECRET CS2_AGENT_PORT
)

export HOME="${HOME:-/root}" # o cloud-init (User Data) pode rodar sem HOME; o dotnet precisa dele
mkdir -p "$(dirname "$LOG_FILE")"
# Legível pelo agente do painel (usuário cs2agent), que mostra o progresso do setup.
touch "$LOG_FILE" 2>/dev/null && chmod 644 "$LOG_FILE" 2>/dev/null || true
exec > >(tee -a "$LOG_FILE") 2>&1

# --- Utilitários -----------------------------------------------------------------------------------

START_TIME=$(date +%s)
SHUTDOWN_MINUTES=0
PLUGIN_STATUS="não instalado"
PLUGIN_STATE=pending # pending | ok | failed (vai para o painel pelo status.json)
AGENT_STATUS="desativado (defina CS2_AGENT_SECRET para usar o painel)"

# Progresso para o painel: cada chamada de step() é uma etapa; o total é contado neste próprio arquivo.
STEP_INDEX=0
STEP_NAME="Iniciando o setup"
STEP_TOTAL="$(grep -cE '^[[:space:]]*step "' "${BASH_SOURCE[0]}" 2>/dev/null || true)"
STEP_TOTAL="${STEP_TOTAL:-0}"

json_string() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  printf '"%s"' "$value"
}

# Grava $SETUP_STATUS_FILE (running | done | failed). Nunca derruba o setup.
write_status() {
  {
    mkdir -p "$SETUP_STATUS_DIR"
    printf '{"state":"%s","step":%s,"index":%d,"total":%d,"pid":%d,"started_at":%d,"updated_at":%d,"shutdown_minutes":%d,"plugin":"%s"}\n' \
      "$1" "$(json_string "$STEP_NAME")" "$STEP_INDEX" "$STEP_TOTAL" "$$" "$START_TIME" "$(date +%s)" \
      "$SHUTDOWN_MINUTES" "$PLUGIN_STATE" >"$SETUP_STATUS_FILE.tmp"
    chmod 644 "$SETUP_STATUS_FILE.tmp"
    mv -f "$SETUP_STATUS_FILE.tmp" "$SETUP_STATUS_FILE"
  } 2>/dev/null || true
}

log_step() { printf '\n[%s] ==> %s\n' "$(date '+%H:%M:%S')" "$*"; }
step() {
  STEP_INDEX=$((STEP_INDEX + 1))
  STEP_NAME="$*"
  log_step "$*"
  write_status running
}
warn() { printf '[AVISO] %s\n' "$*" >&2; }
fail() {
  printf '[ERRO] %s\n' "$*" >&2
  exit 1
}

on_err() { printf '[ERRO] Linha %s: o comando "%s" falhou.\n' "$1" "$2" >&2; }
trap 'on_err "$LINENO" "$BASH_COMMAND"' ERR

# Se o setup falhar (em qualquer ponto, inclusive nas checagens iniciais), agenda o desligamento para a
# máquina não ficar ligada gerando custo (parada, ela cobra só o disco; excluir é manual). CS2_IDLE_MINUTES=0 desativa; valor inválido vira 60.
on_exit() {
  local code=$? minutes="${CS2_IDLE_MINUTES:-60}"
  if ((code == 0)); then
    return
  fi
  printf '\n[ERRO] Setup falhou (código %s). Log completo: %s\n' "$code" "$LOG_FILE" >&2
  [[ "$minutes" =~ ^[0-9]{1,5}$ ]] || minutes=60
  minutes=$((10#$minutes))
  if ((minutes > 0)) && shutdown -h "+$minutes" "Setup do CS2 falhou; desligando para não ficar ligada à toa." 2>/dev/null; then
    SHUTDOWN_MINUTES="$minutes"
    printf '[ERRO] A máquina vai desligar em %s min. Para cancelar e investigar: sudo shutdown -c\n' "$minutes" >&2
  fi
  write_status failed
}
trap on_exit EXIT

# Reexecução depois de uma falha: cancela o desligamento que a tentativa anterior agendou.
shutdown -c 2>/dev/null || true

as_steam() {
  (cd "$STEAM_HOME" && runuser -u "$STEAM_USER" -- env HOME="$STEAM_HOME" USER="$STEAM_USER" LOGNAME="$STEAM_USER" "$@")
}

is_uint() { [[ "$1" =~ ^[0-9]+$ ]]; }

# Remove caracteres que quebrariam o EnvironmentFile do systemd ou os .cfg gerados.
sanitize() {
  local value="$1"
  value="${value//\"/}"
  value="${value//\\/}"
  value="${value//\$/}"
  value="${value//\`/}"
  value="${value//$'\n'/}"
  value="${value//$'\r'/}"
  printf '%s' "$value"
}

# --- Configuração ----------------------------------------------------------------------------------

load_previous_config() {
  local key value
  if [[ ! -f "$ENV_FILE" ]]; then
    return
  fi
  # Reexecução: valores salvos viram padrão; variáveis passadas agora têm prioridade.
  while IFS='=' read -r key value; do
    if [[ ! "$key" =~ ^CS2_[A-Z_]+$ ]]; then
      continue
    fi
    value="${value%\"}"
    value="${value#\"}"
    if [[ -z "${!key:-}" ]]; then
      printf -v "$key" '%s' "$value"
    fi
  done <"$ENV_FILE"
}

load_previous_config

CS2_GSLT="${CS2_GSLT:-}"
CS2_HOSTNAME="${CS2_HOSTNAME:-COVID-19 - powered by Bazzi}"
CS2_WORKSHOP_MAP="${CS2_WORKSHOP_MAP-3070923343}"
CS2_WORKSHOP_COLLECTION="${CS2_WORKSHOP_COLLECTION-3095446482}"
CS2_START_MAP="${CS2_START_MAP:-de_dust2}" # mapa da Valve do start; o da Workshop entra em seguida
CS2_MAXPLAYERS="${CS2_MAXPLAYERS:-14}"
CS2_PORT="${CS2_PORT:-27015}"
CS2_SERVER_PASSWORD="${CS2_SERVER_PASSWORD:-}"
CS2_IDLE_MINUTES="${CS2_IDLE_MINUTES:-60}"
CS2_RCON_PASSWORD="${CS2_RCON_PASSWORD:-}"
CS2_STEAM_API_KEY="${CS2_STEAM_API_KEY:-}"
CS2_DISABLE_MODS="${CS2_DISABLE_MODS:-0}"
CS2_SKIP_UPDATE="${CS2_SKIP_UPDATE:-0}"
CS2_REPO_URL="${CS2_REPO_URL:-https://github.com/JulianoBazzi/CSManager.git}"
CS2_REPO_REF="${CS2_REPO_REF:-master}"
CS2_AGENT_SECRET="${CS2_AGENT_SECRET:-}"
CS2_AGENT_PORT="${CS2_AGENT_PORT:-27080}"

# --- Etapas ----------------------------------------------------------------------------------------

check_requirements() {
  step "Checando requisitos"

  [[ $EUID -eq 0 ]] || fail "Rode como root (sudo bash setup.sh)."
  [[ "$(uname -m)" == x86_64 ]] || fail "O CS2 só roda em x86_64 (esta máquina é $(uname -m)). Use uma instância Intel/AMD, como a c8i.large."

  local os_id
  # shellcheck disable=SC1091
  os_id="$(. /etc/os-release && echo "${ID:-}")"
  [[ "$os_id" == ubuntu || "$os_id" == debian ]] || fail "Distribuição não suportada: '${os_id}'. Use Ubuntu ou Debian."

  [[ -n "$CS2_GSLT" ]] || fail "Defina CS2_GSLT com o token do servidor (https://steamcommunity.com/dev/managegameservers)."
  [[ "$CS2_GSLT" != COLE_* ]] || fail "CS2_GSLT ainda é o texto de exemplo do user-data.sh: troque pelo token real."
  [[ "$CS2_AGENT_SECRET" != COLE_* ]] ||
    fail "CS2_AGENT_SECRET ainda é o texto de exemplo do user-data.sh: troque pelo segredo (openssl rand -hex 32) ou apague a linha."

  local var
  [[ -z "$CS2_AGENT_SECRET" || "$CS2_AGENT_SECRET" =~ ^[A-Za-z0-9_-]{16,}$ ]] ||
    fail "CS2_AGENT_SECRET deve ter 16+ caracteres [A-Za-z0-9_-]. Gere com: openssl rand -hex 32"

  [[ "$CS2_SERVER_PASSWORD" =~ ^[A-Za-z0-9_-]*$ ]] ||
    fail "CS2_SERVER_PASSWORD só pode ter letras, números, '_' e '-' (sem espaços), para funcionar no 'password' do console."
  [[ "$CS2_START_MAP" =~ ^[A-Za-z0-9_]+$ ]] || fail "CS2_START_MAP inválido: use o nome do mapa (ex.: de_dust2)."

  for var in CS2_MAXPLAYERS CS2_PORT CS2_IDLE_MINUTES CS2_AGENT_PORT; do
    is_uint "${!var}" || fail "$var deve ser um número inteiro (recebido: '${!var}')."
  done
  for var in CS2_WORKSHOP_MAP CS2_WORKSHOP_COLLECTION; do
    [[ -z "${!var}" ]] || is_uint "${!var}" || fail "$var deve ser o ID numérico da Workshop (recebido: '${!var}')."
  done

  if [[ ! -x "$CS2_BIN" ]]; then
    local free_gb
    free_gb="$(df --output=avail -BG /home | tail -n 1 | tr -dc '0-9')"
    ((free_gb >= MIN_FREE_GB)) ||
      fail "Só há ${free_gb} GB livres em /home e o CS2 ocupa ~70 GB. Crie a EC2 com disco de 120 GB (gp3)."
  fi

  echo "Sistema: $os_id $(uname -r) | CPUs: $(nproc) | RAM: $(free -g | awk '/^Mem:/ {print $2}') GB"
}

setup_swap() {
  step "Configurando swap (2 GB)"
  if [[ -n "$(swapon --show --noheadings)" ]]; then
    echo "Swap já existe."
  else
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi
  echo 'vm.swappiness=10' >/etc/sysctl.d/99-cs2.conf
  sysctl -q -w vm.swappiness=10
}

install_packages() {
  step "Instalando pacotes do sistema"
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
  local apt_get=(apt-get -y -q -o DPkg::Lock::Timeout=600)

  dpkg --add-architecture i386

  local attempt
  for attempt in 1 2 3 4 5; do
    if "${apt_get[@]}" update; then
      break
    fi
    ((attempt < 5)) || fail "apt-get update falhou 5 vezes."
    warn "apt-get update falhou (tentativa $attempt); tentando de novo em 15 s..."
    sleep 15
  done

  "${apt_get[@]}" install --no-install-recommends \
    curl ca-certificates git jq unzip tar procps python3 sudo lib32gcc-s1 lib32stdc++6

  # O CounterStrikeSharp precisa do ICU; o nome do pacote muda por versão (libicu72, libicu74...).
  local icu_pkg
  icu_pkg="$(apt-cache pkgnames libicu | grep -E '^libicu[0-9]+$' | sort -V | tail -n 1 || true)"
  [[ -n "$icu_pkg" ]] || fail "Não encontrei o pacote libicuNN (necessário para o CounterStrikeSharp)."
  "${apt_get[@]}" install --no-install-recommends "$icu_pkg"
}

prepare_secrets() {
  if [[ -z "$CS2_RCON_PASSWORD" ]]; then
    CS2_RCON_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_hex(12))')"
    echo "Senha do RCON gerada (fica em $ENV_FILE)."
  fi
}

create_steam_user() {
  step "Criando usuário '$STEAM_USER'"
  if id "$STEAM_USER" &>/dev/null; then
    echo "Usuário já existe."
  else
    useradd --create-home --shell /bin/bash "$STEAM_USER"
  fi
}

fetch_repo() {
  step "Baixando o repositório CSManager ($CS2_REPO_REF)"
  if [[ -d "$REPO_DIR/.git" ]]; then
    git -C "$REPO_DIR" fetch --depth 1 origin "$CS2_REPO_REF"
    git -C "$REPO_DIR" reset --hard FETCH_HEAD
  else
    rm -rf "$REPO_DIR"
    git clone --depth 1 --branch "$CS2_REPO_REF" "$CS2_REPO_URL" "$REPO_DIR"
  fi
  git -C "$REPO_DIR" log -1 --format='Commit: %h %s'
}

# Roda em background (enquanto o CS2 baixa). Saída em $PLUGIN_LOG.
build_plugin() {
  local installer
  installer="$(mktemp)"
  curl -fsSL https://dot.net/v1/dotnet-install.sh -o "$installer"
  bash "$installer" --channel "$DOTNET_CHANNEL" --install-dir "$DOTNET_DIR" --no-path
  rm -f "$installer"

  export DOTNET_ROOT="$DOTNET_DIR" PATH="$DOTNET_DIR:$PATH"
  export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1
  cd "$REPO_DIR/plugin"
  bash build.sh
}

install_cs2() {
  step "Instalando SteamCMD"
  if [[ ! -x "$STEAMCMD_DIR/steamcmd.sh" ]]; then
    mkdir -p "$STEAMCMD_DIR"
    curl -fsSL https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz | tar -xz -C "$STEAMCMD_DIR"
    chown -R "$STEAM_USER:$STEAM_USER" "$STEAMCMD_DIR"
  fi

  step "Baixando o CS2 (~60 GB, demora alguns minutos)"
  local attempt ok=0
  for attempt in 1 2 3; do
    # timeout: SteamCMD travado não pode deixar o setup (e a máquina) rodando para sempre; a tentativa
    # seguinte continua o download de onde parou.
    if as_steam timeout 60m "$STEAMCMD_DIR/steamcmd.sh" +force_install_dir "$CS2_DIR" +login anonymous \
      +app_update 730 validate +quit &&
      [[ -x "$CS2_BIN" ]]; then
      ok=1
      break
    fi
    warn "SteamCMD falhou (tentativa $attempt de 3); tentando de novo em 15 s..."
    sleep 15
  done
  ((ok)) || fail "Não consegui baixar o CS2 pelo SteamCMD."

  # Sem isso o CS2 reclama de "steamclient.so" e não conecta na Steam.
  as_steam mkdir -p "$STEAM_HOME/.steam/sdk64"
  as_steam ln -sfn "$STEAMCMD_DIR/linux64/steamclient.so" "$STEAM_HOME/.steam/sdk64/steamclient.so"
}

# Mesmo script que o cs2-prestart roda a cada start do servidor (só baixa o que mudou).
install_mods() {
  step "Instalando Metamod:Source e CounterStrikeSharp"
  local attempt
  for attempt in 1 2 3; do
    if as_steam env CSGO_DIR="$CSGO_DIR" /usr/local/bin/cs2-update-mods; then
      return 0
    fi
    warn "Falha ao instalar os mods (tentativa $attempt de 3); tentando de novo em 20 s..."
    sleep 20
  done
  fail "Não consegui instalar o Metamod/CounterStrikeSharp (veja as mensagens acima)."
}

install_plugin() {
  step "Instalando o plugin CSManager"
  local dll="$REPO_DIR/plugin/publish/CSManagerPlugin.dll"
  if ! wait "$PLUGIN_BUILD_PID" || [[ ! -f "$dll" ]]; then
    warn "Falha ao compilar o plugin CSManager; o servidor sobe sem ele. Log: $PLUGIN_LOG"
    tail -n 20 "$PLUGIN_LOG" >&2 || true
    PLUGIN_STATUS="FALHOU (ver $PLUGIN_LOG)"
    PLUGIN_STATE=failed
    return 0
  fi
  install -D -m 644 "$dll" "$CSGO_DIR/addons/counterstrikesharp/plugins/CSManagerPlugin/CSManagerPlugin.dll"
  PLUGIN_STATUS="instalado ($(git -C "$REPO_DIR" log -1 --format=%h))"
  PLUGIN_STATE=ok
  echo "Plugin $PLUGIN_STATUS"
}

install_configs() {
  step "Copiando CFGs"
  install -m 644 "$REPO_DIR"/server/cfg/*.cfg "$CSGO_DIR/cfg/"
  ls "$REPO_DIR"/server/cfg/

  # O competitivo limita a 10 jogadores; o gamemodes_server.txt libera o CS2_MAXPLAYERS.
  local gamemodes="$CSGO_DIR/gamemodes_server.txt"
  if [[ -f "$gamemodes" ]] && ! grep -q 'CSManager' "$gamemodes"; then
    warn "$gamemodes já existe e não foi gerado por este script; mantive o arquivo (o competitivo pode ficar limitado a 10)."
  else
    cat >"$gamemodes" <<EOF
// Gerado por CSManager server/setup.sh: libera ${CS2_MAXPLAYERS} jogadores no competitivo (padrão do CS2: 10).
"GameModes_Server.txt"
{
	"gameTypes"
	{
		"classic"
		{
			"gameModes"
			{
				"competitive"
				{
					"maxplayers"		"${CS2_MAXPLAYERS}"
				}
			}
		}
	}
}
EOF
  fi

  chown -R "$STEAM_USER:$STEAM_USER" "$CSGO_DIR/addons" "$CSGO_DIR/cfg" "$gamemodes"
}

write_env_file() {
  step "Gravando configuração em $ENV_FILE"
  install -d -m 755 "$(dirname "$ENV_FILE")"
  install -m 600 /dev/null "$ENV_FILE"
  {
    echo "# Gerado por server/setup.sh em $(date '+%Y-%m-%d %H:%M'). Contém segredos (GSLT, RCON e painel)."
    echo "# Depois de editar: sudo systemctl restart cs2 (e cs2-agent, se mudou CS2_AGENT_* ou alguma senha)."
    echo "# CS2_MAXPLAYERS também precisa do setup de novo (gamemodes_server.txt): sudo bash /root/cs2-setup.sh"
    local var
    for var in "${CONFIG_VARS[@]}"; do
      printf '%s="%s"\n' "$var" "$(sanitize "${!var}")"
    done
  } >"$ENV_FILE"
}

# Instala scripts e units, sem iniciar o CS2 (o agente do painel sobe logo depois, em setup_agent).
install_tools() {
  step "Instalando ferramentas e serviços systemd"
  local files="$REPO_DIR/server/files"
  install -m 755 "$files/cs2-start.sh" /usr/local/bin/cs2-start
  install -m 755 "$files/cs2-prestart.sh" /usr/local/bin/cs2-prestart
  install -m 755 "$files/cs2-update-mods.sh" /usr/local/bin/cs2-update-mods

  # Ferramentas Python ficam juntas em /opt/cs2 (importam o cs2common.py); /usr/local/bin só tem links.
  install -d -m 755 "$TOOLS_DIR"
  install -m 644 "$files/cs2common.py" "$TOOLS_DIR/"
  install -m 755 "$files/cs2-agent.py" "$files/cs2-idle-check.py" "$files/cs2-rcon.py" "$TOOLS_DIR/"
  ln -sfn "$TOOLS_DIR/cs2-idle-check.py" /usr/local/bin/cs2-idle-check
  ln -sfn "$TOOLS_DIR/cs2-rcon.py" /usr/local/bin/cs2-rcon

  install -m 644 "$files/cs2.service" "$files/cs2-idle.service" "$files/cs2-idle.timer" "$files/cs2-agent.service" \
    /etc/systemd/system/
  systemctl daemon-reload
}

start_services() {
  step "Iniciando o CS2"
  systemctl enable cs2.service
  systemctl restart cs2.service

  if ((CS2_IDLE_MINUTES > 0)); then
    systemctl enable --now cs2-idle.timer
  else
    systemctl disable --now cs2-idle.timer 2>/dev/null || true
  fi
}

setup_agent() {
  step "Configurando o agente do painel CSManager"
  if [[ -z "$CS2_AGENT_SECRET" ]]; then
    systemctl disable --now cs2-agent.service 2>/dev/null || true
    warn "CS2_AGENT_SECRET não definido: o painel do CSManager não vai conseguir falar com este servidor."
    return 0
  fi

  if ! id "$AGENT_USER" &>/dev/null; then
    useradd --system --no-create-home --shell /usr/sbin/nologin "$AGENT_USER"
  fi

  # O agente não roda como root: só pode iniciar/parar o cs2.service, com estes argumentos exatos.
  local systemctl_bin sudoers_tmp
  systemctl_bin="$(command -v systemctl)"
  sudoers_tmp="$(mktemp)"
  cat >"$sudoers_tmp" <<EOF
# Gerado por CSManager server/setup.sh: ações do painel sobre o servidor CS2.
$AGENT_USER ALL=(root) NOPASSWD: $systemctl_bin --no-block start cs2.service, \\
  $systemctl_bin --no-block restart cs2.service, \\
  $systemctl_bin --no-block stop cs2.service, \\
  $systemctl_bin kill --signal=SIGKILL cs2.service
EOF
  visudo -cf "$sudoers_tmp" >/dev/null || fail "Regra do sudoers do agente inválida."
  install -m 440 "$sudoers_tmp" /etc/sudoers.d/cs2-agent
  rm -f "$sudoers_tmp"

  systemctl enable cs2-agent.service
  systemctl restart cs2-agent.service
  AGENT_STATUS="ativo na porta TCP ${CS2_AGENT_PORT} (libere no Security Group)"
}

# Depois do setup marcado como concluído: só informativo (log_step não conta como etapa).
wait_for_server() {
  log_step "Esperando o servidor responder (o primeiro start baixa os mapas da Workshop)"
  local i
  for ((i = 0; i < 90; i++)); do
    if /usr/local/bin/cs2-idle-check --dry-run --port "$CS2_PORT" >/dev/null 2>&1; then
      return 0
    fi
    sleep 10
  done
  return 1
}

public_ip() {
  local token ip=""
  token="$(curl -fsS -m 2 -X PUT http://169.254.169.254/latest/api/token \
    -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' 2>/dev/null || true)"
  if [[ -n "$token" ]]; then
    ip="$(curl -fsS -m 2 -H "X-aws-ec2-metadata-token: $token" \
      http://169.254.169.254/latest/meta-data/public-ipv4 2>/dev/null || true)"
  fi
  if [[ -z "$ip" ]]; then
    ip="$(curl -fsS -m 5 https://checkip.amazonaws.com 2>/dev/null | tr -d '[:space:]' || true)"
  fi
  printf '%s' "${ip:-<ip-publico-da-maquina>}"
}

print_summary() {
  local status="$1" idle_text minutes connect_suffix=""
  minutes=$((($(date +%s) - START_TIME) / 60))
  if ((CS2_IDLE_MINUTES > 0)); then
    idle_text="após ${CS2_IDLE_MINUTES} min sem jogadores"
  else
    idle_text="desativado"
  fi
  if [[ -n "$CS2_SERVER_PASSWORD" ]]; then
    connect_suffix="; password <a senha do servidor>"
  fi

  cat <<EOF

=====================================================================
 ${status}  (setup levou ${minutes} min)

   No console do CS2:  connect $(public_ip):${CS2_PORT}${connect_suffix}
   Nome:               ${CS2_HOSTNAME}
   Plugin CSManager:   ${PLUGIN_STATUS}
   Agente do painel:   ${AGENT_STATUS}
   Auto-desligar:      ${idle_text}

 Comandos úteis (via SSH):
   journalctl -u cs2 -f                 # log do servidor
   sudo cs2-rcon status                 # comando no servidor via RCON
   sudo systemctl restart cs2           # reinicia (e atualiza o CS2)
   sudo systemctl stop cs2-idle.timer   # pausa o auto-desligar
=====================================================================
EOF
}

# --- Execução --------------------------------------------------------------------------------------

write_status running
check_requirements
setup_swap
install_packages
prepare_secrets
create_steam_user
fetch_repo
write_env_file
install_tools
setup_agent # a partir daqui o painel /server acompanha o progresso

step "Compilando o plugin CSManager em background (log: $PLUGIN_LOG)"
build_plugin >"$PLUGIN_LOG" 2>&1 &
PLUGIN_BUILD_PID=$!

install_cs2
install_mods
install_plugin
install_configs
start_services

STEP_NAME="Setup concluído"
write_status "done"

if wait_for_server; then
  print_summary "Servidor CS2 pronto!"
else
  warn "O CS2 ainda não respondeu. Veja: journalctl -u cs2 -n 100"
  print_summary "Setup concluído, mas o CS2 ainda não respondeu."
fi
