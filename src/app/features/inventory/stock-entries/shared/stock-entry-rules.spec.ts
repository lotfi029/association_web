import { describe, expect, it } from 'vitest';
import { canCreatePurpose, canSubmitPurpose, isPickablePurpose, reasonRequired, typeOfPurpose } from './stock-entry-rules';

const holder = (...perms: string[]) => (p: string) => perms.includes(p);

/** INV2-S7: the type × purpose matrix and the API `StockEntryAccess` rule per purpose. */
describe('stock entry rules (INV2-S7)', () => {
  it('maps each purpose to its type and never offers KitchenReturn', () => {
    expect(typeOfPurpose('Donation')).toBe('Receipt');
    expect(typeOfPurpose('KitchenReturn')).toBe('Receipt');
    expect(typeOfPurpose('Loss')).toBe('Issue');
    expect(typeOfPurpose('Transfer')).toBe('Transfer');
    expect(isPickablePurpose('Receipt', 'KitchenReturn')).toBe(false);
    expect(isPickablePurpose('Issue', 'Family')).toBe(true);
    expect(canCreatePurpose('KitchenReturn', holder('Inventory.StockEntries.Create', 'Kitchen.Store.Operate'))).toBe(false);
  });

  it('needs StockCounts.Create / Submit on top for a Loss or an internal use', () => {
    const storekeeper = holder('Inventory.StockEntries.Create', 'Inventory.StockEntries.Submit');
    expect(canCreatePurpose('Family', storekeeper)).toBe(true);
    expect(canCreatePurpose('Loss', storekeeper)).toBe(false);
    expect(canCreatePurpose('InternalUse', storekeeper)).toBe(false);
    const manager = holder('Inventory.StockEntries.Create', 'Inventory.StockEntries.Submit', 'Inventory.StockCounts.Create', 'Inventory.StockCounts.Submit');
    expect(canCreatePurpose('Loss', manager)).toBe(true);
    expect(canSubmitPurpose('Loss', manager)).toBe(true);
    expect(canSubmitPurpose('Loss', holder('Inventory.StockEntries.Submit', 'Inventory.StockCounts.Create'))).toBe(false);
  });

  it('lets the kitchen side of a kitchen store author only Donation, Purchase and Kitchen', () => {
    const kitchen = holder('Kitchen.Store.Operate');
    expect(canCreatePurpose('Donation', kitchen)).toBe(true);
    expect(canCreatePurpose('Kitchen', kitchen)).toBe(true);
    expect(canCreatePurpose('Family', kitchen)).toBe(false);
    expect(canCreatePurpose('Transfer', kitchen)).toBe(false);
    expect(canSubmitPurpose('Purchase', kitchen)).toBe(true);
  });

  it('asks a reason for internal use, loss and the two returns', () => {
    expect(['InternalUse', 'Loss', 'FamilyReturn', 'SupplierReturn'].every((p) => reasonRequired(p as never))).toBe(true);
    expect(reasonRequired('Family')).toBe(false);
  });
});
