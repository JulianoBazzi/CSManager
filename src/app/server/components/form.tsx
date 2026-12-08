'use client';

import { Button, Flex, Grid, Icon, Text } from '@chakra-ui/react';
import { useLocalStorage } from '@julianobazzi/nextjs-utils';
import type { User } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { RiErrorWarningLine, RiLockLine } from 'react-icons/ri';

import { ServerAddressForm } from '~/app/server/components/address-form';
import { ServerCharts } from '~/app/server/components/charts';
import { ServerConsole } from '~/app/server/components/console';
import { ServerHeader } from '~/app/server/components/header';
import { ServerInfo } from '~/app/server/components/info';
import { ServerSetup } from '~/app/server/components/setup';
import { getOfficialMap, getOfficialMapCover, getOfficialMapIcon } from '~/assets/cs2Maps';
import Card from '~/components/Card';
import Template from '~/components/Template';
import { isServerAuthError, useServerMapCover, useServerStatus } from '~/services/hooks/useServer';
import { getServerPanelState, parseServerAddress, type ServerPanelState } from '~/utils/cs2Server';
import { getMapName, getWorkshopIds, NO_WORKSHOP } from '~/utils/workshopCover';

interface IServerFormProps {
  user: User;
}

export function ServerForm({ user }: IServerFormProps) {
  // O IP da EC2 muda cada vez que a máquina liga: fica salvo só neste navegador.
  const [savedAddress, setSavedAddress] = useLocalStorage('csm.server.address', '');
  const [editing, setEditing] = useState(false);
  // O endereço salvo só existe no navegador: espera montar para não piscar o formulário de endereço.
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const address = parseServerAddress(savedAddress);
  const { data: status, error, isError, isPending, isFetching } = useServerStatus(editing ? undefined : address?.host);

  let state: ServerPanelState;

  if (isServerAuthError(error)) {
    state = 'unauthorized';
  } else if (isPending) {
    state = 'connecting';
  } else {
    state = getServerPanelState(status, isError);
  }

  // Capa do mapa em jogo; com o CS2 parado, a do mapa inicial. Mapa da Valve tem capa e emblema no próprio
  // app; os outros vêm da Steam Workshop.
  const liveMap = state === 'online' ? getMapName(status?.game?.map) : '';
  const workshop = getWorkshopIds(status);
  const officialMap = getOfficialMap(liveMap || status?.config?.start_map);
  const { data: workshopCover } = useServerMapCover(officialMap ? NO_WORKSHOP : workshop, liveMap);
  const cover = officialMap
    ? { title: officialMap.title, image: getOfficialMapCover(officialMap), icon: getOfficialMapIcon(officialMap) }
    : workshopCover;

  // Máquina recém-criada: o setup ainda está instalando o CS2 (ou falhou); o console só faz sentido depois.
  const showSetup = state === 'installing' || state === 'setup_failed';

  if (!mounted) {
    return <Template user={user}>{null}</Template>;
  }

  if (!address || editing) {
    return (
      <Template user={user}>
        <ServerAddressForm
          defaultValue={savedAddress}
          onSubmit={value => {
            setSavedAddress(value);
            setEditing(false);
          }}
          onCancel={address ? () => setEditing(false) : undefined}
        />
      </Template>
    );
  }

  return (
    <Template user={user}>
      <ServerHeader
        host={address.host}
        status={status}
        state={state}
        cover={cover}
        isFetching={isFetching}
        onEditAddress={() => setEditing(true)}
      />

      {state === 'unauthorized' && (
        <Card px="5" py="4">
          <Flex align="center" justify="space-between" gap="4" wrap="wrap">
            <Flex align="center" gap="3" minW="0">
              <Icon color="orange.300" fontSize="xl" flexShrink={0}>
                <RiLockLine />
              </Icon>
              <Text color="gray.200">
                {error?.message ?? 'Sessão expirada.'} O painel parou de consultar o servidor.
              </Text>
            </Flex>
            <Button size="sm" colorPalette="blue" onClick={() => window.location.reload()}>
              Entrar de novo
            </Button>
          </Flex>
        </Card>
      )}

      {status?.setup?.plugin === 'failed' && (
        <Card px="5" py="4" borderColor="orange.700">
          <Flex align="center" gap="3">
            <Icon color="orange.300" fontSize="xl" flexShrink={0}>
              <RiErrorWarningLine />
            </Icon>
            <Text color="gray.200">
              O plugin CSManager não foi instalado: a compilação falhou no servidor, então os comandos{' '}
              <code>csm_*</code> não existem nesta máquina. O motivo está em <code>/var/log/cs2-plugin-build.log</code>.
            </Text>
          </Flex>
        </Card>
      )}

      <Grid w="100%" gap="2" templateColumns={{ base: 'minmax(0, 1fr)', xl: 'minmax(0, 1fr) 360px' }}>
        {/* Sem sessão, console e instalação só repetiriam o erro a cada consulta. */}
        {state !== 'unauthorized' &&
          (showSetup ? (
            <ServerSetup host={address.host} status={status} state={state} />
          ) : (
            <ServerConsole host={address.host} state={state} workshop={workshop} />
          ))}
        <ServerInfo address={address} status={status} />
      </Grid>
      <ServerCharts history={status?.history ?? []} system={status?.system} />
    </Template>
  );
}
