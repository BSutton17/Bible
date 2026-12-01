import { useEffect, useRef, useState } from 'react';

import { useAuth } from './AuthProvider';

/**
 * Google sign-in.
 *
 * Uses Google Identity Services, which returns a signed ID token directly
 * instead of sending the reader through a redirect. Nothing is stored in
 * JavaScript — the token goes straight to the server, which verifies it and
 * replies with an httpOnly cookie.
 *
 * The script is loaded on demand rather than in index.html so a signed-out
 * reader who never clicks sign in is not made to download Google's SDK, and so
 * the app works with the network unavailable.
 */

const GIS_SRC = 'https://accounts.google.com/gsi/client';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: {
            client_id: string;
            callback: (response: { credential: string }) => void;
          }) => void;
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

function loadGis(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();

  const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Google sign-in failed to load')));
    });
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google sign-in failed to load'));
    document.head.appendChild(script);
  });
}

export function SignInButton() {
  const { enabled, googleClientId, signIn } = useAuth();
  const target = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !googleClientId || !target.current) return;
    let cancelled = false;

    void (async () => {
      try {
        await loadGis();
        if (cancelled || !target.current || !window.google) return;

        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (response) => {
            void signIn(response.credential).catch((signInError: unknown) => {
              setError(
                signInError instanceof Error ? signInError.message : 'Could not sign you in.',
              );
            });
          },
        });

        window.google.accounts.id.renderButton(target.current, {
          type: 'standard',
          theme: 'outline',
          size: 'medium',
          text: 'signin',
          shape: 'pill',
        });
      } catch {
        if (!cancelled) setError('Google sign-in is unavailable right now.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, googleClientId, signIn]);

  if (!enabled) return null;
  if (error) return <span className="auth__error">{error}</span>;
  return <div ref={target} className="auth__button" />;
}

export function AccountMenu() {
  const { user, loading, signOut } = useAuth();

  if (loading) return null;
  if (!user) return <SignInButton />;

  return (
    <div className="auth">
      {user.picture && <img className="auth__avatar" src={user.picture} alt="" width={28} height={28} />}
      <span className="auth__name">{user.name}</span>
      <button type="button" className="auth__signout" onClick={() => void signOut()}>
        Sign out
      </button>
    </div>
  );
}
