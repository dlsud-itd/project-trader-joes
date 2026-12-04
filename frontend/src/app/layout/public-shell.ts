import {
  Component,
  computed,
  effect,
  inject,
  OnInit,
  untracked,
} from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AppPath } from '../core/app-paths';
import { ApplicantUpdates } from '../core/applications/applicant-updates';
import { UserRole } from '../core/auth/auth.models';
import { AuthService } from '../core/auth/auth.service';
import { autoRefresh } from '../core/auto-refresh';

/**
 * Layout for public pages (careers, apply, my applications): logo, the
 * Open roles / My applications tabs, the applicant's account or sign-in
 * buttons, and a footer.
 */
@Component({
  selector: 'app-public-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './public-shell.html',
  styleUrl: './public-shell.scss',
})
export class PublicShell implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly updates = inject(ApplicantUpdates);
  protected readonly UserRole = UserRole;
  protected readonly myApplicationsPath = AppPath.MY_APPLICATIONS;
  protected readonly accountPath = AppPath.ACCOUNT;
  protected readonly year = new Date().getFullYear();

  protected readonly isApplicant = computed(() =>
    this.auth.hasRole(UserRole.APPLICANT),
  );

  protected readonly initials = computed(() => {
    const u = this.auth.user();
    return u
      ? `${u.first_name[0] ?? ''}${u.last_name[0] ?? ''}`.toUpperCase()
      : '';
  });

  constructor() {
    // Once an applicant is signed in, load what changed for the badge.
    effect(() => {
      if (this.isApplicant()) untracked(() => this.updates.refresh());
    });
    // And keep it current while they browse.
    autoRefresh(() => {
      if (this.isApplicant()) this.updates.refresh();
    });
  }

  /**
   * Nothing here requires sign-in, so restore the session just to show the
   * right header links.
   */
  ngOnInit(): void {
    this.auth.restoreSession().subscribe();
  }
}
