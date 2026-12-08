'use client';

import { Chart, useChart } from '@chakra-ui/charts';
import { Box, Flex, Grid, Text } from '@chakra-ui/react';
import { formatBytes, formatPercentage } from '@julianobazzi/utils';
import { Area, AreaChart, YAxis } from 'recharts';

import Card from '~/components/Card';
import type { IServerHistoryPoint, IServerSystemInfo } from '~/models/Server/IServerStatus';

interface ISparklineProps {
  id: string;
  title: string;
  value: string;
  data: number[];
  color: string;
}

function Sparkline({ id, title, value, data, color }: ISparklineProps) {
  const chart = useChart({
    data: data.map((point, index) => ({ index, value: point })),
    series: [{ name: 'value', color }],
  });

  return (
    <Box>
      <Flex justify="space-between" align="baseline" gap="2">
        <Text color="gray.400">{title}</Text>
        <Text fontWeight="bold" fontSize="xl">
          {value}
        </Text>
      </Flex>
      <Chart.Root chart={chart} h="64px" mt="2">
        <AreaChart data={chart.data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} responsive>
          <defs>
            {chart.series.map(item => (
              <Chart.Gradient
                key={item.name}
                id={`${id}-gradient`}
                stops={[
                  { offset: '0%', color: item.color, opacity: 0.3 },
                  { offset: '100%', color: item.color, opacity: 0 },
                ]}
              />
            ))}
          </defs>
          <YAxis hide domain={[0, 'auto']} />
          {chart.series.map(item => (
            <Area
              key={item.name}
              type="monotone"
              dataKey={chart.key(item.name)}
              stroke={chart.color(item.color)}
              fill={`url(#${id}-gradient)`}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </Chart.Root>
    </Box>
  );
}

interface IServerChartsProps {
  history: IServerHistoryPoint[];
  system?: IServerSystemInfo;
}

export function ServerCharts({ history, system }: IServerChartsProps) {
  const networkRate = (system?.net_rx_rate ?? 0) + (system?.net_tx_rate ?? 0);

  return (
    <Card px="5" py="4">
      <Grid templateColumns={{ base: '1fr', md: 'repeat(3, 1fr)' }} gap={{ base: '6', md: '8' }}>
        <Sparkline
          id="cpu"
          title="CPU"
          value={system?.cpu_percent !== undefined ? formatPercentage(system.cpu_percent) : '—'}
          data={history.map(point => point.cpu)}
          color="green.solid"
        />
        <Sparkline
          id="memory"
          title="Memória"
          value={system?.mem_used !== undefined ? formatBytes(system.mem_used) : '—'}
          data={history.map(point => point.mem_used)}
          color="blue.solid"
        />
        <Sparkline
          id="network"
          title="Rede"
          value={system ? `${formatBytes(networkRate)}/s` : '—'}
          data={history.map(point => point.rx_rate + point.tx_rate)}
          color="purple.solid"
        />
      </Grid>
      <Text color="gray.500" fontSize="xs" mt="3">
        Últimos 10 minutos, uma amostra a cada 5 segundos.
      </Text>
    </Card>
  );
}
