#!/usr/bin/env python3
"""Agente HTTP do servidor CS2, usado pelo painel do CSManager (página /server).

Expõe status, console (journal do cs2.service), comandos via RCON e start/stop do serviço.
Toda requisição precisa ser assinada com CS2_AGENT_SECRET (o mesmo valor configurado na Vercel):

  X-CSM-Timestamp: <unix em segundos>
  X-CSM-Nonce:     <aleatório, único por requisição>
  X-CSM-Signature: hex(HMAC-SHA256(secret, "<timestamp>\\n<nonce>\\n<MÉTODO>\\n<path com query>\\n<sha256 hex do body>"))

Não há TLS (o IP muda toda semana); a assinatura garante que só quem tem o segredo manda comandos,
o segredo nunca trafega e uma requisição capturada não pode ser reenviada.

Endpoints:
  GET  /status                 serviço, jogo (A2S), setup, sistema e histórico de CPU/memória/rede
  GET  /setup                  progresso do setup.sh (etapa, download do CS2 e fim do log)
  GET  /logs?after=<cursor>    linhas novas do console (journalctl -u cs2)
  GET  /cvars                  cvars/comandos do servidor (cvarlist via RCON, com cache)
  POST /command {"command"}    executa um comando via RCON
  POST /service {"action"}     start | stop | restart | kill
"""

import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))

from cs2common import RconAuthError, load_env, query_info, rcon_command  # noqa: E402

AGENT_VERSION = '4'
SERVICE = 'cs2.service'
SETUP_STATUS_FILE = '/var/lib/cs2-setup/status.json'  # gravado pelo setup.sh (write_status)
SETUP_LOG_FILE = '/var/log/cs2-setup.log'
SETUP_TAIL_BYTES = 256 * 1024
SETUP_LOG_LINES = 200
MAX_BODY = 16 * 1024
MAX_SKEW_SECONDS = 60
MAX_COMMAND_LENGTH = 512
SAMPLE_INTERVAL = 5
HISTORY_SIZE = 180  # 15 min com uma amostra a cada 5 s
LOG_LIMIT = 500
CVARS_TTL = 600
MAX_CVARS = 6000
MAX_CONNECTIONS = 32  # a porta fica aberta à internet: conexões além disso são recusadas na hora
REDACTED = '••••••'
LOGON_TOKEN_RE = re.compile(r"(logon token ')[^']*(')")

ANSI_RE = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
CURSOR_RE = re.compile(r'^[A-Za-z0-9=;_\-]{1,512}$')
NONCE_RE = re.compile(r'^[A-Za-z0-9_\-]{16,64}$')
TIMESTAMP_RE = re.compile(r'^[0-9]{1,12}$')  # str.isdigit() aceitaria dígitos não ASCII, que o int() recusa
SIGNATURE_RE = re.compile(r'^[0-9a-f]{64}$')
# SteamCMD: "Update state (0x61) downloading, progress: 12.34 (7654321 / 62000000000)".
STEAM_PROGRESS_RE = re.compile(r'Update state \(0x[0-9a-fA-F]+\) ([a-z][a-z ]*?), progress: ([0-9.]+) \((\d+) / (\d+)\)')
# Linha do cvarlist: "nome : valor : flags : descrição" ("cmd" no valor = comando, não cvar).
CVAR_LINE_RE = re.compile(r'^\s*([A-Za-z_][A-Za-z0-9_.+\-]*)\s*:\s*(.*?)\s*:\s*(.*?)\s*:\s*(.*?)\s*$')

# Comandos executados com sudo; precisam bater exatamente com /etc/sudoers.d/cs2-agent (setup.sh).
SERVICE_COMMANDS = {
    'start': [['systemctl', '--no-block', 'start', SERVICE]],
    'restart': [['systemctl', '--no-block', 'restart', SERVICE]],
    'stop': [['systemctl', '--no-block', 'stop', SERVICE]],
    # Forçar: pede o stop (senão o Restart=on-failure religa) e mata o processo na hora.
    'kill': [['systemctl', '--no-block', 'stop', SERVICE], ['systemctl', 'kill', '--signal=SIGKILL', SERVICE]],
}


def log(message):
    print(f'[cs2-agent] {message}', file=sys.stderr, flush=True)


def read_uptime():
    with open('/proc/uptime') as file:
        return float(file.read().split()[0])


# --- Setup (server/setup.sh) ---------------------------------------------------------------------------


def pid_alive(pid):
    if not isinstance(pid, int) or pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True  # existe, mas é de outro usuário (o setup roda como root)
    return True


