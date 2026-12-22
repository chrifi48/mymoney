/** Articles d'aide (français). */
(function (root) {
  'use strict';
  const D = {
    welcome: ['Bienvenue dans MyMoney', `MyMoney vous aide à suivre votre argent : ce qui entre, ce qui sort et ce que vous voulez épargner. Tout fonctionne sur cet ordinateur, sans compte ni internet.

### Premiers pas
1. Ajoutez vos comptes (espèces, banque, épargne) avec le solde du jour dans **Comptes**.
2. Ajoutez vos premières transactions avec **Ajouter** sur le Tableau de bord.
3. Fixez des limites mensuelles dans **Budget** et un objectif dans **Objectifs**.
4. Faites une sauvegarde dans **Réglages** : voir [Sauvegarde](help:backup).

> tip: Appuyez sur **?** en haut de n'importe quelle page pour ouvrir l'aide de cette page.`],
    privacy: ['Votre vie privée', `Tout ce que vous saisissez reste sur cet ordinateur, chiffré. MyMoney n'a ni serveur, ni compte, et n'envoie jamais vos données.

- Votre fichier de données est chiffré avec votre mot de passe.
- L'application se connecte à Internet uniquement pour chercher des mises à jour, sans données personnelles.
- Les rapports d'erreur et retours ne sont jamais envoyés par l'application : vous choisissez comment.

Voir aussi [Mes données sont-elles privées ?](help:faq-privacy).`],
    dashboard: ['Le Tableau de bord', `Le Tableau de bord est votre accueil. Les tuiles ouvrent chaque page ; les chiffres résument votre mois.

1. **Ajouter** enregistre une transaction.
2. **Puis-je me le permettre ?** avant un gros achat.
3. **Personnaliser** masque ou réordonne les tuiles.

> tip: Une tuile avec un point demande votre attention (facture à payer, bilan à faire).`],
    transactions: ['Transactions', `Chaque revenu, dépense et virement est une transaction.

1. Appuyez sur **Ajouter** et choisissez Dépense, Revenu ou Virement.
2. Saisissez montant, catégorie, compte et date. Une note aide à retrouver l'opération.
3. Utilisez la recherche et les filtres pour tout retrouver.

Vous pouvez joindre photos ou PDF et une courte [note vocale](help:voice). Les saisies fréquentes deviennent des [modèles](help:templates). Une erreur ? [Annulez](help:undo) avec Ctrl+Z.`],
    accounts: ['Comptes', `Un compte est un endroit où vous gardez de l'argent : espèces, compte bancaire, épargne ou portefeuille.

1. **Ajouter un compte** avec le solde du jour comme solde de départ.
2. Déplacez de l'argent entre comptes avec un **Virement** : il n'est pas compté comme dépense.

> tip: Définissez un solde minimum pour être prévenu quand il baisse.`],
    budget: ['Budget', `Un budget est une limite mensuelle par catégorie.

1. Saisissez une limite à côté d'une catégorie.
2. Regardez la barre : vert = bien, orange = proche, rouge = dépassé.
3. Le repère 50/30/20 compare besoins, envies et épargne.

Les limites s'appliquent chaque mois jusqu'à modification.`],
    goals: ['Objectifs', `Un objectif est ce pour quoi vous épargnez : voyage, fonds d'urgence, cadeau.

1. **Créer un objectif**, avec un montant et, si vous voulez, une date.
2. Ajoutez de l'argent régulièrement. Avec une date, MyMoney indique combien mettre de côté par mois.

Avant un achat, essayez [Puis-je me le permettre ?](help:afford) pour voir l'effet sur vos objectifs.`],
    debts: ['Dettes', `Suivez ce que vous devez et ce qu'on vous doit.

1. Ajoutez une dette, choisissez le sens et la personne.
2. Notez chaque paiement ; le reste dû se met à jour.

Pour les longs crédits avec intérêts, utilisez [Prêts](help:loans).`],
    gold: ['Or', `Gardez vos bijoux, lingots et pièces en or avec leur carat et leur poids. La valeur est calculée avec le cours de l'or que vous saisissez.

- Sans carat ni poids, un objet ne peut pas être valorisé : complétez-le.
- Achat et vente d'or sont enregistrés comme transactions.`],
    invoices: ['Factures', `Conservez factures et reçus et transformez-les en transactions.

1. **Scanner** puis choisissez une photo, un PDF ou un scan.
2. Le texte est lu uniquement sur cet ordinateur. **Vérifiez** montant, date et magasin.
3. Enregistrez : le document est conservé chiffré et lié à la transaction.`],
    reports: ['Rapports', `Les rapports montrent où est parti votre argent.

1. Choisissez un mois, une année ou une période.
2. Lisez les graphiques ; chacun a un résumé en texte dessous.
3. Exportez en PDF ou CSV.`],
    templates: ['Modèles rapides', `Un modèle ajoute une transaction fréquente en un clic, avec la date du jour.

1. En ajoutant une transaction, cochez **Enregistrer comme modèle rapide**.
2. Cliquez un modèle dans la barre pour l'ajouter. S'il demande le montant, le formulaire s'ouvre d'abord.
3. **Gérer les modèles** permet de renommer, réordonner ou supprimer (30 au maximum).

Après trois saisies identiques, MyMoney propose d'en faire un modèle.`],
    voice: ['Notes vocales', `Enregistrez un court message (60 secondes max.) sur une transaction, par exemple « payé en espèces au plombier ».

1. Dans le formulaire, appuyez sur **Enregistrer**. Windows demande l'accès au micro seulement à ce moment.
2. **Arrêter**, puis **Écouter** ou **Réenregistrer**.
3. Enregistrez la transaction. Un bouton lecture apparaît dans la liste.

Les notes vocales sont chiffrées, incluses dans les sauvegardes et ne quittent jamais cet ordinateur. Pas de reconnaissance vocale.`],
    import: ['Importer depuis Excel ou une autre application', `Récupérez vos anciennes transactions.

1. **Transactions > Importer** (ou Réglages > Importer).
2. Choisissez un fichier Excel ou CSV, ou téléchargez notre modèle.
3. Vérifiez les colonnes ; l'aperçu se met à jour.
4. Associez catégories et comptes, ou créez-en.
5. Examinez les doublons puis importez.

Tout l'import est une seule action : **Ctrl+Z** l'annule. Les exports de Money Manager, Wallet, Spendee, Monefy et Bluecoins sont reconnus au mieux.`],
    undo: ['Annuler et rétablir', `**Ctrl+Z** annule votre dernier changement, **Ctrl+Y** le rétablit. Un message propose aussi **Annuler** juste après un changement.

- Les 50 dernières actions sont gardées en mémoire seulement : fermer l'application les efface.
- Un import ou une action groupée compte pour une action.
- Les changements de sécurité (mot de passe, double authentification, clés) ne s'annulent pas, par sécurité.`],
    health: ['Santé', `Suivez consultations, frais de pharmacie et remboursements attendus. Ajoutez chaque visite avec son montant puis suivez le statut jusqu'au remboursement.`],
    car: ['Véhicule', `Gardez carburant, entretien, assurance et vignette de chaque véhicule et voyez le coût réel par mois et par kilomètre. Le bouton supprimer retire un véhicule.`],
    docs: ['Documents', `Gardez des copies de papiers importants (CIN, carte grise, assurance) et soyez prévenu avant l'expiration. Les fichiers sont chiffrés.`],
    ramadan: ['Ramadan', `Planifiez vos dépenses de Ramadan par type (ftour, douceurs, cadeaux, zakat) et comparez avec le réel.`],
    split: ['Dépenses partagées', `Partagez des frais entre amis ou en famille, voyez qui doit quoi et soldez.`],
    projects: ['Projets', `Préparez un événement (mariage, voyage, travaux) avec lignes et budgets, et liez-y les dépenses réelles.`],
    loans: ['Prêts', `Simulez un prêt avec intérêts : mensualité, coût total et effet d'un remboursement anticipé.`],
    invest: ['Placements', `Suivez vos placements par type, leur coût et leur valeur actuelle.`],
    chal: ['Défis', `Petits défis d'épargne, comme 52 semaines ou zéro café dehors. Liez-en un à un objectif.`],
    review: ['Bilan mensuel', `Une fois par mois, vérifiez vos soldes, vos chiffres et vos budgets, et choisissez un objectif pour le mois suivant.`],
    prices: ['Suivi des prix', `Notez le prix des produits courants et voyez leur évolution.`],
    year: ['Bilan de l\'année', `Un résumé de votre année : revenus, dépenses, épargne et temps forts.`],
    salary: ['Estimateur de salaire', `Estimez le salaire net et ce qu'il reste après vos charges habituelles.`],
    ach: ['Succès', `Badges pour les bonnes habitudes, comme sept jours d'affilée ou un premier objectif atteint. Juste pour la motivation.`],
    children: ['Enfants', `Suivez ce que vous dépensez et épargnez pour chaque enfant.

1. **Ajouter un enfant** avec prénom, date de naissance et couleur. Liez un compte d'épargne si vous en avez un.
2. En ajoutant une dépense, choisissez **Pour quel enfant ?**.
3. La page montre dépenses par catégorie et par mois, épargne et objectifs avec le montant mensuel nécessaire.
4. Rappels facultatifs : rentrée (août) et anniversaire.`],
    retire: ['Simulateur de retraite', `Voyez comment votre épargne pourrait grandir. C'est une estimation, pas un conseil.

1. Saisissez votre âge, l'âge de la retraite, votre épargne et ce que vous épargnez par mois.
2. Réglez la hausse annuelle, l'inflation et, le cas échéant, une pension mensuelle.
3. Comparez trois scénarios (prudent, moyen, optimiste). Les montants sont donnés tels quels et en monnaie d'aujourd'hui.`],
    afford: ['Puis-je me le permettre ?', `Vérifiez un achat avant de le faire.

1. Saisissez l'article, le prix, maintenant ou en mensualités, et le compte.
2. MyMoney vérifie votre solde sur les prochains mois, les factures, le budget de la catégorie, vos objectifs et votre fonds d'urgence.
3. **Vert** : ok. **Orange** : possible mais prudence. **Rouge** : pas maintenant. Les raisons et ce qui aiderait sont listés.
4. Ensuite : dépense prévue, objectif, ou achat immédiat.`],
    settings: ['Réglages', `Les Réglages contiennent langue, thème, devise, affichage et accessibilité, sécurité, sauvegardes, vérification des données et import. Commencez par une sauvegarde et la double authentification.`],
    backup: ['Sauvegarde et restauration', `Une sauvegarde est un fichier chiffré avec toutes vos données.

1. **Réglages > Exporter une sauvegarde** et gardez le fichier en lieu sûr (clé USB, dossier cloud).
2. Pour restaurer, choisissez **Restaurer** et sélectionnez le fichier. Saisissez son mot de passe ou votre clé de récupération.

> tip: Sauvegardez régulièrement. Sans sauvegarde, un ordinateur perdu signifie des données perdues.`],
    cloud: ['Sauvegarde cloud', `Copiez automatiquement votre sauvegarde chiffrée vers un dossier synchronisé par Google Drive, OneDrive ou Dropbox.

1. **Réglages > Sauvegarde cloud**, choisissez le dossier (nous suggérons ceux trouvés).
2. Activez. Une copie est faite chaque jour et après de gros changements ; les 14 dernières sont gardées.
3. MyMoney lui-même ne se connecte jamais à Internet, et seuls des fichiers chiffrés sont copiés.

Vous êtes prévenu si la dernière copie a plus de 7 jours ou si le dossier disparaît. Pour restaurer sur un nouvel ordinateur : [Changer d'ordinateur](help:faq-newpc).`],
    check: ['Vérification des données', `**Réglages > Vérifier mes données** cherche doublons, virements saisis deux fois, catégories manquantes, soldes inhabituels, dates futures, liens cassés et objets en or sans carat ou poids.

- **Corriger** montre ce qui va changer, puis confirmez. **Ignorer** masque un point.
- Rien n'est supprimé sans demander, et chaque correction s'annule.
- Vous pouvez activer une vérification mensuelle automatique.`],
    display: ['Affichage et accessibilité', `**Réglages > Affichage et accessibilité** : taille du texte (100 à 150 %), thème à contraste élevé et animations réduites (qui peuvent suivre Windows).

**Ctrl+/** affiche les raccourcis clavier. Un lien « Aller au contenu » apparaît avec Tab.`],
    help: ['Utiliser le centre d\'aide', `Cherchez par mot, parcourez par catégorie, ou appuyez sur **?** sur une page pour son article. **F1** fonctionne partout. Les courtes visites de chaque page se rejouent dans **Réglages > Aide**.`],
    errors: ['Quand un problème survient', `En cas d'erreur, MyMoney affiche un message calme : vos données sont en sécurité.

1. **Redémarrer l'application**, ou
2. **Créer un rapport d'erreur** : vous voyez d'abord tout son texte. Il contient versions et message technique, jamais montants, noms, notes ni e-mails.
3. Enregistrez-le et envoyez-le vous-même, voir [Envoyer un retour](help:feedback).`],
    feedback: ['Envoyer un retour', `**Réglages > Aide > Envoyer un retour** (ou le bouton du centre d'aide).

1. Choisissez Idée, Problème ou Question et écrivez votre message.
2. Joignez si vous voulez le rapport d'erreur et votre e-mail.
3. Envoyez avec votre application e-mail, ouvrez un ticket GitHub, ou copiez le texte.

Seules les versions de l'application et de Windows sont ajoutées, jamais de données financières.`],
    mini: ['Mini-fenêtre', `Une petite fenêtre toujours visible qui montre ce que vous pouvez dépenser aujourd'hui et la prochaine facture. Ouvrez-la avec **Ctrl+Alt+M**.`],
    'faq-password': ['J\'ai oublié mon mot de passe', `Utilisez votre **clé de récupération**, le long code affiché à la création du compte.

1. Sur l'écran de connexion, choisissez **Mot de passe oublié ? Utiliser la clé de récupération**.
2. Saisissez la clé puis choisissez un nouveau mot de passe.

> warn: Sans mot de passe ni clé de récupération, personne ne peut ouvrir vos données, nous non plus. Gardez la clé en lieu sûr.`],
    'faq-phone': ['J\'ai perdu mon téléphone (double authentification)', `Utilisez un des **codes de secours** enregistrés à l'activation : chacun sert une fois.

1. À la demande du code, choisissez **Utiliser un code de secours**.
2. Une fois connecté, reconfigurez la double authentification dans Réglages > Sécurité.

Si vous avez aussi perdu les codes, utilisez la clé de récupération pour la réinitialiser.`],
    'faq-backup': ['Comment fonctionne la sauvegarde ?', `Une sauvegarde est une copie chiffrée de toutes vos données dans un fichier. Vous la faites vous-même, ou MyMoney la copie chaque jour dans un dossier synchronisé.

Voir [Sauvegarde et restauration](help:backup) et [Sauvegarde cloud](help:cloud).`],
    'faq-updates': ['Comment fonctionnent les mises à jour ?', `MyMoney cherche de temps en temps une nouvelle version, la télécharge et l'installe au redémarrage. Seul le numéro de version est consulté ; aucune donnée personnelle n'est envoyée. Vos données ne sont jamais touchées par une mise à jour.`],
    'faq-smartscreen': ['« Windows a protégé votre ordinateur »', `Windows affiche ceci pour les applications qu'il ne connaît pas encore.

1. Cliquez sur **Informations complémentaires**.
2. Cliquez sur **Exécuter quand même**.

L'installateur est vérifié par l'application avant d'appliquer une mise à jour.`],
    'leave-backup': ["Comment fonctionnent les sauvegardes", "MyMoney garde tout sur votre ordinateur, dans un fichier **chiffré**. Une sauvegarde est une copie de ce fichier (avec vos reçus, notes vocales et réglages) que vous gardez ailleurs.\n\n**Quand l'application demande.** Quand vous quittez ou vous déconnectez et que quelque chose a changé depuis la dernière sauvegarde, MyMoney propose d'en faire une. Si rien n'a changé, elle ne demande rien. Dans **Réglages > Sauvegarde en partant** : à chaque changement, une fois par jour au maximum, ou jamais.\n\n**Où l'enregistrer.** Une clé USB, un dossier Google Drive / OneDrive / Dropbox de cet ordinateur, un téléphone ou une carte SD qui apparaît comme un lecteur, ou un autre dossier. Vous pouvez en cocher plusieurs.\n\n**Comment c'est enregistré.** La copie est écrite sous un nom temporaire, vérifiée, puis renommée *MyMoney-backup-date-heure.mymoney*. Les 10 dernières copies sont gardées à chaque endroit (modifiable). Seuls les fichiers de sauvegarde MyMoney sont supprimés.\n\n**Est-ce sûr ?** Le fichier est chiffré : sans votre mot de passe ou clé de récupération, personne ne peut le lire. L'application n'utilise jamais Internet ; c'est l'application Drive / OneDrive qui synchronise.\n\n**Si l'application est verrouillée**, la sauvegarde fonctionne quand même : elle copie les fichiers déjà chiffrés. Voir [Changer de PC](help:new-pc) et [Mettre sa sauvegarde sur son téléphone](help:phone-backup)."],
    'new-pc': ["Changer de PC", "1. Sur l'ancien ordinateur, quittez MyMoney et enregistrez une sauvegarde (clé USB ou dossier Drive / OneDrive).\n2. Installez MyMoney sur le nouvel ordinateur.\n3. Sur le premier écran, choisissez **J'utilise déjà MyMoney - restaurer ma sauvegarde**.\n4. MyMoney cherche les sauvegardes sur les clés USB et dossiers synchronisés connectés et les liste, la plus récente d'abord. Vous pouvez aussi choisir un fichier.\n5. Entrez votre mot de passe (ou clé de récupération), puis connectez-vous comme d'habitude avec votre vérification en 2 étapes.\n\nVotre ancien ordinateur n'est pas modifié. Si vous restaurez par-dessus des données existantes, MyMoney enregistre d'abord une copie automatique et vous demande de confirmer."],
    'phone-backup': ["Mettre sa sauvegarde sur son téléphone", "La plupart des téléphones ne peuvent pas servir directement de lecteur de sauvegarde. La méthode simple :\n\n1. Installez **Google Drive** ou **OneDrive** sur l'ordinateur et sur le téléphone, avec le même compte.\n2. Dans la fenêtre de sauvegarde, cochez le dossier Google Drive / OneDrive. Le fichier apparaît sur le téléphone via l'application après la synchronisation.\n\nUn téléphone ou une carte SD qui apparaît comme une lettre de lecteur dans Windows peut être coché sous **Téléphone / carte SD**.\n\nLe fichier est chiffré : même si quelqu'un le voit sur votre téléphone, il ne peut pas le lire sans votre mot de passe ou clé de récupération. Pour le rouvrir, il faut MyMoney sur un ordinateur."],
    'faq-newpc': ['Changer d\'ordinateur', `1. Sur l'ancien ordinateur, faites une sauvegarde (ou utilisez le dossier cloud).
2. Installez MyMoney sur le nouvel ordinateur.
3. Au premier écran, choisissez **J'utilise déjà MyMoney sur un autre ordinateur**.
4. Choisissez le fichier de sauvegarde, saisissez son mot de passe ou la clé de récupération, puis connectez-vous comme d'habitude avec votre double authentification.`],
    'faq-privacy': ['Mes données sont-elles privées ?', `Oui. Vos données sont chiffrées sur cet ordinateur. MyMoney n'a ni compte, ni cloud, ni suivi. Seule connexion à Internet : la recherche de mises à jour. Les sauvegardes vont uniquement là où vous les mettez.`],
  };
  if (root.Help) root.Help.add('fr', D);
  if (typeof module === 'object' && module.exports) module.exports = D;
})(typeof window !== 'undefined' ? window : globalThis);
