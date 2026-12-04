import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AUTO_REFRESH_MS, autoRefresh } from './auto-refresh';

const refresh = vi.fn();

@Component({ selector: 'app-host', template: '' })
class Host {
  constructor() {
    autoRefresh(refresh);
  }
}

describe('autoRefresh', () => {
  let visibility: DocumentVisibilityState;

  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
      () => visibility,
    );
  });

  afterEach(() => {
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const render = () => TestBed.createComponent(Host);

  it('refreshes on a timer while the tab is showing', () => {
    render();
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(AUTO_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(AUTO_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('waits while the tab is hidden, then refreshes on coming back', () => {
    render();
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(AUTO_REFRESH_MS * 3);
    expect(refresh).not.toHaveBeenCalled();

    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('skips a round while a dialog is open', () => {
    render();
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    vi.advanceTimersByTime(AUTO_REFRESH_MS);
    expect(refresh).not.toHaveBeenCalled();

    dialog.remove();
    vi.advanceTimersByTime(AUTO_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('stops when the page is left', () => {
    render().destroy();
    vi.advanceTimersByTime(AUTO_REFRESH_MS * 2);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).not.toHaveBeenCalled();
  });
});
