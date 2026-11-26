# ميزان | Mizan — Construction Cost & Financial Control

تطبيق ويب محلي (يعمل بالكامل على المتصفح، والبيانات محفوظة في IndexedDB مع نسخ احتياطي JSON وتصدير/استيراد Excel) لإدارة التكاليف والمشاريع الإنشائية، بنود الكميات (BOQ)، التوريدات، نسب الإنجاز، العهد النثرية، وحسابات المقاولين والموردين.

## التشغيل المحلي (Local Setup)

```bash
npm install
npm run dev
```

للتحقق من الأنواع (TypeScript) وبناء نسخة الإنتاج:

```bash
npm run lint
npm run build
```

## هيكلة المشروع (Project Structure)

- `src/App.tsx`: إدارة المشاريع المتعددة، التخزين المحلي (`localStorage`)، التوجيه بين الأقسام، اللقطات التاريخية، وسجل التدقيق.
- `src/types.ts`: جميع تعريفات البيانات (بنود BOQ، وصفات المواد، التوريدات، الدفعات، نسب الإنجاز، تقسيم العمالة `laborSplits`، العهد والمصروفات، ودليل الشركاء).
- `src/utils/calculations.ts`: المحرك المحاسبي بالكامل (حسابات ضريبة القيمة المضافة 15% قبل وبعد الضريبة، نسب الإنجاز، انحرافات المواد، وسقف النثريات).
- `src/utils/impactPreview.ts`: محرك «معاينة الأثر الفوري قبل وبعد» (3 مؤشرات رئيسية مع تنبيه لحظي عند التجاوز) لجميع عمليات الإدخال.
- `src/utils/excel.ts`: تصدير واستيراد مصنف Excel متعدد الأوراق (10 أوراق عمل) وكشوف حسابات المقاولين والموردين.
- `src/components/ui/ArchitecturalKit.tsx`: المكونات المعمارية الموحدة، بما في ذلك `FocusedEntryView` لفصل شاشات الإدخال الخالية من التشويش عن شاشات الاستعراض التفصيلي.
- `src/components/ui/ImpactPreviewCard.tsx`: بطاقة عرض الأثر المالي والتشغيلي اللحظي (قبل ← بعد) بجانب كل نموذج إدخال.
- الأقسام التشغيلية:
  - `src/components/OverviewModule.tsx`: لوحة القيادة والتنبيهات المالية.
  - `src/components/BoqModule.tsx`: جدول الكميات (BOQ) ووصفات المواد (وضع قراءة فقط افتراضياً مع شاشات إدخال وتعديل مركزة).
  - `src/components/SupplyModule.tsx`: التوريدات والمشتريات ودفعات الموردين.
  - `src/components/ProgressModule.tsx`: قياسات الإنجاز ومستخلصات المقاولين.
  - `src/components/PettyCashModule.tsx`: العهد النثرية ومصروفات الموقع وسقف المرحلة.
  - `src/components/AccountsModule.tsx`: حسابات وكشوفات المقاولين والموردين ودليل الشركاء.
  - `src/components/ReportsModule.tsx`: التقارير التفصيلية والطباعة وتصدير Excel.
  - `src/components/AuditLogModule.tsx`: اللقطات التاريخية وسجل التدقيق وتحميل الكود المصدري.

## ملفات أُضيفت في نسخة تحسين تجربة المستخدم
- `src/utils/storage.ts`: الحفظ في IndexedDB، ونقل البيانات القديمة تلقائياً، والنسخ الاحتياطي والاستعادة.
- `src/utils/date.ts`: التاريخ بتوقيت الجهاز، والفترات السريعة، وتذكّر آخر الاختيارات.
- `src/utils/excelLazy.ts` و`src/utils/reportUtils.ts`: تحميل مكتبة الإكسل عند الحاجة فقط.
- `src/components/ui/Feedback.tsx`: رسائل عائمة مع زر التراجع، ونافذة التأكيد.
- `src/components/ui/DataBits.tsx`: البحث، وفلتر الفترات، وأزرار التصدير والطباعة، وأزرار التعديل والحذف.
- `src/components/ui/ErrorBoundary.tsx`: صفحة بديلة عند تعطل أي شاشة، فيها زر لتنزيل نسخة احتياطية.

تفاصيل كل التغييرات في `CHANGES-AR.md`.
