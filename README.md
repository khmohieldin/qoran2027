# نسخة GitHub Pages — مسابقة رتل وارتق

هذه نسخة **ثابتة** تعمل على GitHub Pages بدون خادم Node. لوحة التحكم فيها الآن **تعمل عبر Firebase** بدل قاعدة بيانات SQLite المحلية.

## اللي اتصلح
- أُضيف الملف المفقود `admin/admin.js` — لوحة التحكم كاملة بالـ JavaScript.
- أُضيف تحميل `js/firebase-bridge.js` داخل `admin/index.html` (كان ناقصًا، وبدونه ما كان فيه اتصال بـ Firebase).
- اللوحة دلوقتي فيها: نظرة عامة، المقبولون، المستويات، النتائج، الأخبار، الرعاة، الشكاوى، الإعدادات — وكل الحفظ بيتم مباشرة في Firestore.
- رفع الصور بيتم على Firebase Storage (مع بديل Data URL لو Storage غير متاح).

## خطوات لازم تعملها مرة واحدة في Firebase Console

1. **Authentication** → شغّل طريقة **Email/Password**، ثم أضف حساب مدير (بريد + كلمة مرور). بنفس البيانات تدخل اللوحة على `admin/`.
2. **Firestore Database** → الصق قواعد تسمح بالقراءة للكل والكتابة للمستخدمين المسجّلين:

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read: if true;
      allow write: if request.auth != null;
    }
  }
}
```

3. **Storage** → قواعد similar للصور:

```js
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /{allPaths=**} {
      allow read: if true;
      allow write: if request.auth != null;
    }
  }
}
```

4. تأكد أن المشروع في `js/firebase-bridge.js` هو نفسه المسموح له في نطاق GitHub Pages (رابط الموقع مضاف في Firebase Authentication → Settings → Authorized domains).

## طريقة العمل
- افتح `admin/` ← سجّل الدخول بحساب Firebase.
- التعديلات تُحفظ في:
  - `config/site` (إعدادات الموقع + المستويات + أسماء المقبولين + النتائج).
  - `news` و`sponsors` و`complaints` (مجموعات منفصلة).
- الموقع العام يقرأ نفس البيانات عبر `js/static-api.js`، فأي تعديل يظهر فورًا بعد تحديث الصفحة.

## ملاحظة أمنية
القواعد أعلاه تسمح لأي مستخدم مسجّل بالكتابة. لو عندك أكثر من مسؤول بصلاحيات مختلفة، اعمل قواعد أدق حسب `request.auth.token.email` أو استخدم Claims.

## بنك المسابقة (خاص)

قسم مالي داخل لوحة التحكم فقط (لا يظهر في الموقع العام): رصيد افتتاحي + عمليات وارد/صادر بالمبلغ والوصف والسبب، محفوظة في مجموعة `finance_entries`، وصلاحيات الاطلاع في مستند `config/finance` (‏`superAdminEmail` + `allowedEmails`).

- المدير العام (إدارة كبرى) هو من يحدد من المسموح له بالاطلاع من داخل اللوحة ← بنك المسابقة ← «المسموح لهم بالاطلاع»، بحفظ البريد الإلكتروني المسجل في Firebase Authentication.
- الحذف للمدير العام فقط؛ الإضافة والتعديل للمسموح لهم.
- إدارة المديرين من اللوحة نفسها ← «المستخدمون والصلاحيات»: إضافة مدير جديد بالاسم والبريد وكلمة المرور (يُنشأ حساب Firebase Authentication تلقائيًا) مع تحديد صلاحياته قسمًا بقسم، وإيقاف/تفعيل أي حساب. صلاحيات الدخول تُحفظ في مجموعة `admins`، ويحميها قاعدة `admins` في `firestore.rules` (قراءة الملف الشخصي لصاحبه أو المدير العام، وإنشاء/تعديل الآخرين للمدير العام). انشر `firestore.rules` المحدّث مرة أخرى بعد أي تعديل عليه.
- ⚠️ القواعد النهائية الكاملة (قواعد الموقع العامة + حماية بنك المسابقة) جاهزة في ملف `firestore.rules` بجذر المشروع، ومعه `firebase.json`. انشرها مرة واحدة بإحدى الطريقتين:
  1. الصق محتوى `firestore.rules` في Firebase Console ← Firestore Database ← Rules ثم Publish.
  2. أو من جهازك بعد تثبيت Firebase CLI وربط المشروع: `firebase deploy --only firestore:rules`
- ملحوظة: قاعدة `/config/{doc}` العامة تستثني مستند `finance` صراحةً، ومجموعة `finance_entries` مقفولة على المدير العام (`superAdminEmail`) والمسموح لهم (`allowedEmails`) المعرّفين من داخل اللوحة.

## النسخة الكاملة
لو عايز قاعدة بيانات محلية ولوحة تحكم بصلاحيات أدق وبدون Firebase، استخدم المشروع الكامل في `C:\Users\khmohi\Desktop\qan` وشغّله بـ `node server.js`.
