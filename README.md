# Compta — MVP de tenue de livres

Application locale pour un utilisateur, sans connexion. Interface française en **TanStack Start / React / TypeScript**, API **Python FastAPI**, base **SQLite via SQLAlchemy**, migrations **Alembic**.

## Démarrage

Prérequis : Python 3.11+ et Node.js 22.12+ (ou une version plus récente compatible avec Vite).

```bash
cd /Users/marcantoinehien/Developer/accounting-app
./scripts/setup.sh
./scripts/dev.sh
```

- Application : http://127.0.0.1:3000
- Documentation API : http://127.0.0.1:18765/docs
- Ctrl+C arrête les deux serveurs. Les ports 3000 et 18765 doivent être libres.
- Si le port API est occupé, choisissez-en un autre, par exemple :
  `COMPTA_API_PORT=18766 ./scripts/dev.sh` ou
  `COMPTA_API_PORT=18766 npm run desktop:dev`.

L’installation crée une base vide. Aucun relevé personnel n’est préchargé. Les fichiers dans `examples/` sont des exemples fictifs.

## Application de bureau

L’application Electron embarque l’interface et une API FastAPI locale. Elle démarre
les migrations automatiquement et conserve la base ainsi que les justificatifs
dans le dossier de données utilisateur géré par Electron. Les fichiers restent
sur l’ordinateur et ne sont pas envoyés au service de mise à jour.

Pour le développement desktop, installer les dépendances Python et Node décrites
ci-dessus, puis lancer depuis `frontend/` :

```bash
npm run desktop:dev
```

Le build local du paquet demande aussi PyInstaller, disponible avec
`python -m pip install -e 'backend[desktop]'` depuis la racine :

```bash
cd frontend
npm run desktop:make
```

Les commandes de packaging Electron Builder requièrent Node.js 22.x; le script
échoue explicitement avec une autre version.

Les releases publiques sont publiées par `.github/workflows/desktop-release.yml`
sur les tags SemVer `v*.*.*` correspondant à la version de `frontend/package.json`
(par exemple `v0.2.0`). Le workflow construit et publie uniquement l’installeur
Windows NSIS dans GitHub Releases; l’application Windows vérifie ensuite les
mises à jour automatiquement avec `electron-updater`. Aucun certificat Apple
n’est requis par la pipeline. Sans certificat de signature Windows, SmartScreen
peut afficher un avertissement au téléchargement; l’auto-update fonctionne quand même.

Les builds macOS se font localement sur un Mac avec `npm run desktop:make`; ils
ne sont pas publiés par le workflow et l’auto-update y est désactivé. Sans
certificat Apple Developer ID et notarisation, macOS peut afficher un
avertissement Gatekeeper.

## Parcours

1. Créer une entreprise (nom, devise, notes), puis ses comptes avec leurs identifiants : numéro-souscompte pour les comptes bancaires, quatre derniers chiffres pour les cartes.
2. Depuis le dashboard ou un compte, choisir **Importer un relevé**, puis le type : **Relevé de compte bancaire** (répartition des sous-comptes) ou **Carte de crédit — import simple** (un compte de crédit).
3. Charger un CSV, vérifier les affectations automatiques aux comptes, corriger les catégories proposées et confirmer. Les dépenses sans catégorie demandent une confirmation supplémentaire.
4. Ouvrir une transaction pour modifier sa nature, sa catégorie et ses notes.
5. Joindre un ou plusieurs reçus/factures PDF, JPEG, PNG ou WebP, jusqu’à 20 Mo par fichier.
6. Consulter le dashboard de l’entreprise pour un mois, une plage de dates (bornes incluses) ou tous les mois ; joindre les justificatifs directement depuis sa liste de dépenses. Filtrer et exporter les transactions d’un compte en CSV.

Entreprises et comptes sont modifiables. Le type de compte et la devise sont verrouillés après le premier import.

## Imports CSV

Deux formats sont disponibles, en UTF-8 (avec ou sans BOM) ou Windows-1252. Les lignes vides sont ignorées. Une ligne invalide fait échouer tout l’import avec son numéro de ligne.

### Carte de crédit : format du relevé fourni

