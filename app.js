/* Amendements consolidés « En Séance » — interface.
   Lit en direct l'application « En séance » du Sénat (CORS ouvert), le sommaire des vidéos, et les données publiées
   par les Actions GitHub sur la branche « donnees » (journal de séance, cadence calibrée, articles de code en vigueur). */
(function () {
  "use strict";
  var T = window.AC_TEXTE, C = window.AC_CONSOLIDATION, K = window.AC_CODES, H = window.AC_HORAIRES;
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
  function remplirChoix() {
    var sel = vider($("choix-texte"));
    if (!S.textes.length) sel.appendChild(h("option", { value: "" }, "Aucun texte inscrit cette semaine"));
    S.textes.forEach(function (t, i) {
      sel.appendChild(h("option", { value: String(i) }, (t.aujourdhui ? "Aujourd'hui · " : libelleJour(t.jour) + " · ") + (t.titre || "Texte n° " + t.numero) + (t.ld !== "liste_discussion" ? " (" + (t.mission || "partie " + t.ld.replace("liste_discussion_", "")) + ")" : "")));
    });
    if (S.texte) {
      var k = S.textes.findIndex(function (t) { return t.session === S.texte.session && t.numero === S.texte.numero && t.ld === S.texte.ld; });
      if (k >= 0) sel.value = String(k); else { sel.appendChild(h("option", { value: "x" }, S.texte.titre || "Texte n° " + S.texte.numero)); sel.value = "x"; }
    }
  }

  /* Texte réellement en séance : le sommaire de la vidéo du direct a le dernier mot. */
  function texteEnSeance() {
    var auj = S.textes.filter(function (t) { return t.aujourdhui; });
    if (!auj.length) return Promise.resolve(S.textes[0] || null);
    return lire(VIDEOS + "senat_lives.json", { json: true, pas: 60000 }).then(function (lives) {
      var ids = Object.keys(lives || {}).map(function (k) { return lives[k]; }).filter(function (l) { return /Séance publique/i.test(l.title || ""); });
      if (!ids.length) return null;
      var url = (ids[0].url || "").replace(/^\//, "");
      return lire(VIDEOS + "Datas/senat/" + url + "/content/data.nvs", { pas: 60000 }).then(function (x) {
        var titres = [], re = /<chapter id="\d+" label="([^"]*)"\s*>\s*(?:<metadata[^>]*>\s*)*?[\s\S]*?name="type" value="TI"/g, m;
        String(x || "").replace(/<chapter id="\d+" label="([^"]*)"[\s\S]*?name="type" value="(\w+)"/g, function (_, l, ty) { if (ty === "TI") titres.push(T.decoder(l)); return _; });
        for (var i = titres.length - 1; i >= 0; i--) {
          var mots = motsDe(titres[i]); if (mots.length < 2) continue;
          var best = null, score = 0;
          auj.forEach(function (t) { var s = motsDe(t.titre + " " + (t.mission || "")).filter(function (w) { return mots.indexOf(w) >= 0; }).length; if (s > score) { score = s; best = t; } });
          if (best && score >= 2) return best;
        }
        return null;
      });
    }).catch(function () { return null; }).then(function (t) { return t || auj[0]; });
  }
  function motsDe(s) { return (T.canon(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[a-z]{4,}/g) || []).filter(function (w) { return ["projet", "proposition", "pour", "discussion", "articles", "generale", "seance", "suite", "dans", "avec"].indexOf(w) < 0; }); }

  /* ---------- 2. Chargement d'un texte ---------- */
  function ouvrir(t) {
    S.texte = t; S.json = null; S.d = null; S.art = null; S.parCle = {}; S.disp = {}; S.csv = null; S.res = {}; S.codes = null; S.obs = []; S.courant = null; S.sel = null; S.est = null; S.mission = "";
    var q = "?texte=" + t.session + "/" + t.numero + (t.ld !== "liste_discussion" ? "&partie=" + t.ld.replace("liste_discussion_", "") : "");
    history.replaceState(null, "", q + location.hash);
    remplirChoix();
    vider($("rangs")).appendChild(h("div", { class: "vide" }, "Chargement du dérouleur et du texte…"));
    var b = SENAT + "/enseance/" + t.session + "/" + t.numero + "/";
    return Promise.all([
      lire(b + t.ld + ".json", { json: true }),
      lire(b + t.ld + ".html").catch(function () { return ""; }),
      lire(SENAT + "/enseance/textes/" + t.session + "/" + t.numero + ".html", { pas: 600000 }).catch(function () { return ""; }),
      lire(DONNEES + "cadence.json", { json: true, pas: 3600000 }).catch(function () { return null; }),
      lire(DONNEES + "codes/" + t.session + "-" + t.numero + ".json", { json: true, pas: 600000 }).catch(function () { return null; })
    ]).then(function (r) {
      if (!r[0]) throw new Error("Dérouleur introuvable pour ce texte.");
      S.json = r[0];
      var html = r[1] || "";
      S.d = H.deroule(r[0], H.orateursHtml(html));
      var plat = T.texteHtml(html.replace(/<script[\s\S]*?<\/script>/g, ""));
      var mm = plat.match(/(Seconde partie|Première partie)\s+(.+?)\s+(1ère lecture|Nouvelle lecture|\d+e lecture|Lecture définitive)/);
      if (mm) { S.mission = mm[2]; t.mission = mm[2]; }
      S.art = r[2] ? C.lireTexte(r[2]) : { articles: [] };
      S.art.articles.forEach(function (a) { S.parCle[a.cle] = a; });
      S.cadence = r[3] && r[3].minutes ? r[3] : H.DEFAUT;
      S.codes = r[4];
      var ig = r[0].info_generales || {};
      t.titre = t.titre || ig.intituleLoi; t.lecture = ig.lecture; t.idtxt = ig.idtxt;
      remplirChoix();
      $("d-titre").textContent = (ig.intituleLoi || t.titre || "Texte n° " + t.numero).replace(/^(Projet|Proposition) de loi( organique)?\s*:\s*/i, "");
      $("d-lecture").textContent = [ig.natureLoi, ig.lecture, S.mission, "n° " + t.numero + " (" + t.session + ")"].filter(Boolean).join(" · ");
      document.title = "Amendements consolidés · " + $("d-titre").textContent;
      // observations : celles de l'appareil, puis le journal publié par l'Action
      S.obs = lsGet("ac.obs." + cleTexte(), []).filter(function (o) { return Date.now() - o.t < 3 * 86400000; });
      chargerDispositifs();
      // texte entièrement examiné : on montre tout, sinon la liste serait vide
      $("f-avenir").checked = S.d.amendements.some(function (a) { return !a.sort; });
      dessinerListe();
      var hs = location.hash.match(/^#a(.+)$/); if (hs) { var am = trouverNum(decodeURIComponent(hs[1])); if (am) choisir(am.k); }
      return Promise.all([majDirect(true), lireJournal(), majVideo(), majPlages()]).then(calculer);
    }).catch(function (e) {
      vider($("rangs")).appendChild(h("div", { class: "vide" }, "Impossible de charger ce texte : " + e.message));
    });
  }
  function cleTexte() { return S.texte.session + "-" + S.texte.numero + (S.texte.ld !== "liste_discussion" ? "-" + S.texte.ld.replace("liste_discussion_", "") : ""); }
  function trouverNum(n) { var b0 = base(n); return S.d && S.d.amendements.filter(function (a) { return base(a.num) === b0; })[0]; }

  /* Dispositifs : jeu complet (CSV) si raisonnable, sinon page de chaque amendement, à la demande */
  function chargerDispositifs() {
    var t = S.texte, url = SENAT + "/amendements/" + t.session + "/" + t.numero + "/jeu_complet_" + t.session + "_" + t.numero + ".csv";
    var gros = S.d.amendements.length > 900 || t.ld !== "liste_discussion"; // jeu complet trop lourd (PLF : 30 Mo)
    if (gros) { S.csv = false; prechargerProchains(); return; }
    lire(url, { latin1: true, pas: 300000 }).then(function (txt) {
      if (!txt) { S.csv = false; prechargerProchains(); return; }
      txt.split("\n").slice(2).forEach(function (l) {
        var c = l.split("\t"); if (c.length < 10) return;
        S.disp[base(c[1])] = { paras: T.paragraphesHtml(c[7]), objet: c[8], sub: c[2].trim(), alinea: c[3] };
      });
      S.csv = true; S.res = {};
      analyserTout();
    }).catch(function () { S.csv = false; prechargerProchains(); });
  }
  function lireAmendement(am) {
    var k = base(am.num);
    if (S.disp[k]) return Promise.resolve(S.disp[k]);
    var url = SENAT + "/amendements/" + S.texte.session + "/" + S.texte.numero + "/" + (am.url || ("Amdt_" + k + ".html"));
    return lire(url, { pas: 600000 }).then(function (p) {
      if (!p) return null;
      var dsp = (p.match(/<!-- debut_dispositif -->([\s\S]*?)<!-- fin_dispositif -->/) || [])[1] || "";
      var obj = (p.match(/<!-- debut_objet -->([\s\S]*?)<!-- fin_objet -->/) || [])[1] || "";
      var sub = (p.match(/<!-- debut_subdivision -->([\s\S]*?)<!-- fin_subdivision -->/) || [])[1] || "";
      var avC = T.texteHtml((p.match(/<!-- debut_avis_commission -->([\s\S]*?)<!-- fin_avis_commission -->/) || [])[1] || "");
      var avG = T.texteHtml((p.match(/<!-- debut_avis_gouvernement -->([\s\S]*?)<!-- fin_avis_gouvernement -->/) || [])[1] || "");
      S.disp[k] = { paras: T.paragraphesHtml(dsp), objet: obj, sub: T.texteHtml(sub), avisC: avC, avisG: avG, page: true };
      return S.disp[k];
    }, function () { return null; });
  }
  function prechargerProchains() {
    if (!S.d) return;
    var file = S.d.amendements.filter(function (a) { return !a.sort && !S.disp[base(a.num)]; }).slice(0, 40);
    (function suivant(i) {
      if (i >= file.length) return;
      lireAmendement(file[i]).then(function () { delete S.res[file[i].k]; majBadge(file[i]); setTimeout(function () { suivant(i + 1); }, 120); });
    })(0);
  }

  /* ---------- 3. Consolidation ---------- */
  function articleDe(am) {
    var s = S.d.subdivisions[am.sub], lib = s.libelle;
    var cible = C.cibleSubdivision(lib);
    if (/annexe|état [a-z]\b|- État/i.test(lib)) return { cible: cible, article: null, annexe: true };
    if (cible.type === "article") return { cible: cible, article: S.parCle[cible.article] || null };
    if (cible.type === "intitule") return { cible: cible, article: { libelle: "Intitulé", alineas: [{ n: 1, texte: (S.art && S.art.titre) || "" }] } };
    return { cible: cible, article: null };
  }
  function consolider(am) {
    if (S.res[am.k]) return S.res[am.k];
    var dsp = S.disp[base(am.num)]; if (!dsp) return null;
    var cible = articleDe(am), an = C.analyser(dsp.paras), art = cible.article, opts = { annexe: cible.annexe };
    if (an.sousAmendement) {
      var pere = S.disp[String(an.sousAmendement)];
      art = { libelle: "Amendement n° " + an.sousAmendement, alineas: pere ? pere.paras.map(function (t, i) { return { n: i + 1, texte: t }; }) : [] };
      opts.sousAmendement = true;
      if (!pere) { var p = trouverNum(an.sousAmendement); if (p) lireAmendement(p).then(function () { delete S.res[am.k]; majBadge(am); if (S.sel === am.k) dessinerFiche(); }); }
    }
    if (!art && cible.cible.type === "article" && !cible.annexe) { var r0 = C.appliquer(null, an, opts); r0.diag.unshift({ niveau: "info", message: "Article introuvable dans le texte en discussion publié sur senat.fr." }); r0.niveau = "indisponible"; r0.analyse = an; return (S.res[am.k] = { r: r0, art: null, an: an }); }
    var r = C.appliquer(art, an, opts); r.analyse = an;
    return (S.res[am.k] = { r: r, art: art, an: an, sous: an.sousAmendement });
  }
  function niveau(am) {
    var c = consolider(am); if (!c) return null;
    return c.r.niveau;
  }
  function analyserTout() {
    if (!S.d) return;
    var file = S.d.amendements.slice(), i = 0;
    (function lot() {
      var fin = Math.min(file.length, i + 60);
      for (; i < fin; i++) { consolider(file[i]); majBadge(file[i]); }
      if (i < file.length) (window.requestIdleCallback || setTimeout)(lot, 30);
      else if (S.sel != null) dessinerFiche();
    })();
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
        if ((anciens[a.id] || null) !== (a.sort || null)) { change = true; delete S.res[a.k]; }
      });
      if (nv.amendements.length !== S.d.amendements.length) { S.res = {}; change = true; }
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
    return lire(DONNEES + "journal/" + cleTexte() + ".json", { json: true, pas: 60000 }).then(function (j) {
      S.journal = j;
    }).catch(function () { S.journal = null; });
  }
  /* Chapitres « article » des vidéos du jour : début horodaté de chaque article */
  function majVideo() {
    if (!S.d || !S.texte || !S.texte.aujourdhui) return Promise.resolve();
    return lire(VIDEOS + "senat_lives.json", { json: true, pas: 60000 }).then(function (lives) {
      var l = Object.keys(lives || {}).map(function (k) { return lives[k]; }).filter(function (x) { return /Séance publique/i.test(x.title || ""); });
      return Promise.all(l.map(function (x) {
        var id = (x.url || "").replace(/^\//, "");
        return Promise.all([lire(VIDEOS + "Datas/senat/" + id + "/content/data.nvs", { pas: 60000 }), lire(VIDEOS + "Datas/senat/" + id + "/content/liveplayer.nvs", { pas: 30000 })]);
      }));
    }).then(function (r) {
      var obs = [];
      (r || []).forEach(function (p) {
        var d = p[0] || "", lp = p[1] || "", st = +((lp.match(/starttime="(\d+)"/) || [])[1] || 0); if (!st) return;
        var tc = {}; lp.replace(/<synchro nid="\d+" id="(\d+)" timecode="(\d+)"/g, function (_, id, t) { tc[id] = +t; return _; });
        var dansTexte = false, mt = motsDe(S.texte.titre + " " + (S.mission || ""));
        d.replace(/<chapter id="(\d+)" label="([^"]*)"[\s\S]*?name="type" value="(\w+)"/g, function (_, id, lab, ty) {
          lab = T.decoder(lab);
          if (ty === "TI" && /\(Discussion|Explications de vote|Vote sur l/.test(lab)) { var m2 = motsDe(lab.split("(")[0]); dansTexte = m2.filter(function (w) { return mt.indexOf(w) >= 0; }).length >= Math.min(2, m2.length) && /Discussion des articles/.test(lab); }
          if (ty === "AR" && dansTexte && tc[id] != null) { var s = subdivisionDe(lab); if (s != null) obs.push({ t: st * 1000 + tc[id], sub: s, source: "vidéo" }); }
          return _;
        });
      });
      S.videoObs = obs;
    }).catch(function () {});
  }
  function cleSub(lib) {
    var s = T.canon(lib);
    var add = s.match(/^Article additionnel (avant|après)\s+(?:l’article|Article)\s+(.+)$/i);
    return add ? "add:" + C.cleArticle(add[2]) : "art:" + C.cleArticle(s);
  }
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
    function ajouter(t, num, quoi, source) { var k = parNum[base(num)]; if (k != null) out.push({ t: t, k: k, quoi: quoi, source: source }); }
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
  function calculer() {
    if (!S.d) return;
    var obs = observations(), courant = S.courant ? trouverNum(S.courant) : null;
    var f = S.cadence && S.cadence.facteurs_textes ? S.cadence.facteurs_textes[S.texte.session + "/" + S.texte.numero] : null;
    // l'heure du marqueur actuel : connue si on l'a vu changer (appareil ou journal)
    var deb = courant ? obs.filter(function (o) { return o.k === courant.k && o.quoi === "debut"; }).pop() : null;
    if (courant && !deb && S.courantDepuis && Date.now() - S.courantDepuis < 4 * 3600000 && obs.length) obs.push({ t: S.courantDepuis, k: courant.k, quoi: "debut", source: "marqueur" });
    S.est = H.estimer(S.d, obs, { params: S.cadence, plages: S.plages, facteurTexte: f || 1, courant: courant ? courant.k : null });
    S.est.obsUtiles = obs.length;
    dessinerDirect();
    dessinerHeures();
    if (S.sel != null) dessinerEnTeteFiche();
  }

  /* ---------- 6. Affichage : bandeau ---------- */
  function dessinerDirect() {
    var d = S.d, e = S.est; if (!d || !e) return;
    var tot = d.amendements.length, ex = d.amendements.filter(function (a) { return a.sort; }).length;
    $("d-avance").innerHTML = ""; $("d-avance").append(ex + " ", h("small", null, "/ " + tot + " examinés"));
    $("d-jauge").style.width = (tot ? ex / tot * 100 : 0) + "%";
    var dernier = d.amendements.filter(function (a) { return !a.sort; }).pop();
    var fin = dernier && e.amendements[dernier.k] ? e.amendements[dernier.k] : null;
    $("d-fin").textContent = fin ? "Fin estimée de l'examen : " + heureLisible(fin.haut === Infinity ? fin.t : fin.t) + (fin.t === Infinity ? "" : " (" + heureLisible(fin.bas) + " – " + heureLisible(fin.haut) + ")") : (tot ? "Tous les amendements sont examinés." : "Aucun amendement.");
    var toutVu = tot && ex === tot;
    var vif = !toutVu && S.courant && S.courantDepuis && Date.now() - S.courantDepuis < 3 * 3600000;
    $("d-point").className = "point" + (vif ? " vif" : "");
    var c = S.courant ? trouverNum(S.courant) : null;
    $("d-courant").parentNode.querySelector("h2").lastChild.textContent = toutVu ? "Dernier appelé" : "En cours";
    $("d-courant").textContent = c ? "Amendement n° " + c.num : (S.courant ? "n° " + S.courant : "—");
    $("d-courant-info").textContent = c ? (c.auteur + " · " + S.d.subdivisions[c.sub].libelle + (S.courantDepuis ? " · depuis " + hhmm(S.courantDepuis) : "")) : S.courant ? "Le marqueur de la séance désigne un amendement d'une autre partie du texte." : "Marqueur de la direction de la séance non publié pour ce texte.";
    var amh = e.rythmeHoraire, pd = Math.round(e.poidsDirect * 100);
    $("d-rythme").innerHTML = ""; $("d-rythme").append(amh ? String(amh).replace(".", ",") + " " : "—", h("small", null, amh ? "amendements / heure" : ""));
    $("d-rythme-info").textContent = (pd ? "Recalé à " + pd + " % sur la séance en cours (" + e.paires + " relevés)" : "Rythme de référence de la session, en attente de relevés en direct") + " · plages : " + (S.plagesSource || "—") + ".";
    $("maj").textContent = "Actualisé à " + hhmm(Date.now()) + ".";
  }

  /* ---------- 7. Affichage : liste ---------- */
  var RANGS = {};
  function passeFiltre(a) {
    var q = T.canon($("filtre").value || "").toLowerCase();
    if ($("f-avenir").checked && a.sort && !(S.courant && base(S.courant) === base(a.num))) return false;
    if ($("f-problemes").checked) { var n = niveau(a); if (!n || n === "ok" || n === "motion") return false; }
    if (!q) return true;
    var s = S.d.subdivisions[a.sub];
    return (a.num + " " + a.auteur + " " + s.libelle + " " + a.alinea).toLowerCase().indexOf(q) >= 0;
  }
  function dessinerListe() {
    var c = vider($("rangs")); RANGS = {};
    if (!S.d) return;
    var n = 0, divPrec = -1;
    S.d.amendements.forEach(function (a) {
      if (!passeFiltre(a)) return;
      n++;
      if (a.sub !== divPrec) {
        divPrec = a.sub;
        var s = S.d.subdivisions[a.sub];
        c.appendChild(h("div", { class: "div", "data-sub": s.idx }, [h("span", null, s.libelle.replace(/\s*\(appelé en priorité\)/, " · en priorité")), s.orateurs ? h("span", { style: "font-weight:500;color:var(--muted);font-size:12px" }, s.orateurs + " orateur" + (s.orateurs > 1 ? "s" : "") + " inscrit" + (s.orateurs > 1 ? "s" : "")) : null, h("span", { class: "h", id: "h-sub-" + s.idx }, "")]));
      }
      var r = h("div", { class: "rang" + (a.sort ? " passe" : "") + (S.sel === a.k ? " sel" : ""), tabindex: "0", role: "button", "data-k": a.k,
        onclick: function () { choisir(a.k); }, onkeydown: function (ev) { if (ev.key === "Enter") choisir(a.k); } }, [
        h("div", { class: "heure", id: "h-" + a.k }, a.sort ? "—" : "…"),
        h("div", { class: "num" }, [a.num.replace(/\s+rect\./, ""), h("small", null, (/rect/.test(a.num) ? a.num.replace(/^\S+\s*/, "") + " · " : "") + (a.alinea || "—"))]),
        h("div", { class: "auteur" }, [a.auteur || "—", a.dc || a.ident ? h("small", null, [a.dc ? "discussion commune" : "", a.ident ? (a.dc ? " · " : "") + "identiques" : ""].join("")) : null, a.sous ? h("small", null, "sous-amendement") : null]),
        h("div", { class: "badges", id: "b-" + a.k })
      ]);
      RANGS[a.k] = r; c.appendChild(r);
      majBadge(a);
    });
    if (!n) c.appendChild(h("div", { class: "vide" }, S.d.amendements.length ? "Aucun amendement ne correspond aux filtres." : "Aucun amendement sur ce texte."));
    dessinerHeures();
  }
  var BADGES = { ok: ["ok", "✓ s'insère"], alerte: ["alerte", "! à vérifier"], partiel: ["erreur", "✗ en partie"], erreur: ["erreur", "✗ ne s'insère pas"], info: ["alerte", "? à lire"], indisponible: ["neutre", "texte non publié"], motion: ["neutre", "motion"] };
  function majBadge(a) {
    var el = $("b-" + a.k); if (!el) return;
    vider(el);
    if (S.courant && base(S.courant) === base(a.num)) el.appendChild(h("span", { class: "b direct" }, "● en cours"));
    var nv = niveau(a), b = nv && BADGES[nv];
    if (b) el.appendChild(h("span", { class: "b " + b[0], title: "Contrôle de rédaction" }, b[1]));
    else if (S.csv === false && !a.sort) el.appendChild(h("span", { class: "b neutre" }, "…"));
    if (a.sort) el.appendChild(h("span", { class: "b sort" + (/adopt/i.test(a.sort) ? " adopte" : /rejet/i.test(a.sort) ? " rejete" : "") }, a.sort));
  }
  function dessinerHeures() {
    var e = S.est; if (!e || !S.d) return;
    var cour = S.courant ? base(S.courant) : null;
    S.d.amendements.forEach(function (a) {
      var el = $("h-" + a.k), r = RANGS[a.k]; if (!el) return;
      var x = e.amendements[a.k];
      if (r) r.classList.toggle("encours", !!(cour && base(a.num) === cour && !a.sort) || !!(x && x.enCours && !cour));
      vider(el);
      if (!x || x.passe) { el.textContent = "—"; return; }
      el.append(heureLisible(x.t), h("small", null, fourchette(x.bas, x.haut)));
    });
    S.d.subdivisions.forEach(function (s) { var el = $("h-sub-" + s.idx), x = e.subdivisions[s.idx]; if (el) el.textContent = x && !x.passe ? "vers " + heureLisible(x.t) : ""; });
    majBadges();
  }
  function majBadges() { if (S.d) S.d.amendements.forEach(function (a) { if (S.courant && RANGS[a.k]) majBadge(a); }); }

  /* ---------- 8. Fiche d'un amendement ---------- */
  function choisir(k) {
    S.sel = k;
    Object.keys(RANGS).forEach(function (kk) { RANGS[kk].classList.toggle("sel", +kk === k); });
    var am = S.d.amendements[k];
    history.replaceState(null, "", location.search + "#a" + encodeURIComponent(base(am.num)));
    $("fiche").classList.add("ouverte");
    dessinerFiche();
    lireAmendement(am).then(function (d) {
      if (d && d.page && !S.res[k]) majBadge(am);
      if (S.sel === k) dessinerFiche();
    });
  }
  function dessinerEnTeteFiche() {
    var am = S.d.amendements[S.sel]; if (!am) return;
    var s = S.d.subdivisions[am.sub], x = S.est && S.est.amendements[am.k], dsp = S.disp[base(am.num)];
    $("f-titre").textContent = (am.sous ? "Sous-amendement" : "Amendement") + " n° " + am.num;
    $("f-meta").textContent = [am.auteur, s.libelle, am.alinea ? "alinéa : " + am.alinea : null].filter(Boolean).join(" · ");
    var l = vider($("f-ligne"));
    if (am.sort) l.appendChild(h("span", { class: "b sort" + (/adopt/i.test(am.sort) ? " adopte" : /rejet/i.test(am.sort) ? " rejete" : "") }, am.sort));
    else if (x) l.appendChild(h("span", { class: "b sort" }, "Passage estimé : " + heureLisible(x.t) + (isFinite(x.haut) ? " (" + fourchette(x.bas, x.haut) + ")" : "")));
    var nv = niveau(am), b = nv && BADGES[nv]; if (b) l.appendChild(h("span", { class: "b " + b[0] }, b[1]));
    if (dsp && dsp.avisC) l.appendChild(h("span", { class: "b neutre" }, "Commission : " + dsp.avisC));
    if (dsp && dsp.avisG) l.appendChild(h("span", { class: "b neutre" }, "Gouvernement : " + dsp.avisG));
    l.appendChild(h("a", { href: SENAT + "/amendements/" + S.texte.session + "/" + S.texte.numero + "/" + (am.url || "Amdt_" + base(am.num) + ".html"), target: "_blank", rel: "noopener", style: "font-size:13px;margin-left:auto" }, "senat.fr ↗"));
  }
  function dessinerFiche() {
    if (S.sel == null || !S.d) return;
    dessinerEnTeteFiche();
    var am = S.d.amendements[S.sel], c = consolider(am), corps = vider($("corps"));
    [].forEach.call(document.querySelectorAll("#onglets button"), function (b) {
      b.setAttribute("aria-selected", b.dataset.o === S.onglet ? "true" : "false");
      if (b.dataset.o === "controle" && c) { var n = c.r.diag.filter(function (d) { return d.niveau !== "info"; }).length; b.innerHTML = "Contrôle de rédaction" + (n ? '<span class="compte">' + n + "</span>" : ""); }
    });
    if (!c) { corps.appendChild(h("div", { class: "vide" }, "Lecture du dispositif de l'amendement…")); return; }
    if (S.onglet === "texte") ongletTexte(corps, am, c);
    else if (S.onglet === "code") ongletCode(corps, am, c);
    else if (S.onglet === "controle") ongletControle(corps, am, c);
    else ongletDispositif(corps, am);
  }
  function rendreDiff(avant, apres) {
    var f = document.createDocumentFragment();
    T.diff(avant, apres).forEach(function (x) { f.appendChild(x.t === "=" ? document.createTextNode(x.s) : h(x.t === "+" ? "ins" : "del", null, x.s)); });
    return f;
  }
  function texteAlinea(t, tableau) {
    if (!tableau && t.indexOf(" ‖ ") < 0) return document.createTextNode(t);
    var tb = h("table", { class: "tab" });
    t.split(" ‖ ").forEach(function (l) { tb.appendChild(h("tr", null, l.split(" | ").map(function (c) { return h("td", null, c); }))); });
    return tb;
  }
  /* Article consolidé : alinéas modifiés et leur voisinage ; le reste est replié */
  function rendreArticle(lignes, tout) {
    var bloc = h("div", { class: "texte" }), garder = lignes.map(function (l) { return l.etat !== "="; });
    if (!tout) lignes.forEach(function (l, i) { if (l.etat !== "=") { if (i > 0) garder[i - 1] = garder[i - 1] || "ctx"; if (i < lignes.length - 1) garder[i + 1] = garder[i + 1] || "ctx"; } });
    var plie = 0;
    function repli() { if (!plie) return; var n = plie; plie = 0; bloc.appendChild(h("div", { class: "al repli", onclick: function () { rendre(true); } }, [h("span"), "… " + n + " alinéa" + (n > 1 ? "s" : "") + " inchangé" + (n > 1 ? "s" : "") + " (tout afficher)"])); }
    var rendre = function (t) { var p = bloc.parentNode; if (p) p.replaceChild(rendreArticle(lignes, t), bloc); };
    lignes.forEach(function (l, i) {
      if (!tout && !garder[i]) { plie++; return; }
      repli();
      var cl = "al" + (l.etat === "~" ? " mod" : l.etat === "+" ? " ajout" : l.etat === "-" ? " suppr" : "");
      var t = h("div", { class: "t" });
      if (l.etat === "~") { if (l.avant.indexOf(" ‖ ") >= 0) t.appendChild(texteAlinea(l.texte)); else t.appendChild(rendreDiff(l.avant, l.texte)); }
      else t.appendChild(texteAlinea(l.etat === "-" ? l.avant : l.texte));
      bloc.appendChild(h("div", { class: cl }, [h("span", { class: "p", title: l.n ? "alinéa " + l.n : "alinéa inséré" }, l.n ? String(l.n) : "+"), t]));
    });
    repli();
    return bloc;
  }
  function ongletTexte(corps, am, c) {
    var r = c.r;
    if (r.motion) { corps.appendChild(h("p", { class: "consigne" }, "Motion de procédure : elle ne modifie pas le texte.")); ongletDispositif(corps, am); return; }
    if (r.niveau === "indisponible") { corps.appendChild(h("p", { class: "consigne" }, r.diag[0] ? r.diag[0].message : "Texte de référence non disponible.")); ongletDispositif(corps, am); return; }
    var titre = c.sous ? "Amendement n° " + c.sous + " tel qu'il résulterait de ce sous-amendement" : r.intitule ? "Intitulé" : r.nouvelArticle && !r.lignes.length ? "Article additionnel inséré " + (S.d.subdivisions[am.sub].libelle.replace(/^Article additionnel\s*/i, "")) : (c.art && c.art.libelle) + " du texte en discussion, si l'amendement était adopté";
    corps.appendChild(h("p", { class: "consigne" }, [h("b", null, titre), r.articleSupprime ? " — l'article est supprimé." : "", " En vert : ce que l'amendement ajoute ; en rouge barré : ce qu'il retire."]));
    if (r.intitule) { corps.appendChild(h("div", { class: "texte" }, rendreDiff(c.art ? c.art.alineas[0].texte : "", r.intitule))); return; }
    corps.appendChild(rendreArticle(C.lignesConsolidees(r), r.lignes.length < 8));
    var err = r.diag.filter(function (d) { return d.niveau === "erreur" || d.niveau === "alerte"; });
    if (err.length) corps.appendChild(h("p", { class: "note" }, [h("b", null, err.length + " point" + (err.length > 1 ? "s" : "") + " de rédaction à vérifier"), " — voir l'onglet « Contrôle de rédaction »."]));
  }
  /* Couche code : texte de la commission (A0) et texte amendé (A1) appliqués au code en vigueur */
  function ongletCode(corps, am, c) {
    var r = c.r;
    if (r.motion || r.niveau === "indisponible" || c.sous) { corps.appendChild(h("p", { class: "consigne" }, c.sous ? "Pour un sous-amendement, voyez l'effet sur le code dans la fiche de l'amendement qu'il modifie." : "Pas d'effet sur un code à afficher pour cet amendement.")); return; }
    var A0 = c.art && !r.nouvelArticle ? c.art.alineas.map(function (a) { return a.texte; }) : (c.art && c.art.alineas.length ? c.art.alineas.map(function (a) { return a.texte; }) : []);
    var A1 = C.texteResultant(r);
    if (c.cible === "additionnel" || !c.art) A0 = [];
    var M0 = K.analyserLoi(A0).modifications, M1 = K.analyserLoi(A1).modifications;
    var cles = []; M0.concat(M1).forEach(function (m) { if (cles.indexOf(m.cle) < 0) cles.push(m.cle); });
    // ne garder que les articles de code que l'amendement change
    var parCle0 = {}, parCle1 = {}; M0.forEach(function (m) { parCle0[m.cle] = m; }); M1.forEach(function (m) { parCle1[m.cle] = m; });
    var touches = cles.filter(function (k) { return JSON.stringify(ops(parCle0[k])) !== JSON.stringify(ops(parCle1[k])); });
    if (!touches.length) {
      corps.appendChild(h("p", { class: "consigne" }, cles.length ? "L'amendement ne change pas les articles de code modifiés par cet article (il porte sur une disposition non codifiée, ou sa modification n'a pas été reconnue)." : "Cet article ne modifie pas d'article de code reconnu (disposition autonome, rapport, gage…)."));
      if (cles.length) touches = cles;
      else return;
    }
    var bas = h("div", { class: "bascule" }, [
      h("button", { type: "button", "aria-pressed": S.comparaison === "commission" ? "true" : "false", onclick: function () { S.comparaison = "commission"; dessinerFiche(); } }, "Effet de l'amendement"),
      h("button", { type: "button", "aria-pressed": S.comparaison === "vigueur" ? "true" : "false", onclick: function () { S.comparaison = "vigueur"; dessinerFiche(); } }, "Par rapport au droit en vigueur")
    ]);
    corps.appendChild(h("p", { class: "consigne" }, S.comparaison === "commission" ? "Rédaction de l'article de code si l'amendement était adopté, comparée à celle qui résulterait du texte de la commission." : "Rédaction de l'article de code si l'amendement était adopté, comparée au droit en vigueur (Légifrance)."));
    corps.appendChild(bas);
    var sansCodes = !S.codes;
    touches.forEach(function (k) {
      var m0 = parCle0[k], m1 = parCle1[k], m = m1 || m0;
      var src = S.codes && S.codes.articles ? S.codes.articles[(m.code || ("loi " + (m.loi || {}).num)) + "|" + m.article] : null;
      var enVigueur = src ? (src.alineas || K.alineasCode(src.texteHtml)) : null;
      var titre = (m.nature === "creation" ? "Nouvel article " : "Article ") + m.article + " " + (m.code ? "du " + m.code.charAt(0).toLowerCase() + m.code.slice(1) : m.loi ? "de la " + m.loi.nature + " n° " + m.loi.num + " du " + m.loi.date : "");
      var bloc = h("div", { class: "bloc-code" }, [h("h3", null, [titre, !m1 ? h("span", { class: "b erreur" }, "modification supprimée par l'amendement") : !m0 ? h("span", { class: "b ok" }, "modification ajoutée par l'amendement") : null, src ? h("a", { href: src.url, target: "_blank", rel: "noopener" }, "Légifrance ↗") : null])]);
      if (!enVigueur && m.nature !== "creation") {
        bloc.appendChild(h("div", { class: "texte", style: "font-family:var(--sans);font-size:13.5px;color:var(--muted)" }, sansCodes ? "Texte en vigueur pas encore disponible : la tâche « Articles de code en vigueur (base LEGI) » n'a pas encore traité ce texte." : "Article introuvable dans la base LEGI (article créé par un autre article du texte, ou référence à vérifier)."));
        var lst = h("ul", { style: "margin:6px 12px 12px;font-size:13.5px" });
        (m1 ? m1.ops : []).forEach(function (o) { lst.appendChild(h("li", null, o.source)); });
        bloc.appendChild(lst); corps.appendChild(bloc); return;
      }
      var base0 = enVigueur || [];
      var r0 = m0 ? K.appliquerCode(base0, m0) : null, r1 = m1 ? K.appliquerCode(base0, m1) : null;
      var t0 = r0 ? C.texteResultant(r0) : base0.slice(), t1 = r1 ? C.texteResultant(r1) : base0.slice();
      if (m1 && m1.nature === "abrogation") t1 = [];
      var refL = S.comparaison === "commission" ? t0 : base0;
      bloc.appendChild(rendreArticle(alignerAlineas(refL, t1), false));
      var dd = (r1 ? r1.diag : []).filter(function (d) { return d.niveau !== "info"; });
      if (dd.length) { var ul = h("ul", { class: "diag", style: "margin:4px 12px 12px" }); dd.forEach(function (d) { ul.appendChild(itemDiag(d)); }); bloc.appendChild(ul); }
      corps.appendChild(bloc);
    });
  }
  function ops(m) { return m ? m.ops.map(function (o) { return [o.action, o.x, o.y, o.valeur, (o.contenu || []).join("¶"), JSON.stringify(o.chemin || [])]; }) : null; }
  /* Aligne deux rédactions alinéa par alinéa (plus longue sous-suite commune), pour afficher les différences */
  function alignerAlineas(a, b) {
    var n = a.length, m = b.length, L = [];
    for (var i = 0; i <= n; i++) L.push(new Int16Array(m + 1));
    for (i = n - 1; i >= 0; i--) for (var j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    var out = [], num = 0; i = 0; j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) { out.push({ n: ++num, texte: b[j], avant: a[i], etat: "=" }); i++; j++; }
      else {
        var sa = [], sb = [];
        while (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1]) && !(j < m && a[i] === b[j])) { sa.push(a[i]); i++; }
        while (j < m && (i >= n || L[i][j + 1] > L[i + 1][j] || !sa.length) && !(i < n && a[i] === b[j])) { sb.push(b[j]); j++; if (i < n && a[i] === b[j]) break; }
        var p = Math.min(sa.length, sb.length);
        for (var q = 0; q < p; q++) out.push({ n: ++num, texte: sb[q], avant: sa[q], etat: "~" });
        for (q = p; q < sa.length; q++) out.push({ n: null, texte: "", avant: sa[q], etat: "-" });
        for (q = p; q < sb.length; q++) out.push({ n: ++num, texte: sb[q], avant: "", etat: "+" });
        if (!sa.length && !sb.length) { if (i < n) { out.push({ n: null, texte: "", avant: a[i], etat: "-" }); i++; } else if (j < m) { out.push({ n: ++num, texte: b[j], avant: "", etat: "+" }); j++; } }
      }
    }
    return out;
  }
  function itemDiag(d) {
    var ic = { erreur: "✗", alerte: "!", info: "i", ok: "✓" }[d.niveau] || "·";
    return h("li", { class: d.niveau }, [h("b", null, ic), h("div", null, [d.message, d.source ? h("small", null, "« " + d.source + " »") : null])]);
  }
  function ongletControle(corps, am, c) {
    var r = c.r, ul = h("ul", { class: "diag" });
    var nb = r.ops, ok = r.applique;
    if (r.motion) ul.appendChild(itemDiag({ niveau: "info", message: "Motion de procédure : pas d'insertion dans le texte." }));
    else if (r.niveau === "ok") ul.appendChild(itemDiag({ niveau: "ok", message: (nb > 1 ? "Les " + nb + " instructions de l'amendement s'appliquent" : "L'instruction de l'amendement s'applique") + " au texte en discussion sans difficulté : les mots visés existent à l'alinéa indiqué, les numéros d'alinéas et le nombre d'alinéas annoncés sont cohérents." }));
    else ul.appendChild(itemDiag({ niveau: r.niveau === "alerte" ? "alerte" : "erreur", message: ok + " instruction" + (ok > 1 ? "s" : "") + " sur " + nb + " appliquée" + (ok > 1 ? "s" : "") + " automatiquement." }));
    r.diag.forEach(function (d) { ul.appendChild(itemDiag(d)); });
    corps.appendChild(ul);
    // contrôle au niveau du code, si les textes en vigueur sont disponibles
    if (S.codes && !r.motion && c.art) {
      var M1 = K.analyserLoi(C.texteResultant(r)).modifications, n = 0, ul2 = h("ul", { class: "diag" });
      M1.forEach(function (m) {
        var src = S.codes.articles[(m.code || ("loi " + (m.loi || {}).num)) + "|" + m.article]; if (!src) return;
        K.appliquerCode(src.alineas || K.alineasCode(src.texteHtml), m).diag.forEach(function (d) { if (d.niveau === "info") return; n++; ul2.appendChild(itemDiag({ niveau: d.niveau, message: "Article " + m.article + " : " + d.message, source: d.source })); });
      });
      if (n) { corps.appendChild(h("p", { class: "consigne", style: "margin-top:14px" }, h("b", null, "Dans le code en vigueur"))); corps.appendChild(ul2); }
    }
    corps.appendChild(h("p", { class: "note" }, "Le contrôle vérifie que chaque instruction trouve sa cible : alinéa existant, mots présents (et une seule fois, sauf précision), nombre d'alinéas annoncé égal au nombre rédigé, alinéa « rétabli » effectivement supprimé. Il ne juge pas le fond."));
  }
  function ongletDispositif(corps, am) {
    var d = S.disp[base(am.num)];
    if (!d) { corps.appendChild(h("div", { class: "vide" }, "Lecture du dispositif…")); return; }
    var b = h("div", { class: "texte dispo" });
    d.paras.forEach(function (p) { b.appendChild(h("p", null, p)); });
    corps.appendChild(h("p", { class: "consigne" }, h("b", null, "Dispositif")));
    corps.appendChild(b);
    if (d.objet) { corps.appendChild(h("p", { class: "consigne", style: "margin-top:14px" }, h("b", null, "Objet"))); var o = h("div", { class: "texte dispo", style: "font-size:14.5px" }); T.paragraphesHtml(d.objet).forEach(function (p) { o.appendChild(h("p", null, p)); }); corps.appendChild(o); }
  }

  /* ---------- 9. Événements et boucle ---------- */
  $("choix-texte").addEventListener("change", function () { var t = S.textes[+this.value]; if (t) ouvrir(t); });
  function ouvrirSaisie() {
    var v = $("autre-texte").value.trim(), m = v.match(/^(\d{4})\s*[-–]\s*(\d{4})\s*\/\s*(\d+)$/) || v.match(/^(\d+)$/);
    if (!m) { $("autre-texte").focus(); return; }
    var t = m.length > 2 ? { session: m[1] + "-" + m[2], numero: m[3] } : { session: sessionCourante(), numero: m[1] };
    t.ld = "liste_discussion"; t.titre = ""; ouvrir(t);
  }
  function sessionCourante() { var d = new Date(), y = d.getFullYear(); return d.getMonth() >= 9 ? y + "-" + (y + 1) : (y - 1) + "-" + y; }
  $("ouvrir-texte").addEventListener("click", ouvrirSaisie);
  $("autre-texte").addEventListener("keydown", function (e) { if (e.key === "Enter") ouvrirSaisie(); });
  ["filtre", "f-avenir", "f-problemes"].forEach(function (id) { $(id).addEventListener("input", dessinerListe); });
  $("onglets").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; S.onglet = b.dataset.o; dessinerFiche(); });
  $("fermer").addEventListener("click", function () { $("fiche").classList.remove("ouverte"); });

  var tours = 0;
  function boucle() {
    if (!S.texte || document.hidden) return;
    tours++;
    var p = [majDirect(false)];
    if (tours % 3 === 0) p.push(lireJournal(), majVideo());
    if (tours % 30 === 0) p.push(majPlages());
    Promise.all(p).then(calculer);
  }
  setInterval(boucle, 20000);
  setInterval(function () { if (S.est) calculer(); }, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) boucle(); });

  /* Démarrage : texte demandé dans l'adresse, sinon texte en séance */
  var q = new URLSearchParams(location.search), demande = (q.get("texte") || "").match(/^(\d{4}-\d{4})\/(\d+)$/);
  chargerListeTextes().then(function () {
    if (demande) {
      var ld = q.get("partie") ? "liste_discussion_" + q.get("partie") : "liste_discussion";
      var t = S.textes.filter(function (x) { return x.session === demande[1] && x.numero === demande[2] && x.ld === ld; })[0] || { session: demande[1], numero: demande[2], ld: ld, titre: "" };
      return ouvrir(t);
    }
    return texteEnSeance().then(function (t) { if (t) return ouvrir(t); vider($("rangs")).appendChild(h("div", { class: "vide" }, "Aucun texte inscrit à l'ordre du jour cette semaine. Saisissez un texte (ex. 2026-2027/89).")); });
  });
})();
