import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  catchError,
  finalize,
  map,
  Observable,
  of,
  shareReplay,
  tap,
} from 'rxjs';
import { environment } from '../../../environments/environment';
import { AppPath } from '../app-paths';
import {
  LoginRequest,
  LoginResponse,
  LogoutReason,
  RegisterApplicantRequest,
  RegisterRequest,
  RegisterResponse,
  User,
  UserRole,
} from './auth.models';

const TOKEN_KEY = 'talentflow.token';

/**
 * Holds the signed-in user and token.
 * The token is kept in localStorage so a page refresh keeps the session.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly api = `${environment.apiUrl}/auth`;

  private readonly _user = signal<User | null>(null);
  private readonly _token = signal<string | null>(readToken());
  /** The /auth/me check in progress, shared by everyone who asks. */
  private restoring: Observable<boolean> | null = null;

  readonly user = this._user.asReadonly();
  readonly isAuthenticated = computed(() => this._user() !== null);
  readonly fullName = computed(() => {
    const user = this._user();
    return user ? `${user.first_name} ${user.last_name}` : '';
  });

  token(): string | null {
    return this._token();
  }

  hasRole(...roles: UserRole[]): boolean {
    const user = this._user();
    return !!user && roles.includes(user.role);
  }

  /** Signs in and keeps the token. Emits the signed-in user. */
  login(credentials: LoginRequest): Observable<User> {
    return this.http.post<LoginResponse>(`${this.api}/login`, credentials).pipe(
      tap((res: LoginResponse) => {
        this.setToken(res.token);
        this._user.set(res.user);
      }),
      map((res: LoginResponse) => res.user),
    );
  }

  /** Creates a staff account. Managers only. */
  register(body: RegisterRequest): Observable<RegisterResponse> {
    return this.http.post<RegisterResponse>(`${this.api}/register`, body);
  }

  /** An applicant creates their own account from the careers site. */
  registerApplicant(
    body: RegisterApplicantRequest,
  ): Observable<{ message: string }> {
    // The same answer whether or not the email already has an account.
    return this.http.post<{ message: string }>(
      `${this.api}/register-applicant`,
      body,
    );
  }

  /** Emails a reset link if the account exists; answers the same either way. */
  forgotPassword(email: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.api}/forgot-password`, {
      email,
    });
  }

  /** Sets a new password with the token from the reset email. */
  resetPassword(
    token: string,
    password: string,
  ): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.api}/reset-password`, {
      token,
      password,
    });
  }

  /**
   * The signed-in user changes their own password. The API signs out every
   * other device and sends this one a new token, kept here.
   */
  changePassword(
    current_password: string,
    new_password: string,
  ): Observable<{ message: string }> {
    return this.http
      .post<{ message: string; token?: string }>(
        `${this.api}/change-password`,
        {
          current_password,
          new_password,
        },
      )
      .pipe(
        tap((res) => {
          if (res.token) this.setToken(res.token);
        }),
        map(({ message }) => ({ message })),
      );
  }

  /** The signed-in user fixes their own name; the header updates too. */
  updateProfile(name: {
    first_name: string;
    last_name: string;
  }): Observable<User> {
    return this.http
      .patch<User>(`${this.api}/me`, name)
      .pipe(tap((user: User) => this._user.set(user)));
  }

  /** Confirms an email with the token from the confirmation email. */
  confirmEmail(token: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.api}/confirm-email`, {
      token,
    });
  }

  /** Emails the signed-in user a new confirmation link. */
  resendConfirmation(): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(
      `${this.api}/resend-confirmation`,
      {},
    );
  }

  /** True once the signed-in user's email is confirmed. */
  readonly isEmailConfirmed = computed(() => !!this._user()?.email_verified_at);

  /**
   * Re-reads the signed-in user, e.g. after they confirmed their email in
   * another tab. Emits whether it worked.
   */
  refreshUser(): Observable<boolean> {
    if (!this._token()) return of(false);
    return this.http.get<User>(`${this.api}/me`).pipe(
      tap((user: User) => this._user.set(user)),
      map(() => true),
      catchError(() => of(false)),
    );
  }

  /**
   * Restores the session after a page refresh by asking the API who the
   * token belongs to. Emits false if there is no token or it is no longer
   * valid. Guards and the careers header all ask on a page load, so they
   * share one request instead of each sending their own.
   */
  restoreSession(): Observable<boolean> {
    if (this._user()) return of(true);
    if (!this._token()) return of(false);
    this.restoring ??= this.http.get<User>(`${this.api}/me`).pipe(
      tap((user: User) => this._user.set(user)),
      map(() => true),
      catchError(() => {
        this.clear();
        return of(false);
      }),
      finalize(() => (this.restoring = null)),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    return this.restoring;
  }

  /**
   * Tokens are stateless, so signing out only clears them on this device.
   * Applicants go back to the careers site; staff go to the staff login.
   */
  logout(reason?: LogoutReason): void {
    const destination = this.hasRole(UserRole.APPLICANT)
      ? AppPath.CAREERS
      : AppPath.LOGIN;
    this.clear();
    void this.router.navigate(
      [destination],
      reason ? { queryParams: { reason } } : {},
    );
  }

  private setToken(token: string): void {
    this._token.set(token);
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      // Storage can be blocked (private mode); the session then lasts
      // until refresh.
    }
  }

  private clear(): void {
    this._token.set(null);
    this._user.set(null);
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Storage can be blocked; nothing to remove then.
    }
  }
}

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
