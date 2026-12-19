# Carnet d'anglais — consignes pour Claude

App web (HTML, CSS, JavaScript sans compilation) pour apprendre le vocabulaire de mes cours d'anglais
et gagner en aisance à l'oral. Publiée par GitHub Pages depuis la branche `main` :
https://jbgernet.github.io/anglais/

Je suis francophone, niveau B1-B2. L'interface est en français, le contenu à apprendre en anglais.

## Structure

- `index.html`, `css/app.css`, `js/*.js` : l'app (modules ES, aucune dépendance).
  - `js/data.js` charge le contenu ; `js/store.js` la progression ; `js/sync.js` la synchro par Gist.
  - `js/exercises.js` les exercices ; `js/speak.js` la partie « Parler » (`js/dialogue.js` les dialogues) ; `js/views.js` accueil, vocabulaire, réglages.
- `data/lessons/index.json` : liste ordonnée des fichiers de séance.
- `data/lessons/NN-titre.json` : une séance de cours (la source des expressions ; l'app les présente par chapitres).
- `data/chapters.json` : les chapitres, du plus courant et facile au plus rare. Chaque `id` du vocabulaire est dans exactement un chapitre, dans l'ordre d'apprentissage. `reset` : date (ms) de la dernière remise à zéro des statuts.
- `data/fluency.json` : mots de liaison, astuces, pièges, sujets d'oral avec réponses modèles.
- `data/legacy-ids.json` : correspondance avec les identifiants de l'ancien carnet (e001…). Ne pas modifier.
- `tools/check_data.py` : vérification du contenu, à lancer avant chaque commit.
- `audio/` : enregistrements mp3 de chaque phrase prononcée, faits par `tools/make_audio.py` avec une voix
  Google Cloud Text-to-Speech (en-US Chirp 3 HD : Aoede, féminine, pour tout ; Charon, masculine, pour Mike dans les dialogues).
  Nom = empreinte FNV-1a du texte, précédé de « [B] » pour la voix masculine (même calcul dans `js/speech.js`).
  `audio/index.json` liste ceux qui existent ; sans enregistrement, l'app utilise la voix de l'appareil.
- `sw.js` : fonctionnement hors connexion. Incrémenter `CACHE` (anglais-v2, v3…) quand on change le code.

## Ajouter une séance de cours (cas le plus fréquent)

Je fournis la fiche du cours (PDF ou texte). Pour l'ajouter :

1. Créer `data/lessons/NN-titre-court.json` (NN = numéro sur deux chiffres, ou `03bis` pour une séance intermédiaire) :
   ```json
   {
     "num": 5,
     "label": "4",
     "title": "Titre du support",
     "subtitle": "Sous-titre ou question centrale",
     "entries": [
       {
         "id": "ward-off",
         "t": "ward off",
         "d": "to stop something unpleasant from getting closer or affecting you",
         "x": ["Modern medicine can [[ward off]] death in many situations."],
         "s": "Nom de la partie du support"
       }
     ],
     "speaking": [
       { "q": "Question d'oral du support ?", "uses": ["ward-off"] }
     ]
   }
   ```
   - `num` : entier unique et croissant (ordre d'affichage). `label` : ce qui s'affiche (« 4 », « 3bis »).
   - `t` : l'expression telle qu'on l'apprend (avec « sb », « sth », « someone » si besoin).
   - `d` : définition en anglais, simple, sans majuscule initiale ni point final.
   - `x` : phrases d'exemple tirées du support ; entourer de `[[…]]` exactement la forme employée dans la phrase
     (conjuguée si besoin : `[[held]] everyone back`). Une seule paire de crochets par phrase.
     Si le support ne donne pas de phrase, en écrire une naturelle, niveau B2.
   - `s` : la partie du support où apparaît l'expression.
   - `id` : l'expression en minuscules, sans accents ni ponctuation, mots séparés par des tirets.
     Si l'expression existe déjà dans une autre séance, réutiliser le MÊME `id` : l'app fusionne les fiches.
   - `speaking` : les questions d'oral du support, avec les `id` des expressions qu'elles font employer.
   - `dialogue` : un court dialogue (8 à 10 répliques, anglais oral naturel, B2) entre Sarah (`a`, voix féminine)
     et Mike (`b`, voix masculine), qui réemploie 10 à 15 expressions de la séance :
     `{"title", "subtitle", "a": "Sarah", "b": "Mike", "lines": [{"who": "a", "text": "… [[expression]] …"}], "uses": ["id", …]}`.
     Dans `text`, entourer chaque expression de `[[…]]` (plusieurs paires permises) ; `uses` liste leurs `id`.
2. Ajouter le nom du fichier à la fin de `data/lessons/index.json`.
3. Ranger chaque NOUVELLE expression dans `data/chapters.json` : choisir le chapitre qui lui convient et la place selon sa facilité et sa fréquence à l'oral (les plus faciles et courantes d'abord). Ne pas toucher `reset`.
4. Lancer `python3 tools/make_audio.py` : enregistre avec la voix Google les phrases nouvelles
   (et supprime celles qui ne servent plus). Clé : variable `GOOGLE_TTS_API_KEY` de l'environnement.
5. Lancer `python3 tools/check_data.py` et corriger jusqu'à « tout est cohérent ».
6. Commit et push sur `main` : GitHub Pages publie en une à deux minutes.

Règle d'or : ne jamais renommer ni supprimer l'`id` d'une expression existante. La progression est rangée par `id`.

Remise à zéro : pour effacer tous les statuts (nouveau / à revoir / en cours / retenu) sur tous les appareils après une réorganisation, mettre à jour `reset` dans `data/chapters.json` (date en millisecondes) ; les notes d'utilité sont conservées.

## Contenu « Parler » (`data/fluency.json`)

- `groups` : familles de mots de liaison (`id`, `title`, `why`, `items`). Les items suivent le format
  des expressions (`id`, `t`, `d` en français, `x` avec `[[…]]`). Dans l'app, leur identifiant devient `lk-<id>`.
- `tips` : astuces (`title`, `body`, `before`, `after`).
- `pitfalls` : erreurs fréquentes (`wrong`, `right`, `why`, et `detect` : expression régulière, insensible à la casse,
  qui repère l'erreur dans une réponse orale ; elle doit repérer `wrong` et jamais `right`).
- `kinds` : types de questions, avec une méthode et les familles de mots de liaison à proposer.
- `prompts` : sujets d'oral avec une réponse modèle (environ 80 à 100 mots, anglais oral naturel, B2).

## Principes

- Pas de dépendance, pas d'étape de compilation : les fichiers du dépôt sont servis tels quels.
- La voix enregistrée reste gratuite : seuls les textes nouveaux sont envoyés à Google (quota gratuit d'un
  million de caractères par mois pour les voix Chirp 3 HD ; tout le contenu actuel en fait environ 60 000).
- La correction par IA reste gratuite : l'app ouvre `https://claude.ai/new?q=…` avec la consigne
  (abonnement Pro), jamais l'API payante.
- Progression : `localStorage` + Gist privé (jeton saisi dans Réglages, jamais dans le dépôt, qui est public).
- Tester sur téléphone (≈ 400 px de large) et en mode sombre.
