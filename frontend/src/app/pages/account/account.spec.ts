import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { User, UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { Account } from './account';

const AUTH = `${environment.apiUrl}/auth`;

describe('Account page', () => {
  let fixture: ComponentFixture<Account>;
  let http: HttpTestingController;

  const user = (isConfirmed = true, role = UserRole.APPLICANT): User => ({
    id: 3,
    email: 'paula@example.com',
    first_name: 'Paula',
    last_name: 'Ng',
    role,
    created_at: '2026-11-01T00:00:00Z',
    email_verified_at: isConfirmed ? '2026-11-01T00:00:00Z' : null,
  });

  const open = (isConfirmed = true, role = UserRole.APPLICANT) => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [Account],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService)
      .login({ email: 'paula@example.com', password: 'Password123' })
      .subscribe();
    http
      .expectOne(`${AUTH}/login`)
      .flush({ token: 'abc', user: user(isConfirmed, role) });
    fixture = TestBed.createComponent(Account);
    fixture.detectChanges();
    http.expectOne(`${AUTH}/me`).flush(user(isConfirmed, role));
    fixture.detectChanges();
  };

  const el = (): HTMLElement => fixture.nativeElement;
  const text = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const input = (id: string) =>
    el().querySelector(`#${id}`) as HTMLInputElement;
  const type = (id: string, value: string) => {
    input(id).value = value;
    input(id).dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const submit = (index: number) => {
    el().querySelectorAll('form')[index].dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  };

  afterEach(() => {
    http.verify();
    // The sign-in token must not leak into other test files.
    localStorage.clear();
  });

  it('shows who is signed in, with their name ready to edit', () => {
    open();
    expect(text()).toContain('Paula Ng');
    expect(text()).toContain('Email confirmed');
    expect(text()).toContain('Member since November 2026');
    expect(input('first_name').value).toBe('Paula');
    expect(input('email').readOnly).toBe(true);
  });

  it('saves a new name and updates it everywhere', () => {
    open();
    type('first_name', '  Pauline ');
    submit(0);
    const req = http.expectOne(`${AUTH}/me`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({
      first_name: 'Pauline',
      last_name: 'Ng',
    });
    req.flush({ ...user(), first_name: 'Pauline' });
    fixture.detectChanges();
    expect(TestBed.inject(AuthService).user()?.first_name).toBe('Pauline');
    expect(text()).toContain('Name saved.');
  });

  it('does not send a blank name', () => {
    open();
    type('last_name', '   ');
    submit(0);
    http.expectNone(`${AUTH}/me`);
    expect(text()).toContain('Enter a last name.');
  });

  it('changes the password and clears the form', () => {
    open();
    type('current-password', 'Password123');
    type('new-password', 'NewPass123');
    submit(1);
    const req = http.expectOne(`${AUTH}/change-password`);
    expect(req.request.body).toEqual({
      current_password: 'Password123',
      new_password: 'NewPass123',
    });
    req.flush({ message: 'ok', token: 'fresh' });
    fixture.detectChanges();
    expect(text()).toContain('Other devices have been signed out.');
    expect(input('current-password').value).toBe('');
  });

  it('offers a new confirmation link when the email is not confirmed', () => {
    open(false);
    expect(text()).toContain('Email not confirmed');
    const send = [...el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Send a new link'),
    )!;
    send.click();
    http
      .expectOne(`${AUTH}/resend-confirmation`)
      .flush({ message: 'We sent a new link.' });
    fixture.detectChanges();
    expect(text()).toContain('We sent a new link.');
  });

  it('shows staff their role and what it lets them do', () => {
    open(true, UserRole.RECRUITER);
    expect(text()).toContain('Recruiter');
    expect(text()).toContain('Your access');
    expect(text()).toContain('postings you are assigned to');
    expect(text()).toContain('Ask a Recruitment Manager');
    // Applicant-only parts stay out.
    expect(text()).not.toContain('Your data');
    expect(text()).not.toContain('Email confirmed');
  });

  it('links managers to Team accounts and the Activity log', () => {
    open(true, UserRole.MANAGER);
    const hrefs = [...el().querySelectorAll('.links a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs).toEqual(['/team', '/activity']);
    expect(text()).toContain('Change it from Team accounts.');
  });
});
