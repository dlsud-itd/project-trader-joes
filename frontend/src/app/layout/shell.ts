import { ViewportScroller } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Event,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';
import { ROLE_LABELS, UserRole } from '../core/auth/auth.models';
import { AppPath } from '../core/app-paths';
import { AuthService } from '../core/auth/auth.service';

/**
 * Layout for signed-in pages: a sidebar with the navigation and account,
 * and the page content beside it. On small screens the sidebar becomes a
 * drawer opened from the top bar.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
  host: {
    '(document:keydown.escape)': 'isMenuOpen.set(false)',
  },
})
export class Shell {
  protected readonly auth = inject(AuthService);

  protected readonly UserRole = UserRole;
  protected readonly accountPath = AppPath.STAFF_ACCOUNT;

  /** Drawer state on small screens. */
  protected readonly isMenuOpen = signal(false);

  protected readonly initials = computed(() => {
    const user = this.auth.user();
    return user
      ? `${user.first_name[0] ?? ''}${user.last_name[0] ?? ''}`.toUpperCase()
      : '';
  });

  protected readonly roleLabel = computed(() => {
    const role = this.auth.user()?.role;
    return role ? ROLE_LABELS[role] : '';
  });

  constructor() {
    const scroller = inject(ViewportScroller);
    let lastPath = '';
    inject(Router)
      .events.pipe(
        filter((event: Event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event: NavigationEnd) => {
        // Close the drawer after picking a page.
        this.isMenuOpen.set(false);
        // A new page starts at the top, so its title sits where the last
        // page's did. Filter changes (same path, new ?query) keep the scroll.
        const path = event.urlAfterRedirects.split(/[?#]/)[0];
        if (lastPath && path !== lastPath) scroller.scrollToPosition([0, 0]);
        lastPath = path;
      });
  }
}
