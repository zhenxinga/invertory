import { useEffect, useState } from 'react';
import axios from 'axios';

export interface LocalUserProfile {
  id: string;
  name: string;
  roles: string[];
}

const fallback: LocalUserProfile = { id: '', name: '\u672a\u8ba4\u8bc1', roles: [] };

export function useLocalUserProfile(): LocalUserProfile {
  const [user, setUser] = useState(fallback);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      axios.get<{ user: { userId: string; userName: string; roles: string[] } | null }>('/api/local-auth/session', { withCredentials: true, headers: { 'Cache-Control': 'no-cache' } })
        .then(({ data }) => { if (active) setUser(data.user ? { id: data.user.userId, name: data.user.userName, roles: data.user.roles } : fallback); })
        .catch(() => { if (active) setUser(fallback); });
    };
    window.addEventListener('local-auth-changed', refresh);
    axios.get<{ user: { userId: string; userName: string; roles: string[] } | null }>('/api/local-auth/session', { withCredentials: true, headers: { 'Cache-Control': 'no-cache' } })
      .then(({ data }) => {
        if (active && data.user) setUser({ id: data.user.userId, name: data.user.userName, roles: data.user.roles });
      })
      .catch(() => { if (active) setUser(fallback); });
    return () => { active = false; window.removeEventListener('local-auth-changed', refresh); };
  }, []);
  return user;
}
