import { authErrorMessage } from './auth-errors';

describe('authErrorMessage', () => {
  it('unifica credenciales inválidas sin revelar la cuenta', () => {
    const m = 'Correo o contraseña incorrectos';
    for (const code of ['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password']) {
      expect(authErrorMessage({ code })).toBe(m);
    }
  });

  it('traduce códigos conocidos', () => {
    expect(authErrorMessage({ code: 'auth/network-request-failed' })).toBe('Sin conexión. Revisa tu red');
    expect(authErrorMessage({ code: 'auth/email-already-in-use' })).toContain('Ya existe');
  });

  it('usa un mensaje genérico para lo desconocido', () => {
    const generic = authErrorMessage(new Error('x'));
    expect(authErrorMessage({ code: 'auth/otra-cosa' })).toBe(generic);
    expect(authErrorMessage(null)).toBe(generic);
  });
});
