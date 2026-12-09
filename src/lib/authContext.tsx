import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleAuthProvider } from './firebase.ts';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string | null;
  role: 'admin' | 'analyst' | 'viewer';
  subscriptionTier: 'research' | 'professional' | 'institutional';
  tradingMode: 'analysis_only' | 'paper_trading';
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  // Keep ID token strictly in memory — never in localStorage
  const tokenRef = useRef<string | null>(null);

  const getFreshToken = useCallback(async (user: User | null): Promise<string | null> => {
    if (!user) {
      tokenRef.current = null;
      return null;
    }
    try {
      const tok = await user.getIdToken();
      tokenRef.current = tok;
      return tok;
    } catch {
      return null;
    }
  }, []);

  const authFetch = useCallback(
    async (input: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers ?? {});
      const tok = firebaseUser ? await getFreshToken(firebaseUser) : tokenRef.current;
      if (tok) {
        headers.set('Authorization', `Bearer ${tok}`);
      }
      return fetch(input, { ...init, headers });
    },
    [firebaseUser, getFreshToken]
  );

  const syncProfile = useCallback(async (user: User) => {
    const tok = await getFreshToken(user);
    if (!tok) return;
    try {
      const res = await fetch('/api/account/me', {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { user: UserProfile };
        setProfile(data.user);
      }
    } catch {
      // Non-fatal fallback: keep basic Firebase user
    }
  }, [getFreshToken]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await syncProfile(user);
      } else {
        tokenRef.current = null;
        setProfile(null);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [syncProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      await syncProfile(cred.user);
    } catch (err) {
      const msg = (err as Error).message || 'Google sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    }
  }, [syncProfile]);

  const logout = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    tokenRef.current = null;
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (firebaseUser) await syncProfile(firebaseUser);
  }, [firebaseUser, syncProfile]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        loading,
        authError,
        signInWithGoogle,
        logout,
        refreshProfile,
        authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
