import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** Mínimo 8 caracteres, con al menos una letra y un número. */
export const passwordStrength: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '');
  if (!v) return null; // lo cubre required
  if (v.length < 8) return { minlength: true };
  return /[A-Za-z]/.test(v) && /\d/.test(v) ? null : { weak: true };
};

/** Validador de grupo: password y confirm deben coincidir. Marca el error en el grupo. */
export const passwordsMatch: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const p = group.get('password')?.value;
  const c = group.get('confirm')?.value;
  return c && p !== c ? { mismatch: true } : null;
};
