import { PublicJobPosting } from './careers.models';
import { departmentKey, groupDepartments } from './departments';

const posting = (department: string) => ({ department }) as PublicJobPosting;

describe('departments', () => {
  it('treats IT, it, and IT Department as one', () => {
    expect(departmentKey('IT Department')).toBe('it');
    expect(departmentKey('  it ')).toBe('it');
    expect(departmentKey('IT Dept.')).toBe('it');
    expect(departmentKey('Human Resources')).toBe('human resources');
  });

  it('groups them under the shortest spelling, with counts', () => {
    const groups = groupDepartments([
      posting('IT Department'),
      posting('IT'),
      posting('IT'),
      posting('Finance'),
    ]);
    expect(groups).toEqual([
      { key: 'finance', label: 'Finance', count: 1 },
      { key: 'it', label: 'IT', count: 3 },
    ]);
  });
});
