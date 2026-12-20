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

## النسخة الكاملة
لو عايز قاعدة بيانات محلية ولوحة تحكم بصلاحيات أدق وبدون Firebase، استخدم المشروع الكامل في `C:\Users\khmohi\Desktop\qan` وشغّله بـ `node server.js`.
