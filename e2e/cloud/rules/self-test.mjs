// The check is tested itself: a small page that keeps every rule must pass, and the same page with one thing broken must fail for
// that rule. Then a page made today must be checked in full, and the exceptions are given what they must refuse.
import { join } from 'node:path';
import * as catalog from '../../../src/app/core/permissions/permissions.ts';
import { context, newPage, open, thrown } from './browser.mjs';
import { exceptionFaults, judge } from './lists.mjs';
import { inPage, RULE_NAMES } from './measure.mjs';
import { DESIGN_SYSTEM, menuPages } from './pages.mjs';
import { measure, opensWindows, SIZES, statesOf, windowOf } from './run.mjs';
import { letterReader } from './letters.mjs';
import * as frame from './scrolling.mjs';
import { everyPermission, READER, serve, STATES } from './server.mjs';

const PAGE = { id: 'sample', path: '/' };
const [DESKTOP, TABLET, PHONE] = [SIZES[1], SIZES[4], SIZES[5]];

const GOOD = `<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><style>
  :root { --accent: #0e7c86; --danger: #b91c1c } * { box-sizing: border-box; font: 14px/22px sans-serif } body { margin: 0; display: flex; height: 100dvh }
  button, input { height: 38px; padding: 0 16px; border: 1px solid #ccc; border-radius: 8px; background: #fff; white-space: nowrap }
  .main { background: var(--accent); color: #fff } .icon { width: 38px; padding: 0 } td button, .pager button { height: 32px } input { width: 160px }
  app-sidebar { width: 256px; flex: none } app-sidebar a { display: flex; align-items: center; height: 40px }
  main { flex: 1; min-width: 0; padding: 32px; display: flex; flex-direction: column } header, .line, .cards { display: flex; gap: 16px } header { justify-content: space-between }
  .content { flex: 1; min-height: 0; overflow: hidden auto; position: relative } .content > :first-child { margin-top: 12px } .rest { height: 900px }
  h1 { font-size: 26px; line-height: 38px; margin: 0 } [role=tab] { height: 44px; border: 0 } label { display: block }
  .cards > section { flex: 1 1 0; min-width: 0; height: 120px; border: 1px solid #ccc; border-radius: 16px } .check { min-height: 44px } .bar { display: none }
  .name { margin-bottom: 4px } .hint { display: block; margin-top: 4px }
  .window { position: fixed; inset: 40px auto 40px 40px; width: 480px; background: #fff; display: flex; flex-direction: column } .window h2 { margin: 0; flex: none }
  .foot { flex: none; padding: 12px 16px; display: flex; gap: 8px } .form { flex: 1; min-height: 0; overflow: hidden auto } .long { height: 1500px } .red { color: var(--danger) }
  .figure { flex: 1 1 0; min-width: 0; height: 90px; border: 1px solid #ccc; border-radius: 16px } .figure b { display: block; font-size: 28px; line-height: 40px }
  table { border-collapse: separate; border-spacing: 0; width: 100% } tbody td { height: 1600px; padding: 0 } thead th { position: sticky; top: 0; height: 42px; background: #eee }
  .drop { position: relative } .list { position: absolute; top: 100%; left: 0; width: 160px; z-index: 5; background: #fff } .list[hidden] { display: none } .list button { display: block; width: 100%; height: 40px; border: 0 }
  @media (max-width: 900px) { .list button { height: 44px } button, input, td button, .pager button { height: 44px } .icon { width: 44px } app-sidebar { display: none } .bar { display: block; position: fixed; inset: auto 0 0 0; height: 56px }
    main { padding-bottom: 124px } header .main { position: fixed; inset: auto 16px 64px 16px } }
  @media (max-width: 560px) { .line, .cards:not(.figures) { flex-direction: column } .figures { gap: 8px } main { padding: 16px 16px 124px } .cards > section { flex: none } .window { width: 310px } }
</style><body><app-root hidden><i></i></app-root><app-sidebar><nav class="sb__scroll"><a class="item" href="#">الأصناف</a><a href="#">المخازن</a></nav></app-sidebar>
<main><header><h1>الأصناف</h1><div class="line"><button class="other">تصدير</button><span class="drop"><button aria-haspopup="true" onclick="this.nextElementSibling.hidden = !this.nextElementSibling.hidden">المزيد</button><span class="list" hidden><button>نسخ</button><button>أرشفة</button></span></span><button class="main">صنف جديد</button></div></header>
  <div class="cards figures"><div class="figure"><b>27</b>صنفًا</div><div class="figure other-figure"><b>—</b>مخزنًا</div><div class="figure"><b>3</b>تحت الحد</div></div>
  <input type="search" class="search" aria-label="ابحث"><div role="tablist"><button role="tab" class="tab">الآن</button><button role="tab">السجل</button></div>
  <div class="content"><label class="name" for="q">اسم الصنف</label><div class="line"><span><input id="q" aria-describedby="q-hint"><span class="hint" id="q-hint">كما في الفاتورة</span></span><button class="beside">بحث</button><button class="icon" aria-label="طباعة"><svg width="18" height="18"></svg></button></div>
  <label class="check"><input type="checkbox" style="height:18px;width:18px"> النشط فقط</label>
  <div class="cards"><section class="box"><h2>الرصيد</h2></section><section class="box second"><h2>الحركة</h2></section></div>
  <div class="inner"><div class="rest"></div></div>
  <table><thead><tr><th>الصنف</th><th>الإجراء</th></tr></thead><tbody><tr><td>أرز مصري</td><td><button class="row">صرف</button> <button>تعديل</button></td></tr>
  <tr class="second-row"><td class="before">زيت</td><td><button class="second-button">تعديل</button></td></tr></tbody></table><p class="last">آخر صف</p></div>
  <ams-pager><nav class="pager"><button>التالي</button></nav></ams-pager>
</main><nav class="bar"></nav></body></html>`;

