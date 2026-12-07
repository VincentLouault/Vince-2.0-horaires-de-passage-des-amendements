# Heures de passage « En Séance » by Vince 2.0

Heure de passage estimée de chaque amendement en séance publique au Sénat, recalée en direct sur le rythme réel de la séance. Même présentation que le *Dérouleur « En Séance » by Vince*.

Page : https://vincentlouault.github.io/Vince-2.0-horaires-de-passage-des-amendements/
Un texte précis : `?texte=2026-2027/89` (partie d'une loi de finances : `&partie=107206`).

## Ce que montre la page

- **Texte en cours** : la page se place d'elle-même sur le texte en cours d'examen, comme le Dérouleur (le sommaire du direct vidéo a le dernier mot ; pour une loi de finances, la mission qu'il nomme, sinon la mission entamée).
- **Calendrier des séances** de la session (octobre → juin), comme dans le Dérouleur : un clic sur un jour liste ses textes et leurs amendements restants ; un clic sur un texte affiche ses heures de passage ; « ↩ Revenir au direct » reprend le suivi automatique.
- **Actualisation toutes les 30 secondes**, comme le Dérouleur : dérouleur et marqueur « En séance » du Sénat, sommaire du direct vidéo, journal de séance, puis recalage de toutes les heures.
- **Indicateurs** : amendement en discussion, rythme prévu (amendements par heure), fin estimée de l'examen, avancement.
- **Heures de passage estimées par article** : début estimé de chaque article à venir, avec sa fourchette, précédé de la discussion générale quand elle n'est pas finie.
- **Temps de parole** : les orateurs inscrits à la discussion générale et leur temps de parole (dérouleur du Sénat) décalent l'heure du premier amendement ; ceux qui sont déjà passés à la tribune (sommaire du direct) sont retirés au fil de la séance. Les orateurs inscrits sur chaque article sont comptés dans sa durée.
- **★ Mes sénateurs** : comme dans le Dérouleur, sénateurs ou groupes favoris (partagés avec le Dérouleur sur le même appareil), amendements surlignés, filtre « Seulement leurs amendements », alertes (son, notification) à 10 puis 3 amendements du passage avec l'heure estimée, envoi des favoris vers un autre appareil par lien.
- **Le Dérouleur** : chaque amendement avec son heure de passage estimée et sa fourchette (≈ 80 %), sur le modèle du Dérouleur (déjà examinés · en cours · à venir).

## Calcul

Le temps d'examen est modélisé élément par élément : **durée = article + orateurs inscrits + amendements présentés + votes** (un vote par discussion commune ou série d'identiques). Les durées unitaires sont recalculées chaque nuit sur toutes les séances de la session (`scripts/cadence.py` : sommaire horodaté des vidéos du Sénat + dérouleurs). Calibrage oct.–déc. 2026 : 1,65 min par amendement, 0,39 min par vote, 4,6 min par orateur inscrit, 0,95 min par article.

En séance, chaque changement du marqueur « amendement en cours » du Sénat, chaque sort publié et chaque chapitre vidéo donne un point (heure réelle, position). Le rythme de la séance est estimé sur ces points (les plus récents comptent davantage) et combiné au rythme de référence ; la prévision bascule vers le rythme observé dès les premières dizaines de minutes. Les heures sautent les interruptions prévues par l'ordre du jour (plages de séance).

Rejeu des séances d'octobre-novembre 2026 (`tests/backtest.js`) — écart absolu moyen entre l'heure prédite et l'heure réelle de début d'article :

| Horizon | Modèle recalé en direct | Rythme fixe de 22,5 amdts/h |
|---|---|---|
| 0–30 min | 8,3 min | 9,7 min |
| 30–60 min | 10,9 min | 15,9 min |
| 1–2 h | 25,8 min | 38,1 min |

## Tâches automatiques (onglet Actions)

- **Veille de séance** : relève toutes les 20 s le marqueur et les sorts pendant les séances, et publie un journal horodaté sur la branche `donnees`. La page s'en sert pour connaître le rythme même quand personne ne l'avait ouverte.
- **Calibrage de la cadence** : chaque nuit, publie `cadence.json` sur la branche `donnees`.
- **Tests du moteur** : à chaque modification du moteur.

## Fichiers

- `index.html`, `app.js` : la page ; `derouleur.css` : feuille de style du Dérouleur reprise telle quelle ; `horaires.css` : compléments.
- `moteur/horaires.js` : modèle de durée, recalage en direct, plages de séance ; `moteur/texte.js` : outils de texte.
- `scripts/` : veille de séance, calibrage. `tests/` : tests et rejeu des séances.
- `img/` : logo Vince et icône de l'application (V.2).
