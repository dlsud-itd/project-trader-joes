import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { FIT_TIER_LABEL, fitTier } from '../../../core/ai-screenings';

/** One example applicant shown for a pipeline stage. Illustrative only. */
type SampleApplicant = {
  name: string;
  initials: string;
  role: string;
  score: number;
  met: number;
  total: number;
};

type ShowcaseStage = {
  name: string;
  count: number;
  applicant: SampleApplicant;
};

/** How long each stage stays selected before the demo moves on. */
const CYCLE_MS = 3500;
/** How long the numbers take to count up on load. */
const COUNT_UP_MS = 900;
/** Circumference of the score ring (r = 26). */
export const RING_LENGTH = 2 * Math.PI * 26;

export const SHOWCASE_STAGES: readonly ShowcaseStage[] = [
  {
    name: 'Applied',
    count: 42,
    applicant: {
      name: 'Ana Reyes',
      initials: 'AR',
      role: 'Frontend Developer',
      score: 68,
      met: 2,
      total: 4,
    },
  },
  {
    name: 'Screening',
    count: 18,
    applicant: {
      name: 'Mark Santos',
      initials: 'MS',
      role: 'Backend Developer',
      score: 81,
      met: 3,
      total: 4,
    },
  },
  {
    name: 'Interview',
    count: 7,
    applicant: {
      name: 'Bea Cruz',
      initials: 'BC',
      role: 'UI/UX Designer',
      score: 88,
      met: 4,
      total: 5,
    },
  },
  {
    name: 'Offer',
    count: 2,
    applicant: {
      name: 'Leo Garcia',
      initials: 'LG',
      role: 'QA Engineer',
      score: 94,
      met: 4,
      total: 4,
    },
  },
];

/**
 * The left side of the sign-in page: a small, interactive example of the
 * pipeline. Stages count up on load, cycle on their own, and can be picked;
 * each shows a sample applicant with an AI fit score. Nothing here is real
 * data. Motion stops for people who ask for reduced motion.
 */
@Component({
  selector: 'app-login-showcase',
  templateUrl: './login-showcase.html',
  styleUrl: './login-showcase.scss',
  host: {
    '(pointermove)': 'followPointer($event)',
    '(mouseenter)': 'isPaused.set(true)',
    '(mouseleave)': 'isPaused.set(false)',
    '[style.--spot-x.px]': 'spot().x',
    '[style.--spot-y.px]': 'spot().y',
  },
})
export class LoginShowcase {
  protected readonly stages = SHOWCASE_STAGES;
  protected readonly ringLength = RING_LENGTH;

  protected readonly active = signal(0);
  /** 0 → 1 while the numbers count up. */
  protected readonly progress = signal(0);
  protected readonly isPaused = signal(false);
  /** Where the soft glow sits, following the pointer. */
  protected readonly spot = signal({ x: 160, y: 120 });

  protected readonly current = computed(() => this.stages[this.active()]);
  protected readonly tier = computed(() =>
    fitTier(this.current().applicant.score),
  );
  protected readonly tierLabel = computed(() => FIT_TIER_LABEL[this.tier()]);
  /** How much of the ring stays empty for the current score. */
  protected readonly ringGap = computed(
    () => RING_LENGTH * (1 - this.current().applicant.score / 100),
  );

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Timers and animation only run in the browser, after the first render.
    afterNextRender(() => {
      const reduceMotion = matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches;
      if (reduceMotion) {
        this.progress.set(1);
        return;
      }
      const start = performance.now();
      let frame = 0;
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / COUNT_UP_MS);
        this.progress.set(1 - (1 - t) ** 3); // ease out
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      const timer = setInterval(() => {
        if (!this.isPaused()) this.next();
      }, CYCLE_MS);
      destroyRef.onDestroy(() => {
        cancelAnimationFrame(frame);
        clearInterval(timer);
      });
    });
  }

  protected shown(count: number): number {
    return Math.round(count * this.progress());
  }

  protected select(index: number): void {
    this.active.set(index);
  }

  protected next(): void {
    this.active.update((i: number) => (i + 1) % this.stages.length);
  }

  protected followPointer(event: PointerEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.spot.set({ x: event.clientX - box.left, y: event.clientY - box.top });
  }
}
