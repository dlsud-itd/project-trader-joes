import { Component, inject, Injectable, signal } from '@angular/core';

/** How long a toast stays up before it hides itself. */
export const TOAST_MS = 5000;

/**
 * A short message that pops up at the bottom of the screen, then goes away.
 * One at a time: a new one replaces the last.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly message = signal<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string): void {
    clearTimeout(this.timer);
    this.message.set(text);
    this.timer = setTimeout(() => this.dismiss(), TOAST_MS);
  }

  dismiss(): void {
    clearTimeout(this.timer);
    this.message.set(null);
  }
}

/** Where toasts appear. Placed once, in the app root. */
@Component({
  selector: 'app-toast',
  template: `
    <div class="toast-region" role="status" aria-live="polite">
      @if (toast.message(); as message) {
        <div class="toast">
          <span class="toast__icon" aria-hidden="true">!</span>
          <span class="toast__text">{{ message }}</span>
          <button
            class="toast__close"
            type="button"
            aria-label="Dismiss"
            (click)="toast.dismiss()"
          >
            ×
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .toast-region {
      position: fixed;
      inset: auto 16px 24px;
      z-index: 1000;
      display: flex;
      justify-content: center;
      pointer-events: none;
    }
    .toast {
      display: flex;
      gap: 10px;
      align-items: center;
      max-width: 460px;
      padding: 12px 14px;
      border-radius: var(--tf-radius);
      background: var(--tf-ink);
      color: #fff;
      font-size: 14px;
      line-height: 1.4;
      box-shadow: 0 8px 28px rgb(26 21 48 / 28%);
      pointer-events: auto;
      animation: toast-in 0.18s ease-out;
    }
    .toast__icon {
      flex: none;
      display: grid;
      place-items: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: var(--tf-danger);
      font-weight: 700;
      font-size: 13px;
    }
    .toast__close {
      flex: none;
      border: 0;
      background: none;
      color: inherit;
      font-size: 20px;
      line-height: 1;
      cursor: pointer;
      opacity: 0.7;
    }
    .toast__close:hover {
      opacity: 1;
    }
    @keyframes toast-in {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .toast {
        animation: none;
      }
    }
  `,
})
export class Toast {
  protected readonly toast = inject(ToastService);
}
