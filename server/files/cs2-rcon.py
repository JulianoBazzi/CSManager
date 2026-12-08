#!/usr/bin/env python3
"""Cliente RCON (Source RCON/TCP) para mandar comandos ao CS2 local, sem precisar de painel.

A senha e a porta vêm de /etc/cs2/cs2.env (por isso rodar com sudo).

Exemplos:
  sudo cs2-rcon status
  sudo cs2-rcon "meta list"
  sudo cs2-rcon "css_plugins list"
  sudo cs2-rcon csm_bot ct 2
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))

from cs2common import ENV_FILE, RconAuthError, load_env, rcon_command  # noqa: E402


def main():
    if len(sys.argv) < 2:
        print(__doc__.strip())
        return 1

    if not os.access(ENV_FILE, os.R_OK) and ENV_FILE.exists():
        sys.exit(f'Sem permissão para ler {ENV_FILE}: rode com sudo.')

    env = load_env()
    password = env.get('CS2_RCON_PASSWORD')
    if not password:
        sys.exit('CS2_RCON_PASSWORD não definido em /etc/cs2/cs2.env.')

    port = int(env.get('CS2_PORT') or 27015)

    try:
        print(rcon_command(port, password, ' '.join(sys.argv[1:])))
    except RconAuthError:
        sys.exit('RCON: senha recusada.')
    except OSError as error:
        sys.exit(f'RCON: falha ao falar com 127.0.0.1:{port} ({error}). O CS2 está rodando? (systemctl status cs2)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