const WINDOW = '<div class="window" role="dialog" aria-modal="true"><h2>صنف جديد</h2><div class="form"><p class="wide"><input></p><p class="long"></p></div><div class="foot"><button class="main save">حفظ</button><button class="second-one">حفظ وإضافة</button><button class="cancel">إلغاء</button></div></div>';

/** A list of its own at the top of the content. */
const LIST = ['<label class="name"', `<div class="ams-frame-scroll area"><table class="few"><tbody>${'<tr><td>زيت</td></tr>'.repeat(9)}</tbody></table></div><label class="name"`];
const few = (row, area) => ({ html: LIST, css: `.few tbody td { height: ${row}px } .area { height: ${area}px; overflow: hidden auto }` });
/** Something in the first cell, and at the end of the content. */
const cell = (html, css) => ({ html: ['>أرز مصري<', `>${html}<`], css });
const last = (html, css) => ({ html: ['>آخر صف<', `>${html}<`], css });
/** The content as the page's list, with this at its top. `.high` is higher than its room, `.one` a row of a table. */
const listed = (html) => ({
  html: ['<div class="content">', `<ams-list-frame style="display: contents"><div class="content ams-frame-scroll">${html}`],
  css: '.high { height: 700px } .one tbody td { height: 56px } .ams-row-cards { list-style: none; padding: 0 } .ams-row-cards .tall { height: 900px }',
});
const ONE_ROW = '<table class="one"><tbody><tr><td>زيت</td></tr></tbody></table>';
const ONE_CARD = '<ul class="ams-row-cards"><li>زيت</li></ul>';
const items = (css) => ({ html: ['<table>', '<ul class="items"><li><span>أرز</span><button>تعديل</button><button>إيقاف</button></li><li><span>زيت عباد الشمس</span><button>تعديل</button><button>إيقاف</button></li></ul><table>'], css: `.items { list-style: none; padding: 0 } .items li { display: flex; gap: 8px } ${css}` });

/** `[rule, what is broken, how, the size, what is said]`: `css` is added, `html` changes the page, `move` puts the first part at the
 * start of the second. One for each thing a rule says; where one rule says many, the words tell which was found. */
