'use client';

import { Grid } from '@chakra-ui/react';
import { useLocalStorage } from '@julianobazzi/nextjs-utils';
import type { User } from '@supabase/supabase-js';
import { useState } from 'react';

import { ServerAddressForm } from '~/app/server/components/address-form';
import { ServerCharts } from '~/app/server/components/charts';
import { ServerConsole } from '~/app/server/components/console';
import { ServerHeader } from '~/app/server/components/header';
import { ServerInfo } from '~/app/server/components/info';
import { ServerSetup } from '~/app/server/components/setup';
import Template from '~/components/Template';
import { useServerStatus } from '~/services/hooks/useServer';
import { getServerPanelState, parseServerAddress } from '~/utils/cs2Server';

interface IServerFormProps {
  user: User;
}

export function ServerForm({ user }: IServerFormProps) {
  // O IP da EC2 muda toda semana: fica salvo só neste navegador.
  const [savedAddress, setSavedAddress] = useLocalStorage('csm.server.address', '');
  const [editing, setEditing] = useState(false);

  const address = parseServerAddress(savedAddress);
  const { data: status, isError, isFetching } = useServerStatus(editing ? undefined : address?.host);
  const state = getServerPanelState(status, isError);
  // Máquina recém-criada: o setup ainda está instalando o CS2 (ou falhou); o console só faz sentido depois.
  const showSetup = state === 'installing' || state === 'setup_failed';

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
        isFetching={isFetching}
        onEditAddress={() => setEditing(true)}
      />
      <Grid w="100%" gap="2" templateColumns={{ base: 'minmax(0, 1fr)', xl: 'minmax(0, 1fr) 360px' }}>
        {showSetup ? (
          <ServerSetup host={address.host} status={status} state={state} />
        ) : (
          <ServerConsole host={address.host} state={state} />
        )}
        <ServerInfo address={address} status={status} />
      </Grid>
      <ServerCharts history={status?.history ?? []} system={status?.system} />
    </Template>
  );
}
