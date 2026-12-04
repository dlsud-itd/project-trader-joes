import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Pager, pageCountOf, pageOf } from './pager';

describe('pageCountOf and pageOf', () => {
  it('counts pages, with at least one', () => {
    expect(pageCountOf(0, 10)).toBe(1);
    expect(pageCountOf(10, 10)).toBe(1);
    expect(pageCountOf(11, 10)).toBe(2);
  });

  it('slices out one page', () => {
    const items = [1, 2, 3, 4, 5];
    expect(pageOf(items, 1, 2)).toEqual([1, 2]);
    expect(pageOf(items, 3, 2)).toEqual([5]);
  });
});

describe('Pager', () => {
  let fixture: ComponentFixture<Pager>;

  const text = () => fixture.nativeElement.textContent as string;
  const numbers = () =>
    fixture.debugElement
      .queryAll(By.css('.pager__number, .pager__gap'))
      .map((el) => el.nativeElement.textContent.trim());
  const button = (label: string): HTMLButtonElement =>
    fixture.debugElement
      .queryAll(By.css('button'))
      .map((el) => el.nativeElement as HTMLButtonElement)
      .find((b) => b.textContent?.includes(label)) as HTMLButtonElement;

  const render = (page: number, total: number) => {
    TestBed.configureTestingModule({ imports: [Pager] });
    fixture = TestBed.createComponent(Pager);
    fixture.componentRef.setInput('page', page);
    fixture.componentRef.setInput('total', total);
    fixture.componentRef.setInput('pageSize', 10);
    fixture.componentRef.setInput('label', 'job postings');
    fixture.detectChanges();
  };

  it('stays hidden when everything fits on one page', () => {
    render(1, 10);
    expect(fixture.debugElement.query(By.css('.pager'))).toBeNull();
  });

  it('shows the range and the nearby page numbers', () => {
    render(5, 120);
    expect(text()).toContain('Showing 41–50 of 120');
    expect(numbers()).toEqual(['1', '…', '4', '5', '6', '…', '12']);
    const current = fixture.debugElement.query(By.css('.is-current'));
    expect(current.attributes['aria-current']).toBe('page');
  });

  it('moves between pages and stops at the ends', () => {
    render(1, 25);
    expect(button('Previous').disabled).toBe(true);

    button('Next').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.page()).toBe(2);

    button('3').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.page()).toBe(3);
    expect(text()).toContain('Showing 21–25 of 25');
    expect(button('Next').disabled).toBe(true);
  });

  it('scrolls back up to the list when it is out of view', () => {
    render(1, 25);
    const section = fixture.nativeElement.parentElement as HTMLElement;
    const scroll = vi.fn();
    section.scrollIntoView = scroll;
    let top = -400;
    section.getBoundingClientRect = () => ({ top }) as DOMRect;

    button('Next').click();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.calls[0][0]).toMatchObject({ block: 'start' });

    // Already in view: leave the scroll alone.
    top = 120;
    button('3').click();
    expect(scroll).toHaveBeenCalledTimes(1);
  });
});
