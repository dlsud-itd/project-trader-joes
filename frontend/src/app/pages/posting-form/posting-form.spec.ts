import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import {
  EmploymentType,
  JobPosting,
  JobPostingStatus,
  WorkSetup,
} from '../../core/job-postings';
import { PostingForm } from './posting-form';

const API = `${environment.apiUrl}/job-postings`;

const existing: JobPosting = {
  id: 7,
  title: 'Software Developer',
  department: 'IT',
  location: 'Cavite',
  description: 'Develop and maintain software applications.',
  requirements: 'JavaScript\nSQL',
  salary_min: null,
  salary_max: null,
  employment_type: null,
  work_setup: null,
  status: JobPostingStatus.OPEN,
  created_by: 1,
  created_at: '2026-10-23T00:00:00Z',
  updated_at: '2026-10-23T00:00:00Z',
  author: { id: 1, first_name: 'Maria', last_name: 'Santos' },
};

describe('Posting form', () => {
  let fixture: ComponentFixture<PostingForm>;
  let page: PostingForm;
  let http: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  const set = (id: string, value: string) => {
    const el = fixture.debugElement.query(By.css(`#${id}`))
      .nativeElement as HTMLInputElement;
    el.value = value;
    el.dispatchEvent(new Event('input'));
  };
  const submit = () => {
    fixture.debugElement.query(By.css('form')).triggerEventHandler('ngSubmit');
    fixture.detectChanges();
  };
  const dialog = () =>
    (fixture.nativeElement as HTMLElement).querySelector(
      'dialog',
    ) as HTMLDialogElement;
  const dialogButton = (label: string) =>
    [...dialog().querySelectorAll('button')].find(
      (b: HTMLButtonElement) => b.textContent?.trim() === label,
    ) as HTMLButtonElement;
  /** Submit, then confirm "Publish posting" in the dialog. */
  const publish = () => {
    submit();
    dialogButton('Publish posting').click();
    fixture.detectChanges();
  };

  async function render(id?: string) {
    HTMLDialogElement.prototype.showModal ??= function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    TestBed.configureTestingModule({
      imports: [PostingForm],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    fixture = TestBed.createComponent(PostingForm);
    page = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    if (id) fixture.componentRef.setInput('id', id);
    fixture.detectChanges();
    http.expectOne(API).flush([existing]); // department suggestions
    if (id) http.expectOne(`${API}/${id}`).flush(existing);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('shows field errors and does not call the API when empty', async () => {
    await render();
    submit();
    const errors = fixture.debugElement.queryAll(By.css('.tf-error'));
    expect(errors.length).toBe(5);
  });

  it('creates a posting and returns to the list', async () => {
    await render();
    set('title', '  QA Tester ');
    set('department', 'IT');
    set('location', 'Makati');
    set('description', 'Plan and run manual and automated tests.');
    page['form'].controls.requirements.setValue('Test planning\nCypress');
    submit();

    // Asks first: publishing lists it on the careers page right away.
    expect(dialog().open).toBe(true);
    expect(dialog().textContent).toContain('Publish this posting?');
    expect(dialog().textContent).toContain('QA Tester');
    http.expectNone(API);
    dialogButton('Publish posting').click();
    fixture.detectChanges();

    const req = http.expectOne(API);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      title: 'QA Tester',
      department: 'IT',
      location: 'Makati',
      description: 'Plan and run manual and automated tests.',
      requirements: 'Test planning\nCypress',
      salary_min: null,
      salary_max: null,
      employment_type: null,
      work_setup: null,
      status: JobPostingStatus.OPEN,
    });
    req.flush({ message: 'ok', job_posting: { ...existing, id: 9 } });
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/postings'], {
      queryParams: { saved: 9, action: 'created' },
    });
  });

  it('sends nothing when the publish prompt is dismissed', async () => {
    await render();
    set('title', 'QA Tester');
    set('department', 'IT');
    set('location', 'Makati');
    set('description', 'Plan and run manual and automated tests.');
    page['form'].controls.requirements.setValue('Test planning');
    submit();
    dialogButton('Keep editing').click();
    fixture.detectChanges();
    expect(dialog().open).toBe(false);
    http.expectNone(API);
  });

  it('saves a closed posting without asking', async () => {
    await render();
    set('title', 'QA Tester');
    set('department', 'IT');
    set('location', 'Makati');
    set('description', 'Plan and run manual and automated tests.');
    page['form'].controls.requirements.setValue('Test planning');
    page['form'].controls.status.setValue(JobPostingStatus.CLOSED);
    submit();
    expect(dialog().open).toBe(false);
    http
      .expectOne(API)
      .flush({ message: 'ok', job_posting: { ...existing, id: 9 } });
  });

  it('sends pay, job type, and work setup, and previews them', async () => {
    await render();
    set('title', 'QA Tester');
    set('department', 'IT');
    set('location', 'Makati');
    set('description', 'Plan and run manual and automated tests.');
    page['form'].controls.requirements.setValue('Test planning');
    set('salary_min', '25000');
    set('salary_max', '35000');
    page['form'].controls.employment_type.setValue(EmploymentType.FULL_TIME);
    page['form'].controls.work_setup.setValue(WorkSetup.HYBRID);
    fixture.detectChanges();
    const preview = fixture.debugElement.query(By.css('.tf-job'))
      .nativeElement as HTMLElement;
    expect(preview.textContent).toContain('₱25,000 – ₱35,000 a month');
    expect(preview.textContent).toContain('Full-time');
    expect(preview.textContent).toContain('Hybrid');
    publish();

    const req = http.expectOne(API);
    expect(req.request.body).toMatchObject({
      salary_min: 25000,
      salary_max: 35000,
      employment_type: 'Full-time',
      work_setup: 'Hybrid',
    });
    req.flush({ message: 'ok', job_posting: { ...existing, id: 9 } });
    await fixture.whenStable();
  });

  it('refuses a pay range that is the wrong way round', async () => {
    await render();
    set('salary_min', '40000');
    set('salary_max', '30000');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'the same as or more than the lowest pay',
    );
    expect(page['form'].hasError('payRange')).toBe(true);
    submit();
    http.expectNone(API);
  });

  it('takes requirements one per line and tidies pasted lists', async () => {
    await render();
    set('title', 'QA Tester');
    set('department', 'IT');
    set('location', 'Makati');
    set('description', 'Plan and run manual and automated tests.');
    set('requirements', '- Test planning\n\n  2. Cypress  \n• SQL');
    fixture.detectChanges();
    expect(
      fixture.debugElement.queryAll(By.css('.preview__reqs li')).length,
    ).toBe(3);
    publish();

    const req = http.expectOne(API);
    expect(req.request.body.requirements).toBe('Test planning\nCypress\nSQL');
    req.flush({ message: 'ok', job_posting: { ...existing, id: 9 } });
    await fixture.whenStable();
  });

  it('limits requirements to 25 lines', async () => {
    await render();
    const lines = Array.from({ length: 26 }, (_, i) => `Skill ${i + 1}`);
    set('requirements', lines.join('\n'));
    submit();
    expect(
      fixture.debugElement.query(By.css('textarea#requirements + .split'))
        .nativeElement.textContent,
    ).toContain('Keep it to 25 requirements or fewer.');
  });

  it('updates the live preview as you type', async () => {
    await render();
    set('title', 'Data Analyst');
    fixture.detectChanges();
    expect(
      fixture.debugElement.query(By.css('.preview h2')).nativeElement
        .textContent,
    ).toContain('Data Analyst');
  });

  it('loads a posting and sends only the changed fields', async () => {
    await render('7');
    expect(
      (
        fixture.debugElement.query(By.css('#title'))
          .nativeElement as HTMLInputElement
      ).value,
    ).toBe('Software Developer');
    expect(page.hasUnsavedChanges()).toBe(false);

    set('location', 'Dasmariñas');
    expect(page.hasUnsavedChanges()).toBe(true);
    submit();

    const req = http.expectOne(`${API}/7`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ location: 'Dasmariñas' });
    req.flush({ message: 'ok', job_posting: existing });
    await fixture.whenStable();
    expect(page.hasUnsavedChanges()).toBe(false);
  });

  it('offers Try again when the posting fails to load', async () => {
    TestBed.configureTestingModule({
      imports: [PostingForm],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    fixture = TestBed.createComponent(PostingForm);
    http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('id', '7');
    fixture.detectChanges();
    http.expectOne(API).flush([existing]);
    http
      .expectOne(`${API}/7`)
      .flush({ error: 'Server down' }, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    fixture.detectChanges();
    const text = () => fixture.nativeElement.textContent as string;
    expect(text()).toContain('Server down');

    fixture.debugElement
      .query(By.css('.tf-alert button'))
      .triggerEventHandler('click');
    http.expectOne(`${API}/7`).flush(existing);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text()).not.toContain('Server down');
    expect(fixture.debugElement.query(By.css('form'))).not.toBeNull();
  });

  it('shows the API error when saving fails', async () => {
    await render('7');
    set('title', 'Senior Software Developer');
    submit();
    http
      .expectOne(`${API}/7`)
      .flush(
        { error: 'Your role does not have access to this action.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Your role does not have access to this action.',
    );
  });
});
