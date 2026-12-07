/* Tests du moteur de consolidation (niveau 1) sur des formes de rédaction courantes au Sénat. */
"use strict";
var assert = require("assert"), C = require("../moteur/consolidation"), T = require("../moteur/texte"), H = require("../moteur/horaires");
var article = { alineas: [
  { n: 1, texte: "I. – Le code civil est ainsi modifié :" },
  { n: 2, texte: "1° L’article 375 est ainsi modifié :" },
  { n: 3, texte: "a) À la première phrase du dernier alinéa, le mot : « deux » est remplacé par le mot : « trois » ;" },
  { n: 4, texte: "« Le juge statue dans un délai de trois mois. Il peut renouveler la mesure une fois. » ;" },
  { n: 5, texte: "2° (Supprimé)" },
  { n: 6, texte: "II. – Le présent article entre en vigueur le 1er janvier 2027." }
] };
function essai(nom, paras, attendu) {
  var r = C.consolider(article, paras), out = C.texteResultant(r);
  try { attendu(out, r); console.log("ok  " + nom); }
  catch (e) { console.log("ÉCHEC " + nom + "\n" + out.join("\n") + "\n" + JSON.stringify(r.diag, null, 1)); process.exitCode = 1; }
}
essai("remplacer (paragraphes séparés)", ["Alinéa 6", "Remplacer l’année :", "2027", "par l’année :", "2028"], function (o, r) { assert.ok(/janvier 2028\./.test(o[5])); assert.strictEqual(r.niveau, "ok"); });
essai("remplacer (en ligne)", ["Alinéa 6", "Remplacer les mots : « 1er janvier 2027 » par les mots : « 1er juillet 2027 »"], function (o) { assert.ok(/1er juillet 2027/.test(o[5])); });
essai("mots introuvables", ["Alinéa 6", "Remplacer le mot :", "décembre", "par le mot :", "juin"], function (o, r) { assert.strictEqual(r.niveau, "erreur"); });
essai("mauvais alinéa détecté", ["Alinéa 3", "Remplacer les mots :", "délai de trois mois", "par les mots :", "délai de deux mois"], function (o, r) { assert.ok(/deux mois/.test(o[3])); assert.strictEqual(r.niveau, "alerte"); });
essai("supprimer des alinéas", ["Alinéas 4 et 5", "Supprimer ces alinéas."], function (o) { assert.strictEqual(o.length, 4); });
essai("insérer après", ["Après l’alinéa 4", "Insérer deux alinéas ainsi rédigés :", "« Premier ajout ;", "« Second ajout. »"], function (o, r) { assert.strictEqual(o[4], "« Premier ajout ;"); assert.strictEqual(r.niveau, "ok"); });
essai("nombre d'alinéas annoncé ≠ rédigé", ["Après l’alinéa 4", "Insérer un alinéa ainsi rédigé :", "« Premier ajout ;", "« Second ajout. »"], function (o, r) { assert.strictEqual(r.niveau, "alerte"); });
essai("compléter par des mots", ["Alinéa 6", "Compléter cet alinéa par les mots :", ", sauf pour Mayotte"], function (o) { assert.strictEqual(o[5], "II. – Le présent article entre en vigueur le 1er janvier 2027, sauf pour Mayotte."); });
essai("seconde phrase", ["Alinéa 4, seconde phrase", "Supprimer cette phrase."], function (o) { assert.strictEqual(o[3], "« Le juge statue dans un délai de trois mois. » ;"); });
essai("après le mot … insérer", ["Alinéa 4, première phrase", "Après le mot :", "délai", "insérer les mots :", "maximal"], function (o) { assert.ok(/délai maximal de trois/.test(o[3])); });
essai("rétablir", ["Alinéa 5", "Rétablir le 2° dans la rédaction suivante :", "2° L’article 375-1 est abrogé ;"], function (o, r) { assert.strictEqual(o[4], "2° L’article 375-1 est abrogé ;"); assert.strictEqual(r.niveau, "ok"); });
essai("supprimer l'article", ["Supprimer cet article."], function (o, r) { assert.strictEqual(o.length, 0); assert.ok(r.articleSupprime); });
essai("alinéa inexistant", ["Alinéa 9", "Supprimer cet alinéa."], function (o, r) { assert.strictEqual(r.niveau, "erreur"); });
essai("motion", ["En application de l’article 44, alinéa 3, du Règlement, le Sénat décide qu’il n’y a pas lieu de poursuivre la délibération."], function (o, r) { assert.strictEqual(r.niveau, "motion"); });
// diff
var d = T.diff("le délai de deux mois", "le délai de trois mois");
assert.deepStrictEqual(d.filter(function (x) { return x.t !== "="; }).map(function (x) { return x.t + x.s; }), ["-deux", "+trois"]);
// horaires : coûts croissants et heures dans l'ordre
var dj = H.deroule({ Subdivisions: [{ libelle_subdivision: "Article 1er", id_subdivision: "1", Amendements: [
  { num: "1", subpos: "0", isDiscussionCommune: "true", idDiscussionCommune: "9", sort: "" }, { num: "2", subpos: "0", isDiscussionCommune: "true", idDiscussionCommune: "9", sort: "" },
  { num: "3", subpos: "20", sort: "" }] }] });
var e = H.estimer(dj, [], { maintenant: Date.UTC(2026, 11, 7, 14), plages: [] });
assert.ok(e.amendements[0].t <= e.amendements[1].t && e.amendements[1].t < e.amendements[2].t);
console.log("ok  horaires");
