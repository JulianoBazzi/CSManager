'use client';

import { Box, Button, Flex, Heading, Icon, IconButton, Image, Spinner, Text } from '@chakra-ui/react';
import { type ElementType, useEffect, useRef, useState } from 'react';
import {
  RiFlashlightFill,
  RiGroupLine,
  RiMap2Line,
  RiPencilLine,
  RiPlayFill,
  RiRestartLine,
  RiRobot2Line,
  RiServerLine,
  RiStopFill,
} from 'react-icons/ri';

import { Alert, type AlertHandle } from '~/components/Alert';
import Card from '~/components/Card';
import { useFeedback } from '~/contexts/FeedbackContext';
import type IServerStatus from '~/models/Server/IServerStatus';
import type { IServerMapCover, ServerServiceAction } from '~/models/Server/IServerStatus';
import { QUERY_SERVER_STATUS, runServerServiceAction } from '~/services/hooks/useServer';
import { queryClient } from '~/services/queryClient';
import { SERVER_PANEL_STATES, type ServerPanelState } from '~/utils/cs2Server';
import { getMapName } from '~/utils/workshopCover';

interface IActionConfig {
  label: string;
  icon: ElementType;
  colorPalette: string;
  success: string;
  confirm?: string;
}

const ACTIONS: Record<ServerServiceAction, IActionConfig> = {
  start: {
    label: 'Iniciar',
    icon: RiPlayFill,
    colorPalette: 'green',
    success: 'Iniciando o servidor (o CS2 é atualizado antes de subir).',
  },
  restart: {
    label: 'Reiniciar',
    icon: RiRestartLine,
    colorPalette: 'gray',
    success: 'Reiniciando o servidor.',
    confirm: 'Todos os jogadores serão desconectados. O CS2 é atualizado antes de voltar.',
  },
  stop: {
    label: 'Parar',
    icon: RiStopFill,
    colorPalette: 'red',
    success: 'Parando o servidor.',
    confirm:
      'O servidor será desligado e todos os jogadores desconectados. Sem ninguém jogando, a máquina se ' +
      'desliga sozinha depois do tempo de ociosidade.',
  },
  kill: {
    label: 'Forçar',
    icon: RiFlashlightFill,
    colorPalette: 'orange',
    success: 'Processo do CS2 encerrado.',
    confirm: 'Mata o processo do CS2 na hora. Use só se o servidor travou e não responde ao Parar.',
  },
};

const ACTION_ORDER: ServerServiceAction[] = ['start', 'restart', 'stop', 'kill'];
// O systemctl responde na hora (--no-block): os botões só voltam quando o estado muda, ou depois disto.
const ACTION_LOCK_MS = 15_000;

interface IServerHeaderProps {
  host: string;
  status?: IServerStatus;
  state: ServerPanelState;
  /** Capa (e emblema, nos mapas da Valve) do mapa; sem ela o fundo fica no degradê. */
  cover?: IServerMapCover;
  isFetching: boolean;
  onEditAddress: () => void;
}

// Item da linha de detalhes: ícone + valor; o `label` explica o ícone (dica ao passar o mouse e leitor de tela).
interface IDetail {
  key: string;
  icon: ElementType;
  label: string;
  content: string | number;
  mono?: boolean;
}