CSV sans en-tête : identifiant de carte en colonne 1, date `AAAA/MM/JJ` en colonne 4, description en colonne 6, montants débit/crédit en colonnes 12 et 13 (ou montant signé uniquement en colonne 13 pour les exports à colonne unique). Des colonnes vides supplémentaires sont acceptées.

- Montant positif : dépense proposée.
- Montant négatif dont la description contient « paiement » ou « payment » : transfert proposé, exclu des revenus et dépenses.
- Autre montant négatif : revenu proposé (par exemple remboursement). Vérifier sa nature après import selon le traitement souhaité.
- Pour une carte, sélectionner un seul compte de crédit dans le menu commun. Les transactions du fichier sont importées dans ce compte, sans affectation par sous-compte. Plusieurs cartes supplémentaires peuvent partager ce compte ; leurs quatre derniers chiffres peuvent être renseignés comme `8000, 8035`.

### Compte bancaire : relevé sans en-tête

Le format fourni est accepté directement : numéro de compte en colonne 2, sous-compte (EOP, ET1…) en colonne 3, date en colonne 4, description en colonne 6, débit en colonne 8 et crédit en colonne 9. La colonne 14 est un solde bancaire, conservé dans les cellules originales mais jamais importé comme montant de transaction.

L’import multi-comptes reconnaît les identifiants comme `01234567-EOP` et `01234567-ET1` et peut importer les deux comptes en une seule confirmation. Les zéros initiaux sont conservés. L’aperçu affiche un sélecteur de compte de destination pour chaque groupe. Les identifiants proposent un compte automatiquement ; cette proposition est modifiable, et un groupe sans correspondance peut être affecté manuellement à un compte actif du même type dans la même entreprise. Les groupes sans destination ou déjà importés dans la destination choisie ne sont pas sélectionnables. Plusieurs sous-comptes peuvent être sélectionnés et importés dans plusieurs comptes en une seule confirmation. Les affectations choisies sont revérifiées côté serveur ; elles ne modifient pas les identifiants enregistrés dans les fiches des comptes. L’import depuis la page d’un compte permet toujours de choisir un sous-compte précis. Le contrôle des fichiers déjà importés reste propre au compte de destination.

Les descriptions commençant par « Virement » et les paiements de facture Visa/Mastercard sont proposés comme transferts. Les autres entrées restent des revenus proposés, y compris les transferts de fonds externes dont la nature doit être vérifiée. Les frais sont des dépenses ; intérêts et bonis sont des revenus. L’appariement des deux côtés d’un virement n’est pas automatique.

### CSV simple pour carte de crédit

```csv
date,description,montant
2025-12-01,Vente client,1500.00
2025-12-05,Loyer,-600.00
```

Ou avec deux colonnes positives distinctes :

```csv
date,description,debit,credit
2025-12-01,Vente client,,1500.00
2025-12-05,Loyer,600.00,
```

Séparateurs : virgule, point-virgule ou tabulation. Dates : `AAAA-MM-JJ`, `AAAA/MM/JJ`, `JJ/MM/AAAA` (pas de détection ambiguë MM/JJ). Montants décimaux à deux chiffres maximum. Virgule décimale acceptée avec CSV à point-virgule ou champ entre guillemets.

Pour un compte bancaire, un montant signé positif représente une entrée. Pour une carte, il représente un achat. Les colonnes débit/crédit suivent ces mêmes conventions. Les autres transferts d’un compte bancaire doivent être reclassés manuellement si leur description ne permet pas de les reconnaître.

Le même fichier est bloqué dans le même compte grâce à son empreinte SHA-256. Les transactions similaires entre deux fichiers sont signalées, et leur conservation exige une confirmation. Les répétitions internes à un relevé sont signalées et conservées, car deux achats identiques peuvent être légitimes. Un maximum de 10 000 lignes est accepté par import.

L’historique permet de télécharger l’original et d’annuler un import. L’annulation retire ses transactions ; elle est bloquée si des justificatifs y sont attachés, afin d’éviter leur suppression accidentelle.

## Données et stockage

### Export Excel