const BROKEN = [
  ['heights', 'a button of 40px', { css: '.beside { height: 40px }' }],
  ['heights', 'a button of 32px outside a row', { css: '.beside { height: 32px }' }],
  ['heights', 'a button of 36px in a row', { css: '.row { height: 36px }' }],
  ['heights', 'a button of 70px with one word in its middle', { css: '.beside { height: 70px }' }],
  ['heights', 'a field of 50px', { css: '#q { height: 50px }' }],
  ['heights', 'an icon alone that is not square', { css: '.icon { width: 44px }' }],
  ['heights', 'a tab of 38px', { css: '.tab { height: 38px }' }],
  ['heights', 'a menu item of 36px', { css: '.item { height: 36px }' }],
  ['heights', 'a button of 38px on a phone', { css: '.beside { height: 38px }' }, PHONE],
  ['row', 'a button lower than the field beside it', { css: '.beside { position: relative; top: 3px }' }],
  ['row', 'two heights in one row', { css: '.row { height: 38px }' }],
  ['field', 'a name 10px above its field', { css: '.name { margin-bottom: 10px }' }],
  ['field', 'a hint 12px under its field', { css: '.hint { margin-top: 12px }' }],
  ['rows', 'a row taller than the others', { css: '.second-row td { height: 1630px }' }, DESKTOP, /high in a list/],
  ['rows', 'a button of a row over its middle', { css: '.second-row td { vertical-align: top }' }, DESKTOP, /the middle of its row/],
  ['rows', 'buttons of rows that start at two lines', { css: '.second-row td { text-align: end }' }, DESKTOP, /from the line/],
  ['rows', 'a button of a row in another column', { move: ['.second-button', '.before'] }, DESKTOP, /not in its last column/],
  ['cells', 'two texts of a cell over each other', { html: ['>أرز مصري<', '><span>أرز مصري</span> <b class="on">120.00</b><'], css: '.on { margin-right: -30px }' }, DESKTOP, /lies over/],
  ['cells', 'a number that runs out of its cell', { html: ['>أرز مصري<', '><b class="on">120.00</b><'], css: '.on { position: relative; right: -30px }' }, DESKTOP, /out of its cell/],
  ['cells', 'a number broken into lines', { html: ['>أرز مصري<', '><b class="on">9,876,543.21</b><'], css: '.on { display: block; width: 40px; overflow-wrap: anywhere }' }, DESKTOP, /broken into lines/],
  ['cells', 'a cut number', { html: ['>أرز مصري<', '><b class="on">9,876,543.21</b><'], css: '.on { display: block; width: 40px; overflow: hidden; white-space: nowrap }' }, DESKTOP, /is cut/],
  ['text', 'a code broken after its hyphen', cell('<b class="on">REC-000001</b>', '.on { display: block; width: 60px }'), DESKTOP, /^the number or code .* is broken/],
  ['text', 'a word broken into letters', cell('<b class="on">الرئيسية</b>', '.on { display: block; width: 20px; overflow-wrap: anywhere }'), DESKTOP, /^the word .* is broken/],
  ['text', 'a name that stands one word a line', cell('<b class="on">كرتونة مواد غذائية متكاملة للأسر</b>', '.on { display: block; width: 50px }'), DESKTOP, /^a text of 5 words stands on/],
  ['text', 'the name of a row on two lines', cell('<b class="ams-row__name on">كرتونة مواد غذائية متكاملة للأسر الأولى بالرعاية</b>', '.on { display: block; width: 160px; white-space: normal; overflow: visible }'), DESKTOP, /^the name of a row stands on/],
  ['text', 'a currency on a line of its own', cell('<b class="on">9,876,543.21 ج.م.</b>', '.on { display: block; width: 90px }'), DESKTOP, /on a line of its own/],
  ['text', 'a currency on the right of its number', cell('<b class="on">120.00 ج.م.</b>', '.on { direction: ltr; unicode-bidi: isolate }'), DESKTOP, /the currency stands on the right/],
  ['text', 'a phone number at the left of its place', last('01012345678', '.last { direction: ltr }'), DESKTOP, /from the right edge of its place/],
  ['text', 'a code cut with «…»', cell('<b class="on">REC-000001</b>', '.on { display: block; width: 60px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }'), DESKTOP, /is cut in its middle/],
  ['text', 'a short text that hides its number', cell('<b class="on">المستلم منها 1,234</b>', '.on { display: block; width: 50px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }'), DESKTOP, /hides the number/],
  ['text', 'a pill cut to its dot', cell('<b class="ams-pill">مرتجع جزئيًا</b>', '.ams-pill { display: block; width: 8px; overflow: hidden; white-space: nowrap }'), DESKTOP, /a pill that shows none/],
  ['text', 'a text over the line of its row', cell('<b class="on">120.00</b>', '.on { position: relative; top: -795px }'), DESKTOP, /runs out of its row/],
  ['lists', 'a list with two whole rows in sight', few(56, 120), DESKTOP, /^2 whole rows/],
  ['lists', 'a row half shown at the end of a list', few(56, 200), DESKTOP, /^a row half shown/],
  ['lists', 'rows of three lines', few(100, 420), DESKTOP, /one fixed height/],
  ['lists', 'cards where a table has its room', last('<b class="ams-table-cards">أرز مصري</b>', '.ams-table-cards { display: block }'), DESKTOP, /^a table drawn as cards/],
  ['lists', 'one icon on a line of its own', { html: ['<label class="check">', '<p><button class="icon" aria-label="الأعمدة"><svg width="18" height="18"></svg></button></p><label class="check">'] }, DESKTOP, /^an icon alone/],
  ['place', 'a name that runs out of its card', { html: ['<h2>الرصيد</h2>', `<h2 class="wide-name">${'كرتونة مواد غذائية متكاملة '.repeat(6)}</h2>`], css: '.wide-name { white-space: nowrap }' }, DESKTOP, /out of its card/],
  ['place', 'a text right under the tabs', { css: '.content > :first-child { margin-top: 0 }' }, DESKTOP, /under the tabs/],
  ['place', 'a mark underlined with its link', last('<a href="#" class="back">كل الأصناف</a>', '.back { text-decoration: underline } .back::after { content: "/" }'), DESKTOP, /^the mark/],
  ['place', 'numbers away from their title', { html: ['<td>أرز مصري</td>', '<td class="far">1234</td>'], css: '.far { text-align: end }' }, DESKTOP, /from the edges of the title/],
  ['place', 'buttons of a list that start at two lines', items(''), DESKTOP, /where the buttons of the other items start/],
  ['place', 'a button of a list on a line of its own', items('.items li { flex-wrap: wrap } .items span { flex: 1 } .items button + button { flex-basis: 100% }'), DESKTOP, /on a line of its own/],
  ['place', 'a pager over the rows it pages through', { window: true, html: ['<p class="long"></p>', '<div><ams-pager><nav class="pager"><button>التالي</button></nav></ams-pager><ul class="long"><li>أرز</li></ul></div>'] }, DESKTOP, /no row of its list/],
  ['titles', 'column titles that scroll away', { css: 'thead th { position: static }' }],
  ['titles', 'column titles that scroll away on a phone', { css: 'thead th { position: static }' }, PHONE],
  ['first', 'a table under figures that fill the room', listed(`<div class="high">27 صنفًا</div>${ONE_ROW}`), DESKTOP, /^no whole row/],
  ['first', 'a table under steps to take that fill the room', listed(`<div class="high"><button>ابدأ</button></div>${ONE_ROW}`), SIZES[2], /^no whole row/],
  ['first', 'cards under figures that fill the room of a phone', listed(`<div class="high">27 صنفًا</div>${ONE_CARD}`), PHONE, /^no whole row/],
  ['figures', 'a figure higher than the one beside it', { css: '.figures { align-items: flex-start } .other-figure { height: 110px }' }],
  ['figures', 'a figure wider than the others', { css: '.other-figure { flex-grow: 1.2 }' }],
  ['figures', 'four figures in one row of a phone', { css: '.figure b { font-size: 20px }', html: ['<div class="figure"><b>27', '<div class="figure"><b>9</b>أقسام</div><div class="figure"><b>27'] }, PHONE, /4 figures/],
  ['cut', 'a cut word on a button', { css: '.beside { width: 40px; padding: 0 4px; overflow: hidden; text-overflow: ellipsis }', html: ['>بحث<', '>بحث في كل الأصناف<'] }],
  ['cut', 'a word wider than its button', { css: '.beside { width: 40px }', html: ['>بحث<', '>بحث في كل الأصناف<'] }],
  ['cut', 'a cut tab', { css: '.tab { width: 30px; padding: 0; overflow: hidden }', html: ['>الآن<', '>المطلوب الآن<'] }],
  ['cut', 'a cut menu item', { css: '.item { width: 20px; overflow: hidden }' }],
  ['cut', 'a cut title', { css: 'h1 { width: 40px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }' }],
  ['cut', 'a cut name of a field', { css: '.name { width: 30px; overflow: hidden; white-space: nowrap }' }],
  ['cards', 'a card wider than the one beside it', { css: '.cards > .second { flex: 1.1 1 0 }' }],
  ['cards', 'a card that starts lower', { css: '.second { margin-top: 3px }' }],
  ['touch', 'a check of 20px on a phone', { css: '.check { min-height: 0; height: 20px }' }, PHONE],
  ['touch', 'an icon 30px wide on a phone', { css: '.icon { width: 30px }' }, PHONE],
  ['touch', 'a word to press of 43px on a phone', { html: ['>آخر صف<', '><ams-opener><button class="word">أرز</button></ams-opener><'], css: '.word { width: 60px; height: 43px }' }, PHONE, /60 by 43px/],
  ['touch', 'a field of 42px in a frame of 44px on a phone', { html: ['<input type="search"', '<span class="around"><input type="search"'], css: '.around { display: flex; align-items: center; height: 44px; border: 1px solid #ccc } .around > :first-child { height: 42px; border: 0 } .around > :not(:first-child) { display: none }' }, PHONE, /42px of the field/],
  ['cut', 'a value cut in the card of a phone', { html: ['>آخر صف<', '><ul class="ams-row-cards"><li><b class="long-name">كرتونة مواد غذائية متكاملة</b></li></ul><'], css: '.long-name { display: block; width: 60px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }' }, PHONE, /card of a phone/],
  ['window', 'a figure cut as the window opens on a phone', { window: true, html: ['<p class="wide">', '<div class="cards figures"><div class="figure"><b>27</b>صنفًا</div><div class="figure"><b>3</b>مخزنًا</div></div><p class="wide">'], css: '.window { top: auto; bottom: 0; height: 230px } .form .figures { display: grid }' }, PHONE, /a figure is cut/],
  ['menus', 'a menu over the top of the window', { css: '.list { top: auto; bottom: 100% }' }, DESKTOP, /outside the window/],
  ['menus', 'a menu that scrolls itself, over the top of the window', { css: '.list { top: auto; bottom: 100%; height: 50px; overflow: hidden auto }' }, DESKTOP, /outside the window/],
  ['menus', 'a menu past the side of a phone', { css: '.list { left: 300px }' }, PHONE, /past the side/],
  ['menus', 'a menu that the part around it cuts', { move: ['.drop', '.content'], css: '.list { top: auto; bottom: 100% }' }, DESKTOP, /cuts it/],
  ['menus', 'a menu under what stands beside it', { css: '.list { z-index: -1 } main { background: #fff } .content { background: #fff }' }, DESKTOP, /is covered/],
  ['menus', 'a line of a menu of 32px', { css: '.list button { height: 32px }' }, DESKTOP, /32px high, not 40/],
  ['menus', 'a line of a menu of 40px on a phone', { css: '.list button { height: 40px }' }, PHONE, /40px high, not 44/],
  ['main', 'the main button under the title', { css: 'header { display: block } header .line { margin-top: 24px; justify-content: end }' }],
  ['main', 'the main button away from the edge', { css: 'header .line { margin-left: 60px }' }],
  ['main', 'the last button of a title with no main one away from the edge', { css: 'header .line { margin-left: 60px }', html: ['class="main">صنف', 'class="plain">صنف'] }],
  ['main', 'two main buttons', { html: ['class="beside"', 'class="beside main"'] }],
  ['main', 'the main button not fixed on a phone', { css: 'header .main { position: static }' }, PHONE],
  ['main', 'the main button not fixed on a tablet', { css: 'header .main { position: static }' }, TABLET],
  ['main', 'a window with «إلغاء» first', { window: true, css: '.cancel { order: -1 }' }],
  ['main', 'a window with «إلغاء» before another button', { window: true, css: '.second-one { order: 1 }' }],
  ['main', 'a window with its buttons in the middle', { window: true, css: '.foot { margin-bottom: 200px }' }],
  ['main', 'a dangerous button where the main one stands', { window: true, html: ['class="main save"', 'class="red save"'] }],
  ['window', 'a title that moves with the content of its window', { window: true, css: '.window { display: block; overflow: hidden auto }' }, DESKTOP, /^the title moves/],
  ['window', 'buttons that move with the content of their window', { window: true, move: ['.foot', '.form'] }, DESKTOP, /^a button of its bottom moves/],
  ['window', 'buttons under the end of the window', { window: true, css: '.form { flex: none; height: 700px }' }, DESKTOP, /is outside the window/],
  ['window', 'fields wider than a narrow window', { window: true, css: '.window { width: 360px } .form { overflow: auto } .wide { width: 500px }' }, DESKTOP, /wider than its room/],
  ['scrolling', 'a page that scrolls down', { css: 'body { height: auto; min-height: 100dvh } .content { overflow: visible }' }, DESKTOP, /^is \d+px tall/],
  ['scrolling', 'a page that scrolls to the side', { css: 'body { width: calc(100% + 60px) }' }, DESKTOP, /^is \d+px wide/],
  ['scrolling', 'a shell that scrolls down', { css: 'main { overflow: auto } .content { flex: none; overflow: visible }' }, DESKTOP, /^scrolls down/],
  ['scrolling', 'a shell that scrolls to the side', { css: 'main { overflow: hidden } header { width: 3000px }' }, DESKTOP, /^scrolls to the side/],
  ['scrolling', 'a page shorter than the window', { css: 'body { height: 500px }' }, DESKTOP, /^is 500px tall/],
  ['scrolling', 'a title that scrolls away', { move: ['header', '.content'] }, DESKTOP, /the title is outside/],
  ['scrolling', 'a main button that scrolls away', { move: ['.main', '.content'] }, DESKTOP, /the main button is outside/],
  ['scrolling', 'figures that scroll away on a small laptop', { move: ['.figures', '.content'] }, SIZES[2], /the figures is outside/],
  ['scrolling', 'tabs that scroll away', { move: ['[role=tablist]', '.content'] }, DESKTOP, /the tabs is outside/],
  ['scrolling', 'a search that scrolls away', { move: ['.search', '.content'] }, DESKTOP, /the search is outside/],
  ['scrolling', 'one big number that scrolls away', { css: '.figures { display: none } .rest b { font-size: 28px }', html: ['<div class="rest">', '<div class="rest"><b>27</b>'] }, DESKTOP, /the figures is outside/],
  ['scrolling', 'a pager that leaves the rows of a window', { window: true, html: ['<p class="long"></p>', '<div><ul class="long"><li>أرز</li></ul><ams-pager><nav class="pager"><button>التالي</button></nav></ams-pager></div>'] }, DESKTOP, /the pager is out of sight/],
  ['scrolling', 'a pager under the window', { css: 'ams-pager { position: relative; top: 60px }' }, DESKTOP, /the pager is outside/],
  ['scrolling', 'one scrolling area inside another', { css: '.inner { height: 800px; overflow: auto }' }, DESKTOP, /^scrolls inside/],
  ['scrolling', 'a last row under the main button of a phone', { css: 'main { padding-bottom: 60px } ams-pager { display: none }' }, PHONE, /^is covered by the main button/],
  ['scrolling', 'a last row under the main button of a tablet', { css: 'main { padding-bottom: 60px } ams-pager { display: none }' }, TABLET, /^is covered by the main button/],
  ['scrolling', 'rows that nothing scrolls to', { css: 'body { overflow: clip } main { overflow: clip } .content { flex: none; overflow: visible } ams-pager { display: none }' }, DESKTOP, /^cannot be reached/],
  ['scrolling', 'a button past the side of the window', { css: 'main { overflow: clip } header .line { transform: translateX(-60px) }' }, DESKTOP, /^is cut at the side/],
];

