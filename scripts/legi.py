#!/usr/bin/env python3
"""Base LEGI (open data de la DILA) : rédaction en vigueur des articles de codes et de lois, sans compte ni clé.

La DILA publie sur https://echanges.dila.gouv.fr/OPENDATA/LEGI/ une archive complète (« Freemium_legi_global »,
≈ 1,2 Go, refaite de temps en temps) et une archive de mises à jour chaque soir (« LEGI_AAAAMMJJ-… », quelques Mo).
Ce script tient une petite base SQLite des articles en vigueur (codes et textes non codifiés : lois, ordonnances…) :
  - au premier passage, il lit l'archive complète en flux (sans la décompresser sur le disque) ;
  - ensuite, il applique seulement les mises à jour quotidiennes qu'il n'a pas encore vues.
Il répond enfin aux demandes écrites par scripts/references.js (refs/*.json) en écrivant codes/*.json.

Usage : python3 scripts/legi.py --base legi.sqlite --donnees donnees [--diagnostic]
Bibliothèque standard uniquement.
"""
import argparse, html, json, os, re, sqlite3, sys, tarfile, time, urllib.request, zlib, datetime as dt

DILA = "https://echanges.dila.gouv.fr/OPENDATA/LEGI/"
UA = {"User-Agent": "Mozilla/5.0 (Vince 2.0 - horaires de passage des amendements; GitHub Actions)"}
DIAG = False


def ouvrir(url, delai=120):
    for k in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=delai)
        except Exception as e:
            print("  nouvel essai", url, e, file=sys.stderr)
            time.sleep(5 * (k + 1))
    raise RuntimeError("lecture impossible : " + url)


def fichiers_dila():
    page = ouvrir(DILA, 60).read().decode("utf-8", "ignore")
    noms = sorted(set(re.findall(r'href="((?:Freemium_legi_global|LEGI)_\d{8}-\d{6}\.tar\.gz)"', page)))
    globaux = [n for n in noms if n.startswith("Freemium")]
    increments = [n for n in noms if n.startswith("LEGI_")]
    return globaux, increments


def horodatage(nom):
    m = re.search(r"(\d{8}-\d{6})", nom)
    return m.group(1) if m else ""


def cle_code(titre):
    s = html.unescape(titre or "").replace("’", "'").replace(" ", " ").lower()
    s = re.sub(r"\s*\((nouveau|ancien)\)", "", s)
    return re.sub(r"\s+", " ", s).strip()


def cle_num(num):
    return re.sub(r"[\s.]", "", html.unescape(num or "")).lower()


def base(chemin):
    db = sqlite3.connect(chemin)
    db.execute("PRAGMA journal_mode=OFF")
    db.execute("PRAGMA synchronous=OFF")
    db.execute("""CREATE TABLE IF NOT EXISTS art (id TEXT PRIMARY KEY, cle_code TEXT, cle_num TEXT, num TEXT, titre TEXT,
                  nature TEXT, num_texte TEXT, etat TEXT, debut TEXT, fin TEXT, contenu BLOB)""")
    db.execute("CREATE INDEX IF NOT EXISTS art_cle ON art (cle_code, cle_num)")
    db.execute("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)")
    return db


def meta(db, k, v=None):
    if v is None:
        r = db.execute("SELECT v FROM meta WHERE k=?", (k,)).fetchone()
        return r[0] if r else None
    db.execute("INSERT OR REPLACE INTO meta VALUES (?,?)", (k, v))


RE_META = re.compile(r"<META_ARTICLE>(.*?)</META_ARTICLE>", re.S)
RE_TEXTE = re.compile(r"<CONTEXTE>\s*<TEXTE([^>]*)>(.*?)</TEXTE>", re.S)
RE_TITRE = re.compile(r"<TITRE_TXT([^>]*)>(.*?)</TITRE_TXT>", re.S)
RE_CONTENU = re.compile(r"<BLOC_TEXTUEL>\s*<CONTENU>(.*?)</CONTENU>\s*</BLOC_TEXTUEL>", re.S)
vus_diag = [0]


def attr(s, nom):
    m = re.search(nom + r'="([^"]*)"', s)
    return m.group(1) if m else ""


