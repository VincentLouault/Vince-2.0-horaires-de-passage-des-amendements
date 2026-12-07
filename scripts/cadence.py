#!/usr/bin/env python3
"""Calibre la cadence de séance sur l'historique de la session.

Pour chaque séance publique filmée (videos.senat.fr), le sommaire horodate le début de chaque article
(« AR ») ; le dérouleur du Sénat (liste_discussion.json) donne, pour chaque article, ses amendements
(discussions communes, identiques, sorts) et ses orateurs inscrits. On en tire la durée de chaque article et
on ajuste un modèle simple :

    durée (min) = A + O × orateurs + P × amendements présentés + N × non soutenus + V × votes

(moindres carrés non négatifs, avec écartement des valeurs aberrantes). Le résultat, écrit dans cadence.json,
sert de point de départ au calcul des heures de passage ; la page le recale ensuite en direct.

Usage : python3 scripts/cadence.py [--pages 30] [--sortie data/cadence.json] [--journal dossier_des_journaux]
"""
import argparse, concurrent.futures as cf, datetime as dt, html, json, math, os, re, sys, time, unicodedata, urllib.request
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")
UA = {"User-Agent": "Mozilla/5.0 (Vince 2.0 heures de passage; +https://github.com/VincentLouault/Vince-2.0-horaires-de-passage-des-amendements)"}
SENAT = "https://www.senat.fr"
VIDEOS = "https://videos.senat.fr/"
MOIS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"]


def lire(url, essais=3):
    for k in range(essais):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                return r.read().decode("utf-8", "ignore")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(1 + 2 * k)
        except Exception:
            time.sleep(1 + 2 * k)
    return None


def plat(s):
    s = unicodedata.normalize("NFD", html.unescape(s or "")).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s.replace(" ", " ")).strip().lower()


