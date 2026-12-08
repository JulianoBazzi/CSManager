'use client';

import {
  Box,
  Button,
  chakra,
  Flex,
  Icon,
  IconButton,
  Image,
  Input,
  Kbd,
  Spinner,
  Switch,
  Text,
} from '@chakra-ui/react';
import { useInterval, useLocalStorage, usePageVisibility } from '@julianobazzi/nextjs-utils';
import { type KeyboardEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiCrosshair2Line,
  RiDeleteBinLine,
  RiEraserLine,
  RiFileCopyLine,
  RiInformationLine,
  RiMap2Line,
  RiPauseLine,
  RiPlayLine,
  RiRobot2Line,
  RiSearchLine,
  RiSwordLine,
} from 'react-icons/ri';

import { ServerMapsModal, type ServerMapsModalHandle } from '~/app/server/components/maps-modal';
import { useStickToBottom } from '~/app/server/components/use-stick-to-bottom';
import { cs2Commands } from '~/assets/cs2Commands';
import { cs2OfficialMaps, getOfficialMapCover } from '~/assets/cs2Maps';
import { Alert, type AlertHandle } from '~/components/Alert';
import Card from '~/components/Card';
import { useFeedback } from '~/contexts/FeedbackContext';
import { getServerLogs, sendServerCommand, useServerCvars, useServerMaps } from '~/services/hooks/useServer';
import {
  type ConsoleLineKind,
  classifyLogLine,
  filterServerCommands,
  getCommandRisk,
  isPasswordCommand,
  mergeServerCommands,
  SERVER_PANEL_STATES,
  type ServerPanelState,
} from '~/utils/cs2Server';
import {
  filterOfficialMaps,
  filterWorkshopItems,
  getMapArgument,
  type IWorkshopIds,
  resolveMapCommand,
} from '~/utils/workshopCover';

const MAX_LINES = 1500;
const MAX_HISTORY = 50;
const LOGS_REFRESH_MS = 2_000;

const MAX_MAP_SUGGESTIONS = 100;

const QUICK_COMMANDS = [
  { label: 'Iniciar MIX', command: 'csm_start_mix', icon: RiSwordLine },
  { label: 'Iniciar X1', command: 'csm_start_x1', icon: RiCrosshair2Line },
  { label: 'Adicionar Bot CT', command: 'csm_bot ct', icon: RiRobot2Line },
  { label: 'Adicionar Bot TR', command: 'csm_bot tr', icon: RiRobot2Line },
  { label: 'Remover bots', command: 'csm_bot_kick', icon: RiDeleteBinLine },
  { label: 'Status', command: 'status', icon: RiInformationLine },
];

export const CONSOLE_LINE_COLORS: Record<ConsoleLineKind, string> = {
  log: 'gray.300',
  chat: 'yellow.200',
  input: 'blue.300',
  output: 'gray.100',
  error: 'red.300',
  system: 'gray.500',
  step: 'cyan.300',
};

interface IConsoleLine {
  id: number;
  text: string;
  kind: ConsoleLineKind;
}

// Memoizada: a cada lote de linhas novas só as novas renderizam (o console guarda até 1.500).
const ConsoleLineRow = memo(function ConsoleLineRow({ text, kind }: Omit<IConsoleLine, 'id'>) {
  return (
    <Text color={CONSOLE_LINE_COLORS[kind]} fontStyle={kind === 'system' ? 'italic' : undefined}>
      {text || ' '}
    </Text>
  );
});

/** Esconde o valor de comandos de senha no eco do console. */
function maskPasswords(command: string): string {
  return command.replace(/((?:rcon_password|sv_password)\s+)\S+/gi, '$1••••••');
}

/** Divide o nome em [antes, trecho digitado, depois] para sublinhar o que casou com a busca. */
function splitMatch(name: string, term: string): [string, string, string] {
  const index = name.toLowerCase().indexOf(term.trim().toLowerCase());

  if (index < 0 || !term.trim()) {
    return [name, '', ''];
  }

  const end = index + term.trim().length;
  return [name.slice(0, index), name.slice(index, end), name.slice(end)];
}

/** Linha do autocomplete: um comando/cvar ou, depois de um comando de mapa, um mapa da Workshop. */
interface ISuggestion {
  key: string;
  label: string;
  description: string;
  hint?: string;
  /** Miniatura do mapa. */
  image?: string;
  mono: boolean;
  /** Texto que vai para o campo ao completar. */
  value: string;
  /** Mantém a lista aberta depois de completar (o próximo passo é escolher o mapa). */
  keepOpen: boolean;
}

