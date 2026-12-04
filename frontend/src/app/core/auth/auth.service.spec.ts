import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { User, UserRole } from './auth.models';
import { AuthService } from './auth.service';

const LOGIN_URL = `${environment.apiUrl}/auth/login`;
const ME_URL = `${environment.apiUrl}/auth/me`;
const REGISTER_APPLICANT_URL = `${environment.apiUrl}/auth/register-applicant`;
const TOKEN_KEY = 'talentflow.token';
const FAKE_TOKEN = 'abc';
const VALID_PASSWORD = 'Manager123!';
const WRONG_PASSWORD = 'wrong-password';
const LOGIN_ERROR = { error: 'Invalid email or password' };
const UNAUTHORIZED = { status: 401, statusText: 'Unauthorized' };

const manager: User = {
  id: 1,
  email: 'manager@talentflow.dev',
  first_name: 'Maria',
  last_name: 'Santos',
  role: UserRole.MANAGER,
  created_at: '2026-10-16T00:00:00Z',
};

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'login', children: [] },
          { path: 'careers', children: [] },
        ]),
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  function signIn(user: User = manager): void {
    auth.login({ email: user.email, password: VALID_PASSWORD }).subscribe();
    http.expectOne(LOGIN_URL).flush({ token: FAKE_TOKEN, user });
  }

  it('restores a refreshed session with one request for all callers', () => {
    localStorage.setItem(TOKEN_KEY, FAKE_TOKEN);
    const restored = TestBed.runInInjectionContext(() => new AuthService());
    const answers: boolean[] = [];
    // Two guards and the careers header ask at the same time.
    for (let i = 0; i < 3; i++) {
      restored
        .restoreSession()
        .subscribe((isSignedIn: boolean) => answers.push(isSignedIn));
    }

    http.expectOne(ME_URL).flush(manager);

    expect(answers).toEqual([true, true, true]);
    expect(restored.user()).toEqual(manager);
  });

  it('saves the token after login', () => {
    signIn();

    expect(auth.token()).toBe(FAKE_TOKEN);
  });

  it('keeps the token in localStorage after login', () => {
    signIn();

    expect(localStorage.getItem(TOKEN_KEY)).toBe(FAKE_TOKEN);
  });

  it('clears the token on logout', () => {
    signIn();

    auth.logout();

    expect(auth.token()).toBeFalsy();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('does not save a token when login fails', () => {
    auth
      .login({ email: manager.email, password: WRONG_PASSWORD })
      .subscribe({ error: () => undefined });
    http.expectOne(LOGIN_URL).flush(LOGIN_ERROR, UNAUTHORIZED);

    expect(auth.token()).toBeFalsy();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('sends a signed-in applicant to /careers on logout', () => {
    signIn({ ...manager, role: UserRole.APPLICANT });

    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    auth.logout();

    expect(navigate).toHaveBeenCalledWith(['/careers'], {});
  });

  it('registers an applicant without a role in the request body', () => {
    const body = {
      email: 'ana@example.com',
      password: 'Password123',
      first_name: 'Ana',
      last_name: 'Cruz',
      accepted_privacy: true,
    };
    auth.registerApplicant(body).subscribe();

    const req = http.expectOne(REGISTER_APPLICANT_URL);
    expect(req.request.body).toEqual(body);
    req.flush({
      message: 'Account created successfully.',
      user: { ...manager, role: UserRole.APPLICANT },
    });
  });

  it('keeps the new token after changing the password', () => {
    signIn();
    auth.changePassword('OldPass123', 'NewPass123').subscribe();
    http
      .expectOne(`${environment.apiUrl}/auth/change-password`)
      .flush({ message: 'Password changed.', token: 'fresh-token' });

    expect(auth.token()).toBe('fresh-token');
    expect(localStorage.getItem(TOKEN_KEY)).toBe('fresh-token');
  });

  it('knows when the email is confirmed, after re-reading the user', () => {
    signIn();
    expect(auth.isEmailConfirmed()).toBe(false);
    auth.refreshUser().subscribe();
    http
      .expectOne(ME_URL)
      .flush({ ...manager, email_verified_at: '2026-12-04T00:00:00Z' });
    expect(auth.isEmailConfirmed()).toBe(true);
  });
});
