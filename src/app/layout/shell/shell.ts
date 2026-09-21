import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { HrPermissions, IdentityPermissions, SettingsPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsHeader } from '@ui/header/header';
import { AmsSidebar, SidebarNavSection } from '@ui/sidebar/sidebar';
import { AmsToast } from '@ui/toast/toast';

const COLLAPSE_KEY = 'ams.sidebar.collapsed';
const THEME_KEY = 'ams.theme';

/**
 * The composed app shell (G4): sidebar (256px, 68px collapsed, state in `localStorage`), header
 * with breadcrumb + theme switch, `router-outlet` for the active feature. Sidebar sections are
 * filtered by permission here — no `HR.Leaves.View`, no leave section (G4's rule) — the
 * permission strings come from `core/permissions/permissions.ts`, never retyped.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, AmsSidebar, AmsHeader, AmsToast],
  template: `
    <div class="app-shell">
      <ams-sidebar
        [collapsed]="collapsed()"
        [sections]="navSections()"
        [userName]="permissionService.displayName()"
        [userRole]="primaryRole()"
        (collapseToggled)="toggleCollapse()"
      />
      <div class="app-shell__main">
        <ams-header [themeLabel]="theme() === 'dark' ? 'فاتح' : 'داكن'" (collapseToggled)="toggleCollapse()" (themeToggled)="toggleTheme()">
          <button type="button" class="app-shell__signout" (click)="signOut()">تسجيل الخروج</button>
        </ams-header>
        <main class="app-shell__content">
          <router-outlet />
        </main>
      </div>
    </div>
    <ams-toast />
  `,
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly permissionService = inject(PermissionService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly collapsed = signal(readBoolean(COLLAPSE_KEY));
  protected readonly theme = signal(readTheme());

  protected readonly primaryRole = computed(() => this.permissionService.roles()[0] ?? '');

  protected readonly navSections = computed<readonly SidebarNavSection[]>(() => {
    const has = (p: string) => this.permissionService.has(p);
    const sections: SidebarNavSection[] = [];

    const peopleItems = [];
    if (has(HrPermissions.Employees.View)) {
      peopleItems.push({ path: '/employees', label: 'الموظفون', icon: 'users' as const });
    }
    if (has(HrPermissions.Departments.View)) {
      peopleItems.push({ path: '/departments', label: 'الأقسام', icon: 'building' as const });
    }
    if (has(HrPermissions.Leaves.View) || has(HrPermissions.Leaves.ViewOwn)) {
      peopleItems.push({ path: '/leaves', label: 'الإجازات والأذونات', icon: 'calendar' as const });
    }
    if (peopleItems.length) sections.push({ caption: 'الأفراد', items: peopleItems });

    const accessItems = [];
    if (has(IdentityPermissions.Roles.View)) {
      accessItems.push({ path: '/roles', label: 'الأدوار والصلاحيات', icon: 'shield' as const });
    }
    if (has(HrPermissions.Employees.AssignPermissions)) {
      accessItems.push({ path: '/permissions', label: 'مصفوفة الصلاحيات', icon: 'key' as const });
    }
    if (accessItems.length) sections.push({ caption: 'الصلاحيات', items: accessItems });

    const setupItems = [];
    if (has(SettingsPermissions.View)) {
      setupItems.push({ path: '/lookups', label: 'البيانات الأساسية', icon: 'list' as const });
    }
    // H6: /settings hosts password policy only (Identity.PasswordPolicy.View), a different gate
    // than /lookups' Settings.View despite the shared "إعدادات"-shaped naming.
    if (has(IdentityPermissions.PasswordPolicy.View)) {
      setupItems.push({ path: '/settings', label: 'الإعدادات', icon: 'settings' as const });
    }
    if (setupItems.length) sections.push({ caption: 'الإعداد', items: setupItems });

    return sections;
  });

  protected toggleCollapse(): void {
    this.collapsed.update((value) => !value);
    writeBoolean(COLLAPSE_KEY, this.collapsed());
  }

  protected toggleTheme(): void {
    const next = this.theme() === 'dark' ? 'light' : 'dark';
    this.theme.set(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // theme just won't persist across reloads — not fatal
    }
  }

  protected async signOut(): Promise<void> {
    await firstValueFrom(this.authService.revoke());
    await this.router.navigateByUrl('/login');
  }
}

function readBoolean(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeBoolean(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // ignore
  }
}

function readTheme(): 'light' | 'dark' {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') {
      document.documentElement.setAttribute('data-theme', stored);
      return stored;
    }
  } catch {
    // fall through to system preference
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
