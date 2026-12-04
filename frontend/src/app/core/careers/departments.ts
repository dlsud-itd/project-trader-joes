import { PublicJobPosting } from './careers.models';

/** One department filter on the careers page. */
export type DepartmentGroup = {
  key: string;
  /** The shortest spelling used, e.g. "IT" rather than "IT Department". */
  label: string;
  count: number;
};

/**
 * Departments are typed by hand on each posting, so "IT", "it" and
 * "IT Department" should count as one. Ignores case, extra spaces, and a
 * trailing "Department" / "Dept".
 */
export function departmentKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s+(department|dept\.?)$/, '');
}

/** One group per department, A to Z, with how many open roles each has. */
export function groupDepartments(
  postings: readonly PublicJobPosting[],
): DepartmentGroup[] {
  const groups = new Map<string, DepartmentGroup>();
  for (const { department } of postings) {
    const key = departmentKey(department);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { key, label: department.trim(), count: 1 });
      continue;
    }
    group.count += 1;
    if (department.trim().length < group.label.length) {
      group.label = department.trim();
    }
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
}
