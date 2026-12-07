/* Veille de séance : relève toutes les 20 secondes le marqueur « amendement en cours » du Sénat et les sorts publiés,
   et tient un journal horodaté par texte (branche « donnees », dossier journal/). Ce journal permet à la page de connaître
   le rythme réel de la séance même si personne ne l'avait ouverte, et nourrit le calibrage des heures de passage.
   Usage : node scripts/veille.js <dossier de la branche donnees> [durée en minutes, défaut 55] */
"use strict";
var U = require("./commun");
var racine = process.argv[2] || "donnees", duree = (+process.argv[3] || 55) * 60000, debut = Date.now();
var PAS = 20000, PUBLICATION = 120000;

async function main() {
  var jour = U.jourSeance(), h = U.heureParis();
  if (h >= 3 && h < 8) { console.log("Hors des heures de séance."); return; }
  var textes = await U.textesDuJour(jour);
  if (!textes.length) { console.log("Pas de séance publique le " + jour + "."); return; }
  console.log("Textes du jour :", textes.map(function (t) { return t.session + "/" + t.numero + " " + t.titre; }).join(" | "));
  var etats = {}, dernierePub = 0, rafraichiTextes = Date.now();
  while (Date.now() - debut < duree) {
    var t0 = Date.now();
    if (t0 - rafraichiTextes > 15 * 60000) { var nv = await U.textesDuJour(U.jourSeance()); if (nv.length) textes = nv; rafraichiTextes = t0; }
    for (var i = 0; i < textes.length; i++) {
      try { await relever(textes[i], etats); } catch (e) { console.error(textes[i].numero, e.message); }
    }
    if (Date.now() - dernierePub > PUBLICATION) { if (U.publier(racine, "Journal de séance " + new Date().toISOString().slice(0, 16))) console.log("publié", new Date().toISOString()); dernierePub = Date.now(); }
    await U.attendre(Math.max(1000, PAS - (Date.now() - t0)));
  }
  U.publier(racine, "Journal de séance " + new Date().toISOString().slice(0, 16));
}

async function relever(t, etats) {
  var cle = t.session + "-" + t.numero + (t.ld === "liste_discussion" ? "" : "-" + t.ld.replace("liste_discussion_", ""));
  var fichier = "journal/" + cle + ".json";
  var e = etats[cle];
  if (!e) {
    e = etats[cle] = { journal: U.lireJson(racine, fichier, { texte: t.session + "/" + t.numero, ld: t.ld, titre: t.titre, evenements: [] }), sorts: null, courant: undefined, idtxt: null, luJson: 0 };
    // reprendre l'état connu à la fin du journal
    var ev = e.journal.evenements;
    for (var k = ev.length - 1; k >= 0; k--) if (ev[k].type === "courant") { e.courant = ev[k].num; break; }
  }
  var base = U.SENAT + "/enseance/" + t.session + "/" + t.numero + "/";
  var now = Date.now();
  // Sorts : toutes les 40 secondes (le fichier est mis en cache 2 minutes par le Sénat, inutile d'insister)
  if (now - e.luJson > 40000 || !e.idtxt) {
    var brut = await U.lire(base + t.ld + ".json");
    e.luJson = now;
    if (brut) {
      var j; try { j = JSON.parse(brut); } catch (x) { j = null; }
      if (j) {
        e.idtxt = (j.info_generales || {}).idtxt || e.idtxt;
        var sorts = {};
        (j.Subdivisions || []).forEach(function (sd) { (sd.Amendements || []).forEach(function (a) { if (a.sort) sorts[a.num] = a.sort; }); });
        if (e.sorts) {
          var nouveaux = Object.keys(sorts).filter(function (n) { return e.sorts[n] !== sorts[n]; });
          if (nouveaux.length) { e.journal.evenements.push({ t: now, type: "sort", nums: nouveaux, sorts: nouveaux.map(function (n) { return sorts[n]; }) }); ecrire(fichier, e.journal); }
        } else if (!e.journal.evenements.length) {
          e.journal.evenements.push({ t: now, type: "etat", examines: Object.keys(sorts).length }); ecrire(fichier, e.journal);
        }
        e.sorts = sorts;
      }
    }
  }
  // Marqueur « amendement en cours » publié par la direction de la séance
  if (e.idtxt) {
    var m = await U.lire(base + "modifs/amd_courant_" + e.idtxt + ".txt", { essais: 1, delai: 15000 });
    var num = m ? m.replace(/\s+/g, " ").trim() : null;
    if (num && !/^[0-9A-Za-z .-]{1,30}$/.test(num)) num = null;
    if (num && num !== e.courant) {
      e.journal.evenements.push({ t: now, type: "courant", num: num });
      e.courant = num; ecrire(fichier, e.journal);
      console.log(cle, "en cours :", num);
    }
  }
}
function ecrire(f, j) { j.maj = Date.now(); U.ecrireJson(racine, f, j); }

main().catch(function (e) { console.error(e); process.exit(1); });
