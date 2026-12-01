import type { User } from '@bible/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api } from '../api/client';

/**
 * Who is signed in.
 *
 * The session itself lives in an httpOnly cookie the browser attaches
 * automatically — this context holds only the display information, so there is
 * no token in JavaScript for a script on the page to steal. Signing out is a
 * server call rather than clearing local state, because state is not what
 * authenticated anyone.
 */

interface AuthValue {
  user: User | null;
  /** Undefined while the first /me call is still in flight. */
  loading: boolean;
  /** False when the server has no Google client configured. */
  enabled: boolean;
  googleClientId: string | null;
  signIn: (credential: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const [config, me] = await Promise.all([
          api.authConfig(controller.signal),
          api.me(controller.signal),
        ]);
        if (controller.signal.aborted) return;
        setEnabled(config.enabled);
        setGoogleClientId(config.googleClientId);
        setUser(me.user);
      } catch {
        // Sign-in being unavailable must never stop someone reading, so a
        // failure here leaves the app signed out rather than broken.
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, []);

  const signIn = useCallback(async (credential: string) => {
    const { user: signedIn } = await api.signInWithGoogle(credential);
    setUser(signedIn);
  }, []);

  const signOut = useCallback(async () => {
    await api.signOut();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, enabled, googleClientId, signIn, signOut }),
    [user, loading, enabled, googleClientId, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
