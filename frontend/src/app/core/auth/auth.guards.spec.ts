import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  provideRouter,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { firstValueFrom, isObservable, Observable, of, tap } from 'rxjs';
import {
  applicantGuard,
  authGuard,
  guestGuard,
  homeGuard,
  roleGuard,
  staffGuard,
} from './auth.guards';
import { UserRole } from './auth.models';
import { AuthService } from './auth.service';

const TEAM_URL = '/team';
const DENIED_URL = '/dashboard?denied=1';
const LOGIN_URL = '/login?returnUrl=%2Fteam';
const MY_APPLICATIONS_URL = '/careers/applications';
const APPLICANT_LOGIN_URL =
  '/careers/login?returnUrl=%2Fcareers%2Fapplications';

const route = {} as ActivatedRouteSnapshot;

/** Sets up TestBed with a fake AuthService for a role (or nobody). */
function signedInAs(role: UserRole | null): void {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: AuthService,
        useValue: {
          hasRole: (...roles: UserRole[]): boolean =>
            role !== null && roles.includes(role),
          restoreSession: (): Observable<boolean> => of(role !== null),
        },
      },
    ],
  });
}

/** Runs a guard and waits for its answer, whatever form it takes. */
async function runGuard(
  guard: CanActivateFn,
  url: string = TEAM_URL,
): Promise<unknown> {
  const state = { url } as RouterStateSnapshot;
  const result = TestBed.runInInjectionContext(() => guard(route, state));
  return isObservable(result) ? firstValueFrom(result) : result;
}

function urlOf(result: unknown): string {
  return TestBed.inject(Router).serializeUrl(result as UrlTree);
}

describe('roleGuard', () => {
  it('lets a manager open /team', async () => {
    signedInAs(UserRole.MANAGER);

    const result = await runGuard(roleGuard(UserRole.MANAGER));

    expect(result).toBe(true);
  });

  it('sends a recruiter to /dashboard?denied=1', async () => {
    signedInAs(UserRole.RECRUITER);

    const result = await runGuard(roleGuard(UserRole.MANAGER));

    expect(result).toBeInstanceOf(UrlTree);
    expect(urlOf(result)).toBe(DENIED_URL);
  });
});

describe('authGuard', () => {
  it('sends a signed-out visitor to login', async () => {
    signedInAs(null);

    const result = await runGuard(authGuard);

    expect(urlOf(result)).toBe(LOGIN_URL);
  });
});

describe('staffGuard', () => {
  it('lets a recruiter into the staff area', async () => {
    signedInAs(UserRole.RECRUITER);

    const result = await runGuard(staffGuard);

    expect(result).toBe(true);
  });

  it('sends an applicant to the careers site instead', async () => {
    signedInAs(UserRole.APPLICANT);

    const result = await runGuard(staffGuard);

    expect(result).toBeInstanceOf(UrlTree);
    expect(urlOf(result)).toBe('/careers');
  });

  it('waits for the session after a page refresh before checking', async () => {
    // The user is only known once restoreSession() has answered.
    let role: UserRole | null = null;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            hasRole: (...roles: UserRole[]): boolean =>
              role !== null && roles.includes(role),
            restoreSession: (): Observable<boolean> =>
              of(true).pipe(
                tap(() => {
                  role = UserRole.MANAGER;
                }),
              ),
          },
        },
      ],
    });

    const result = await runGuard(staffGuard);

    expect(result).toBe(true);
  });
});

describe('guestGuard', () => {
  it('lets a signed-out visitor through', async () => {
    signedInAs(null);

    const result = await runGuard(guestGuard);

    expect(result).toBe(true);
  });

  it('sends a signed-in applicant to /careers, not /dashboard', async () => {
    signedInAs(UserRole.APPLICANT);

    const result = await runGuard(guestGuard);

    expect(urlOf(result)).toBe('/careers');
  });

  it('sends a signed-in manager to /dashboard', async () => {
    signedInAs(UserRole.MANAGER);

    const result = await runGuard(guestGuard);

    expect(urlOf(result)).toBe('/dashboard');
  });
});

describe('applicantGuard', () => {
  it('lets a signed-in applicant through', async () => {
    signedInAs(UserRole.APPLICANT);

    const result = await runGuard(applicantGuard, MY_APPLICATIONS_URL);

    expect(result).toBe(true);
  });

  it('sends a signed-out visitor to the applicant sign-in', async () => {
    signedInAs(null);

    const result = await runGuard(applicantGuard, MY_APPLICATIONS_URL);

    expect(urlOf(result)).toBe(APPLICANT_LOGIN_URL);
  });

  it('sends staff to their dashboard', async () => {
    signedInAs(UserRole.MANAGER);

    const result = await runGuard(applicantGuard, MY_APPLICATIONS_URL);

    expect(urlOf(result)).toBe('/dashboard');
  });
});

describe('homeGuard', () => {
  it('sends a signed-out visitor to the careers site', async () => {
    signedInAs(null);
    expect(urlOf(await runGuard(homeGuard, '/'))).toBe('/careers');
  });

  it('sends a signed-in applicant to the careers site', async () => {
    signedInAs(UserRole.APPLICANT);
    expect(urlOf(await runGuard(homeGuard, '/'))).toBe('/careers');
  });

  it('sends signed-in staff to the dashboard', async () => {
    signedInAs(UserRole.RECRUITER);
    expect(urlOf(await runGuard(homeGuard, '/'))).toBe('/dashboard');
  });
});