Le bouton **Exporter Excel**, dans la barre supérieure, ouvre une fenêtre de
paramètres avant le téléchargement. Au premier export, l’entreprise, le compte et la période sont
préremplis à partir de la vue courante. Les plages de dates du dashboard sont
reprises après leur application. Sur l’accueil, toutes les entreprises, tous les
comptes et toutes les dates sont sélectionnés par défaut.

Après un export réussi, Compta mémorise localement le format, le modèle, l’entreprise,
les comptes et la période. Les choix sont conservés séparément pour l’accueil,
chaque entreprise et chaque compte. Si la période de la vue a changé depuis
l’export, elle est prioritaire. Annuler ou échouer ne modifie pas les choix mémorisés.

La fenêtre permet de choisir une entreprise ou toutes les entreprises, plusieurs
comptes, puis un mois, une année, une plage de dates avec
bornes incluses ou toutes les dates. Changer d’entreprise renouvelle les comptes
proposés et les sélectionne tous. Le fichier contient uniquement les entreprises,
comptes et transactions de la sélection, les imports concernés et les métadonnées
de leurs justificatifs. Les catégories et règles restent globales. Une liaison
de transfert n’est incluse que si ses deux transactions sont exportées.

L’export remplit les dix onglets `D_*` du modèle fourni, avec une ligne par
enregistrement et les colonnes originales. Les présentations, les formules,
le graphique et les styles du modèle sont conservés. Les tableaux de données
et la capacité du journal et de la vue par compte s’adaptent automatiquement
au volume exporté. La synthèse, le détail mensuel et le graphique couvrent toute
la période, même lorsqu’elle traverse plusieurs années. Les présentations
affichent une entreprise à la fois, sélectionnable dans la synthèse, pour
conserver la séparation des devises. Excel recalcule les présentations à l’ouverture. Un lecteur
qui n’exécute pas les formules peut afficher des résultats vides.

Le modèle est embarqué dans `backend/app/templates/compta_export.xlsx` et
inclus dans le paquet Python. Le service n’exige ni Excel installé, ni Node.js,
ni bibliothèque Excel supplémentaire. L’API est `GET /api/export/excel` avec
`company_id`, `account_ids` répétés et une période optionnels : `month`, `year`
ou le couple `start_date` / `end_date` (bornes incluses). Ces paramètres filtrent
les données, pas seulement les présentations. `GET /api/export/options` fournit
les entreprises et comptes disponibles.
Les lectures utilisent un même instantané transactionnel de la base.

Les montants bruts restent en centimes. Les textes importés sont des chaînes
littérales, jamais des formules. Les entiers de plus de 15 chiffres sont conservés
comme texte pour préserver leur précision. Un texte dépassant la limite Excel
de 32 767 caractères ou contenant un caractère XML interdit bloque l’export
avec un message explicite. Le format **Excel seul** fournit un classeur .xlsx sans fichiers justificatifs.
Le Journal standard conserve leur nombre sans lien de téléchargement.
Par défaut, le format **Archive ZIP** contient le classeur
Excel et les justificatifs des transactions sélectionnées, rangés dans
`justificatifs/`. L’onglet `D_supporting_documents` associe chaque nom de fichier
à son chemin relatif et à l’identifiant de transaction ; dans le Journal standard,
le nombre de justificatifs ouvre le premier fichier de la transaction.
Cet export ne remplace pas la sauvegarde de la base et des fichiers décrite
ci-dessous.

Par défaut, tous les chemins sont relatifs au dossier `backend/` :

```text
backend/data/
  accounting.db
  statements/entreprise_<UUID>/compte_<UUID>/<import_UUID>_<releve.csv>
  documents/entreprise_<UUID>/compte_<UUID>/transaction_<UUID>/<document_UUID>_<fichier>
```

Les identifiants stables permettent de renommer une entreprise ou un compte sans déplacer les fichiers. Le nom original du document est conservé en base, avec le nom sécurisé pour le stockage. Chaque document est rattaché par clé étrangère à sa transaction.

Les montants sont conservés en **centimes entiers 64 bits**, sans calcul en virgule flottante. Le montant bancaire signé et les cellules originales sont conservés séparément des champs modifiables. Le dashboard additionne les natures « revenu » et « dépense », et exclut « transfert ». La différence mensuelle ne constitue pas un solde bancaire ni un bilan comptable.

