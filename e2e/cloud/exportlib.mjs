// The browser walk of «تصدير» in a list and in its window, shared by inv-export.mjs, fin-export.mjs, ben-export.mjs and kit-export.mjs.
import { readFileSync } from 'node:fs';
import { failedCalls, latinWords, settled, visit } from './login.mjs';

export const SCREENS = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, touch: true } };
export const visible = (locator) => locator.filter({ visible: true }).first();
export const named = (scope, name) => visible(scope.getByRole('button', { name }));

/** What each step ends with, and the walk of one list. `shots`: a folder for a picture of each step. */
export function exportWalk(proof, shots) {
  async function clean(s, label) {
    const failed = failedCalls(s.net);
    proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
    const latin = await latinWords(s.page);
    proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
    const wide = await s.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    proof.check(`${label}: nothing scrolls sideways`, wide[0] <= wide[1], wide.join('/'));
    await proof.step(s, label);
    if (shots) await s.page.screenshot({ path: `${shots}/${proof.name}-${label.replace(/[^A-Za-z-]+/g, '-')}.png` });
  }

  /** Presses «تصدير» on the page or in a window, then `format`; what was asked and the first bytes of the file that came. */
  async function exported(within, testId, format) {
    const page = within.page?.() ?? within;
    await visible(within.locator(`[data-testid="${testId}"]`)).click();
    const [request, download] = await Promise.all([page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/export')), page.waitForEvent('download'), visible(within.locator(`[data-action-id="${format}"]`)).click()]);
    return { body: request.postDataJSON(), name: download.suggestedFilename(), bytes: readFileSync(await download.path()).subarray(0, 4).toString('latin1') };
  }

  /**
   * One list: `path` its address (its first list button `ready`, or words typed in its search box), `ids` what is ticked in it, `menu` its «تصدير»,
   * `one` its window's, `next` another list button (without it the first choice of the filters' first list is taken), `stays` for a list with neither, `sheet` whether «إكسل» is for this person.
   */
  async function walkList(s, at, { list, path, ready, search, ids, menu, one, next, stays, sheet }) {
    const { page } = s;
    const label = `${at} ${list}`;
    await visit(page, path);
    await settled(page);
    if (ready) {
      await named(page, new RegExp(`^${ready}`)).click();
      await settled(page);
    }
    if (search) {
      await visible(page.locator('input[type="search"]')).fill(search);
      await page.waitForTimeout(600); // the box waits for the typing to end
      await settled(page);
    }
    for (const id of ids) {
      await visible(page.locator(`[data-row-id="${id}"] :is([role="checkbox"], input[type="checkbox"])`)).click({ timeout: 8000 }).catch(async (error) => {
        if (shots) await page.screenshot({ path: `${shots}/${proof.name}-missing.png` });
        throw new Error(`${label}: no tick box on ${id} at ${page.url()}`, { cause: error });
      });
    }
    await clean(s, `${label} chosen`);
    const pdf = await exported(page, menu, 'pdf');
    proof.check(`${label}: one PDF of both, in the order they were chosen`, pdf.bytes === '%PDF' && JSON.stringify(pdf.body) === JSON.stringify({ ids, format: 'pdf' }), JSON.stringify(pdf));
    await settled(page);
    if (sheet) {
      const xlsx = await exported(page, menu, 'xlsx');
      proof.check(`${label}: one sheet of both`, xlsx.bytes.startsWith('PK') && xlsx.name.endsWith('.xlsx'), JSON.stringify(xlsx));
      await settled(page);
    } else {
      await visible(page.locator(`[data-testid="${menu}"]`)).click();
      proof.check(`${label}: «إكسل» is not offered`, (await page.getByRole('button', { name: /^إكسل/ }).count()) === 0);
      await page.keyboard.press('Escape');
    }
    if (!stays) {
      if (next) await named(page, new RegExp(`^${next}`)).click();
      else {
        await visible(page.getByTestId('filters-open')).click();
        await visible(page.getByRole('dialog').locator('select')).selectOption({ index: 1 });
        await page.keyboard.press('Escape');
      }
      await settled(page);
      proof.check(`${label}: another list drops the choice`, (await page.locator('.ams-table-shell__selbar').count()) === 0);
    }

    if (!one) return;
    const url = new URL(path, 'http://x');
    url.searchParams.set('open', ids[0]);
    await visit(page, url.pathname + url.search);
    const win = visible(page.getByRole('dialog'));
    await win.waitFor();
    await settled(page);
    await clean(s, `${label} window`);
    const single = await exported(win, one, 'pdf');
    proof.check(`${label}: its window gives the draft itself`, single.bytes === '%PDF' && single.body.ids.join() === ids[0], JSON.stringify(single));
    await settled(page);
    await clean(s, `${label} done`);
  }

  return { clean, walkList };
}
