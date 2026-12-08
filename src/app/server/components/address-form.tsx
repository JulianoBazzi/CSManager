'use client';

import { Button, Flex, Input, Text } from '@chakra-ui/react';
import { type FormEvent, useState } from 'react';
import { RiServerLine } from 'react-icons/ri';

import Card from '~/components/Card';
import CardBody from '~/components/Card/CardBody';
import CardHeader from '~/components/Card/CardHeader';
import { parseServerAddress } from '~/utils/cs2Server';

interface IServerAddressFormProps {
  defaultValue?: string;
  onSubmit: (address: string) => void;
  onCancel?: () => void;
}

export function ServerAddressForm({ defaultValue = '', onSubmit, onCancel }: IServerAddressFormProps) {
  const [value, setValue] = useState(defaultValue);
  const [invalid, setInvalid] = useState(false);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();

    if (!parseServerAddress(value)) {
      setInvalid(true);
      return;
    }

    onSubmit(value.trim());
  }

  return (
    <Card maxW="640px">
      <CardHeader icon={RiServerLine} title="Servidor CS2" />
      <CardBody>
        <form onSubmit={handleSubmit}>
          <Flex direction="column" gap="3">
            <Text color="gray.300">
              Cole o endereço da máquina desta semana: o{' '}
              <Text as="span" color="gray.100">
                Public IPv4 address
              </Text>{' '}
              que aparece em EC2 › Instances logo depois de criar a instância. O painel começa a responder 2 a 3 minutos
              depois e mostra a instalação.
            </Text>
            <Flex gap="2" direction={{ base: 'column', sm: 'row' }}>
              <Input
                autoFocus
                fontFamily="mono"
                placeholder="18.231.10.5 ou connect 18.231.10.5:27015"
                value={value}
                onChange={event => {
                  setValue(event.target.value);
                  setInvalid(false);
                }}
                aria-invalid={invalid}
                borderColor={invalid ? 'red.400' : undefined}
              />
              <Button type="submit" colorPalette="blue">
                Conectar
              </Button>
              {onCancel && (
                <Button variant="ghost" onClick={onCancel}>
                  Cancelar
                </Button>
              )}
            </Flex>
            {invalid && (
              <Text color="red.300" fontSize="sm">
                Endereço inválido. Use o IP (com ou sem :porta) ou o comando connect.
              </Text>
            )}
          </Flex>
        </form>
      </CardBody>
    </Card>
  );
}
