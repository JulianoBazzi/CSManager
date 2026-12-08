'use client';

import { Box, Button, Flex, Heading, Icon, Spinner, Text } from '@chakra-ui/react';
import { type ElementType, useEffect, useRef, useState } from 'react';
import { RiFlashlightFill, RiPlayFill, RiRestartLine, RiServerLine, RiStopFill } from 'react-icons/ri';

import { Alert, type AlertHandle } from '~/components/Alert';
import Card from '~/components/Card';
import { useFeedback } from '~/contexts/FeedbackContext';
import type IServerStatus from '~/models/Server/IServerStatus';
import type { ServerServiceAction } from '~/models/Server/IServerStatus';
import { QUERY_SERVER_STATUS, runServerServiceAction } from '~/services/hooks/useServer';
import { queryClient } from '~/services/queryClient';
import { SERVER_PANEL_STATES, type ServerPanelState } from '~/utils/cs2Server';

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
      'exclui sozinha depois do tempo de ociosidade.',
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
  isFetching: boolean;
  onEditAddress: () => void;
}

export function ServerHeader({ host, status, state, isFetching, onEditAddress }: IServerHeaderProps) {
  const { successFeedbackToast, errorFeedbackToast } = useFeedback();
  const alertRef = useRef<AlertHandle>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [pendingAction, setPendingAction] = useState<ServerServiceAction | null>(null);
  const [runningAction, setRunningAction] = useState<ServerServiceAction | null>(null);
  // Estado em que o servidor estava quando a última ação foi aceita: enquanto não mudar, nada de clicar de novo.
  const [lockedState, setLockedState] = useState<ServerPanelState | null>(null);
  const locked = lockedState === state;

  useEffect(() => {
    if (!lockedState) {
      return;
    }

    const timer = setTimeout(() => setLockedState(null), ACTION_LOCK_MS);
    return () => clearTimeout(timer);
  }, [lockedState]);

  const stateInfo = SERVER_PANEL_STATES[state];
  const game = status?.game;
  const humans = game ? Math.max(game.players - game.bots, 0) : 0;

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

  const details = [
    game && `${humans}/${game.max_players} jogadores`,
    game && game.bots > 0 && `${game.bots} bot(s)`,
    game?.map && `mapa ${game.map}`,
  ].filter(Boolean);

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

      <Card px={{ base: '4', md: '6' }} py="5">
        <Flex direction={{ base: 'column', lg: 'row' }} justify="space-between" align={{ lg: 'center' }} gap="4">
          <Flex align="center" gap="4" minW="0">
            <Flex
              align="center"
              justify="center"
              boxSize="14"
              flexShrink={0}
              bg="whiteAlpha.100"
              borderRadius="xl"
              color="blue.200"
            >
              <Icon fontSize="3xl">
                <RiServerLine />
              </Icon>
            </Flex>
            <Box minW="0">
              <Flex align="center" gap="2">
                <Heading size="lg" truncate>
                  {game?.name || 'Servidor CS2'}
                </Heading>
                {isFetching && <Spinner size="xs" color="blue.200" />}
              </Flex>
              <Flex align="center" gap="2" wrap="wrap" mt="1" color="gray.400" fontSize="sm">
                <Box boxSize="2" borderRadius="full" bg={stateInfo.color} />
                <Text color={stateInfo.color} fontWeight="semibold">
                  {stateInfo.label}
                </Text>
                {details.map(detail => (
                  <Text key={String(detail)}>• {detail}</Text>
                ))}
                <Button size="2xs" variant="plain" color="gray.500" px="1" onClick={onEditAddress}>
                  • trocar endereço
                </Button>
              </Flex>
            </Box>
          </Flex>

          <Flex gap="2" wrap="wrap">
            {ACTION_ORDER.map(action => {
              const config = ACTIONS[action];
              return (
                <Button
                  key={action}
                  size="sm"
                  variant="subtle"
                  colorPalette={config.colorPalette}
                  disabled={!stateInfo.actions.includes(action) || !!runningAction || locked}
                  loading={runningAction === action}
                  onClick={() => request(action)}
                >
                  <Icon>
                    <config.icon />
                  </Icon>
                  {config.label}
                </Button>
              );
            })}
          </Flex>
        </Flex>
      </Card>
    </>
  );
}
