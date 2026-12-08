#!/usr/bin/env bash
# ExecStartPre do cs2.service (roda como steam). Roda a cada start, inclusive no boot da máquina:
#   1. atualiza o CS2 pelo SteamCMD;
#   2. atualiza o Metamod e o CounterStrikeSharp, se saiu versão nova (cs2-update-mods);
#   3. reaplica o Metamod no gameinfo.gi, que é sobrescrito a cada update do jogo.
# Falha de rede em 1 ou 2 não impede o start: segue com a versão instalada.
# CS2_SKIP_UPDATE=1 pula 1 e 2. CS2_DISABLE_MODS=1 remove o Metamod (servidor "vanilla"), útil quando
# um update do CS2 quebra o Metamod/CounterStrikeSharp e ainda não saiu correção.
set -euo pipefail

CS2_DIR="${CS2_DIR:-/home/steam/cs2}"
STEAMCMD="${STEAMCMD:-/home/steam/steamcmd/steamcmd.sh}"
GAMEINFO="$CS2_DIR/game/csgo/gameinfo.gi"

if [[ "${CS2_SKIP_UPDATE:-0}" != 1 ]]; then
  echo "[cs2-prestart] Verificando atualização do CS2 (SteamCMD)..."
  # timeout: o start do serviço tem 30 min (TimeoutStartSec); SteamCMD travado não pode segurar o servidor.
  if ! timeout 25m "$STEAMCMD" +force_install_dir "$CS2_DIR" +login anonymous +app_update 730 +quit; then
    echo "[cs2-prestart] AVISO: falha ao atualizar o CS2; seguindo com a versão instalada."
  fi

  if [[ "${CS2_DISABLE_MODS:-0}" != 1 ]]; then
    echo "[cs2-prestart] Verificando atualização do Metamod e do CounterStrikeSharp..."
    if ! CSGO_DIR="$CS2_DIR/game/csgo" /usr/local/bin/cs2-update-mods; then
      echo "[cs2-prestart] AVISO: falha ao atualizar os mods; seguindo com a versão instalada."
    fi
  fi
fi

if [[ "${CS2_DISABLE_MODS:-0}" == 1 ]]; then
  sed -i '/csgo\/addons\/metamod/d' "$GAMEINFO"
  echo "[cs2-prestart] CS2_DISABLE_MODS=1: Metamod/CounterStrikeSharp desativados."
  exit 0
fi

if ! grep -q 'csgo/addons/metamod' "$GAMEINFO"; then
  # Insere "Game csgo/addons/metamod" logo abaixo de "Game_LowViolence csgo_lv" (mesma regra do LinuxGSM).
  # awk POSIX (funciona no mawk padrão do Ubuntu/Debian); "cat >" preserva dono e permissões do arquivo.
  patched="$(mktemp)"
  awk '{ print } /^[ \t]*Game_LowViolence[ \t]+csgo_lv/ && !done { print "\t\t\tGame\tcsgo/addons/metamod"; done = 1 }' \
    "$GAMEINFO" >"$patched"
  cat "$patched" >"$GAMEINFO"
  rm -f "$patched"

  if ! grep -q 'csgo/addons/metamod' "$GAMEINFO"; then
    echo "[cs2-prestart] ERRO: não achei 'Game_LowViolence csgo_lv' em $GAMEINFO para registrar o Metamod." >&2
    exit 1
  fi

  echo "[cs2-prestart] Metamod registrado no gameinfo.gi."
fi
