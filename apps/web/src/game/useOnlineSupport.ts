import { useEffect, useState } from 'react';
import { onlineSupport, type OnlineSupport } from './online.ts';

/** Whether this site can host online rooms: null while it's still asking the server. */
export function useOnlineSupport(): OnlineSupport | null {
  const [support, setSupport] = useState<OnlineSupport | null>(null);
  useEffect(() => {
    let live = true;
    void onlineSupport().then((s) => live && setSupport(s));
    return () => {
      live = false;
    };
  }, []);
  return support;
}