def cle_article(lib):
    s = plat(lib)
    s = re.sub(r"\((supprime|non modifie|appele en priorite|precedemment reserve|suite|nouveau|pour coordination)\)", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    add = re.match(r"^article additionnel (avant|apres) (?:l'|l )?article (.+)$", s)
    if add:
        return add.group(1) + ":" + num(add.group(2))
    m = re.match(r"^article (.+)$", s)
    return "art:" + num(m.group(1)) if m else None


def num(s):
    s = re.sub(r"^(\d+)\s*(er|re)\b", r"\1", s.strip())
    s = re.sub(r"\s*\((annexe|tableau)\)\s*$", "", s)
    return re.sub(r"\s+", " ", s).strip()


def videos(pages):
    ids = {}
    def page(p):
        s = lire(f"{VIDEOS}chaine.seance-publique.p{p}") or ""
        return {m.group(1): m.group(2) for m in re.finditer(r"video\.(\d+_[0-9a-f]+)\.([a-z0-9-]+)", s)}
    with cf.ThreadPoolExecutor(6) as ex:
        for d in ex.map(page, range(1, pages + 1)):
            ids.update(d)
    out = []
    for vid, slug in ids.items():
        m = re.match(r"seance-publique-du-(\d+)-([a-z]+)-(\d{4})", slug)
        if m and m.group(2) in MOIS:
            out.append({"id": vid, "slug": slug, "date": dt.date(int(m.group(3)), MOIS.index(m.group(2)) + 1, int(m.group(1)))})
    return out


def evenements(vid):
    d = lire(f"{VIDEOS}Datas/senat/{vid}/content/data.nvs")
    lp = lire(f"{VIDEOS}Datas/senat/{vid}/content/liveplayer.nvs")
    if not d or not lp:
        return []
    st = re.search(r'starttime="(\d+)"', lp)
    if not st:
        return []
    t0 = int(st.group(1))
    tc = {m.group(1): int(m.group(2)) for m in re.finditer(r'<synchro nid="\d+" id="(\d+)" timecode="(\d+)"', lp)}
    ev = []
    for m in re.finditer(r'<chapter id="(\d+)" label="([^"]*)"\s*>(.*?)(?=<chapter|</chapter)', d, re.S):
        if m.group(1) not in tc:
            continue
        typ = re.search(r'name="type" value="(\w+)"', m.group(3))
        ev.append({"t": t0 + tc[m.group(1)] / 1000, "type": typ.group(1) if typ else "", "label": html.unescape(m.group(2)).replace("\n", " | ")})
    ev.sort(key=lambda e: e["t"])
    return ev


def textes_du_jour(date):
    s = lire(f"{SENAT}/enseance/textes/{date:%Y%m%d}.html") or ""
    out = {}
    for m in re.finditer(r'href="[^"]*/enseance/(\d{4}-\d{4})/(\d+)/(liste_discussion(?:_\d+)?)\.html"[^>]*>(.*?)</a>', s, re.S):
        titre = re.sub(r"<[^>]+>|\s+", " ", m.group(4)).strip()
        if "Voir le d" in titre or "Consulter" in titre:
            continue
        out.setdefault((m.group(1), m.group(2), m.group(3)), titre)
    return [{"session": k[0], "numero": k[1], "ld": k[2], "titre": html.unescape(v)} for k, v in out.items()]


def mots(s):
    return set(w for w in re.findall(r"[a-z]{4,}", plat(s)) if w not in {"projet", "proposition", "pour", "dans", "avec", "loi", "discussion", "articles", "generale", "relative", "visant", "lecture"})


def caracteristiques(ld_json, ld_html):
    """Par subdivision (clé article / avant:/apres:) : amendements présentés, non soutenus, votes, orateurs."""
    out = {}
    for sd in ld_json.get("Subdivisions", []):
        base = cle_article(sd.get("libelle_subdivision", ""))
        if not base:
            continue
        for a in sd.get("Amendements", []):
            k = base if str(a.get("subpos", "0")) == "0" else ("apres:" + base.split(":", 1)[1] if base.startswith("art:") else base)
            f = out.setdefault(k, {"pres": 0, "ns": 0, "votes": set(), "orateurs": 0, "sous": 0, "n": 0})
            f["n"] += 1
            if a.get("isSousAmendement") == "true":
                f["sous"] += 1
            if (a.get("sort") or "").lower().startswith("non soutenu"):
                f["ns"] += 1
            else:
                f["pres"] += 1
            f["votes"].add(a.get("idDiscussionCommune") or a.get("idIdentique") or a.get("idAmendement"))
    # orateurs inscrits sur l'article (dans le HTML seulement)
    for m in re.finditer(r'class="subdivision-article"[^>]*data-groupe="([^"]*)"(.*?)(?=class="subdivision-article"|$)', ld_html or "", re.S):
        k = cle_article(m.group(1))
        if not k:
            continue
        bloc = m.group(2)
        i = bloc.find('data-subpos="0"')
        seg = bloc[i:i + 20000] if i >= 0 else bloc[:20000]
        j = seg.find("</ul>")
        n = len(re.findall(r'<li class="inbl mr4">', seg[:j] if j > 0 else seg))
        out.setdefault(k, {"pres": 0, "ns": 0, "votes": set(), "orateurs": 0, "sous": 0, "n": 0})["orateurs"] = n
    for f in out.values():
        f["votes"] = len(f["votes"])
    return out


def nnls(X, y, iters=4000):
    """Moindres carrés non négatifs par descente de coordonnées (sans dépendance)."""
    n, p = len(X), len(X[0])
    b = [0.0] * p
    XtX = [[sum(X[i][j] * X[i][k] for i in range(n)) for k in range(p)] for j in range(p)]
    Xty = [sum(X[i][j] * y[i] for i in range(n)) for j in range(p)]
    for _ in range(iters):
        delta = 0
        for j in range(p):
            if XtX[j][j] <= 0:
                continue
            r = Xty[j] - sum(XtX[j][k] * b[k] for k in range(p) if k != j)
            nb = max(0.0, r / XtX[j][j])
            delta = max(delta, abs(nb - b[j]))
            b[j] = nb
        if delta < 1e-7:
            break
    return b


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pages", type=int, default=30)
    ap.add_argument("--sortie", default="cadence.json")
    ap.add_argument("--debut", default=None, help="AAAA-MM-JJ (défaut : 1er octobre de la session)")
    args = ap.parse_args()

    auj = dt.datetime.now(PARIS).date()
    debut = dt.date.fromisoformat(args.debut) if args.debut else dt.date(auj.year if auj.month >= 10 else auj.year - 1, 10, 1)
    vids = [v for v in videos(args.pages) if v["date"] >= debut]
    print(len(vids), "séances filmées depuis", debut, file=sys.stderr)
    with cf.ThreadPoolExecutor(6) as ex:
        evs = list(ex.map(lambda v: evenements(v["id"]), vids))
    jours = sorted(set(v["date"] for v in vids))
    with cf.ThreadPoolExecutor(6) as ex:
        tj = dict(zip(jours, ex.map(textes_du_jour, jours)))

    # Segments « discussion des articles » → texte
    echantillons = {}  # (session, numero, ld, cle) -> durée cumulée (min)
    segments = {}  # (vidéo, session, numero, ld) -> [(cle, durée)] : une séance d'un texte
    for v, ev in zip(vids, evs):
        textes = tj.get(v["date"], [])
        courant = None
        for i, e in enumerate(ev):
            lab = plat(e["label"])
            if e["type"] == "TI" and ("discussion des articles" in lab or "discussion generale" in lab or "explications de vote" in lab or "vote sur l'ensemble" in lab):
                if "discussion des articles" in lab:
                    m = mots(e["label"].split("(")[0])
                    if not m:
                        continue  # simple intertitre « Discussion des articles » : on garde le texte en cours
                    best = max(textes, key=lambda t: len(m & mots(t["titre"])), default=None)
                    courant = best if best and len(m & mots(best["titre"])) >= 1 else None
                    # projets de loi de finances : la mission est dans le libellé, le dérouleur aussi (un par mission)
                    if courant and len([t for t in textes if t["numero"] == courant["numero"]]) > 1:
                        cand = [t for t in textes if t["numero"] == courant["numero"]]
                        courant = max(cand, key=lambda t: len(mots(e["label"]) & mots(t["titre"])))
                else:
                    courant = None
                continue
            if e["type"] != "AR" or not courant:
                continue
            k = cle_article(e["label"])
            if not k or "credits" in k or "etat " in k or courant["ld"] != "liste_discussion":
                continue  # crédits des missions budgétaires : discussion d'une autre nature, écartée du calibrage
            # fin : prochain article, prochain titre de texte, ou fin de séance ; on retire les suspensions
            fin, susp = None, 0.0
            for j in range(i + 1, len(ev)):
                f = ev[j]
                lf = plat(f["label"])
                if f["type"] == "AR" or (f["type"] == "TI" and re.search(r"discussion|explications de vote|vote sur l'ensemble|seance est levee|ordre du jour", lf)):
                    fin = f["t"]
                    break
                if f["type"] == "TI" and "suspendue" in lf:
                    nxt = ev[j + 1]["t"] if j + 1 < len(ev) else None
                    if nxt is None:
                        fin = f["t"]
                        break
                    susp += nxt - f["t"]
            if fin is None:
                continue
            duree = (fin - e["t"] - susp) / 60
            if 0 < duree < 600:
                cle = (courant["session"], courant["numero"], courant["ld"], k)
                echantillons[cle] = echantillons.get(cle, 0) + duree
                segments.setdefault((v["id"], courant["session"], courant["numero"], courant["ld"]), []).append((k, duree))

    # Caractéristiques par texte
    besoins = sorted(set(k[:3] for k in echantillons))
    feats = {}
    for s, n, ld in besoins:
        j = lire(f"{SENAT}/enseance/{s}/{n}/{ld}.json")
        h = lire(f"{SENAT}/enseance/{s}/{n}/{ld}.html")
        try:
            feats[(s, n, ld)] = caracteristiques(json.loads(j), h) if j else {}
        except Exception as e:
            print("texte", s, n, ld, e, file=sys.stderr)
            feats[(s, n, ld)] = {}

    # Les chapitres de la vidéo sont posés à la main et parfois en retard d'un article : on calibre sur des
    # séances entières (un texte, une séance), dont les durées sont sûres, en répartissant un article examiné
    # sur plusieurs séances au prorata du temps passé dans chacune.
    X, y, lignes = [], [], []
    vide = {"pres": 0, "ns": 0, "votes": 0, "orateurs": 0, "n": 0}
    for (vid, s, n, ld), arts in segments.items():
        duree = sum(d for _, d in arts)
        if duree < 20:
            continue
        x = [0.0] * 5
        for k, d in arts:
            tot = echantillons.get((s, n, ld, k), d) or d
            fr = min(1.0, d / tot) if tot else 1.0
            f = feats.get((s, n, ld), {}).get(k) or vide
            x[0] += fr * (1 if k.startswith("art:") else 0)
            x[1] += fr * f["orateurs"]
            x[2] += fr * f["pres"]
            x[3] += fr * f["ns"]
            x[4] += fr * f["votes"]
        if x[2] + x[0] < 3:
            continue
        X.append(x)
        y.append(duree)
        lignes.append({"texte": f"{s}/{n}", "video": vid, "duree": round(duree, 1), "articles": round(x[0], 1), "orateurs": round(x[1], 1),
                       "pres": round(x[2], 1), "ns": round(x[3], 1), "votes": round(x[4], 1)})
    if len(y) < 8:
        print("Trop peu d'échantillons :", len(y), file=sys.stderr)
        sys.exit(1)
    garde = list(range(len(y)))
    for _ in range(3):
        b = nnls([X[i] for i in garde], [y[i] for i in garde])
        res = [(y[i] - sum(bj * xj for bj, xj in zip(b, X[i]))) for i in range(len(y))]
        pred = [sum(bj * xj for bj, xj in zip(b, X[i])) for i in range(len(y))]
        rel = sorted(abs(res[i]) / max(pred[i], 1) for i in garde)
        seuil = rel[int(0.9 * (len(rel) - 1))] * 2 + 0.2
        garde = [i for i in range(len(y)) if abs(res[i]) / max(pred[i], 1) <= seuil]
    pred = [sum(bj * xj for bj, xj in zip(b, X[i])) for i in range(len(y))]
    ratios = sorted(y[i] / pred[i] for i in garde if pred[i] > 3)
    q = lambda p: ratios[min(len(ratios) - 1, max(0, int(p * (len(ratios) - 1))))] if ratios else 1
    # Facteur par texte : rythme propre (plus ou moins disputé que la moyenne)
    par_texte = {}
    for i in garde:
        t = lignes[i]["texte"]
        a = par_texte.setdefault(t, [0, 0])
        a[0] += y[i]
        a[1] += pred[i]
    sortie = {
        "maj": dt.datetime.now(PARIS).isoformat(timespec="seconds"),
        "periode": {"debut": debut.isoformat(), "fin": auj.isoformat()},
        "echantillons": len(garde), "ecartes": len(y) - len(garde),
        # un amendement non soutenu ne peut pas coûter plus qu'un amendement présenté (peu d'exemples : on borne)
        "minutes": {"article": round(b[0], 3), "orateur": round(b[1], 3), "amendement": round(b[2], 3), "non_soutenu": round(min(b[3], 0.3), 3), "vote": round(b[4], 3)},
        "dispersion": {"q10": round(q(0.1), 3), "q25": round(q(0.25), 3), "q50": round(q(0.5), 3), "q75": round(q(0.75), 3), "q90": round(q(0.9), 3)},
        "facteurs_textes": {t: round(a[0] / a[1], 3) for t, a in par_texte.items() if a[1] > 20},
        "details": lignes,
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.sortie)), exist_ok=True)
    with open(args.sortie, "w", encoding="utf-8") as f:
        json.dump(sortie, f, ensure_ascii=False, indent=1)
    print(json.dumps({k: sortie[k] for k in ("echantillons", "ecartes", "minutes", "dispersion")}, ensure_ascii=False), file=sys.stderr)


if __name__ == "__main__":
    main()
