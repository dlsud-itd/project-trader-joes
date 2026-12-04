import { TestBed } from '@angular/core/testing';
import { Toast, TOAST_MS, ToastService } from './toast';

describe('Toast', () => {
  let service: ToastService;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ imports: [Toast] });
    service = TestBed.inject(ToastService);
  });

  afterEach(() => vi.useRealTimers());

  const render = () => {
    const fixture = TestBed.createComponent(Toast);
    fixture.detectChanges();
    return fixture;
  };

  it('shows the message, then hides it after a few seconds', () => {
    const fixture = render();
    service.show('Tick the box.');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Tick the box.');

    vi.advanceTimersByTime(TOAST_MS);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Tick the box.');
  });

  it('closes with the dismiss button', () => {
    const fixture = render();
    service.show('Tick the box.');
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector('.toast__close') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(service.message()).toBeNull();
  });

  it('replaces an older message with a newer one', () => {
    service.show('First');
    service.show('Second');
    expect(service.message()).toBe('Second');
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(service.message()).toBe('Second');
  });
});
