import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { environment } from '../../../environments/environment';
import { User, UserRole } from '../../core/auth/auth.models';
import { Team } from './team';

const USERS_API = `${environment.apiUrl}/users`;
const REGISTER_API = `${environment.apiUrl}/auth/register`;

const maria: User = {
  id: 1,
  email: 'manager@talentflow.dev',
  first_name: 'Maria',
  last_name: 'Santos',
  role: UserRole.MANAGER,
  created_at: '2026-10-01T00:00:00Z',
};

describe('Team page', () => {
  let fixture: ComponentFixture<Team>;
  let http: HttpTestingController;

  const text = () => fixture.nativeElement.textContent as string;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const type = (id: string, value: string) => {
    const input = fixture.debugElement.query(By.css(`#${id}`))
      .nativeElement as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    TestBed.configureTestingModule({
      imports: [Team],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(Team);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('lists the accounts', async () => {
    http.expectOne(USERS_API).flush([maria]);
    await settle();

    expect(text()).toContain('Maria Santos');
  });

  it('shows 20 accounts a page', async () => {
    http.expectOne(USERS_API).flush(
      Array.from({ length: 25 }, (_, i) => ({
        ...maria,
        id: i + 1,
        email: `user${i + 1}@talentflow.dev`,
      })),
    );
    await settle();

    expect(fixture.debugElement.queryAll(By.css('tbody tr'))).toHaveLength(20);
    expect(text()).toContain('Showing 1–20 of 25');
  });

  it('shows the error and loads again on Try again', async () => {
    http
      .expectOne(USERS_API)
      .flush({ error: 'Server down' }, { status: 500, statusText: 'Error' });
    await settle();
    expect(text()).toContain('Server down');

    fixture.debugElement
      .query(By.css('.accounts .tf-alert button'))
      .triggerEventHandler('click');
    http.expectOne(USERS_API).flush([maria]);
    await settle();

    expect(text()).not.toContain('Server down');
    expect(text()).toContain('Maria Santos');
  });

  it('does not accept names made of only spaces', async () => {
    http.expectOne(USERS_API).flush([]);
    await settle();
    type('first_name', ' ');
    type('last_name', ' ');
    type('email', 'rico@talentflow.dev');
    type('password', 'Password123');
    fixture.debugElement.query(By.css('form')).triggerEventHandler('ngSubmit');
    fixture.detectChanges();

    http.expectNone(REGISTER_API);
    expect(text()).toContain('Enter a first name.');
    expect(text()).toContain('Enter a last name.');
  });

  it('creates an account from the dialog and confirms with a toast', async () => {
    http.expectOne(USERS_API).flush([]);
    await settle();
    const dialog = fixture.debugElement.query(By.css('dialog.tf-dialog'))
      .nativeElement as HTMLDialogElement;
    expect(dialog.open).toBe(false);

    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    )
      .find((b) => b.textContent?.includes('New account'))
      ?.click();
    fixture.detectChanges();
    expect(dialog.open).toBe(true);

    type('first_name', 'Rico');
    type('last_name', 'Diaz');
    type('email', 'rico@talentflow.dev');
    type('password', 'Password123');
    fixture.debugElement.query(By.css('form')).triggerEventHandler('ngSubmit');
    http.expectOne(REGISTER_API).flush({
      message: 'User created.',
      user: {
        id: 9,
        first_name: 'Rico',
        last_name: 'Diaz',
        email: 'rico@talentflow.dev',
        role: UserRole.RECRUITER,
        created_at: '2026-12-03T00:00:00Z',
      },
    });
    await settle();

    expect(dialog.open).toBe(false);
    expect(
      fixture.debugElement.query(By.css('.tf-toasts')).nativeElement
        .textContent,
    ).toContain('Account created for Rico Diaz.');
    expect(
      fixture.debugElement.query(By.css('tr.is-new')).nativeElement.textContent,
    ).toContain('rico@talentflow.dev');
  });

  describe('managing accounts', () => {
    const rey: User = {
      ...maria,
      id: 5,
      first_name: 'Rey',
      last_name: 'Cruz',
      email: 'rey@talentflow.dev',
      role: UserRole.RECRUITER,
      is_active: true,
    };
    const el = () => fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      el().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    const click = (b: HTMLElement) => {
      b.click();
      fixture.detectChanges();
    };

    it('edits an account, sending only what changed', async () => {
      http.expectOne(USERS_API).flush([rey]);
      await settle();
      click(button('Edit Rey Cruz'));
      expect(el().querySelector('#form-title')?.textContent).toContain(
        'Edit account',
      );

      type('first_name', 'Reynaldo');
      fixture.debugElement
        .query(By.css('form'))
        .triggerEventHandler('ngSubmit');
      const req = http.expectOne(`${USERS_API}/5`);
      expect(req.request.method).toBe('PATCH');
      // The blank password keeps the old one.
      expect(req.request.body).toEqual({ first_name: 'Reynaldo' });
      req.flush({ message: 'ok', user: { ...rey, first_name: 'Reynaldo' } });
      await settle();

      expect(text()).toContain('Changes saved for Reynaldo Cruz.');
    });

    it('asks before turning an account off', async () => {
      http.expectOne(USERS_API).flush([rey]);
      await settle();
      click(button('Turn off Rey Cruz'));
      expect(text()).toContain('Turn off Rey Cruz?');

      click(el().querySelector<HTMLButtonElement>('.confirm__go')!);
      const req = http.expectOne(`${USERS_API}/5`);
      expect(req.request.body).toEqual({ is_active: false });
      req.flush({ message: 'ok', user: { ...rey, is_active: false } });
      await settle();

      expect(el().querySelector('.status--off')?.textContent).toContain(
        'Turned off',
      );
      expect(text()).toContain('Rey Cruz is turned off.');
    });

    it('explains when an account has activity and cannot be deleted', async () => {
      http.expectOne(USERS_API).flush([rey]);
      await settle();
      click(button('Delete Rey Cruz'));
      click(el().querySelector<HTMLButtonElement>('.confirm__go')!);

      http
        .expectOne(`${USERS_API}/5`)
        .flush(
          { error: 'This account has postings, notes, or ratings.' },
          { status: 409, statusText: 'Conflict' },
        );
      await settle();

      expect(text()).toContain('Rey Cruz');
      expect(el().querySelector('.tf-toasts')?.textContent).toContain(
        'postings, notes, or ratings',
      );
    });
  });
});
