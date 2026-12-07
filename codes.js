/* Articles de code (et de loi) visés par les textes en séance : texte en vigueur lu sur Légifrance par l'API PISTE.
   Pour chaque texte du jour et des 7 jours suivants (ou ceux passés en argument), le script lit le texte en discussion
   et tous ses amendements, repère les articles de code qu'ils modifient (moteur/codes.js), puis va chercher leur
   rédaction en vigueur. Résultat : codes/<session>-<numéro>.json sur la branche « donnees ».
   Variables d'environnement : PISTE_CLIENT_ID, PISTE_CLIENT_SECRET (secrets du dépôt).
   Usage : node scripts/codes.js <dossier de la branche donnees> [session/numéro …] [--diagnostic] */
"use strict";
var U = require("./commun"), T = require("../moteur/texte"), C = require("../moteur/consolidation"), K = require("../moteur/codes");
var racine = process.argv[2] || "donnees";
var demandes = process.argv.slice(3).filter(function (a) { return /^\d{4}-\d{4}\/\d+$/.test(a); });
var DIAG = process.argv.indexOf("--diagnostic") >= 0;
var API = "https://api.piste.gouv.fr/dila/legifrance/lf-engine-app/";
var jeton = null, jetonFin = 0, appels = 0;

async function token() {
  if (jeton && Date.now() < jetonFin - 60000) return jeton;
  var id = process.env.PISTE_CLIENT_ID, secret = process.env.PISTE_CLIENT_SECRET;
  if (!id || !secret) throw new Error("PISTE_CLIENT_ID / PISTE_CLIENT_SECRET absents : ajoutez-les dans Settings → Secrets and variables → Actions.");
  var r = await fetch("https://oauth.piste.gouv.fr/api/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret, scope: "openid" }) });
  var j = await r.json();
  if (!j.access_token) throw new Error("Jeton PISTE refusé : " + JSON.stringify(j).slice(0, 300));
  jeton = j.access_token; jetonFin = Date.now() + (j.expires_in || 3600) * 1000;
  return jeton;
}
async function piste(methode, corps) {
  for (var k = 0; k < 4; k++) {
    var tk = await token();
    appels++;
    var r = await fetch(API + methode, { method: "POST", headers: { Authorization: "Bearer " + tk, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(corps), signal: AbortSignal.timeout(45000) });
    if (r.status === 429 || r.status >= 500) { await U.attendre(2000 * (k + 1)); continue; }
    if (r.status === 401) { jeton = null; continue; }
    var txt = await r.text();
    if (DIAG) console.log("PISTE", methode, JSON.stringify(corps).slice(0, 300), "→", r.status, txt.slice(0, 1200));
    if (!r.ok) throw new Error("PISTE " + methode + " " + r.status + " " + txt.slice(0, 300));
    await U.attendre(150); // quotas PISTE
    return JSON.parse(txt);
  }
  throw new Error("PISTE " + methode + " : trop d'échecs");
}

/* Recherche l'identifiant LEGIARTI d'un article de code en vigueur aujourd'hui */
async function chercherArticleCode(code, num) {
  var corps = { fond: "CODE_DATE", recherche: {
    champs: [{ typeChamp: "NUM_ARTICLE", criteres: [{ typeRecherche: "EXACTE", valeur: num, operateur: "ET" }], operateur: "ET" }],
    filtres: [{ facette: "NOM_CODE", valeurs: [code] }, { facette: "DATE_VERSION", singleDate: Date.now() }],
    pageNumber: 1, pageSize: 10, operateur: "ET", sort: "PERTINENCE", typePagination: "ARTICLE" } };
  var r = await piste("search", corps);
  return extraireArticle(r, num);
}
/* Article d'une loi, d'une ordonnance… (fonds LODA) par numéro du texte */
async function chercherArticleLoi(loi, num) {
  var corps = { fond: "LODA_DATE", recherche: {
    champs: [{ typeChamp: "NUM", criteres: [{ typeRecherche: "EXACTE", valeur: loi.num, operateur: "ET" }], operateur: "ET" },
      { typeChamp: "NUM_ARTICLE", criteres: [{ typeRecherche: "EXACTE", valeur: num, operateur: "ET" }], operateur: "ET" }],
    filtres: [{ facette: "DATE_VERSION", singleDate: Date.now() }],
    pageNumber: 1, pageSize: 10, operateur: "ET", sort: "PERTINENCE", typePagination: "ARTICLE" } };
  var r = await piste("search", corps);
  return extraireArticle(r, num);
}
function extraireArticle(r, num) {
  var cands = [];
  (r && r.results || []).forEach(function (it) {
    (it.sections || []).forEach(function (s) { (s.extracts || []).forEach(function (x) { if (x.type === "articles" || /LEGIARTI/.test(x.id || "")) cands.push(x); }); });
    if (/LEGIARTI/.test(it.id || "")) cands.push(it);
  });
  var norm = function (s) { return String(s || "").replace(/\s+/g, "").replace(/\./g, "").toLowerCase(); };
  var bon = cands.filter(function (x) { return norm(x.num) === norm(num) && (!x.legalStatus || /VIGUEUR/i.test(x.legalStatus)); })[0] || cands.filter(function (x) { return norm(x.num) === norm(num); })[0];
  return bon ? bon.id : null;
}
async function lireArticle(id) {
  var r = await piste("consult/getArticle", { id: id });
  var a = r && (r.article || r);
  if (!a) return null;
  var html = a.texteHtml || a.texte || "";
  return { id: a.id || id, num: a.num, etat: a.etat, dateDebut: a.dateDebut, dateFin: a.dateFin, texteHtml: html, alineas: K.alineasCode(html),
    url: "https://www.legifrance.gouv.fr/" + (/^LEGIARTI/.test(id) ? "codes/article_lc/" : "loda/article_lc/") + id };
}

/* Toutes les références (code, article) d'un texte et de ses amendements */
async function referencesTexte(session, numero) {
  var page = await U.lire(U.SENAT + "/enseance/textes/" + session + "/" + numero + ".html");
  if (!page) return [];
  var texte = C.lireTexte(page), refs = {};
  function ajouter(liste) { liste.forEach(function (r) { if (!r.article || (!r.code && !r.loi)) return; var k = cleRef(r); if (!refs[k]) refs[k] = r; }); }
  var parCle = {};
  texte.articles.forEach(function (a) { parCle[a.cle] = a; ajouter(K.references(a.alineas)); });
  // amendements : jeu complet (CSV, latin-1)
  var csv = await U.lire(U.SENAT + "/amendements/" + session + "/" + numero + "/jeu_complet_" + session + "_" + numero + ".csv", { binaire: true, delai: 120000 });
  if (csv) {
    var lignes = csv.toString("latin1").split("\n").slice(2);
    lignes.forEach(function (l) {
      var c = l.split("\t"); if (c.length < 10) return;
      var sub = c[2], disp = c[7]; if (!disp) return;
      var cible = C.cibleSubdivision(sub), art = cible.type === "article" ? parCle[cible.article] : null;
      try {
        var res = C.consolider(art, T.paragraphesHtml(disp));
        ajouter(K.references(C.texteResultant(res).map(function (t, i) { return { n: i + 1, texte: t }; })));
      } catch (e) { /* amendement illisible : ignoré */ }
    });
  }
  return Object.keys(refs).map(function (k) { return refs[k]; });
}
function cleRef(r) { return (r.code || ("loi " + r.loi.num)) + "|" + r.article; }

async function main() {
  try { await token(); } catch (e) { console.log(e.message); return; }
  var cibles = {};
  if (demandes.length) demandes.forEach(function (d) { var p = d.split("/"); cibles[d] = { session: p[0], numero: p[1] }; });
  else {
    var j = U.jourSeance();
    for (var i = 0; i < 8; i++) (await U.textesDuJour(U.decalerJour(j, i))).forEach(function (t) { cibles[t.session + "/" + t.numero] = { session: t.session, numero: t.numero }; });
  }
  var liste = Object.keys(cibles);
  console.log("Textes :", liste.join(", ") || "aucun");
  for (var k = 0; k < liste.length; k++) {
    var c = cibles[liste[k]], fichier = "codes/" + c.session + "-" + c.numero + ".json";
    var existant = U.lireJson(racine, fichier, { articles: {}, absents: {} });
    var refs = await referencesTexte(c.session, c.numero);
    console.log(liste[k], ":", refs.length, "articles visés");
    var sortie = { texte: liste[k], maj: Date.now(), articles: existant.articles || {}, absents: existant.absents || {} };
    for (var r = 0; r < refs.length; r++) {
      var ref = refs[r], cle = cleRef(ref), deja = sortie.articles[cle] || sortie.absents[cle];
      if (deja && Date.now() - (deja.lu || 0) < 20 * 3600000) continue; // relu une fois par jour
      try {
        var id = ref.code ? await chercherArticleCode(ref.code, K.numeroApi(ref.article)) : await chercherArticleLoi(ref.loi, K.numeroApi(ref.article));
        if (!id) { sortie.absents[cle] = { code: ref.code, loi: ref.loi, article: ref.article, lu: Date.now() }; delete sortie.articles[cle]; continue; }
        var art = await lireArticle(id);
        if (!art) continue;
        art.code = ref.code; art.loi = ref.loi; art.article = ref.article; art.lu = Date.now();
        sortie.articles[cle] = art; delete sortie.absents[cle];
      } catch (e) { console.error(cle, e.message); if (/absents/.test(e.message)) return; }
    }
    U.ecrireJson(racine, fichier, sortie);
    console.log("  ", Object.keys(sortie.articles).length, "lus,", Object.keys(sortie.absents).length, "introuvables");
  }
  U.publier(racine, "Articles de code en vigueur " + new Date().toISOString().slice(0, 16));
  console.log("Appels PISTE :", appels);
}
if (require.main === module) main().catch(function (e) { console.error(e); process.exit(1); });
module.exports = { referencesTexte: referencesTexte };
