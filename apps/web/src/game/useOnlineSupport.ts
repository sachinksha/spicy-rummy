import { useCallback, useEffect, useState } from 'react';
import { onlineSupport, type OnlineSupport } from './online.ts';

/**
 * Whether this site can host online rooms: null while it's still asking the server. While the
 * answer is no, it asks again when the network or the page comes back, and on `retry`.
 */
export function useOnlineSupport(): [OnlineSupport | null, retry: () => void] {
  const [support, setSupport] = useState<OnlineSupport | null>(null);
  const retry = useCallback(() => void onlineSupport().then(setSupport), []);
  useEffect(retry, [retry]);
  const missing = support?.available === false;
  useEffect(() => {
    if (!missing) return;
    const back = () => document.visibilityState === 'visible' && retry();
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [missing, retry]);
  return [support, retry];
}
