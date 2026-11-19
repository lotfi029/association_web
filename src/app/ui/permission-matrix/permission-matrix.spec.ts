import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AmsPermissionMatrix,
  PermissionMatrixChange,
  PermissionMatrixEntry,
  PermissionMatrixMode,
  PermissionMatrixRow,
} from './permission-matrix';

const entry = (permission: string, labelAr: string): PermissionMatrixEntry => {
  const [module, entity, action] = permission.split('.');
  return { permission, module, entity, action, labelAr, isDangerous: false };
};

const CATALOG: PermissionMatrixEntry[] = [
  entry('HR.Employees.View', 'عرض الموظفين'),
  entry('HR.Employees.Create', 'إنشاء موظف'),
  entry('HR.Departments.View', 'عرض الأقسام'),
  entry('Inventory.Items.View', 'عرض الأصناف'),
];

@Component({
  imports: [AmsPermissionMatrix],
  template: `<ams-permission-matrix [catalog]="catalog" [rows]="rows()" [mode]="mode()" [filterText]="filter()"
    (stateChanged)="changes.push($event)" />`,
})
class Host {
  readonly catalog = CATALOG;
  readonly rows = signal<ReadonlyMap<string, PermissionMatrixRow>>(new Map());
  readonly mode = signal<PermissionMatrixMode>('tri');
  readonly filter = signal('');
  readonly changes: PermissionMatrixChange[] = [];
}

function setup(rows: [string, PermissionMatrixRow][] = [], mode: PermissionMatrixMode = 'tri') {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.rows.set(new Map(rows));
  fixture.componentInstance.mode.set(mode);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const button = (text: string, root: ParentNode = el) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
  const click = (b: HTMLElement) => {
    b.click();
    fixture.detectChanges();
  };
  const module = (key: string) => el.querySelector<HTMLElement>(`[data-module="${key}"]`)!;
  const open = (key: string) => !module(key).querySelector<HTMLElement>('.ams-pm__module-body')!.hidden;
  return { fixture, el, host: fixture.componentInstance, button, click, module, open };
}

describe('ams-permission-matrix (option A, collapsible sections)', () => {
  afterEach(() => document.body.replaceChildren());

  it('starts with every module closed, counts in each heading', () => {
    const { el, open } = setup([['HR.Employees.View', { state: 'granted' }], ['HR.Departments.View', { state: 'denied', dirty: true }]]);
    expect(open('HR')).toBe(false);
    expect(open('Inventory')).toBe(false);
    const head = el.querySelector('[data-module="HR"] .ams-pm__module-head')!;
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(head.textContent).toContain('1 سماح · 1 منع · 3 صلاحية');
    expect(head.textContent).toContain('1 معدّلة');
  });

  it('opens a module with its groups, and opens / closes all', () => {
    const { el, click, open, button } = setup();
    click(el.querySelector<HTMLElement>('[data-module="HR"] .ams-pm__module-head')!);
    expect(open('HR')).toBe(true);
    expect(open('Inventory')).toBe(false);
    const bodies = [...el.querySelectorAll<HTMLElement>('[data-module="HR"] .ams-pm__entity-body')];
    expect(bodies.every((b) => !b.hidden)).toBe(true);
    click(button('طي الكل'));
    expect(open('HR')).toBe(false);
    click(button('فتح الكل'));
    expect(open('HR') && open('Inventory')).toBe(true);
  });

  it('a search opens every match', () => {
    const { fixture, open } = setup();
    fixture.componentInstance.filter.set('الأصناف');
    fixture.detectChanges();
    expect(open('Inventory')).toBe(true);
  });

  it('bulk grant emits one change per row it can grant, skipping locked ones', () => {
    const { el, host, click, button, module } = setup([
      ['HR.Employees.Create', { state: 'inherited', grantLocked: true }],
      ['HR.Departments.View', { state: 'granted' }],
    ]);
    click(el.querySelector<HTMLElement>('[data-module="HR"] .ams-pm__module-head')!);
    click(button('سماح للكل', module('HR')));
    expect(host.changes).toEqual([{ permission: 'HR.Employees.View', state: 'granted' }]);
  });

  it('the view filter shows only the set rows', () => {
    const { el, click } = setup([['Inventory.Items.View', { state: 'denied' }]]);
    click(el.querySelector<HTMLElement>('[data-segment="set"]')!);
    expect(el.querySelector('[data-module="HR"]')).toBeNull();
    expect(el.querySelectorAll('.ams-pm__row').length).toBe(1);
  });

  it('a role matrix counts «n من N»', () => {
    const { el } = setup([['HR.Employees.View', { state: 'granted' }]], 'boolean');
    expect(el.querySelector('[data-module="HR"] .ams-pm__count')!.textContent).toContain('1 من 3');
  });
});
