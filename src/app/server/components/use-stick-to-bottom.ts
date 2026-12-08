import { type RefObject, useCallback, useEffect, useRef } from 'react';

const BOTTOM_TOLERANCE_PX = 24;

/**
 * Mantém uma lista de log rolada no fim quando chegam linhas, mas só se o usuário já estava no fim:
 * quem rolou para cima para ler não é puxado de volta.
 *
 * `lastKey` identifica a última linha (muda a cada linha nova); `enabled` desliga a rolagem (pausa, filtro).
 */
export function useStickToBottom(
  ref: RefObject<HTMLDivElement | null>,
  lastKey: number | string | undefined,
  enabled = true
) {
  const atBottomRef = useRef(true);

  const onScroll = useCallback(() => {
    const element = ref.current;

    if (element) {
      atBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight <= BOTTOM_TOLERANCE_PX;
    }
  }, [ref]);

  /** Volta a acompanhar o fim (ex.: depois de enviar um comando). */
  const stick = useCallback(() => {
    atBottomRef.current = true;
  }, []);

  useEffect(() => {
    const element = ref.current;

    if (!element || !enabled || lastKey === undefined || !atBottomRef.current) {
      return;
    }

    element.scrollTop = element.scrollHeight;
  }, [ref, lastKey, enabled]);

  return { onScroll, stick };
}