/** `[what is kept, how, the size, the page]`: looks like a fault, and is none. */
const KEPT = [
  ['the figures of a phone, which move with the content', { move: ['.figures', '.content'] }, PHONE],
  ['a title further down in the part that moves', { css: 'body, main { overflow: clip } .low { margin-top: 700px }', html: ['<div class="rest">', '<div class="rest"><h2 class="low">السجل</h2>'] }, DESKTOP],
  ['a card of 120px with one short text at its side that opens something', { html: ['<section class="box">', '<section class="box"><a href="#" class="tile">الأصناف</a>'], css: '.tile { display: block; height: 100px; border: 1px solid #ccc }' }, DESKTOP],
  ['a name cut in the card of a tablet', { html: ['>آخر صف<', '><ul class="ams-row-cards"><li><b class="long-name">كرتونة مواد غذائية متكاملة</b></li></ul><'], css: '.long-name { display: block; width: 60px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }' }, TABLET],
  ['a text of a card that may take one line and hides nothing', { html: ['>آخر صف<', '><ul class="ams-row-cards"><li><span class="whole">كرتونة مواد غذائية متكاملة للأسر</span></li></ul><'], css: '.whole { display: block; width: 90px; height: 22px; -webkit-line-clamp: 1; text-overflow: ellipsis } .last { height: 80px }' }, PHONE],
  ['figures further down in a window of a phone', { window: true, html: ['<p class="wide">', '<p style="height: 700px"></p><div class="cards figures"><div class="figure"><b>27</b>صنفًا</div><div class="figure"><b>3</b>مخزنًا</div></div><p class="wide">'] }, PHONE],
  ['the search of a section, inside its card', { html: ['<h2>الرصيد</h2>', '<h2>الرصيد</h2><input type="search">'], css: '.search { display: none }' }, DESKTOP],
  ['a window drawn inside the part that moves', { window: true, move: ['.window', '.content'] }, DESKTOP],
  ['a pager that stays with the rows of a window', { window: true, css: '.form ams-pager { position: sticky; bottom: 0; display: block; background: #fff }', html: ['<p class="long"></p>', '<div><ul class="long"><li>أرز</li></ul><ams-pager><nav class="pager"><button>التالي</button></nav></ams-pager></div>'] }, DESKTOP],
  ['the hidden lines of a cut name', { css: '.last { position: absolute; bottom: 0; margin: 0; width: 60px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden }', html: ['>آخر صف<', '><a href="#">كرتونة مواد غذائية متكاملة للأسر</a><'] }, DESKTOP],
  ['a long text cut before its number', cell('<b class="on">كرتونة مواد غذائية متكاملة للأسر الأولى بالرعاية 1,234</b>', '.on { display: block; width: 120px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }'), DESKTOP],
  ['buttons of a list that start at one line', items('.items span { flex: 1 }'), DESKTOP],
  ['cards of a phone under filters that are pressed', listed(`<div class="high"><button>متأخر</button></div>${ONE_CARD}`), PHONE],
  ['a card higher than all the room of a phone', listed('<ul class="ams-row-cards"><li class="tall">زيت</li></ul>'), PHONE],
  ['the figures in a record, which are a part of its content', { move: ['.figures', '.content'], css: 'ams-pager { display: none }' }, DESKTOP, { ...PAGE, record: true }],
];

