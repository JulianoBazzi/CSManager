'use client';

import { Box, Flex, Icon, IconButton, Separator, Stack, Text } from '@chakra-ui/react';
import { formatBytes, formatPercentage, formatSecondsToDuration } from '@julianobazzi/utils';
import { RiFileCopyLine } from 'react-icons/ri';

import Card from '~/components/Card';
import { useFeedback } from '~/contexts/FeedbackContext';
import type IServerStatus from '~/models/Server/IServerStatus';
import { formatServerAddress, type IServerAddress } from '~/utils/cs2Server';

interface IServerInfoProps {
  address: IServerAddress;
  status?: IServerStatus;
}

const EMPTY = '—';

function bytes(value?: number) {
  return value === undefined ? EMPTY : formatBytes(value);
}

function InfoRow({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Flex justify="space-between" align="baseline" gap="3" py="3">
      <Text color="gray.400">{label}</Text>
      <Text fontWeight="bold" fontSize="lg" textAlign="right">
        {value}
        {detail && (
          <Text as="span" color="gray.500" fontSize="sm" fontWeight="normal">
            {' '}
            / {detail}
          </Text>
        )}
      </Text>
    </Flex>
  );
}

export function ServerInfo({ address, status }: IServerInfoProps) {
  const { successFeedbackToast, errorFeedbackToast } = useFeedback();
  const system = status?.system;
  // A porta do jogo informada pelo agente vale mais que a digitada (quem cola só o IP cai no padrão 27015).
  const endpoint = formatServerAddress({ host: address.host, port: status?.game_port ?? address.port });
  const connect = `connect ${endpoint}`;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      successFeedbackToast('Copiado', text);
    } catch (error) {
      errorFeedbackToast('Copiar', error);
    }
  }

  return (
    <Card px="5" py="4" h="fit-content">
      <Stack gap="1">
        <Text color="gray.400" fontSize="sm">
          Endereço
        </Text>
        <Flex justify="space-between" align="center" gap="2">
          <Text fontFamily="mono" fontWeight="bold" fontSize={{ base: 'xl', md: '2xl' }} truncate>
            {endpoint}
          </Text>
          <IconButton aria-label="Copiar endereço" variant="outline" size="sm" onClick={() => copy(endpoint)}>
            <Icon>
              <RiFileCopyLine />
            </Icon>
          </IconButton>
        </Flex>
        <Box
          as="button"
          mt="2"
          px="3"
          py="2"
          w="100%"
          textAlign="left"
          bg="whiteAlpha.50"
          borderRadius="md"
          cursor="pointer"
          onClick={() => copy(connect)}
          title="Clique para copiar"
        >
          <Text color="gray.400" fontSize="xs">
            Entrar no servidor (clique para copiar)
          </Text>
          <Text fontFamily="mono" fontSize="sm">
            {connect}
          </Text>
        </Box>
      </Stack>

      <Separator my="3" borderColor="gray.800" />

      <Stack gap="0" separator={<Separator borderColor="gray.800" />}>
        <InfoRow
          label="Uptime do CS2"
          value={
            status?.service.uptime_seconds != null ? formatSecondsToDuration(status.service.uptime_seconds) : EMPTY
          }
        />
        <InfoRow label="CPU" value={system?.cpu_percent !== undefined ? formatPercentage(system.cpu_percent) : EMPTY} />
        <InfoRow label="Memória" value={bytes(system?.mem_used)} detail={bytes(system?.mem_total)} />
        <InfoRow label="Disco" value={bytes(system?.disk_used)} detail={bytes(system?.disk_total)} />
        <InfoRow label="Rede (entrada)" value={bytes(system?.net_rx_total)} />
        <InfoRow label="Rede (saída)" value={bytes(system?.net_tx_total)} />
        <InfoRow label="Máquina ligada há" value={system ? formatSecondsToDuration(system.uptime_seconds) : EMPTY} />
      </Stack>
    </Card>
  );
}
