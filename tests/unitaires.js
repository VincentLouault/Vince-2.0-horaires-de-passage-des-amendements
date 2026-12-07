/* Tests du moteur d'heures de passage. */
"use strict";
var assert = require("assert"), H = require("../moteur/horaires");
var json = { Subdivisions: [{ libelle_subdivision: "Article 1er", id_subdivision: "1", Amendements: [
  { num: "1", subpos: "0", isDiscussionCommune: "true", idDiscussionCommune: "9", sort: "Rejeté" },
  { num: "2", subpos: "0", isDiscussionCommune: "true", idDiscussionCommune: "9", sort: "" },
  { num: "3", subpos: "20", sort: "" }] },
  { libelle_subdivision: "Article 2", id_subdivision: "2", Amendements: [{ num: "4", subpos: "0", sort: "" }, { num: "5", subpos: "0", sort: "" }] }] };
var d = H.deroule(json, { "2": 2 });
assert.strictEqual(d.amendements.length, 5);
assert.strictEqual(d.subdivisions.length, 3); // article 1, additionnel après l'article 1, article 2
var t0 = Date.UTC(2026, 11, 7, 14);
var e = H.estimer(d, [], { maintenant: t0, plages: [] });
assert.ok(e.amendements[0].passe);
assert.ok(e.amendements[1].t <= e.amendements[2].t && e.amendements[2].t < e.amendements[3].t && e.amendements[3].t < e.amendements[4].t);
assert.ok(e.amendements[3].bas <= e.amendements[3].t && e.amendements[3].t <= e.amendements[4].haut);
console.log("ok  ordre et fourchettes");
// Séance deux fois plus lente qu'attendu : le rythme se recale
var C = H.couts(d, H.DEFAUT), obs = [];
for (var i = 0; i < 12; i++) obs.push({ t: t0 - (12 - i) * 2 * 60000 * 3, sub: null, k: 1, quoi: "debut" });
var lent = H.estimer(d, [{ t: t0 - 60 * 60000, k: 1, quoi: "debut" }, { t: t0, k: 3, quoi: "debut" }], { maintenant: t0, plages: [] });
assert.ok(lent.k > 1.2, "rythme recalé : " + lent.k);
console.log("ok  recalage sur une séance plus lente (k = " + lent.k.toFixed(2) + ")");
// Plages : l'interruption du dîner est sautée
var pl = [{ a: t0, b: t0 + 60 * 60000 }, { a: t0 + 120 * 60000, b: t0 + 240 * 60000 }];
assert.strictEqual(H.avancer(t0, 90, pl), t0 + 150 * 60000);
console.log("ok  plages de séance");
assert.strictEqual(H.cleSubdivision("Article additionnel après l’article 6 bis A (appelé en priorité)"), "add:6 bis a");
assert.strictEqual(H.cleSubdivision("Article 1er (Supprimé)"), "art:1");
console.log("ok  libellés d'articles");
