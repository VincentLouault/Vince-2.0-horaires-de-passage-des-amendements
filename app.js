/* Heures de passage « En Séance » by Vince 2.0 — interface.
   Lit en direct l'application « En séance » du Sénat (CORS ouvert), l'ordre du jour, le sommaire des vidéos, et les données
   publiées par les Actions GitHub sur la branche « donnees » (journal de séance, cadence calibrée). */
(function () {
  "use strict";
  var T = window.AC_TEXTE, H = window.AC_HORAIRES;
  var SENAT = "https://www.senat.fr", VIDEOS = "https://videos.senat.fr/";
  var DEPOT = (function () {
    var m = location.hostname.match(/^([^.]+)\.github\.io$/), p = location.pathname.split("/").filter(Boolean)[0];
    return m && p ? m[1] + "/" + p : "VincentLouault/Vince-2.0-horaires-de-passage-des-amendements";
  })();
  var DONNEES = "https://raw.githubusercontent.com/" + DEPOT + "/donnees/";

  var S = { textes: [], texte: null, json: null, d: null, art: null, parCle: {}, disp: {}, csv: null, res: {}, codes: null, cadence: null,
    obs: [], courant: null, courantDepuis: null, plages: [], est: null, sel: null, onglet: "texte", comparaison: "commission", videoObs: [], lu: 0, mission: "" };

  /* ---------- utilitaires ---------- */
  function $(id) { return document.getElementById(id); }
  function h(tag, attrs, enfants) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "html") el.innerHTML = attrs[k]; else if (k === "text") el.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), attrs[k]); else if (attrs[k] != null && attrs[k] !== false) el.setAttribute(k, attrs[k]);
    });
    [].concat(enfants || []).forEach(function (c) { if (c == null || c === false) return; el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function vider(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function lire(url, opts) {
    opts = opts || {};
    return fetch(url + (opts.cache ? "" : (url.indexOf("?") < 0 ? "?" : "&") + "t=" + Math.floor(Date.now() / (opts.pas || 15000))), { cache: "no-store" }).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(r.status);
      if (opts.latin1) return r.arrayBuffer().then(function (b) { return new TextDecoder("windows-1252").decode(b); });
      return opts.json ? r.json() : r.text();
    });
  }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var FMT_H = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
  var FMT_J = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "short", day: "numeric", month: "short" });
  var FMT_D = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
  function hhmm(t) { return FMT_H.format(new Date(t)).replace(":", " h "); }
  function cleJourParis(t) { var p = {}; FMT_D.formatToParts(new Date(t)).forEach(function (x) { p[x.type] = x.value; }); return p.year + p.month + p.day; }
  function fourchette(a, b) {
    if (!isFinite(a) || !isFinite(b)) return "";
    var x = hhmm(a), y = hhmm(b);
    return x.slice(0, 2) === y.slice(0, 2) && cleJourParis(a) === cleJourParis(b) ? x + "–" + y.slice(5) : x + " – " + y;
  }
  function heureLisible(t, ref) {
    if (!isFinite(t)) return "après les séances prévues";
    var j = cleJourParis(t) !== cleJourParis(ref || Date.now()) ? FMT_J.format(new Date(t)) + " " : "";
    return j + hhmm(t);
  }
  function base(num) { return String(num || "").trim().split(/\s/)[0].toUpperCase(); }
  function jourSeance() { return cleJourParis(Date.now() - 6 * 3600000); }

  /* ---------- 1. Textes du jour ---------- */
  function textesDuJour(aaaammjj) {
    return lire(SENAT + "/enseance/textes/" + aaaammjj + ".html", { pas: 600000 }).then(function (page) {
      if (!page) return [];
      var out = {}, re = /href="[^"]*\/enseance\/(\d{4}-\d{4})\/(\d+)\/(liste_discussion(?:_\d+)?)\.html"[^>]*>([\s\S]*?)<\/a>/g, m;
      while ((m = re.exec(page))) {
        var titre = T.texteHtml(m[4]), cle = m[1] + "/" + m[2] + "/" + m[3];
        if (!out[cle]) out[cle] = { session: m[1], numero: m[2], ld: m[3], titre: "", jour: aaaammjj };
        if (!/Voir le d|Consulter/.test(titre) && titre.length > out[cle].titre.length) out[cle].titre = titre.replace(/^(Projet|Proposition) de loi( organique| constitutionnelle)?\s*:\s*/i, "");
      }
      return Object.keys(out).map(function (k) { return out[k]; });
    }, function () { return []; });
  }
  function chargerListeTextes() {
    var j = jourSeance(), jours = [j];
    for (var i = 1; i <= 6; i++) { var d = new Date(Date.UTC(+j.slice(0, 4), +j.slice(4, 6) - 1, +j.slice(6, 8) + i)); jours.push(d.toISOString().slice(0, 10).replace(/-/g, "")); }
    return Promise.all(jours.map(textesDuJour)).then(function (r) {
      var vus = {}, liste = [];
      r.forEach(function (ts, i) { ts.forEach(function (t) { var k = t.session + "/" + t.numero + "/" + t.ld; if (vus[k]) return; vus[k] = 1; t.aujourdhui = i === 0; liste.push(t); }); });
      S.textes = liste;
      remplirChoix();
      return liste;
    });
  }
  function libelleJour(aaaammjj) { return FMT_J.format(new Date(Date.UTC(+aaaammjj.slice(0, 4), +aaaammjj.slice(4, 6) - 1, +aaaammjj.slice(6, 8), 12))); }
  function remplirChoix() { dessinerCalendrier(); }

  /* ---------- Calendrier des séances (comme le Dérouleur « En Séance ») ---------- */
  var MOISC = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  S.cal = { jours: {}, lus: {}, mois: null };
  function cleJ(y, m, d) { return y + String(m + 1).padStart(2, "0") + String(d).padStart(2, "0"); }
  function anSession() { var j = jourSeance(), y = +j.slice(0, 4), m = +j.slice(4, 6) - 1; return m >= 9 ? y : y - 1; }
  /* Textes de chaque jour du mois affiché (pages « En séance » du Sénat ; les jours passés depuis plus de 3 jours sont gardés sur l'appareil) */
  function chargerMois(y, m) {
    var auj = jourSeance(), nbj = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), file = [];
    for (var d = 1; d <= nbj; d++) {
      var k = cleJ(y, m, d); if (S.cal.lus[k]) continue;
      var stable = k < cleJourParis(Date.now() - 3 * 86400000), c = stable ? lsGet("ac.jour." + k, null) : null;
      if (c) { S.cal.jours[k] = c; S.cal.lus[k] = 1; continue; }
      if (k > cleJourParis(Date.now() + 21 * 86400000)) { S.cal.lus[k] = 1; continue; }
      file.push({ k: k, stable: stable });
    }
    var pos = 0;
    function suivant() {
      if (pos >= file.length) return Promise.resolve();
      var f = file[pos++];
      return textesDuJour(f.k).then(function (tx) { S.cal.jours[f.k] = tx; S.cal.lus[f.k] = 1; if (f.stable) lsSet("ac.jour." + f.k, tx); return suivant(); });
    }
    var fils = []; for (var i = 0; i < 8; i++) fils.push(suivant());
    return Promise.all(fils).then(dessinerCalendrier);
  }
  function dessinerCalendrier() {
    var v = $("rub-venir"); if (!v) return;
    var auj = jourSeance(), an = anSession();
    if (!S.cal.mois) S.cal.mois = { y: +auj.slice(0, 4), m: +auj.slice(4, 6) - 1 };
    S.textes.forEach(function (t) { var k = t.jour; if (!S.cal.jours[k]) S.cal.jours[k] = []; if (!S.cal.jours[k].some(function (x) { return x.session === t.session && x.numero === t.numero && x.ld === t.ld; })) S.cal.jours[k].push(t); });
    var cy = S.cal.mois.y, cm = S.cal.mois.m, premier = an * 12 + 9, dernier = (an + 1) * 12 + 5, idx = cy * 12 + cm;
    function decaler(n) { var k2 = idx + n; if (k2 < premier || k2 > dernier) return; S.cal.mois = { y: Math.floor(k2 / 12), m: k2 % 12 }; dessinerCalendrier(); chargerMois(S.cal.mois.y, S.cal.mois.m); }
    vider(v);
    var tete = h("div", { class: "cal-tete" }, [
      h("span", { class: "cal-titre" }, "Calendrier des séances"),
      h("button", { type: "button", class: "cal-nav", "aria-label": "Mois précédent", disabled: idx <= premier ? "" : null, onclick: function () { decaler(-1); } }, "‹"),
      h("span", { class: "cal-mois" }, MOISC[cm].charAt(0).toUpperCase() + MOISC[cm].slice(1) + " " + cy),
      h("button", { type: "button", class: "cal-nav", "aria-label": "Mois suivant", disabled: idx >= dernier ? "" : null, onclick: function () { decaler(1); } }, "›"),
      (cy * 12 + cm !== +auj.slice(0, 4) * 12 + +auj.slice(4, 6) - 1) ? h("button", { type: "button", class: "cal-auj", onclick: function () { S.cal.mois = null; dessinerCalendrier(); } }, "Aujourd'hui") : null,
      !S.suiviAuto ? h("button", { type: "button", class: "tv-retour", title: "Revenir au texte en séance", onclick: revenirAuDirect }, "↩ Revenir au direct") : null]);
    v.appendChild(tete);
    var grille = h("div", { class: "cal-grille" });
    ["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"].forEach(function (x) { grille.appendChild(h("span", { class: "cal-js" }, x)); });
    var decal0 = (new Date(Date.UTC(cy, cm, 1)).getUTCDay() + 6) % 7, nbj = new Date(Date.UTC(cy, cm + 1, 0)).getUTCDate();
    for (var e0 = 0; e0 < decal0; e0++) grille.appendChild(h("span", { class: "cal-vide" }));
    for (var d = 1; d <= nbj; d++) {
      var k = cleJ(cy, cm, d), tx = S.cal.jours[k] || [];
      if (!tx.length) { grille.appendChild(h("span", { class: "cal-j" + (k === auj ? " auj" : "") }, h("span", { class: "cal-num" }, String(d)))); continue; }
      var etat = k < auj ? "passe" : k === auj ? "auj" : "futur";
      var affiche = S.texte && tx.some(function (t) { return t.session === S.texte.session && t.numero === S.texte.numero && t.ld === S.texte.ld; });
      var nTx = {}; tx.forEach(function (t) { nTx[t.session + t.numero] = 1; });
      grille.appendChild(h("button", { type: "button", class: "cal-j seance " + etat + (affiche ? " affiche" : ""), title: "Voir les textes de ce jour", onclick: (function (k2, d2) { return function () { ouvrirJour(k2, d2); }; })(k, d) },
        [h("span", { class: "cal-num" }, String(d)), h("span", { class: "cal-pts" }, Object.keys(nTx).slice(0, 3).map(function () { return h("i"); }))]));
    }
    v.appendChild(grille);
    var lecture = false; for (var dd = 1; dd <= nbj; dd++) if (!S.cal.lus[cleJ(cy, cm, dd)]) lecture = true;
    tete.appendChild(h("p", { class: "cal-leg" }, [h("i", { class: "lg passe" }), "examiné", h("i", { class: "lg auj" }), "aujourd'hui", h("i", { class: "lg futur" }), "à venir", h("i", { class: "lg affiche" }), "texte affiché", lecture ? h("span", { class: "cal-charge" }, " · lecture des jours…") : null]));
    if (lecture && !S.cal.enLecture) { S.cal.enLecture = true; chargerMois(cy, cm).then(function () { S.cal.enLecture = false; }); }
  }
  function revenirAuDirect() { S.suiviAuto = true; fermerModale(); texteEnSeance().then(function (t) { if (t) ouvrir(t, true); else dessinerCalendrier(); }); }
  function fermerModale() { var m = $("modale-scrutin"); if (m) m.remove(); document.documentElement.classList.remove("porte-ouverte"); document.removeEventListener("keydown", echapModale); }
  function echapModale(e) { if (e.key === "Escape") fermerModale(); }
  function ouvrirJour(k, d) {
    fermerModale();
    var auj = jourSeance(), tx = S.cal.jours[k] || [], cy = S.cal.mois.y, cm = S.cal.mois.m, dt = new Date(Date.UTC(cy, cm, d));
    var lib = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"][dt.getUTCDay()] + " " + d + (d === 1 ? "er" : "") + " " + MOISC[cm] + " " + cy;
    var corps = h("div", { class: "cal-liste" });
    tx.forEach(function (t) {
      var actif = S.texte && t.session === S.texte.session && t.numero === S.texte.numero && t.ld === S.texte.ld;
      var nb = h("span", { class: "cal-nb" }, "… amendements");
      lire(SENAT + "/enseance/" + t.session + "/" + t.numero + "/" + t.ld + ".json", { json: true, pas: 60000 }).then(function (j) {
        var n = 0, r = 0; (j && j.Subdivisions || []).forEach(function (sd) { (sd.Amendements || []).forEach(function (a) { n++; if (!a.sort) r++; }); });
        var l = n === 0 ? "aucun amendement" : n + " amendement" + (n > 1 ? "s" : "");
        if (k >= auj && n) l += r ? (r < n ? " · " + r + " restant" + (r > 1 ? "s" : "") + " à examiner" : " à examiner") : " · tous examinés";
        nb.textContent = l;
      }, function () { nb.textContent = "amendements : non disponible"; });
      var nomPartie = h("span", null, t.ld !== "liste_discussion" ? " – " + (t.mission || "…") : "");
      if (t.ld !== "liste_discussion" && !t.mission) missionDe(t).then(function (m) { nomPartie.textContent = " – " + (m || "partie " + t.ld.replace("liste_discussion_", "")); });
      corps.appendChild(h("button", { type: "button", class: "cal-txt" + (actif ? " affiche" : ""), onclick: function () {
        fermerModale(); S.suiviAuto = false; t.aujourdhui = k === auj; window.scrollTo({ top: 0, behavior: "smooth" }); ouvrir(t);
      } }, [h("span", { class: "l-titre" }, [t.titre || "Texte n° " + t.numero, nomPartie, actif ? h("span", { class: "tv-affiche" }, "affiché") : null]),
        h("span", { class: "l-sous" }, ["n° " + t.numero + " (" + t.session + ") · ", nb, " · voir les heures de passage →"])]));
    });
    if (!tx.length) corps.appendChild(h("p", { class: "vide" }, "Aucun texte publié pour ce jour."));
    var carte = h("div", { class: "scr-carte cal-carte", role: "dialog", "aria-modal": "true", "aria-label": "Séance du " + lib, onclick: function (e) { e.stopPropagation(); } }, [
      h("button", { type: "button", class: "scr-fermer", "aria-label": "Fermer", onclick: fermerModale }, "×"),
      h("div", { class: "scr-tete" }, [h("span", { class: "scr-badge cal-badge " + (k < auj ? "passe" : k === auj ? "auj" : "futur") }, k < auj ? "Séance passée" : k === auj ? "Aujourd'hui" : "Séance à venir"), h("span", { class: "scr-jour" }, lib.charAt(0).toUpperCase() + lib.slice(1))]),
      h("p", { class: "cal-note" }, "Textes inscrits ce jour dans « En séance ». Un clic affiche leurs heures de passage."),
      corps]);
    document.body.appendChild(h("div", { class: "modale-scrutin", id: "modale-scrutin", onclick: fermerModale }, carte));
    document.documentElement.classList.add("porte-ouverte"); document.addEventListener("keydown", echapModale);
  }

  /* Texte réellement en séance : le sommaire de la vidéo du direct a le dernier mot. */
  function texteEnSeance() {
    var auj = S.textes.filter(function (t) { return t.aujourdhui; });
    if (!auj.length) return Promise.resolve(S.textes[0] || null);
    return lire(VIDEOS + "senat_lives.json", { json: true, pas: 25000 }).then(function (lives) {
      var ids = Object.keys(lives || {}).map(function (k) { return lives[k]; }).filter(function (l) { return /Séance publique/i.test(l.title || ""); });
      if (!ids.length) return null;
      var url = (ids[0].url || "").replace(/^\//, "");
      return lire(VIDEOS + "Datas/senat/" + url + "/content/data.nvs", { pas: 25000 }).then(function (x) {
        var titres = [], re = /<chapter id="\d+" label="([^"]*)"\s*>\s*(?:<metadata[^>]*>\s*)*?[\s\S]*?name="type" value="TI"/g, m;
        String(x || "").replace(/<chapter id="\d+" label="([^"]*)"[\s\S]*?name="type" value="(\w+)"/g, function (_, l, ty) { if (ty === "TI") titres.push(T.decoder(l)); return _; });
        for (var i = titres.length - 1; i >= 0; i--) {
          var mots = motsDe(titres[i]); if (mots.length < 2) continue;
          var best = null, score = 0;
          auj.forEach(function (t) { var s = motsDe(t.titre + " " + (t.mission || "")).filter(function (w) { return mots.indexOf(w) >= 0; }).length; if (s > score) { score = s; best = t; } });
          if (best && score >= 2) { S.titreDirect = titres[i]; return best; }
        }
        return null;
      });
    }).catch(function () { return null; }).then(function (t) { return partieEnCours(t || auj[0], auj); });
  }
  /* Nom de la mission (lois de finances), lu dans la page du dérouleur ; gardé en mémoire */
  S.missions = lsGet("ac.missions", {});
  function missionDe(t) {
    var cle = t.session + "/" + t.numero + "/" + t.ld;
    if (t.ld === "liste_discussion") return Promise.resolve("");
    if (S.missions[cle]) { t.mission = S.missions[cle]; return Promise.resolve(S.missions[cle]); }
    return lire(SENAT + "/enseance/" + t.session + "/" + t.numero + "/" + t.ld + ".html", { pas: 3600000 }).then(function (html) {
      var plat = T.canon(String(html || "").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " "));
      var mm = plat.match(/(Seconde partie|Première partie)\s+(.{3,160}?)\s+(1ère lecture|Nouvelle lecture|\d+e lecture|Lecture définitive)/);
      var m = mm ? mm[2] : "";
      if (m) { S.missions[cle] = m; t.mission = m; lsSet("ac.missions", S.missions); }
      return m;
    }, function () { return ""; });
  }
  /* Loi de finances : un dérouleur par mission. On retient la mission en cours d'examen (déjà entamée, pas finie),
     sinon la première de l'ordre du jour qui reste à examiner. */
  function partieEnCours(t, auj) {
    if (!t) return Promise.resolve(null);
    var parts = auj.filter(function (x) { return x.session === t.session && x.numero === t.numero; });
    if (parts.length < 2) return Promise.resolve(t);
    var titre = S.titreDirect || "";
    return Promise.all(parts.map(function (x) {
      return Promise.all([lire(SENAT + "/enseance/" + x.session + "/" + x.numero + "/" + x.ld + ".json", { json: true, pas: 25000 }), missionDe(x)]).then(function (rr) {
        var j = rr[0], n = 0, ex = 0; (j && j.Subdivisions || []).forEach(function (sd) { (sd.Amendements || []).forEach(function (a) { n++; if (a.sort) ex++; }); });
        return { t: x, n: n, ex: ex, mission: rr[1] };
      }, function () { return { t: x, n: 0, ex: 0, mission: "" }; });
    })).then(function (r) {
      // Le sommaire du direct nomme la mission en discussion : il a le dernier mot.
      var mt = motsDe(titre.replace(/Projet de loi de finances[^|]*/i, ""));
      var parSommaire = null, meilleur = 0;
      r.forEach(function (x) { var sc = motsDe(x.mission).filter(function (w) { return mt.indexOf(w) >= 0; }).length; if (sc > meilleur) { meilleur = sc; parSommaire = x; } });
      if (parSommaire) return parSommaire.t;
      var entame = r.filter(function (x) { return x.ex > 0 && x.ex < x.n; })[0];
      var reste = r.filter(function (x) { return x.ex < x.n; })[0];
      return (entame || reste || r[r.length - 1]).t;
    });
  }
  function motsDe(s) { return (T.canon(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[a-z]{4,}/g) || []).filter(function (w) { return ["projet", "proposition", "pour", "discussion", "articles", "generale", "seance", "suite", "dans", "avec"].indexOf(w) < 0; }); }

  /* ---------- 2. Chargement d'un texte ---------- */
  function ouvrir(t, auto) {
    S.listeOk = false; S.centre = false; S.texte = t; S.json = null; S.d = null; S.obs = []; S.courant = null; S.sel = null; S.est = null; S.mission = "";
    var q = "?texte=" + t.session + "/" + t.numero + (t.ld !== "liste_discussion" ? "&partie=" + t.ld.replace("liste_discussion_", "") : "");
    history.replaceState(null, "", (auto ? location.pathname : q) + location.hash);
    remplirChoix();
    messageTable("Lecture du dérouleur du Sénat…");
    var b = SENAT + "/enseance/" + t.session + "/" + t.numero + "/";
    return Promise.all([
      lire(b + t.ld + ".json", { json: true }),
      lire(b + t.ld + ".html").catch(function () { return ""; }),
      lire(DONNEES + "cadence.json", { json: true, pas: 3600000 }).catch(function () { return null; })
    ]).then(function (r) {
      if (!r[0]) throw new Error("Dérouleur introuvable pour ce texte.");
      S.json = r[0];
      var html = r[1] || "";
      S.d = H.deroule(r[0], H.orateursHtml(html));
      S.dg = H.discussionGenerale(html); S.dgFaits = {}; S.dgArticles = false;
      var pm = html.match(/<p class="big font-aleo[^"]*">\s*((?:Mission|Compte spécial|Comptes spéciaux|Budget annexe)[^<]*?)\s*<\/p>/);
      if (pm) { S.mission = T.canon(pm[1]); t.mission = S.mission; }
      appliquerGroupes(); completerGroupes();
      var plat = T.canon(html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " "));
      var mm = plat.match(/(Seconde partie|Première partie)\s+(.{3,160}?)\s+(1ère lecture|Nouvelle lecture|\d+e lecture|Lecture définitive)/);
      if (mm && !S.mission) { S.mission = mm[2]; t.mission = mm[2]; }
      S.cadence = r[2] && r[2].minutes ? r[2] : H.DEFAUT;
      var ig = r[0].info_generales || {};
      t.titre = t.titre || ig.intituleLoi; t.lecture = ig.lecture; t.idtxt = ig.idtxt;
      remplirChoix();
      S.titreAff = (ig.intituleLoi || t.titre || "Texte n° " + t.numero).replace(/^(Projet|Proposition) de loi( organique)?\s*:\s*/i, "") + (S.mission ? " – " + S.mission : "");
      S.sousAff = [ig.natureLoi, ig.lecture, "n° " + t.numero + " (" + t.session + ")"].filter(Boolean).join(" · ");
      document.title = "Vince 2.0 · " + S.titreAff;
      $("lien-live").href = SENAT + "/enseance/" + t.session + "/" + t.numero + "/" + t.ld + ".html";
      remplirArticles();
      // observations : celles de l'appareil, puis le journal publié par l'Action
      S.obs = lsGet("ac.obs." + cleTexte(), []).filter(function (o) { return Date.now() - o.t < 3 * 86400000; });
      dessinerListe();
      return Promise.all([majDirect(true), lireJournal(), majVideo(), majPlages()]).then(calculer);
    }).catch(function (e) {
      messageTable("Impossible de charger ce texte : " + e.message);
    });
  }
  function cleTexte() { return S.texte.session + "-" + S.texte.numero + (S.texte.ld !== "liste_discussion" ? "-" + S.texte.ld.replace("liste_discussion_", "") : ""); }
  function trouverNum(n) {
    // le marqueur du Sénat omet parfois le préfixe de partie des lois de finances (« 2821 » pour « II-2821 »)
    var b0 = base(n), court = b0.replace(/^[IV]+-/, "");
    return S.d && (S.d.amendements.filter(function (a) { return base(a.num) === b0; })[0] || S.d.amendements.filter(function (a) { return base(a.num).replace(/^[IV]+-/, "") === court; })[0]);
  }

  /* ---------- 4. Direct : marqueur, sorts, vidéo, plages ---------- */
  function noterObs(o) {
    S.obs.push(o);
    S.obs = S.obs.filter(function (x) { return Date.now() - x.t < 3 * 86400000; }).slice(-1500);
    lsSet("ac.obs." + cleTexte(), S.obs);
  }
  function majDirect(premier) {
    if (!S.texte) return Promise.resolve();
    var t = S.texte, b = SENAT + "/enseance/" + t.session + "/" + t.numero + "/";
    var pj = lire(b + t.ld + ".json", { json: true }).then(function (j) {
      if (!j || !S.d) return;
      var anciens = {}; S.d.amendements.forEach(function (a) { anciens[a.id] = a.sort; });
      var nv = H.deroule(j, null), now = Date.now(), change = false;
      // garder les orateurs lus au chargement
      nv.subdivisions.forEach(function (s, i) { var v = S.d.subdivisions[i]; if (v && v.libelle === s.libelle) s.orateurs = v.orateurs; });
      nv.amendements.forEach(function (a) {
        if (a.sort && !anciens[a.id] && !premier) { noterObs({ t: now, num: a.num, quoi: "fin", source: "sort" }); change = true; }
        if ((anciens[a.id] || null) !== (a.sort || null)) change = true;
      });
      if (nv.amendements.length !== S.d.amendements.length) change = true;
      S.json = j; S.d = nv;
      if (change && !premier) dessinerListe();
    }).catch(function () {});
    var pc = t.idtxt || (S.json && (S.json.info_generales || {}).idtxt) ? lire(b + "modifs/amd_courant_" + (t.idtxt || S.json.info_generales.idtxt) + ".txt", { pas: 10000 }).then(function (x) {
      var n = x ? x.replace(/\s+/g, " ").trim() : null;
      if (n && !/^[0-9A-Za-z .-]{1,30}$/.test(n)) n = null;
      if (n !== S.courant) {
        var vu = lsGet("ac.courant." + cleTexte(), null);
        if (n && S.courant !== null && !premier) noterObs({ t: Date.now(), num: n, quoi: "debut", source: "marqueur" });
        else if (n && premier && (!vu || vu.n !== n)) { /* marqueur déjà présent à l'ouverture : son heure de début est inconnue */ }
        if (!premier) S.relister = true;
        S.courant = n;
        // heure de début connue seulement si on a vu le marqueur changer (sur cet appareil ou dans le journal)
        S.courantDepuis = vu && vu.n === n ? vu.t : premier ? null : Date.now();
        if (S.courantDepuis) lsSet("ac.courant." + cleTexte(), { n: n, t: S.courantDepuis });
      }
    }).catch(function () {}) : Promise.resolve();
    S.lu = Date.now();
    return Promise.all([pj, pc]);
  }
  function lireJournal() {
    return lire(DONNEES + "journal/" + cleTexte() + ".json", { json: true, pas: 25000 }).then(function (j) {
      S.journal = j;
    }).catch(function () { S.journal = null; });
  }
  /* Chapitres « article » des vidéos du jour : début horodaté de chaque article */
  function majVideo() {
    if (!S.d || !S.texte || !S.texte.aujourdhui) return Promise.resolve();
    return lire(VIDEOS + "senat_lives.json", { json: true, pas: 25000 }).then(function (lives) {
      var l = Object.keys(lives || {}).map(function (k) { return lives[k]; }).filter(function (x) { return /Séance publique/i.test(x.title || ""); });
      return Promise.all(l.map(function (x) {
        var id = (x.url || "").replace(/^\//, "");
        return Promise.all([lire(VIDEOS + "Datas/senat/" + id + "/content/data.nvs", { pas: 25000 }), lire(VIDEOS + "Datas/senat/" + id + "/content/liveplayer.nvs", { pas: 25000 })]);
      }));
    }).then(function (r) {
      var obs = [];
      (r || []).forEach(function (p) {
        var d = p[0] || "", lp = p[1] || "", st = +((lp.match(/starttime="(\d+)"/) || [])[1] || 0); if (!st) return;
        var tc = {}; lp.replace(/<synchro nid="\d+" id="(\d+)" timecode="(\d+)"/g, function (_, id, t) { tc[id] = +t; return _; });
        var dansTexte = false, dansDG = false, mt = motsDe(S.texte.titre + " " + (S.mission || ""));
        d.replace(/<chapter id="(\d+)" label="([^"]*)"[\s\S]*?name="type" value="(\w+)"/g, function (_, id, lab, ty) {
          lab = T.decoder(lab);
          if (ty === "TI" && /\(Discussion|Explications de vote|Vote sur l|^Projet de loi|^Proposition de loi/.test(lab)) {
            var m2 = motsDe(lab.split("(")[0]);
            var ceTexte = m2.filter(function (w) { return mt.indexOf(w) >= 0; }).length >= Math.min(2, m2.length);
            // loi de finances : le chapitre doit nommer la mission affichée
            if (ceTexte && S.mission) { var mm2 = motsDe(S.mission.replace(/^(Mission|Compte spécial|Comptes spéciaux|Budget annexe)\s*/i, "")); ceTexte = mm2.filter(function (w) { return m2.indexOf(w) >= 0; }).length >= Math.min(2, mm2.length); }
            dansTexte = ceTexte && !/Discussion générale|Explications de vote|Vote sur l/.test(lab);
            dansDG = ceTexte && /Discussion générale|Examen des crédits/.test(lab);
            if (dansTexte && /Discussion des articles/.test(lab)) S.dgArticles = true;
          }
          // orateurs de la discussion générale déjà passés à la tribune (sommaire du direct)
          if (ty === "IN" && dansDG) { var f = famSen(lab); if (f) S.dgFaits[f] = st * 1000 + (tc[id] || 0); }
          if (ty === "AR" && dansTexte && tc[id] != null) { var s = subdivisionDe(lab); if (s != null) obs.push({ t: st * 1000 + tc[id], sub: s, source: "vidéo" }); }
          return _;
        });
      });
      S.videoObs = obs;
    }).catch(function () {});
  }
  function cleSub(lib) { return H.cleSubdivision(lib); }
  function subdivisionDe(lab) { var k = cleSub(lab); var s = S.d.subdivisions.filter(function (x) { return cleSub(x.libelle) === k; })[0]; return s ? s.idx : null; }
  function majPlages() {
    return lire(SENAT + "/ordre-du-jour/ordre-du-jour.html", { pas: 600000 }).then(function (p) {
      var pl = H.plagesOdj(p, S.texte.numero, S.texte.session);
      S.plagesSource = pl.length ? "ordre du jour" : "horaires habituels";
      S.plages = pl.length ? pl : H.plagesDefaut(Date.now(), 4);
    }).catch(function () { S.plages = H.plagesDefaut(Date.now(), 4); S.plagesSource = "horaires habituels"; });
  }

  /* ---------- 5. Heures de passage ---------- */
  function observations() {
    var parNum = {}; S.d.amendements.forEach(function (a) { parNum[base(a.num)] = a.k; });
    var out = [];
    function ajouter(t, num, quoi, source) { var k = parNum[base(num)]; if (k == null) { var am = trouverNum(num); if (am) k = am.k; } if (k != null) out.push({ t: t, k: k, quoi: quoi, source: source }); }
    (S.journal && S.journal.evenements || []).forEach(function (e) {
      if (e.type === "courant") ajouter(e.t, e.num, "debut", "journal");
      if (e.type === "sort") (e.nums || []).forEach(function (n) { ajouter(e.t, n, "fin", "journal"); });
    });
    S.obs.forEach(function (o) { ajouter(o.t, o.num, o.quoi, o.source); });
    S.videoObs.forEach(function (o) { out.push(o); });
    // un relevé de sort ne vaut que si le sort a été publié depuis moins de 3 min de la précédente publication (sinon saisie groupée)
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }
  /* Temps de parole restant avant le premier article : orateurs de la discussion générale pas encore passés
     (d'après le sommaire du direct), ministre compris ; rien dès que les articles ou les amendements ont commencé. */
  function famSen(s) { var m = String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[A-Z][A-Z'’-]+(?:\s+[A-Z][A-Z'’-]+)*/g) || []; m = m.filter(function (x) { return !/^(MM?E?S?|M)$/.test(x); }); return m.length ? m[0] : ""; }
  function tempsAvantArticles() {
    if (!S.dg || !S.dg.length || S.dgArticles || S.d.amendements.some(function (a) { return a.sort; }) || S.courant && trouverNum(S.courant)) { S.dgReste = null; return 0; }
    var reste = 0, n = 0;
    S.dg.forEach(function (o) {
      if (S.dgFaits && S.dgFaits[famSen(o.nom)]) return;
      n++; reste += o.minutes != null ? o.minutes : /ministre|secr[ée]taire d'[ée]tat|gouvernement/i.test(o.role) ? 10 : 5;
    });
    if (!S.dg.some(function (o) { return /ministre|secr[ée]taire d'[ée]tat/i.test(o.role); })) reste += 10; // réponse du Gouvernement
    S.dgReste = { orateurs: n, minutes: reste };
    return reste * 1.1; // passages au pupitre, rappels au règlement
  }
  function calculer() {
    if (!S.d) return;
    var obs = observations(), courant = S.courant ? trouverNum(S.courant) : null;
    var f = S.cadence && S.cadence.facteurs_textes ? S.cadence.facteurs_textes[S.texte.session + "/" + S.texte.numero] : null;
    // l'heure du marqueur actuel : connue si on l'a vu changer (appareil ou journal)
    var deb = courant ? obs.filter(function (o) { return o.k === courant.k && o.quoi === "debut"; }).pop() : null;
    if (courant && !deb && S.courantDepuis && Date.now() - S.courantDepuis < 4 * 3600000 && obs.length) obs.push({ t: S.courantDepuis, k: courant.k, quoi: "debut", source: "marqueur" });
    S.d.prealable = tempsAvantArticles();
    S.est = H.estimer(S.d, obs, { params: S.cadence, plages: S.plages, facteurTexte: f || 1, courant: courant ? courant.k : null });
    S.est.obsUtiles = obs.length;
    if (!S.listeOk || S.relister) { S.listeOk = true; S.relister = false; dessinerListe(); }
    dessinerDirect();
    dessinerHeures();
    rendreSuivi();
    verifierAlertes();
  }


  /* ---------- 6. Rubriques du haut (forme du Dérouleur « En Séance ») ---------- */
  function messageTable(msg) { vider($("der-body")).appendChild(h("tr", null, h("td", { colspan: 6, class: "vide" }, msg))); }
  function remplirArticles() {
    var sa = vider($("f-article")); sa.appendChild(h("option", { value: "" }, "Tous les articles"));
    S.d.subdivisions.forEach(function (s) { if (s.amendements.length) sa.appendChild(h("option", { value: String(s.idx) }, s.libelle.replace(/\s*\(appelé en priorité\)/, "") + " (" + s.amendements.length + ")")); });
  }
  function kpi(lab, val, sub, cls) { return h("div", { class: "kpi" + (cls ? " " + cls : "") }, [h("div", { class: "lab" }, lab), h("div", { class: "val" + (cls && /petit/.test(cls) ? " small" : "") }, val), h("div", { class: "sub" }, sub)]); }
  function enCoursAm() { var c = S.courant ? trouverNum(S.courant) : null; if (c && !c.sort) return c; var k = S.est && S.est.prochain; return k != null ? S.d.amendements[k] : null; }
  function enDirect() { return !!(S.texte && S.texte.aujourdhui && S.courantDepuis && Date.now() - S.courantDepuis < 3 * 3600000); }
  function dessinerDirect() {
    var d = S.d, e = S.est; if (!d || !e) return;
    var tot = d.amendements.length, ex = d.amendements.filter(function (a) { return a.sort; }).length, toutVu = tot && ex === tot;
    var vif = enDirect() && !toutVu;
    var rc = vider($("rub-cours")), c = S.courant ? trouverNum(S.courant) : null;
    rc.appendChild(h("p", { class: "t-titre" }, [vif ? h("span", { class: "badge-live" }, "En séance") : toutVu ? h("span", { class: "badge-fin" }, "Examiné") : null, S.titreAff || ""]));
    rc.appendChild(h("p", { class: "t-sous" }, S.sousAff || ""));
    rc.appendChild(h("p", { class: "t-etat" }, c ? [toutVu ? "Dernier amendement appelé : " : "Amendement en discussion : ", h("b", null, "n° " + c.num), " – " + c.auteur + (S.courantDepuis && !toutVu ? " (depuis " + hhmm(S.courantDepuis) + ")" : "")] :
      S.courant ? "Le marqueur de la séance désigne un amendement d'une autre partie du texte." : "Le Sénat n'a pas encore publié de marqueur pour ce texte."));
    var k = vider($("kpis")), amh = e.rythmeHoraire, pd = Math.round(e.poidsDirect * 100);
    k.appendChild(kpi("Amendements", String(tot), ex + " examinés · " + (tot - ex) + " à venir"));
    var pro = enCoursAm(), hp = pro && e.amendements[pro.k];
    k.appendChild(kpi(vif ? "En discussion" : "Prochain amendement", pro ? "n° " + pro.num : "—", pro ? pro.auteur + (hp && !hp.passe && !vif ? " · vers " + heureLisible(hp.t) : "") : (toutVu ? "Tous les amendements sont examinés" : ""), "petit"));
    k.appendChild(kpi("Rythme prévu", amh ? String(amh).replace(".", ",") : "—", amh ? "amdts / h · " + (pd ? "recalé à " + pd + " % sur la séance" : "rythme de référence de la session") : ""));
    var dernier = d.amendements.filter(function (a) { return !a.sort; }).pop(), fin = dernier && e.amendements[dernier.k];
    var kf = kpi("Fin estimée de l'examen", fin && !fin.passe ? heureLisible(fin.t) : "—", fin && !fin.passe ? "fourchette " + fourchette(fin.bas, fin.haut) + " · plages : " + (S.plagesSource || "—") : toutVu ? "Examen des amendements terminé" : "", "kpi-fin petit");
    kf.querySelector(".val").classList.add("heure");
    k.appendChild(kf);
    k.appendChild(h("div", { class: "prog prog-haut" }, [h("div", { class: "t" }, ["Avancement : ", h("b", null, String(ex)), " amendements examinés sur ", h("b", null, String(tot)), " (", h("b", null, (tot ? Math.round(ex / tot * 100) : 0) + " %"), ")"]), h("div", { class: "bar" }, h("div", { style: "width:" + (tot ? ex / tot * 100 : 0) + "%" }))]));
    dessinerVitesse(amh, pd, e.paires);
    $("der-cnt").textContent = ex + " examinés · " + (tot - ex) + " à venir";
    vider($("banner-txt")).append("Données actualisées à ", h("b", null, hhmm(Date.now()) + " " + String(new Date().getSeconds()).padStart(2, "0") + " s"), " (lecture directe de senat.fr et du sommaire du direct, toutes les 30 secondes" + (S.suiviAuto ? ", texte en séance suivi automatiquement" : "") + ")" + (e.paires ? " · rythme recalé sur " + e.paires + " relevé" + (e.paires > 1 ? "s" : "") + " de la séance" : ""));
    $("btn-direct-ancre").classList.toggle("hidden", !pro);
    dessinerArticles();
  }
  /* Cadran de vitesse, repris du Dérouleur « En Séance » (échelle 0 – 60 amendements par heure) */
  function dessinerVitesse(v, pd, n) {
    var VMAX = 60, f = !v ? 0 : Math.max(0, Math.min(1, v / VMAX)), ang = -90 + f * 180, cx = 50, cy = 50, r = 40;
    function pt(a, rr) { var rad = (a - 90) * Math.PI / 180; return (cx + rr * Math.cos(rad)).toFixed(1) + " " + (cy + rr * Math.sin(rad)).toFixed(1); }
    var grads = "";
    for (var g = 0; g <= 6; g++) { var a = -90 + g * 30, p1 = pt(a, 33).split(" "), p2 = pt(a, 39).split(" "); grads += '<line x1="' + p1[0] + '" y1="' + p1[1] + '" x2="' + p2[0] + '" y2="' + p2[1] + '" stroke="#fff" stroke-width="' + (g % 2 ? 1 : 1.8) + '" opacity=".85"/>'; }
    var lbl = [0, 20, 40, 60].map(function (x) { var p = pt(-90 + x / VMAX * 180, 25).split(" "); return '<text x="' + p[0] + '" y="' + (+p[1] + 3) + '" text-anchor="middle" font-size="7.5" font-weight="700" fill="#fff" opacity=".8">' + x + "</text>"; }).join("");
    var svg = function (id) { return '<svg viewBox="0 0 100 58" width="104" height="60" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#d0141e"/><stop offset=".5" stop-color="#f0a81e"/><stop offset="1" stop-color="#2fa84f"/></linearGradient></defs>' +
      '<path d="M ' + pt(-90, r) + ' A ' + r + ' ' + r + ' 0 0 1 ' + pt(90, r) + '" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="9" stroke-linecap="round"/>' +
      '<path d="M ' + pt(-90, r) + ' A ' + r + ' ' + r + ' 0 0 1 ' + pt(90, r) + '" fill="none" stroke="url(#' + id + ')" stroke-width="7" stroke-linecap="round"/>' + grads + lbl +
      '<g class="v-aiguille" style="transform:rotate(' + ang.toFixed(1) + 'deg)"><path d="M 48.3 50 L 50 13 L 51.7 50 Z" fill="#fff"/></g><circle cx="50" cy="50" r="5" fill="#fff"/><circle cx="50" cy="50" r="2.2" fill="#d0141e"/></svg>'; };
    var val = v ? String(Math.round(v)) : "—", sous = !v ? "" : pd ? "recalé sur la séance (" + n + " relevé" + (n > 1 ? "s" : "") + ")" : "rythme de référence";
    $("vitesse").innerHTML = '<div class="v-cadran">' + svg("vg") + '</div><div class="v-txt"><span class="v-val">' + val + '</span><span class="v-unit">amdts / h prévus</span><span class="v-sous">' + sous + "</span></div>";
    $("vitesse-mini").innerHTML = '<div class="v-cadran">' + svg("vg2") + '</div><div class="v-txt"><span class="v-val">' + val + '</span><span class="v-unit">amdts/h prévus</span></div>';
  }
  /* Heures de passage estimées par article (panneau doré, comme dans le Dérouleur) */
  function dessinerArticles() {
    var e = S.est, tb = vider($("art-body")), n = 0, nAm = 0;
    if (e.prealable && S.dgReste) {
      tb.appendChild(h("tr", { class: "cur" }, [h("td", null, [h("strong", { class: "art-num" }, "Discussion générale"), h("span", { class: "sub2" }, S.dgReste.orateurs + " orateur" + (S.dgReste.orateurs > 1 ? "s" : "") + " restant" + (S.dgReste.orateurs > 1 ? "s" : "") + " · " + Math.round(S.dgReste.minutes) + " min de temps de parole")]),
        h("td", { class: "num" }, "—"), h("td", { class: "num" }, "—"), h("td", { class: "num" }, String(S.dgReste.orateurs)),
        h("td", { class: "c-passage" }, [h("span", { class: "h-passage" }, heureLisible(e.prealable.debut.t)), h("span", { class: "h-four" }, " " + fourchette(e.prealable.debut.bas, e.prealable.debut.haut))]),
        h("td", null, heureLisible(e.prealable.fin.t))]));
    }
    S.d.subdivisions.forEach(function (s) {
      var x = e.subdivisions[s.idx], rest = s.amendements.filter(function (a) { return !a.sort; });
      if (!x || x.passe || (!rest.length && !s.article)) return;
      var der = rest.length ? e.amendements[rest[rest.length - 1].k] : null;
      n++; nAm += rest.length;
      tb.appendChild(h("tr", null, [h("td", null, libArticle(s.libelle.replace(/\s*\(appelé en priorité\)/, ""))),
        h("td", { class: "num" }, String(s.amendements.length)), h("td", { class: "num" }, String(rest.length)), h("td", { class: "num" }, s.orateurs ? String(s.orateurs) : "—"),
        h("td", { class: "c-passage" }, [h("span", { class: "h-passage" }, heureLisible(x.t)), h("span", { class: "h-four" }, " " + fourchette(x.bas, x.haut))]),
        h("td", null, der && !der.passe ? heureLisible(der.t + (S.cadence.minutes.amendement + S.cadence.minutes.vote) * 60000 * (S.est.k || 1)) : "—")]));
    });
    if (!n) tb.appendChild(h("tr", null, h("td", { colspan: 6, class: "vide" }, "Aucun article à venir.")));
    etiqueter(tb.closest("table"));
    // Article en discussion (ou prochain), visible même rubrique repliée
    var ac = vider($("art-cours")), pro = enCoursAm(), sP = pro ? S.d.subdivisions[pro.sub] : null;
    if (e.prealable && S.dgReste) {
      ac.appendChild(h("button", { type: "button", onclick: function () { $("p-articles")._ouvrir(); } }, [h("span", { class: "ac-lab" + (enDirect() || Object.keys(S.dgFaits || {}).length ? " live" : "") }, Object.keys(S.dgFaits || {}).length ? "En discussion" : "Prochaine étape"),
        h("span", { class: "ac-titre" }, "Discussion générale"),
        h("span", { class: "ac-det" }, S.dgReste.orateurs + " orateur" + (S.dgReste.orateurs > 1 ? "s" : "") + " restant" + (S.dgReste.orateurs > 1 ? "s" : "") + " · " + Math.round(S.dgReste.minutes) + " min de temps de parole · premier amendement vers " + heureLisible(e.prealable.fin.t))]));
    } else if (sP) {
      var restS = sP.amendements.filter(function (a) { return !a.sort; }), xs = e.subdivisions[sP.idx], derS = restS.length ? e.amendements[restS[restS.length - 1].k] : null;
      ac.appendChild(h("button", { type: "button", title: "Afficher les amendements de cet article", onclick: function () { $("f-article").value = String(sP.idx); dessinerListe(); $("s-amendements").scrollIntoView({ behavior: "smooth", block: "start" }); } }, [
        h("span", { class: "ac-lab" + (enDirect() ? " live" : "") }, enDirect() ? "En discussion" : "Prochain article"),
        h("span", { class: "ac-titre" }, sP.libelle.replace(/\s*\(appelé en priorité\)/, "")),
        h("span", { class: "ac-det" }, restS.length + " amendement" + (restS.length > 1 ? "s" : "") + " restant" + (restS.length > 1 ? "s" : "") + " sur " + sP.amendements.length + (xs && !xs.passe && !enDirect() ? " · début estimé " + heureLisible(xs.t) : "") + (derS && !derS.passe ? " · fin estimée " + fourchette(derS.bas, derS.haut) : ""))]));
    }
    ac.classList.toggle("hidden", !ac.firstChild);
    $("art-cnt").textContent = n + " article" + (n > 1 ? "s" : "") + " · " + nAm + " amendement" + (nAm > 1 ? "s" : "");
  }

  /* Sur téléphone, chaque cellule affiche le titre de sa colonne (comme dans le Dérouleur) */
  function etiqueter(table) {
    var ths = [].map.call(table.querySelectorAll("thead th"), function (th) { return th.textContent.trim(); });
    table.querySelectorAll("tbody tr").forEach(function (tr) { [].forEach.call(tr.children, function (td, i) { if (ths[i] && !td.hasAttribute("colspan")) td.setAttribute("data-label", ths[i]); }); });
  }


  /* ---------- Mes sénateurs (favoris), comme dans le Dérouleur « En Séance » ----------
     Même enregistrement que le Dérouleur (même adresse github.io) : les favoris choisis dans l'un apparaissent dans l'autre. */
  var REGLES_G = [[/socialiste/i, "SER"], [/crce|kanaky/i, "CRCE-K"], [/rassemblement des d[ée]mocrates/i, "RDPI"], [/union centriste/i, "UCI"],
    [/ind[ée]pendants\s*-\s*r[ée]publique|^les ind[ée]pendants/i, "LIRT"], [/union nationale/i, "UNT"], [/r[ée]publicains/i, "LR"],
    [/[ée]cologiste\s*-\s*solidarit/i, "GEST"], [/rassemblement d[ée]mocratique et social/i, "RDSE"], [/non[- ]inscrit|aucun groupe/i, "NI"]];
  function acronyme(l) { var x = String(l || "").replace(/^(du |de la |des )?groupe\s+/i, ""); for (var i = 0; i < REGLES_G.length; i++) if (REGLES_G[i][0].test(x)) return REGLES_G[i][1]; return x || null; }
  S.groupes = lsGet("v2.groupes", {});
  lire("data/groupes.json", { json: true, pas: 86400000 }).then(function (g) { Object.keys(g || {}).forEach(function (k) { if (!(k in S.groupes)) S.groupes[k] = g[k]; }); appliquerGroupes(); if (S.d) dessinerListe(); }, function () {});
  function slugDe(a) { return (a.urlAuteur || "").replace(/\.html$/, "").replace(/^.*\//, ""); }
  function appliquerGroupes() {
    if (!S.d) return;
    S.d.amendements.forEach(function (a) {
      if (/gouvernement/i.test(a.auteur)) a.g = "Gouvernement"; else if (/commission/i.test(a.auteur)) a.g = "Commission";
      else { var sl = slugDe(a); if (sl && S.groupes[sl]) a.g = S.groupes[sl]; }
    });
  }
  /* Groupe des sénateurs absents de la table : lu sur leur fiche du Sénat (25 par passage, gardé sur l'appareil) */
  function completerGroupes() {
    if (!S.d) return;
    var manquants = {}; S.d.amendements.forEach(function (a) { var sl = slugDe(a); if (!a.g && sl && !(sl in S.groupes)) manquants[sl] = 1; });
    var l = Object.keys(manquants).slice(0, 25); if (!l.length) return;
    Promise.all(l.map(function (sl) {
      return lire(SENAT + "/senateur/" + sl + ".html", { pas: 86400000 }).then(function (pg) {
        var t = String(pg || "").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
        var m = t.match(/(Membre du|(?:Vice-)?Pr[ée]sidente? du|Apparent[ée]e? au|Rattach[ée]e?(?: administrativement)? au)\s+(groupe .+?)(?:\s+Contact|\s+Circonscription|\s+Place dans|$)/);
        S.groupes[sl] = m ? acronyme(m[2]) : (/non[- ]inscrit/i.test(t) ? "NI" : null);
      }, function () {});
    })).then(function () { lsSet("v2.groupes", S.groupes); appliquerGroupes(); dessinerListe(); });
  }
  var SUIVI = lsGet("derouleur.suivi", null) || {};
  if (typeof SUIVI === "string") { try { SUIVI = JSON.parse(SUIVI); } catch (e) { SUIVI = {}; } }
  SUIVI.noms = SUIVI.noms || {}; SUIVI.groupes = SUIVI.groupes || []; SUIVI.seuils = SUIVI.seuils || [10, 3];
  if (SUIVI.son === undefined) SUIVI.son = true;
  function sauverSuivi() { lsSet("derouleur.suivi", SUIVI); }
  function plainS(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function cleSen(nom) { return plainS(nom).replace(/^(m|mme|mmes|mm)\.?\s+/, "").replace(/\s+/g, " ").trim(); }
  function b64e(t) { return btoa(unescape(encodeURIComponent(t))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function b64d(t) { t = t.replace(/-/g, "+").replace(/_/g, "/"); while (t.length % 4) t += "="; return decodeURIComponent(escape(atob(t))); }
  (function () { // favoris reçus par lien (#suivi=…), au même format que le Dérouleur
    var m = location.hash.match(/[#&]suivi=([A-Za-z0-9_-]+)/); if (!m) return;
    try { var d = JSON.parse(b64d(m[1])); SUIVI.noms = d.n || {}; SUIVI.groupes = d.g || []; if (d.s) SUIVI.seuils = d.s; sauverSuivi(); S.importSuivi = true; } catch (e) {}
    try { history.replaceState(null, "", location.href.split("#")[0]); } catch (e) {}
  })();
  function estSuivi(a) {
    if (!a || !a.auteur) return false;
    if (SUIVI.noms[cleSen(a.auteur)]) return true;
    var f = famSen(a.auteur); if (f && Object.keys(SUIVI.noms).some(function (k) { return famSen(SUIVI.noms[k]) === f; })) return true;
    return !!a.g && SUIVI.groupes.indexOf(a.g) >= 0;
  }
  function nbSuivis() { return Object.keys(SUIVI.noms).length + SUIVI.groupes.length; }
  /* rang d'un amendement à venir : nombre d'amendements à examiner avant lui (0 = en discussion) */
  function rangs() {
    // sans marqueur en direct, le prochain amendement n'est pas encore en discussion : il est au rang 1
    var r = {}, pro = enCoursAm(), i = enDirect() && S.courant && trouverNum(S.courant) && !S.d.prealable ? 0 : 1, depart = false;
    S.d.amendements.forEach(function (a) { if (a.sort) return; if (pro && a.k === pro.k) depart = true; if (!pro || depart) r[a.k] = i++; });
    return r;
  }
  var AUDIO = null;
  function audio() { try { if (!AUDIO) AUDIO = new (window.AudioContext || window.webkitAudioContext)(); if (AUDIO.state === "suspended") AUDIO.resume(); } catch (e) { AUDIO = null; } return AUDIO; }
  document.addEventListener("click", function () { audio(); }, { once: true });
  function bip() {
    var ac = audio(); if (!ac) return;
    [0, 0.28].forEach(function (dl) {
      var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + dl;
      o.type = "sine"; o.frequency.value = 880; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.start(t); o.stop(t + 0.25);
    });
  }
  function alerter(titre, corps, cle) {
    var el = h("div", { class: "alerte" }, [h("button", { type: "button", class: "x", title: "Fermer", onclick: function () { el.remove(); } }, "×"), h("b", null, titre), h("p", null, corps)]);
    $("alertes").appendChild(el);
    if (SUIVI.son) bip();
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
    try { if (SUIVI.notif && "Notification" in window && Notification.permission === "granted") new Notification(titre, { body: corps, tag: cle }); } catch (e) {}
  }
  var ALERTES = lsGet("v2.alertes", {});
  function verifierAlertes() {
    if (S.importSuivi) { S.importSuivi = false; var li = Object.keys(SUIVI.noms).map(function (k) { return SUIVI.noms[k]; }).concat(SUIVI.groupes.map(function (g) { return "groupe " + g; })); var al = h("div", { class: "alerte ok" }, [h("button", { type: "button", class: "x", onclick: function () { al.remove(); } }, "×"), h("b", null, "Favoris enregistrés sur cet appareil"), h("p", null, li.length ? li.join(", ") : "Aucun sénateur suivi.")]); $("alertes").appendChild(al); setTimeout(function () { al.remove(); }, 8000); }
    if (!nbSuivis() || !S.est || !S.texte || !S.texte.aujourdhui || S.d.prealable > 0) return; // pas d'alerte avant la fin de la discussion générale
    var now = Date.now();
    if (S.plages.length && !S.plages.some(function (p) { return now >= p.a - 15 * 60000 && now < p.b; })) return;
    var R = rangs(), seuils = SUIVI.seuils.filter(function (x) { return x >= 0; }).sort(function (x, y) { return y - x; }), cleT = cleTexte(), maj = false;
    S.d.amendements.forEach(function (a) {
      if (a.sort || !estSuivi(a) || R[a.k] == null) return;
      var rg = R[a.k], franchis = seuils.filter(function (n) { return rg <= n; }); if (!franchis.length) return;
      var neufs = franchis.filter(function (n) { return !ALERTES[cleT + "|" + a.num + "|" + n]; }); if (!neufs.length) return;
      franchis.forEach(function (n) { ALERTES[cleT + "|" + a.num + "|" + n] = now; }); maj = true;
      var x = S.est.amendements[a.k], quand = rg === 0 ? "en discussion maintenant" : rg === 1 ? "c'est le prochain amendement" : "dans " + rg + " amendements";
      var vers = rg > 0 && x && !x.passe ? " (vers " + heureLisible(x.t) + ", " + fourchette(x.bas, x.haut) + ")" : "";
      alerter("Amendement n° " + a.num + " : " + quand, a.auteur + (a.g ? " (" + a.g + ")" : "") + " · " + S.d.subdivisions[a.sub].libelle + vers + ". C'est le moment de prévenir le sénateur.", cleT + "|" + a.num);
    });
    if (maj) { Object.keys(ALERTES).forEach(function (k) { if (now - ALERTES[k] > 3 * 86400000) delete ALERTES[k]; }); lsSet("v2.alertes", ALERTES); }
  }
  function rendreSuivi() {
    var bar = vider($("suivi-bar")), n = nbSuivis(); if (!S.d) return;
    var R = rangs(), siens = S.d.amendements.filter(function (a) { return !a.sort && estSuivi(a); }), pS = siens[0], xS = pS && S.est ? S.est.amendements[pS.k] : null;
    var chips = h("span", { class: "chips" });
    Object.keys(SUIVI.noms).forEach(function (k) { chips.appendChild(h("span", { class: "chip" }, SUIVI.noms[k])); });
    SUIVI.groupes.forEach(function (g) { chips.appendChild(h("span", { class: "chip g" }, "groupe " + g)); });
    bar.appendChild(h("span", { class: "sb-titre" }, "★ Mes sénateurs"));
    bar.appendChild(n ? chips : h("span", { class: "sb-vide" }, "Choisissez des sénateurs ou un groupe : leurs amendements seront surlignés, avec leur heure de passage, et vous serez prévenu avant leur passage."));
    if (n) bar.appendChild(h("span", { class: "sb-info" }, siens.length ? siens.length + " amendement" + (siens.length > 1 ? "s" : "") + " à venir · prochain : n° " + pS.num +
      (R[pS.k] === 0 ? ", en discussion" : R[pS.k] != null ? " dans " + R[pS.k] + " amendement" + (R[pS.k] > 1 ? "s" : "") : "") + (xS && !xS.passe && R[pS.k] !== 0 ? ", vers " + heureLisible(xS.t) + " (" + fourchette(xS.bas, xS.haut) + ")" : "") : "aucun amendement à venir sur ce texte"));
    var actions = h("span", { class: "sb-actions" });
    if (n) actions.appendChild(h("button", { type: "button", class: "btn" + (SUIVI.seul ? " on" : ""), onclick: function () { SUIVI.seul = !SUIVI.seul; sauverSuivi(); rendreSuivi(); dessinerListe(); } }, SUIVI.seul ? "Tout afficher" : "Seulement leurs amendements"));
    actions.appendChild(h("button", { type: "button", class: "btn primary", onclick: function () { var p = $("suivi-panel"); if (p.classList.contains("hidden")) { construirePanneau(); p.classList.remove("hidden"); } else p.classList.add("hidden"); } }, n ? "Modifier" : "Choisir"));
    bar.appendChild(actions);
  }
  function apresChangement() { sauverSuivi(); rendreSuivi(); dessinerListe(); }
  function construirePanneau() {
    var p = vider($("suivi-panel")); if (!S.d) return;
    var auteurs = {};
    S.d.amendements.forEach(function (a) { if (!a.auteur || a.g === "Gouvernement" || a.g === "Commission") return; var k = cleSen(a.auteur); auteurs[k] = auteurs[k] || { nom: a.auteur, g: a.g, n: 0, r: 0 }; auteurs[k].n++; if (!a.sort) auteurs[k].r++; });
    Object.keys(SUIVI.noms).forEach(function (k) { if (!auteurs[k]) auteurs[k] = { nom: SUIVI.noms[k], g: null, n: 0, r: 0 }; });
    var cles = Object.keys(auteurs).sort(function (x, y) { var sx = !!SUIVI.noms[x], sy = !!SUIVI.noms[y]; if (sx !== sy) return sx ? -1 : 1; return x < y ? -1 : 1; });
    var liste = h("div", { class: "sp-liste" });
    function remplir(q) {
      vider(liste); q = plainS(q || "");
      cles.filter(function (k) { return !q || k.indexOf(q) >= 0 || plainS(auteurs[k].g || "").indexOf(q) >= 0; }).forEach(function (k) {
        var A = auteurs[k], cb = h("input", { type: "checkbox" }); cb.checked = !!SUIVI.noms[k];
        cb.onchange = function () { if (cb.checked) SUIVI.noms[k] = A.nom; else delete SUIVI.noms[k]; apresChangement(); };
        liste.appendChild(h("label", { class: "sp-item" }, [cb, h("span", null, A.nom), A.g ? h("span", { class: "grp" }, A.g) : null, h("span", { class: "sp-n" }, A.n ? A.n + " amendement" + (A.n > 1 ? "s" : "") + (A.r ? " · " + A.r + " à venir" : "") : "pas sur ce texte")]));
      });
    }
    var rech = h("input", { type: "search", placeholder: "Rechercher un sénateur ou un groupe…", class: "sp-rech" });
    rech.oninput = function () { remplir(rech.value); };
    remplir("");
    var gr = h("div", { class: "sp-groupes" }), gs = {};
    S.d.amendements.forEach(function (a) { if (a.g && a.g !== "Gouvernement" && a.g !== "Commission") gs[a.g] = 1; });
    SUIVI.groupes.forEach(function (g) { gs[g] = 1; });
    Object.keys(gs).sort().forEach(function (g) {
      var cb = h("input", { type: "checkbox" }); cb.checked = SUIVI.groupes.indexOf(g) >= 0;
      cb.onchange = function () { SUIVI.groupes = SUIVI.groupes.filter(function (x) { return x !== g; }); if (cb.checked) SUIVI.groupes.push(g); apresChangement(); };
      gr.appendChild(h("label", { class: "sp-g" }, [cb, " " + g]));
    });
    var s1 = h("input", { type: "number", min: "0", max: "200", value: String(SUIVI.seuils[0] != null ? SUIVI.seuils[0] : 10) });
    var s2 = h("input", { type: "number", min: "0", max: "200", value: String(SUIVI.seuils[1] != null ? SUIVI.seuils[1] : 3) });
    function majSeuils() { SUIVI.seuils = [parseInt(s1.value, 10), parseInt(s2.value, 10)].filter(function (x) { return !isNaN(x) && x >= 0; }); sauverSuivi(); }
    s1.onchange = majSeuils; s2.onchange = majSeuils;
    var son = h("input", { type: "checkbox" }); son.checked = !!SUIVI.son; son.onchange = function () { SUIVI.son = son.checked; sauverSuivi(); if (son.checked) bip(); };
    var etatNotif = h("span", { class: "sp-etat" });
    function majEtat() {
      if (!("Notification" in window)) etatNotif.textContent = "notifications non disponibles sur cet appareil (sur iPhone : ajouter la page à l'écran d'accueil)";
      else etatNotif.textContent = Notification.permission === "granted" ? (SUIVI.notif ? "notifications activées" : "notifications autorisées mais désactivées") : Notification.permission === "denied" ? "notifications refusées dans le navigateur" : "notifications non activées";
    }
    majEtat();
    var bNotif = h("button", { type: "button", class: "btn", onclick: function () {
      audio(); if (!("Notification" in window)) return;
      if (SUIVI.notif && Notification.permission === "granted") { SUIVI.notif = false; sauverSuivi(); majEtat(); bNotif.textContent = "Activer les notifications"; return; }
      Notification.requestPermission().then(function (r) { SUIVI.notif = r === "granted"; sauverSuivi(); majEtat(); bNotif.textContent = SUIVI.notif ? "Désactiver les notifications" : "Activer les notifications"; });
    } }, SUIVI.notif ? "Désactiver les notifications" : "Activer les notifications");
    var etatLien = h("span", { class: "sp-etat" });
    p.appendChild(h("div", { class: "sp-col" }, [h("h4", null, "Sénateurs"), rech, liste]));
    p.appendChild(h("div", { class: "sp-col" }, [
      h("h4", null, "Groupes"), gr,
      h("h4", null, "Alertes"),
      h("p", { class: "sp-seuils" }, ["Me prévenir quand un de leurs amendements est à ", s1, " puis à ", s2, " amendements du passage (avec son heure estimée)."]),
      h("label", { class: "sp-g" }, [son, " Son"]),
      h("div", { class: "sp-notif" }, [bNotif, etatNotif]),
      h("h4", null, "Sur mes autres appareils"),
      h("p", { class: "sp-seuils", style: "line-height:1.45" }, "Envoyez-vous ce lien et ouvrez-le une fois sur l'autre appareil : vos favoris et vos seuils d'alerte y seront enregistrés. Les favoris sont partagés avec le Dérouleur « En Séance » sur le même appareil."),
      h("div", { class: "sp-notif" }, [h("button", { type: "button", class: "btn primary", onclick: function () {
        var url = location.href.split("#")[0].split("?")[0] + "#suivi=" + b64e(JSON.stringify({ n: SUIVI.noms, g: SUIVI.groupes, s: SUIVI.seuils }));
        if (navigator.share) { navigator.share({ title: "Mes sénateurs – Vince 2.0", url: url }).catch(function () {}); return; }
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { etatLien.textContent = "Lien copié : collez-le dans un message à vous-même."; }, function () { window.prompt("Copiez ce lien :", url); });
      } }, "Envoyer mes favoris vers un autre appareil"), etatLien]),
      h("div", { class: "sp-bas" }, [
        h("button", { type: "button", class: "btn", onclick: function () { audio(); alerter("Essai d'alerte", "Voici à quoi ressemblera une alerte avant le passage d'un amendement suivi.", "essai"); } }, "Tester l'alerte"),
        h("button", { type: "button", class: "btn", onclick: function () { if (window.confirm("Retirer tous les sénateurs et groupes suivis ?")) { SUIVI.noms = {}; SUIVI.groupes = []; SUIVI.seul = false; apresChangement(); construirePanneau(); } } }, "Tout retirer"),
        h("button", { type: "button", class: "btn primary", onclick: function () { $("suivi-panel").classList.add("hidden"); } }, "Fermer")]),
      h("p", { class: "sp-note" }, "Choix enregistré dans ce navigateur. Les alertes fonctionnent tant que la page est ouverte.")]));
  }

  /* ---------- 7. Le Dérouleur : tableau des amendements et heures de passage ---------- */
  var RANGS = {};
  function passeFiltre(a) {
    var art = $("f-article").value, st = $("f-statut").value, num = ($("f-num").value || "").trim().toUpperCase(), q = T.canon($("f-q").value || "").toLowerCase();
    if (art !== "" && String(a.sub) !== art) return false;
    if (st === "avenir" && a.sort) return false;
    if (st === "passe" && !a.sort) return false;
    if (num && base(a.num).indexOf(num) !== 0 && base(a.num).replace(/^[IV]+-/, "").indexOf(num) !== 0) return false;
    if (q && ((a.auteur || "") + " " + (a.g || "")).toLowerCase().indexOf(q) < 0) return false;
    if (SUIVI.seul && nbSuivis() && !estSuivi(a)) return false;
    return true;
  }
  function libArticle(lib) {
    var m = String(lib).match(/^(Article\s+additionnel|(?:Article|Art\.)\s+(?:liminaire|premier|unique|1er|\d+\s*(?:er)?)(?:\s+(?:bis|ter|quater|quinquies|sexies|septies|octies|nonies|decies)\b)?(?:\s+[A-Z]{1,2}\b(?!\s*-))*)/i);
    if (!m) return [lib];
    return [h("strong", { class: "art-num" }, m[1]), lib.slice(m[1].length)];
  }
  function pillSort(s) {
    var p = T.canon(s).toLowerCase(), cls = /^adopt/.test(p) ? "adopte" : /^rejet/.test(p) ? "rejete" : /^retir/.test(p) ? "retire" : /^tomb/.test(p) ? "tombe" : /^non sout/.test(p) ? "nonsout" : "";
    return cls ? h("span", { class: "tampon " + cls, title: s }, h("span", null, s)) : h("span", { class: "pill big" }, s);
  }
  function dessinerListe() {
    var tb = vider($("der-body")); RANGS = {};
    if (!S.d) return;
    var pro = enCoursAm(), groupe = pro ? (pro.dc || null) : null, ex = [], co = [], av = [];
    S.d.amendements.forEach(function (a) {
      if (!passeFiltre(a)) return;
      if (a.sort) ex.push(a); else if (pro && (a.k === pro.k || (groupe && a.dc === groupe))) co.push(a); else av.push(a);
    });
    function sep(t, cls) { tb.appendChild(h("tr", { class: "sep-total " + cls }, h("td", { colspan: 6 }, t))); }
    sep("Déjà examinés · " + ex.length, "ex"); ex.forEach(function (a) { ligne(tb, a, "passe"); });
    sep(enDirect() ? "En cours" : "Prochain", "co"); if (!co.length) tb.appendChild(h("tr", null, h("td", { colspan: 6, class: "vide" }, "Aucun amendement en cours d'examen."))); co.forEach(function (a) { ligne(tb, a, "cours"); });
    sep("À venir · " + av.length, "av"); av.forEach(function (a) { ligne(tb, a, "venir"); });
    dessinerHeures();
    etiqueter(tb.closest("table"));
    var sc = $("der-scroll"); sc.style.maxHeight = Math.round(window.innerHeight * 0.78) + "px";
    var th = sc.querySelector("thead"); if (th) sc.style.setProperty("--th-h", Math.max(0, Math.floor(th.getBoundingClientRect().height) - 1) + "px");
    if (!S.centre && S.est) { S.centre = true; centrer(false); }
  }
  function centrer(doux) {
    var sc = $("der-scroll"), r = sc.querySelector("tr.cur") || sc.querySelector("tr.sep-total.co"); if (!r) return;
    sc.scrollTo({ top: Math.max(0, r.offsetTop - sc.clientHeight / 2 + r.offsetHeight / 2), behavior: doux ? "smooth" : "auto" });
  }
  function ligne(tb, a, mode) {
    var s = S.d.subdivisions[a.sub], pro = enCoursAm(), estCour = pro && a.k === pro.k && mode === "cours";
    var url = SENAT + "/amendements/" + S.texte.session + "/" + S.texte.numero + "/" + (a.url || "Amdt_" + base(a.num) + ".html");
    var suivi = estSuivi(a);
    var tr = h("tr", { class: [(estCour ? "cur" : a.dc ? "dcrow" : ""), suivi ? "suivi" : ""].join(" ").trim() || null, "data-k": a.k }, [
      h("td", null, [estCour && enDirect() ? h("span", { class: "fleche", "aria-label": "Amendement en discussion" }, "➤") : null].concat(libArticle(s.libelle.replace(/\s*\(appelé en priorité\)/, ""))).concat([a.alinea ? h("span", { class: "sub2" }, a.alinea.replace(/^Al\.\s*/, "alinéa ").replace(/^Réd\. glob\./, "rédaction globale")) : null])),
      h("td", { class: "n" }, [h("a", { href: url, target: "_blank", rel: "noopener", title: "Ouvrir l'amendement sur senat.fr" }, a.num), a.sous ? h("span", { class: "tag sa" }, "sous-amdt") : null,
        a.dc ? h("span", { class: "sub2 sub-dc" }, "discussion commune") : a.ident ? h("span", { class: "sub2 sub-id" }, "identiques") : null]),
      h("td", null, [suivi ? h("span", { class: "etoile", title: "Sénateur ou groupe suivi" }, "★ ") : null, a.auteur || "—", a.g ? h("span", { class: "sub2" }, a.g) : null]),
      h("td", { class: "c-heure", id: "h-" + a.k }, "…"),
      h("td", { class: "c-four", id: "f-" + a.k }, ""),
      h("td", null, a.sort ? pillSort(a.sort) : estCour ? h("span", { class: "pill encours" }, enDirect() ? "En discussion" : "Prochain") : h("span", { class: "pill aexam" }, "À examiner"))
    ]);
    RANGS[a.k] = tr; tb.appendChild(tr);
  }
  function dessinerHeures() {
    var e = S.est; if (!e || !S.d) return;
    S.d.amendements.forEach(function (a) {
      var el = $("h-" + a.k), ef = $("f-" + a.k); if (!el) return;
      var x = e.amendements[a.k];
      vider(el); vider(ef);
      if (!x || x.passe) { el.appendChild(h("span", { class: "h-passe" }, "—")); return; }
      el.appendChild(h("span", { class: "h-passage" }, heureLisible(x.t)));
      ef.appendChild(h("span", { class: "h-four" }, fourchette(x.bas, x.haut)));
    });
  }

  /* ---------- 8. Événements et boucle ---------- */
  ["f-article", "f-statut", "f-num", "f-q"].forEach(function (id) { $(id).addEventListener("input", dessinerListe); });
  $("f-reset").addEventListener("click", function () { ["f-article", "f-statut", "f-num", "f-q"].forEach(function (id) { $(id).value = ""; }); dessinerListe(); });
  $("btn-direct-ancre").addEventListener("click", function () { $("s-amendements").scrollIntoView({ behavior: "smooth" }); setTimeout(function () { centrer(true); }, 400); });
  /* Rubriques dépliables, repliées par défaut (même fonctionnement que dans le Dérouleur) ; l'article en cours reste visible */
  function pliables() {
    document.querySelectorAll(".panel[data-pli]").forEach(function (p) {
      var ph = p.querySelector(".ph"), corps = document.createElement("div"), garder = [];
      corps.className = "pl-corps hidden";
      while (ph.nextSibling) { var x = ph.nextSibling; if (x.nodeType === 1 && x.classList.contains("hors-pli")) { p.removeChild(x); garder.push(x); } else corps.appendChild(x); }
      garder.forEach(function (x) { p.appendChild(x); });
      p.appendChild(corps);
      ph.classList.add("pliable"); ph.setAttribute("role", "button"); ph.setAttribute("tabindex", "0"); ph.setAttribute("aria-expanded", "false");
      ph.insertBefore(h("span", { class: "tri" }, "▶"), ph.firstChild);
      var hint = h("span", { class: "hint" }, "Cliquer pour déplier"); ph.appendChild(hint);
      function poser(ouvert) {
        ph.classList.toggle("open", ouvert); ph.setAttribute("aria-expanded", ouvert ? "true" : "false");
        corps.classList.toggle("hidden", !ouvert); hint.textContent = ouvert ? "Cliquer pour replier" : "Cliquer pour déplier";
      }
      p._ouvrir = function () { poser(true); };
      ph.addEventListener("click", function () { poser(corps.classList.contains("hidden")); });
      ph.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); poser(corps.classList.contains("hidden")); } });
    });
  }
  pliables();

  /* Actualisation toutes les 30 secondes, comme le Dérouleur « En Séance » : dérouleur et marqueur du Sénat,
     sommaire du direct vidéo, journal de séance ; puis recalage des heures. En suivi automatique, la page passe
     d'elle-même au texte que le sommaire du direct désigne. */
  var INTERVALLE = 30000, tours = 0, enCoursBoucle = false;
  function boucle() {
    if (!S.texte || document.hidden || enCoursBoucle) return;
    enCoursBoucle = true; tours++;
    var suivi = S.suiviAuto && S.texte.aujourdhui !== false ? texteEnSeance() : Promise.resolve(null);
    suivi.then(function (t) {
      if (t && (t.session !== S.texte.session || t.numero !== S.texte.numero || t.ld !== S.texte.ld)) return ouvrir(t, true);
      var p = [majDirect(false), majVideo(), lireJournal()];
      if (tours % 20 === 0) p.push(majPlages());
      if (tours % 20 === 0) p.push(chargerListeTextes());
      return Promise.all(p).then(calculer);
    }).catch(function () {}).then(function () { enCoursBoucle = false; S.prochaine = Date.now() + INTERVALLE; });
  }
  setInterval(boucle, INTERVALLE);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) boucle(); });

  /* Démarrage : texte demandé dans l'adresse, sinon texte en séance */
  var q = new URLSearchParams(location.search), demande = (q.get("texte") || "").match(/^(\d{4}-\d{4})\/(\d+)$/);
  S.suiviAuto = !demande;
  chargerListeTextes().then(function () {
    if (demande) {
      var ld = q.get("partie") ? "liste_discussion_" + q.get("partie") : "liste_discussion";
      var t = S.textes.filter(function (x) { return x.session === demande[1] && x.numero === demande[2] && x.ld === ld; })[0] || { session: demande[1], numero: demande[2], ld: ld, titre: "" };
      return ouvrir(t);
    }
    return texteEnSeance().then(function (t) { if (t) return ouvrir(t, true); messageTable("Aucun texte inscrit à l'ordre du jour cette semaine. Saisissez un texte (ex. 2026-2027/89)."); });
  });
})();