export function ServerHeader({ host, status, state, cover, isFetching, onEditAddress }: IServerHeaderProps) {
  const { successFeedbackToast, errorFeedbackToast } = useFeedback();
  const alertRef = useRef<AlertHandle>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [pendingAction, setPendingAction] = useState<ServerServiceAction | null>(null);
  const [runningAction, setRunningAction] = useState<ServerServiceAction | null>(null);
  // Estado em que o servidor estava quando a última ação foi aceita: enquanto não mudar, nada de clicar de novo.
  const [lockedState, setLockedState] = useState<ServerPanelState | null>(null);
  // Capa que o navegador não conseguiu carregar: volta para o degradê.
  const [brokenImage, setBrokenImage] = useState<string | null>(null);
  const locked = lockedState === state;

  useEffect(() => {
    if (!lockedState) {
      return;
    }

    const timer = setTimeout(() => setLockedState(null), ACTION_LOCK_MS);
    return () => clearTimeout(timer);
  }, [lockedState]);

  const stateInfo = SERVER_PANEL_STATES[state];
  const config = status?.config;
  // Jogadores e mapa só valem com o CS2 respondendo; fora isso, o que está configurado na máquina.
  const game = state === 'online' ? status?.game : null;
  const humans = game ? Math.max(game.players - game.bots, 0) : 0;
  const image = cover?.image && cover.image !== brokenImage ? cover.image : null;

  async function execute(action: ServerServiceAction) {
    alertRef.current?.onCloseAlert();
    setRunningAction(action);

    try {
      await runServerServiceAction(host, action);
      setLockedState(state);
      successFeedbackToast('Servidor', ACTIONS[action].success);
      await queryClient.invalidateQueries({ queryKey: [QUERY_SERVER_STATUS, host] });
    } catch (error) {
      errorFeedbackToast('Servidor', error);
    } finally {
      setRunningAction(null);
    }
  }

  function request(action: ServerServiceAction) {
    if (ACTIONS[action].confirm) {
      setPendingAction(action);
      alertRef.current?.onOpenAlert();
      return;
    }

    execute(action);
  }

  const details: IDetail[] = [];

  if (game) {
    details.push({
      key: 'players',
      icon: RiGroupLine,
      label: `${humans} de ${game.max_players} jogadores`,
      content: `${humans}/${game.max_players}`,
    });

    if (game.bots > 0) {
      details.push({
        key: 'bots',
        icon: RiRobot2Line,
        label: game.bots === 1 ? '1 bot' : `${game.bots} bots`,
        content: game.bots,
      });
    }

    if (game.map) {
      details.push({ key: 'map', icon: RiMap2Line, label: 'Mapa atual', content: getMapName(game.map), mono: true });
    }
  } else if (config) {
    const workshopTitle = config.workshop_map ? (cover?.title ?? `Workshop ${config.workshop_map}`) : '';
    const startMap = workshopTitle || config.start_map;

    if (config.max_players > 0) {
      details.push({
        key: 'slots',
        icon: RiGroupLine,
        label: `${config.max_players} vagas`,
        content: config.max_players,
      });
    }

    if (startMap) {
      // Nome de arquivo do mapa (de_mirage) vai em fonte de código; título da Workshop, em texto normal.
      details.push({
        key: 'start-map',
        icon: RiMap2Line,
        label: 'Mapa inicial',
        content: startMap,
        mono: !workshopTitle,
      });
    }
  }

  return (
    <>
      <Alert
        ref={alertRef}
        cancelRef={cancelRef}
        title={pendingAction ? `${ACTIONS[pendingAction].label} o servidor?` : ''}
        message={pendingAction ? (ACTIONS[pendingAction].confirm ?? '') : ''}
      >
        <Button ref={cancelRef} variant="ghost" onClick={() => alertRef.current?.onCloseAlert()}>
          Cancelar
        </Button>
        {pendingAction && (
          <Button colorPalette={ACTIONS[pendingAction].colorPalette} onClick={() => execute(pendingAction)}>
            {ACTIONS[pendingAction].label}
          </Button>
        )}
      </Alert>

      <Card position="relative" overflow="hidden" px={{ base: '4', md: '6' }} py="5">
        {image && (
          <Image
            src={image}
            alt=""
            aria-hidden
            position="absolute"
            inset="0"
            boxSize="full"
            objectFit="cover"
            opacity={0.75}
            referrerPolicy="no-referrer"
            onError={() => setBrokenImage(image)}
          />
        )}
        {/* Escurece o lado do texto; sem capa, só um brilho azul discreto. */}
        <Box
          position="absolute"
          inset="0"
          bgGradient="to-r"
          gradientFrom="gray.900"
          gradientVia={image ? 'gray.900/80' : 'gray.900'}
          gradientTo={image ? 'gray.900/20' : 'blue.900/30'}
        />

        <Flex
          position="relative"
          direction={{ base: 'column', lg: 'row' }}
          justify="space-between"
          align={{ lg: 'center' }}
          gap="4"
        >
          <Flex align="center" gap="4" minW="0">
            <Flex
              align="center"
              justify="center"
              boxSize="14"
              flexShrink={0}
              overflow="hidden"
              bg="whiteAlpha.100"
              borderWidth="1px"
              borderColor="whiteAlpha.200"
              borderRadius="xl"
              color="blue.200"
            >
              {image && cover?.icon ? (
                <Image src={cover.icon} alt="" boxSize="full" p="1" objectFit="contain" />
              ) : image ? (
                <Image src={image} alt="" boxSize="full" objectFit="cover" referrerPolicy="no-referrer" />
              ) : (
                <Icon fontSize="3xl">
                  <RiServerLine />
                </Icon>
              )}
            </Flex>
            <Box minW="0">
              <Flex align="center" gap="1">
                <Heading size="lg" truncate>
                  {game?.name || config?.name || 'Servidor CS2'}
                </Heading>
                <IconButton
                  size="2xs"
                  variant="ghost"
                  color="gray.400"
                  aria-label="Trocar o endereço do servidor"
                  title="Trocar o endereço do servidor"
                  onClick={onEditAddress}
                >
                  <RiPencilLine />
                </IconButton>
                {isFetching && <Spinner size="xs" color="blue.200" />}
              </Flex>
              <Flex align="center" columnGap="4" rowGap="1" wrap="wrap" mt="1" color="gray.400" fontSize="sm">
                <Flex align="center" gap="2">
                  <Box boxSize="2" borderRadius="full" bg={stateInfo.color} />
                  <Text color={stateInfo.color} fontWeight="semibold">
                    {stateInfo.label}
                  </Text>
                </Flex>
                {details.map(detail => (
                  <Flex key={detail.key} align="center" gap="1.5" title={detail.label}>
                    <Icon color="gray.500" aria-hidden>
                      <detail.icon />
                    </Icon>
                    <Text srOnly>{detail.label}:</Text>
                    <Text fontFamily={detail.mono ? 'mono' : undefined} fontWeight="semibold" color="gray.200">
                      {detail.content}
                    </Text>
                  </Flex>
                ))}
              </Flex>
            </Box>
          </Flex>

          <Flex gap="2" wrap="wrap">
            {ACTION_ORDER.map(action => {
              const actionConfig = ACTIONS[action];
              return (
                <Button
                  key={action}
                  size="sm"
                  variant="outline"
                  bg="gray.950/70"
                  _hover={{ bg: 'gray.800/90' }}
                  colorPalette={actionConfig.colorPalette}
                  disabled={!stateInfo.actions.includes(action) || !!runningAction || locked}
                  loading={runningAction === action}
                  onClick={() => request(action)}
                >
                  <Icon>
                    <actionConfig.icon />
                  </Icon>
                  {actionConfig.label}
                </Button>
              );
            })}
          </Flex>
        </Flex>
      </Card>
    </>
  );
}
