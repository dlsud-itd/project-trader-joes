import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MyApplication, statusTone } from '../../../core/applications';
import { PublicJobPosting } from '../../../core/careers';
import { formatPay, splitRequirements } from '../../../core/job-postings';

/** Requirements shown on the card; the rest are on the role page. */
const PREVIEW_REQUIREMENTS = 2;
/** Posted within this many days counts as New. */
const NEW_DAYS = 7;
const DAY_MS = 86_400_000;

/** One open role on the careers page; the whole card opens the role. */
@Component({
  selector: 'app-role-card',
  imports: [DatePipe, RouterLink],
  templateUrl: './role-card.html',
  styleUrl: './role-card.scss',
})
export class RoleCard {
  readonly posting = input.required<PublicJobPosting>();
  /** The signed-in applicant's application to this role, if any. */
  readonly application = input<MyApplication | null>(null);

  protected readonly statusTone = statusTone;
  /** "₱25,000 – ₱35,000 a month"; null when the posting gives no pay. */
  protected readonly pay = computed(() =>
    formatPay(this.posting().salary_min, this.posting().salary_max),
  );

  /** "Junior Frontend Developer" → "JF". */
  protected readonly initials = computed(() =>
    this.posting()
      .title.split(/\s+/)
      .filter((word: string) => /^[A-Za-z]/.test(word))
      .slice(0, 2)
      .map((word: string) => word[0].toUpperCase())
      .join(''),
  );

  protected readonly isNew = computed(
    () =>
      Date.now() - Date.parse(this.posting().created_at) < NEW_DAYS * DAY_MS,
  );

  protected readonly requirements = computed(() => {
    const all = splitRequirements(this.posting().requirements);
    return {
      shown: all.slice(0, PREVIEW_REQUIREMENTS),
      more: Math.max(0, all.length - PREVIEW_REQUIREMENTS),
    };
  });
}
