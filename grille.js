/* Recherche des réglages du recalage en direct (poids initial, mémoire) par rejeu des séances passées. */
"use strict";
var fs = require("fs"), path = require("path");
var src = fs.readFileSync(path.join(__dirname, "backtest.js"), "utf8").split("../moteur/").join(path.join(__dirname, "..", "moteur") + "/");
var W = [6, 12, 25, 50, 100], TAU = [30, 60, 120, 100000];
W.forEach(function (W0) {
  TAU.forEach(function (tau) {
    var s = src.replace("{ maintenant: now, params: cad }", "{ maintenant: now, params: cad, poidsInitial: " + W0 + ", tau: " + tau + " }")
      .replace(/console\.log\("(É|horizon)[^\n]*\n/g, "")
      .replace(/console\.log\(\(k \+ " min"\)[^\n]*/, 'out.push(k + ":" + med(a).toFixed(1) + "/" + moy(a).toFixed(1));');
    var out = [];
    new Function("require", "__dirname", "process", "out", s)(require, __dirname, { argv: ["", "", process.argv[2] || "/home/claude/corpus"] }, out);
    console.log("W0", W0, "tau", tau, out.join("  "));
  });
});