### Sauvegarde

Arrêter l’application avant la copie, puis sauvegarder **tout `backend/data/`**, base et documents ensemble. Si `DATABASE_URL` ou `STORAGE_DIR` sont personnalisés, sauvegarder ces deux emplacements. Restaurer ensemble la base et les fichiers de la même sauvegarde.

## Architecture et PostgreSQL

```text
frontend/src/routes/     Pages et navigation TanStack Start
frontend/src/api.ts      Client HTTP et types de l’interface
backend/app/main.py      API, validation des parcours et orchestration
backend/app/csv_import.py Parsing et classification proposés
backend/app/repository.py Accès aux données SQLAlchemy
backend/app/models.py    Modèle relationnel portable
backend/app/database.py  Fabrique de moteur et sessions
backend/app/storage.py   Interface de stockage et implémentation locale
backend/alembic/         Migrations versionnées
```

Copier `backend/.env.example` en `backend/.env` pour modifier la configuration. Pour une nouvelle base PostgreSQL :

```bash
cd backend
.venv/bin/pip install -e '.[postgres]'
# Définir DATABASE_URL dans .env :
# postgresql+psycopg://user:password@localhost:5432/accounting
.venv/bin/alembic upgrade head
```

Le changement de moteur utilise le même repository et le même modèle ; seul le pilote et l’URL changent. **Les données SQLite existantes ne sont pas transférées automatiquement** : leur migration nécessitera une opération distincte. Le passage réel à PostgreSQL n’a pas été testé contre un serveur PostgreSQL dans ce MVP.

## Vérifications

```bash
cd backend
.venv/bin/pytest -q
.venv/bin/ruff check app tests alembic
.venv/bin/alembic check
cd ../frontend
npm run typecheck
npm run build
npm run format:check
```

Test navigateur, avec l’application démarrée sur une **base de test vide** (le test crée une entreprise, un compte et des transactions fictives) :

```bash
cd frontend
npm run test:e2e
```

Il utilise Chrome installé localement. Pour Chromium Playwright : `npx playwright install chromium`, puis `PLAYWRIGHT_CHANNEL=chromium npm run test:e2e`. Ce test vérifie la création d’entreprise/compte, l’aperçu et l’import, la catégorisation et les justificatifs multiples persistants.

Les dépendances sont verrouillées par `frontend/package-lock.json` et `backend/requirements.lock` (environnement Python validé : 3.14).

## Limites du MVP

Usage local sans authentification : démarrage sur l’interface loopback uniquement. Pas de connexion bancaire, OCR, paie, gestion détaillée des taxes, rapprochement, appariement automatique des transferts, saisie manuelle de transactions ou comptabilité en partie double. Les revenus et dépenses proviennent des imports. Les soldes initiaux et réels ne sont pas calculés. Les classifications automatiques restent des propositions à vérifier.

## Transferts associés

Les natures disponibles sont revenu, dépense et transfert. Dans la fiche d’un transfert, la section « Association du transfert » propose les opérations de même montant, de sens opposé, déjà classées comme transferts et présentes dans un autre compte actif de la même entreprise. La suggestion privilégie les dates proches, sans association automatique. Un paiement sortant du compte bancaire peut ainsi être lié au paiement entrant sur la carte de crédit, même si les deux montants bancaires bruts sont négatifs : le sens est interprété selon le type de compte.

L’association conserve les deux transactions et leurs documents. Chaque transaction ne peut appartenir qu’à une liaison. Elle reste exclue des revenus et dépenses. La liaison est consultable et peut être retirée depuis l’une ou l’autre transaction. Dissocier les transactions ne les supprime pas. Il faut dissocier un transfert avant de changer sa nature ou d’annuler son import. Les transferts entre entreprises et les montants différents (frais, change, paiements fractionnés) ne sont pas associés dans ce MVP.

## Graphiques du tableau de bord

Deux graphiques sont intégrés avec **TanStack Charts** (`@tanstack/charts`) : évolution des revenus/dépenses et répartition des dépenses par catégorie. Ils suivent les mêmes filtres et montants que les totaux du dashboard, sans les transferts. L’évolution est quotidienne pour un mois ou une plage de 62 jours maximum, et mensuelle autrement. Les périodes intermédiaires sans mouvement importé sont affichées à zéro ; cela ne prouve pas que tous les relevés bancaires sont importés.