/** Broken on the built app itself, whose font and shared button the rule is about. */
const LETTERS = ['letters', 'letters 4px below the middle', '.ams-btn { padding-top: 10px !important }'];

export async function selfTest(browser, { root, shapes }) {
  const faults = [];
  const script = inPage(frame.READY ? { scrolling: frame.scrolling } : {});
  const c = await browser.newContext({ locale: 'ar-EG' });
  const page = await c.newPage();
  const see = async (size, { css = '', html, move, window: dialog } = {}, of = PAGE) => {
    let text = GOOD.replace('</style>', `${css}</style>`);
    if (dialog) text = text.replace('</body>', `${WINDOW}</body>`);
    if (html) text = text.replace(...html);
    await page.setViewportSize(size);
    await page.setContent(text);
    if (move) await page.evaluate(([part, to]) => document.querySelector(to).prepend(document.querySelector(part)), move);
    await page.evaluate(script);
    return page.evaluate(async (w) => [...window.__measure(w).faults, ...(await window.__menus(w))], windowOf(of, size));
  };
  const line = (f) => `${f.rule}: ${f.part} «${f.text}»: ${f.says}`;
  for (const size of SIZES) {
    for (const dialog of [false, true]) {
      for (const f of await see(size, { window: dialog })) faults.push(`the page that keeps every rule failed at ${size.width}${dialog ? ' with a window' : ''}: ${line(f)}`);
    }
  }
  for (const [rule, name, how, size = DESKTOP, says = /./] of BROKEN) {
    if (!(await see(size, how)).some((f) => f.rule === rule && says.test(f.says))) faults.push(`${rule}: ${name} was not found`);
  }
  for (const [name, how, size, of] of KEPT) for (const f of await see(size, how, of)) faults.push(`${name}, failed: ${line(f)}`);
  await c.close();
  faults.push(...(await appTest(browser, { root, shapes, script })));
  for (const rule of RULE_NAMES) {
    if (rule === 'scrolling' && !frame.READY) continue;
    if (![...BROKEN, LETTERS].some(([r]) => r === rule)) faults.push(`${rule}: nobody breaks it on purpose (BROKEN in rules/self-test.mjs)`);
  }
  const asked = listsTest();
  faults.push(...asked.faults);
  return { faults, tried: BROKEN.length + 2 + asked.tried };
}

