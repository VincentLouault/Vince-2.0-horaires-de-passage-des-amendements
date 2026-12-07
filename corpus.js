/* Passe le moteur de consolidation sur de vrais textes du Sénat et résume les résultats.
   Usage : node tests/corpus.js <dossier du corpus> [n° de texte] [--detail] */
"use strict";
var fs = require("fs"), path = require("path");
var T = require("../moteur/texte"), C = require("../moteur/consolidation");
var dossier = process.argv[2], filtre = process.argv[3] && !/^--/.test(process.argv[3]) ? process.argv[3] : null;
var detail = process.argv.indexOf("--detail") >= 0, niveauVoulu = (process.argv.find(function (a) { return /^--niveau=/.test(a); }) || "").split("=")[1];
var textes = fs.readdirSync(dossier).filter(function (f) { return /^t\d+\.html$/.test(f); }).map(function (f) { return f.match(/\d+/)[0]; });
var total = {};
textes.forEach(function (n) {
  if (filtre && n !== filtre) return;
  var texte = C.lireTexte(fs.readFileSync(path.join(dossier, "t" + n + ".html"), "utf8"));
  var parCle = {}; texte.articles.forEach(function (a) { parCle[a.cle] = a; });
  var amdts = JSON.parse(fs.readFileSync(path.join(dossier, "jc" + n + ".json"), "utf8"));
  var parNum = {}; amdts.forEach(function (a) { parNum[(a["Numéro"] || "").split(" ")[0]] = a; });
  var stats = {};
  amdts.forEach(function (a) {
    var disp = a["Dispositif"]; if (!disp) return;
    var cible = C.cibleSubdivision(a["Subdivision"]);
    var art = cible.type === "article" ? parCle[cible.article] : cible.type === "intitule" ? { alineas: [{ n: 1, texte: texte.titre || "" }] } : null;
    var paras = T.paragraphesHtml(disp);
    var an = C.analyser(paras);
    if (an.sousAmendement) {
      var pere = parNum[String(an.sousAmendement)];
      art = { alineas: pere ? T.paragraphesHtml(pere["Dispositif"]).map(function (t, i) { return { n: i + 1, texte: t }; }) : [] };
    } else if (cible.type === "article" && !art) { stats["article introuvable"] = (stats["article introuvable"] || 0) + 1; }
    var res = C.appliquer(art, an, { annexe: /annexe/i.test(a["Subdivision"]), sousAmendement: !!an.sousAmendement });
    var nv = res.niveau;
    stats[nv] = (stats[nv] || 0) + 1; total[nv] = (total[nv] || 0) + 1;
    if (detail && (!niveauVoulu || niveauVoulu === nv)) {
      console.log("\n#" + a["Numéro"] + " | " + a["Subdivision"] + " | " + nv);
      paras.forEach(function (p) { console.log("   ¶ " + p.slice(0, 160)); });
      res.diag.forEach(function (d) { console.log("   [" + d.niveau + "] " + d.message + (d.source ? "  ← " + d.source.slice(0, 80) : "")); });
      if (process.argv.indexOf("--rendu") >= 0) C.lignesConsolidees(res).forEach(function (l) { if (l.etat !== "=") console.log("     " + l.etat + " " + (l.n || "") + " " + (l.etat === "~" ? T.diff(l.avant, l.texte).map(function (x) { return x.t === "=" ? x.s : x.t === "+" ? "[+" + x.s + "+]" : "[-" + x.s + "-]"; }).join("") : l.texte || l.avant).slice(0, 400)); });
    }
  });
  console.log("Texte " + n + " (" + texte.articles.length + " articles) : " + JSON.stringify(stats));
});
console.log("TOTAL " + JSON.stringify(total));
