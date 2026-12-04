import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ConfirmEmail } from './confirm-email';
import { ForgotPassword } from './forgot-password';
import { ResetPassword } from './reset-password';

const AUTH = `${environment.apiUrl}/auth`;

function setUp<T>(component: Type<T>) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
    ],
  });
  const fixture: ComponentFixture<T> = TestBed.createComponent(component);
  const http = TestBed.inject(HttpTestingController);
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const type = (id: string, value: string) => {
    const input = el().querySelector(`#${id}`) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const submit = () => {
    el().querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  };
  return { fixture, http, text, type, submit };
}

describe('Forgot password page', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('sends the email and shows the same answer either way', () => {
    const { fixture, http, text, type, submit } = setUp(ForgotPassword);
    fixture.componentRef.setInput('email', 'ana@example.com');
    fixture.detectChanges();
    expect(
      (fixture.nativeElement.querySelector('#email') as HTMLInputElement).value,
    ).toBe('ana@example.com');

    type('email', 'ana@example.com');
    submit();
    const req = http.expectOne(`${AUTH}/forgot-password`);
    expect(req.request.body).toEqual({ email: 'ana@example.com' });
    req.flush({
      message: 'If that email has a TalentFlow account, we sent it a link.',
    });
    fixture.detectChanges();
    expect(text()).toContain('we sent it a link');
  });

  it('points back to the staff sign-in when it came from there', () => {
    const { fixture } = setUp(ForgotPassword);
    fixture.componentRef.setInput('from', 'staff');
    fixture.detectChanges();
    const back = fixture.nativeElement.querySelector(
      '.tf-solo__foot a',
    ) as HTMLAnchorElement;
    expect(back.getAttribute('href')).toBe('/login');
  });
});

describe('Reset password page', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('says the link is broken when the code is missing', () => {
    const { fixture, text } = setUp(ResetPassword);
    fixture.detectChanges();
    expect(text()).toContain("It's missing its code.");
  });

  it('checks the password rules before sending', () => {
    const { fixture, http, type, submit } = setUp(ResetPassword);
    fixture.componentRef.setInput('token', 'abc');
    fixture.detectChanges();
    type('password', 'short');
    submit();
    http.expectNone(`${AUTH}/reset-password`);
  });

  it('saves the new password with the code from the link', () => {
    const { fixture, http, text, type, submit } = setUp(ResetPassword);
    fixture.componentRef.setInput('token', 'abc');
    fixture.detectChanges();
    type('password', 'NewPass123');
    submit();
    const req = http.expectOne(`${AUTH}/reset-password`);
    expect(req.request.body).toEqual({ token: 'abc', password: 'NewPass123' });
    req.flush({ message: 'ok' });
    fixture.detectChanges();
    expect(text()).toContain('Password changed');
    // Applicants only see their own sign-in.
    expect(text()).not.toContain('Staff');
    const signIn = fixture.nativeElement.querySelector('.tf-solo__actions a');
    expect(signIn.getAttribute('href')).toBe('/careers/login');
  });

  it('sends staff to the staff sign-in when done', () => {
    const { fixture, http, type, submit } = setUp(ResetPassword);
    fixture.componentRef.setInput('token', 'abc');
    fixture.componentRef.setInput('from', 'staff');
    fixture.detectChanges();
    type('password', 'NewPass123');
    submit();
    http.expectOne(`${AUTH}/reset-password`).flush({ message: 'ok' });
    fixture.detectChanges();
    const signIn = fixture.nativeElement.querySelector('.tf-solo__actions a');
    expect(signIn.getAttribute('href')).toBe('/login');
  });

  it('shows why an old link failed, with a way to get a new one', () => {
    const { fixture, http, text, type, submit } = setUp(ResetPassword);
    fixture.componentRef.setInput('token', 'old');
    fixture.detectChanges();
    type('password', 'NewPass123');
    submit();
    http
      .expectOne(`${AUTH}/reset-password`)
      .flush(
        { error: 'This reset link has expired or was already used.' },
        { status: 400, statusText: 'Bad Request' },
      );
    fixture.detectChanges();
    expect(text()).toContain('expired or was already used');
    expect(text()).toContain('Ask for a new link');
  });
});

describe('Confirm email page', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('confirms the email as soon as it opens', () => {
    const { fixture, http, text } = setUp(ConfirmEmail);
    fixture.componentRef.setInput('token', 'abc');
    fixture.detectChanges();
    expect(text()).toContain('Confirming');
    const req = http.expectOne(`${AUTH}/confirm-email`);
    expect(req.request.body).toEqual({ token: 'abc' });
    req.flush({ message: 'Email confirmed.' });
    fixture.detectChanges();
    expect(text()).toContain('You can apply for roles now.');
  });

  it('says when the link has expired', () => {
    const { fixture, http, text } = setUp(ConfirmEmail);
    fixture.componentRef.setInput('token', 'old');
    fixture.detectChanges();
    http
      .expectOne(`${AUTH}/confirm-email`)
      .flush(
        { error: 'This confirmation link has expired or is not valid.' },
        { status: 400, statusText: 'Bad Request' },
      );
    fixture.detectChanges();
    expect(text()).toContain('has expired');
  });

  it('says when the link has no code, without calling the API', () => {
    const { fixture, text } = setUp(ConfirmEmail);
    fixture.detectChanges();
    expect(text()).toContain('missing its code');
  });
});
