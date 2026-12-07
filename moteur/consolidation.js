/* Consolidation niveau 1 : insère un amendement dans l'article du texte en discussion.
   Lit le dispositif (paragraphes), le traduit en opérations, les applique aux alinéas numérotés
   (pastilles du Sénat), et contrôle la rédaction à chaque étape.
   Navigateur : window.AC_CONSOLIDATION ; Node : require('./consolidation'). */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique(require("./texte"));
  else racine.AC_CONSOLIDATION = fabrique(racine.AC_TEXTE);
})(typeof self !== "undefined" ? self : this, function (T) {
  "use strict";

  /* ------------------------------------------------------------------ */
  /* 1. Lecture du texte en discussion (page « Texte » de l'application En séance) */
  /* ------------------------------------------------------------------ */
  function lireTexte(html) {
    var s = String(html || "");
    var titre = (s.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1];
    var blocs = s.split(/<article class="article/);
    var articles = [], ancres = [];
    var reAncre = /id="(AMELI_SUB_\d+__[^"]+)"/g, m;
    while ((m = reAncre.exec(s))) ancres.push({ pos: m.index, id: m[1] });
    var pos = blocs[0].length;
    for (var b = 1; b < blocs.length; b++) {
      var bloc = blocs[b];
      var h2 = bloc.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
      var libelle = h2 ? T.texteHtml(h2[1]) : "";
      var ancre = null; for (var a = ancres.length - 1; a >= 0; a--) if (ancres[a].pos < pos) { ancre = ancres[a].id; break; }
      pos += bloc.length + 23;
      if (!/^(Article|Intitul)/i.test(libelle)) continue;
      var alineas = [], intit = null, rp = /<p class="(\w+)"([^>]*)>([\s\S]*?)<\/p>|<div([^>]*data-pastille="\d+"[^>]*)>\s*(<table[\s\S]*?<\/table>)\s*<\/div>/g, p;
      while ((p = rp.exec(bloc))) {
        if (p[5]) { // alinéa sous forme de tableau
          var lignesT = [], rr = /<tr[^>]*>([\s\S]*?)<\/tr>/g, tr;
          while ((tr = rr.exec(p[5]))) {
            var cells = [], rc = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g, td;
            while ((td = rc.exec(tr[1]))) cells.push(T.texteHtml(td[1]).replace(/(?:\s*\.){3,}\s*$/, "").trim());
            lignesT.push(cells);
          }
          alineas.push({ n: +(p[4].match(/data-pastille="(\d+)"/) || [])[1], texte: lignesT.map(function (c) { return c.join(" | "); }).join(" ‖ "), tableau: true });
          continue;
        }
        var cl = p[1], attrs = p[2], t = T.texteHtml(p[3]);
        var past = (attrs.match(/data-pastille="(\d+)"/) || [])[1];
        if (cl === "TCIntArticle") { intit = t; continue; }
        if (!t) continue;
        if (past) alineas.push({ n: +past, texte: t });
        else if (cl === "TCTexte" || cl === "TCPrLoi") alineas.push({ n: alineas.length + 1, texte: t });
      }
      var art = { libelle: libelle, cle: cleArticle(libelle), ancre: ancre, mention: intit, alineas: alineas,
        supprime: /\(Supprimé\)/i.test(libelle) || (alineas.length <= 1 && /^\(Supprimé\)$/i.test((alineas[0] || {}).texte || "")) };
      articles.push(art);
    }
    var prLoi = s.match(/<p class="TCPrLoi"[^>]*>([\s\S]*?)<\/p>/);
    return { titre: prLoi ? T.texteHtml(prLoi[1]) : titre ? T.texteHtml(titre) : null, articles: articles };
  }

  /* « Article 6 bis A (Supprimé) (appelé en priorité) » → « 6 bis A » ; « Article 1er » → « 1 » */
  function cleArticle(lib) {
    var s = T.canon(lib).replace(/\((?:Supprimé|Non modifié|appelé en priorité|précédemment réservé|suite|pour coordination|nouveau)\)/gi, "")
      .replace(/^Article\s+/i, "").replace(/\s+/g, " ").trim();
    s = s.replace(/^(\d+)\s*(?:er|re)\b/i, "$1").replace(/\s*\((?:annexe|tableau)\)\s*$/i, "");
    if (/^unique/i.test(s)) return "unique";
    if (/^liminaire/i.test(s)) return "liminaire";
    return s.toLowerCase();
  }
  /* Cible d'un amendement d'après son libellé de subdivision dans le dérouleur */
  function cibleSubdivision(lib) {
    var s = T.canon(lib || "");
    var add = s.match(/^(?:Article additionnel|art\. add\.)\s+(avant|après)\s+(?:l’)?(?:Article|art\.)\s+(.+)$/i);
    if (add) return { type: "additionnel", position: add[1].toLowerCase(), article: cleArticle(add[2]) };
    if (/^Intitulé/i.test(s)) return { type: "intitule" };
    if (/^Article/i.test(s)) return { type: "article", article: cleArticle(s) };
    if (/^(TITRE|Chapitre|Section|Sous-section|Partie|Livre)\b/i.test(s)) return { type: "division", libelle: s };
    return { type: "autre", libelle: s };
  }

  /* ------------------------------------------------------------------ */
  /* 2. Lecture du dispositif : paragraphes → opérations                 */
  /* ------------------------------------------------------------------ */
  var ART = "(?:les?|la|l’|des)\\s*";
  var NOMS = "(?:mots?|références?|taux|montants?|dates?|années?|nombres?|chiffres?|sommes?|pourcentages?|âges?|signes?|mentions?|durées?|seuils?|délais?|numéros?|termes?|expressions?|phrases?|lettres?|caractères?|ponctuations?|virgules?)";
  var RE_PART = /^((?:[IVXLC]+|[A-Z]{1,2})\s*(?:\(nouveau\))?\s*\.\s*[–—-]\s*)(.*)$/;
  var RE_ENUM = /^(\d+°|[a-z]\)|\(?\d+\))\s+(?=(?:Supprimer|Remplacer|Après|Avant|Au début|Compléter|Rédiger|Insérer|Rétablir|À la fin|Alinéas?)\b)/;
  var RE_ALINEAS = /^(?:(?:aux\s+|à\s+l’|à\s+la\s+|à\s+|au\s+)?)alinéas?\s+(\d+(?:\s*(?:,|et|à)\s*\d+)*)(?:\s*,\s*(.+?))?\s*[.:]?$/i;
  var RE_ALINEA_ORD = /^(?:(premier|dernier|avant-dernier|second|[a-zé]+ième|\d+e)\s+alinéa)(?:\s*,\s*(.+?))?\s*[.:]?$/i;

  function estEnTete(p) {
    var q = p, mp = q.match(RE_PART); if (mp && mp[2]) q = mp[2];
    return RE_ALINEAS.test(q) || RE_ALINEA_ORD.test(q) ||
      /^(Après|Avant) l’alinéa \d+/i.test(q) ||
      /^(Après|Avant) l’article [\dA-Za-z ]{1,25}(,|$)/i.test(q) && !/ du | de la | de l’/.test(q.split(",")[0]) ||
      /^Amendement\s*(?:n°)?\s*\d+/i.test(q) ||
      /^(Compléter|Supprimer|Rédiger|Remplacer|Rétablir|Insérer) (cet|ces|cette|le|la|les|un|une|deux|trois) /.test(q) && q.length < 120 && /(alinéa|article|phrase|mots?|référence|amendement|intitulé|division|paragraphe|taux|date|montant)/.test(q);
  }

  function retirerGuillemets(s) {
    s = T.canon(s).replace(/\s*[;.]?\s*$/, function (f) { return f; });
    var m = s.match(/^«\s*([\s\S]*?)\s*»\s*[;.,]?$/);
    if (m && (m[1].match(/«/g) || []).length === (m[1].match(/»/g) || []).length) return m[1];
    return s.replace(/\s*[;]$/, "");
  }
  /* « X » … : lit un groupe entre guillemets en tenant compte des guillemets imbriqués. Renvoie {texte, reste} */
  function lireGuillemets(s) {
    var i = s.indexOf("«"); if (i < 0) return null;
    var prof = 0;
    for (var j = i; j < s.length; j++) {
      if (s[j] === "«") prof++;
      else if (s[j] === "»") { prof--; if (prof === 0) return { texte: T.canon(s.slice(i + 1, j)), reste: s.slice(j + 1), avant: s.slice(0, i) }; }
    }
    return null;
  }

  function lirePortee(txt) {
    // « 5 », « 5 et 6 », « 5 à 8 », « 5, 7 et 9 » → liste de numéros
    var out = [], parties = txt.replace(/\s+/g, " ").split(/\s*(?:,|\bet\b)\s*/);
    parties.forEach(function (p) {
      var r = p.match(/^(\d+)\s*à\s*(\d+)$/);
      if (r) { for (var k = +r[1]; k <= +r[2] && k - r[1] < 500; k++) out.push(k); }
      else if (/^\d+$/.test(p)) out.push(+p);
    });
    return out;
  }
  function lirePhrase(s) {
    if (!s) return null;
    var m = s.match(/^(?:à la\s+|à\s+)?(\S+)\s+phrase$/i) || s.match(/^(\S+)\s+et\s+(\S+)\s+phrases$/i);
    return m ? T.ordinal(m[1]) : null;
  }

  /* Analyse le dispositif. Renvoie { ops:[…], diag:[…], motion:bool, sousAmendement: n° | null } */
  function analyser(paragraphes) {
    var P = (paragraphes || []).map(T.canon).filter(Boolean);
    var ops = [], diag = [], res = { ops: ops, diag: diag, motion: false, sousAmendement: null, paragraphes: P };
    var portee = { type: "article" }, insertion = null, i = 0;
    if (P.length && (/^En application de l’article 44/i.test(P[0]) || /^Le Sénat (décide|déclare|oppose)/i.test(P[0]))) {
      res.motion = true; return res;
    }
    function suivant() { return i < P.length ? P[i] : null; }
    function contenuJusquEnTete() {
      var c = [];
      while (i < P.length && !estEnTete(P[i])) { c.push(P[i]); i++; }
      return c;
    }
    function lireValeur(reste, mode) {
      // valeur d'une opération sur des mots : en ligne (« … ») ou paragraphe suivant
      reste = (reste || "").trim();
      if (reste) {
        var g = lireGuillemets(reste);
        if (g) return { v: g.texte, apres: g.reste.trim() };
        return { v: retirerGuillemets(reste), apres: "" };
      }
      var p = suivant(); if (p === null) return { v: null, apres: "" };
      if (mode === "seul" && estEnTete(p) && !/^«/.test(p)) return { v: null, apres: "" };
      i++;
      return { v: retirerGuillemets(p), apres: "" };
    }
    function ajouter(op, source) { op.portee = op.portee || portee; op.source = source; ops.push(op); }

    while (i < P.length) {
      var brut = P[i], p = brut; i++;
      var mp = p.match(RE_PART); if (mp && mp[2]) p = mp[2];
      var me = p.match(RE_ENUM); if (me) p = p.slice(me[0].length);
      p = p.replace(/^[–—-]\s+/, "");
      // « Pour compenser la perte de recettes résultant du I, compléter cet article … » : la justification ne compte pas.
      var mPour = p.match(/^Pour (?:compenser|gager|tenir compte|assurer)[^,]{0,160},\s*(.+)$/i);
      if (mPour) p = mPour[1].charAt(0).toUpperCase() + mPour[1].slice(1);
      var m;

      // Sous-amendement : « Amendement n° 17, alinéa 3 »
      if ((m = p.match(/^(?:Sous-amendement\s+à\s+l’)?[Aa]mendement\s*(?:n°|no|n°)?\s*(\d+)(?:\s*rect\.?(?:\s*\w+)?)?\s*(?:,\s*(.*))?$/i))) {
        res.sousAmendement = +m[1];
        portee = { type: "article" }; insertion = null;
        if (m[2]) {
          var q = m[2].trim();
          var ma = q.match(RE_ALINEAS), mo = q.match(RE_ALINEA_ORD);
          if (ma) portee = { type: "alineas", n: lirePortee(ma[1]), phrase: lirePhrase(ma[2]) };
          else if (mo) portee = { type: "alineas", ord: T.ordinal(mo[1]), phrase: lirePhrase(mo[2]) };
          else if ((m = q.match(/^(après|avant) l’alinéa (\d+)/i))) insertion = { position: m[1].toLowerCase(), n: +m[2] };
        }
        continue;
      }
      // Portée : « Alinéa 5 », « Alinéas 7 à 10 », « Alinéa 2, première phrase »
      if ((m = p.match(RE_ALINEAS)) && m[2] && /tableau|colonne|ligne/i.test(m[2])) { portee = { type: "alineas", n: lirePortee(m[1]), tableau: true }; diag.push({ niveau: "info", message: "Modification d'un tableau : la position dans le tableau (ligne, colonne) n'est pas vérifiée.", source: brut }); continue; }
      if (/^\d+°\s+|^(Première|Deuxième|Troisième|Quatrième|Cinquième|Sixième|Septième|Huitième|Neuvième|Dixième|Dernière|Avant-dernière|\S+ième) (ligne|colonne)\b/i.test(brut) && portee.tableau && /(ligne|colonne)\s*$/i.test(p)) continue;
      if ((m = p.match(RE_ALINEAS))) { portee = { type: "alineas", n: lirePortee(m[1]), phrase: lirePhrase(m[2]), complement: m[2] && !lirePhrase(m[2]) ? m[2] : null }; insertion = null; continue; }
      if ((m = p.match(RE_ALINEA_ORD))) { portee = { type: "alineas", ord: T.ordinal(m[1]), phrase: lirePhrase(m[2]) }; insertion = null; continue; }
      // « Après l'alinéa 9 » (éventuellement suivi de « , insérer … »)
      if ((m = p.match(/^(Après|Avant) l’alinéa (\d+)\s*(?:,\s*(.*))?$/i))) {
        insertion = { position: m[1].toLowerCase(), n: +m[2] }; portee = { type: "alineas", n: [+m[2]] };
        if (m[3]) { P.splice(i, 0, m[3].charAt(0).toUpperCase() + m[3].slice(1)); }
        continue;
      }
      // « Après l'article 14 » (article additionnel)
      if ((m = p.match(/^(Après|Avant) l’article ([^,]{1,30}?)\s*(?:,\s*(.*))?$/i)) && !/ du | de la | de l’/.test(m[2])) {
        insertion = { position: m[1].toLowerCase(), article: cleArticle(m[2]) }; portee = { type: "article" };
        if (m[3]) P.splice(i, 0, m[3].charAt(0).toUpperCase() + m[3].slice(1));
        continue;
      }
      if (/^(?:Insérer|insérer) un article additionnel ainsi rédigé\s*:?$/i.test(p)) {
        var c0 = contenuJusquEnTete();
        ajouter({ action: "articleAdditionnel", position: insertion, contenu: c0 }, brut);
        insertion = null; continue;
      }
      // Suppressions
      if (/^Supprimer cet article\.?$/i.test(p)) { ajouter({ action: "supprimerArticle", portee: { type: "article" } }, brut); continue; }
      if (/^Supprimer (cet|ces) alinéas?\.?$/i.test(p)) { ajouter({ action: "supprimerAlineas" }, brut); continue; }
      if (/^Supprimer cet amendement\.?$/i.test(p)) { ajouter({ action: "supprimerArticle", portee: { type: "article" } }, brut); continue; }
      if ((m = p.match(/^Supprimer (cette phrase|la (\S+) phrase|les (\S+) et (\S+) phrases|les deux dernières phrases)\.?$/i))) {
        var phs = m[1] === "cette phrase" ? [portee.phrase] : m[2] ? [T.ordinal(m[2])] : m[3] ? [T.ordinal(m[3]), T.ordinal(m[4])] : [-2, -1];
        ajouter({ action: "supprimerPhrases", phrases: phs }, brut); continue;
      }
      // Rédactions
      if ((m = p.match(/^Rédiger ainsi (cet article|l’article|cet alinéa|ces alinéas|cette phrase|la (\S+) phrase|cet amendement|le début de cet alinéa|la fin de cet alinéa|cet intitulé|l’intitulé[^:]*|le titre[^:]*|l’intitulé de cette division)\s*:?\s*(.*)$/i))) {
        var objet = m[1].toLowerCase();
        if (/^l’intitulé|^le titre|^cet intitulé/.test(objet)) {
          var ct = m[3] ? [retirerGuillemets(m[3])] : contenuJusquEnTete().map(retirerGuillemets);
          ajouter({ action: "intitule", contenu: ct, objet: m[1] }, brut); continue;
        }
        if (objet === "cet article" || objet === "l’article" || objet === "cet amendement") { var ca = m[3] ? [m[3]] : contenuJusquEnTete(); ajouter({ action: "redigerArticle", contenu: ca, portee: { type: "article" } }, brut); continue; }
        if (objet === "cet alinéa" || objet === "ces alinéas") { var cl = m[3] ? [m[3]] : contenuJusquEnTete(); ajouter({ action: "redigerAlineas", contenu: cl }, brut); continue; }
        if (objet === "cette phrase" || m[2]) {
          var vp = lireValeur(m[3]);
          ajouter({ action: "redigerPhrase", phrase: m[2] ? T.ordinal(m[2]) : portee.phrase, valeur: vp.v }, brut); continue;
        }
        if (objet === "la fin de cet alinéa" || objet === "le début de cet alinéa") {
          var vf = lireValeur(m[3]);
          ajouter({ action: objet === "la fin de cet alinéa" ? "redigerFin" : "redigerDebut", repere: portee.complement || null, valeur: vf.v }, brut); continue;
        }
      }
      if ((m = p.match(/^Rétablir (cet article|cet alinéa|ces alinéas|.+?) dans la rédaction suivante\s*:?\s*(.*)$/i))) {
        var cr = m[2] ? [m[2]] : contenuJusquEnTete();
        if (/^cet article$/i.test(m[1]) || portee.type === "article") ajouter({ action: "redigerArticle", contenu: cr, retablir: true, portee: { type: "article" } }, brut);
        else ajouter({ action: "retablir", contenu: cr, objet: m[1] }, brut);
        continue;
      }
      var occ = null, mOcc = p.match(/^(Après|Avant|Remplacer|Supprimer)\s+la\s+(\S+)\s+occurrence\s+(?:du|des|de la|de l’)\s*(.*)$/i);
      if (mOcc) { occ = T.ordinal(mOcc[2]); p = mOcc[1] + " les " + mOcc[3].replace(/^(mots?|références?)\s*/, "$1 ").replace(/^mot /, "mots ").replace(/^référence /, "références "); }
      // Remplacer cet alinéa / ces alinéas / cette phrase par … ainsi rédigé(e)s
      if ((m = p.match(/^Remplacer (cet alinéa|ces alinéas|cette phrase|la (\S+) phrase|cet article) par (.+?) ainsi rédigée?s?\s*:?\s*(.*)$/i))) {
        var quoiR = m[1].toLowerCase(), cR = m[4] ? [m[4]] : contenuJusquEnTete();
        if (/phrase/.test(quoiR)) ajouter({ action: "redigerPhrase", phrase: m[2] ? T.ordinal(m[2]) : portee.phrase, valeur: cR.map(retirerGuillemets).join(" ") }, brut);
        else if (quoiR === "cet article") ajouter({ action: "redigerArticle", contenu: cR, portee: { type: "article" } }, brut);
        else {
          var attR = T.nombre((m[3].match(/^(\S+)/) || [])[1]);
          ajouter({ action: "redigerAlineas", contenu: cR, attendu: /alinéa/.test(m[3]) ? attR : null }, brut);
        }
        continue;
      }
      // Remplacer … par …
      var deuxFois = /^(Remplacer|Supprimer)\s+\((deux|trois) fois\)\s+/i.test(p);
      if (deuxFois) p = p.replace(/\s+\((deux|trois) fois\)/i, "");
      if ((m = p.match(new RegExp("^Remplacer\\s+(" + ART + NOMS + ")\\s*:?\\s*(.*)$", "i")))) {
        var x = lireValeur(m[2], "seul"), reste = x.apres, y = null, nomY = null, tout = deuxFois || /\(deux fois\)|\(trois fois\)|à chaque occurrence|toutes les occurrences/i.test(p);
        var rep = reste.match(new RegExp("^,?\\s*par\\s+(" + ART + NOMS + "|une phrase ainsi rédigée|deux phrases ainsi rédigées)\\s*:?\\s*(.*)$", "i"));
        if (!rep) { var nx = suivant(); if (nx !== null) { rep = nx.match(new RegExp("^,?\\s*par\\s+(" + ART + NOMS + "|une phrase ainsi rédigée|deux phrases ainsi rédigées|\\S+\\s+\\S+)\\s*:?\\s*(.*)$", "i")); if (rep) i++; } }
        if (rep) { nomY = rep[1]; var yy = lireValeur(rep[2]); y = yy.v; if (/\(deux fois\)|\(trois fois\)/.test(yy.apres || "")) tout = true; }
        if (x.v === null || y === null) diag.push({ niveau: "erreur", message: "Instruction « Remplacer » incomplète : il manque " + (x.v === null ? "les mots remplacés" : "les mots de remplacement") + ".", source: brut });
        else ajouter({ action: "remplacer", x: x.v, y: y, nom: m[1], partout: tout, occurrence: occ }, brut);
        // « … et les mots : « c » par les mots : « d » »
        continue;
      }
      // Supprimer les mots …
      if ((m = p.match(new RegExp("^Supprimer\\s+(" + ART + NOMS + ")\\s*:?\\s*(.*)$", "i")))) {
        var xs = lireValeur(m[2], "seul");
        if (xs.v === null) diag.push({ niveau: "erreur", message: "Instruction « Supprimer les mots » sans les mots à supprimer.", source: brut });
        else ajouter({ action: "supprimerMots", x: xs.v, partout: deuxFois || /\(deux fois\)|à chaque occurrence/i.test(p), occurrence: occ }, brut);
        continue;
      }
      // Après / Avant les mots … insérer … | rédiger ainsi la fin | supprimer la fin
      if ((m = p.match(new RegExp("^(Après|Avant)\\s+(" + ART + NOMS + ")\\s*:?\\s*(.*)$", "i")))) {
        var pos = m[1].toLowerCase(), xr = lireValeur(m[3], "seul"), suite = (xr.apres || "").replace(/^\s*,\s*/, "");
        if (!suite) { var n2 = suivant(); if (n2 !== null && /^(insérer|rédiger|supprimer|la fin|sont insérés|est inséré)/i.test(n2)) { suite = n2; i++; } }
        var mi;
        if ((mi = suite.match(new RegExp("^(?:insérer|sont insérés|est insérée?)\\s+(" + ART + NOMS + "|une phrase ainsi rédigée|deux phrases ainsi rédigées|un alinéa ainsi rédigé)\\s*:?\\s*(.*)$", "i")))) {
          var yv = lireValeur(mi[2]);
          if (/alinéa/.test(mi[1])) diag.push({ niveau: "alerte", message: "Insertion d'un alinéa « après les mots » : instruction inhabituelle, appliquée comme insertion de mots.", source: brut });
          ajouter({ action: "inserer", position: pos, x: xr.v, y: yv.v, phrase: /phrase/.test(mi[1]), occurrence: occ }, brut);
        } else if ((mi = suite.match(/^rédiger ainsi la fin de (?:cet alinéa|ces alinéas|cette phrase)\s*:?\s*(.*)$/i))) {
          var yf = lireValeur(mi[1]);
          ajouter({ action: "redigerFin", repere: xr.v, repereAvant: pos === "avant", valeur: yf.v, phraseSeule: /phrase/.test(suite) }, brut);
        } else if (/^(supprimer la fin de (cet alinéa|ces alinéas|cette phrase)|la fin de (cet alinéa|ces alinéas|cette phrase|la phrase) est supprimée)/i.test(suite)) {
          ajouter({ action: "redigerFin", repere: xr.v, repereAvant: pos === "avant", valeur: "", phraseSeule: /phrase/.test(suite) }, brut);
        } else {
          diag.push({ niveau: "erreur", message: "Après « " + (pos === "après" ? "Après" : "Avant") + " les mots », l'amendement ne dit pas quoi insérer.", source: brut });
        }
        continue;
      }
      // Au début de cet alinéa, insérer …
      if ((m = p.match(new RegExp("^Au début(?: de (?:cet alinéa|cette phrase|la (\\S+) phrase))?\\s*,\\s*insérer\\s+(" + ART + NOMS + "|une phrase ainsi rédigée)\\s*:?\\s*(.*)$", "i")))) {
        var yd = lireValeur(m[3]);
        ajouter({ action: "auDebut", y: yd.v, phrase: m[1] ? T.ordinal(m[1]) : null, unePhrase: /phrase/.test(m[2]) }, brut); continue;
      }
      // Après la première phrase, insérer une phrase ainsi rédigée
      if ((m = p.match(/^(Après|Avant) la (\S+) phrase\s*,\s*insérer (une|deux|trois) phrases? ainsi rédigées?\s*:?\s*(.*)$/i))) {
        var yph = lireValeur(m[4]);
        ajouter({ action: "insererPhrase", position: m[1].toLowerCase(), phrase: T.ordinal(m[2]), y: yph.v }, brut); continue;
      }
      // Compléter …
      if ((m = p.match(/^Compléter (cet alinéa|l’alinéa|cette phrase|cet article|cet amendement|ce paragraphe|cette division|le présent article|l’article)\s+(par\s+)?(.+?)\s*:\s*(.*)$/i))) {
        if (!m[2]) diag.push({ niveau: "info", message: "Coquille : « Compléter … » sans « par ».", source: brut });
        m = [m[0], m[1], m[3], m[4]];
        var obj = m[1].toLowerCase().replace("l’alinéa", "cet alinéa"), quoi = m[2].toLowerCase();
        if (/alinéa|paragraphe|article/.test(quoi) && /alinéas?|paragraphes?|articles?/.test(quoi) && !/^les? mots?/.test(quoi)) {
          var cc = m[3] ? [m[3]] : contenuJusquEnTete();
          var attendu = T.nombre((quoi.match(/^(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|\d+)/) || [])[1]);
          ajouter({ action: "completerArticle", contenu: cc, attendu: /paragraphe/.test(quoi) ? null : attendu, quoi: quoi, portee: obj === "cet alinéa" ? portee : { type: "article" } }, brut);
        } else if (/phrase/.test(quoi)) {
          var ycp = lireValeur(m[3]);
          ajouter({ action: "completerPhrase", y: ycp.v }, brut);
        } else {
          var ycm = lireValeur(m[3]);
          ajouter({ action: "completerMots", y: ycm.v, phraseSeule: obj === "cette phrase" }, brut);
        }
        continue;
      }
      // Insérer N alinéas ainsi rédigés (après une ligne « Après l'alinéa N »)
      if ((m = p.match(/^Insérer\s+(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|\d+)\s+(alinéas?|paragraphes?|phrases?)\s+ainsi\s+rédigé(?:e|s|es)?\s*:?\s*(.*)$/i))) {
        var ci = m[3] ? [m[3]] : contenuJusquEnTete();
        if (/phrase/i.test(m[2])) { ajouter({ action: "insererPhrase", position: "après", phrase: null, y: ci.map(retirerGuillemets).join(" ") }, brut); continue; }
        if (!insertion) diag.push({ niveau: "alerte", message: "« Insérer … alinéa » sans indication de l'alinéa après lequel insérer : ajouté à la fin de l'article.", source: brut });
        ajouter({ action: "insererAlineas", position: insertion ? insertion.position : "après", n: insertion ? insertion.n : null, contenu: ci, attendu: /paragraphe/i.test(m[2]) ? null : T.nombre(m[1]) }, brut);
        continue;
      }
      // Division additionnelle (titre, chapitre…)
      if (/^Insérer une division additionnelle/i.test(p)) { ajouter({ action: "articleAdditionnel", division: true, position: insertion, contenu: contenuJusquEnTete() }, brut); insertion = null; continue; }
      // Intitulé de division
      if (/^Rédiger ainsi l’intitulé/i.test(p)) { ajouter({ action: "intitule", contenu: contenuJusquEnTete().map(retirerGuillemets) }, brut); continue; }

      diag.push({ niveau: "info", message: "Paragraphe non interprété automatiquement.", source: brut });
    }
    return res;
  }

  /* ------------------------------------------------------------------ */
  /* 3. Application à l'article                                          */
  /* ------------------------------------------------------------------ */
  var TETE = /^(«\s*)?((?:[IVXLC]+|[A-Z]{1,2})(?:\s+(?:bis|ter|quater))?\s*\.\s*[-–—]\s*|\d+°(?:\s+(?:bis|ter|quater|[A-Z]{1,2})\b)?\s*|[a-z]{1,2}\)\s*)?/;
  function finPonctuation(t) {
    // Ponctuation de fin d'alinéa : « . », « ; », « : », « . » ; », « ; »…
    var m = t.match(/(\s*(?:\.|;|:|,|\s»|»|\s;|\.\s»|;\s»|\s»\s;|\s»\s\.)+)$/);
    if (!m) return { corps: t, fin: "" };
    // Garder les guillemets fermants dans la « fin » mais pas un « 1° » final etc.
    return { corps: t.slice(0, t.length - m[1].length), fin: m[1] };
  }
  function joindre(a, b) {
    if (!a) return b; if (!b) return a;
    if (/^[,.;:)\]»]/.test(b) || /[(\[«’-]$/.test(a) && !/« $/.test(a)) return a.replace(/\s+$/, "") + (/^»/.test(b) ? " " : "") + b;
    return a.replace(/\s+$/, "") + " " + b.replace(/^\s+/, "");
  }

  function appliquer(article, analyse, options) {
    options = options || {};
    var diag = analyse.diag.slice();
    var src = (article && article.alineas) || [];
    var lignes = src.map(function (a) { return { orig: a.n, avant: a.texte, apres: a.texte, etat: "=", avantIns: [], apresIns: [], ops: [] }; });
    var parN = {}; lignes.forEach(function (l) { parN[l.orig] = l; });
    var res = { lignes: lignes, diag: diag, articleSupprime: false, nouvelArticle: null, intitule: null, motion: analyse.motion, applique: 0, ops: analyse.ops.length };
    var dernier = lignes.length ? lignes[lignes.length - 1].orig : 0;

    function note(niveau, message, op) { diag.push({ niveau: niveau, message: message, source: op && op.source }); }
    function lignesPortee(op) {
      var pt = op.portee || { type: "article" };
      if (pt.type === "alineas") {
        var nums = pt.n || [];
        if (pt.ord) { var o = pt.ord; nums = [o > 0 ? (lignes[o - 1] || {}).orig : (lignes[lignes.length + o] || {}).orig]; }
        var out = [];
        nums.forEach(function (n) {
          if (n == null) return;
          if (!parN[n]) note("erreur", "L'alinéa " + n + " n'existe pas : l'article ne compte que " + dernier + " alinéa" + (dernier > 1 ? "s" : "") + ".", op);
          else out.push(parN[n]);
        });
        return out;
      }
      return lignes.filter(function (l) { return l.etat !== "-"; });
    }
    function marquer(l, op) { if (l.etat === "=") l.etat = "~"; l.ops.push(op); }
    // Zone de recherche dans une ligne : la phrase visée, ou tout l'alinéa
    function zone(l, phrase) {
      if (!phrase) return { d: 0, f: l.apres.length };
      var ph = T.phrases(l.apres), k = phrase > 0 ? phrase - 1 : ph.length + phrase;
      if (!ph[k]) return null;
      return { d: ph[k].debut, f: ph[k].fin };
    }
    function trouver(op, motif, phrase) {
      // Cherche dans la portée ; à défaut, dans tout l'article (et le signale).
      var cand = lignesPortee(op), hits = [];
      cand.forEach(function (l) {
        if (l.etat === "-") return;
        var z = zone(l, phrase);
        if (!z) { note("erreur", "L'alinéa " + l.orig + " n'a pas de " + nomPhrase(phrase) + " phrase.", op); return; }
        var r = T.chercher(l.apres.slice(z.d, z.f), motif);
        r.pos.forEach(function (p) { hits.push({ l: l, p: z.d + p, len: r.motif.length, approx: r.approx }); });
      });
      if (!hits.length && (op.portee || {}).type === "alineas") {
        var ailleurs = [];
        lignes.forEach(function (l) { if (l.etat === "-" || cand.indexOf(l) >= 0) return; var r = T.chercher(l.apres, motif); r.pos.forEach(function (p) { ailleurs.push({ l: l, p: p, len: r.motif.length, approx: r.approx }); }); });
        if (ailleurs.length) {
          note("alerte", "« " + court(motif) + " » ne figure pas " + descPortee(op) + " mais à l'alinéa " + uniq(ailleurs.map(function (h) { return h.l.orig || "inséré"; })).join(", ") + " : la référence d'alinéa est probablement erronée (appliqué là où les mots figurent).", op);
          hits = ailleurs;
        }
      }
      if (!hits.length) { note("erreur", "« " + court(motif) + " » est introuvable " + descPortee(op) + (phrase ? " (" + nomPhrase(phrase) + " phrase)" : "") + " : l'instruction ne peut pas s'appliquer.", op); return []; }
      if (hits.some(function (h) { return h.approx; })) note("info", "« " + court(motif) + " » trouvé avec une légère différence de forme (majuscule, ponctuation ou guillemets).", op);
      if (op.occurrence) {
        var k = op.occurrence > 0 ? op.occurrence - 1 : hits.length + op.occurrence;
        if (!hits[k]) { note("erreur", "L'amendement vise la " + nomPhrase(op.occurrence).replace(/e$/, "e") + " occurrence de « " + court(motif) + " », qui n'y figure que " + hits.length + " fois.", op); return []; }
        return [hits[k]];
      }
      if (hits.length > 1 && !op.partout) {
        note("alerte", "« " + court(motif) + " » figure " + hits.length + " fois " + descPortee(op) + " : l'amendement ne précise pas laquelle (appliqué à la première).", op);
        hits = [hits[0]];
      }
      return hits;
    }
    function descPortee(op) {
      var pt = op.portee || {};
      if (pt.type !== "alineas") return "dans l'article";
      if (pt.ord) return "au " + (pt.ord === -1 ? "dernier" : pt.ord === -2 ? "avant-dernier" : pt.ord + "e") + " alinéa";
      var n = pt.n || []; return n.length > 1 ? "aux alinéas " + n.join(", ") : "à l'alinéa " + n[0];
    }

    analyse.ops.forEach(function (op) {
      var avantDiag = diag.length, ok = true;
      switch (op.action) {
        case "supprimerArticle":
          res.articleSupprime = true; lignes.forEach(function (l) { l.etat = "-"; l.ops.push(op); });
          if (article && article.supprime) note("alerte", "L'article est déjà supprimé dans le texte en discussion.", op);
          break;
        case "redigerArticle":
          lignes.forEach(function (l) { l.etat = "-"; l.ops.push(op); });
          res.nouvelArticle = op.contenu.slice();
          if (op.retablir && article && !article.supprime && lignes.length > 1) note("alerte", "« Rétablir cet article » alors que l'article n'est pas supprimé dans le texte en discussion.", op);
          if (!op.retablir && article && article.supprime) note("info", "L'article est supprimé dans le texte en discussion : l'amendement le rétablit.", op);
          break;
        case "articleAdditionnel":
          res.nouvelArticle = op.contenu.slice();
          break;
        case "intitule":
          res.intitule = op.contenu.join(" ");
          break;
        case "supprimerAlineas":
          var ls = lignesPortee(op); if (!ls.length) { ok = false; break; }
          if ((op.portee || {}).type !== "alineas") note("alerte", "« Supprimer cet alinéa » sans numéro d'alinéa.", op);
          ls.forEach(function (l) { if (l.etat === "-") note("alerte", "L'alinéa " + l.orig + " est supprimé deux fois.", op); l.etat = "-"; l.ops.push(op); });
          break;
        case "redigerAlineas":
        case "retablir":
          var lr = lignesPortee(op); if (!lr.length) { ok = false; break; }
          var cont = op.contenu.slice();
          if (op.action === "retablir" && !lr.some(function (l) { return /\(Supprimée?s?\)/i.test(l.avant); })) note("alerte", "« Rétablir » vise un alinéa qui n'est pas supprimé dans le texte en discussion (« " + court(lr[0].avant) + " »).", op);
          lr.forEach(function (l, k) {
            l.ops.push(op);
            if (k < cont.length) { l.apres = cont[k]; l.etat = "~"; }
            else l.etat = "-";
          });
          if (cont.length > lr.length) lr[lr.length - 1].apresIns = lr[lr.length - 1].apresIns.concat(cont.slice(lr.length));
          if (!cont.length) note("erreur", "Aucune rédaction fournie.", op);
          if (op.attendu && op.attendu !== cont.length) note("alerte", "L'amendement annonce " + op.attendu + " alinéas mais en rédige " + cont.length + ".", op);
          break;
        case "insererAlineas":
          var cible = op.n != null ? parN[op.n] : lignes[lignes.length - 1];
          if (op.n != null && !cible) { note("erreur", "L'alinéa " + op.n + " n'existe pas : l'article ne compte que " + dernier + " alinéas.", op); ok = false; break; }
          if (!cible) { res.nouvelArticle = (res.nouvelArticle || []).concat(op.contenu); break; }
          if (op.position === "avant") cible.avantIns = cible.avantIns.concat(op.contenu); else cible.apresIns = cible.apresIns.concat(op.contenu);
          if (op.attendu && op.attendu !== op.contenu.length) note("alerte", "L'amendement annonce " + op.attendu + " alinéa" + (op.attendu > 1 ? "s" : "") + " mais en rédige " + op.contenu.length + ".", op);
          if (!op.contenu.length) note("erreur", "Aucun alinéa à insérer.", op);
          break;
        case "completerArticle":
          var dl = (op.portee && op.portee.type === "alineas") ? lignesPortee(op).slice(-1)[0] : lignes[lignes.length - 1];
          if (!dl) { res.nouvelArticle = (res.nouvelArticle || []).concat(op.contenu); break; }
          dl.apresIns = dl.apresIns.concat(op.contenu);
          if (op.attendu && op.attendu !== op.contenu.length) note("alerte", "L'amendement annonce " + op.attendu + " alinéa" + (op.attendu > 1 ? "s" : "") + " mais en rédige " + op.contenu.length + ".", op);
          break;
        case "remplacer":
        case "supprimerMots":
          var hits = trouver(op, op.x, (op.portee || {}).phrase); if (!hits.length) { ok = false; break; }
          // de la fin vers le début, pour garder les positions
          hits.sort(function (a, b) { return a.l === b.l ? b.p - a.p : 0; }).forEach(function (h) {
            var t = h.l.apres, nouveau;
            if (op.action === "remplacer") nouveau = t.slice(0, h.p) + op.y + t.slice(h.p + h.len);
            else {
              var av = t.slice(0, h.p), ap = t.slice(h.p + h.len);
              nouveau = av.replace(/\s+$/, "") + (/^[\s,.;:)»]/.test(ap) || !av ? "" : " ") + ap.replace(/^\s+/, (/^\s*[,.;:)]/.test(ap) ? "" : (av ? "" : "")));
              if (/[^\s]$/.test(av) && /^\s*[^\s,.;:)]/.test(ap)) nouveau = av.replace(/\s+$/, "") + " " + ap.replace(/^\s+/, "");
            }
            h.l.apres = T.canon(nouveau); marquer(h.l, op);
          });
          break;
        case "inserer":
          var hi = trouver(op, op.x, (op.portee || {}).phrase); if (!hi.length) { ok = false; break; }
          hi.forEach(function (h) {
            var t = h.l.apres, coupe = op.position === "avant" ? h.p : h.p + h.len;
            var y = op.y || "";
            var nouveau = op.position === "avant" ? joindre(t.slice(0, coupe), joindre(y, t.slice(coupe))) : joindre(t.slice(0, coupe), joindre(y, t.slice(coupe)));
            h.l.apres = T.canon(nouveau); marquer(h.l, op);
          });
          break;
        case "redigerFin":
        case "redigerDebut":
          if (!op.repere) {
            // « Rédiger ainsi la fin de cet alinéa » sans repère : toute la ligne
            lignesPortee(op).forEach(function (l) { l.apres = op.valeur; marquer(l, op); });
            note("alerte", "« La fin de cet alinéa » sans indiquer à partir de quels mots.", op); break;
          }
          var hf = trouver(op, op.repere, (op.portee || {}).phrase); if (!hf.length) { ok = false; break; }
          hf.forEach(function (h) {
            var t = h.l.apres, coupe = op.repereAvant ? h.p : h.p + h.len;
            if (op.action === "redigerDebut") { h.l.apres = T.canon(joindre(op.valeur, t.slice(coupe))); marquer(h.l, op); return; }
            var finZone = t.length;
            if (op.phraseSeule) { var ph = T.phrases(t).filter(function (z) { return z.debut <= coupe && z.fin >= coupe; })[0]; if (ph) finZone = ph.fin; }
            var reste = t.slice(coupe, finZone), fp = finPonctuation(reste).fin, apresZone = t.slice(finZone);
            var v = op.valeur || "";
            if (v && !/[.;:]\s*»?$/.test(v) && fp) v = v + fp.replace(/^\s+/, (/^\s*»/.test(fp) ? " " : ""));
            else if (!v) v = fp.replace(/^\s+/, "");
            h.l.apres = T.canon(joindre(t.slice(0, coupe), v) + (apresZone ? " " + apresZone.replace(/^\s+/, "") : ""));
            marquer(h.l, op);
          });
          break;
        case "completerMots":
          var lc = lignesPortee(op).filter(function (l) { return l.etat !== "-"; });
          if (!lc.length) { ok = false; break; }
          if ((op.portee || {}).type !== "alineas") note("alerte", "« Compléter cet alinéa » sans numéro d'alinéa.", op);
          lc.forEach(function (l) {
            var t = l.apres, ph = (op.portee || {}).phrase, z = ph ? zone(l, ph) : { d: 0, f: t.length };
            if (!z) { note("erreur", "L'alinéa " + l.orig + " n'a pas de " + nomPhrase(ph) + " phrase.", op); return; }
            var seg = t.slice(z.d, z.f), fp = finPonctuation(seg);
            l.apres = T.canon(t.slice(0, z.d) + joindre(fp.corps, op.y || "") + fp.fin + t.slice(z.f));
            marquer(l, op);
          });
          break;
        case "completerPhrase":
          var lp = lignesPortee(op).filter(function (l) { return l.etat !== "-"; }).slice(-1);
          if (!lp.length) { ok = false; break; }
          lp.forEach(function (l) {
            var t = l.apres, mm = t.match(/(\s*»)?(\s*[;:,])?\s*$/), queue = mm ? mm[0] : "", corps = t.slice(0, t.length - queue.length);
            var y = retirerGuillemets(op.y || "");
            l.apres = T.canon(corps + " " + y + queue);
            marquer(l, op);
          });
          break;
        case "auDebut":
          lignesPortee(op).forEach(function (l) {
            var t = l.apres, mm = t.match(/^(«\s*)?((?:[IVXLC]+|[A-Z]{1,2})\s*\.\s*[–—-]\s*|\d+°\s*(?:[A-Z]{1,2}\s+)?|[a-z]\)\s*)?/), tete = mm ? mm[0] : "";
            if (op.phrase && op.phrase !== 1) { var z = zone(l, op.phrase); if (z) { l.apres = T.canon(t.slice(0, z.d) + joindre(op.y || "", t.slice(z.d))); marquer(l, op); } return; }
            l.apres = T.canon(tete + joindre(op.y || "", t.slice(tete.length)));
            marquer(l, op);
          });
          break;
        case "supprimerPhrases":
        case "redigerPhrase":
        case "insererPhrase":
          lignesPortee(op).forEach(function (l) {
            var t = l.apres, ph = T.phrases(t);
            if (op.action === "insererPhrase" && op.phrase == null) { // « Insérer une phrase » sans repère : à la fin
              var mm = t.match(/(\s*»)?(\s*[;:,])?\s*$/), q = mm ? mm[0] : ""; l.apres = T.canon(t.slice(0, t.length - q.length) + " " + retirerGuillemets(op.y || "") + q); marquer(l, op); return;
            }
            var ks = (op.phrases || [op.phrase]).map(function (k) { return k > 0 ? k - 1 : ph.length + k; });
            if (ks.some(function (k) { return !ph[k]; })) { note("erreur", "L'alinéa " + l.orig + " ne compte que " + ph.length + " phrase" + (ph.length > 1 ? "s" : "") + ".", op); return; }
            if (op.action === "supprimerPhrases") {
              ks.sort(function (a, b) { return b - a; }).forEach(function (k) { var z = ph[k], seg = t.slice(z.debut, z.fin), q = (k === ph.length - 1) ? (seg.match(/(\s*»)?(\s*[;:])?\s*$/) || [""])[0] : ""; t = t.slice(0, z.debut) + (q.trim() ? q.trim() : "") + t.slice(z.fin); });
              if (ks.indexOf(ph.length - 1) >= 0 && ks.length < ph.length) note("info", "La dernière phrase est supprimée : vérifier la ponctuation de fin d'alinéa.", op);
              l.apres = T.canon(t);
            } else if (op.action === "redigerPhrase") {
              var z = ph[ks[0]], seg2 = t.slice(z.debut, z.fin), q2 = ks[0] === ph.length - 1 ? (seg2.match(/(\s*»)(\s*[;:])?\s*$/) || [""])[0] : "";
              var tete2 = ks[0] === 0 ? (t.match(TETE) || [""])[0] : "", nv = retirerGuillemets(op.valeur || "");
              if (tete2 && nv.indexOf(tete2.replace(/^«\s*/, "").trim()) === 0) tete2 = /^«/.test(tete2) ? "« " : "";
              l.apres = T.canon(t.slice(0, z.debut) + tete2 + nv + q2 + " " + t.slice(z.fin));
            } else {
              var z3 = ph[ks[0]], coupe = op.position === "avant" ? z3.debut : z3.fin, y = retirerGuillemets(op.y || "");
              if (op.position !== "avant" && ks[0] === ph.length - 1) { var mq = t.match(/(\s*»)?(\s*[;:,])?\s*$/), qq = mq ? mq[0] : ""; l.apres = T.canon(t.slice(0, t.length - qq.length) + " " + y + qq); }
              else l.apres = T.canon(t.slice(0, coupe) + y + " " + t.slice(coupe));
            }
            marquer(l, op);
          });
          break;
        default:
          ok = false; note("info", "Opération non appliquée.", op);
      }
      op.ok = ok && !diag.slice(avantDiag).some(function (d) { return d.niveau === "erreur"; });
      if (op.ok) res.applique++;
    });

    // Texte de référence absent (annexe, tableau…) alors que l'amendement vise des alinéas
    if ((options.annexe || !lignes.length && analyse.ops.some(function (o) { return (o.portee || {}).type === "alineas"; })) && !options.sousAmendement) {
      res.indisponible = true;
      diag.length = 0; diag.push({ niveau: "info", message: "Le texte de cette subdivision n'est pas publié dans le texte en discussion (annexe, état législatif…) : l'amendement ne peut pas être inséré automatiquement." });
    }
    // Contrôles d'ensemble
    if (!analyse.ops.length && !analyse.motion) note("erreur", "Aucune instruction reconnue : l'amendement n'a pas pu être inséré automatiquement.");
    lignes.forEach(function (l) {
      if (l.etat === "~" && l.apres === l.avant) l.etat = "=";
      if (l.etat !== "-" && /«/.test(l.avant) && (l.apres.match(/«/g) || []).length !== (l.avant.match(/«/g) || []).length + ((l.apres.match(/«/g) || []).length - (l.avant.match(/«/g) || []).length) ) {}
    });
    res.niveau = niveauGlobal(diag, res);
    return res;
  }

  function niveauGlobal(diag, res) {
    if (res && res.motion) return "motion";
    if (res && res.indisponible) return "indisponible";
    if (diag.some(function (d) { return d.niveau === "erreur"; })) return res && res.applique ? "partiel" : "erreur";
    if (diag.some(function (d) { return d.niveau === "alerte"; })) return "alerte";
    if (diag.some(function (d) { return d.niveau === "info" && /non interprété/.test(d.message); })) return "info";
    return "ok";
  }

  /* Rendu linéaire de l'article consolidé : [{n, texte, etat:'='|'~'|'-'|'+', avant}] */
  function lignesConsolidees(res) {
    var out = [];
    res.lignes.forEach(function (l) {
      l.avantIns.forEach(function (t) { out.push({ n: null, texte: t, etat: "+", avant: "" }); });
      out.push({ n: l.orig, texte: l.etat === "-" ? "" : l.apres, avant: l.avant, etat: l.etat });
      l.apresIns.forEach(function (t) { out.push({ n: null, texte: t, etat: "+", avant: "" }); });
    });
    if (res.nouvelArticle) res.nouvelArticle.forEach(function (t) { out.push({ n: null, texte: t, etat: "+", avant: "" }); });
    return out;
  }
  /* Alinéas du texte tel qu'il résulterait de l'amendement (pour la couche « code ») */
  function texteResultant(res) {
    return lignesConsolidees(res).filter(function (l) { return l.etat !== "-"; }).map(function (l) { return l.texte; });
  }

  function court(s) { s = String(s || ""); return s.length > 70 ? s.slice(0, 67) + "…" : s; }
  function nomPhrase(k) { return k === -1 ? "dernière" : k === -2 ? "avant-dernière" : k === 1 ? "première" : k === 2 ? "deuxième" : k + "e"; }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }

  /* Raccourci : consolide un amendement (paragraphes du dispositif) dans un article. */
  function consolider(article, paragraphes, options) {
    var an = analyser(paragraphes);
    var res = appliquer(article, an, options);
    res.analyse = an;
    return res;
  }

  return { lireTexte: lireTexte, cleArticle: cleArticle, cibleSubdivision: cibleSubdivision, analyser: analyser, appliquer: appliquer,
    consolider: consolider, lignesConsolidees: lignesConsolidees, texteResultant: texteResultant, niveauGlobal: niveauGlobal, retirerGuillemets: retirerGuillemets };
});