def read_setup_status():
    """Etapa atual do setup.sh ou None se ele nunca rodou nesta máquina."""
    try:
        with open(SETUP_STATUS_FILE) as file:
            status = json.load(file)
    except (OSError, ValueError):
        return None
    if not isinstance(status, dict):
        return None

    pid = status.pop('pid', None)
    if status.get('state') == 'running':
        boot_time = time.time() - read_uptime()
        if not pid_alive(pid) or (status.get('updated_at') or 0) < boot_time:
            # O processo morreu sem registrar o fim (kill, reboot no meio do setup...).
            status['state'] = 'failed'
            status['interrupted'] = True
    return status


def setup_running():
    status = read_setup_status()
    return bool(status) and status.get('state') == 'running'


def clean_log_line(line):
    # O SteamCMD reescreve a linha com \r: fica o último trecho não vazio, sem cores.
    parts = [part for part in line.split('\r') if part.strip()]
    return ANSI_RE.sub('', parts[-1]).rstrip() if parts else ''


def read_setup_log():
    """Últimas linhas do log do setup e o progresso do SteamCMD na etapa atual."""
    try:
        with open(SETUP_LOG_FILE, 'rb') as file:
            file.seek(0, os.SEEK_END)
            size = file.tell()
            file.seek(max(size - SETUP_TAIL_BYTES, 0))
            data = file.read()
    except OSError:
        return [], None

    lines = data.decode('utf-8', 'replace').split('\n')
    if size > SETUP_TAIL_BYTES:
        lines = lines[1:]  # a primeira linha veio cortada pelo seek

    output, download = [], None
    for raw in lines:
        line = clean_log_line(raw)
        match = STEAM_PROGRESS_RE.search(line)
        if match:
            # O progresso vira a barra do painel em vez de centenas de linhas repetidas.
            label, percent, done, total = match.groups()
            download = {'label': label, 'percent': float(percent), 'done_bytes': int(done), 'total_bytes': int(total)}
            continue
        if ' ==> ' in line:
            download = None  # nova etapa: o progresso anterior não vale mais
        if line:
            output.append(line)
    return output[-SETUP_LOG_LINES:], download


# --- Autenticação ------------------------------------------------------------------------------------


class Authenticator:
    def __init__(self, secret):
        self._secret = secret.encode()
        self._seen = {}
        self._lock = threading.Lock()

    def verify(self, method, path, body, headers):
        timestamp = headers.get('X-CSM-Timestamp', '')
        nonce = headers.get('X-CSM-Nonce', '')
        signature = headers.get('X-CSM-Signature', '')

        if not TIMESTAMP_RE.match(timestamp) or not NONCE_RE.match(nonce) or not SIGNATURE_RE.match(signature):
            return False

        now = time.time()
        if abs(now - int(timestamp)) > MAX_SKEW_SECONDS:
            return False

        message = f'{timestamp}\n{nonce}\n{method}\n{path}\n{hashlib.sha256(body).hexdigest()}'.encode()
        expected = hmac.new(self._secret, message, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, signature):
            return False

        with self._lock:
            for seen_nonce, seen_at in list(self._seen.items()):
                if now - seen_at > 2 * MAX_SKEW_SECONDS:
                    del self._seen[seen_nonce]
            if nonce in self._seen:
                return False
            self._seen[nonce] = now
        return True


# --- Métricas do sistema ------------------------------------------------------------------------------


