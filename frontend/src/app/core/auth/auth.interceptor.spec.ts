import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { authInterceptor } from './auth.interceptor';
import { LogoutReason } from './auth.models';
import { AuthService } from './auth.service';

const URL = `${environment.apiUrl}/dashboard`;

describe('authInterceptor', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  const logout = vi.fn();

  beforeEach(() => {
    logout.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { token: () => 'abc', logout } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
  });

  afterEach(() => http.verify());

  const callAndAnswer401 = (body: object) => {
    client.get(URL).subscribe({ error: () => undefined });
    const req = http.expectOne(URL);
    expect(req.request.headers.get('Authorization')).toBe('Bearer abc');
    req.flush(body, { status: 401, statusText: 'Unauthorized' });
  };

  it('signs out with "expired" when the session runs out', () => {
    callAndAnswer401({ error: 'Your session has expired.', reason: 'expired' });
    expect(logout).toHaveBeenCalledWith(LogoutReason.EXPIRED);
  });

  it('signs out with "turned off" when a manager turned the account off', () => {
    callAndAnswer401({ error: 'Any wording.', reason: 'turned-off' });
    expect(logout).toHaveBeenCalledWith(LogoutReason.TURNED_OFF);
  });

  it('signs out with "password changed" after a change on another device', () => {
    callAndAnswer401({ error: 'Any wording.', reason: 'password-changed' });
    expect(logout).toHaveBeenCalledWith(LogoutReason.PASSWORD_CHANGED);
  });

  it('counts a missing or unknown reason as expired', () => {
    callAndAnswer401({ error: 'This account is turned off.' });
    expect(logout).toHaveBeenLastCalledWith(LogoutReason.EXPIRED);
    callAndAnswer401({ error: 'Something.', reason: 'nonsense' });
    expect(logout).toHaveBeenLastCalledWith(LogoutReason.EXPIRED);
  });
});
