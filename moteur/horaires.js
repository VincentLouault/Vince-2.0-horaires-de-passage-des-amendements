/* Heures de passage des amendements : modèle de coût calibré sur l'historique, recalé en direct.
   Navigateur : window.AC_HORAIRES ; Node : require('./horaires'). */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique();
  else racine.AC_HORAIRES = fabrique();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* Minutes de séance par élément (calibrage de la session 2026-2027, remplacé par cadence.json quand il est publié) */
  var DEFAUT = {
    minutes: { article: 0.95, orateur: 4.6, amendement: 1.65, non_soutenu: 0.3, vote: 0.39 },
    dispersion: { q10: 0.64, q25: 0.83, q50: 1.0, q75: 1.3, q90: 1.5 }
  };
  var MIN = 60000;

  /* Déroulé à partir de liste_discussion.json (+ orateurs lus dans la page HTML).
     Renvoie { subdivisions:[…], amendements:[…] } dans l'ordre d'appel. */
  function deroule(json, orateurs) {
    var subs = [], ams = [], k = 0;
    (json && json.Subdivisions || []).forEach(function (sd, si) {
      var lib = String(sd.libelle_subdivision || "").replace(/ /g, " ");
      var estArticle = /^Article\s/i.test(lib) && !/^Article additionnel/i.test(lib);
      var parPos = {};
      (sd.Amendements || []).forEach(function (a) { var p = String(a.subpos || "0"); (parPos[p] = parPos[p] || []).push(a); });
      var positions = Object.keys(parPos).map(Number).sort(function (x, y) { return x - y; });
      if (!positions.length) positions = [0];
      positions.forEach(function (p) {
        var additionnel = p > 0;
        var s = { idx: subs.length, libelle: additionnel ? "Article additionnel après " + lib.replace(/^Article\s+/i, "l'article ").replace(/\s*\((Supprimé|appelé en priorité)\)/gi, "") : lib,
          signet: sd.signet, id: sd.id_subdivision, article: estArticle && !additionnel, orateurs: !additionnel && orateurs ? (orateurs[sd.id_subdivision] || orateurs[lib] || 0) : 0,
          division: !/^Article/i.test(lib), amendements: [] };
        (parPos[p] || []).forEach(function (a) {
          var sort = (a.sort || "").trim();
          var am = { k: k++, sub: s.idx, num: String(a.num || "").trim(), base: String(a.num || "").split(/\s/)[0], id: a.idAmendement, url: a.urlAmdt,
            auteur: (a.auteur || "").trim(), alinea: (a.libelleAlinea || "").trim(), sort: sort || null,
            dc: a.isDiscussionCommune === "true" && a.isDiscussionCommuneIsolee !== "true" ? a.idDiscussionCommune : null,
            ident: a.isIdentique === "true" ? a.idIdentique : null, sous: a.isSousAmendement === "true", pere: a.idAmendementPere && a.idAmendementPere !== "0" ? a.idAmendementPere : null,
            urlAuteur: a.urlAuteur || null };
          s.amendements.push(am); ams.push(am);
        });
        subs.push(s);
      });
    });
    return { subdivisions: subs, amendements: ams };
  }

  /* Temps de parole indiqué dans le dérouleur : « 5' », « 7 min », « 1 h 30 », « 1h » → minutes */
  function minutesParole(t) {
    var s = String(t || "").replace(/\u00a0/g, " ").toLowerCase(), h = s.match(/(\d+)\s*h(?:eures?)?\s*(\d+)?/), m;
    if (h) return +h[1] * 60 + (+h[2] || 0);
    if ((m = s.match(/(\d+)\s*(?:'|’|min)/))) { var sec = s.match(/(\d+)\s*(?:''|"|s\b)/); return +m[1] + (sec ? +sec[1] / 60 : 0); }
    return null;
  }
  /* Discussion générale (et autres prises de parole avant les articles) : orateurs inscrits et temps de parole */
  function discussionGenerale(html) {
    var out = [], i = String(html || "").indexOf('class="discussion-generale"');
    if (i < 0) return out;
    var bloc = html.slice(i, html.indexOf('class="subdivision-article"', i) > 0 ? html.indexOf('class="subdivision-article"', i) : i + 200000);
    var re = /<li class="item">([\s\S]*?)<\/li>/g, li;
    while ((li = re.exec(bloc))) {
      var cols = li[1].match(/<(p|div)\s+class="col[^"]*"[^>]*>[\s\S]*?<\/\1>/g) || [];
      var txt = cols.map(function (c) { return c.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\^/g, "").replace(/\s+/g, " ").trim(); });
      if (!txt[0] || /^Total\b/i.test(txt[0])) continue;
      out.push({ nom: txt[0], role: txt[1] || "", temps: txt[2] || "", minutes: minutesParole(txt[2]) });
    }
    return out;
  }

  /* Orateurs inscrits sur chaque article, lus dans la page HTML du dérouleur : { id_subdivision: nombre } */
  function orateursHtml(html) {
    var out = {}, parts = String(html || "").split(/class="subdivision-article"/);
    parts.slice(1).forEach(function (p) {
      var id = (p.match(/data-subid="(\d+)"/) || [])[1]; if (!id) return;
      var i = p.indexOf('data-subpos="0"'), seg = i >= 0 ? p.slice(i, i + 30000) : p.slice(0, 30000);
      var j = seg.indexOf("</ul>"); if (j > 0) seg = seg.slice(0, j);
      out[id] = (seg.match(/<li class="inbl mr4">/g) || []).length;
    });
    return out;
  }

  /* « Article 6 bis A (Supprimé) (appelé en priorité) » → « 6 bis a » ; « Article 1er » → « 1 » */
  function cleArticle(lib) {
    var s = String(lib || "").normalize("NFC").replace(/[\u00a0\u202f]/g, " ")
      .replace(/\((?:Supprimée?s?|Non modifié|appelé en priorité|précédemment réservé|suite|pour coordination|nouveau)\)/gi, "")
      .replace(/^Article\s+/i, "").replace(/\s+/g, " ").trim();
    s = s.replace(/^(\d+)\s*(?:er|re)\b/i, "$1").replace(/\s*\((?:annexe|tableau)\)\s*$/i, "");
    return s.toLowerCase();
  }
  /* Clé commune aux libellés du dérouleur et aux chapitres vidéo : « art:6 bis a », « add:6 » */
  function cleSubdivision(lib) {
    var s = String(lib || "").normalize("NFC").replace(/[\u00a0\u202f]/g, " ").replace(/[’']/g, "’");
    var add = s.match(/^Article additionnel (avant|après)\s+(?:l’article|Article)\s+(.+)$/i);
    return add ? "add:" + cleArticle(add[2]) : "art:" + cleArticle(s);
  }

  /* Coûts nominaux : T[i] = minutes nominales écoulées avant le début de l'amendement i ; Tsub[s] = début de la subdivision s */
  function couts(d, params) {
    // d.prealable : minutes de parole qui restent avant le premier article (discussion générale, motions…)
    var m = (params && params.minutes) || DEFAUT.minutes, t = d.prealable || 0, T = [], Tsub = [], fin = [];
    d.subdivisions.forEach(function (s) {
      Tsub[s.idx] = t;
      if (s.article) t += m.article + m.orateur * (s.orateurs || 0);
      var ams = s.amendements;
      ams.forEach(function (a, j) {
        T[a.k] = t;
        var ns = a.sort && /non soutenu/i.test(a.sort);
        t += ns ? m.non_soutenu : m.amendement * (a.sous ? 0.8 : 1);
        var g = a.dc || a.ident, suiv = ams[j + 1];
        if (!g || !suiv || (suiv.dc || suiv.ident) !== g) t += m.vote; // fin du groupe de vote
        fin[a.k] = t;
      });
      s.fin = t;
    });
    return { T: T, Tsub: Tsub, fin: fin, total: t };
  }

  /* Avance de « minutes » de séance à partir de t, en sautant les interruptions entre plages. */
  function avancer(t, minutes, plages) {
    if (!plages || !plages.length) return t + minutes * MIN;
    var reste = minutes * MIN;
    for (var i = 0; i < plages.length; i++) {
      var p = plages[i];
      if (p.b <= t) continue;
      var d = Math.max(p.a, t), dispo = p.b - d;
      if (reste <= dispo) return d + reste;
      reste -= dispo; t = p.b;
    }
    return Infinity; // au-delà des séances prévues
  }
  /* Minutes de séance entre deux instants (hors interruptions) */
  function ecart(t1, t2, plages) {
    if (!plages || !plages.length) return (t2 - t1) / MIN;
    var s = 0;
    plages.forEach(function (p) { var a = Math.max(p.a, t1), b = Math.min(p.b, t2); if (b > a) s += b - a; });
    return s / MIN;
  }

  /* Estimation.
     obs : [{ t, k (indice d'amendement), quoi: 'debut'|'fin', source }]  — « debut » : l'amendement k était en discussion à t
     (marqueur du Sénat, chapitre vidéo) ; « fin » : le sort de k est publié à t (fin de son vote).
     options : { maintenant, plages, params, facteurTexte, enDirect } */
  function estimer(d, obs, options) {
    options = options || {};
    var params = options.params || DEFAUT, disp = params.dispersion || DEFAUT.dispersion;
    var C = couts(d, params), now = options.maintenant || Date.now(), plages = options.plages || [];
    // Positions observées, en minutes nominales
    var pts = (obs || []).map(function (o) {
      var X = o.sub != null ? C.Tsub[o.sub] : o.quoi === "fin" ? C.fin[o.k] : C.T[o.k];
      return X == null ? null : { t: o.t, X: X, source: o.source, k: o.k };
    }).filter(Boolean).sort(function (a, b) { return a.t - b.t || a.X - b.X; });
    // Rythme en direct : paires successives de la séance du jour, sans retour en arrière, pondérées par leur récence
    var k0 = options.facteurTexte || 1, W0 = options.poidsInitial || 40, tau = (options.tau || 120) * MIN; // réglés par rejeu des séances (tests/grille.js)
    var sDt = 0, sDx = 0, nPaires = 0, minutesObs = 0;
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      if (now - b.t > 4 * 3600000) continue;
      var dx = b.X - a.X; if (dx <= 0.05) continue;
      var dt = ecart(a.t, b.t, plages); if (dt <= 0 || dt > 120) continue; // trou de relevé ou suspension longue
      var r = dt / dx; if (r > 6 || r < 0.08) continue; // aberrant (sorts saisis en bloc, marqueur rattrapé)
      var w = Math.exp(-(now - b.t) / tau);
      sDt += dt * w; sDx += dx * w; nPaires++; minutesObs += dx;
    }
    var k = (W0 * k0 + sDt) / (W0 + sDx);
    var poidsDirect = sDx / (W0 + sDx);
    // Point d'ancrage : dernière observation de la séance en cours
    var dernierExamine = -1; d.amendements.forEach(function (am) { if (am.sort) dernierExamine = Math.max(dernierExamine, am.k); });
    var ancre = pts.length ? pts[pts.length - 1] : null;
    var Xmin = dernierExamine >= 0 ? C.fin[dernierExamine] : 0;
    var X0, t0;
    if (ancre && now - ancre.t < 6 * 3600000 && ancre.X >= Xmin - 0.01) { X0 = ancre.X; t0 = ancre.t; }
    else { X0 = Xmin; t0 = options.debutSeance || now; }
    // Position actuelle : on progresse depuis l'ancre, sans dépasser le début de l'élément suivant non observé
    var prochain = null;
    for (var j = 0; j < d.amendements.length; j++) { var am2 = d.amendements[j]; if (!am2.sort && C.T[am2.k] >= X0 - 0.01) { prochain = am2; break; } }
    if (options.courant != null) { var cour = d.amendements[options.courant]; if (cour && !cour.sort) prochain = cour; }
    var depuis = t0 <= now ? ecart(t0, now, plages) / k : 0;
    var Xnow = X0 + depuis;
    if (prochain) Xnow = Math.min(Xnow, Math.max(X0, C.fin[prochain.k] - 0.05));
    var sk = Math.max(0.12, ((disp.q75 - disp.q25) / 1.35)) * Math.sqrt(W0 / (W0 + sDx)); // incertitude sur le rythme
    var res = { k: k, poidsDirect: poidsDirect, paires: nPaires, Xnow: Xnow, prochain: prochain ? prochain.k : null, total: C.total, amendements: [], subdivisions: [],
      rythmeHoraire: null, sigmaRythme: sk, ancre: ancre };
    // rythme affiché : amendements par heure au rythme estimé
    var nRest = d.amendements.filter(function (x) { return !x.sort; }).length, nomRest = Math.max(0, C.total - Xnow);
    // rythme affiché : amendements restants / durée prévue ; borné (le recalage ne doit jamais afficher de valeur absurde)
    res.rythmeHoraire = nomRest > 0 && nRest ? Math.min(120, Math.round(nRest / (nomRest * k / 60) * 10) / 10) : null;
    function heure(X) {
      var H = Math.max(0, X - Xnow), m = H * k;
      var sigma = Math.sqrt(Math.pow(sk * m, 2) + Math.pow(0.9, 2) * m + 1); // rythme + aléas propres à chaque amendement
      var c = avancer(now, m, plages);
      return { t: c, bas: avancer(now, Math.max(0, m - 1.28 * sigma), plages), haut: avancer(now, m + 1.28 * sigma, plages), minutes: m };
    }
    d.amendements.forEach(function (am) {
      if (am.sort) { res.amendements[am.k] = { passe: true }; return; }
      var h = heure(C.T[am.k]); h.enCours = prochain && am.k === prochain.k && Xnow >= C.T[am.k] - 0.01; res.amendements[am.k] = h;
    });
    d.subdivisions.forEach(function (s) { res.subdivisions[s.idx] = s.fin < Xnow - 0.01 ? { passe: true, t: now } : heure(Math.max(C.Tsub[s.idx], Xnow)); });
    if (d.prealable && Xnow < d.prealable) res.prealable = { debut: heure(Xnow), fin: heure(d.prealable) };
    return res;
  }

  /* Plages de séance d'après l'ordre du jour du Sénat (page /ordre-du-jour/ordre-du-jour.html), pour un texte donné.
     Même lecture que le Dérouleur « En Séance » : « À 14 h 30 et le soir », « À 10 h 30, à 14 h 30 et la nuit »… */
  var MOIS = { janvier: 0, fevrier: 1, mars: 2, avril: 3, mai: 4, juin: 5, juillet: 6, aout: 7, septembre: 8, octobre: 9, novembre: 10, decembre: 11 };
  function sansAccent(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function dateParis(y, mo, d, h, mi) {
    // Heure de Paris → instant (gère l'heure d'été)
    var guess = Date.UTC(y, mo, d, h, mi);
    var off = decalageParis(guess); return guess - off;
  }
  function decalageParis(t) {
    try {
      var f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      var p = {}; f.formatToParts(new Date(t)).forEach(function (x) { p[x.type] = x.value; });
      var loc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
      return loc - Math.floor(t / 60000) * 60000;
    } catch (e) { return 3600000; }
  }
  function entites(x) {
    return String(x || "").replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(+d); }).replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&eacute;/g, "é").replace(/&egrave;/g, "è").replace(/&agrave;/g, "à");
  }
  function plagesOdj(page, numero, session) {
    var plages = [];
    if (!page) return plages;
    page = entites(page);
    var motif = new RegExp("n°\\s*" + numero + "\\s*,\\s*" + String(session).replace("-", "\\s*-\\s*"));
    var blocs = String(page).split(/<div[^>]+class="[^"]*accordion-item/);
    blocs.forEach(function (b) {
      var h = b.match(/<h2[^>]*id="([^"]+)"/); if (!h) return;
      var m = sansAccent(h[1]).match(/_(\d{1,2})_([a-z]+)_(\d{4})$/); if (!m || !(m[2] in MOIS)) return;
      var y = +m[3], mo = MOIS[m[2]], d = +m[1];
      b.split(/<li[^>]+class="[^"]*timeline-item/).slice(1).forEach(function (it) {
        var txt = sansAccent(it.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " "));
        if (!motif.test(it.replace(/<[^>]+>/g, " ").replace(/&nbsp;| /g, " "))) return;
        if (/explications? de vote|scrutin public solennel/.test(txt) && !/suite/.test(txt)) return;
        var titre = (it.match(/class="[^"]*timeline-title[^"]*"[^>]*>([\s\S]*?)<\//) || [])[1] || "";
        titre = sansAccent(titre.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " "));
        var heures = [], rx = /(?:^|[^\d])(\d{1,2})\s*h(?:eures?)?\s*(\d{2})?/g, hm;
        while ((hm = rx.exec(titre))) heures.push(+hm[1] * 60 + (+hm[2] || 0));
        var apm = /apres-midi/.test(titre), soir = /soir/.test(titre), nuit = /nuit/.test(titre);
        var matin = heures.filter(function (x) { return x < 780; })[0], aprem = heures.filter(function (x) { return x >= 780 && x < 1200; })[0], tard = heures.filter(function (x) { return x >= 1200; })[0];
        function ajoute(a, z) { plages.push({ a: dateParis(y, mo, d, Math.floor(a / 60), a % 60), b: dateParis(y, mo, d, Math.floor(z / 60), z % 60) }); }
        if (matin !== undefined) ajoute(matin, 780);
        if (aprem !== undefined) ajoute(aprem, 1200); else if (apm) ajoute(870, 1200);
        if (tard !== undefined) ajoute(tard, nuit ? 1560 : 1440); else if (soir) ajoute(1290, nuit ? 1560 : 1440); else if (nuit) ajoute(1290, 1560);
      });
    });
    plages.sort(function (x, y) { return x.a - y.a; });
    // fusion des chevauchements
    var out = [];
    plages.forEach(function (p) { var d = out[out.length - 1]; if (d && p.a <= d.b) d.b = Math.max(d.b, p.b); else out.push({ a: p.a, b: p.b }); });
    return out;
  }
  /* Plages par défaut quand l'ordre du jour ne dit rien : 14 h 30 – 20 h et 21 h 30 – minuit, aujourd'hui et les jours suivants */
  function plagesDefaut(now, jours) {
    var out = [], d0 = new Date(now + decalageParis(now));
    for (var j = 0; j < (jours || 3); j++) {
      var y = d0.getUTCFullYear(), mo = d0.getUTCMonth(), d = d0.getUTCDate() + j;
      out.push({ a: dateParis(y, mo, d, 14, 30), b: dateParis(y, mo, d, 20, 0) });
      out.push({ a: dateParis(y, mo, d, 21, 30), b: dateParis(y, mo, d, 24, 0) });
    }
    return out;
  }

  return { DEFAUT: DEFAUT, deroule: deroule, orateursHtml: orateursHtml, discussionGenerale: discussionGenerale, minutesParole: minutesParole, cleArticle: cleArticle, cleSubdivision: cleSubdivision, couts: couts, estimer: estimer, avancer: avancer, ecart: ecart, plagesOdj: plagesOdj, plagesDefaut: plagesDefaut, decalageParis: decalageParis, dateParis: dateParis };
});
