import { MyApplication } from '../../../core/applications';
import { EmploymentType, WorkSetup } from '../../../core/job-postings';

/** What stands out about one offer next to the others. */
export type OfferHighlights = {
  pros: string[];
  cons: string[];
};

/** Pay differences smaller than this don't count as better or worse. */
const PAY_TIE_PESOS = 1000;

const peso = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 0,
});

/** The middle of the pay range, or whichever end is given. */
export function payMidpoint(app: MyApplication): number | null {
  const min = app.posting_salary_min;
  const max = app.posting_salary_max;
  if (min !== null && max !== null) return (min + max) / 2;
  return min ?? max ?? null;
}

/**
 * The fewest years of experience the posting asks for, read from lines like
 * "2+ years of experience" or "At least 1 year". Null when none says.
 */
export function yearsAsked(app: MyApplication): number | null {
  const years = app.posting_requirements
    .split(String.fromCharCode(10))
    .map((line: string) => /(\d+)\s*\+?\s*(?:years?|yrs?)\b/i.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m: RegExpExecArray) => Number(m[1]));
  return years.length ? Math.max(...years) : null;
}

/** "₱6,000", rounded to the nearest ₱500 so it reads as an estimate. */
const roundPesos = (amount: number): string =>
  peso.format(Math.round(amount / 500) * 500);

const SETUP_RANK: Record<string, number> = {
  [WorkSetup.REMOTE]: 2,
  [WorkSetup.HYBRID]: 1,
  [WorkSetup.ON_SITE]: 0,
};

/**
 * Pros and cons for each offer, by comparing it with the others: pay, job
 * type, work setup, and the experience asked for. Facts that are the same
 * for every offer aren't repeated as pros or cons.
 */
export function offerHighlights(
  offers: readonly MyApplication[],
): Map<number, OfferHighlights> {
  const result = new Map<number, OfferHighlights>(
    offers.map((o: MyApplication) => [o.id, { pros: [], cons: [] }]),
  );
  if (offers.length < 2) return result;
  const add = (o: MyApplication, kind: keyof OfferHighlights, text: string) =>
    result.get(o.id)![kind].push(text);

  comparePay(offers, add);
  compareJobType(offers, add);
  compareSetup(offers, add);
  compareExperience(offers, add);
  return result;
}

type Add = (
  o: MyApplication,
  kind: keyof OfferHighlights,
  text: string,
) => void;

function comparePay(offers: readonly MyApplication[], add: Add): void {
  const paid = offers
    .map((o: MyApplication) => ({ o, mid: payMidpoint(o) }))
    .filter((x): x is { o: MyApplication; mid: number } => x.mid !== null)
    .sort((a, b) => b.mid - a.mid);

  for (const o of offers) {
    if (payMidpoint(o) === null) {
      add(o, 'cons', 'Pay not listed');
    }
  }
  if (paid.length < 2) return;
  const [best, second] = paid;
  const worst = paid[paid.length - 1];
  const secondWorst = paid[paid.length - 2];
  if (best.mid - second.mid >= PAY_TIE_PESOS) {
    add(
      best.o,
      'pros',
      `Higher pay (+${roundPesos(best.mid - second.mid)}/mo)`,
    );
  }
  if (secondWorst.mid - worst.mid >= PAY_TIE_PESOS) {
    add(
      worst.o,
      'cons',
      `Lower pay (−${roundPesos(secondWorst.mid - worst.mid)}/mo)`,
    );
  }
}

function compareJobType(offers: readonly MyApplication[], add: Add): void {
  const types = new Set(
    offers.map((o: MyApplication) => o.posting_employment_type),
  );
  // Same for every offer: nothing to tell them apart.
  if (types.size < 2) return;
  for (const o of offers) {
    switch (o.posting_employment_type) {
      case EmploymentType.FULL_TIME:
        add(o, 'pros', 'Full-time');
        break;
      case EmploymentType.PART_TIME:
        add(o, 'cons', 'Part-time');
        break;
      case EmploymentType.CONTRACT:
        add(o, 'cons', 'Contract only');
        break;
      case EmploymentType.INTERNSHIP:
        add(o, 'cons', 'Internship');
        break;
      default:
        add(o, 'cons', 'Job type not listed');
    }
  }
}

function compareSetup(offers: readonly MyApplication[], add: Add): void {
  const ranks = offers
    .map((o: MyApplication) => SETUP_RANK[o.posting_work_setup ?? ''])
    .filter((r): r is number => r !== undefined);
  if (new Set(ranks).size < 2) return;
  const best = Math.max(...ranks);
  const worst = Math.min(...ranks);
  for (const o of offers) {
    const rank = SETUP_RANK[o.posting_work_setup ?? ''];
    if (rank === undefined) continue;
    if (rank === best) {
      add(
        o,
        'pros',
        o.posting_work_setup === WorkSetup.REMOTE
          ? 'Fully remote'
          : 'Fewer office days',
      );
    } else if (rank === worst) {
      add(
        o,
        'cons',
        o.posting_work_setup === WorkSetup.HYBRID
          ? 'Some office days'
          : 'On-site daily',
      );
    }
  }
}

function compareExperience(offers: readonly MyApplication[], add: Add): void {
  const asked = offers
    .map((o: MyApplication) => ({ o, years: yearsAsked(o) }))
    .filter((x): x is { o: MyApplication; years: number } => x.years !== null);
  if (asked.length < 2) return;
  const fewest = Math.min(...asked.map((x) => x.years));
  const most = Math.max(...asked.map((x) => x.years));
  if (fewest === most) return;
  for (const { o, years } of asked) {
    if (years === fewest) {
      add(o, 'pros', `Less experience needed (${plural(years)})`);
    } else if (years === most) {
      add(o, 'cons', `More experience needed (${plural(years)})`);
    }
  }
}

const plural = (years: number): string =>
  `${years} ${years === 1 ? 'yr' : 'yrs'}`;