Les dépenses sans catégorie sont regroupées sous « Sans catégorie ». Au-delà de sept catégories, le graphique regroupe les suivantes dans « Autres catégories », tandis que le tableau accessible conserve le détail complet. Les infobulles et tableaux affichent les montants dans la devise de l’entreprise. Aucune donnée n’est envoyée à un service de graphiques externe.


## Identifiants et navigation

Les formulaires demandent un identifiant : `345243-EOP` pour un compte bancaire, `1234` pour une carte. Plusieurs cartes supplémentaires du même compte peuvent être saisies comme `1234, 5678`. Les sous-comptes sont normalisés en majuscules. Un identifiant ne peut être partagé par deux comptes de même type dans la même entreprise. Les anciennes fiches sans identifiant ou avec un ancien libellé libre doivent être corrigées avant l’affectation automatique ; aucun identifiant n’est inventé.

La barre latérale déplie les comptes de l’entreprise active. Elle reconnaît l’entreprise depuis son dashboard, un compte, une transaction ou un écran d’import, et met en évidence le compte en cours.

## Catégories et règles globales

La page **Catégories et règles** permet de créer et renommer les catégories, communes à toutes les entreprises. « Sans catégorie » est la valeur par défaut, sans définition à créer. Les anciennes catégories textuelles sont reprises par migration. Un renommage se répercute sur toutes les transactions correspondantes ; la suppression est limitée aux catégories sans transaction ni règle.

Une règle peut filtrer les dépenses par description, par montant ou par les deux. Si les deux conditions sont renseignées, elles doivent être vraies ensemble. Par exemple, une règle « contient FIZZ » avec un montant ≤ 45,99 accepte une dépense FIZZ de 45,99 et ignore celle de 46,00. Les comparaisons disponibles sont =, <, >, ≤ et ≥. Le montant est saisi sans signe, avec une virgule ou un point, dans la devise du compte.

La description bancaire est comparée sans distinction de casse.

- `contains` : contient le texte donné.
- `startsWith` : commence par le texte donné.
- `endsWith` : se termine par le texte donné.
- `Like` : `%` remplace plusieurs caractères et `_` un caractère. `\%` et `\_` recherchent ces caractères littéralement ; les autres caractères ne sont pas des expressions régulières.

La priorité la plus petite passe en premier ; à égalité, la plus ancienne règle est utilisée. Seule la première règle active correspondante propose une catégorie. Le testeur accepte une description et un montant. Sans montant, il ignore les règles qui en exigent un. Les règles affectent les propositions des prochains imports, sans modifier rétroactivement les transactions.

Ordre de choix à l’import : correction explicite par ligne (y compris « Sans catégorie »), règle correspondante, catégorie de secours choisie pour l’import, puis « Sans catégorie ». La catégorie de secours est initialement « Sans catégorie ». Les revenus et transferts ne sont pas auto-catégorisés par ces règles de dépenses. Les catégories visibles au moment de confirmer sont transmises explicitement au serveur.

Si des dépenses sélectionnées restent sans catégorie, le bouton d’import ouvre une confirmation ; annuler n’enregistre rien. Le serveur refuse également l’enregistrement sans confirmation explicite (`allow_uncategorized=true`).

L’import multi-comptes valide les affectations côté serveur et enregistre l’ensemble du lot dans une seule transaction de base de données. Une erreur annule tous les comptes sélectionnés et retire les copies de relevés créées par cette tentative.

Un seul menu « Importer un relevé » est proposé depuis l’entreprise et les comptes. « Relevé de compte bancaire » utilise les identifiants compte-souscompte et permet plusieurs destinations bancaires. « Carte de crédit — import simple » demande un seul compte de crédit, et accepte le format carte fourni ou un CSV simple. Les anciens liens d’import de compte redirigent vers ce menu commun. Les destinations sont filtrées par type ; le backend vérifie aussi le type déclaré, le type du compte et le format bancaire reconnu avant toute écriture.