class Metrics:
    def __init__(self):
        self._lock = threading.Lock()
        self._history = deque(maxlen=HISTORY_SIZE)
        self._latest = {}
        self._prev_cpu = None
        self._prev_net = None

    @staticmethod
    def _read_cpu():
        with open('/proc/stat') as file:
            values = [int(value) for value in file.readline().split()[1:]]
        idle = values[3] + (values[4] if len(values) > 4 else 0)  # idle + iowait
        return sum(values), idle

    @staticmethod
    def _read_memory():
        info = {}
        with open('/proc/meminfo') as file:
            for line in file:
                key, value = line.split(':', 1)
                info[key] = int(value.split()[0]) * 1024
        total = info.get('MemTotal', 0)
        return total - info.get('MemAvailable', 0), total

    @staticmethod
    def _read_network():
        rx = tx = 0
        with open('/proc/net/dev') as file:
            for line in file.readlines()[2:]:
                interface, data = line.split(':', 1)
                if interface.strip() == 'lo':
                    continue
                fields = data.split()
                rx += int(fields[0])
                tx += int(fields[8])
        return rx, tx

    def sample(self):
        now = time.time()
        cpu_total, cpu_idle = self._read_cpu()
        mem_used, mem_total = self._read_memory()
        rx, tx = self._read_network()
        disk = shutil.disk_usage('/')

        prev_cpu, prev_net = self._prev_cpu, self._prev_net
        self._prev_cpu, self._prev_net = (cpu_total, cpu_idle), (now, rx, tx)

        if prev_cpu is None or prev_net is None:
            return  # a primeira leitura só serve de base para as taxas

        d_total = cpu_total - prev_cpu[0]
        cpu = round(100 * (1 - (cpu_idle - prev_cpu[1]) / d_total), 1) if d_total > 0 else 0.0
        elapsed = max(now - prev_net[0], 0.001)
        rx_rate = round(max(rx - prev_net[1], 0) / elapsed)
        tx_rate = round(max(tx - prev_net[2], 0) / elapsed)

        with self._lock:
            self._latest = {
                'cpu_percent': cpu,
                'mem_used': mem_used,
                'mem_total': mem_total,
                'disk_used': disk.used,
                'disk_total': disk.total,
                'net_rx_total': rx,
                'net_tx_total': tx,
                'net_rx_rate': rx_rate,
                'net_tx_rate': tx_rate,
            }
            self._history.append(
                {'t': int(now), 'cpu': cpu, 'mem_used': mem_used, 'rx_rate': rx_rate, 'tx_rate': tx_rate}
            )

    def run(self):
        while True:
            try:
                self.sample()
            except Exception as error:  # noqa: BLE001 (o coletor não pode morrer)
                log(f'erro ao coletar métricas: {error}')
            time.sleep(SAMPLE_INTERVAL)

    def snapshot(self):
        with self._lock:
            return dict(self._latest), list(self._history)


# --- Contexto e handlers -------------------------------------------------------------------------------


def server_config(env):
    """Configuração do cs2.env para o painel: nome, slots e mapa (valem com o CS2 parado) e a senha de entrada.

    A senha de entrada é a única senha que sai do agente: o painel monta com ela o "connect …; password …"
    que o admin repassa aos jogadores. Nos logs e no console ela continua mascarada.
    """

    def digits(key):
        value = env.get(key, '')
        return value if value.isascii() and value.isdigit() else ''

    workshop_map = digits('CS2_WORKSHOP_MAP')
    return {
        'name': env.get('CS2_HOSTNAME', ''),
        'max_players': int(digits('CS2_MAXPLAYERS') or 0),
        # Com mapa da Workshop, o CS2_START_MAP não é usado (ver cs2-start.sh).
        'start_map': '' if workshop_map else env.get('CS2_START_MAP', ''),
        'workshop_map': workshop_map,
        'workshop_collection': digits('CS2_WORKSHOP_COLLECTION'),
        'password': env.get('CS2_SERVER_PASSWORD', ''),
    }


def read_machine():
    """Tipo e região da EC2 (IMDSv2), para a estimativa de custo do painel. Fora da AWS, tudo vazio."""
    base = 'http://169.254.169.254/latest'
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # o IMDS nunca passa por proxy

    def fetch(path, method='GET', headers=None):
        request = urllib.request.Request(f'{base}/{path}', method=method, headers=headers or {})
        with opener.open(request, timeout=2) as response:
            return response.read(256).decode('ascii', 'replace').strip()

    machine = {'instance_type': '', 'region': ''}
    try:
        token = {'X-aws-ec2-metadata-token': fetch('api/token', 'PUT', {'X-aws-ec2-metadata-token-ttl-seconds': '60'})}
        for key, path in (('instance_type', 'meta-data/instance-type'), ('region', 'meta-data/placement/region')):
            value = fetch(path, headers=token)
            if re.fullmatch(r'[a-z0-9.-]{1,32}', value):
                machine[key] = value
    except (OSError, ValueError):
        pass
    return machine


