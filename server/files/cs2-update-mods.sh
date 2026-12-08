#!/usr/bin/env bash
# Instala ou atualiza o Metamod:Source 2.0 e o CounterStrikeSharp (com runtime .NET) para a última versão.
#
# Usado pelo setup.sh (primeira instalação) e pelo cs2-prestart, a cada start do cs2.service: no boot da
# máquina e no "Reiniciar" do painel. Quando um update da Valve quebra os mods, a correção costuma sair em
# poucas horas; reiniciar o servidor já pega a versão nova.
#
# Só baixa o que mudou: a versão instalada fica em addons/.csm-<mod>-version. Roda como steam.
# Saída: 0 = tudo em dia ou atualizado; 1 = algum mod falhou (sem rede, API fora do ar etc.).
set -uo pipefail

CSGO_DIR="${CSGO_DIR:-/home/steam/cs2/game/csgo}"
ADDONS_DIR="$CSGO_DIR/addons"
# Builds do branch master do Metamod (os mesmos de metamodsource.net/downloads.php?branch=master e das
# prereleases 2.0.0.x do GitHub); mmsource-latest-linux contém só o nome do arquivo mais novo.
METAMOD_URL=https://mms.alliedmods.net/mmsdrop/2.0
CSS_REPO=https://github.com/roflmuffin/CounterStrikeSharp
CSS_RELEASE_API=https://api.github.com/repos/roflmuffin/CounterStrikeSharp/releases/latest
CSS_ASSET_PREFIX=counterstrikesharp-with-runtime-linux-

# Falha passageira de rede não pode impedir o servidor de subir atualizado.
fetch() { curl -fsSL --retry 3 --retry-delay 3 "$@"; }

log() { echo "[cs2-update-mods] $*"; }

installed_version() { cat "$ADDONS_DIR/.csm-$1-version" 2>/dev/null || true; }
save_version() { printf '%s\n' "$2" >"$ADDONS_DIR/.csm-$1-version"; }

update_metamod() {
  local file
  file="$(fetch -m 30 "$METAMOD_URL/mmsource-latest-linux" | tr -d '[:space:]')"
  # Só a v2 (Source 2/CS2). Não usar o "Latest" do GitHub: lá ele aponta para a 1.x (CS:GO); as 2.0 são prerelease.
  if [[ "$file" != mmsource-2.*-linux.tar.gz ]]; then
    log "ERRO: resposta inesperada ao buscar a versão do Metamod 2.x: '$file'."
    return 1
  fi

  if [[ "$(installed_version metamod)" == "$file" && -d "$ADDONS_DIR/metamod" ]]; then
    log "Metamod em dia ($file)."
    return 0
  fi

  log "Baixando Metamod $file..."
  if ! fetch -m 300 "$METAMOD_URL/$file" | tar -xz -C "$CSGO_DIR"; then
    log "ERRO: falha ao baixar/extrair $file."
    return 1
  fi
  save_version metamod "$file"
  log "Metamod atualizado para $file."
}

# URL do zip "with-runtime" da última release. A API do GitHub só aceita 60 chamadas por hora por IP (e o
# IP de uma EC2 já foi de outra máquina): se ela falhar, a versão sai do redirect de /releases/latest.
counterstrikesharp_url() {
  local url tag
  url="$(fetch -m 30 "$CSS_RELEASE_API" 2>/dev/null |
    jq -r --arg prefix "$CSS_ASSET_PREFIX" \
      '[.assets[] | select(.name | startswith($prefix)) | .browser_download_url][0] // empty' 2>/dev/null || true)"

  if [[ -z "$url" ]]; then
    tag="$(fetch -m 30 -o /dev/null -w '%{url_effective}' "$CSS_REPO/releases/latest" 2>/dev/null || true)"
    tag="${tag##*/}"
    if [[ "$tag" =~ ^v[0-9]+(\.[0-9]+)+$ ]]; then
      url="$CSS_REPO/releases/download/$tag/$CSS_ASSET_PREFIX${tag#v}.zip"
    fi
  fi
  printf '%s' "$url"
}

update_counterstrikesharp() {
  local url name tmp
  url="$(counterstrikesharp_url)"
  if [[ -z "$url" ]]; then
    log "ERRO: não achei o zip '${CSS_ASSET_PREFIX}*' na última release do CounterStrikeSharp."
    return 1
  fi
  name="${url##*/}"

  if [[ "$(installed_version counterstrikesharp)" == "$name" && -d "$ADDONS_DIR/counterstrikesharp" ]]; then
    log "CounterStrikeSharp em dia ($name)."
    return 0
  fi

  log "Baixando CounterStrikeSharp $name..."
  tmp="$(mktemp -d)"
  if ! fetch -m 600 "$url" -o "$tmp/css.zip" || ! unzip -oq "$tmp/css.zip" -d "$CSGO_DIR"; then
    rm -rf "$tmp"
    log "ERRO: falha ao baixar/extrair $name."
    return 1
  fi
  rm -rf "$tmp"
  save_version counterstrikesharp "$name"
  log "CounterStrikeSharp atualizado para $name."
}

if [[ ! -d "$CSGO_DIR" ]]; then
  log "ERRO: $CSGO_DIR não existe (o CS2 está instalado?)."
  exit 1
fi
mkdir -p "$ADDONS_DIR"

status=0
update_metamod || status=1
update_counterstrikesharp || status=1
exit "$status"
