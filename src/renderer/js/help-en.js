/** Help articles (English). Markdown subset: ### heading, 1. steps, - bullets, **bold**, `code`, > tip:, > warn:, [text](help:id). */
(function (root) {
  'use strict';
  const D = {
    welcome: ['Welcome to MyMoney', `MyMoney helps you follow your money: what comes in, what goes out and what you want to save. It works fully on this computer, with no account and no internet.

### First steps
1. Add your accounts (cash, bank, savings) with today's balance in **Accounts**.
2. Add your first transactions with **Add** on the Dashboard.
3. Set monthly limits in **Budget** and a goal in **Goals**.
4. Make a backup in **Settings**: see [Backup](help:backup).

> tip: Press **?** at the top of any page to open the help for that page.`],
    privacy: ['Your privacy', `Everything you enter stays on this computer, encrypted. MyMoney has no server, no account and never sends your data anywhere.

- Your data file is encrypted with your password.
- The app only connects to the internet to look for updates, and sends no personal data.
- Error reports and feedback are never sent by the app: you choose how to send them.

See also [Is my data private?](help:faq-privacy).`],
    dashboard: ['The Dashboard', `The Dashboard is your home. The tiles open every page of the app; the numbers show your month at a glance.

1. Press **Add** to record a transaction.
2. Press **Can I afford it?** before a big purchase.
3. Use **Customize** to hide or reorder tiles.

> tip: A tile with a dot needs your attention (a bill due, a review to do).`],
    transactions: ['Transactions', `Every income, expense and transfer is a transaction.

1. Press **Add** and choose Expense, Income or Transfer.
2. Enter the amount, category, account and date. A note helps you find it later.
3. Use the search and filters to find anything.

You can attach photos or PDFs, and a short [voice note](help:voice). Frequent entries can become [templates](help:templates). Made a mistake? [Undo](help:undo) it with Ctrl+Z.`],
    accounts: ['Accounts', `An account is a place where you keep money: cash, a bank account, savings or a wallet.

1. Press **Add an account** and enter today's balance as the opening balance.
2. Move money between accounts with a **Transfer**: it is not counted as spending.

> tip: Set a minimum balance on an account to be warned when it gets low.`],
    budget: ['Budget', `A budget is a monthly limit for each category.

1. Type a limit next to a category.
2. Watch the bar: green is fine, orange is close, red is over.
3. The 50/30/20 guide compares needs, wants and savings.

Limits apply every month until you change them.`],
    goals: ['Goals', `A goal is something you save for: a trip, an emergency fund, a gift.

1. Press **Create a goal**, give an amount and, if you want, a date.
2. Add money regularly. With a date, MyMoney shows how much to save per month.

Before a purchase, try [Can I afford it?](help:afford) to see its effect on your goals.`],
    debts: ['Debts', `Track money you owe and money others owe you.

1. Add a debt, choose the direction and the person.
2. Record each payment; the remaining amount updates.

For long loans with interest, use [Loans](help:loans).`],
    gold: ['Gold', `Keep your gold jewelry, bars and coins with their karat and weight. The value is computed from the gold price that you enter.

- Items without karat or weight cannot be valued: complete them.
- Buying and selling gold is recorded as transactions.`],
    invoices: ['Invoices', `Store bills and receipts and turn them into transactions.

1. Press **Scan** and choose a photo, PDF or scan.
2. The text is read on this computer only. **Check** the amount, date and shop.
3. Save: the document is kept encrypted and linked to the transaction.`],
    reports: ['Reports', `Reports show where your money went.

1. Choose a month, a year or a custom period.
2. Read the charts; each one has a text summary under it.
3. Export to PDF or CSV.`],
    templates: ['Quick templates', `A template adds a frequent transaction in one click, with today's date.

1. When you add a transaction, tick **Save as a quick template**.
2. Click a template in the bar to add it. If the template asks the amount, it opens the form first.
3. **Manage templates** lets you rename, reorder or delete them (30 at most).

After you enter the same transaction three times, MyMoney offers to make it a template.`],
    voice: ['Voice notes', `Record a short message (up to 60 seconds) on a transaction, for example “paid cash to the plumber”.

1. In the transaction form, press **Record**. Windows asks for microphone access only at that moment.
2. Press **Stop**, then **Play** to listen, or **Record again**.
3. Save the transaction. A play button appears in the list.

Voice notes are encrypted, included in backups and never leave this computer. There is no speech-to-text.`],
    import: ['Import from Excel or another app', `Bring your old transactions in.

1. **Transactions > Import** (or Settings > Import).
2. Choose an Excel or CSV file, or download our template.
3. Check the columns; the preview updates as you change them.
4. Match categories and accounts, or create new ones.
5. Review duplicates, then import.

The whole import is one action: **Ctrl+Z** removes it. Exports from Money Manager, Wallet, Spendee, Monefy and Bluecoins are recognized on a best-effort basis.`],
    undo: ['Undo and redo', `Press **Ctrl+Z** to undo your last change and **Ctrl+Y** to redo. A toast also offers **Undo** right after a change.

- The last 50 actions are kept, in memory only: closing the app clears them.
- An import or a bulk action counts as one action.
- Security changes (password, 2-step verification, keys) cannot be undone, for your safety.`],
    health: ['Health', `Track doctor visits, pharmacy costs and what the insurer should refund. Add each visit with its amount, then follow the refund status until it is paid.`],
    car: ['Vehicle', `Keep fuel, maintenance, insurance and tax of each vehicle, and see the real cost per month and per kilometre. Use the delete button to remove a vehicle.`],
    docs: ['Documents', `Keep copies of important papers (ID, car papers, insurance) and get a reminder before they expire. Files are stored encrypted.`],
    ramadan: ['Ramadan', `Plan your Ramadan spending by type (ftour, sweets, gifts, zakat) and compare with what you really spend.`],
    split: ['Shared expenses', `Split costs with friends or family, see who owes whom and settle up.`],
    projects: ['Projects', `Plan an event (wedding, trip, renovation) with lines and budgets, and link real expenses to it.`],
    loans: ['Loans', `Model a loan with interest: monthly payment, total cost and the effect of paying extra.`],
    invest: ['Investments', `Follow your investments by type, their cost and current value.`],
    chal: ['Challenges', `Small saving challenges, such as 52 weeks or no coffee out. Link one to a goal.`],
    review: ['Monthly review', `Once a month, check your balances, your numbers and your budgets, and pick one goal for next month.`],
    prices: ['Price watch', `Note the price of everyday goods and see how they change.`],
    year: ['Year in review', `A summary of your year: income, spending, savings and highlights.`],
    salary: ['Salary estimator', `Estimate net salary and what is left after your usual costs.`],
    ach: ['Achievements', `Badges for good habits, such as seven days in a row or a first goal reached. They are just for motivation.`],
    children: ['Children', `Follow what you spend and save for each child.

1. **Add a child** with name, birth date and color. Link a savings account if you have one.
2. When you add an expense, choose **For which child?**.
3. The page shows spending by category and by month, savings and goals with the monthly amount needed.
4. Optional reminders: back to school (August) and the birthday.`],
    retire: ['Retirement simulator', `See how your savings might grow. It is an estimate, not advice.

1. Enter your age, retirement age, savings and what you save each month.
2. Adjust the yearly increase, inflation and, if any, a monthly pension.
3. Compare three scenarios (careful, medium, optimistic). Amounts are shown as is and in today's money.`],
    afford: ['Can I afford it?', `Check a purchase before you make it.

1. Enter the item, the price, now or in installments, and the account.
2. MyMoney checks your balance over the next months, bills, the category budget, your goals and your emergency fund.
3. **Green**: fine. **Orange**: possible but be careful. **Red**: not now. Reasons and what would help are listed.
4. Then add it as a planned expense, create a goal, or buy it now.`],
    settings: ['Settings', `Settings has your language, theme, currency, display and accessibility, security, backups, data checks and import. Start with a backup and 2-step verification.`],
    backup: ['Backup and restore', `A backup is one file with all your data, encrypted.

1. **Settings > Export a backup** and keep the file in a safe place (USB key, cloud folder).
2. To restore, choose **Restore** and select the file. Enter its password or your recovery key.

> tip: Back up regularly. Without a backup, a lost computer means lost data.`],
    cloud: ['Cloud backup', `Copy your encrypted backup automatically to a folder that Google Drive, OneDrive or Dropbox syncs.

1. **Settings > Cloud backup**, choose the folder (we suggest the ones found).
2. Turn it on. A copy is made daily and after big changes; the last 14 are kept.
3. MyMoney itself never connects to the internet, and only encrypted files are copied.

You are warned if the last copy is older than 7 days or the folder disappears. To restore on a new computer see [Move to a new computer](help:faq-newpc).`],
    check: ['Data check', `**Settings > Check my data** looks for duplicates, transfers entered twice, missing categories, odd balances, future dates, broken links and gold items without karat or weight.

- Press **Fix** to see what will change, then confirm. **Ignore** hides an item.
- Nothing is deleted without asking, and every fix can be undone.
- You can turn on an automatic monthly check.`],
    display: ['Display and accessibility', `**Settings > Display and accessibility**: text size (100 to 150%), a high-contrast theme and reduced animations (which can follow Windows).

Press **Ctrl+/** for the list of keyboard shortcuts. A “Skip to content” link appears when you press Tab on a page.`],
    help: ['Using the help center', `Search by word, browse by category, or press **?** on a page for its article. Press **F1** anywhere. The short tours of each page can be replayed in **Settings > Help**.`],
    errors: ['When something goes wrong', `If an error occurs, MyMoney shows a calm message: your data is safe.

1. Press **Restart the app**, or
2. **Create an error report**: you see its full text first. It contains versions and a technical message, never amounts, names, notes or emails.
3. Save it and send it by hand, see [Send feedback](help:feedback).`],
    feedback: ['Send feedback', `**Settings > Help > Send feedback** (or the button in the help center).

1. Choose Idea, Problem or Question and write your message.
2. Optionally attach the error report and your email.
3. Send with your email app, open a GitHub issue, or copy the text.

Only the app and Windows versions are added, never financial data.`],
    mini: ['Mini window', `A small always-on-top window showing what is safe to spend today and your next bill. Open it with **Ctrl+Alt+M**.`],
    'faq-password': ['I forgot my password', `Use your **recovery key**, the long code shown when you created your account.

1. On the sign-in screen choose **Forgot password? Use recovery key**.
2. Enter the recovery key, then choose a new password.

> warn: Without the password and the recovery key, your data cannot be opened by anyone, including us. Keep the recovery key somewhere safe.`],
    'faq-phone': ['I lost my phone (2-step verification)', `Use one of the **backup codes** you saved when you turned on 2-step verification: each works once.

1. At the code prompt choose **Use a backup code instead**.
2. After signing in, set 2-step verification up again in Settings > Security.

If you have lost the codes too, use the recovery key to reset it.`],
    'faq-backup': ['How does the backup work?', `A backup is an encrypted copy of all your data in one file. You make it yourself, or let MyMoney copy it daily to a cloud-synced folder.

See [Backup and restore](help:backup) and [Cloud backup](help:cloud).`],
    'faq-updates': ['How do updates work?', `MyMoney checks for a new version from time to time, downloads it and installs it when you restart. Only the version number is looked up; no personal data is sent. Your data is never touched by an update.`],
    'faq-smartscreen': ['“Windows protected your PC”', `Windows shows this for apps it does not know yet.

1. Click **More info**.
2. Click **Run anyway**.

The installer is checked by the app itself before an update is applied.`],
    'leave-backup': ["How backups work", "MyMoney keeps everything on your computer, in an **encrypted** file. A backup is a copy of that file (with your receipts, voice notes and settings) that you can keep somewhere else.\n\n**When the app asks.** When you quit or log out and something changed since the last backup, MyMoney offers to save one. If nothing changed it does not ask. In **Settings > Backup when I leave** you can choose: every time data changed, once a day at most, or never.\n\n**Where it can go.** A USB drive, a Google Drive / OneDrive / Dropbox folder on this computer, a phone or SD card that shows up as a drive, or any other folder. You can pick several at once.\n\n**How it is saved.** The copy is written under a temporary name, checked, and only then renamed to *MyMoney-backup-date-time.mymoney*. The last 10 copies are kept in each place (you can change this). Only MyMoney backup files are ever deleted there.\n\n**Is it safe?** The file is encrypted: without your password or recovery key nobody can read it. The app never uses the internet; the Drive / OneDrive app does the syncing.\n\n**If the app is locked** the backup still works: it copies the files that are already encrypted. See [Moving to a new PC](help:new-pc) and [Getting your backup on your phone](help:phone-backup)."],
    'new-pc': ["Moving to a new PC", "1. On the old computer, quit MyMoney and save a backup (USB drive or Drive / OneDrive folder).\n2. Install MyMoney on the new computer.\n3. On the first screen choose **I already use MyMoney - restore my backup**.\n4. MyMoney looks for backups on connected USB drives and synced folders and lists them, newest first. You can also choose a file yourself.\n5. Enter your password (or recovery key), then sign in as usual with your 2-step verification.\n\nYour old computer is not changed. If you restore over data that already exists, MyMoney first saves an automatic copy of the current data and asks you to confirm."],
    'phone-backup': ["Getting your backup on your phone", "Most phones cannot be used directly as a backup drive. The easy way:\n\n1. Install **Google Drive** or **OneDrive** on the computer and on the phone and sign in with the same account.\n2. In the backup window tick the Google Drive / OneDrive folder. The file appears on your phone through the app after syncing.\n\nA phone or SD card that shows up as a normal drive letter in Windows can be ticked under **Phone / SD card**.\n\nThe file is encrypted: even if someone sees it on your phone, they cannot read it without your password or recovery key. To open it again you need MyMoney on a computer."],
    'faq-newpc': ['Move to a new computer', `1. On the old computer make a backup (or use the cloud folder).
2. Install MyMoney on the new computer.
3. On the first screen choose **I already use MyMoney on another computer**.
4. Choose the backup file, enter its password or recovery key, then sign in as usual with your 2-step verification.`],
    'faq-privacy': ['Is my data private?', `Yes. Your data is encrypted on this computer. MyMoney has no account, no cloud and no tracking. The only internet use is the update check. Backups go only where you put them.`],
  };
  if (root.Help) root.Help.add('en', D);
  if (typeof module === 'object' && module.exports) module.exports = D;
})(typeof window !== 'undefined' ? window : globalThis);
