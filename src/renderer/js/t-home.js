/** Texts: Home screen and shared pieces of the life modules. { key: [English, Français, العربية] } */
(function (root) {
  'use strict';
  const T = {
    'n.cat.life': ['Life', 'Vie quotidienne', 'الحياة اليومية'],
    'm.launch.title': ['Welcome back. Where do you want to go?', 'Bon retour. Où voulez-vous aller ?', 'مرحباً بعودتك. إلى أين تريد الذهاب؟'],
    'm.core.transactions': ['Add, search and edit your spending', 'Ajoutez, cherchez et modifiez vos dépenses', 'أضف وابحث وعدّل مصاريفك'], 'm.core.accounts': ['Cash, bank, savings and net worth', 'Espèces, banque, épargne et patrimoine', 'النقد والبنك والادخار وصافي الثروة'],
    'm.core.budget': ['Monthly limits for each category', 'Limites mensuelles par catégorie', 'حدود شهرية لكل فئة'], 'm.core.goals': ['Track what you are saving for', 'Suivez ce pour quoi vous épargnez', 'تابع ما تدّخر من أجله'],
    'm.core.debts': ['What you owe and what is owed to you', 'Ce que vous devez et ce qu\'on vous doit', 'ما عليك وما لك'], 'm.core.gold': ['Your gold by karat and grams', 'Votre or par carat et en grammes', 'ذهبك بالعيار والغرامات'],
    'm.core.invoices': ['Scan receipts and bills', 'Scannez tickets et factures', 'امسح الإيصالات والفواتير'], 'm.core.reports': ['Monthly and yearly summaries', 'Résumés mensuels et annuels', 'ملخصات شهرية وسنوية'],
    'm.core.settings': ['Security, language and more', 'Sécurité, langue et plus', 'الأمان واللغة والمزيد'],
    'nav.home': ['Toolbox', 'Boîte à outils', 'الأدوات'],
    'm.home.title': ['Dashboard', 'Tableau de bord', 'لوحة التحكم'], 'm.home.sub': ['Everything in one place. Tiles with a dot need your attention.', 'Tout au même endroit. Les tuiles avec un point demandent votre attention.', 'كل شيء في مكان واحد. البطاقات ذات النقطة تحتاج انتباهك.'],
    'm.home.custom': ['Customize', 'Personnaliser', 'تخصيص'], 'm.home.customTitle': ['Toolbox', 'Boîte à outils', 'الأدوات'], 'm.home.customHint': ['Tick the tiles you want to see. Use the arrows to change the order.', 'Cochez les tuiles à afficher. Les flèches changent l\'ordre.', 'حدّد البطاقات التي تريد رؤيتها. استعمل الأسهم لتغيير الترتيب.'],
    'm.home.up': ['Move up', 'Monter', 'تحريك لأعلى'], 'm.home.down': ['Move down', 'Descendre', 'تحريك لأسفل'], 'm.home.reset': ['Reset', 'Réinitialiser', 'إعادة الضبط'],
    'm.new': ['New', 'Nouveau', 'جديد'], 'm.attention': ['Needs your attention', 'Demande votre attention', 'يحتاج انتباهك'], 'm.back': ['Dashboard', 'Tableau de bord', 'لوحة التحكم'],
    'm.settings.home': ['Toolbox', 'Boîte à outils', 'الأدوات'], 'm.settings.homeSub': ['Choose which tiles are shown and in what order.', 'Choisissez les tuiles affichées et leur ordre.', 'اختر البطاقات المعروضة وترتيبها.'],
    'm.req': ['Please fill in: {f}', 'Veuillez remplir : {f}', 'يرجى ملء: {f}'], 'm.num': ['Enter a valid number for: {f}', 'Saisissez un nombre valide pour : {f}', 'أدخل رقماً صحيحاً في: {f}'], 'm.dateBad': ['Enter a valid date for: {f}', 'Saisissez une date valide pour : {f}', 'أدخل تاريخاً صحيحاً في: {f}'],
    'm.add': ['Add', 'Ajouter', 'إضافة'], 'm.edit': ['Edit', 'Modifier', 'تعديل'], 'm.delete': ['Delete', 'Supprimer', 'حذف'], 'm.confirmDel': ['Delete "{n}"? This cannot be undone.', 'Supprimer « {n} » ? Action irréversible.', 'حذف «{n}»؟ لا يمكن التراجع.'],
    'm.none': ['Nothing here yet.', 'Rien ici pour l\'instant.', 'لا شيء هنا بعد.'], 'm.days': ['{n} days', '{n} jours', '{n} يوماً'], 'm.total': ['Total', 'Total', 'المجموع'], 'm.close': ['Close', 'Fermer', 'إغلاق'],
    'm.account': ['Account', 'Compte', 'الحساب'], 'm.category': ['Category', 'Catégorie', 'الفئة'], 'm.date': ['Date', 'Date', 'التاريخ'], 'm.amount': ['Amount', 'Montant', 'المبلغ'], 'm.note': ['Note', 'Note', 'ملاحظة'], 'm.name': ['Name', 'Nom', 'الاسم'], 'm.status': ['Status', 'Statut', 'الحالة'],
    'm.help': ['Help', 'Aide', 'مساعدة'], 'm.noAccount': ['Create an account first.', 'Créez d\'abord un compte.', 'أنشئ حساباً أولاً.'], 'm.saved': ['Saved.', 'Enregistré.', 'تم الحفظ.'],
    'm.est': ['Estimate only', 'Estimation seulement', 'تقدير فقط'],
    // page names and one-line descriptions (Home tiles)
    'm.health.name': ['Health refunds', 'Remboursements santé', 'تعويضات الصحة'], 'm.health.desc': ['Track your AMO and insurance refunds', 'Suivez vos remboursements AMO et assurance', 'تتبّع تعويضات AMO والتأمين'],
    'm.car.name': ['Car', 'Voiture', 'السيارة'], 'm.car.desc': ['Fuel, insurance and car reminders', 'Carburant, assurance et rappels auto', 'الوقود والتأمين وتذكيرات السيارة'],
    'm.docs.name': ['Documents', 'Documents', 'الوثائق'], 'm.docs.desc': ['Your papers and expiry dates', 'Vos papiers et leurs dates d\'expiration', 'أوراقك وتواريخ انتهائها'],
    'm.ramadan.name': ['Ramadan', 'Ramadan', 'رمضان'], 'm.ramadan.desc': ['A budget for Ramadan and Eid', 'Un budget pour le Ramadan et l\'Aïd', 'ميزانية رمضان والعيد'],
    'm.split.name': ['Split', 'Partage', 'تقسيم المصاريف'], 'm.split.desc': ['Share costs with friends and family', 'Partagez les frais entre amis et famille', 'تقاسم التكاليف مع الأصدقاء والعائلة'],
    'm.projects.name': ['Projects', 'Projets', 'المشاريع'], 'm.projects.desc': ['Wedding, renovation, trip budgets', 'Budgets mariage, travaux, voyage', 'ميزانيات الزفاف والترميم والسفر'],
    'm.loans.name': ['Loans', 'Crédits', 'القروض'], 'm.loans.desc': ['Mortgage and big loans with a schedule', 'Crédit immobilier et gros prêts avec échéancier', 'القروض الكبيرة مع جدول السداد'],
    'm.invest.name': ['Investments', 'Placements', 'الاستثمارات'], 'm.invest.desc': ['Stocks, funds and property', 'Actions, fonds et immobilier', 'الأسهم والصناديق والعقار'],
    'm.chal.name': ['Challenges', 'Défis', 'التحديات'], 'm.chal.desc': ['Fun ways to save more', 'Des façons ludiques d\'économiser', 'طرق ممتعة لادّخار المزيد'],
    'm.review.name': ['Monthly review', 'Bilan du mois', 'مراجعة الشهر'], 'm.review.desc': ['A guided 5-minute check-up', 'Un bilan guidé de 5 minutes', 'مراجعة موجّهة في 5 دقائق'],
    'm.prices.name': ['Prices', 'Prix', 'الأسعار'], 'm.prices.desc': ['Track what your groceries cost', 'Suivez le prix de vos courses', 'تتبّع أسعار مشترياتك'],
    'm.year.name': ['Year in review', 'Votre année', 'حصاد السنة'], 'm.year.desc': ['Your year in numbers', 'Votre année en chiffres', 'سنتك بالأرقام'],
    'm.salary.name': ['Salary estimator', 'Estimateur de salaire', 'حاسبة الأجر'], 'm.salary.desc': ['Gross to net, tax and deductions', 'Brut vers net, impôt et retenues', 'من الإجمالي إلى الصافي والضريبة'],
    'm.ach.name': ['Achievements', 'Réussites', 'الإنجازات'], 'm.ach.desc': ['Badges for good money habits', 'Des badges pour vos bonnes habitudes', 'شارات للعادات المالية الجيدة'],
    'm.invoices.name': ['Factures', 'Factures', 'الفواتير'], 'm.invoices.desc': ['Scanned receipts, bills and warranties', 'Tickets, factures et garanties scannés', 'الإيصالات والفواتير والضمانات الممسوحة'],
  };
  const add = root.I18n && root.I18n.add; if (add) add(T);
  if (typeof module === 'object' && module.exports) module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
