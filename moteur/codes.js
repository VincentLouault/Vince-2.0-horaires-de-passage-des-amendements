/* Consolidation niveau 2 : du texte de loi (article du projet ou de la proposition) aux articles de code qu'il modifie.
   Lit les instructions « Le code X est ainsi modifié : 1° L'article N est ainsi modifié : a) … » et les traduit en
   opérations sur l'article de code en vigueur (texte Légifrance), puis réutilise le moteur du niveau 1 pour les appliquer.
   Navigateur : window.AC_CODES ; Node : require('./codes'). */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique(require("./texte"), require("./consolidation"));
  else racine.AC_CODES = fabrique(racine.AC_TEXTE, racine.AC_CONSOLIDATION);
})(typeof self !== "undefined" ? self : this, function (T, C) {
  "use strict";

  var CODES = ["Code civil", "Code de procédure civile", "Code de commerce", "Code pénal", "Code de l'urbanisme", "Code de justice administrative",
    "Code de l'action sociale et des familles", "Code de l'énergie", "Code de l'entrée et du séjour des étrangers et du droit d'asile",
    "Code de l'expropriation pour cause d'utilité publique", "Code de l'organisation judiciaire", "Code de la commande publique", "Code de la consommation",
    "Code de la construction et de l'habitation", "Code de la défense", "Code de la justice pénale des mineurs", "Code de la mutualité",
    "Code de la propriété intellectuelle", "Code de la route", "Code de la santé publique", "Code de la sécurité intérieure", "Code de la sécurité sociale",
    "Code de la voirie routière", "Code des procédures civiles d'exécution", "Code de procédure pénale", "Code des assurances", "Code des douanes",
    "Code des impositions sur les biens et services", "Code des juridictions financières", "Code des pensions civiles et militaires de retraite",
    "Code des pensions militaires d'invalidité et des victimes de guerre", "Code des postes et des communications électroniques",
    "Code des relations entre le public et l'administration", "Code du travail", "Code du cinéma et de l'image animée", "Code du patrimoine",
    "Code du service national", "Code du sport", "Code forestier (nouveau)", "Code général de la fonction publique", "Code général de la propriété des personnes publiques",
    "Code général des collectivités territoriales", "Code général des impôts", "Code minier (nouveau)", "Code monétaire et financier", "Code pénitentiaire",
    "Code rural et de la pêche maritime", "Code électoral", "Livre des procédures fiscales", "Code de l'environnement", "Code de l'éducation", "Code de la recherche",
    "Code des transports", "Code du tourisme", "Code de l'artisanat", "Code des communes", "Code du domaine public fluvial et de la navigation intérieure",
    "Code de l'aviation civile", "Code de la famille et de l'aide sociale", "Code général des impôts, annexe IV", "Code du travail maritime"];
  function cleCode(s) { return T.canon(s).toLowerCase().replace(/’/g, "'").replace(/\s*\((nouveau|ancien)\)/, "").replace(/\s+/g, " ").trim(); }
  var PAR_CLE = {}; CODES.forEach(function (c) { PAR_CLE[cleCode(c)] = c; });
  // « code de l'action sociale et des familles » : formes trouvées dans les textes (minuscule, apostrophe typographique)
  var FORMES = CODES.map(function (c) { return { cle: cleCode(c), nom: c }; }).sort(function (a, b) { return b.cle.length - a.cle.length; });
  FORMES.push({ cle: "code d'action sociale et des familles", nom: "Code de l'action sociale et des familles" });
  FORMES.push({ cle: "code de l'action sociale et de la famille", nom: "Code de l'action sociale et des familles" });
  FORMES.sort(function (a, b) { return b.cle.length - a.cle.length; });

  /* Cherche le nom d'un code dans un fragment de texte ; renvoie { nom, index, fin } du premier trouvé */
  function trouverCode(texte) {
    var t = texte.toLowerCase().replace(/’/g, "'"), best = null;
    FORMES.forEach(function (f) {
      var i = t.indexOf(f.cle);
      if (i >= 0 && (!best || i < best.index || (i === best.index && f.cle.length > best.fin - best.index))) best = { nom: f.nom, index: i, fin: i + f.cle.length };
    });
    return best;
  }
  /* Loi citée : « loi n° 89-462 du 6 juillet 1989 », « ordonnance n° 2019-950 du 11 septembre 2019 » */
  var RE_LOI = /\b(loi(?: organique)?|ordonnance|décret)\s+n°\s*([\d-]+)\s+du\s+(\d{1,2}(?:er)?\s+\S+\s+\d{4})/i;

  var SUFFIXES = "bis|ter|quater|quinquies|sexies|septies|octies|nonies|novies|decies|undecies|duodecies|terdecies|quaterdecies|quindecies|sexdecies|septdecies|octodecies|novodecies|vicies";
  var RE_ART = new RegExp("\\b[Aa]rticles?\\s+((?:[LRDAO]\\*{0,2}\\.?\\s*)?\\d+(?:[- ]?[A-Z]{1,2}\\b)?(?:-\\d+)*(?:\\s+(?:" + SUFFIXES + ")\\b)?(?:\\s+[A-Z]{1,3}\\b(?!\\.))?(?:-\\d+)*(?:\\s+(?:" + SUFFIXES + ")\\b)?)");
  function normaliserArticle(n) {
    return T.canon(n).replace(/^([LRDAO])\*{0,2}\.?\s*/, "$1. ").replace(/\s+/g, " ").trim();
  }
  /* Numéro d'article pour l'API Légifrance : « L. 232-1 » → « L232-1 » */
  function numeroApi(n) { return normaliserArticle(n).replace(/^([LRDAO])\.\s*/, "$1"); }

  var NIVEAUX = ["romain", "majuscule", "degre", "minuscule", "tiret"];
  /* Marqueur en tête d'alinéa : « I. – », « A. – », « 1° », « a) », « – » */
  function marqueur(t) {
    var m;
    if ((m = t.match(/^((?:[IVXLC]+)(?:\s+(?:bis|ter|quater|[A-Z]))*)\s*(?:\(nouveau\)\s*)?\.?\s*[-–—]\s*/)) && /^[IVXLC]+/.test(m[1]) && /\.\s*[-–—]|\s[-–—]/.test(m[0])) return { niveau: "romain", val: m[1].replace(/\s+/g, " "), long: m[0].length };
    if ((m = t.match(/^([A-Z](?:\s+(?:bis|ter|quater|[A-Z]))*)\s*(?:\(nouveau\)\s*)?\.\s*[-–—]\s*/))) return { niveau: "majuscule", val: m[1], long: m[0].length };
    if ((m = t.match(/^(\d+°(?:\s+(?:bis|ter|quater|quinquies|sexies|septies|octies|[A-Z]{1,2})\b)*)\s*(?:\(nouveau\)\s*)?/))) return { niveau: "degre", val: m[1].replace(/\s+/g, " "), long: m[0].length };
    if ((m = t.match(/^([a-z]{1,2}(?:\s+(?:bis|ter|quater|quinquies|sexies|[A-Z]{1,2}))?)\s*\)\s*(?:\(nouveau\)\s*)?/))) return { niveau: "minuscule", val: m[1], long: m[0].length };
    if ((m = t.match(/^\.{3,}\s*\)\s*/))) return { niveau: "minuscule", val: "...", long: m[0].length };
    if ((m = t.match(/^\.{3,}\s*°\s*/))) return { niveau: "degre", val: "...", long: m[0].length };
    if ((m = t.match(/^[–—-]\s+/))) return { niveau: "tiret", val: "–", long: m[0].length };
    return null;
  }
  /* Marqueurs dans le texte d'un code (Légifrance écrit « I.-A.-1° ») */
  function marqueurCode(t) {
    var m;
    if ((m = t.match(/^([IVXLC]+(?:\s+(?:bis|ter|quater|[A-Z]))?)\s*\.\s*[-–—]\s*/))) return { niveau: "romain", val: m[1] };
    if ((m = t.match(/^([A-Z](?:\s+(?:bis|ter|quater))?)\s*\.\s*[-–—]\s*/))) return { niveau: "majuscule", val: m[1] };
    if ((m = t.match(/^(\d+°(?:\s+(?:bis|ter|quater|quinquies|sexies|[A-Z]{1,2})\b)?)/))) return { niveau: "degre", val: m[1] };
    if ((m = t.match(/^([a-z](?:\s+(?:bis|ter|quater))?)\s*\)/))) return { niveau: "minuscule", val: m[1] };
    return null;
  }

  /* --- Localisation dans un article : « la première phrase du deuxième alinéa du 1° du I » → chemin [I, 1°, alinéa 2, phrase 1] --- */
  var RE_ELEM = /(?:(premier|première|second|seconde|dernier|dernière|avant-dernier|avant-dernière|[a-zé]+ième|\d+e)\s+(alinéa|phrase)|(\d+°(?:\s+(?:bis|ter|quater|quinquies|sexies|[A-Z]{1,2})\b)?)|\b(début|fin)\b|\b(?:le|la|du|au|des)\s+([IVXLC]+(?:\s+(?:bis|ter|quater))?|[A-Z](?:\s+(?:bis|ter))?|[a-z](?:\s+(?:bis|ter))?)(?=\s|,|$))/g;
  function lireChemin(s) {
    var out = [], m; RE_ELEM.lastIndex = 0;
    s = String(s || "").replace(/\b(même|dudit|ledit|présent)\s+/g, "");
    while ((m = RE_ELEM.exec(s))) {
      if (m[1]) out.push({ type: m[2], ord: T.ordinal(m[1]) });
      else if (m[3]) out.push({ type: "degre", val: m[3].replace(/\s+/g, " ") });
      else if (m[4]) out.push({ type: m[4] });
      else if (m[5]) {
        var v = m[5];
        if (/^[IVXLC]+/.test(v) && (v.length > 1 || /^(I|V|X)$/.test(v))) out.push({ type: "romain", val: v });
        else if (/^[A-Z]/.test(v)) out.push({ type: "majuscule", val: v });
        else if (/^[a-z]/.test(v) && !/^(a|à)$/.test(v) || v === "a") out.push({ type: "minuscule", val: v });
      }
    }
    // Le texte va du plus précis au plus large (« du 1° du I ») : on remet du plus large au plus précis.
    out.reverse();
    return out;
  }

  /* Remplace le contenu des citations (« … ») par des blancs : les références qu'elles contiennent ne visent pas le texte modifié. */
  function masquer(t) {
    var out = "", p = 0;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (c === "«") { p++; out += c; continue; }
      if (c === "»") { p = Math.max(0, p - 1); out += c; continue; }
      out += p ? " " : c;
    }
    return out;
  }
  /* ---------------------------------------------------------------- */
  /* Lecture d'un article de loi en modifications d'articles de code   */
  /* ---------------------------------------------------------------- */
  function analyserLoi(alineas) {
    var L = (alineas || []).map(function (a) { return T.canon(typeof a === "string" ? a : a.texte); });
    var pile = [], mods = [], diag = [], dernierCode = null, dernierArticle = null, dernierLoi = null, enAttente = null;
    function contexte() {
      var c = { code: null, loi: null, article: null, chemin: [] };
      pile.forEach(function (p) {
        if (p.code) { c.code = p.code; c.loi = null; c.article = null; c.chemin = []; }
        if (p.loi) { c.loi = p.loi; c.code = null; c.article = null; c.chemin = []; }
        if (p.article) { c.article = p.article; c.chemin = []; }
        if (p.chemin && p.chemin.length) c.chemin = c.chemin.concat(p.chemin);
      });
      return c;
    }
    function cleCible(c) { return (c.code || (c.loi ? "loi " + c.loi.num : "?")) + " | " + (c.article || "?"); }
    function modPour(c, nature) {
      var k = cleCible(c), m = mods.filter(function (x) { return x.cle === k; })[0];
      if (!m) { m = { cle: k, code: c.code, loi: c.loi, article: c.article, nature: nature || "modif", ops: [] }; mods.push(m); }
      if (nature && nature !== "modif") m.nature = nature;
      return m;
    }
    // Extrait code / loi / article / chemin d'une phrase
    function lireCible(t0) {
      var t = masquer(t0);
      var r = { code: null, loi: null, article: null, chemin: [], reste: t0 };
      var cd = trouverCode(t);
      if (cd) r.code = cd.nom;
      else if (/\b(même|dudit|ce) code\b/i.test(t)) r.code = dernierCode;
      var lo = t.match(RE_LOI);
      if (lo && (!cd || lo.index < cd.index)) { r.loi = { nature: lo[1].toLowerCase(), num: lo[2], date: lo[3] }; r.code = null; }
      else if (/\b(même|ladite|cette) (loi|ordonnance)\b/i.test(t) && dernierLoi && !cd) r.loi = dernierLoi;
      var ar = t.match(RE_ART);
      if (ar && !/^articles\s/i.test(ar[0])) { r.article = normaliserArticle(ar[1]); r.chemin = lireChemin(t.slice(0, ar.index)); r.posArticle = ar.index; }
      else if (/\b(même|dudit|ledit|cet) article\b/i.test(t)) { r.article = dernierArticle; var im = t.search(/\b(même|dudit|ledit|cet) article\b/i); r.chemin = lireChemin(t.slice(0, im)); }
      else r.chemin = lireChemin(t.replace(/,?\s*(les mots|le mot|la référence|les références|la date|le montant|le taux|l’année|le nombre|sont|est)\b[\s\S]*$/, ""));
      return r;
    }

    for (var i = 0; i < L.length; i++) {
      var a = L[i];
      if (!a || /^\(Supprimés?\)$|^\.{3,}$/.test(a)) continue;
      // Contenu cité (« … ») : appartient à l'instruction en attente
      if (/^«/.test(a)) {
        if (enAttente) enAttente.contenu.push(a);
        continue;
      }
      if (enAttente && enAttente.attendu && enAttente.contenu.length < enAttente.attendu && !marqueur(a)) { enAttente.contenu.push(a); continue; }
      enAttente = null;
      var mk = marqueur(a), corps = mk ? a.slice(mk.long) : a, niveau = mk ? NIVEAUX.indexOf(mk.niveau) : -1;
      corps = corps.replace(/^\((?:nouveau|Non modifié|Supprimé)\)\s*/i, "");
      if (/^\(Supprimés?\)/.test(corps) || !corps) { // subdivision supprimée : rien à faire, mais elle ferme son niveau
        if (niveau >= 0) pile = pile.filter(function (p) { return p.niveau < niveau; });
        continue;
      }
      // La pile garde les contextes des niveaux supérieurs
      if (niveau >= 0) pile = pile.filter(function (p) { return p.niveau < niveau; });
      var cb = lireCible(corps);
      if (cb.code) dernierCode = cb.code;
      if (cb.loi) dernierLoi = cb.loi;
      if (cb.article) dernierArticle = cb.article;

      // Alinéa de contexte : « … est ainsi modifié : »
      if (/(?:est|sont) ainsi modifiée?s?\s*:?\s*$/i.test(corps) && !/inséré|ajouté|rédigé/.test(corps.replace(/ainsi modifié.*$/, ""))) {
        pile.push({ niveau: niveau, code: cb.code && !cb.article && !cb.loi ? cb.code : cb.article ? null : null, loi: cb.loi && !cb.article ? cb.loi : null,
          article: cb.article, codeArticle: cb.article ? (cb.code || null) : null, loiArticle: cb.article ? cb.loi : null, chemin: cb.article ? cb.chemin : cb.chemin });
        // « L'article 375 du code civil est ainsi modifié » : code et article à la fois
        var dernier = pile[pile.length - 1];
        if (cb.article && cb.code) { dernier.code = cb.code; }
        if (cb.article && cb.loi) { dernier.loi = cb.loi; }
        if (!cb.article && !cb.code && !cb.loi && !cb.chemin.length) diag.push({ niveau: "info", message: "Contexte non identifié : « " + corps.slice(0, 80) + " »" });
        continue;
      }
      // Instruction
      var ctx = contexte();
      var cible = { code: cb.code || ctx.code, loi: cb.loi || (cb.code ? null : ctx.loi), article: cb.article || ctx.article, chemin: (cb.article ? [] : ctx.chemin).concat(cb.chemin) };
      if (cb.article && cb.article !== ctx.article) cible.chemin = cb.chemin;
      var r = lireInstruction(corps, cible);
      if (!r && !/\b(est|sont) (ainsi|remplacée?s?|insérée?s?|complétée?s?|abrogée?s?|supprimée?s?|ajoutée?s?|rétablie?s?)\b|les mots\s*:|le mot\s*:/.test(masquer(corps))) continue; // disposition autonome (non codifiée)
      if (!r) { diag.push({ niveau: "info", message: "Instruction non interprétée : « " + corps.slice(0, 90) + (corps.length > 90 ? "…" : "") + " »", alinea: i + 1 }); continue; }
      if (!cible.code && !cible.loi) { diag.push({ niveau: "info", message: "Modification d'un texte non identifié : « " + corps.slice(0, 80) + " »", alinea: i + 1 }); }
      var tc = r.creation ? { code: cible.code, loi: cible.loi, article: r.creation } : cible;
      if (!tc.article) { diag.push({ niveau: "info", message: "Article visé non identifié : « " + corps.slice(0, 80) + " »", alinea: i + 1 }); continue; }
      var m = modPour(tc, r.creation ? "creation" : r.nature);
      r.ops.forEach(function (op) { op.chemin = op.chemin || cible.chemin; op.source = a; op.alinea = i + 1; m.ops.push(op); });
      if (r.contenu) { enAttente = r.contenu; }
      if (r.creation) m.apres = cible.article;
    }
    return { modifications: mods, diag: diag };
  }

  /* Une instruction (voix passive des lois) → opérations du moteur niveau 1, avec un « chemin » à résoudre plus tard */
  var NOM = "(?:les?|la|l’)\\s*(?:mots?|références?|taux|montants?|dates?|années?|nombres?|chiffres?|sommes?|pourcentages?|âges?|signes?|mentions?|durées?|seuils?|délais?|numéros?|termes?|expressions?)";
  function g(s) { var x = lireG(s); return x; }
  function lireG(s) {
    var i = s.indexOf("«"); if (i < 0) return null;
    var p = 0;
    for (var j = i; j < s.length; j++) { if (s[j] === "«") p++; else if (s[j] === "»") { p--; if (!p) return { v: T.canon(s.slice(i + 1, j)), fin: j + 1, debut: i }; } }
    return null;
  }
  function nombreAnnonce(s) { var m = s.match(/\b(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|\d+)\s+(?:alinéas?|phrases?|paragraphes?)/i); return m ? T.nombre(m[1]) : null; }

  function lireInstruction(t, cible) {
    var ops = [], m, res = { ops: ops, nature: "modif" };
    var contenu = { contenu: [], attendu: null };
    // Création d'article : « Après l'article L. 1, il est inséré un article L. 1-1 ainsi rédigé : »
    if ((m = t.match(/il est (?:inséré|ajouté|rétabli) un article ([^ ]+(?:\s+[^ ]+)?)\s+ainsi rédigé|(?:est|sont) (?:inséré|ajouté|rétabli)s? (?:un|des) articles? ([^ ]+(?:\s+[^ ]+)?)\s+ainsi rédigés?|est complétée? par un article ([^ ]+(?:\s+[^ ]+)?)\s+ainsi rédigé|L’article ([^ ]+(?:\s+[^ ]+)?) est (?:ainsi )?rétabli dans la rédaction suivante|est rétabli un article ([^ ]+(?:\s+[^ ]+)?) ainsi rédigé/i))) {
      var num = normaliserArticle((m[1] || m[2] || m[3] || m[4] || m[5]).replace(/\s+ainsi.*$/, "").replace(/[,:]$/, ""));
      res.creation = num; res.nature = "creation";
      ops.push({ action: "redigerArticle", contenu: contenu.contenu, creation: true, portee: { type: "article" } });
      res.contenu = contenu; return res;
    }
    // Abrogation / suppression d'un article entier
    if (cible.article && !cible.chemin.length && /\b(?:est|sont) abrogée?s?\b/.test(t) && !/les mots|le mot|la référence/.test(t)) {
      res.nature = "abrogation"; ops.push({ action: "supprimerArticle", portee: { type: "article" } }); return res;
    }
    // Rédaction globale
    t = t.replace(/(?:est|sont) remplacée?s? par les dispositions suivantes|est ainsi rétabli(?=\s*:)/, "est ainsi rédigé");
    var occT = null, mo = t.match(/(?:après |avant )?la (première|seconde|deuxième|troisième|dernière) occurrence (?:du|des) (mots?|références?)/i);
    if (mo) { occT = T.ordinal(mo[1]); t = t.replace(mo[0], (/^après/i.test(mo[0]) ? "après " : /^avant/i.test(mo[0]) ? "avant " : "") + (/s$/.test(mo[2]) ? "les " : "le ") + mo[2]); }
    if (/^Sont ajoutés les mots\s*:/i.test(t)) t = "est complété par les mots : " + t.replace(/^Sont ajoutés les mots\s*:\s*/i, "");
    // « Après le mot : « x », la fin de l’article est ainsi rédigée » : la fin vise tout l'article
    t = t.replace(/la fin de l’article\s+\S+(?:\s+\S+)?(?:\s+du code[^,:]*?)?\s+est/i, "la fin de l’alinéa est");
    if (/(?:est|sont) ainsi rédigée?s?\s*:?\s*(.*)$/.test(t) && !/les mots|le mot|la fin|le début/i.test(t.split(/ainsi rédig/)[0])) {
      var inl = g(t.slice(t.search(/ainsi rédig/)));
      if (!cible.chemin.length) { res.nature = "redaction"; ops.push({ action: "redigerArticle", contenu: inl ? [inl.v] : contenu.contenu, portee: { type: "article" } }); if (!inl) res.contenu = contenu; return res; }
      var dernier = cible.chemin[cible.chemin.length - 1];
      if (dernier.type === "phrase") ops.push({ action: "redigerPhrase", phrase: dernier.ord, valeur: inl ? inl.v : null, chemin: cible.chemin.slice(0, -1), _contenu: contenu });
      else ops.push({ action: "redigerAlineas", contenu: inl ? [inl.v] : contenu.contenu, chemin: cible.chemin });
      if (!inl) res.contenu = contenu;
      return res;
    }
    // « … est remplacé par N alinéas ainsi rédigés : »
    if ((m = t.match(/(?:est|sont) remplacée?s? par (.+?) ainsi rédigée?s?\s*:?\s*$/i))) {
      contenu.attendu = nombreAnnonce(m[1]);
      ops.push({ action: "redigerAlineas", contenu: contenu.contenu, chemin: cible.chemin, attendu: contenu.attendu });
      res.contenu = contenu; return res;
    }
    // Suppression d'une subdivision ou d'un alinéa : « Le 2° est supprimé », « Le troisième alinéa est supprimé »
    if (/^(?:Le|La|Les|L’)\s?/i.test(t) && /(?:est|sont) (?:supprimée?s?|abrogée?s?)\s*[;.]?$/.test(t) && !/les mots|le mot|la référence|la fin|les références/i.test(t)) {
      var dch = cible.chemin[cible.chemin.length - 1];
      if (dch && dch.type === "phrase") ops.push({ action: "supprimerPhrases", phrases: [dch.ord], chemin: cible.chemin.slice(0, -1) });
      else ops.push({ action: "supprimerAlineas", chemin: cible.chemin });
      return res;
    }
    // Insertion d'alinéas : « Après le deuxième alinéa, il est inséré un alinéa ainsi rédigé : », « Il est ajouté un 5° ainsi rédigé : »
    if ((m = t.match(/(?:il est|sont|est)\s+(?:inséré|ajouté|insérés|ajoutés|insérée|ajoutée)s?\s+(.+?)\s+ainsi rédigée?s?\s*:?\s*(.*)$/i)) && !/\b(?:les?|la)\s+mots?\b/.test(m[1])) {
      contenu.attendu = /alinéa|paragraphe/.test(m[1]) ? nombreAnnonce(m[1]) : null;
      var avant = /^\s*Avant\b/i.test(t), auDebut = /au début/i.test(t);
      var ch = cible.chemin.slice();
      var inlineA = g(m[2] || "");
      if (/phrase/.test(m[1])) { ops.push({ action: "insererPhrase", position: avant ? "avant" : "après", phrase: (ch.filter(function (x) { return x.type === "phrase"; })[0] || {}).ord || null, y: inlineA ? inlineA.v : null, chemin: ch.filter(function (x) { return x.type !== "phrase"; }) }); return res; }
      ops.push({ action: "insererAlineas", position: avant || auDebut ? "avant" : "après", contenu: inlineA ? [inlineA.v] : contenu.contenu, chemin: ch, attendu: contenu.attendu, finDeZone: !ch.length || /^Il est ajouté|est complété|sont ajoutés/i.test(t) });
      if (!inlineA) res.contenu = contenu;
      return res;
    }
    // « … est complété(e) par … »
    if ((m = t.match(/(?:est|sont) complétée?s? par (.+?)\s*:\s*(.*)$/i))) {
      var quoi = m[1], val = g(m[2] || "");
      if (/^(?:les?|la)\s+(?:mots?|références?)/i.test(quoi)) ops.push({ action: "completerMots", y: val ? val.v : m[2], chemin: cible.chemin });
      else if (/phrase/.test(quoi)) ops.push({ action: "completerPhrase", y: val ? val.v : m[2], chemin: cible.chemin });
      else { contenu.attendu = /alinéa/.test(quoi) ? nombreAnnonce(quoi) : null; ops.push({ action: "insererAlineas", position: "après", contenu: val ? [val.v] : contenu.contenu, chemin: cible.chemin, attendu: contenu.attendu, finDeZone: true }); if (!val) res.contenu = contenu; }
      return res;
    }
    // Opérations sur des mots (éventuellement plusieurs, séparées par « et » ou « ; »)
    var s = t, trouve = false, garde = 0;
    while (garde++ < 12) {
      var r = null, mm;
      // après/avant le mot « a », sont insérés les mots « b »
      if ((mm = s.match(new RegExp("(après|avant)\\s+" + NOM + "\\s*:?\\s*«", "i")))) {
        var x = lireG(s.slice(mm.index)), apresX = x ? s.slice(mm.index + x.fin) : "";
        var ins = apresX.match(new RegExp("^\\s*,?\\s*(?:(?:sont|est)\\s+(?:insérée?s?|ajoutée?s?)\\s+" + NOM + "|la fin (?:de la phrase|du [^,]+?|de l’alinéa|de cet alinéa|de ce [^,]+?)?\\s*est (ainsi rédigée|supprimée))\\s*:?\\s*", "i"));
        if (x && ins) {
          if (ins[1] === "supprimée") { ops.push({ action: "redigerFin", repere: x.v, repereAvant: mm[1].toLowerCase() === "avant", valeur: "", chemin: cible.chemin }); s = apresX.slice(ins[0].length); trouve = true; continue; }
          var y = lireG(apresX.slice(ins[0].length));
          if (y) {
            if (ins[1] === "ainsi rédigée") ops.push({ action: "redigerFin", repere: x.v, repereAvant: mm[1].toLowerCase() === "avant", valeur: y.v, chemin: cible.chemin });
            else ops.push({ action: "inserer", position: mm[1].toLowerCase(), x: x.v, y: y.v, chemin: cible.chemin, occurrence: occT });
            s = apresX.slice(ins[0].length + y.fin); trouve = true; continue;
          }
        }
      }
      // les mots « a » sont remplacés par les mots « b » / sont supprimés
      if ((mm = s.match(new RegExp(NOM + "\\s*:?\\s*«", "i")))) {
        var x2 = lireG(s.slice(mm.index)), suite = x2 ? s.slice(mm.index + x2.fin) : "";
        var rp = suite.match(new RegExp("^\\s*,?\\s*(?:\\((?:deux|trois) fois\\)\\s*)?(?:(?:sont|est)\\s+(remplacée?s?)\\s+par\\s+" + NOM + "\\s*:?\\s*|(?:sont|est)\\s+(supprimée?s?))", "i"));
        if (x2 && rp) {
          var partout = /\((deux|trois) fois\)/.test(suite.slice(0, rp[0].length + 2));
          if (rp[2]) { ops.push({ action: "supprimerMots", x: x2.v, chemin: cible.chemin, partout: partout }); s = suite.slice(rp[0].length); trouve = true; continue; }
          var y2 = lireG(suite.slice(rp[0].length));
          if (y2) { ops.push({ action: "remplacer", x: x2.v, y: y2.v, chemin: cible.chemin, partout: partout, occurrence: occT }); s = suite.slice(rp[0].length + y2.fin); trouve = true; continue; }
        }
      }
      // au début, sont ajoutés/insérés les mots « b »
      if ((mm = s.match(new RegExp("au début\\b[^,]*,\\s*(?:sont|est)\\s+(?:insérée?s?|ajoutée?s?)\\s+" + NOM + "\\s*:?\\s*«", "i")))) {
        var y3 = lireG(s.slice(mm.index));
        if (y3) { ops.push({ action: "auDebut", y: y3.v, chemin: cible.chemin.filter(function (c) { return c.type !== "début"; }) }); s = s.slice(mm.index + y3.fin); trouve = true; continue; }
      }
      // à la fin, sont ajoutés les mots « b »
      if ((mm = s.match(new RegExp("à la fin\\b[^,]*,\\s*(?:sont|est)\\s+(?:insérée?s?|ajoutée?s?)\\s+" + NOM + "\\s*:?\\s*«", "i")))) {
        var y4 = lireG(s.slice(mm.index));
        if (y4) { ops.push({ action: "completerMots", y: y4.v, chemin: cible.chemin.filter(function (c) { return c.type !== "fin"; }) }); s = s.slice(mm.index + y4.fin); trouve = true; continue; }
      }
      break;
    }
    if (trouve) return res;
    return null;
  }

  /* ---------------------------------------------------------------- */
  /* Application à un article de code                                 */
  /* ---------------------------------------------------------------- */
  /* Texte Légifrance (HTML) → alinéas */
  function alineasCode(texteHtml) {
    return T.paragraphesHtml(String(texteHtml || "").replace(/<\/?(?:p|div)[^>]*>/gi, "<br/>"));
  }
  /* Résout un chemin dans la liste d'alinéas : renvoie { idx:[indices 0-based], phrase, debut, fin } ou { erreur } */
  function resoudre(alineas, chemin) {
    var d = 0, f = alineas.length, phrase = null, info = [];
    var vus = [];
    for (var k = 0; k < (chemin || []).length; k++) {
      var el = chemin[k];
      if (el.type === "phrase") { phrase = el.ord; continue; }
      if (el.type === "début" || el.type === "fin") continue;
      if (el.type === "alinéa") {
        var n = f - d, idx = el.ord > 0 ? d + el.ord - 1 : f + el.ord;
        if (idx < d || idx >= f) return { erreur: "Le " + nomOrd(el.ord) + " alinéa" + (vus.length ? " du " + vus.join(" du ") : "") + " n'existe pas (" + n + " alinéa" + (n > 1 ? "s" : "") + ")." };
        d = idx; f = idx + 1; continue;
      }
      // subdivision : I, A, 1°, a
      var trouve = -1;
      for (var i = d; i < f; i++) { var mk = marqueurCode(alineas[i].replace(/^«\s*/, "")); if (mk && mk.niveau === el.type && egal(mk.val, el.val)) { trouve = i; break; } }
      if (trouve < 0) {
        // Légifrance colle parfois « I.-A.-1° » en tête d'un même alinéa
        for (i = d; i < f; i++) { if (new RegExp("(^|[-–—.\\s])" + echapperRe(el.val) + (el.type === "degre" ? "" : el.type === "minuscule" ? "\\s*\\)" : "\\s*\\.\\s*[-–—]")).test(alineas[i].slice(0, 30))) { trouve = i; break; } }
      }
      if (trouve < 0) return { erreur: "Subdivision « " + el.val + " »" + (vus.length ? " du " + vus.join(" du ") : "") + " introuvable dans l'article." };
      var fin = f, niv = NIVEAUX.indexOf(el.type);
      for (var j = trouve + 1; j < f; j++) { var mj = marqueurCode(alineas[j].replace(/^«\s*/, "")); if (mj && NIVEAUX.indexOf(mj.niveau) <= niv) { fin = j; break; } }
      d = trouve; f = fin; vus.unshift(el.val);
    }
    var idxs = []; for (var q = d; q < f; q++) idxs.push(q);
    return { idx: idxs, phrase: phrase, zone: vus.length ? "du " + vus.join(" du ") : null, finDeZone: f };
  }
  function egal(a, b) { return T.canon(a).replace(/\s+/g, " ").toLowerCase() === T.canon(b).replace(/\s+/g, " ").toLowerCase(); }
  function echapperRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function nomOrd(o) { return o === -1 ? "dernier" : o === -2 ? "avant-dernier" : o === 1 ? "premier" : o + "e"; }

  /* Contenu cité d'une loi (« … ») → texte du code (sans guillemets, sans « Art. N. – ») */
  function sansGuillemets(contenu) {
    return (contenu || []).map(function (t, i) {
      var s = T.canon(t).replace(/^«\s*/, "").replace(/\s*»\s*[;.]?\s*$/, "").replace(/\s*»\s*;\s*$/, "");
      if (i === 0) s = s.replace(/^Art\.\s*.+?\.\s*[–—]\s*/, "");
      return s;
    }).filter(function (s) { return s !== ""; });
  }

  /* Applique une modification (ops d'un même article) à son texte en vigueur. Renvoie le résultat du moteur niveau 1. */
  function appliquerCode(alineasEnVigueur, modification) {
    var alin = (alineasEnVigueur || []).map(T.canon);
    var article = { alineas: alin.map(function (t, i) { return { n: i + 1, texte: t }; }) };
    var ops = [], diag = [];
    (modification.ops || []).forEach(function (o) {
      var op = {}; for (var k in o) op[k] = o[k];
      if (op.contenu) op.contenu = sansGuillemets(op.contenu);
      if (op.action === "redigerArticle" || op.action === "supprimerArticle") { op.portee = { type: "article" }; ops.push(op); return; }
      var r = resoudre(alin, op.chemin || []);
      if (r.erreur) { diag.push({ niveau: "erreur", message: r.erreur, source: op.source }); return; }
      if (op.action === "insererAlineas") {
        var cible = op.finDeZone || !op.chemin.length ? r.idx[r.idx.length - 1] : (op.position === "avant" ? r.idx[0] : r.idx[r.idx.length - 1]);
        op.n = cible == null ? null : cible + 1;
      }
      op.portee = { type: "alineas", n: r.idx.map(function (i) { return i + 1; }), phrase: op.phrase || r.phrase };
      if (op.action === "redigerPhrase" && op._contenu && op.valeur == null) op.valeur = sansGuillemets(op._contenu.contenu).join(" ");
      if (op.attendu && op.contenu && op.attendu !== op.contenu.length) diag.push({ niveau: "alerte", message: "Le texte annonce " + op.attendu + " alinéa(s) et en rédige " + op.contenu.length + ".", source: op.source });
      ops.push(op);
    });
    var res = C.appliquer(article, { ops: ops, diag: diag, motion: false });
    if (modification.nature === "creation") {
      res.nouvelArticle = sansGuillemets((modification.ops[0] || {}).contenu || []);
      if (alin.length) diag.push({ niveau: "alerte", message: "L'article " + modification.article + " existe déjà : l'instruction le crée pourtant." });
    } else if (!alin.length) {
      diag.push({ niveau: "erreur", message: "L'article " + modification.article + " n'existe pas dans le droit en vigueur." });
    }
    res.niveau = C.niveauGlobal(res.diag, res);
    return res;
  }

  /* Références d'articles de codes et de lois citées (pour aller chercher leur texte) */
  function references(alineas) {
    var an = analyserLoi(alineas), out = [];
    an.modifications.forEach(function (m) {
      if (m.nature === "creation") return;
      out.push({ code: m.code, loi: m.loi, article: m.article, num: numeroApi(m.article || "") });
    });
    return out;
  }

  return { analyserLoi: analyserLoi, appliquerCode: appliquerCode, references: references, alineasCode: alineasCode, resoudre: resoudre, lireChemin: lireChemin,
    trouverCode: trouverCode, numeroApi: numeroApi, normaliserArticle: normaliserArticle, sansGuillemets: sansGuillemets, CODES: CODES };
});
