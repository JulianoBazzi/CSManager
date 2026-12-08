'use client';

import {
  AspectRatio,
  Box,
  chakra,
  Flex,
  Icon,
  Image,
  Input,
  InputGroup,
  SimpleGrid,
  Spinner,
  Text,
} from '@chakra-ui/react';
import { type ReactNode, type Ref, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { RiMap2Line, RiSearchLine } from 'react-icons/ri';

import { cs2OfficialMaps, getOfficialMapCover, getOfficialMapIcon } from '~/assets/cs2Maps';
import { Modal, ModalBody, type ModalHandle } from '~/components/Form/Modal';
import { filterOfficialMaps, filterWorkshopItems, type IWorkshopItem } from '~/utils/workshopCover';

// Comandos do próprio CS2, para o seletor funcionar mesmo sem o plugin.
const OFFICIAL_MAP_COMMAND = 'map';
const WORKSHOP_MAP_COMMAND = 'host_workshop_map';

export type ServerMapsModalHandle = {
  onOpenModal: () => void;
};

interface IServerMapsModalProps {
  /** Mapas da coleção da Workshop do servidor; undefined enquanto carrega ou se o servidor não usa Workshop. */
  workshopMaps?: IWorkshopItem[];
  isLoading: boolean;
  error?: Error | null;
  /** Mapa escolhido: o comando pronto para enviar e o nome do mapa para a confirmação. */
  onSelect: (command: string, title: string) => void;
  ref?: Ref<ServerMapsModalHandle>;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text mb="2" color="gray.400" fontSize="xs" fontWeight="semibold" textTransform="uppercase" letterSpacing="wide">
      {children}
    </Text>
  );
}

interface IMapTileProps {
  title: string;
  /** Linha de baixo em fonte de código: nome do arquivo (Valve) ou ID (Workshop). */
  code: string;
  image: string;
  /** Emblema do mapa sobre a capa (só os da Valve têm). */
  icon?: string;
  onClick: () => void;
}

function MapTile({ title, code, image, icon, onClick }: IMapTileProps) {
  return (
    <chakra.button
      type="button"
      textAlign="left"
      overflow="hidden"
      bg="gray.950"
      borderWidth="1px"
      borderColor="gray.800"
      borderRadius="lg"
      cursor="pointer"
      transition="border-color 0.15s"
      _hover={{ borderColor: 'blue.400' }}
      _focusVisible={{ borderColor: 'blue.400', outline: 'none' }}
      onClick={onClick}
    >
      <AspectRatio ratio={16 / 9} bg="gray.800">
        <Box>
          <Icon position="absolute" fontSize="2xl" color="gray.600">
            <RiMap2Line />
          </Icon>
          <Image
            src={image}
            alt=""
            position="relative"
            boxSize="full"
            objectFit="cover"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
          {icon && (
            <Image
              src={icon}
              alt=""
              position="absolute"
              left="2"
              bottom="2"
              boxSize="10"
              objectFit="contain"
              filter="drop-shadow(0 1px 3px rgba(0, 0, 0, 0.7))"
              loading="lazy"
            />
          )}
        </Box>
      </AspectRatio>
      <Box px="3" py="2">
        <Text fontWeight="semibold" fontSize="sm" lineClamp={1} title={title}>
          {title}
        </Text>
        <Text color="gray.500" fontFamily="mono" fontSize="xs">
          {code}
        </Text>
      </Box>
    </chakra.button>
  );
}

export function ServerMapsModal({ workshopMaps, isLoading, error, onSelect, ref }: IServerMapsModalProps) {
  const modalRef = useRef<ModalHandle>(null);
  const [search, setSearch] = useState('');
  const official = useMemo(() => filterOfficialMaps(cs2OfficialMaps, search), [search]);
  const workshop = useMemo(() => filterWorkshopItems(workshopMaps ?? [], search), [workshopMaps, search]);

  useImperativeHandle(
    ref,
    () => ({
      onOpenModal: () => {
        setSearch('');
        modalRef.current?.onOpenModal();
      },
    }),
    []
  );

  function select(command: string, title: string) {
    modalRef.current?.onCloseModal();
    onSelect(command, title);
  }

  function selectFirst() {
    if (official.length > 0) {
      select(`${OFFICIAL_MAP_COMMAND} ${official[0].name}`, official[0].title);
    } else if (workshop.length > 0) {
      select(`${WORKSHOP_MAP_COMMAND} ${workshop[0].id}`, workshop[0].title);
    }
  }

  let workshopNote: string | null = null;

  if (error) {
    workshopNote = error.message;
  } else if (!isLoading && !workshopMaps?.length) {
    workshopNote = 'Nenhum mapa encontrado na coleção da Workshop deste servidor.';
  }

  const nothingFound = !isLoading && official.length === 0 && workshop.length === 0 && !!search.trim();

  return (
    <Modal title="Mapas" ref={modalRef} size="xl" scrollBehavior="inside" closeOnInteractOutside>
      <ModalBody pt="0">
        <Box position="sticky" top="0" zIndex="1" bg="gray.900" pb="3">
          <InputGroup
            startElement={
              <Icon color="gray.500">
                <RiSearchLine />
              </Icon>
            }
          >
            <Input
              autoFocus
              aria-label="Buscar mapa"
              placeholder="Buscar pelo nome ou ID…"
              value={search}
              onChange={event => setSearch(event.target.value)}
              onKeyDown={event => {
                // O modal é um <form>: sem isto o Enter recarregaria a página. Enter escolhe o primeiro da lista.
                if (event.key === 'Enter') {
                  event.preventDefault();
                  selectFirst();
                }
              }}
            />
          </InputGroup>
          <Text mt="2" color="gray.500" fontSize="sm">
            Clique num mapa para trocar. O painel pede confirmação antes de enviar, porque a partida em andamento é
            encerrada.
          </Text>
        </Box>

        {nothingFound && (
          <Text py="8" textAlign="center" color="gray.400">
            Nenhum mapa com esse nome.
          </Text>
        )}

        {official.length > 0 && (
          <Box mb="5">
            <SectionTitle>Oficiais da Valve</SectionTitle>
            <SimpleGrid columns={{ base: 2, md: 3 }} gap="3">
              {official.map(map => (
                <MapTile
                  key={map.name}
                  title={map.title}
                  code={map.name}
                  image={getOfficialMapCover(map)}
                  icon={getOfficialMapIcon(map)}
                  onClick={() => select(`${OFFICIAL_MAP_COMMAND} ${map.name}`, map.title)}
                />
              ))}
            </SimpleGrid>
          </Box>
        )}

        {!nothingFound && (isLoading || workshopNote || workshop.length > 0) && (
          <Box>
            <SectionTitle>Workshop</SectionTitle>
            {isLoading ? (
              <Flex justify="center" py="10">
                <Spinner color="blue.200" />
              </Flex>
            ) : workshopNote ? (
              <Text py="4" color="gray.400" fontSize="sm">
                {workshopNote}
              </Text>
            ) : (
              <SimpleGrid columns={{ base: 2, md: 3 }} gap="3">
                {workshop.map(map => (
                  <MapTile
                    key={map.id}
                    title={map.title}
                    code={map.id}
                    image={map.image}
                    onClick={() => select(`${WORKSHOP_MAP_COMMAND} ${map.id}`, map.title)}
                  />
                ))}
              </SimpleGrid>
            )}
          </Box>
        )}
      </ModalBody>
    </Modal>
  );
}
