import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LoginShowcase, RING_LENGTH, SHOWCASE_STAGES } from './login-showcase';

describe('LoginShowcase', () => {
  let fixture: ComponentFixture<LoginShowcase>;

  const el = () => fixture.nativeElement as HTMLElement;
  const tabs = () =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('.stage'));
  const card = () => el().querySelector('.card')?.textContent ?? '';

  beforeEach(() => {
    fixture = TestBed.createComponent(LoginShowcase);
    fixture.detectChanges();
  });

  it('shows the four example stages with the first one picked', () => {
    expect(
      tabs().map((t) => t.querySelector('.stage__name')?.textContent),
    ).toEqual(SHOWCASE_STAGES.map((s) => s.name));
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    expect(card()).toContain('Ana Reyes');
  });

  it('shows the picked stage’s sample applicant and fit score', () => {
    tabs()[3].click();
    fixture.detectChanges();

    expect(tabs()[3].getAttribute('aria-selected')).toBe('true');
    expect(card()).toContain('Leo Garcia');
    expect(card()).toContain('94');
    expect(card()).toContain('Strong fit');
    expect(el().querySelector('.ring')?.classList).toContain('is-strong');
  });

  it('fills the ring in proportion to the score', () => {
    tabs()[1].click(); // score 81
    fixture.detectChanges();
    const value = el().querySelector('.ring__value');
    const gap = Number(value?.getAttribute('stroke-dashoffset'));
    expect(gap).toBeCloseTo(RING_LENGTH * 0.19, 1);
  });

  it('labels a lower score as a possible fit', () => {
    expect(card()).toContain('Possible fit'); // Ana, 68
  });
});
