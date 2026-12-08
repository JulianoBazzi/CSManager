"""Funções compartilhadas pelas ferramentas do servidor CS2 (cs2-agent, cs2-idle-check, cs2-rcon).

Só biblioteca padrão: roda no python3 que já vem nas AMIs Ubuntu/Debian.
"""

import os
import socket
import struct
from pathlib import Path

ENV_FILE = Path('/etc/cs2/cs2.env')
A2S_INFO = b'\xff\xff\xff\xffTSource Engine Query\x00'

SERVERDATA_AUTH = 3
SERVERDATA_AUTH_RESPONSE = 2
SERVERDATA_EXECCOMMAND = 2
RCON_MAX_PACKET = 8 * 1024  # o protocolo limita o pacote a ~4 KiB; acima disso a resposta não é RCON


def load_env():
    """Variáveis CS2_* do ambiente (systemd) com fallback para /etc/cs2/cs2.env em execução manual."""
    env = {}
    try:
        for line in ENV_FILE.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                key, value = line.split('=', 1)
                env[key.strip()] = value.strip().strip('"')
    except OSError:
        pass
    env.update({k: v for k, v in os.environ.items() if k.startswith('CS2_')})
    return env


# --- A2S_INFO (query da Steam, UDP) -----------------------------------------------------------------


def _read_string(data, pos):
    end = data.index(b'\x00', pos)
    return data[pos:end].decode('utf-8', 'replace'), end + 1


def parse_info(data):
    """Extrai nome, mapa e jogadores da resposta A2S_INFO; None se o pacote não for válido."""
    if len(data) < 6 or data[:4] != b'\xff\xff\xff\xff' or data[4:5] != b'I':
        return None
    try:
        pos = 6  # header (4) + tipo (1) + protocolo (1)
        name, pos = _read_string(data, pos)
        map_name, pos = _read_string(data, pos)
        _folder, pos = _read_string(data, pos)
        _game, pos = _read_string(data, pos)
        pos += 2  # app id (short)
        players, max_players, bots = data[pos], data[pos + 1], data[pos + 2]
    except (ValueError, IndexError):
        return None
    return {'name': name, 'map': map_name, 'players': players, 'max_players': max_players, 'bots': bots}


def query_info(host, port, timeout=3.0):
    """Consulta o servidor via A2S_INFO. Retorna o dict de parse_info ou None se não respondeu."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.settimeout(timeout)
        try:
            sock.sendto(A2S_INFO, (host, port))
            data, _ = sock.recvfrom(4096)
            if data[4:5] == b'A':  # o servidor pediu challenge: reenviar com ele
                sock.sendto(A2S_INFO + data[5:9], (host, port))
                data, _ = sock.recvfrom(4096)
        except OSError:
            return None
    return parse_info(data)


# --- RCON (Source RCON, TCP) -------------------------------------------------------------------------


class RconAuthError(Exception):
    pass


def _send_packet(sock, request_id, packet_type, body):
    payload = struct.pack('<ii', request_id, packet_type) + body.encode('utf-8') + b'\x00\x00'
    sock.sendall(struct.pack('<i', len(payload)) + payload)


def _recv_exact(sock, size):
    data = b''
    while len(data) < size:
        chunk = sock.recv(size - len(data))
        if not chunk:
            raise ConnectionError('conexão RCON fechada pelo servidor')
        data += chunk
    return data


def _recv_packet(sock):
    (size,) = struct.unpack('<i', _recv_exact(sock, 4))
    if not 10 <= size <= RCON_MAX_PACKET:
        raise ConnectionError(f'pacote RCON com tamanho inválido ({size})')
    data = _recv_exact(sock, size)
    request_id, packet_type = struct.unpack('<ii', data[:8])
    return request_id, packet_type, data[8:-2].decode('utf-8', 'replace')


def rcon_command(port, password, command, host='127.0.0.1', first_timeout=1.5, quiet_timeout=0.3):
    """Executa um comando via RCON e devolve a saída. Lança RconAuthError (senha) ou OSError (conexão).

    Espera até first_timeout pelo primeiro pacote da resposta e, depois dele, só quiet_timeout de silêncio:
    um comando comum responde em ~0,3 s em vez de sempre gastar a espera inteira.
    """
    with socket.create_connection((host, port), timeout=5) as sock:
        _send_packet(sock, 1, SERVERDATA_AUTH, password)
        while True:
            request_id, packet_type, _ = _recv_packet(sock)
            if packet_type == SERVERDATA_AUTH_RESPONSE:
                if request_id == -1:
                    raise RconAuthError('senha do RCON recusada')
                break

        _send_packet(sock, 2, SERVERDATA_EXECCOMMAND, command)

        # A resposta pode vir em vários pacotes: lê até o servidor ficar em silêncio.
        output = []
        sock.settimeout(first_timeout)
        try:
            while True:
                _, _, body = _recv_packet(sock)
                output.append(body)
                sock.settimeout(quiet_timeout)
        except (socket.timeout, ConnectionError):
            pass

    return ''.join(output).rstrip()
