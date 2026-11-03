# UI spec: sponsorships by month (from the owner-approved prototype, 2026-11-03)

Use the app's design system v2 tokens and existing components (ams-page-header, ams-kpi row, ams-dialog, ams-form-wizard, ams-segmented, ams-table/ams-paged-table, ams-pager, pills). No new colours. Copy the Arabic texts below exactly.

## 1. Global
- RTL, Arabic only. Money via the app's money(): «1,500.00 ج.م.». Dates dd/mm/yyyy, LTR. BEN_ / KF_ numbers and phones LTR. Digits in tables: tabular numbers.
- Widths: 1440 / 1100 / 768 / 390. ≤ 1180: hide-tablet columns (الرصيد، آخر دفعة). ≤ 560 (phone): tables stack into cards (label above value, the main cell full width); dialogs become bottom sheets (max-height 94dvh); the M6 wizard is full screen with steps in a horizontal strip; page-head action buttons share the row (flex 1); KPI grid 2 columns and an odd last tile spans both.
- KPI grid: 5 columns desktop, 3 at ≤ 1199, 2 at ≤ 900.
- Sponsor status pill (sponsor, month): المطلوب = 0 → «لا مطلوب» (neutral); paid ≥ required → «مدفوع» (ok/green); 0 < paid < required → «جزئي» (warn/amber); paid = 0 and month = current and today > grace day → «لم يدفع · متأخر» (danger/red); paid = 0 otherwise → «لم يدفع بعد» (neutral).
- Need status pill: انتظار (warn) · مكفول (ok) · مفتوح (info) · ملغى (neutral). Priority: عاجل (danger) · عادي (neutral).
- Month reason dot: teal = current month, purple (accent) = next month, amber (warn) = manual view.
- Money accents: paid figures in ok green; remaining > 0 in danger red; balance > 0 in accent purple.

## 2. «لوحة الكفالات» (Finance, top → bottom)
1. Page head: h1 «لوحة الكفالات»; subtitle «ما يجب تحصيله من الكفلاء لهذا الشهر، وما دُفع منه، ومن ينتظر كافلًا.»; actions «تسجيل دفعة» (secondary) and «+ إضافة مستفيد لكافل» (primary).
2. Month bar (card): [› previous] month name «نوفمبر 2026» (large, bold) [‹ next] + reason line with its dot (texts in plan §2). Manual view: «عرض يدوي لشهر <month> · العودة إلى <default>» (link button).
3. KPIs:
   - «المطلوب لهذا الشهر» (default tile)
   - «المتاح» (green value; sub line «محصّل للشهر X · أرصدة Y»)
   - «المتبقي» (danger tile when > 0)
   - «مستفيدون لهم كفلاء» (accent value + «مستفيد»)
   - «مستفيدون بلا كافل» (warn tile, value + «مستفيد», sub line «n بند بانتظار كافل»)
4. Progress line: «تحصيل <month>» + bar + «78%» (bar green at 100 %).
5. Section «الكفلاء»: header h2 + hint «كل كافل بشهره: الحالي، أو التالي إذا دفع وتجاوزنا يوم 20» + segmented «بطاقات | جدول» (default بطاقات; remembered per user: ams.spm.view.<employeeId>, no id → no read/write).
   - Filter bar: search placeholder «بحث باسم الكافل أو رقم الهاتف»; status select «كل الحالات / مدفوع / جزئي / لم يدفع»; sort select «الأعلى متبقيًا / الأعلى مطلوبًا / الاسم» (default الأعلى متبقيًا).
   - Pager: «عرض a–b من n», pages, «20 في الصفحة».
6. Section «احتياجات بانتظار كافل»: hint «بنود الكفالة بحالة «انتظار» · الأولوية ثم أيام الانتظار».