def lire_article(xml):
    x = xml.decode("utf-8", "ignore")
    i = re.search(r"<ID>(LEGIARTI\d+)</ID>", x)
    m = RE_META.search(x)
    if not i or not m:
        return None
    ma = m.group(1)
    g = lambda t: (re.search(r"<%s>(.*?)</%s>" % (t, t), ma, re.S) or [None, ""])[1].strip()
    etat = g("ETAT")
    if etat not in ("VIGUEUR", "VIGUEUR_DIFF"):
        return {"id": i.group(1), "supprimer": True}
    t = RE_TEXTE.search(x)
    tattrs, tcorps = (t.group(1), t.group(2)) if t else ("", "")
    titres = RE_TITRE.findall(tcorps)
    titre = ""
    for a, v in titres:  # titre en vigueur (fin = 2999), sinon le dernier
        titre = attr(a, "c_titre_court") or re.sub(r"<[^>]+>", "", v)
        if attr(a, "fin").startswith("2999"):
            break
    nature = attr(tattrs, "nature").upper()
    num_texte = attr(tattrs, "num")
    c = RE_CONTENU.search(x)
    contenu = c.group(1).strip() if c else ""
    if nature == "CODE":
        cc = cle_code(titre)
    else:
        cc = "loi " + num_texte if num_texte else "texte " + attr(tattrs, "cid")
    if DIAG and vus_diag[0] < 3:
        vus_diag[0] += 1
        print("DIAGNOSTIC article :", i.group(1), g("NUM"), etat, nature, num_texte, titre, "|", contenu[:200], file=sys.stderr)
    return {"id": i.group(1), "cle_code": cc, "cle_num": cle_num(g("NUM")), "num": g("NUM"), "titre": titre, "nature": nature,
            "num_texte": num_texte, "etat": etat, "debut": g("DATE_DEBUT"), "fin": g("DATE_FIN"), "contenu": contenu}


def ecrire(db, a):
    if a.get("supprimer"):
        db.execute("DELETE FROM art WHERE id=?", (a["id"],))
        return
    db.execute("INSERT OR REPLACE INTO art VALUES (?,?,?,?,?,?,?,?,?,?,?)", (a["id"], a["cle_code"], a["cle_num"], a["num"], a["titre"], a["nature"],
               a["num_texte"], a["etat"], a["debut"], a["fin"], zlib.compress(a["contenu"].encode("utf-8"), 6)))


def lire_archive(db, url, increment):
    """Lit une archive LEGI en flux et met la base à jour. Renvoie (articles écrits, suppressions)."""
    n, sup, vus, t0 = 0, 0, 0, time.time()
    with ouvrir(url, 300) as flux:
        with tarfile.open(fileobj=flux, mode="r|gz") as tar:
            for m in tar:
                vus += 1
                if vus % 200000 == 0:
                    print("   …", vus, "fichiers lus,", n, "articles,", int(time.time() - t0), "s", file=sys.stderr)
                    db.commit()
                nom = m.name
                if increment and nom.endswith("liste_suppression_legi.dat"):
                    f = tar.extractfile(m)
                    for ligne in (f.read().decode("utf-8", "ignore").splitlines() if f else []):
                        ident = re.search(r"(LEGIARTI\d+)", ligne)
                        if ident:
                            db.execute("DELETE FROM art WHERE id=?", (ident.group(1),))
                            sup += 1
                    continue
                if not m.isfile() or not nom.endswith(".xml") or "/article/" not in nom or "LEGIARTI" not in nom:
                    continue
                if "/code_et_TNC_en_vigueur/" not in nom:
                    if increment and "/code_et_TNC_non_vigueur/" in nom:  # texte sorti de vigueur
                        ident = re.search(r"(LEGIARTI\d+)\.xml$", nom)
                        if ident:
                            db.execute("DELETE FROM art WHERE id=?", (ident.group(1),))
                    continue
                f = tar.extractfile(m)
                a = lire_article(f.read()) if f else None
                if a:
                    ecrire(db, a)
                    n += 1
    db.commit()
    print("   ", url.rsplit("/", 1)[-1], ":", vus, "fichiers,", n, "articles écrits,", sup, "suppressions,", int(time.time() - t0), "s", file=sys.stderr)
    return n, sup


