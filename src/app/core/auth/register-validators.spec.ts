import { FormControl, FormGroup } from '@angular/forms';

import { passwordsMatch, passwordStrength } from './register-validators';

describe('validadores de registro', () => {
  it('passwordStrength exige 8 caracteres, letra y número', () => {
    expect(passwordStrength(new FormControl('abc123'))).toEqual({ minlength: true });
    expect(passwordStrength(new FormControl('abcdefgh'))).toEqual({ weak: true });
    expect(passwordStrength(new FormControl('12345678'))).toEqual({ weak: true });
    expect(passwordStrength(new FormControl('abcd1234'))).toBeNull();
  });

  it('passwordsMatch detecta diferencias', () => {
    const g = (p: string, c: string) => new FormGroup({ password: new FormControl(p), confirm: new FormControl(c) });
    expect(passwordsMatch(g('abcd1234', 'abcd1235'))).toEqual({ mismatch: true });
    expect(passwordsMatch(g('abcd1234', 'abcd1234'))).toBeNull();
  });
});