## 3. Sponsor card (grid auto-fill minmax(300px, 1fr), gap 14; 1 column on phone)
- Header: initial avatar (tinted square), name (bold), «<type> · <phone>», status pill at the end.
- Month line: current month → neutral tag «نوفمبر 2026»; next month → purple pill «ديسمبر 2026» + small «دفع نوفمبر كاملًا».
- Figures 2×2 (label small/muted above value): «المطلوب منه» · «المستفيدون» · «المدفوع» (green) · «المتبقي» (red when > 0).
- Progress bar + percent.
- Footer (dashed top border): «الرصيد <amount>» (purple when > 0) with «آخر دفعة dd/mm/yyyy» under it, and «قيد الاعتماد <amount>» when pending payments exist; buttons «تسجيل دفعة» (secondary) and «التفاصيل» (primary), equal width.
- Table view columns: الكافل (name + type · phone) · المستفيدون · الشهر (purple pill when next) · المطلوب · المدفوع · المتبقي · الحالة · الرصيد · آخر دفعة. Row click / Enter opens «التفاصيل».

## 4. «التفاصيل» (M1 large dialog, read view; bottom sheet on phone)
- Title: sponsor name; subtitle «<type> · آخر دفعة dd/mm/yyyy». Footer: «إغلاق» only.
- Month line with dot: «<month> <reason>».
- 5 KPIs: «المطلوب منه» · «يكفلهم» (n مستفيد) · «المدفوع» · «المتبقي» · «رصيد الكافل».
- Progress line starting with the status pill.
- Actions: «تسجيل دفعة» (primary; after save the details reopen), «خصم من الرصيد» (disabled when balance = 0 or remaining = 0), «+ إضافة مستفيد», «فتح صفحة الكافل».
- «المستفيدون الذين يكفلهم في <month>»: table المستفيد (name + BEN_) · الفرد («كل الأسرة» when none) · بند الاحتياج («<category> (<need amount>)» or tag «بدون بند») · المبلغ الشهري · «فتح المستفيد» (link); footer row «الإجمالي» = المطلوب. Empty: «لا يكفل أحدًا في هذا الشهر.»
- «ما حُسب لشهر <month>»: rows date · source tag («دفعة» / «من الرصيد») · amount. Empty: «لم يُحسب شيء لهذا الشهر بعد.»

## 5. Forms (M1 unless noted; field order as listed; * = required)
- «إضافة بند كفالة» (sm; subtitle household name): نوع الكفالة * (hint «من فئات شجرة الاحتياجات المعلَّمة «قابل للكفالة».») · الفرد (default «كل الأسرة») · المبلغ الشهري المطلوب * · الأولوية (عادي/عاجل). Note «يُسجَّل البند بحالة «انتظار» ويظهر في «احتياجات بانتظار كافل».». Save «حفظ البند» (inline in the wizard: «إضافة»).
- «تغيير حالة البند» (sm): radio options مفتوح · انتظار · مكفول · ملغى. Save «حفظ».
- «تحويل إلى كفالة» (md; subtitle «<household> · <category>»): summary box (المستفيد · مبلغ الاحتياج · المغطّى حاليًا · غير مغطّى) · الكافل * · المبلغ الشهري * as option cards: «المتبقي غير المغطّى» (only when partly covered; default then) / «مبلغ الاحتياج كاملًا» (default when nothing covered) / «مبلغ آخر» (shows a number input; default when fully covered) · الفرد · الصندوق * · من شهر * · إلى شهر («مفتوحة» default) · checkbox «تعليم البند «مكفول»» (ticked) · note «لا يتغير شيء تلقائيًا: لا جدول أقساط، ولا تغيير لحالة البند إلا بهذا الاختيار.». Save «حفظ الكفالة».
- «إضافة مستفيد لكافل» (M6 side panel, steps on the side with sub-labels; save «حفظ الكفالة»):
  1. «الكافل والمستفيد» (sub «من يكفل من»): الكافل *; المستفيد * search «ابحث بالاسم أو رقم المستفيد أو القرية» + result cards (name, BEN_ · village, pill «n بانتظار كافل»).
  2. «البند والمبلغ» (sub «احتياج المستفيد»): summary (المستفيد · الرقم · العائل · الكافل); بند الاحتياج * option cards (category + status pill, «<person> · مغطّى X · غير مغطّى Y», amount) + «بدون بند» («كفالة غير مرتبطة باحتياج مسجّل») + button «+ إضافة بند كفالة جديد» (a new one shows pill «جديد» and «يُضاف إلى احتياجات المستفيد عند الحفظ»); المبلغ الشهري * options «غير المغطّى من الاحتياج» / «مبلغ الاحتياج» / «مبلغ آخر» («أدخل المبلغ الذي سيدفعه هذا الكافل»); الفرد; من شهر *.
  3. «المراجعة» (sub «تأكيد»): review list; warning «المبلغ يختلف عن مبلغ الاحتياج (X).»; checkbox «تعليم البند «مكفول»»; note «يظهر المستفيد في «المطلوب منه» ابتداءً من <month>. لا يُنشأ جدول أقساط.»
  - A step with errors is marked «ناقص».
