/**
 * Security alert texts in English / French / Arabic, used by the OS popups AND the emails (main process, so it cannot use
 * the renderer's i18n). Rules: never put a password, 2FA code, recovery key, backup code or any money data in a text.
 * Placeholders: {n} failed attempts, {left} backup codes left, {s} wait.
 */
'use strict';

const TEXTS = {
  en: {
    prefix: 'MyMoney security alert',
    what: 'What happened', when: 'When', foot: "If this wasn't you, change your password and check your computer.",
    types: {
      lockout: ['login locked after failed attempts', 'Failed login attempts', '{n} wrong password attempts were made. Login is paused for a while.'],
      recovery: ['recovery key used', 'Recovery key used', 'The recovery key was used to open MyMoney.'],
      pwchanged: ['password changed', 'Password changed', 'The MyMoney password was changed.'],
      tfa_off: ['two-factor authentication turned off', 'Two-factor authentication turned off', 'Two-factor authentication was turned off.'],
      tfa_reset: ['authenticator reset', 'Authenticator reset', 'The two-factor authenticator was reset.'],
      backup_used: ['backup code used', 'Backup code used', 'A backup code was used to sign in. {left} backup codes left.'],
      trusted_added: ['new trusted computer', 'New trusted computer', 'This computer was added as a trusted computer.'],
      test: ['test email', 'Test email', 'This is a test message: your MyMoney security emails work.'],
      backup_low: ['', 'Backup codes running low', 'Only {left} backup codes left. Create new ones in Settings > Security.'],
      twofa_remind: ['', 'Turn on two-factor authentication', 'Two-factor authentication is off. Turn it on in Settings > Security.'],
      pw_old: ['', 'Time to change your password?', 'Your password has not changed for 12 months.'],
    },
  },
  fr: {
    prefix: 'Alerte de sécurité MyMoney',
    what: 'Ce qui s\u2019est passé', when: 'Quand', foot: 'Si ce n\u2019était pas vous, changez votre mot de passe et vérifiez votre ordinateur.',
    types: {
      lockout: ['connexion bloquée après des échecs', 'Tentatives de connexion échouées', '{n} tentatives avec un mauvais mot de passe. La connexion est suspendue un moment.'],
      recovery: ['clé de récupération utilisée', 'Clé de récupération utilisée', 'La clé de récupération a été utilisée pour ouvrir MyMoney.'],
      pwchanged: ['mot de passe modifié', 'Mot de passe modifié', 'Le mot de passe de MyMoney a été modifié.'],
      tfa_off: ['authentification à deux facteurs désactivée', 'Authentification à deux facteurs désactivée', 'L\u2019authentification à deux facteurs a été désactivée.'],
      tfa_reset: ['authentificateur réinitialisé', 'Authentificateur réinitialisé', 'L\u2019application d\u2019authentification a été réinitialisée.'],
      backup_used: ['code de secours utilisé', 'Code de secours utilisé', 'Un code de secours a servi à se connecter. Il reste {left} codes de secours.'],
      trusted_added: ['nouvel ordinateur de confiance', 'Nouvel ordinateur de confiance', 'Cet ordinateur a été ajouté comme ordinateur de confiance.'],
      test: ['e-mail de test', 'E-mail de test', 'Ceci est un message de test : vos e-mails de sécurité MyMoney fonctionnent.'],
      backup_low: ['', 'Codes de secours bientôt épuisés', 'Il ne reste que {left} codes de secours. Créez-en dans Réglages > Sécurité.'],
      twofa_remind: ['', 'Activez l\u2019authentification à deux facteurs', 'L\u2019authentification à deux facteurs est désactivée. Activez-la dans Réglages > Sécurité.'],
      pw_old: ['', 'Changer votre mot de passe ?', 'Votre mot de passe n\u2019a pas changé depuis 12 mois.'],
    },
  },
  ar: {
    prefix: 'تنبيه أمني من MyMoney',
    what: 'ما حدث', when: 'الوقت', foot: 'إذا لم تكن أنت، فغيّر كلمة المرور وافحص جهازك.',
    types: {
      lockout: ['إيقاف تسجيل الدخول بعد محاولات فاشلة', 'محاولات دخول فاشلة', 'تمت {n} محاولات بكلمة مرور خاطئة. تم إيقاف تسجيل الدخول مؤقتاً.'],
      recovery: ['استخدام مفتاح الاسترداد', 'استُخدم مفتاح الاسترداد', 'تم استخدام مفتاح الاسترداد لفتح MyMoney.'],
      pwchanged: ['تغيير كلمة المرور', 'تم تغيير كلمة المرور', 'تم تغيير كلمة مرور MyMoney.'],
      tfa_off: ['إيقاف التحقق بخطوتين', 'تم إيقاف التحقق بخطوتين', 'تم إيقاف المصادقة الثنائية.'],
      tfa_reset: ['إعادة تعيين تطبيق المصادقة', 'تمت إعادة تعيين تطبيق المصادقة', 'تمت إعادة تعيين تطبيق المصادقة الثنائية.'],
      backup_used: ['استخدام رمز احتياطي', 'استُخدم رمز احتياطي', 'تم استخدام رمز احتياطي لتسجيل الدخول. تبقّى {left} رموز احتياطية.'],
      trusted_added: ['جهاز موثوق جديد', 'جهاز موثوق جديد', 'تمت إضافة هذا الجهاز كجهاز موثوق.'],
      test: ['رسالة تجريبية', 'رسالة تجريبية', 'هذه رسالة تجريبية: رسائل الأمان من MyMoney تعمل.'],
      backup_low: ['', 'الرموز الاحتياطية تنفد', 'تبقّى {left} رموز احتياطية فقط. أنشئ رموزاً جديدة من الإعدادات > الأمان.'],
      twofa_remind: ['', 'فعّل التحقق بخطوتين', 'المصادقة الثنائية متوقفة. فعّلها من الإعدادات > الأمان.'],
      pw_old: ['', 'هل حان وقت تغيير كلمة المرور؟', 'لم تتغير كلمة المرور منذ 12 شهراً.'],
    },
  },
};
const LANGS = ['en', 'fr', 'ar'];
const fill = (s, p) => String(s).replace(/\{(\w+)\}/g, (_, k) => (p && p[k] != null ? String(p[k]) : ''));
const lang = (l) => (LANGS.includes(l) ? l : 'en');
/** { title, body } for an OS popup. */
function popup(type, l, params) { const x = TEXTS[lang(l)].types[type]; return x ? { title: fill(x[1], params), body: fill(x[2], params) } : null; }
module.exports = { TEXTS, LANGS, fill, lang, popup };
