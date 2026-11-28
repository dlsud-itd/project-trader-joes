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
});
