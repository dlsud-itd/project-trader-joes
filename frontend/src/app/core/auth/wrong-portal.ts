import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';

/**
 * True when the account signed in on the other kind of sign-in page (the
 * API answers 403 after checking the password). The page then links to the
 * right one instead of showing a plain error.
 */
export function isWrongPortal(err: unknown): boolean {
  return (
    err instanceof HttpErrorResponse && err.status === HttpStatusCode.Forbidden
  );
}