def mettre_a_jour(db):
    globaux, increments = fichiers_dila()
    if not globaux:
        raise RuntimeError("Archive complète introuvable sur " + DILA)
    dernier_global = globaux[-1]
    modifie = False
    if meta(db, "global") != dernier_global:
        print("Lecture de l'archive complète", dernier_global, "(une seule fois, ≈ 15 à 30 min)…", file=sys.stderr)
        db.execute("DELETE FROM art")
        db.execute("DELETE FROM meta")
        lire_archive(db, DILA + dernier_global, False)
        meta(db, "global", dernier_global)
        meta(db, "dernier_increment", horodatage(dernier_global))
        db.commit()
        modifie = True
    deja = meta(db, "dernier_increment") or horodatage(dernier_global)
    for inc in increments:
        if horodatage(inc) <= deja:
            continue
        print("Mise à jour", inc, file=sys.stderr)
        lire_archive(db, DILA + inc, True)
        meta(db, "dernier_increment", horodatage(inc))
        db.commit()
        modifie = True
    print("Base :", db.execute("SELECT COUNT(*) FROM art").fetchone()[0], "articles en vigueur ; à jour au", meta(db, "dernier_increment"), file=sys.stderr)
    return modifie


def chercher(db, ref):
    cc = cle_code(ref["code"]) if ref.get("code") else ("loi " + ref["loi"]["num"] if ref.get("loi") else None)
    if not cc:
        return None
    lignes = db.execute("SELECT id, num, titre, nature, etat, debut, fin, contenu FROM art WHERE cle_code=? AND cle_num=?", (cc, cle_num(ref["num"]))).fetchall()
    if not lignes:
        return None
    auj = dt.date.today().isoformat()
    lignes.sort(key=lambda r: (r[4] == "VIGUEUR" and r[5] <= auj, r[5]), reverse=True)
    r = lignes[0]
    texte = zlib.decompress(r[7]).decode("utf-8")
    return {"id": r[0], "num": r[1], "titreTexte": r[2], "etat": r[4], "dateDebut": r[5], "dateFin": r[6], "texteHtml": texte,
            "url": "https://www.legifrance.gouv.fr/" + ("codes" if r[3] == "CODE" else "loda") + "/article_lc/" + r[0]}


def repondre(db, donnees):
    dref = os.path.join(donnees, "refs")
    if not os.path.isdir(dref):
        print("Aucune demande (refs/).", file=sys.stderr)
        return
    for f in sorted(os.listdir(dref)):
        if not f.endswith(".json"):
            continue
        dem = json.load(open(os.path.join(dref, f), encoding="utf-8"))
        sortie = {"texte": dem.get("texte"), "maj": int(time.time() * 1000), "source": "LEGI (DILA, open data), à jour au " + (meta(db, "dernier_increment") or "?"),
                  "articles": {}, "absents": {}}
        for ref in dem.get("references", []):
            a = chercher(db, ref)
            if a:
                a.update({"code": ref.get("code"), "loi": ref.get("loi"), "article": ref.get("article")})
                sortie["articles"][ref["cle"]] = a
            else:
                sortie["absents"][ref["cle"]] = {"code": ref.get("code"), "loi": ref.get("loi"), "article": ref.get("article")}
        os.makedirs(os.path.join(donnees, "codes"), exist_ok=True)
        with open(os.path.join(donnees, "codes", f), "w", encoding="utf-8") as o:
            json.dump(sortie, o, ensure_ascii=False)
        print(" ", f, ":", len(sortie["articles"]), "articles trouvés,", len(sortie["absents"]), "introuvables", file=sys.stderr)
        if sortie["absents"] and DIAG:
            print("   introuvables :", list(sortie["absents"])[:15], file=sys.stderr)


def main():
    global DIAG
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="legi.sqlite")
    ap.add_argument("--donnees", default="donnees")
    ap.add_argument("--diagnostic", action="store_true")
    ap.add_argument("--sans-maj", action="store_true", help="ne pas télécharger les mises à jour")
    a = ap.parse_args()
    DIAG = a.diagnostic
    db = base(a.base)
    modifie = False if a.sans_maj else mettre_a_jour(db)
    repondre(db, a.donnees)
    db.close()
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as o:
            o.write("modifie=%s\n" % ("oui" if modifie else "non"))
            o.write("cle=%s\n" % (horodatage(meta(base(a.base), "dernier_increment") or "") or "vide"))


if __name__ == "__main__":
    main()
