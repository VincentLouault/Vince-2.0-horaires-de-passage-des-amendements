/* Articles de code (et de loi) visés par les textes en séance et par leurs amendements.
   Lit le texte en discussion et le jeu complet des amendements de chaque texte du jour et des 7 jours suivants
   (ou des textes passés en argument), et écrit refs/<session>-<numéro>.json : la liste des articles à aller
   chercher dans la base LEGI (scripts/legi.py).
   Usage : node scripts/references.js <dossier de la branche donnees> [session/numéro …] */
"use strict";
var U = require("./commun"), T = require("../moteur/texte"), C = require("../moteur/consolidation"), K = require("../moteur/codes");
var racine = process.argv[2] || "donnees";
var demandes = process.argv.slice(3).filter(function (a) { return /^\d{4}-\d{4}\/\d+$/.test(a); });

function cleRef(r) { return (r.code || ("loi " + r.loi.num)) + "|" + r.article; }

async function referencesTexte(session, numero) {
  var page = await U.lire(U.SENAT + "/enseance/textes/" + session + "/" + numero + ".html");
  if (!page) return [];
  var texte = C.lireTexte(page), refs = {}, parCle = {};
  function ajouter(liste) { liste.forEach(function (r) { if (!r.article || (!r.code && !r.loi)) return; var k = cleRef(r); if (!refs[k]) refs[k] = { cle: k, code: r.code, loi: r.loi, article: r.article, num: K.numeroApi(r.article) }; }); }
  texte.articles.forEach(function (a) { parCle[a.cle] = a; ajouter(K.references(a.alineas)); });
  var csv = await U.lire(U.SENAT + "/amendements/" + session + "/" + numero + "/jeu_complet_" + session + "_" + numero + ".csv", { binaire: true, delai: 180000 });
  if (csv) {
    csv.toString("latin1").split("\n").slice(2).forEach(function (l) {
      var c = l.split("\t"); if (c.length < 10 || !c[7]) return;
      var cible = C.cibleSubdivision(c[2]), art = cible.type === "article" ? parCle[cible.article] : null;
      try { ajouter(K.references(C.texteResultant(C.consolider(art, T.paragraphesHtml(c[7]))).map(function (t, i) { return { n: i + 1, texte: t }; }))); }
      catch (e) { /* amendement illisible : ignoré */ }
    });
  }
  return Object.keys(refs).map(function (k) { return refs[k]; });
}

async function main() {
  var cibles = {};
  if (demandes.length) demandes.forEach(function (d) { var p = d.split("/"); cibles[d] = { session: p[0], numero: p[1] }; });
  else {
    var j = U.jourSeance();
    for (var i = 0; i < 8; i++) (await U.textesDuJour(U.decalerJour(j, i))).forEach(function (t) { cibles[t.session + "/" + t.numero] = { session: t.session, numero: t.numero }; });
  }
  var liste = Object.keys(cibles);
  console.log("Textes :", liste.join(", ") || "aucun");
  for (var k = 0; k < liste.length; k++) {
    var c = cibles[liste[k]], refs = await referencesTexte(c.session, c.numero);
    U.ecrireJson(racine, "refs/" + c.session + "-" + c.numero + ".json", { texte: liste[k], maj: Date.now(), references: refs });
    console.log(" ", liste[k], ":", refs.length, "articles visés");
  }
}
if (require.main === module) main().catch(function (e) { console.error(e); process.exit(1); });
module.exports = { referencesTexte: referencesTexte };