interface IServerConsoleProps {
  host: string;
  state: ServerPanelState;
  workshop: IWorkshopIds;
}

export function ServerConsole({ host, state, workshop }: IServerConsoleProps) {
  const visible = usePageVisibility();
  const { successFeedbackToast, errorFeedbackToast } = useFeedback();
  const [autocomplete, setAutocomplete] = useLocalStorage('csm.server.autocomplete', true);
  const [history, setHistory] = useLocalStorage<string[]>('csm.server.history', []);

  const [lines, setLines] = useState<IConsoleLine[]>([]);
  const [paused, setPaused] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [input, setInput] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [sending, setSending] = useState(false);
  const [pendingCommand, setPendingCommand] = useState<{ command: string; risk: string; note?: string } | null>(null);

  const alertRef = useRef<AlertHandle>(null);
  const mapsModalRef = useRef<ServerMapsModalHandle>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const hostRef = useRef(host);
  const cursorRef = useRef<string | undefined>(undefined);
  const lineIdRef = useRef(0);
  const fetchingRef = useRef(false);
  const lastErrorRef = useRef<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const stateInfo = SERVER_PANEL_STATES[state];
  const { data: cvars } = useServerCvars(host, state === 'online');
  const commands = useMemo(() => mergeServerCommands(cs2Commands, cvars), [cvars]);
  const { data: maps, isLoading: mapsLoading, error: mapsError } = useServerMaps(workshop);
  // "csm_map pool": o que vem depois do comando busca nos mapas e completa com o nome (Valve) ou o ID (Workshop).
  const mapArgument = useMemo(() => getMapArgument(input), [input]);
  const suggestions = useMemo<ISuggestion[]>(() => {
    if (!autocomplete) {
      return [];
    }

    if (mapArgument) {
      const { command, term: mapTerm } = mapArgument;
      const official = mapArgument.official ? filterOfficialMaps(cs2OfficialMaps, mapTerm) : [];
      const fromWorkshop = mapArgument.workshop ? filterWorkshopItems(maps ?? [], mapTerm, MAX_MAP_SUGGESTIONS) : [];

      return [
        ...official.map(map => ({
          key: map.name,
          label: map.name,
          description: `${map.title} • Valve`,
          image: getOfficialMapCover(map),
          mono: true,
          value: `${command} ${map.name}`,
          keepOpen: false,
        })),
        ...fromWorkshop.map(map => ({
          key: map.id,
          label: map.title,
          description: `Workshop • ID ${map.id}`,
          image: map.image,
          mono: false,
          value: `${command} ${map.id}`,
          keepOpen: false,
        })),
      ];
    }

    return filterServerCommands(commands, input).map(command => ({
      key: command.name,
      label: command.name,
      description: command.description,
      hint: command.value != null && command.value !== '' ? `atual: ${command.value}` : command.usage,
      mono: true,
      value: `${command.name} `,
      keepOpen: getMapArgument(`${command.name} `) !== null,
    }));
  }, [autocomplete, commands, input, mapArgument, maps]);
  const showSuggestions = focused && !dismissed && suggestions.length > 0;
  const activeSuggestion = Math.min(highlight, Math.max(suggestions.length - 1, 0));

  const visibleLines = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? lines.filter(line => line.text.toLowerCase().includes(term)) : lines;
  }, [lines, search]);

  const appendLines = useCallback((texts: string[], kind?: ConsoleLineKind) => {
    if (texts.length === 0) {
      return;
    }

    const newLines = texts.map(text => ({
      id: ++lineIdRef.current,
      text,
      kind: kind ?? classifyLogLine(text),
    }));

    setLines(current => [...current, ...newLines].slice(-MAX_LINES));
  }, []);

  const fetchLogs = useCallback(async () => {
    if (fetchingRef.current) {
      return;
    }

    const requestHost = host;
    fetchingRef.current = true;

    try {
      const { lines: newLines, cursor } = await getServerLogs(requestHost, cursorRef.current);

      if (hostRef.current !== requestHost) {
        return;
      }

      cursorRef.current = cursor || cursorRef.current;

      if (lastErrorRef.current) {
        lastErrorRef.current = null;
        appendLines(['Conexão com o agente restabelecida.'], 'system');
      }

      appendLines(newLines);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao ler o console do servidor.';

      if (hostRef.current === requestHost && message !== lastErrorRef.current) {
        lastErrorRef.current = message;
        appendLines([message], 'error');
      }
    } finally {
      fetchingRef.current = false;
    }
  }, [host, appendLines]);

  // Trocou de máquina: começa o console do zero.
  useEffect(() => {
    hostRef.current = host;
    cursorRef.current = undefined;
    lastErrorRef.current = null;
    setLines([]);
    fetchLogs();
  }, [host, fetchLogs]);

  useInterval(fetchLogs, visible ? LOGS_REFRESH_MS : null);

  // Acompanha o fim quando chegam linhas, a não ser que esteja pausado, filtrando ou lendo mais acima.
  const { onScroll: handleLogScroll, stick } = useStickToBottom(logRef, visibleLines.at(-1)?.id, !paused && !search);

  useEffect(() => {
    if (showSuggestions) {
      document.getElementById(`csm-suggestion-${activeSuggestion}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeSuggestion, showSuggestions]);

  async function submit(raw: string, confirmed = false, note?: string) {
    const command = raw.trim();

    if (!command || sending) {
      return;
    }

    const risk = confirmed ? null : getCommandRisk(command);

    if (risk) {
      setPendingCommand({ command, risk, note });
      alertRef.current?.onOpenAlert();
      return;
    }

    setInput('');
    setHistoryIndex(-1);
    setDismissed(false);

    // Senha digitada não fica guardada no navegador nem aparece no eco.
    if (!isPasswordCommand(command)) {
      setHistory([command, ...history.filter(item => item !== command)].slice(0, MAX_HISTORY));
    }

    stick();
    appendLines([`> ${maskPasswords(command)}`], 'input');
    setSending(true);

    try {
      const output = await sendServerCommand(host, command);

      if (output) {
        appendLines(output.split('\n'), 'output');
      }
    } catch (error) {
      appendLines([error instanceof Error ? error.message : 'Erro ao enviar o comando.'], 'error');
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  // Copia o que está na tela: com filtro ligado, só as linhas filtradas.
  async function copyConsole() {
    try {
      await navigator.clipboard.writeText(visibleLines.map(line => line.text).join('\n'));
      successFeedbackToast('Console', `${visibleLines.length} linha(s) copiada(s).`);
    } catch (error) {
      errorFeedbackToast('Console', error);
    }
  }

  function complete(suggestion: ISuggestion) {
    setInput(suggestion.value);
    setDismissed(!suggestion.keepOpen);
    setHighlight(0);
    inputRef.current?.focus();
  }

  function selectMap(command: string, title: string) {
    submit(command, false, title);
  }

  // Enter no campo. Comando de mapa com o nome pela metade não vai como está (o CS2 abriria o primeiro
  // arquivo parecido): vale o mapa destacado na lista ou, com a lista fechada, o mais parecido.
  function submitInput() {
    const resolution = resolveMapCommand(input, cs2OfficialMaps, maps ?? []);

    if (!resolution || resolution.kind === 'exact') {
      submit(input);
      return;
    }

    const highlighted = showSuggestions ? suggestions[activeSuggestion] : undefined;

    if (highlighted) {
      submit(highlighted.value, false, highlighted.label);
    } else if (resolution.kind === 'match') {
      submit(resolution.command, false, resolution.title);
    } else {
      stick();
      appendLines(
        [
          `Mapa "${resolution.term}" não encontrado${mapsLoading ? ' (a lista da Workshop ainda está carregando)' : ''}. ` +
            'Use o nome completo (ex.: de_dust2), o ID da Workshop ou o botão Mapas.',
        ],
        'error'
      );
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (showSuggestions) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlight((activeSuggestion + step + suggestions.length) % suggestions.length);
        return;
      }

      if (event.key === 'Tab') {
        event.preventDefault();
        complete(suggestions[activeSuggestion]);
        return;
      }

      if (event.key === 'Escape') {
        setDismissed(true);
        return;
      }
    } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && history.length > 0) {
      event.preventDefault();
      const next =
        event.key === 'ArrowUp' ? Math.min(historyIndex + 1, history.length - 1) : Math.max(historyIndex - 1, -1);
      setHistoryIndex(next);
      setInput(next >= 0 ? history[next] : '');
      setDismissed(true);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      submitInput();
    }
  }

  const term = mapArgument ? mapArgument.term : input.trim();

  return (
    <Card overflow="visible" minW="0">
      <Alert
        ref={alertRef}
        cancelRef={cancelRef}
        title="Enviar este comando?"
        message={
          pendingCommand
            ? `${pendingCommand.command}${pendingCommand.note ? ` (${pendingCommand.note})` : ''}: ${pendingCommand.risk}`
            : ''
        }
      >
        <Button ref={cancelRef} variant="ghost" onClick={() => alertRef.current?.onCloseAlert()}>
          Cancelar
        </Button>
        <Button
          colorPalette="red"
          onClick={() => {
            alertRef.current?.onCloseAlert();

            if (pendingCommand) {
              submit(pendingCommand.command, true);
            }
          }}
        >
          Enviar
        </Button>
      </Alert>

      <ServerMapsModal
        ref={mapsModalRef}
        workshopMaps={maps}
        isLoading={mapsLoading}
        error={mapsError}
        onSelect={selectMap}
      />

      <Flex
        align="center"
        justify="space-between"
        gap="3"
        px="4"
        py="3"
        borderBottomWidth="1px"
        borderColor="gray.800"
        wrap="wrap"
      >
        <Flex align="center" gap="2">
          <Box boxSize="2" borderRadius="full" bg={stateInfo.color} />
          <Text color="gray.300">{stateInfo.label}</Text>
        </Flex>

        <Flex align="center" gap="1">
          {searchOpen && (
            <Input
              size="xs"
              w={{ base: '32', md: '48' }}
              mr="1"
              autoFocus
              placeholder="Filtrar o console…"
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
          )}
          <Switch.Root
            size="sm"
            colorPalette="green"
            checked={autocomplete}
            onCheckedChange={details => setAutocomplete(details.checked)}
            mr="2"
          >
            <Switch.HiddenInput />
            <Switch.Label color="gray.400" fontSize="sm" display={{ base: 'none', sm: 'block' }}>
              Autocomplete
            </Switch.Label>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Root>
          <IconButton
            aria-label={paused ? 'Retomar rolagem automática' : 'Pausar rolagem automática'}
            title={paused ? 'Retomar rolagem automática' : 'Pausar rolagem automática'}
            size="sm"
            variant={paused ? 'subtle' : 'ghost'}
            onClick={() => setPaused(value => !value)}
          >
            <Icon>{paused ? <RiPlayLine /> : <RiPauseLine />}</Icon>
          </IconButton>
          <IconButton
            aria-label="Filtrar o console"
            title="Filtrar o console"
            size="sm"
            variant={searchOpen ? 'subtle' : 'ghost'}
            onClick={() => {
              setSearchOpen(value => !value);
              setSearch('');
            }}
          >
            <Icon>
              <RiSearchLine />
            </Icon>
          </IconButton>
          <IconButton
            aria-label="Copiar o texto do console"
            title="Copiar o texto do console"
            size="sm"
            variant="ghost"
            disabled={visibleLines.length === 0}
            onClick={copyConsole}
          >
            <Icon>
              <RiFileCopyLine />
            </Icon>
          </IconButton>
          <IconButton
            aria-label="Limpar o console"
            title="Limpar o console"
            size="sm"
            variant="ghost"
            onClick={() => setLines([])}
          >
            <Icon>
              <RiEraserLine />
            </Icon>
          </IconButton>
        </Flex>
      </Flex>

      <Flex gap="2" px="4" py="2" wrap="wrap" borderBottomWidth="1px" borderColor="gray.800">
        {QUICK_COMMANDS.map(item => (
          <Button
            key={item.command}
            size="xs"
            variant="outline"
            disabled={sending}
            title={item.command}
            onClick={() => submit(item.command)}
          >
            <Icon>
              <item.icon />
            </Icon>
            {item.label}
          </Button>
        ))}
        <Button
          size="xs"
          variant="outline"
          disabled={sending}
          title="Escolher um mapa da Valve ou da Workshop"
          onClick={() => mapsModalRef.current?.onOpenModal()}
        >
          <Icon>
            <RiMap2Line />
          </Icon>
          Mapas
        </Button>
      </Flex>

      <Box
        ref={logRef}
        onScroll={handleLogScroll}
        h={{ base: '360px', lg: '520px' }}
        overflowY="auto"
        px="4"
        py="3"
        bg="gray.950"
        fontFamily="mono"
        fontSize="sm"
        lineHeight="tall"
        whiteSpace="pre-wrap"
        wordBreak="break-word"
      >
        {visibleLines.length === 0 ? (
          <Text color="gray.500" fontStyle="italic">
            {search ? 'Nenhuma linha com esse filtro.' : 'Aguardando o console do servidor…'}
          </Text>
        ) : (
          visibleLines.map(line => <ConsoleLineRow key={line.id} text={line.text} kind={line.kind} />)
        )}
      </Box>

      <Box position="relative" borderTopWidth="1px" borderColor="gray.800">
        {showSuggestions && (
          <Box
            position="absolute"
            bottom="100%"
            left={{ base: '2', md: '4' }}
            right={{ base: '2', md: '4' }}
            mb="2"
            bg="gray.800"
            borderWidth="1px"
            borderColor="gray.700"
            borderRadius="lg"
            boxShadow="lg"
            zIndex="dropdown"
            overflow="hidden"
          >
            <Flex
              justify="space-between"
              align="center"
              gap="3"
              px="4"
              py="2"
              borderBottomWidth="1px"
              borderColor="gray.700"
              color="gray.400"
              fontSize="sm"
            >
              <Text>{mapArgument ? 'Mapas' : 'Comandos do CS2'}</Text>
              <Flex align="center" gap="1" display={{ base: 'none', md: 'flex' }}>
                <Kbd size="sm">↑</Kbd>
                <Kbd size="sm">↓</Kbd>
                <Text mr="2">navegar •</Text>
                <Kbd size="sm">Tab</Kbd>
                <Text mr="2">completar •</Text>
                <Kbd size="sm">Enter</Kbd>
                <Text>enviar</Text>
              </Flex>
            </Flex>
            <Box maxH="320px" overflowY="auto">
              {suggestions.map((suggestion, index) => {
                const [before, match, after] = splitMatch(suggestion.label, term);

                return (
                  <Flex
                    key={suggestion.key}
                    id={`csm-suggestion-${index}`}
                    align="center"
                    gap="4"
                    px="4"
                    py="2"
                    cursor="pointer"
                    bg={index === activeSuggestion ? 'whiteAlpha.100' : undefined}
                    onMouseEnter={() => setHighlight(index)}
                    onMouseDown={event => {
                      event.preventDefault();
                      complete(suggestion);
                    }}
                  >
                    {suggestion.image && (
                      <Image
                        src={suggestion.image}
                        alt=""
                        w="12"
                        h="7"
                        flexShrink={0}
                        objectFit="cover"
                        borderRadius="sm"
                        bg="gray.700"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <Text
                      fontFamily={suggestion.mono ? 'mono' : undefined}
                      fontWeight={suggestion.mono ? undefined : 'semibold'}
                      color="orange.300"
                      w={{ base: '50%', md: '34%' }}
                      flexShrink={0}
                      truncate
                    >
                      {before}
                      <chakra.span
                        textDecoration="underline"
                        textDecorationColor="yellow.400"
                        textUnderlineOffset="4px"
                      >
                        {match}
                      </chakra.span>
                      {after}
                    </Text>
                    <Text flex="1" minW="0" color="gray.200" fontSize="sm" truncate>
                      {suggestion.description}
                    </Text>
                    {suggestion.hint && (
                      <Text
                        color="gray.500"
                        fontSize="sm"
                        flexShrink={0}
                        maxW="40%"
                        truncate
                        display={{ base: 'none', md: 'block' }}
                      >
                        {suggestion.hint}
                      </Text>
                    )}
                  </Flex>
                );
              })}
            </Box>
          </Box>
        )}

        <Flex align="center" gap="3" px="4" py="3">
          <Box boxSize="2" borderRadius="full" bg={stateInfo.color} flexShrink={0} />
          <Text color="gray.500" fontFamily="mono">
            &gt;
          </Text>
          <chakra.input
            ref={inputRef}
            aria-label="Comando para o console do servidor"
            flex="1"
            minW="0"
            bg="transparent"
            outline="none"
            fontFamily="mono"
            color="gray.100"
            _placeholder={{ color: 'gray.500' }}
            placeholder={state === 'online' ? 'Digite um comando e Enter…' : 'O CS2 precisa estar online para comandos'}
            value={input}
            spellCheck={false}
            autoComplete="off"
            onChange={event => {
              setInput(event.target.value);
              setDismissed(false);
              setHighlight(0);
              setHistoryIndex(-1);
            }}
            onKeyDown={handleKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
          {sending ? (
            <Spinner size="sm" color="blue.200" />
          ) : (
            <Text color="gray.500" fontSize="sm" display={{ base: 'none', md: 'block' }}>
              ↑↓ para comandos anteriores
            </Text>
          )}
        </Flex>
      </Box>
    </Card>
  );
}
