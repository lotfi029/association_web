# association_web: review standards

What a reviewer judges by reading. What a script can check is not here: `npm run check` runs those checks, and a rule that can
become a check moves there. The working rules are in `CLAUDE.md`. Paths are under `src/app/`; `lines/` is `features/kitchen/lines/`.

## A call whose answer may be lost

The connection can drop after the API did the work. These rules bind every call that writes. The shared parts are
`core/errors/lost-answer.ts` (the sentences, `noAnswer`) and `core/errors/request-key.ts` (`RequestKey`, the one-time number).

1. **Compare what was sent with what the window holds now.**
   - Why: the window may have been closed and opened again, and then it holds another number, so pressing again could do the step
     twice.
   - Compare: `RequestKey.holds(sent)`, asked by `LineStore.sayLost` (`lines/window/line-store.ts`) and by `receiptRefusal`
     (`features/kitchen-store/drawers/purchase-order-drawer.ts`).
2. **Never take a record made by someone else as proof that this request went through.**
   - Why: «it was done» about something that was not done leaves it undone.
   - Compare: `madeByPurchase` (`lines/sent-purchase.ts`) and `RowEdits` (`lines/window/row-edits.ts`): the record was not there
     when the request was sent, and it carries exactly what was sent.
3. **Keep a message about one step through other actions, until that step is settled.**
   - Why: another action says nothing about the lost step, and without the message nobody goes back to it.
   - Compare: `RowEdits` keeps a sentence for each row, and `LineStore` watches each lost step by itself (`lostSteps`, `settle`)
     and keeps a sentence for each (`sentences`). `LineStore.failure` is only for a refusal: the next action clears it.
4. **Say that an answer was lost also after the window was closed.**
   - Why: the person left believing that it was done.
   - Compare: the toast in `LineStore.sayLost`, in `sendReceipt` (`purchase-order-drawer.ts`) and in `save` of
     `features/kitchen/shared/meal-move.ts`.

What the same code and its specs also guard:

- **Promise a safe repeat only when it is one.** `SAFE_TO_REPEAT` is for a request that carries its number, in a window that still
  holds it; `safeToRepeat` also names the step, for a sentence that can stand beside another step's button (the line's own).
  Everything else says `mayBeMade` or `mayBeDone`.
- **Keep the number after a lost answer and after a refusal,** so the corrected request goes with it. Take a new one after a
  success, after `savedBefore`, when the window opens again, and once a read shows that the lost step was done.
- **Let the same request go again as it was.** What is left now may already count it, so a check of the form must not stop it
  (`RequestKey.repeats`).
- **Read the record again after a lost answer, and conclude nothing from a read that failed.** Once the step is seen to be done,
  say so (`wasDone`) and clear what was typed for it.

The specs to compare with: `core/errors/request-key.spec.ts`, `lines/line-request-key.spec.ts`, `lines/line-lost-answer.spec.ts`.

## Also judge

Each of these is a rule in `CLAUDE.md`; read it there.

- One component per job: is this a second copy of something that exists? («Structure»)
- Names, never ids, and «—» while a name is loading (R1).
- The server's own text for an error, never parsed or replaced («Show the server's text»).
- «—», never 0, for an amount the reader may not see («Money»).