class Context:
    def __init__(self, env):
        self.game_port = int(env.get('CS2_PORT') or 27015)
        self.config = server_config(env)
        self.machine = read_machine()
        self.rcon_password = env.get('CS2_RCON_PASSWORD', '')
        self.metrics = Metrics()
        # Valores que nunca saem pelo painel, mesmo que apareçam no console (ex.: linha de comando do CS2).
        secret_keys = ('CS2_GSLT', 'CS2_RCON_PASSWORD', 'CS2_AGENT_SECRET', 'CS2_STEAM_API_KEY', 'CS2_SERVER_PASSWORD')
        # Mínimo de 4 caracteres: mascarar um valor mais curto esconderia pedaços de linhas comuns do console.
        self.secrets = [value for value in (env.get(key, '') for key in secret_keys) if len(value) >= 4]
        self._cvars = []
        self._cvars_at = 0.0
        self._cvars_lock = threading.Lock()

    def redact(self, line):
        for secret in self.secrets:
            line = line.replace(secret, REDACTED)
        # O CS2 anuncia o login na Steam com o começo do GSLT: "logon token 'ABCD1234xxxx…'".
        return LOGON_TOKEN_RE.sub(r'\g<1>' + REDACTED + r'\g<2>', line)

    def rcon(self, command, **timeouts):
        return rcon_command(self.game_port, self.rcon_password, command, **timeouts)

    def cvars(self):
        with self._cvars_lock:
            if self._cvars and time.time() - self._cvars_at < CVARS_TTL:
                return self._cvars
            items = parse_cvarlist(self.rcon('cvarlist', first_timeout=5.0, quiet_timeout=1.0))
            for item in items:
                # O valor aparece no autocomplete do painel: senhas nunca saem, nem as trocadas pelo console.
                if item['value'] is not None:
                    item['value'] = REDACTED if 'password' in item['name'].lower() else self.redact(item['value'])
            if items:
                self._cvars, self._cvars_at = items, time.time()
            return items


def parse_cvarlist(output):
    items = {}
    for line in output.splitlines():
        match = CVAR_LINE_RE.match(line)
        if not match:
            continue
        name, value, flags, description = match.groups()
        if name.lower() in ('name', 'cvar') or name in items:
            continue
        is_command = value == 'cmd'
        items[name] = {
            'name': name,
            'value': None if is_command else value,
            'flags': flags,
            'description': description,
            'kind': 'command' if is_command else 'cvar',
        }
        if len(items) >= MAX_CVARS:
            break
    return sorted(items.values(), key=lambda item: item['name'])


def service_status():
    result = subprocess.run(
        ['systemctl', 'show', SERVICE, '-p', 'ActiveState', '-p', 'SubState', '-p', 'ExecMainStartTimestampMonotonic'],
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )
    props = dict(line.split('=', 1) for line in result.stdout.splitlines() if '=' in line)
    state = props.get('ActiveState', 'unknown')
    started = int(props.get('ExecMainStartTimestampMonotonic') or 0)
    uptime = max(int(read_uptime() - started / 1_000_000), 0) if state == 'active' and started > 0 else None
    return {'state': state, 'sub_state': props.get('SubState', ''), 'uptime_seconds': uptime}


def handle_status(ctx, _query, _data):
    system, history = ctx.metrics.snapshot()
    system['uptime_seconds'] = int(read_uptime())
    return 200, {
        'agent_version': AGENT_VERSION,
        'game_port': ctx.game_port,
        'config': ctx.config,
        'machine': ctx.machine,
        'service': service_status(),
        'game': query_info('127.0.0.1', ctx.game_port, timeout=1.0),
        'setup': read_setup_status(),
        'system': system,
        'history': history,
    }


def handle_setup(ctx, _query, _data):
    lines, download = read_setup_log()
    status = read_setup_status()
    if not status or status.get('state') != 'running':
        download = None
    return 200, {'setup': status, 'download': download, 'lines': [ctx.redact(line) for line in lines]}


SETUP_BUSY = (409, {'error': 'Instalação em andamento: espere o setup terminar.'})


def handle_logs(ctx, query, _data):
    after = query.get('after', '')
    if after and not CURSOR_RE.match(after):
        return 400, {'error': 'cursor inválido'}

    command = ['journalctl', '-u', SERVICE, '-o', 'cat', '--no-pager', '--show-cursor', '-n', str(LOG_LIMIT)]

    def run(extra):
        return subprocess.run(command + extra, capture_output=True, text=True, errors='replace', timeout=10, check=False)

    result = run([f'--after-cursor={after}'] if after else [])
    if after and result.returncode != 0:
        # Cursor que o journal não reconhece mais (rotação): recomeça do fim em vez de travar o console.
        result, after = run([]), ''
    lines = result.stdout.splitlines()
    cursor = after
    if lines and lines[-1].startswith('-- cursor: '):
        cursor = lines.pop()[len('-- cursor: ') :]
    lines = [ctx.redact(ANSI_RE.sub('', line)) for line in lines if line != '-- No entries --']
    return 200, {'lines': lines, 'cursor': cursor}


def handle_cvars(ctx, _query, _data):
    try:
        return 200, {'cvars': ctx.cvars()}
    except (RconAuthError, OSError) as error:
        return 503, {'error': f'não foi possível ler a lista de comandos via RCON ({error})'}