- «تسجيل دفعة من كافل» (md): الكافل * · summary (شهر الكافل · المطلوب · المتبقي لـ<month> · الرصيد الحالي) · المبلغ المدفوع * (placeholder «أي مبلغ») · التاريخ * · الحساب * · طريقة الدفع (نقدي/تحويل بنكي/شيك) · المرجع · يُحسب لشهر * · المبلغ المحسوب للشهر * (hint «الافتراضي: الأقل من المدفوع والمتبقي (X).») · live line «يُحسب لـ<month>: X · يُضاف للرصيد: Y» (balance part in purple) · note «لا يُوزَّع الرصيد على الأشهر تلقائيًا. استخدم «خصم من الرصيد» متى أردت. تُحتسب الدفعة بعد اعتماد الحركة المالية.». Save «حفظ الدفعة».
- «خصم من رصيد الكافل» (sm; subtitle sponsor): summary (الرصيد · المتبقي لـ<month>) · الشهر * · المبلغ * (default min(balance, remaining); hint «لا يزيد على الرصيد ولا على المتبقي.»). Save «خصم».
- Validation messages: «اختر الكافل.» · «اختر المستفيد.» · «اختر بندًا أو «بدون بند».» · «أدخل مبلغًا أكبر من صفر.» · «أدخل المبلغ المدفوع.» · «أدخل المبلغ الشهري.» · «لا يزيد على المبلغ المدفوع.» · «لا يزيد على المتبقي لهذا الشهر (X).» · «أدخل مبلغًا بين 1 و X.»
- Toasts: «تم حفظ الكفالة KF_… — X شهريًا» · «تمت إضافة <household> إلى <sponsor> — X شهريًا» · «تم تسجيل X: Y لشهر <month> وZ للرصيد» · «تم خصم X من الرصيد لشهر <month>» · «تم تسجيل بند الكفالة بحالة «انتظار»» · «تم تغيير الحالة إلى «S»».

## 6. «احتياجات بانتظار كافل» and Finance list
- Waiting table: المستفيد (name + BEN_) · البند (+ person) · مبلغ الاحتياج · المغطّى · المتبقي · الأولوية (pill) · أيام الانتظار · button «اختيار كافل» (opens «تحويل إلى كفالة»). Sorted urgent first, then longest waiting. Empty: «لا توجد احتياجات بانتظار كافل.»
- Finance «الكفالات» list: subtitle «نفس الصفحة والفلاتر الحالية — المبلغ الشهري بدل الأقساط، وعمود «هذا الشهر» من شهر الكافل.»; columns الرقم · الكافل · المستفيد › الفرد (second line «كل الأسرة» when none) · بند الاحتياج (tag «بدون بند») · المبلغ الشهري · من شهر · هذا الشهر (sponsor status pill); legacy rows tag «سجل قديم».

## 7. Household page
- «الاحتياجات» tab, section «بنود الكفالة» (hint «الحالة تُغيَّر يدويًا فقط», button «+ بند كفالة»). Need card: title = category + status pill (+ «عاجل»); meta «الفرد: <name>» or «لكل الأسرة» · «المبلغ الشهري: X» · «منذ dd/mm/yyyy»; actions «تغيير الحالة», «تحويل إلى كفالة» (primary); bar «مغطّى X من Y» + %; links «كفالات مرتبطة: <KF_ · first name of sponsor · amount>» or «لا توجد كفالات مرتبطة.». Empty: «لا توجد بنود كفالة لهذا المستفيد.»
- «الكفالات» tab: hint «تُدار من المالية · هنا للعرض والإضافة», button «+ اختيار كافل»; columns الرقم · الكافل · الفرد · البند · المبلغ الشهري · شهر الكافل (month + status pill). Empty: «لا توجد كفالات.»
