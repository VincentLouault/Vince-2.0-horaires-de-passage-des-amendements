/* Test du niveau 2 sur un article de code fictif (le vrai texte vient de Légifrance via l'Action GitHub). */
"use strict";
var K = require("../moteur/codes"), C = require("../moteur/consolidation"), T = require("../moteur/texte"), assert = require("assert");
var code = [
  "I.-Le mineur est placé sous la protection du juge.",
  "Le juge peut ordonner une mesure d'assistance éducative. Il statue dans un délai de deux mois.",
  "1° Le premier cas ;",
  "2° Le second cas, prévu à l'article 375-3 ;",
  "II.-La mesure ne peut excéder deux ans.",
  "Elle peut être renouvelée par décision motivée."
];
var loi = [
  "I. – Le code civil est ainsi modifié :",
  "1° L’article 375 est ainsi modifié :",
  "a) Au second alinéa du I, le mot : « deux » est remplacé par le mot : « trois » ;",
  "b) Le 2° du I est complété par les mots : « et au 4° du même article » ;",
  "c) Après le 2° du même I, il est inséré un 3° ainsi rédigé :",
  "« 3° Le troisième cas ; »",
  "d) La première phrase du premier alinéa du II est ainsi rédigée : « La mesure ne peut excéder un an. » ;",
  "e) Le dernier alinéa est supprimé ;",
  "2° Après l’article 375, il est inséré un article 375-0 ainsi rédigé :",
  "« Art. 375-0. – Un décret précise les modalités. »"
];
var an = K.analyserLoi(loi);
assert.strictEqual(an.modifications.length, 2, JSON.stringify(an.diag));
var m = an.modifications[0];
assert.strictEqual(m.code, "Code civil"); assert.strictEqual(m.article, "375");
var r = K.appliquerCode(code, m);
var res = C.texteResultant(r);
console.log(res.join("\n")); r.diag.forEach(function (d) { console.log("[" + d.niveau + "] " + d.message); });
assert.ok(/délai de trois mois/.test(res[1]));
assert.ok(/375-3 et au 4° du même article ;/.test(res[3]), res[3]);
assert.strictEqual(res[4], "3° Le troisième cas ;");
assert.strictEqual(res[5], "II.-La mesure ne peut excéder un an.");
assert.strictEqual(res.length, 6);
var c2 = K.appliquerCode([], an.modifications[1]);
assert.deepStrictEqual(C.texteResultant(c2), ["Un décret précise les modalités."]);
console.log("OK niveau 2");
