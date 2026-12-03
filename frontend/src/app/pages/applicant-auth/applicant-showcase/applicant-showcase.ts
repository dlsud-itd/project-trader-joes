import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppPath } from '../../../core/app-paths';

/** The stages an applicant sees on My applications, in order. */
export const SAMPLE_STEPS = [
  'Submitted',
  'Screening',
  'Interview',
  'Offer',
] as const;

/** Example applications the panel cycles through. Not real data. */
export const SAMPLE_APPLICATIONS = [
  { role: 'Frontend Developer', meta: 'IT · Applied Nov 21, 2026' },
  { role: 'Data Analyst', meta: 'Finance · Applied Nov 18, 2026' },
  { role: 'UI/UX Designer', meta: 'Design · Applied Nov 12, 2026' },
] as const;

/** How long each stage shows before the example moves on. */
const STEP_MS = 2400;

/**
 * The left side of the applicant Sign in / Create account pages, the
 * counterpart of the staff LoginShowcase. The glow follows the pointer, and
 * the example application moves through the stages on its own (hover to
 * pause, click a stage to jump), then the next example starts. Nothing here
 * is real data. Motion stops for people who ask for reduced motion.
 */
@Component({
  selector: 'app-applicant-showcase',
  imports: [RouterLink],
  templateUrl: './applicant-showcase.html',
  styleUrl: './applicant-showcase.scss',
  host: {
    '(pointermove)': 'followPointer($event)',
    '(mouseenter)': 'isPaused.set(true)',
    '(mouseleave)': 'isPaused.set(false)',
    '[style.--spot-x.px]': 'spot().x',
    '[style.--spot-y.px]': 'spot().y',
  },
})
export class ApplicantShowcase {
  protected readonly paths = AppPath;
  protected readonly steps = SAMPLE_STEPS;

  /** Starts at Interview, as in the design, then keeps moving. */
  protected readonly step = signal(2);
  protected readonly sampleIndex = signal(0);
  protected readonly isPaused = signal(false);
  /** Where the soft glow sits, following the pointer. */
  protected readonly spot = signal({ x: 180, y: 260 });

  protected readonly sample = computed(
    () => SAMPLE_APPLICATIONS[this.sampleIndex()],
  );
  protected readonly stageName = computed(() => SAMPLE_STEPS[this.step()]);

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Timers only run in the browser, after the first render.
    afterNextRender(() => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const timer = setInterval(() => {
        if (!this.isPaused()) this.advance();
      }, STEP_MS);
      destroyRef.onDestroy(() => clearInterval(timer));
    });
  }

  protected stepState(index: number): 'done' | 'current' | 'next' {
    const step = this.step();
    if (index < step) return 'done';
    return index === step ? 'current' : 'next';
  }

  protected pick(index: number): void {
    this.step.set(index);
  }

  /** Next stage; after Offer, the next example starts from Submitted. */
  protected advance(): void {
    if (this.step() < SAMPLE_STEPS.length - 1) {
      this.step.update((s: number) => s + 1);
      return;
    }
    this.step.set(0);
    this.sampleIndex.update(
      (i: number) => (i + 1) % SAMPLE_APPLICATIONS.length,
    );
  }

  protected followPointer(event: PointerEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.spot.set({ x: event.clientX - box.left, y: event.clientY - box.top });
  }
}
