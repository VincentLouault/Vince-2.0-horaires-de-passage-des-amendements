/* Outils de texte communs : normalisation, découpage en phrases, recherche tolérante, différences mot à mot.
   Fonctionne dans le navigateur (window.AC_TEXTE) et sous Node (require). */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique();
  else racine.AC_TEXTE = fabrique();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ENTITES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", rsquo: "’", lsquo: "‘",
    ndash: "–", mdash: "—", hellip: "…", deg: "°", eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", acirc: "â", ccedil: "ç",
    ocirc: "ô", icirc: "î", iuml: "ï", ucirc: "û", ugrave: "ù", Eacute: "É", Egrave: "È", Agrave: "À", Ccedil: "Ç", oelig: "œ", OElig: "Œ",
    euro: "€", sect: "§", thinsp: " ", ensp: " ", emsp: " " };

  function decoder(s) {
    return String(s == null ? "" : s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, e) {
      if (e[0] === "#") { var c = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isNaN(c) ? m : String.fromCodePoint(c); }
      return Object.prototype.hasOwnProperty.call(ENTITES, e) ? ENTITES[e] : m;
    });
  }

  /* Forme canonique d'un texte juridique : espaces insécables et fines → espace, apostrophes → ’,
     traits d'union insécables → -, guillemets espacés, espaces multiples réduits. Les textes du Sénat
     et de Légifrance sont tous ramenés à cette forme : on peut alors les comparer caractère à caractère. */
  function canon(s) {
    return decoder(s).normalize("NFC")
      .replace(/[       \t\r\n]+/g, " ")
      .replace(/[​­﻿]/g, "")
      .replace(/[‘’ʼ'`´]/g, "’")
      .replace(/[‐‑]/g, "-")
      .replace(/«\s*/g, "« ").replace(/\s*»/g, " »")
      .replace(/\s+([:;!?])/g, " $1")
      .replace(/ +/g, " ")
      .trim();
  }

  /* HTML → texte (balises ôtées ; les blancs de mise en page entre balises ne comptent pas). */
  function texteHtml(h) {
    return canon(String(h || "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/>\s+</g, "><")
      .replace(/<[^>]+>/g, ""));
  }
  /* HTML → paragraphes (<p>, <div> ou <br>) */
  function paragraphesHtml(h) {
    var s = String(h || "").replace(/<\/?(body|html)[^>]*>/gi, "");
    var morceaux = s.split(/<\/p>|<\/div>|<br\s*\/?>|<\/li>/i);
    var out = [];
    morceaux.forEach(function (m) { var t = texteHtml(m); if (t) out.push(t); });
    return out;
  }

  /* Comparaison tolérante (casse de l'initiale, ponctuation finale du motif ignorées en second recours). */
  function estLettre(c) { return !!c && /[0-9A-Za-zÀ-ÖØ-öø-ÿŒœ]/.test(c); }
  function occurrences(texte, motif) {
    var res = [];
    if (!motif) return res;
    var i = 0;
    while ((i = texte.indexOf(motif, i)) >= 0) {
      var av = texte[i - 1], ap = texte[i + motif.length];
      var okAv = !estLettre(motif[0]) || !estLettre(av);
      var okAp = !estLettre(motif[motif.length - 1]) || !estLettre(ap);
      if (okAv && okAp) res.push(i);
      i += Math.max(1, motif.length);
    }
    return res;
  }
  /* Cherche un motif ; renvoie { pos:[…], motif: forme trouvée, approx: bool } */
  function chercher(texte, motif) {
    motif = canon(motif);
    var essais = [motif];
    var sansGuill = motif.replace(/^«\s*|\s*»$/g, "");
    if (sansGuill !== motif) essais.push(sansGuill);
    var sansPonct = motif.replace(/\s*[,;.]\s*$/, "").replace(/^\s*,\s*/, "");
    if (sansPonct !== motif) essais.push(sansPonct);
    if (motif) essais.push(motif[0] === motif[0].toLowerCase() ? motif[0].toUpperCase() + motif.slice(1) : motif[0].toLowerCase() + motif.slice(1));
    for (var k = 0; k < essais.length; k++) {
      var p = occurrences(texte, essais[k]);
      if (p.length) return { pos: p, motif: essais[k], approx: k > 0 };
    }
    return { pos: [], motif: motif, approx: false };
  }

  /* Découpage en phrases. Un point suivi d'une majuscule termine une phrase, sauf après une
     abréviation (L., R., D., art., n°, M., MM., Mme…). */
  function phrases(t) {
    var out = [], debut = 0, re = /([.!?…])(\s*»)?\s+(?=[«A-ZÀ-ÖØ-Þ])/g, m;
    while ((m = re.exec(t))) {
      var avant = t.slice(Math.max(0, m.index - 6), m.index);
      if (m[1] === "." && /(?:^|[\s(])(?:[A-Z]|art|Art|MM|Mme|Mmes|M|n°|cf|p|al|sq)$/.test(avant)) continue;
      var fin = m.index + m[0].length;
      out.push({ debut: debut, fin: fin });
      debut = fin;
    }
    if (debut < t.length) out.push({ debut: debut, fin: t.length });
    return out;
  }

  var ORDINAUX = { premier: 1, premiere: 1, "première": 1, "1er": 1, "1re": 1, second: 2, seconde: 2, deuxieme: 2, "deuxième": 2, troisieme: 3, "troisième": 3,
    quatrieme: 4, "quatrième": 4, cinquieme: 5, "cinquième": 5, sixieme: 6, "sixième": 6, septieme: 7, "septième": 7, huitieme: 8, "huitième": 8,
    neuvieme: 9, "neuvième": 9, dixieme: 10, "dixième": 10, onzieme: 11, "onzième": 11, douzieme: 12, "douzième": 12 };
  var NOMBRES = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
    treize: 13, quatorze: 14, quinze: 15, seize: 16, "dix-sept": 17, "dix-huit": 18, "dix-neuf": 19, vingt: 20 };
  /* « deuxième » → 2, « dernier » → -1, « avant-dernier » → -2 */
  function ordinal(mot) {
    var m = String(mot || "").toLowerCase().trim();
    if (/^avant-derni/.test(m)) return -2;
    if (/^derni/.test(m)) return -1;
    if (ORDINAUX[m]) return ORDINAUX[m];
    var n = m.match(/^(\d+)/); return n ? +n[1] : null;
  }
  function nombre(mot) {
    var m = String(mot || "").toLowerCase().trim();
    if (/^\d+$/.test(m)) return +m;
    return NOMBRES[m] || null;
  }

  /* Différence mot à mot (plus longue sous-suite commune), pour l'affichage. Renvoie [{t:'=',s}|{t:'+',s}|{t:'-',s}] */
  function jetons(s) { return String(s || "").match(/\s+|[0-9A-Za-zÀ-ÖØ-öø-ÿŒœ°]+|[^\s0-9A-Za-zÀ-ÖØ-öø-ÿŒœ°]/g) || []; }
  function diff(a, b) {
    var A = jetons(a), B = jetons(b);
    // préfixe / suffixe communs, pour réduire le tableau
    var p = 0; while (p < A.length && p < B.length && A[p] === B[p]) p++;
    var s = 0; while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
    var a1 = A.slice(p, A.length - s), b1 = B.slice(p, B.length - s), out = [];
    if (p) out.push({ t: "=", s: A.slice(0, p).join("") });
    if (a1.length * b1.length > 4e6) { // trop long : remplacement en bloc
      if (a1.length) out.push({ t: "-", s: a1.join("") });
      if (b1.length) out.push({ t: "+", s: b1.join("") });
    } else {
      var n = a1.length, m = b1.length, L = [];
      for (var i = 0; i <= n; i++) { L.push(new Int32Array(m + 1)); }
      for (i = n - 1; i >= 0; i--) for (var j = m - 1; j >= 0; j--) L[i][j] = a1[i] === b1[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      i = 0; j = 0;
      while (i < n || j < m) {
        if (i < n && j < m && a1[i] === b1[j]) { pousser(out, "=", a1[i]); i++; j++; }
        else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { pousser(out, "+", b1[j]); j++; }
        else { pousser(out, "-", a1[i]); i++; }
      }
    }
    if (s) pousser(out, "=", A.slice(A.length - s).join(""));
    return lisser(out);
  }
  function pousser(out, t, s) { var d = out[out.length - 1]; if (d && d.t === t) d.s += s; else out.push({ t: t, s: s }); }
  /* Un blanc isolé entre deux modifications est rattaché aux modifications (lecture plus nette). */
  function lisser(out) {
    var r = [];
    for (var i = 0; i < out.length; i++) {
      var x = out[i];
      if (x.t === "=" && /^\s+$/.test(x.s) && i > 0 && i < out.length - 1 && out[i - 1].t !== "=" && out[i + 1].t !== "=") {
        pousser(r, "-", x.s); pousser(r, "+", x.s); continue;
      }
      pousser(r, x.t, x.s);
    }
    // regroupe « -a +b -c +d » en « -ac +bd »
    var f = [];
    for (i = 0; i < r.length; i++) {
      if (r[i].t === "=") { f.push(r[i]); continue; }
      var moins = "", plus = "";
      while (i < r.length && r[i].t !== "=") { if (r[i].t === "-") moins += r[i].s; else plus += r[i].s; i++; }
      i--;
      if (moins) f.push({ t: "-", s: moins });
      if (plus) f.push({ t: "+", s: plus });
    }
    return f;
  }

  function echapper(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

  return { decoder: decoder, canon: canon, texteHtml: texteHtml, paragraphesHtml: paragraphesHtml, occurrences: occurrences, chercher: chercher,
    phrases: phrases, ordinal: ordinal, nombre: nombre, diff: diff, echapper: echapper, estLettre: estLettre };
});