async function appTest(browser, { root, shapes, script }) {
  const [rule, name, css] = LETTERS;
  const server = await serve({ root: join(root, 'dist/association_web/browser'), shapes, state: 'normal', permissions: everyPermission(catalog) });
  const c = await context(browser);
  await c.addInitScript(script);
  try {
    const page = await newPage(c);
    await open(page, server.url + DESIGN_SYSTEM[0].path);
    const w = { ...windowOf(DESIGN_SYSTEM[0], DESKTOP), mayScroll: false };
    const read = async () => (await measure(page, w, letterReader())).filter((f) => f.rule === rule);
    // To the page's own buttons with action words on them.
    await page.locator('.ams-btn', { hasText: /^\s*تصدير\s*$/ }).first().scrollIntoViewIfNeeded();
    const before = await read();
    await page.addStyleTag({ content: css });
    const after = await read();
    // And what a made-up answer of the wrong shape does to a page.
    const quiet = await thrown(page);
    await page.evaluate(() => { console.error('ERROR', new TypeError('made up')); document.body.prepend('NaN'); });
    const loud = await thrown(page);
    return [
      ...before.map((f) => `the shared button as it is failed: ${f.part} «${f.text}»: ${f.says}`),
      ...(after.length ? [] : [`${rule}: ${name} was not found`]),
      ...(quiet.length ? [`a page with nothing wrong was reported: ${quiet[0]}`] : []),
      ...(loud.length === 2 ? [] : ['a page that throws and shows NaN was not reported']),
    ];
  } finally {
    await c.close();
    server.close();
  }
}

