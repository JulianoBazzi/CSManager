#!/usr/bin/env python3
"""Desliga a máquina quando o servidor de CS2 fica sem jogadores humanos por CS2_IDLE_MINUTES.

Roda a cada minuto pelo cs2-idle.timer. Consulta o servidor via A2S_INFO (protocolo de query da Steam)
e guarda em /run/cs2-idle/last_active o último momento em que havia alguém jogando. Servidor sem resposta
conta como ocioso, para a máquina não ficar ligada (e cobrando) se o CS2 cair de vez.

Com "Shutdown behavior = Stop" na EC2 (o padrão da stack), o poweroff só para a instância: ela fica
pronta para o próximo Start e, parada, cobra só o disco. Excluir (Terminate) é manual.

Uso manual:
  cs2-idle-check --dry-run                 # mostra jogadores/bots e sai (0 = respondeu, 2 = sem resposta)
  cs2-idle-check --dry-run --host 1.2.3.4  # consulta outro servidor
"""

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))

from cs2common import load_env, query_info  # noqa: E402

STATE_FILE = Path('/run/cs2-idle/last_active')


def main():
    env = load_env()
    parser = argparse.ArgumentParser(description='Desliga a máquina quando o CS2 fica ocioso.')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=int(env.get('CS2_PORT') or 27015))
    parser.add_argument('--minutes', type=int, default=int(env.get('CS2_IDLE_MINUTES') or 60))
    parser.add_argument('--dry-run', action='store_true', help='só mostra o estado, não desliga')
    args = parser.parse_args()

    info = query_info(args.host, args.port)

    if info is None:
        humans, status = 0, 'servidor sem resposta'
    else:
        humans = max(info['players'] - info['bots'], 0)
        status = f'{humans} humano(s), {info["bots"]} bot(s)'

    if args.dry_run:
        print(f'[cs2-idle] {args.host}:{args.port}: {status}')
        return 0 if info is not None else 2

    if args.minutes <= 0:
        return 0

    now = time.time()
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)

    if humans > 0 or not STATE_FILE.exists():
        STATE_FILE.write_text(str(now))
        print(f'[cs2-idle] {status}.')
        return 0

    try:
        last_active = float(STATE_FILE.read_text().strip())
    except ValueError:
        last_active = now
        STATE_FILE.write_text(str(now))

    idle_minutes = (now - last_active) / 60

    if idle_minutes < args.minutes:
        print(f'[cs2-idle] {status}; ocioso há {idle_minutes:.0f} de {args.minutes} min.')
        return 0

    message = f'CS2 sem jogadores há {idle_minutes:.0f} min: desligando a máquina.'
    print(f'[cs2-idle] {message}')
    subprocess.run(['wall', message], check=False)
    subprocess.run(['systemctl', 'poweroff'], check=False)
    return 0


if __name__ == '__main__':
    sys.exit(main())
