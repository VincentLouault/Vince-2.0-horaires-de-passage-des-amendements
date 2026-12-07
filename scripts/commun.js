/* Outils partagés par les scripts de l'Action GitHub (Node 20 ou plus, sans dépendance). */
"use strict";
var fs = require("fs"), path = require("path"), cp = require("child_process");

var SENAT = "https://www.senat.fr";
var UA = { "User-Agent": "Mozilla/5.0 (Vince 2.0 heures de passage; GitHub Actions)" };

async function lire(url, opts) {
  opts = opts || {};
  for (var k = 0; k < (opts.essais || 3); k++) {
    try {
      var r = await fetch(url + (opts.fraicheur === false ? "" : (url.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now()), { headers: UA, signal: AbortSignal.timeout(opts.delai || 40000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      if (opts.binaire) return Buffer.from(await r.arrayBuffer());
      return await r.text();
    } catch (e) {
      if (k === (opts.essais || 3) - 1) { console.error("lecture impossible", url, e.message); return null; }
      await attendre(1500 * (k + 1));
    }
  }
}
function attendre(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* Date de Paris « journée de séance » : jusqu'à 6 h du matin, on reste sur la veille (séances de nuit). */
function jourSeance(t) {
  var f = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
  var p = {}; f.formatToParts(new Date((t || Date.now()) - 6 * 3600000)).forEach(function (x) { p[x.type] = x.value; });
  return p.year + p.month + p.day;
}
function heureParis(t) {
  return +new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(new Date(t || Date.now()));
}
function decalerJour(aaaammjj, n) {
  var d = new Date(Date.UTC(+aaaammjj.slice(0, 4), +aaaammjj.slice(4, 6) - 1, +aaaammjj.slice(6, 8) + n));
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

/* Textes inscrits un jour donné dans l'application « En séance » */
async function textesDuJour(aaaammjj) {
  var page = await lire(SENAT + "/enseance/textes/" + aaaammjj + ".html");
  if (!page) return [];
  var out = {}, re = /href="[^"]*\/enseance\/(\d{4}-\d{4})\/(\d+)\/(liste_discussion(?:_\d+)?)\.html"[^>]*>([\s\S]*?)<\/a>/g, m;
  while ((m = re.exec(page))) {
    var titre = m[4].replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    var cle = m[1] + "/" + m[2] + "/" + m[3];
    if (!out[cle]) out[cle] = { session: m[1], numero: m[2], ld: m[3], titre: "" };
    if (!/Voir le d|Consulter/.test(titre) && titre.length > out[cle].titre.length) out[cle].titre = titre;
  }
  return Object.keys(out).map(function (k) { return out[k]; });
}

/* Dépôt de données (branche « donnees ») : écrire un fichier et publier. */
function ecrireJson(racine, fichier, obj) {
  var p = path.join(racine, fichier);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(obj));
}
function lireJson(racine, fichier, defaut) {
  try { return JSON.parse(fs.readFileSync(path.join(racine, fichier), "utf8")); } catch (e) { return defaut; }
}
function publier(racine, message) {
  try {
    cp.execSync("git add -A", { cwd: racine, stdio: "ignore" });
    var statut = cp.execSync("git status --porcelain", { cwd: racine }).toString().trim();
    if (!statut) return false;
    cp.execSync("git commit -q -m " + JSON.stringify(message), { cwd: racine, stdio: "ignore" });
    for (var k = 0; k < 4; k++) {
      try { cp.execSync("git push -q origin HEAD:donnees", { cwd: racine, stdio: "pipe" }); return true; }
      catch (e) {
        try { cp.execSync("git pull -q --rebase -X theirs origin donnees", { cwd: racine, stdio: "ignore" }); }
        catch (e2) { try { cp.execSync("git rebase --abort", { cwd: racine, stdio: "ignore" }); } catch (e3) {} cp.execSync("git pull -q --no-rebase -X ours --allow-unrelated-histories origin donnees", { cwd: racine, stdio: "ignore" }); }
      }
    }
  } catch (e) { console.error("publication impossible :", e.message); }
  return false;
}

module.exports = { SENAT: SENAT, lire: lire, attendre: attendre, jourSeance: jourSeance, heureParis: heureParis, decalerJour: decalerJour,
  textesDuJour: textesDuJour, ecrireJson: ecrireJson, lireJson: lireJson, publier: publier };
