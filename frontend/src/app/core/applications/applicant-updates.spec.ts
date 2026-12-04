import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import {
  ApplicantUpdates,
  SEEN_STORAGE_PREFIX,
  updateKey,
} from './applicant-updates';
import { ApplicantStatus, MyApplication } from './applications.models';

const MINE_URL = `${environment.apiUrl}/applications/mine`;
const STORAGE_KEY = `${SEEN_STORAGE_PREFIX}3`;

const app = (
  id: number,
  status: ApplicantStatus,
  extra: Partial<MyApplication> = {},
) =>
  ({
    id,
    status,
    can_respond: false,
    next_interview: null,
    ...extra,
  }) as MyApplication;

describe('ApplicantUpdates', () => {
  let updates: ApplicantUpdates;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user: signal({ id: 3 }) } },
      ],
    });
    updates = TestBed.inject(ApplicantUpdates);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  const load = (list: MyApplication[]) => {
    updates.refresh();
    http.expectOne(MINE_URL).flush(list);
  };

  it('counts nothing on the very first visit', () => {
    load([app(1, ApplicantStatus.UNDER_REVIEW)]);
    expect(updates.count()).toBe(0);
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('counts an application whose status or interview changed', () => {
    const before = app(1, ApplicantStatus.UNDER_REVIEW);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ 1: updateKey(before), 2: updateKey(before) }),
    );
    load([
      app(1, ApplicantStatus.INTERVIEW),
      app(2, ApplicantStatus.UNDER_REVIEW),
    ]);
    expect([...updates.changedIds()]).toEqual([1]);
    expect(updates.count()).toBe(1);

    updates.markSeen();
    expect(updates.count()).toBe(0);
  });

  it('keeps counting an offer until it is answered', () => {
    const offer = app(1, ApplicantStatus.OFFER, { can_respond: true });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ 1: updateKey(offer) }));
    load([offer]);
    expect(updates.changedIds().size).toBe(0);
    expect(updates.count()).toBe(1);
  });

  it('shows no badge when loading fails', () => {
    updates.refresh();
    http.expectOne(MINE_URL).flush(null, { status: 500, statusText: 'Error' });
    expect(updates.count()).toBe(0);
  });
});
