import { useEffect, useState } from 'react';
import axios from 'axios';

export interface LocalUserProfile {
  id: string;
  name: string;
  roles: string[];
}

const fallback: LocalUserProfile = { id: 'local_user', name: '本地用户', roles: [] };

export function useLocalUserProfile(): LocalUserProfile {
  const [user, setUser] = useState(fallback);
  useEffect(() => {
    let active = true;
    axios.get<{ user: { userId: string; userName: string; roles: string[] } | null }>('/api/local-auth/session', { withCredentials: true, headers: { 'Cache-Control': 'no-cache' } })
      .then(({ data }) => {
        if (active && data.user) setUser({ id: data.user.userId, name: data.user.userName, roles: data.user.roles });
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  return user;
}
