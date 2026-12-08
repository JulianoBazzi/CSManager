'use client';

import { Box, Flex, Icon, Progress, Stack, Text } from '@chakra-ui/react';
import { useInterval } from '@julianobazzi/nextjs-utils';
import { formatBytes, formatPercentage, formatSecondsToDuration } from '@julianobazzi/utils';
import { useMemo, useRef, useState } from 'react';
import { RiDownloadCloud2Line, RiErrorWarningLine } from 'react-icons/ri';

import { CONSOLE_LINE_COLORS } from '~/app/server/components/console';
import { useStickToBottom } from '~/app/server/components/use-stick-to-bottom';
import Card from '~/components/Card';
import type IServerStatus from '~/models/Server/IServerStatus';
import { useServerSetup } from '~/services/hooks/useServer';
import {
  classifyLogLine,
  describeSteamState,
  estimateDownloadSeconds,
  getSetupProgress,
  SERVER_PANEL_STATES,
  type ServerPanelState,
} from '~/utils/cs2Server';

interface IServerSetupProps {
  host: string;
  status?: IServerStatus;
  state: ServerPanelState;
}

/** Instalação da máquina (server/setup.sh) ao vivo: etapa, download do CS2 e o log do setup. */
export function ServerSetup({ host, status, state }: IServerSetupProps) {
  const failed = state === 'setup_failed';
  // Depois da falha o log não muda mais: uma consulta basta.
  const { data, error } = useServerSetup(host, !failed);
  const logRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());

  useInterval(() => setNow(Date.now()), failed ? null : 1_000);

  const setup = data?.setup ?? status?.setup ?? null;
  const download = data?.download ?? null;
  const stateInfo = SERVER_PANEL_STATES[state];

  const lines = useMemo(
    () => (data?.lines ?? []).map((text, index) => ({ id: index, text, kind: classifyLogLine(text) })),
    [data?.lines]
  );

  // O log do setup só cresce: mantém o fim à vista, a não ser que o usuário tenha rolado para cima.
  const lastLine = lines.at(-1);
  const { onScroll: handleLogScroll } = useStickToBottom(
    logRef,
    lastLine ? `${lines.length}:${lastLine.text}` : undefined
  );

  const progress = setup ? getSetupProgress(setup, download) : null;
  const elapsed = setup ? Math.max((failed ? setup.updated_at : now / 1000) - setup.started_at, 0) : null;
  const rxRate = status?.system.net_rx_rate;
  const remaining = estimateDownloadSeconds(download, rxRate);

  const downloadDetails = download
    ? [
        `${formatBytes(download.done_bytes)} de ${formatBytes(download.total_bytes)}`,
        download.label === 'downloading' && rxRate ? `${formatBytes(rxRate)}/s` : null,
        remaining ? `~${formatSecondsToDuration(remaining)} restantes` : null,
      ].filter(Boolean)
    : [];

  return (
    <Card minW="0">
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
          <Text color="gray.300">{failed ? 'A instalação falhou' : 'Instalando o servidor'}</Text>
        </Flex>
        {elapsed !== null && (
          <Text color="gray.500" fontSize="sm">
            {failed ? 'rodou por' : 'há'} {formatSecondsToDuration(Math.round(elapsed))}
          </Text>
        )}
      </Flex>

      <Stack gap="4" px="4" py="4" borderBottomWidth="1px" borderColor="gray.800">
        {setup && (
          <Stack gap="2">
            <Flex justify="space-between" align="baseline" gap="3">
              <Box minW="0">
                {setup.total > 0 && (
                  <Text color="gray.500" fontSize="xs" textTransform="uppercase" letterSpacing="wide">
                    Etapa {setup.index} de {setup.total}
                  </Text>
                )}
                <Text color="gray.100" fontWeight="semibold" truncate>
                  {setup.step}
                </Text>
              </Box>
              {progress !== null && (
                <Text color="gray.400" fontSize="sm" flexShrink={0}>
                  {formatPercentage(progress, { decimals: 0, rounding: 'floor' })}
                </Text>
              )}
            </Flex>
            <Progress.Root
              value={progress}
              size="sm"
              colorPalette={failed ? 'red' : 'blue'}
              striped={!failed}
              animated={!failed}
            >
              <Progress.Track>
                <Progress.Range />
              </Progress.Track>
            </Progress.Root>
          </Stack>
        )}

        {download && !failed && (
          <Stack gap="2" p="3" bg="whiteAlpha.50" borderRadius="lg">
            <Flex justify="space-between" align="center" gap="3">
              <Flex align="center" gap="2" color="gray.200">
                <Icon color="green.300">
                  <RiDownloadCloud2Line />
                </Icon>
                <Text fontSize="sm">CS2 pela Steam: {describeSteamState(download.label)}</Text>
              </Flex>
              <Text color="gray.300" fontSize="sm" flexShrink={0}>
                {formatPercentage(download.percent, { decimals: 1 })}
              </Text>
            </Flex>
            <Progress.Root value={Math.min(download.percent, 100)} size="xs" colorPalette="green">
              <Progress.Track>
                <Progress.Range />
              </Progress.Track>
            </Progress.Root>
            <Text color="gray.500" fontSize="xs">
              {downloadDetails.join(' • ')}
            </Text>
          </Stack>
        )}

        {failed && setup && (
          <Flex gap="3" p="3" bg="red.950" borderWidth="1px" borderColor="red.800" borderRadius="lg">
            <Icon color="red.300" mt="0.5" flexShrink={0}>
              <RiErrorWarningLine />
            </Icon>
            <Stack gap="1" fontSize="sm" color="red.100">
              <Text>
                {setup.interrupted
                  ? `O setup foi interrompido em "${setup.step}" (a máquina reiniciou ou o processo foi encerrado).`
                  : `O setup parou em "${setup.step}". O motivo está no fim do log abaixo.`}
              </Text>
              {setup.shutdown_minutes > 0 && (
                <Text>
                  A máquina desliga sozinha {setup.shutdown_minutes} min depois da falha (parada, ela cobra só o disco,
                  até ser excluída na AWS). Para investigar, entre por SSH e rode <code>sudo shutdown -c</code>.
                </Text>
              )}
              <Text color="red.200">
                Para tentar de novo pela mesma máquina: <code>sudo bash /root/cs2-setup.sh</code>, ou exclua esta
                instância (Terminate) e crie outra pelo Launch Template.
              </Text>
            </Stack>
          </Flex>
        )}
      </Stack>

      <Box
        ref={logRef}
        onScroll={handleLogScroll}
        h={{ base: '300px', lg: '400px' }}
        overflowY="auto"
        px="4"
        py="3"
        bg="gray.950"
        fontFamily="mono"
        fontSize="sm"
        lineHeight="tall"
        whiteSpace="pre-wrap"
        wordBreak="break-word"
        borderBottomRadius="inherit"
      >
        {lines.length === 0 ? (
          <Text color="gray.500" fontStyle="italic">
            {error ? error.message : 'Aguardando o log do setup…'}
          </Text>
        ) : (
          lines.map(line => (
            <Text key={line.id} color={CONSOLE_LINE_COLORS[line.kind]}>
              {line.text}
            </Text>
          ))
        )}
      </Box>
    </Card>
  );
}
