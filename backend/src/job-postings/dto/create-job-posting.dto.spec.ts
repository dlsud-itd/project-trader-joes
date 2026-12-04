import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateJobPostingDto,
  MAX_REQUIREMENTS,
  normalizeRequirements,
} from './create-job-posting.dto.js';
import {
  UpdateJobPostingDto,
  UpdateJobPostingStatusDto,
} from './update-job-posting.dto.js';

const valid = {
  title: 'Software Developer',
  department: 'IT',
  location: 'Cavite',
  description: 'Develop and maintain software applications.',
  requirements: 'JavaScript\nSQL\nGit',
};

async function errorsFor<T extends object>(cls: new () => T, body: object) {
  const errors = await validate(plainToInstance(cls, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((e) => e.property);
}

describe('normalizeRequirements', () => {
  it('trims lines, drops blanks and duplicates (case-insensitive)', () => {
    expect(normalizeRequirements('  SQL \n\nGit\nsql\n')).toBe('SQL\nGit');
  });

  it('strips bullet and number markers people paste in', () => {
    expect(
      normalizeRequirements('- React\n* Angular\n• Vue\n1. Node\n2) Nest'),
    ).toBe('React\nAngular\nVue\nNode\nNest');
  });

  it('keeps commas inside a requirement', () => {
    expect(normalizeRequirements('2+ years with React, Angular, or Vue')).toBe(
      '2+ years with React, Angular, or Vue',
    );
  });

  it('accepts an array of strings', () => {
    expect(normalizeRequirements([' Git ', 'Docker', ''])).toBe('Git\nDocker');
  });

  it('leaves non-string input for validation to reject', () => {
    expect(normalizeRequirements(42)).toBe(42);
    expect(normalizeRequirements(['ok', 3])).toEqual(['ok', 3]);
  });
});

describe('CreateJobPostingDto', () => {
  it('accepts the API spec sample', async () => {
    expect(
      await errorsFor(CreateJobPostingDto, { ...valid, status: 'open' }),
    ).toEqual([]);
  });

  it('defaults status by leaving it optional', async () => {
    expect(await errorsFor(CreateJobPostingDto, valid)).toEqual([]);
  });

  it('trims text fields before checking length', async () => {
    const dto = plainToInstance(CreateJobPostingDto, {
      ...valid,
      title: '   QA   ',
    });
    expect(dto.title).toBe('QA');
    expect((await validate(dto)).map((e) => e.property)).toEqual(['title']);
  });

  it('rejects empty requirements', async () => {
    expect(
      await errorsFor(CreateJobPostingDto, { ...valid, requirements: ' \n ' }),
    ).toEqual(['requirements']);
  });

  it(`rejects more than ${MAX_REQUIREMENTS} requirements`, async () => {
    const many = Array.from(
      { length: MAX_REQUIREMENTS + 1 },
      (_, i) => `Skill ${i}`,
    );
    expect(
      await errorsFor(CreateJobPostingDto, { ...valid, requirements: many }),
    ).toEqual(['requirements']);
  });

  it('rejects an unknown status', async () => {
    expect(
      await errorsFor(CreateJobPostingDto, { ...valid, status: 'draft' }),
    ).toEqual(['status']);
  });

  it('rejects missing required fields', async () => {
    expect(await errorsFor(CreateJobPostingDto, {})).toEqual([
      'title',
      'department',
      'location',
      'description',
      'requirements',
    ]);
  });
});

describe('UpdateJobPostingDto', () => {
  it('allows sending only the changed fields', async () => {
    expect(
      await errorsFor(UpdateJobPostingDto, { location: 'Makati' }),
    ).toEqual([]);
  });

  it('still validates the fields that are sent', async () => {
    expect(await errorsFor(UpdateJobPostingDto, { title: 'x' })).toEqual([
      'title',
    ]);
  });
});

describe('UpdateJobPostingStatusDto', () => {
  it('requires open or closed', async () => {
    expect(
      await errorsFor(UpdateJobPostingStatusDto, { status: 'closed' }),
    ).toEqual([]);
    expect(await errorsFor(UpdateJobPostingStatusDto, {})).toEqual(['status']);
  });
});

describe('pay and job type on a posting', () => {
  it('accepts a pay range, job type, and work setup', async () => {
    expect(
      await errorsFor(CreateJobPostingDto, {
        ...valid,
        salary_min: 25000,
        salary_max: 35000,
        employment_type: 'Full-time',
        work_setup: 'Hybrid',
      }),
    ).toEqual([]);
  });

  it('leaves them all optional, and lets null clear them', async () => {
    expect(await errorsFor(CreateJobPostingDto, valid)).toEqual([]);
    expect(
      await errorsFor(UpdateJobPostingDto, {
        salary_min: null,
        salary_max: null,
        employment_type: null,
        work_setup: null,
      }),
    ).toEqual([]);
  });

  it('refuses a top of the range below the bottom', async () => {
    expect(
      await errorsFor(CreateJobPostingDto, {
        ...valid,
        salary_min: 40000,
        salary_max: 30000,
      }),
    ).toEqual(['salary_max']);
  });

  it('refuses negative, fractional, huge, or unknown values', async () => {
    expect(
      await errorsFor(CreateJobPostingDto, {
        ...valid,
        salary_min: -1,
        salary_max: 25000.5,
        employment_type: 'Freelance',
        work_setup: 'Moon',
      }),
    ).toEqual(['salary_min', 'salary_max', 'employment_type', 'work_setup']);
    expect(
      await errorsFor(CreateJobPostingDto, {
        ...valid,
        salary_min: 99_000_000,
      }),
    ).toEqual(['salary_min']);
  });
});