/** A new page is checked from its first day, and the exceptions refuse what they must and let through what they may. Needs no browser. */
export function listsTest() {
  const fault = { page: 'a', rule: 'heights', part: 'x', size: 390 };
  const e = { page: 'a', rule: 'heights', part: 'x', reason: 'For a good reason' };
  const { reason: _, ...unexplained } = e;
  const judged = (exceptions) => judge([fault], exceptions, new Set(['a', 'b']));
  const [made] = menuPages([{ id: 'new', path: '/new', tabParam: 'tab', tabs: [{ id: 'first' }] }]);
  const wanted = {
    'a page made today is opened': made.id === 'new.first' && made.path === '/new?tab=first',
    'a page made today is opened in every state, and as a reader': [...STATES, READER].every((state) => statesOf(made).includes(state)),
    'a page made today has its windows opened': opensWindows(made),
    'a fault of any page fails': judged([]).failing.length === 1,
    'an exception with no reason fails': [{ ...e, reason: '' }, { ...e, reason: '          .' }, unexplained].every((x) => exceptionFaults([x], ['heights']).length === 1),
    'an exception with a reason passes': exceptionFaults([e], ['heights']).length === 0,
    'an exception excuses its fault': judged([e]).excused.length === 1,
    'an exception does not excuse another size': judged([{ ...e, sizes: [768] }]).failing.length === 1,
    'an exception does not excuse another page': judged([{ ...e, page: 'b' }]).failing.length === 1,
    'an exception that excuses nothing is named': judged([{ ...e, part: 'y' }]).unused.length === 1,
  };
  return { tried: Object.keys(wanted).length, faults: Object.entries(wanted).filter(([, ok]) => !ok).map(([name]) => `the lists: ${name}: it does not`) };
}
