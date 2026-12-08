'use client';

import { Box, Flex, Icon, IconButton, Separator, Stack, Text } from '@chakra-ui/react';
import { formatBytes, formatPercentage, formatSecondsToDuration } from '@julianobazzi/utils';
import type { ElementType } from 'react';
import {
  RiComputerLine,
  RiCpuLine,
  RiDownload2Line,
  RiFileCopyLine,
  RiHardDrive2Line,
  RiMoneyDollarCircleLine,
  RiRam2Line,
  RiTimerLine,
  RiUpload2Line,
} from 'react-icons/ri';

import Card from '~/components/Card';
import { useFeedback } from '~/contexts/FeedbackContext';
import type IServerStatus from '~/models/Server/IServerStatus';
import { formatServerAddress, getConnectCommand, type IServerAddress } from '~/utils/cs2Server';
import { estimateMachineCost, formatUsd } from '~/utils/ec2Cost';

interface IServerInfoProps {
  address: IServerAddress;
  status?: IServerStatus;
}

const EMPTY = '—';

function bytes(value?: number) {
  return value === undefined ? EMPTY : formatBytes(value);
}

interface IInfoRowProps {
  icon: ElementType;
  label: string;
  value: string;
  detail?: string;
  /** Explicação que aparece ao passar o mouse na linha. */
  title?: string;
}

function InfoRow({ icon: RowIcon, label, value, detail, title }: IInfoRowProps) {
  return (
    <Flex justify="space-between" align="center" gap="3" py="3" title={title}>
      <Flex align="center" gap="2.5" color="gray.400">
        <Icon fontSize="lg" color="gray.500" aria-hidden>
          <RowIcon />
        </Icon>
        <Text>{label}</Text>
      </Flex>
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
  const cost = estimateMachineCost(status);
  // A porta do jogo informada pelo agente vale mais que a digitada (quem cola só o IP cai no padrão 27015).
  const endpoint = formatServerAddress({ host: address.host, port: status?.game_port ?? address.port });
  // O que vai para a área de transferência leva a senha; o que aparece na tela, não.
  const password = status?.config?.password;
  const connect = getConnectCommand(endpoint, password);
  const connectLabel = getConnectCommand(endpoint, password, true);

  async function copyConnect() {
    try {
      await navigator.clipboard.writeText(connect);
      successFeedbackToast('Copiado', connectLabel);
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
          <IconButton
            aria-label="Copiar o comando para entrar no servidor"
            title="Copiar o comando para entrar no servidor"
            variant="outline"
            size="sm"
            onClick={copyConnect}
          >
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
          onClick={copyConnect}
          title="Clique para copiar"
        >
          <Text color="gray.400" fontSize="xs">
            Entrar no servidor (clique para copiar)
          </Text>
          <Text fontFamily="mono" fontSize="sm">
            {connectLabel}
          </Text>
        </Box>
      </Stack>

      <Separator my="3" borderColor="gray.800" />

      <Stack gap="0" separator={<Separator borderColor="gray.800" />}>
        <InfoRow
          icon={RiTimerLine}
          label="Uptime do CS2"
          value={
            status?.service.uptime_seconds != null ? formatSecondsToDuration(status.service.uptime_seconds) : EMPTY
          }
        />
        <InfoRow
          icon={RiCpuLine}
          label="CPU"
          value={system?.cpu_percent !== undefined ? formatPercentage(system.cpu_percent) : EMPTY}
        />
        <InfoRow icon={RiRam2Line} label="Memória" value={bytes(system?.mem_used)} detail={bytes(system?.mem_total)} />
        <InfoRow
          icon={RiHardDrive2Line}
          label="Disco"
          value={bytes(system?.disk_used)}
          detail={bytes(system?.disk_total)}
        />
        <InfoRow icon={RiDownload2Line} label="Rede (entrada)" value={bytes(system?.net_rx_total)} />
        <InfoRow icon={RiUpload2Line} label="Rede (saída)" value={bytes(system?.net_tx_total)} />
        <InfoRow
          icon={RiComputerLine}
          label="Máquina ligada há"
          value={system ? formatSecondsToDuration(system.uptime_seconds) : EMPTY}
        />
        {cost && (
          <InfoRow
            icon={RiMoneyDollarCircleLine}
            label="Custo estimado"
            value={formatUsd(cost.total)}
            detail={`${formatUsd(cost.hourly, 3)} por hora`}
            title={
              `Estimativa desde que a máquina ligou: ${cost.instanceType} em ${cost.region}` +
              `${cost.diskGb ? `, disco de ${cost.diskGb} GB` : ''} e IP público. Não inclui impostos nem tráfego de saída.`
            }
          />
        )}
      </Stack>
    </Card>
  );
}
