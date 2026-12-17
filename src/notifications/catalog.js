/**
 * Notification catalog: every notification type (icon, colour, defaults) and its texts in English / French / Arabic.
 * Shared by the main process (popups, emails) and the page (notification centre, settings) - no DOM, no Electron.
 *
 * Text = [title, private body, detailed body, group title]. Placeholders: {n} {name} {amt} {date} {days} {pct} {cat}
 * {goal} {spent} {top} {over} {ver}. The private body NEVER contains amounts or names (default for popups and emails).
 * No text ever contains a password, a code, a recovery key, a backup code or an account number.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NCat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const COLORS = { bills: '#f59e0b', over: '#ef4444', goals: '#16a34a', gold: '#eab308', security: '#8b5cf6', info: '#3b82f6' };

  // id: [category, icon, colour, defaults]. defaults: on, popup, email (+ days / time / pct / amounts)
  const D = (o) => Object.assign({ on: true, popup: true, email: false, amounts: false }, o);
  const TYPES = {
    bill_pre:    ['bills',   '🧾', COLORS.bills,  D({ days: 3, time: '09:00' })],
    bill_tmrw:   ['bills',   '🧾', COLORS.bills,  D({ popup: false, email: true, time: '09:00' })],
    bill_due:    ['bills',   '🧾', COLORS.bills,  D({ time: '09:00' })],
    bill_over:   ['bills',   '⏰', COLORS.over,   D({ email: true, time: '09:00' })],
    pay_today:   ['salary',  '💰', COLORS.goals,  D({ time: '09:00' })],
    pay_missing: ['salary',  '💰', COLORS.bills,  D({ time: '09:00' })],
    bud_cat80:   ['budget',  '🧮', COLORS.bills,  D({})],
    bud_cat100:  ['budget',  '🧮', COLORS.over,   D({ email: true })],
    bud_tot80:   ['budget',  '🧮', COLORS.bills,  D({})],
    bud_tot100:  ['budget',  '🧮', COLORS.over,   D({ email: true })],
    bal_low:     ['balance', '🏦', COLORS.over,   D({})],
    unusual:     ['balance', '❗', COLORS.bills,  D({})],
    goal_save:   ['goals',   '🎯', COLORS.goals,  D({ time: '09:00' })],
    goal_pct:    ['goals',   '🎉', COLORS.goals,  D({})],
    goal_dead:   ['goals',   '🎯', COLORS.bills,  D({ days: 30, time: '09:00' })],
    goal_behind: ['goals',   '🎯', COLORS.bills,  D({ time: '09:00' })],
    debt_owe_pre:['debts',   '🤝', COLORS.bills,  D({ days: 3, time: '09:00' })],
    debt_owe_due:['debts',   '🤝', COLORS.over,   D({ email: true, time: '09:00' })],
    debt_owed_due:['debts',  '🤝', COLORS.info,   D({ email: true, time: '09:00' })],
    debt_over:   ['debts',   '🤝', COLORS.over,   D({ time: '09:00' })],
    gold_stale:  ['gold',    '🪙', COLORS.gold,   D({ time: '09:00' })],
    gold_change: ['gold',    '🪙', COLORS.gold,   D({ pct: 5 })],
    zakat:       ['gold',    '🪙', COLORS.gold,   D({ time: '09:00' })],
    daily_log:   ['habits',  '📝', COLORS.info,   D({ on: false, time: '21:00' })],
    weekly:      ['habits',  '📊', COLORS.info,   D({ email: true, time: '20:00' })],
    monthly:     ['habits',  '📈', COLORS.info,   D({ email: true, time: '09:00' })],
    streak:      ['habits',  '🔥', COLORS.goals,  D({})],
    backup_old:  ['data',    '💾', COLORS.bills,  D({ email: true, days: 7 })],
    backup_fail: ['data',    '💾', COLORS.over,   D({ email: true })],
    upd_ready:   ['updates', '⬆️', COLORS.info,   D({})],
    upd_done:    ['updates', '✨', COLORS.info,   D({})],
  };
  // Not in TYPES on purpose (hooks for later): subscription renewals / "still using?", payday checklist, special occasions.
  const CATS = ['bills', 'salary', 'budget', 'balance', 'goals', 'debts', 'gold', 'habits', 'data', 'updates'];
  const SEC_ICON = '🔐';
  const SNOOZE = ['1h', 'evening', 'tomorrow', '3d'];

  const TEXTS = {
    en: {
      bill_pre: ['Bill due soon', 'A bill is due in {days} days.', '{name} · {amt} is due on {date}.', '{n} bills due this week'],
      bill_tmrw: ['Bill due tomorrow', 'A bill is due tomorrow.', '{name} · {amt} is due tomorrow.', '{n} bills due tomorrow'],
      bill_due: ['Bill due today', 'A bill is due today.', '{name} · {amt} is due today.', '{n} bills due today'],
      bill_over: ['Bill overdue', 'A bill is overdue.', '{name} · {amt} was due on {date}.', '{n} bills overdue'],
      pay_today: ['Payday', 'Today is payday.', 'Today is payday: {name} · {amt}.', 'Payday'],
      pay_missing: ['Salary not recorded', 'Your salary is not recorded yet.', 'Your salary ({name}) is not recorded yet.', 'Salary not recorded'],
      bud_cat80: ['Budget at 80%', 'A budget category reached 80%.', '{cat} reached 80% of its budget ({spent}).', '{n} budgets at 80%'],
      bud_cat100: ['Over budget', 'A budget category is over budget.', '{cat} is over budget ({spent}).', '{n} budgets exceeded'],
      bud_tot80: ['Spending at 80% of income', 'This month you spent 80% of your income.', 'This month you spent 80% of your income ({spent}).', 'Spending at 80% of income'],
      bud_tot100: ['Spending above income', 'This month you spent more than you earned.', 'This month you spent {spent}, more than your income.', 'Spending above income'],
      bal_low: ['Low balance', 'An account is below the limit you set.', '{name} is below your limit: {amt}.', '{n} accounts are low'],
      unusual: ['Unusual expense', 'An expense is much higher than usual.', 'An expense of {amt} in {cat} is much higher than usual.', '{n} unusual expenses'],
      goal_save: ['Goal reminder', 'Time to put money aside for your goals.', 'Time to save for "{goal}": about {amt} this month.', 'Time to save for {n} goals'],
      goal_pct: ['Goal progress', 'A goal moved forward.', '"{goal}" reached {pct}%.', '{n} goals moved forward'],
      goal_dead: ['Goal deadline close', 'A goal deadline is close.', '"{goal}" ends on {date}. {amt} left.', '{n} goal deadlines close'],
      goal_behind: ['Goal behind schedule', 'A goal is behind schedule.', '"{goal}" is behind schedule ({amt} left, ends {date}).', '{n} goals behind schedule'],
      debt_owe_pre: ['Debt due soon', 'A debt you owe is due in {days} days.', 'You owe {name} {amt}, due on {date}.', '{n} debts due soon'],
      debt_owe_due: ['Debt due today', 'A debt you owe is due today.', 'You owe {name} {amt}: due today.', '{n} debts due today'],
      debt_owed_due: ['Money owed to you', 'Someone owes you money from today.', '{name} should pay you {amt} today.', '{n} payments expected today'],
      debt_over: ['Overdue debt', 'A debt is overdue.', 'The debt with {name} ({amt}) is overdue since {date}.', '{n} overdue debts'],
      gold_stale: ['Gold price not updated', 'Gold price not updated for over 30 days.', 'Gold price not updated since {date}.', 'Gold price not updated'],
      gold_change: ['Gold value changed', 'Your gold value changed a lot.', 'Your gold value changed by {pct}% ({amt}).', 'Gold value changed'],
      zakat: ['Zakat reminder', 'Your yearly zakat date has come.', 'Your yearly zakat date has come. Check the Gold page.', 'Zakat reminder'],
      daily_log: ['Log your expenses', 'Did you write down today\'s expenses?', 'Did you write down today\'s expenses?', 'Log your expenses'],
      weekly: ['Your week', 'Your weekly summary is ready.', 'This week you spent {spent}. Top category: {top}. Budgets over: {over}.', 'Weekly summary'],
      monthly: ['Your month', 'Your monthly summary is ready.', 'Last month: spent {spent}, saved {amt}.', 'Monthly summary'],
      streak: ['No-spend streak', 'You are on a no-spend streak.', '{n} days in a row without spending. Great job!', 'No-spend streak'],
      backup_old: ['Backup is old', 'Your last backup is more than {days} days old.', 'Your last backup is {days} days old. Make a new one in Settings.', 'Backup is old'],
      backup_fail: ['Backup failed', 'The automatic backup failed.', 'The automatic backup failed. Check your disk space and try again.', 'Backup failed'],
      upd_ready: ['New version ready', 'A new version is ready. Restart to update.', 'MyMoney {ver} is ready. Restart to update.', 'New version ready'],
      upd_done: ['MyMoney was updated', 'MyMoney was updated to version {ver}.', 'MyMoney was updated to version {ver}. See what is new.', 'MyMoney was updated'],
      test: ['Test notification', 'This is a test. Notifications work.', 'This is a test. Notifications work.', 'Test'],
      away: ['While you were away', '{parts}', '{parts}', 'While you were away'],
      quiet: ['While you were resting', 'You have {n} alerts waiting.', 'You have {n} alerts waiting.', 'Alerts waiting'],
      more: ['More alerts', 'You have {n} more alerts.', 'You have {n} more alerts.', 'More alerts'],
      sec: ['Security', '{text}', '{text}', 'Security'],
    },
    fr: {
      bill_pre: ['Facture bientôt due', 'Une facture est due dans {days} jours.', '{name} · {amt} est dû le {date}.', '{n} factures dues cette semaine'],
      bill_tmrw: ['Facture due demain', 'Une facture est due demain.', '{name} · {amt} est dû demain.', '{n} factures dues demain'],
      bill_due: ['Facture due aujourd\u2019hui', 'Une facture est due aujourd\u2019hui.', '{name} · {amt} est dû aujourd\u2019hui.', '{n} factures dues aujourd\u2019hui'],
      bill_over: ['Facture en retard', 'Une facture est en retard.', '{name} · {amt} était dû le {date}.', '{n} factures en retard'],
      pay_today: ['Jour de paie', 'Aujourd\u2019hui, c\u2019est le jour de paie.', 'C\u2019est le jour de paie : {name} · {amt}.', 'Jour de paie'],
      pay_missing: ['Salaire non enregistré', 'Votre salaire n\u2019est pas encore enregistré.', 'Votre salaire ({name}) n\u2019est pas encore enregistré.', 'Salaire non enregistré'],
      bud_cat80: ['Budget à 80 %', 'Une catégorie a atteint 80 % de son budget.', '{cat} a atteint 80 % de son budget ({spent}).', '{n} budgets à 80 %'],
      bud_cat100: ['Budget dépassé', 'Une catégorie dépasse son budget.', '{cat} dépasse son budget ({spent}).', '{n} budgets dépassés'],
      bud_tot80: ['Dépenses à 80 % du revenu', 'Ce mois-ci, vous avez dépensé 80 % de vos revenus.', 'Ce mois-ci, vous avez dépensé 80 % de vos revenus ({spent}).', 'Dépenses à 80 % du revenu'],
      bud_tot100: ['Dépenses au-dessus du revenu', 'Ce mois-ci, vous avez dépensé plus que vos revenus.', 'Ce mois-ci, vous avez dépensé {spent}, plus que vos revenus.', 'Dépenses au-dessus du revenu'],
      bal_low: ['Solde bas', 'Un compte est sous la limite fixée.', '{name} est sous votre limite : {amt}.', '{n} comptes bas'],
      unusual: ['Dépense inhabituelle', 'Une dépense est bien plus élevée que d\u2019habitude.', 'Une dépense de {amt} en {cat} est bien plus élevée que d\u2019habitude.', '{n} dépenses inhabituelles'],
      goal_save: ['Rappel d\u2019objectif', 'C\u2019est le moment de mettre de l\u2019argent de côté.', 'C\u2019est le moment d\u2019épargner pour « {goal} » : environ {amt} ce mois-ci.', 'À épargner pour {n} objectifs'],
      goal_pct: ['Progrès d\u2019objectif', 'Un objectif avance.', '« {goal} » a atteint {pct} %.', '{n} objectifs avancent'],
      goal_dead: ['Échéance d\u2019objectif proche', 'L\u2019échéance d\u2019un objectif approche.', '« {goal} » se termine le {date}. Reste {amt}.', '{n} échéances proches'],
      goal_behind: ['Objectif en retard', 'Un objectif est en retard.', '« {goal} » est en retard (reste {amt}, fin le {date}).', '{n} objectifs en retard'],
      debt_owe_pre: ['Dette bientôt due', 'Une dette à rembourser est due dans {days} jours.', 'Vous devez {amt} à {name}, dû le {date}.', '{n} dettes bientôt dues'],
      debt_owe_due: ['Dette due aujourd\u2019hui', 'Une dette à rembourser est due aujourd\u2019hui.', 'Vous devez {amt} à {name} : dû aujourd\u2019hui.', '{n} dettes dues aujourd\u2019hui'],
      debt_owed_due: ['Argent qu\u2019on vous doit', 'Quelqu\u2019un doit vous payer aujourd\u2019hui.', '{name} doit vous payer {amt} aujourd\u2019hui.', '{n} paiements attendus'],
      debt_over: ['Dette en retard', 'Une dette est en retard.', 'La dette avec {name} ({amt}) est en retard depuis le {date}.', '{n} dettes en retard'],
      gold_stale: ['Prix de l\u2019or non mis à jour', 'Prix de l\u2019or non mis à jour depuis plus de 30 jours.', 'Prix de l\u2019or non mis à jour depuis le {date}.', 'Prix de l\u2019or non mis à jour'],
      gold_change: ['Valeur de l\u2019or modifiée', 'La valeur de votre or a beaucoup changé.', 'La valeur de votre or a changé de {pct} % ({amt}).', 'Valeur de l\u2019or modifiée'],
      zakat: ['Rappel de zakat', 'Votre date annuelle de zakat est arrivée.', 'Votre date annuelle de zakat est arrivée. Voir la page Or.', 'Rappel de zakat'],
      daily_log: ['Notez vos dépenses', 'Avez-vous noté les dépenses du jour ?', 'Avez-vous noté les dépenses du jour ?', 'Notez vos dépenses'],
      weekly: ['Votre semaine', 'Votre résumé de la semaine est prêt.', 'Cette semaine : {spent} dépensés. Première catégorie : {top}. Budgets dépassés : {over}.', 'Résumé hebdomadaire'],
      monthly: ['Votre mois', 'Votre résumé du mois est prêt.', 'Mois dernier : {spent} dépensés, {amt} épargnés.', 'Résumé mensuel'],
      streak: ['Série sans dépense', 'Vous êtes sur une série sans dépense.', '{n} jours de suite sans dépenser. Bravo !', 'Série sans dépense'],
      backup_old: ['Sauvegarde ancienne', 'Votre dernière sauvegarde a plus de {days} jours.', 'Votre dernière sauvegarde a {days} jours. Faites-en une dans Réglages.', 'Sauvegarde ancienne'],
      backup_fail: ['Échec de sauvegarde', 'La sauvegarde automatique a échoué.', 'La sauvegarde automatique a échoué. Vérifiez l\u2019espace disque et réessayez.', 'Échec de sauvegarde'],
      upd_ready: ['Nouvelle version prête', 'Une nouvelle version est prête. Redémarrez pour mettre à jour.', 'MyMoney {ver} est prêt. Redémarrez pour mettre à jour.', 'Nouvelle version prête'],
      upd_done: ['MyMoney a été mis à jour', 'MyMoney a été mis à jour vers la version {ver}.', 'MyMoney a été mis à jour vers la version {ver}. Voir les nouveautés.', 'MyMoney a été mis à jour'],
      test: ['Notification de test', 'Ceci est un test. Les notifications fonctionnent.', 'Ceci est un test. Les notifications fonctionnent.', 'Test'],
      away: ['Pendant votre absence', '{parts}', '{parts}', 'Pendant votre absence'],
      quiet: ['Pendant votre repos', '{n} alertes vous attendent.', '{n} alertes vous attendent.', 'Alertes en attente'],
      more: ['Autres alertes', 'Vous avez {n} alertes de plus.', 'Vous avez {n} alertes de plus.', 'Autres alertes'],
      sec: ['Sécurité', '{text}', '{text}', 'Sécurité'],
    },
    ar: {
      bill_pre: ['فاتورة تستحق قريباً', 'فاتورة تستحق بعد {days} أيام.', '{name} · {amt} يستحق في {date}.', '{n} فواتير تستحق هذا الأسبوع'],
      bill_tmrw: ['فاتورة تستحق غداً', 'فاتورة تستحق غداً.', '{name} · {amt} يستحق غداً.', '{n} فواتير تستحق غداً'],
      bill_due: ['فاتورة تستحق اليوم', 'فاتورة تستحق اليوم.', '{name} · {amt} يستحق اليوم.', '{n} فواتير تستحق اليوم'],
      bill_over: ['فاتورة متأخرة', 'فاتورة متأخرة عن موعدها.', '{name} · {amt} كان مستحقاً في {date}.', '{n} فواتير متأخرة'],
      pay_today: ['يوم الراتب', 'اليوم يوم الراتب.', 'اليوم يوم الراتب: {name} · {amt}.', 'يوم الراتب'],
      pay_missing: ['الراتب غير مسجّل', 'لم يتم تسجيل راتبك بعد.', 'لم يتم تسجيل راتبك ({name}) بعد.', 'الراتب غير مسجّل'],
      bud_cat80: ['الميزانية عند 80%', 'وصلت فئة إلى 80% من ميزانيتها.', 'وصلت {cat} إلى 80% من ميزانيتها ({spent}).', '{n} ميزانيات عند 80%'],
      bud_cat100: ['تجاوز الميزانية', 'تجاوزت فئة ميزانيتها.', 'تجاوزت {cat} ميزانيتها ({spent}).', '{n} ميزانيات متجاوزة'],
      bud_tot80: ['المصاريف عند 80% من الدخل', 'أنفقت هذا الشهر 80% من دخلك.', 'أنفقت هذا الشهر 80% من دخلك ({spent}).', 'المصاريف عند 80% من الدخل'],
      bud_tot100: ['المصاريف فوق الدخل', 'أنفقت هذا الشهر أكثر مما كسبت.', 'أنفقت هذا الشهر {spent}، أكثر من دخلك.', 'المصاريف فوق الدخل'],
      bal_low: ['رصيد منخفض', 'حساب تحت الحد الذي حددته.', '{name} تحت حدّك: {amt}.', '{n} حسابات منخفضة'],
      unusual: ['مصروف غير معتاد', 'مصروف أعلى بكثير من المعتاد.', 'مصروف بقيمة {amt} في {cat} أعلى بكثير من المعتاد.', '{n} مصاريف غير معتادة'],
      goal_save: ['تذكير بالهدف', 'حان وقت ادخار مبلغ لأهدافك.', 'حان وقت الادخار لـ «{goal}»: حوالي {amt} هذا الشهر.', 'حان وقت الادخار لـ {n} أهداف'],
      goal_pct: ['تقدم الهدف', 'هدف تقدّم خطوة.', '«{goal}» وصل إلى {pct}%.', '{n} أهداف تقدمت'],
      goal_dead: ['اقتراب موعد هدف', 'اقترب موعد هدف.', '«{goal}» ينتهي في {date}. المتبقي {amt}.', '{n} أهداف يقترب موعدها'],
      goal_behind: ['هدف متأخر', 'هدف متأخر عن الخطة.', '«{goal}» متأخر (المتبقي {amt}، ينتهي {date}).', '{n} أهداف متأخرة'],
      debt_owe_pre: ['دين يستحق قريباً', 'دين عليك يستحق بعد {days} أيام.', 'عليك {amt} لـ {name}، يستحق في {date}.', '{n} ديون تستحق قريباً'],
      debt_owe_due: ['دين يستحق اليوم', 'دين عليك يستحق اليوم.', 'عليك {amt} لـ {name}: يستحق اليوم.', '{n} ديون تستحق اليوم'],
      debt_owed_due: ['مبلغ مستحق لك', 'هناك من عليه لك مبلغ يستحق اليوم.', 'على {name} أن يدفع لك {amt} اليوم.', '{n} مبالغ منتظرة'],
      debt_over: ['دين متأخر', 'دين متأخر عن موعده.', 'الدين مع {name} ({amt}) متأخر منذ {date}.', '{n} ديون متأخرة'],
      gold_stale: ['سعر الذهب غير محدّث', 'لم يُحدَّث سعر الذهب منذ أكثر من 30 يوماً.', 'لم يُحدَّث سعر الذهب منذ {date}.', 'سعر الذهب غير محدّث'],
      gold_change: ['تغيّرت قيمة الذهب', 'تغيّرت قيمة ذهبك كثيراً.', 'تغيّرت قيمة ذهبك بنسبة {pct}% ({amt}).', 'تغيّرت قيمة الذهب'],
      zakat: ['تذكير بالزكاة', 'حان موعد زكاتك السنوي.', 'حان موعد زكاتك السنوي. راجع صفحة الذهب.', 'تذكير بالزكاة'],
      daily_log: ['سجّل مصاريفك', 'هل سجّلت مصاريف اليوم؟', 'هل سجّلت مصاريف اليوم؟', 'سجّل مصاريفك'],
      weekly: ['أسبوعك', 'ملخص أسبوعك جاهز.', 'أنفقت هذا الأسبوع {spent}. أعلى فئة: {top}. ميزانيات متجاوزة: {over}.', 'الملخص الأسبوعي'],
      monthly: ['شهرك', 'ملخص شهرك جاهز.', 'الشهر الماضي: أنفقت {spent}، وادخرت {amt}.', 'الملخص الشهري'],
      streak: ['سلسلة بلا إنفاق', 'أنت في سلسلة أيام بلا إنفاق.', '{n} أيام متتالية بلا إنفاق. أحسنت!', 'سلسلة بلا إنفاق'],
      backup_old: ['النسخة الاحتياطية قديمة', 'آخر نسخة احتياطية مضى عليها أكثر من {days} أيام.', 'آخر نسخة احتياطية عمرها {days} أيام. أنشئ نسخة جديدة من الإعدادات.', 'النسخة الاحتياطية قديمة'],
      backup_fail: ['فشل النسخ الاحتياطي', 'فشل النسخ الاحتياطي التلقائي.', 'فشل النسخ الاحتياطي التلقائي. تحقق من مساحة القرص وأعد المحاولة.', 'فشل النسخ الاحتياطي'],
      upd_ready: ['إصدار جديد جاهز', 'إصدار جديد جاهز. أعد التشغيل للتحديث.', 'MyMoney {ver} جاهز. أعد التشغيل للتحديث.', 'إصدار جديد جاهز'],
      upd_done: ['تم تحديث MyMoney', 'تم تحديث MyMoney إلى الإصدار {ver}.', 'تم تحديث MyMoney إلى الإصدار {ver}. اطّلع على الجديد.', 'تم تحديث MyMoney'],
      test: ['إشعار تجريبي', 'هذا اختبار. الإشعارات تعمل.', 'هذا اختبار. الإشعارات تعمل.', 'اختبار'],
      away: ['أثناء غيابك', '{parts}', '{parts}', 'أثناء غيابك'],
      quiet: ['أثناء الهدوء', 'لديك {n} تنبيهات بانتظارك.', 'لديك {n} تنبيهات بانتظارك.', 'تنبيهات بانتظارك'],
      more: ['تنبيهات أخرى', 'لديك {n} تنبيهات إضافية.', 'لديك {n} تنبيهات إضافية.', 'تنبيهات أخرى'],
      sec: ['الأمان', '{text}', '{text}', 'الأمان'],
    },
  };

  // "While you were away" pieces: category -> [one, many] per language ({n})
  const AWAY = {
    en: { bills: ['{n} bill due', '{n} bills due'], salary: ['payday passed', 'payday passed'], budget: ['{n} budget alert', '{n} budget alerts'], debts: ['{n} debt due', '{n} debts due'], goals: ['{n} goal update', '{n} goal updates'], other: ['{n} other alert', '{n} other alerts'] },
    fr: { bills: ['{n} facture due', '{n} factures dues'], salary: ['jour de paie passé', 'jour de paie passé'], budget: ['{n} alerte de budget', '{n} alertes de budget'], debts: ['{n} dette due', '{n} dettes dues'], goals: ['{n} nouveauté d\u2019objectif', '{n} nouveautés d\u2019objectifs'], other: ['{n} autre alerte', '{n} autres alertes'] },
    ar: { bills: ['{n} فاتورة مستحقة', '{n} فواتير مستحقة'], salary: ['مرّ يوم الراتب', 'مرّ يوم الراتب'], budget: ['{n} تنبيه ميزانية', '{n} تنبيهات ميزانية'], debts: ['{n} دين مستحق', '{n} ديون مستحقة'], goals: ['{n} تحديث هدف', '{n} تحديثات أهداف'], other: ['{n} تنبيه آخر', '{n} تنبيهات أخرى'] },
  };
  const JOIN = { en: ', ', fr: ', ', ar: '، ' };
  const AWAY_CAT = { bills: 'bills', salary: 'salary', budget: 'budget', debts: 'debts', goals: 'goals' };

  const lang = (l) => (TEXTS[l] ? l : 'en');
  const fill = (s, p) => String(s).replace(/\{(\w+)\}/g, (_, k) => (p && p[k] != null ? String(p[k]) : ''));
  const cat = (type) => (TYPES[type] ? TYPES[type][0] : 'other');
  const meta = (type) => (TYPES[type] ? { cat: TYPES[type][0], icon: TYPES[type][1], color: TYPES[type][2] } : type === 'sec' ? { cat: 'security', icon: SEC_ICON, color: COLORS.security } : { cat: 'info', icon: '🔔', color: COLORS.info });
  const defaults = (type) => Object.assign({}, TYPES[type][3]);

  /** Sentence for "While you were away" from a list of types. */
  function awayParts(types, l) {
    l = lang(l); const n = {};
    types.forEach((t) => { const c = AWAY_CAT[cat(t)] || 'other'; n[c] = (n[c] || 0) + 1; });
    return Object.keys(n).map((c) => fill(AWAY[l][c][n[c] === 1 ? 0 : 1], { n: n[c] })).join(JOIN[l]);
  }
  /**
   * { title, body, group } for a type. mode 'p' = private (no names / amounts), 'f' = detailed. params may hold numbers (amt, spent)
   * and 'YYYY-MM-DD' strings (date): fmt.money / fmt.date format them (defaults keep them simple).
   */
  function render(type, l, mode, params, fmt) {
    const t = (TEXTS[lang(l)] || TEXTS.en)[type]; if (!t) return { title: String(type), body: '', group: '' };
    const f = fmt || {}, p = Object.assign({}, params);
    ['amt', 'spent'].forEach((k) => { if (typeof p[k] === 'number') p[k] = f.money ? f.money(p[k]) : String(p[k]); });
    if (typeof p.date === 'string' && f.date) p.date = f.date(p.date);
    if (p.parts == null && p.types) p.parts = awayParts(p.types, l);
    return { title: fill(t[0], p), body: fill(mode === 'f' ? t[2] : t[1], p), group: fill(t[3], p) };
  }

  // "What's new" shown once after an update (simple words).
  const WHATSNEW = {
    '1.5.1': {
      en: ['E-mail alerts now use YOUR Gmail: enter your Gmail address and App Password in Settings > Security.'],
      fr: ['Les alertes e-mail utilisent désormais VOTRE Gmail : saisissez votre adresse Gmail et votre mot de passe d\'application dans Réglages > Sécurité.'],
      ar: ['تستخدم تنبيهات البريد الآن حساب Gmail الخاص بك: أدخل عنوان Gmail وكلمة مرور التطبيق في الإعدادات > الأمان.'],
    },
    '1.5.0': {
      en: ['MyMoney now comes with an installer and updates itself: new versions download in the background.', 'You will be asked "Restart and update now / Later". Your data is backed up before every update.', 'Settings > About shows the version and lets you check for updates.'],
      fr: ['MyMoney arrive avec un installateur et se met à jour tout seul : les nouvelles versions se téléchargent en arrière-plan.', 'On vous demandera « Redémarrer et mettre à jour / Plus tard ». Vos données sont sauvegardées avant chaque mise à jour.', 'Réglages > À propos affiche la version et permet de chercher une mise à jour.'],
      ar: ['يأتي MyMoney الآن مع برنامج تثبيت ويحدّث نفسه: تُنزَّل الإصدارات الجديدة في الخلفية.', 'سيُطلب منك «إعادة التشغيل والتحديث الآن / لاحقاً». تُحفظ نسخة احتياطية من بياناتك قبل كل تحديث.', 'تعرض الإعدادات > حول الإصدار وتتيح البحث عن تحديث.'],
    },
    '1.4.0': {
      en: ['Smart notifications: bills, payday, budgets, goals, debts and gold.', 'A bell in the top bar keeps all your alerts, with buttons to act.', 'Quiet hours, snooze and "Do not disturb" from the tray.', 'Weekly and monthly summaries by email (optional).', 'MyMoney can keep running in the tray and start with your computer.', 'Your private details stay hidden in popups and emails by default.'],
      fr: ['Notifications intelligentes : factures, paie, budgets, objectifs, dettes et or.', 'Une cloche dans la barre du haut garde toutes vos alertes, avec des boutons pour agir.', 'Heures calmes, report et « Ne pas déranger » depuis la barre des tâches.', 'Résumés hebdomadaires et mensuels par e-mail (facultatif).', 'MyMoney peut rester actif dans la barre des tâches et démarrer avec l\u2019ordinateur.', 'Vos détails privés restent masqués dans les notifications et e-mails par défaut.'],
      ar: ['إشعارات ذكية: الفواتير والراتب والميزانيات والأهداف والديون والذهب.', 'جرس في الشريط العلوي يحفظ كل تنبيهاتك مع أزرار للتصرف.', 'ساعات هدوء وتأجيل و«عدم الإزعاج» من شريط المهام.', 'ملخصات أسبوعية وشهرية بالبريد (اختياري).', 'يمكن لـ MyMoney أن يبقى يعمل في شريط المهام ويبدأ مع الحاسوب.', 'تبقى تفاصيلك الخاصة مخفية في الإشعارات والرسائل افتراضياً.'],
    },
    '1.3.0': {
      en: ['Gold by karat and grams, with prices, zakat and reports.'],
      fr: ['L\u2019or par carat et grammes, avec prix, zakat et rapports.'],
      ar: ['الذهب بالعيار والغرام، مع الأسعار والزكاة والتقارير.'],
    },
  };

  return { COLORS, TYPES, CATS, TEXTS, SNOOZE, WHATSNEW, lang, fill, cat, meta, defaults, render, awayParts, ids: () => Object.keys(TYPES) };
});
