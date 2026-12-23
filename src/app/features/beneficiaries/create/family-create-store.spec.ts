import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { BeneficiaryAttachmentsApiService } from '@data/beneficiaries/beneficiary-attachments-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { choosePlace } from './family-create';
import { FamilyCreateStore } from './family-create-store';
import { createdText } from './family-create-text';

const NID = '29001011234567';
const place = { governorateId: 'g', governorateAr: 'المنيا', centerId: 'c', centerAr: 'ملوي', villageId: null, villageAr: null };
const refused = (title: string) => throwError(() => new HttpErrorResponse({ status: 400, error: { title, detail: 'رسالة الخادم' } }));

function setup(allowed: (p: string) => boolean = () => true) {
  const api = { create: vi.fn<(command: unknown) => Observable<{ id: string }>>(() => of({ id: 'new' })) };
  const caseApi = { saveHousing: vi.fn(() => of(undefined)) };
  const files = { upload: vi.fn(() => of(new HttpResponse({ body: { id: 'f' } }))) };
  TestBed.configureTestingModule({
    providers: [
      { provide: BeneficiariesApiService, useValue: api },
      { provide: CaseDataApiService, useValue: caseApi },
      { provide: BeneficiaryAttachmentsApiService, useValue: files },
      { provide: PermissionService, useValue: { has: allowed } },
      { provide: ErrorDisplayService, useValue: { messageFor: () => 'رسالة الخادم' } },
    ],
  });
  const store = TestBed.inject(FamilyCreateStore);
  const five = () => {
    store.setPerson(-1, { ...store.head(), fullNameAr: 'سعاد محمد', nationalId: NID });
    store.setFamily({ ...store.family(), phone: '01000000000', caseTypeIds: ['t'] });
    choosePlace(store, place);
  };
  return { store, api, caseApi, files, five };
}

describe('FamilyCreateStore (BRD: a new family)', () => {
  it('sends nothing while a field is missing, and says which', async () => {
    const { store, api } = setup();
    expect(store.dirty()).toBe(false);
    expect(store.familyErrors()).toEqual({});
    expect(await store.save()).toBeNull();
    expect(api.create).not.toHaveBeenCalled();
    expect(Object.keys(store.familyErrors()).sort()).toEqual(['caseTypeIds', 'governorateId', 'nameAr']);
  });

  it('the short window is enough: the family is named after its head, the place gives its levels', async () => {
    const { store, api, caseApi, files, five } = setup();
    five();
    expect(store.placeLabel()).toBe('ملوي، المنيا');
    expect(await store.save()).toEqual({ id: 'new', missed: [] });
    expect(api.create.mock.calls[0][0]).toMatchObject({
      family: { nameAr: 'سعاد محمد', phone: '01000000000', governorateId: 'g', centerId: 'c', villageId: null, caseTypeIds: ['t'] },
      head: { fullNameAr: 'سعاد محمد', nationalId: NID },
      beneficiaries: [],
    });
    expect(caseApi.saveHousing).not.toHaveBeenCalled();
    expect(files.upload).not.toHaveBeenCalled();
    expect(store.dirty()).toBe(false);
  });

  it('housing and files go after the family; one that fails is named and never loses the family', async () => {
    const { store, caseApi, files, five } = setup();
    five();
    store.housing.set({ ...store.housing(), roomsCount: 2 });
    store.files.set([{ file: new File(['x'], 'a.pdf'), title: 'البطاقة' }, { file: new File(['x'], 'b.pdf'), title: ' ' }]);
    caseApi.saveHousing.mockReturnValueOnce(refused('x') as never);
    const made = await store.save();
    expect(made).toEqual({ id: 'new', missed: ['السكن'] });
    expect(files.upload.mock.calls.map((c) => (c as unknown[])[2])).toEqual(['البطاقة', 'b.pdf']);
    expect(createdText(made!).text).toContain('لم يُحفظ: السكن');
  });

  it('sends no housing, no file and no health data without their permissions', async () => {
    const { store, api, caseApi, files, five } = setup(() => false);
    five();
    store.housing.set({ ...store.housing(), roomsCount: 2 });
    store.files.set([{ file: new File(['x'], 'a.pdf'), title: 'البطاقة' }]);
    store.setPerson(-1, { ...store.head(), healthNotes: 'سري' });
    await store.save();
    expect(caseApi.saveHousing).not.toHaveBeenCalled();
    expect(files.upload).not.toHaveBeenCalled();
    expect(JSON.stringify(api.create.mock.calls[0][0])).not.toContain('سري');
  });

  it('a refusal keeps what was typed and stands under its field; editing the number clears it', async () => {
    const { store, api, five } = setup();
    five();
    api.create.mockReturnValueOnce(refused('Beneficiary.NationalIdInvalid') as never);
    expect(await store.save()).toBeNull();
    expect(store.head().fullNameAr).toBe('سعاد محمد');
    expect(store.serverFor(-1).nationalId).toBe('رسالة الخادم');
    store.setPerson(-1, { ...store.head(), nationalId: '29001011234575' });
    expect(store.serverFor(-1)).toEqual({});

    api.create.mockReturnValueOnce(refused('Family.AddressInactive') as never);
    await store.save();
    expect(store.familyErrors().governorateId).toBe('رسالة الخادم');
    choosePlace(store, place);
    expect(store.familyErrors()).toEqual({});

    api.create.mockReturnValueOnce(refused('Something.Else') as never);
    await store.save();
    expect(store.error()).toBe('رسالة الخادم');
    expect(store.busy()).toBe(false);
  });
});
