'use client';

import { Box, Button, Field, Flex, Heading, Icon, Input, InputGroup, Stack, Text } from '@chakra-ui/react';
import { type FormEvent, type ReactNode, useRef, useState } from 'react';
import {
  RiArrowRightLine,
  RiCheckboxCircleFill,
  RiClipboardLine,
  RiErrorWarningFill,
  RiGlobalLine,
  RiLockLine,
  RiServerLine,
} from 'react-icons/ri';

import Card from '~/components/Card';
import { formatServerAddress, parseServerAddress } from '~/utils/cs2Server';

interface IServerAddressFormProps {
  defaultValue?: string;
  onSubmit: (address: string) => void;
  onCancel?: () => void;
}

const STEPS: { title: string; detail: ReactNode }[] = [
  {
    title: 'Ligue a máquina',
    detail: (
      <>
        EC2 › Instances › <Mono>cs2-server</Mono> › Instance state › Start instance. Ainda não existe? Launch Templates
        › <Mono>cs2-server</Mono> › Launch instance from template.
      </>
    ),
  },
  {
    title: 'Copie o IP',
    detail: (
      <>
        Em EC2 › Instances, o campo <Mono>Public IPv4 address</Mono> da instância. Ele muda cada vez que ela liga.
      </>
    ),
  },
  {
    title: 'Cole aqui',
    detail:
      'O painel responde 2 a 3 minutos depois de a máquina ligar. Numa máquina nova, mostra a instalação ao vivo.',
  },
];

function Mono({ children }: { children: ReactNode }) {
  return (
    <Text as="span" fontFamily="mono" fontSize="0.9em" color="gray.100">
      {children}
    </Text>
  );
}

export function ServerAddressForm({ defaultValue = '', onSubmit, onCancel }: IServerAddressFormProps) {
  const [value, setValue] = useState(defaultValue);
  const [submitted, setSubmitted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Trocando o endereço de uma máquina já conectada: quem chega aqui já conhece o caminho.
  const replacing = !!onCancel;
  const parsed = parseServerAddress(value);
  const typed = value.trim() !== '';
  const invalid = submitted && !parsed;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();

    if (!parsed) {
      setSubmitted(true);
      inputRef.current?.focus();
      return;
    }

    onSubmit(value.trim());
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();

      if (text.trim()) {
        setValue(text.trim());
        setSubmitted(false);
      }
    } catch {
      // Sem permissão para ler a área de transferência: o usuário cola com Ctrl+V.
    }

    inputRef.current?.focus();
  }

  return (
    <Card maxW="560px" overflow="hidden">
      <Flex
        direction="column"
        align="center"
        textAlign="center"
        gap="3"
        px="6"
        pt="8"
        pb="6"
        bgGradient="to-b"
        gradientFrom="blue.950"
        gradientTo="gray.900"
      >
        <Flex
          align="center"
          justify="center"
          boxSize="14"
          bg="blue.500/15"
          borderWidth="1px"
          borderColor="blue.400/30"
          borderRadius="2xl"
          color="blue.200"
        >
          <Icon fontSize="3xl">
            <RiServerLine />
          </Icon>
        </Flex>
        <Box>
          <Heading size="xl">{replacing ? 'Trocar o endereço do servidor' : 'Conectar ao servidor CS2'}</Heading>
          <Text color="gray.400" mt="1">
            {replacing
              ? 'Informe o IP da máquina nova para o painel passar a acompanhá-la.'
              : 'O IP muda a cada máquina nova: informe o desta semana.'}
          </Text>
        </Box>
      </Flex>

      <Stack gap="6" px="6" pb="6">
        {!replacing && (
          <Stack as="ol" gap="3" listStyleType="none">
            {STEPS.map((step, index) => (
              <Flex as="li" key={step.title} gap="3" align="flex-start">
                <Flex
                  align="center"
                  justify="center"
                  boxSize="6"
                  mt="0.5"
                  flexShrink={0}
                  bg="whiteAlpha.100"
                  borderRadius="full"
                  color="blue.200"
                  fontSize="xs"
                  fontWeight="bold"
                >
                  {index + 1}
                </Flex>
                <Box minW="0">
                  <Text color="gray.100" fontWeight="semibold">
                    {step.title}
                  </Text>
                  <Text color="gray.400" fontSize="sm">
                    {step.detail}
                  </Text>
                </Box>
              </Flex>
            ))}
          </Stack>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="4">
            <Field.Root invalid={invalid}>
              <Field.Label htmlFor="server-address" color="gray.300">
                Endereço da máquina
              </Field.Label>
              <InputGroup
                w="100%"
                startElement={
                  <Icon fontSize="lg" color={parsed ? 'green.300' : 'gray.500'}>
                    <RiGlobalLine />
                  </Icon>
                }
                endElement={
                  <Button size="xs" variant="ghost" color="gray.300" onClick={paste}>
                    <Icon>
                      <RiClipboardLine />
                    </Icon>
                    Colar
                  </Button>
                }
              >
                <Input
                  ref={inputRef}
                  id="server-address"
                  autoFocus
                  size="lg"
                  fontFamily="mono"
                  bg="gray.950"
                  placeholder="18.231.10.5"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={value}
                  onChange={event => {
                    setValue(event.target.value);
                    setSubmitted(false);
                  }}
                />
              </InputGroup>

              <Flex align="center" gap="1.5" minH="5" fontSize="sm">
                {parsed && (
                  <>
                    <Icon color="green.300">
                      <RiCheckboxCircleFill />
                    </Icon>
                    <Text color="gray.300">
                      Servidor em <Mono>{formatServerAddress(parsed)}</Mono>
                    </Text>
                  </>
                )}
                {invalid && (
                  <>
                    <Icon color="red.300">
                      <RiErrorWarningFill />
                    </Icon>
                    <Text color="red.300">
                      {typed ? 'Esse endereço não é válido.' : 'Informe o endereço.'} Use o IP público, com ou sem a
                      porta.
                    </Text>
                  </>
                )}
                {!parsed && !invalid && (
                  <Text color="gray.500">
                    Aceita o IP, o IP com a porta ou a linha <Mono>connect</Mono> inteira.
                  </Text>
                )}
              </Flex>
            </Field.Root>

            <Flex gap="2" direction={{ base: 'column-reverse', sm: 'row' }} justify="flex-end">
              {onCancel && (
                <Button variant="ghost" onClick={onCancel}>
                  Cancelar
                </Button>
              )}
              <Button type="submit" colorPalette="blue" flex={replacing ? undefined : '1'}>
                Conectar
                <Icon>
                  <RiArrowRightLine />
                </Icon>
              </Button>
            </Flex>
          </Stack>
        </form>
      </Stack>

      <Flex
        align="center"
        justify="center"
        gap="2"
        px="6"
        py="3"
        borderTopWidth="1px"
        borderColor="gray.800"
        color="gray.500"
        fontSize="xs"
      >
        <Icon>
          <RiLockLine />
        </Icon>
        <Text>O endereço fica salvo só neste navegador.</Text>
      </Flex>
    </Card>
  );
}
