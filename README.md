# Amendements consolidés « En Séance »

Outil de suivi de la séance publique du Sénat, dans la lignée du *Dérouleur « En Séance » by Vince* :

1. **Heures de passage** de chaque amendement, recalées en direct sur le rythme réel de la séance.
2. **Amendement consolidé** : chaque amendement est inséré, de façon lisible (ajouts en vert, suppressions barrées en rouge), dans l'article du texte en discussion **et** dans l'article de code qu'il modifie, comme s'il était adopté.
3. **Contrôle de rédaction** : l'outil signale les amendements qui ne s'insèrent pas tels qu'ils sont rédigés (mots introuvables à l'alinéa visé, mauvais numéro d'alinéa, mots présents plusieurs fois, nombre d'alinéas annoncé différent du nombre rédigé, « rétablir » un alinéa qui n'est pas supprimé…).

Page : `https://vincentlouault.github.io/Vince-2.0-horaires-de-passage-des-amendements/` (une fois GitHub Pages activé). Un texte précis : `?texte=2026-2027/89` ; un amendement : `#a42`.

## Sources

| Donnée | Source | Lue par |
|---|---|---|
| Ordre de discussion, sorts, discussions communes, identiques | `senat.fr/enseance/<session>/<n°>/liste_discussion.json` | la page, toutes les 20 s |
| Amendement en cours (marqueur de la direction de la séance) | `senat.fr/enseance/…/modifs/amd_courant_<id>.txt` | la page (20 s) et l'Action « Veille » |
| Texte en discussion, alinéas numérotés | `senat.fr/enseance/textes/<session>/<n°>.html` | la page |
| Dispositif des amendements | jeu complet CSV ou page de chaque amendement | la page |
| Début horodaté de chaque article | sommaire des vidéos `videos.senat.fr` | la page et le calibrage |
| Plages de séance | ordre du jour du Sénat | la page |
| Articles de code et de loi en vigueur | base LEGI de la DILA (open data, sans clé) | l'Action « Articles de code en vigueur (base LEGI) » |

## Heures de passage

Le temps d'examen est modélisé élément par élément : **durée = article + orateurs inscrits + amendements présentés + votes** (un vote par discussion commune ou série d'identiques). Les durées unitaires sont calibrées chaque nuit sur toutes les séances de la session (`scripts/cadence.py`, sommaire horodaté des vidéos + dérouleurs). Calibrage de départ (oct.–déc. 2026) : 1,65 min par amendement, 0,39 min par vote, 4,6 min par orateur inscrit, 0,95 min par article.

En séance, chaque changement du marqueur « amendement en cours », chaque sort publié et chaque chapitre vidéo donnent un point (heure réelle, position). Le rythme propre à la séance est estimé à partir de ces points (les plus récents comptent davantage) et combiné au rythme de référence : après une vingtaine de minutes de séance, la prévision repose à moitié sur le rythme observé. La fourchette affichée (≈ 80 %) se resserre à mesure que la séance avance.

Rejeu des séances d'octobre-novembre 2026 (`tests/backtest.js`) — écart absolu moyen entre l'heure prédite et l'heure réelle de début d'article :

| Horizon | Modèle recalé en direct | Rythme fixe de 22,5 amdts/h |
|---|---|---|
| 0–30 min | 8,3 min | 9,7 min |
| 30–60 min | 10,9 min | 15,9 min |
| 1–2 h | 25,8 min | 38,1 min |

## Consolidation

`moteur/consolidation.js` lit le dispositif paragraphe par paragraphe (« Alinéa 5 », « Remplacer les mots : … par les mots : … », « Après l'alinéa 9 / Insérer deux alinéas ainsi rédigés », « Rétablir le 2° dans la rédaction suivante », « Supprimer la seconde phrase », sous-amendements « Amendement n° 17, alinéa 3 »…) et l'applique aux alinéas numérotés (pastilles) du texte en discussion. Sur 1 970 amendements réels de la session (8 textes, dont le PLFSS), 89 % s'insèrent sans remarque.

`moteur/codes.js` lit ensuite l'article de loi (« I. – Le code civil est ainsi modifié : 1° L'article 375 est ainsi modifié : a) À la première phrase du dernier alinéa… ») et l'applique au texte en vigueur de l'article de code (Légifrance) : l'onglet « Dans le code » montre l'effet propre de l'amendement sur le code, ou l'écart avec le droit en vigueur.

## Mise en place

1. **GitHub Pages** : Settings → Pages → *Deploy from a branch* → `main` / `(root)`.
2. **Codes en vigueur** : rien à configurer. La tâche « Articles de code en vigueur (base LEGI) » lit la base LEGI publiée en open data par la DILA (archive complète la première fois, puis mises à jour quotidiennes, gardées en cache).
3. **Actions** (onglet Actions, autoriser les workflows) :
   - *Veille de séance* : journal horodaté du marqueur et des sorts (toutes les 20 s pendant les séances) ;
   - *Articles de code en vigueur (base LEGI)* : toutes les 2 h, textes du jour et de la semaine ; lancement manuel possible pour un texte (`2026-2027/89`) avec option *diagnostic* ;
   - *Calibrage de la cadence* : chaque nuit.
   Les données sont publiées sur la branche `donnees`.

## Tests

```
node tests/unitaires.js           # formes de rédaction courantes
node tests/code_synthetique.js    # loi → article de code
node tests/corpus.js <dossier>    # vrais textes (t<n>.html, jc<n>.json)
node tests/backtest.js <dossier>  # rejeu des séances (evenements.json, ld<n>.json)
```

Les heures sont des estimations et l'insertion automatique ne remplace pas la lecture du texte officiel.
