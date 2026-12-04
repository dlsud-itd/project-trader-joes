import { Validators } from '@angular/forms';

/** The same rules the API checks for every new password. */
export const NEW_PASSWORD_VALIDATORS = [
  Validators.required,
  Validators.minLength(8),
  Validators.maxLength(72),
  Validators.pattern(/(?=.*[A-Za-z])(?=.*\d)/),
];

export const NEW_PASSWORD_HINT =
  'At least 8 characters, with a letter and a number.';