def handle_command(ctx, _query, data):
    command = data.get('command')
    if not isinstance(command, str) or not command.strip():
        return 400, {'error': 'informe o comando'}
    command = command.strip()
    if len(command) > MAX_COMMAND_LENGTH or '\n' in command or '\r' in command:
        return 400, {'error': f'comando inválido (uma linha, até {MAX_COMMAND_LENGTH} caracteres)'}
    if setup_running():
        return SETUP_BUSY

    try:
        output = ctx.rcon(command)
    except RconAuthError:
        return 502, {'error': 'senha do RCON recusada pelo CS2'}
    except OSError:
        return 503, {'error': 'o CS2 não está aceitando comandos agora (iniciando ou parado?)'}

    log(f'comando executado: {command}')
    return 200, {'output': ctx.redact(output)}


def handle_service(_ctx, _query, data):
    action = data.get('action')
    commands = SERVICE_COMMANDS.get(action) if isinstance(action, str) else None
    if not commands:
        return 400, {'error': f'ação inválida; use: {", ".join(SERVICE_COMMANDS)}'}
    if setup_running():
        return SETUP_BUSY

    prefix = [] if os.geteuid() == 0 else ['sudo', '-n']
    for command in commands:
        result = subprocess.run(prefix + command, capture_output=True, text=True, timeout=15, check=False)
        if result.returncode != 0:
            return 500, {'error': (result.stderr or result.stdout).strip() or f'falha ao executar {action}'}

    log(f'ação no serviço: {action}')
    return 200, {'ok': True}


ROUTES = {
    ('GET', '/status'): handle_status,
    ('GET', '/setup'): handle_setup,
    ('GET', '/logs'): handle_logs,
    ('GET', '/cvars'): handle_cvars,
    ('POST', '/command'): handle_command,
    ('POST', '/service'): handle_service,
}


class AgentHandler(BaseHTTPRequestHandler):
    server_version = f'cs2-agent/{AGENT_VERSION}'
    sys_version = ''
    timeout = 15  # segundos para ler a requisição (evita conexões penduradas)

    def do_GET(self):  # noqa: N802 (nome exigido pelo http.server)
        self._dispatch('GET')

    def do_POST(self):  # noqa: N802
        self._dispatch('POST')

    def log_request(self, code='-', size='-'):
        if not str(code).startswith('2'):
            super().log_request(code, size)

    def log_message(self, format, *args):  # noqa: A002 (assinatura do http.server)
        log(f'{self.address_string()} {format % args}')

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def _dispatch(self, method):
        try:
            length = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            return self._send_json(400, {'error': 'Content-Length inválido'})
        if length < 0 or length > MAX_BODY:
            return self._send_json(413, {'error': 'requisição grande demais'})

        body = self.rfile.read(length) if length else b''

        if not self.server.authenticator.verify(method, self.path, body, self.headers):
            return self._send_json(401, {'error': 'assinatura inválida ou expirada'})

        parts = urlsplit(self.path)
        handler = ROUTES.get((method, parts.path))
        if handler is None:
            return self._send_json(404, {'error': 'rota não encontrada'})

        try:
            data = json.loads(body) if body else {}
            if not isinstance(data, dict):
                raise ValueError
        except ValueError:
            return self._send_json(400, {'error': 'JSON inválido'})

        query = {key: values[-1] for key, values in parse_qs(parts.query).items()}

        try:
            status, payload = handler(self.server.context, query, data)
        except Exception:  # noqa: BLE001 (responder 500 em vez de derrubar a conexão)
            traceback.print_exc()  # o detalhe fica só no journal do agente
            status, payload = 500, {'error': 'erro interno do agente (veja: journalctl -u cs2-agent)'}
        return self._send_json(status, payload)


class AgentServer(ThreadingHTTPServer):
    """Limita as conexões simultâneas: cada uma ocupa uma thread por até 15 s mesmo sem assinatura válida."""

    daemon_threads = True

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._slots = threading.BoundedSemaphore(MAX_CONNECTIONS)

    def process_request(self, request, client_address):
        if not self._slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._slots.release()


def main():
    env = load_env()
    secret = env.get('CS2_AGENT_SECRET', '')
    if len(secret) < 16:
        log('CS2_AGENT_SECRET ausente ou curto demais (mínimo 16 caracteres) em /etc/cs2/cs2.env.')
        return 1

    port = int(env.get('CS2_AGENT_PORT') or 27080)
    context = Context(env)
    context.metrics.sample()
    threading.Thread(target=context.metrics.run, daemon=True).start()

    server = AgentServer(('0.0.0.0', port), AgentHandler)
    server.context = context
    server.authenticator = Authenticator(secret)
    log(f'ouvindo em 0.0.0.0:{port} (versão {AGENT_VERSION})')
    server.serve_forever()
    return 0


if __name__ == '__main__':
    sys.exit(main())
