import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { StaffRole, User } from '../auth/auth.models';

/** PATCH /api/users/:id body. */
export type UserChanges = Partial<{
  first_name: string;
  last_name: string;
  email: string;
  role: StaffRole;
  /** A new temporary password. */
  password: string;
  is_active: boolean;
}>;

/** Calls /api/users. Manager-only on the API side. */
@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiUrl}/users`;

  list(): Observable<User[]> {
    return this.http.get<User[]>(this.api);
  }

  /** Send only the fields that change; `is_active: false` turns it off. */
  update(id: number, changes: UserChanges): Observable<User> {
    return this.http
      .patch<{ message: string; user: User }>(`${this.api}/${id}`, changes)
      .pipe(map(({ user }: { user: User }) => user));
  }

  /** Only works for accounts with no postings, notes, or ratings (409). */
  remove(id: number): Observable<void> {
    return this.http.delete(`${this.api}/${id}`).pipe(map(() => undefined));
  }
}
