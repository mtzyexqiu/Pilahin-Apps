import { useRef } from 'react';

// Menentukan arah animasi perpindahan halaman/tab:
// 'forward' bila pindah ke item yang urutannya lebih kanan, 'back' bila ke kiri.
export function useSlideDirection<T>(order: readonly T[], current: T): 'forward' | 'back' {
  const prevRef = useRef<T>(current);
  const dirRef = useRef<'forward' | 'back'>('forward');

  if (prevRef.current !== current) {
    dirRef.current = order.indexOf(current) >= order.indexOf(prevRef.current) ? 'forward' : 'back';
    prevRef.current = current;
  }
  return dirRef.current;
}