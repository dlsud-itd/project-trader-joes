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

  const callAndAnswer401 = (error: string) => {
    client.get(URL).subscribe({ error: () => undefined });
    const req = http.expectOne(URL);
    expect(req.request.headers.get('Authorization')).toBe('Bearer abc');
    req.flush({ error }, { status: 401, statusText: 'Unauthorized' });
  };

  it('signs out with "expired" when the session runs out', () => {
    callAndAnswer401('Your session has expired. Sign in again.');
    expect(logout).toHaveBeenCalledWith(LogoutReason.EXPIRED);
  });

  it('signs out with "turned off" when a manager turned the account off', () => {
    callAndAnswer401('This account is turned off. Ask a recruitment manager.');
    expect(logout).toHaveBeenCalledWith(LogoutReason.TURNED_OFF);
  });
});
