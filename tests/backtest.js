/* Rejoue des séances passées : à chaque début d'article (chapitre vidéo), prédit l'heure de début des articles suivants
   et compare au réel. Compare le modèle recalé en direct à un rythme fixe de 22,5 amendements par heure. */
"use strict";
var fs = require("fs"), H = require("../moteur/horaires"), C = require("../moteur/consolidation");
var dossier = process.argv[2] || "/home/claude/corpus";
var ev = JSON.parse(fs.readFileSync(dossier + "/evenements.json", "utf8"));
var cad = JSON.parse(fs.readFileSync(__dirname + "/../data/cadence.json", "utf8"));
var segs = {}; ev.forEach(function (e) { (segs[e.texte + "|" + e.video] = segs[e.texte + "|" + e.video] || []).push(e); });
var err = { modele: {}, fixe: {}, modeleSansDirect: {} }, buckets = [[0, 30], [30, 60], [60, 120], [120, 240]];
function cleSub(lib) {
  var s = lib.replace(/ /g, " ");
  var add = s.match(/^Article additionnel (avant|après)\s+(?:l['’]article|Article)\s+(.+)$/i);
  if (add) return "add:" + C.cleArticle(add[2]);
  return "art:" + C.cleArticle(s);
}
Object.keys(segs).forEach(function (cle) {
  var n = cle.split("|")[0], E = segs[cle].filter(function (e) { return e.type === "AR"; });
  var json = JSON.parse(fs.readFileSync(dossier + "/ld" + n + ".json", "utf8"));
  var html = fs.existsSync(dossier + "/ld" + n + ".html") ? fs.readFileSync(dossier + "/ld" + n + ".html", "utf8") : "";
  var d0 = H.deroule(json, H.orateursHtml(html));
  var idx = {}; d0.subdivisions.forEach(function (s) { var k = cleSub(s.libelle); if (!(k in idx)) idx[k] = s.idx; });
  var obs = E.map(function (e) { return { t: e.t * 1000, sub: idx[cleSub(e.label)] }; }).filter(function (o) { return o.sub != null; });
  // garder une suite croissante
  var suite = []; obs.forEach(function (o) { if (!suite.length || o.sub > suite[suite.length - 1].sub) suite.push(o); });
  for (var i = 0; i < suite.length - 1; i++) {
    var now = suite[i].t, s0 = suite[i].sub;
    var d = JSON.parse(JSON.stringify(d0));
    d.amendements.forEach(function (a) { if (a.sub >= s0) a.sort = null; else a.sort = a.sort || "Examiné"; });
    d.subdivisions.forEach(function (s) { s.amendements = d.amendements.filter(function (a) { return a.sub === s.idx; }); });
    var o = suite.slice(0, i + 1).map(function (x) { return { t: x.t, sub: x.sub }; });
    var est = H.estimer(d, o, { maintenant: now, params: cad });
    var est0 = H.estimer(d, o.slice(-1), { maintenant: now, params: cad });
    for (var j = i + 1; j < suite.length; j++) {
      var reel = (suite[j].t - now) / 60000;
      var b = buckets.filter(function (bk) { return reel >= bk[0] && reel < bk[1]; })[0]; if (!b) continue;
      var pm = (est.subdivisions[suite[j].sub].t - now) / 60000;
      var pm0 = (est0.subdivisions[suite[j].sub].t - now) / 60000;
      var nAm = d.amendements.filter(function (a) { return a.sub >= s0 && a.sub < suite[j].sub; }).length;
      var pf = nAm / 22.5 * 60;
      var kb = b.join("-");
      [["modele", pm], ["fixe", pf], ["modeleSansDirect", pm0]].forEach(function (x) { var e = err[x[0]][kb] = err[x[0]][kb] || []; e.push(Math.abs(x[1] - reel)); });
    }
  }
});
function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; }
function moy(a) { return a.reduce(function (s, x) { return s + x; }, 0) / a.length; }
console.log("Écart absolu (minutes) entre l'heure prédite et l'heure réelle de début d'article");
console.log("horizon      n   | modèle recalé : médiane / moyenne | modèle sans recalage | 22,5 amdts/h fixe");
buckets.forEach(function (bk) {
  var k = bk.join("-"), a = err.modele[k] || [], f = err.fixe[k] || [], z = err.modeleSansDirect[k] || [];
  if (!a.length) return;
  console.log((k + " min").padEnd(12) + String(a.length).padStart(4) + "  |  " + med(a).toFixed(1) + " / " + moy(a).toFixed(1) + "   |   " + med(z).toFixed(1) + " / " + moy(z).toFixed(1) + "   |   " + med(f).toFixed(1) + " / " + moy(f).toFixed(1));
});
