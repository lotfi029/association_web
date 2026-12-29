import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { itemsScreen, type ItemsScreen } from '../edit/item-edit.fixture';
import { itemsWorld, type ItemsWorld, MANAGER, ok, refuse, screen, words } from '../item.fixture';

/** «متغيرات جديدة» from «المتغيرات» of an item; the server works the combinations out. */
describe('new variants of an item', () => {
  let world: ItemsWorld;
  let page: ItemsScreen;
  const form = (): HTMLElement => page.at('variants-dialog')!;
  /** The server's answer to «المقاس»: the large one is there already. */
  const row = (value: string, nameAr: string, exists: boolean) => ({ code: `ITM-CHAIR-${value}`, nameAr: `كرسي متحرك ${nameAr}`, variantKey: value, valueIds: [`v-${value.toLowerCase()}`], exists, stockUomId: 'pc', stockUomNameAr: 'قطعة' });

  beforeEach(async () => {
    screen();
    world = itemsWorld();
    page = itemsScreen(world);
    world.answer = (req) => (req.url.endsWith('/variants/preview') ? ok([row('L', 'كبير', true), row('M', 'وسط', false)]) : null);
    await page.open(MANAGER, '/chair?section=variants');
    await page.press('متغيرات جديدة');
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });
  const made = (): string[] => world.sent().filter((s) => !s.includes('/preview'));

  it('are the picked combinations that are not there yet, made in one press', async () => {
    await page.tick('كبير', form());
    await page.tick('وسط', form());
    await page.press('إنشاء متغير واحد', form());
    expect(made()).toEqual(['POST /api/inventory/items/chair/variants {"combos":[["v-m"]]}']);
    expect(page.at('variants-dialog')).toBeNull();
  });

  it("a refusal shows the server's own sentence under the combinations, and they stay picked", async () => {
    await page.tick('وسط', form());
    const before = world.answer;
    world.answer = (req) => (req.url.endsWith('/variants') ? refuse(400, 'Validation.Failed', 'x', { Combos: ['من 1 إلى 200 تركيبة.'] }) : before(req));
    await page.press('إنشاء متغير واحد', form());
    expect(words(form().querySelector('[role="alert"]'))).toBe('من 1 إلى 200 تركيبة.');
    expect(page.buttons(form())).toContain('إنشاء متغير واحد');
  });

  it('asks before it drops what was picked', async () => {
    await page.tick('وسط', form());
    await page.press('إلغاء', form());
    expect(words(form())).toContain('تجاهل التغييرات؟');
  });
});
