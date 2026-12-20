import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ActionTile, AmsActionTiles } from './action-tiles';

@Component({
  imports: [AmsActionTiles],
  template: `<ams-action-tiles [tiles]="tiles" (picked)="picked.push($event)" />`,
})
class Host {
  readonly tiles: readonly ActionTile[] = [
    { id: 'in', icon: 'arrowDown', title: 'قبض', line: 'تبرع', tone: 'in' },
    { id: 'move', icon: 'arrowsLR', title: 'تحويل', line: 'بين حسابين', tone: 'move' },
  ];
  readonly picked: string[] = [];
}

describe('ams-action-tiles (FRD)', () => {
  it('renders buttons with their tone and emits the picked id', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const tiles = [...el.querySelectorAll<HTMLButtonElement>('button[data-tile]')];
    expect(tiles.map((t) => t.querySelector('b')?.textContent)).toEqual(['قبض', 'تحويل']);
    expect(tiles[1].classList.contains('ams-tiles__tile--move')).toBe(true);
    tiles[1].click();
    expect(fixture.componentInstance.picked).toEqual(['move']);
  });
});
