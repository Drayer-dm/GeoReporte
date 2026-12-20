import { Injectable, signal } from '@angular/core';
import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';

import { environment } from '../../../environments/environment';

import type { AuthSession, SessionUser } from './auth-session';

function toSessionUser(u: User | null): SessionUser | null {
  return u ? { uid: u.uid, email: u.email, displayName: u.displayName } : null;
}

/** Implementación de la sesión con Firebase Authentication (correo + contraseña). */
@Injectable({ providedIn: 'root' })
export class FirebaseAuthService implements AuthSession {
  private readonly app = initializeApp(environment.firebase);
  // initializeAuth (no getAuth) y sin popupRedirectResolver: en el WebView de Capacitor
  // getAuth puede colgarse o cargar iframes innecesarios.
  private readonly auth = initializeAuth(this.app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  });

  private readonly _ready = signal(false);
  private readonly _user = signal<SessionUser | null>(null);
  readonly ready = this._ready.asReadonly();
  readonly user = this._user.asReadonly();

  constructor() {
    this.auth.languageCode = 'es';
    onAuthStateChanged(this.auth, (u) => {
      this._user.set(toSessionUser(u));
      this._ready.set(true);
    });
  }

  whenReady(): Promise<void> {
    return this.auth.authStateReady();
  }

  async idToken(forceRefresh = false): Promise<string | null> {
    const u = this.auth.currentUser;
    return u ? u.getIdToken(forceRefresh) : null;
  }

  async signIn(email: string, password: string): Promise<void> {
    await signInWithEmailAndPassword(this.auth, email, password);
  }

  async register(name: string, email: string, password: string): Promise<void> {
    const cred = await createUserWithEmailAndPassword(this.auth, email, password);
    await updateProfile(cred.user, { displayName: name });
    // updateProfile no dispara onAuthStateChanged: se refresca el signal a mano
    this._user.set(toSessionUser(this.auth.currentUser));
  }

  async sendPasswordReset(email: string): Promise<void> {
    await sendPasswordResetEmail(this.auth, email);
  }

  async signOut(): Promise<void> {
    await signOut(this.auth);
  }
}
