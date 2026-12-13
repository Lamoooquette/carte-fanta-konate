/* =====================================================================
   qr.js — Petit générateur de QR code, sans aucune bibliothèque externe.
   ---------------------------------------------------------------------
   Tu n'as pas besoin de modifier ce fichier.
   Il sert à une seule chose : transformer un texte (ici, l'adresse de la
   page d'informations) en un dessin de QR code (format SVG).

   Utilisation :  QR.svg("https://exemple.com", "#000", "#fff")
   → renvoie le code SVG du QR, qu'on peut mettre dans la page.
   ===================================================================== */
(function () {
  "use strict";

  // Tables de la norme QR (niveau de correction d'erreurs "M", versions 1 à 10).
  var ECC_PAR_BLOC = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  var NB_BLOCS     = [-1,  1,  1,  1,  2,  2,  4,  4,  4,  5,  5];

  // Nombre total de "cases" disponibles pour les données dans une version.
  function modulesDonnees(ver) {
    var r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var na = Math.floor(ver / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  function octetsDonnees(ver) {
    return Math.floor(modulesDonnees(ver) / 8) - ECC_PAR_BLOC[ver] * NB_BLOCS[ver];
  }

  // --- Calculs Reed-Solomon (ce qui permet de lire un QR même abîmé) ---
  function mul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function diviseur(degre) {
    var r = [];
    for (var i = 0; i < degre - 1; i++) r.push(0);
    r.push(1);
    var racine = 1;
    for (i = 0; i < degre; i++) {
      for (var j = 0; j < r.length; j++) {
        r[j] = mul(r[j], racine);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      racine = mul(racine, 0x02);
    }
    return r;
  }
  function reste(donnees, div) {
    var r = div.map(function () { return 0; });
    donnees.forEach(function (b) {
      var f = b ^ r.shift();
      r.push(0);
      div.forEach(function (c, i) { r[i] ^= mul(c, f); });
    });
    return r;
  }

  // Transforme le texte en octets (UTF-8, pour les accents).
  function enOctets(texte) {
    var s = unescape(encodeURIComponent(texte)), o = [];
    for (var i = 0; i < s.length; i++) o.push(s.charCodeAt(i));
    return o;
  }

  function creer(texte) {
    var octets = enOctets(texte);

    // 1) Choisir la plus petite version où le texte rentre.
    var ver = 1;
    while (ver <= 10 && 4 + (ver < 10 ? 8 : 16) + octets.length * 8 > octetsDonnees(ver) * 8) ver++;
    if (ver > 10) throw new Error("Texte trop long pour ce petit générateur de QR.");

    // 2) Écrire les données bit par bit.
    var bits = [];
    function ajoute(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    ajoute(4, 4);                                  // mode "octets"
    ajoute(octets.length, ver < 10 ? 8 : 16);      // longueur
    octets.forEach(function (b) { ajoute(b, 8); });
    var capacite = octetsDonnees(ver) * 8;
    ajoute(0, Math.min(4, capacite - bits.length)); // fin
    ajoute(0, (8 - bits.length % 8) % 8);
    for (var p = 0xec; bits.length < capacite; p ^= 0xec ^ 0x11) ajoute(p, 8);
    var data = [];
    for (var i = 0; i < bits.length; i += 8) {
      var v = 0;
      for (var k = 0; k < 8; k++) v = (v << 1) | bits[i + k];
      data.push(v);
    }

    // 3) Ajouter la correction d'erreurs et mélanger les blocs.
    var nb = NB_BLOCS[ver], eccLen = ECC_PAR_BLOC[ver];
    var brut = Math.floor(modulesDonnees(ver) / 8);
    var courts = nb - brut % nb, longCourt = Math.floor(brut / nb);
    var div = diviseur(eccLen), blocs = [], pos = 0;
    for (i = 0; i < nb; i++) {
      var d = data.slice(pos, pos + longCourt - eccLen + (i < courts ? 0 : 1));
      pos += d.length;
      var e = reste(d, div);
      if (i < courts) d.push(0);
      blocs.push(d.concat(e));
    }
    var final = [];
    for (i = 0; i < blocs[0].length; i++)
      for (var j = 0; j < blocs.length; j++)
        if (i !== longCourt - eccLen || j >= courts) final.push(blocs[j][i]);

    // 4) Dessiner la grille.
    var taille = ver * 4 + 17;
    var m = [], fonction = [];
    for (i = 0; i < taille; i++) {
      m.push(new Array(taille).fill(false));
      fonction.push(new Array(taille).fill(false));
    }
    function pose(x, y, noir) { m[y][x] = noir; fonction[y][x] = true; }

    for (i = 0; i < taille; i++) { pose(6, i, i % 2 === 0); pose(i, 6, i % 2 === 0); }
    function viseur(cx, cy) { // les 3 grands carrés dans les coins
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
        if (x >= 0 && x < taille && y >= 0 && y < taille) pose(x, y, dist !== 2 && dist !== 4);
      }
    }
    viseur(3, 3); viseur(taille - 4, 3); viseur(3, taille - 4);

    var align = [];
    if (ver > 1) {
      var na = Math.floor(ver / 7) + 2;
      var pas = Math.ceil((ver * 4 + 4) / (na * 2 - 2)) * 2;
      align = [6];
      for (var q = taille - 7; align.length < na; q -= pas) align.splice(1, 0, q);
    }
    for (i = 0; i < align.length; i++) for (j = 0; j < align.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) continue;
      for (var ay = -2; ay <= 2; ay++) for (var ax = -2; ax <= 2; ax++)
        pose(align[i] + ax, align[j] + ay, Math.max(Math.abs(ax), Math.abs(ay)) !== 1);
    }

    function format(masque) { // infos de format (niveau M = 0)
      var dat = (0 << 3) | masque, r = dat;
      for (var t = 0; t < 10; t++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var b = ((dat << 10) | r) ^ 0x5412;
      function bit(n) { return ((b >>> n) & 1) !== 0; }
      for (t = 0; t <= 5; t++) pose(8, t, bit(t));
      pose(8, 7, bit(6)); pose(8, 8, bit(7)); pose(7, 8, bit(8));
      for (t = 9; t < 15; t++) pose(14 - t, 8, bit(t));
      for (t = 0; t < 8; t++) pose(taille - 1 - t, 8, bit(t));
      for (t = 8; t < 15; t++) pose(8, taille - 15 + t, bit(t));
      pose(8, taille - 8, true);
    }
    format(0);

    if (ver >= 7) {
      var rv = ver;
      for (i = 0; i < 12; i++) rv = (rv << 1) ^ ((rv >>> 11) * 0x1f25);
      var bv = (ver << 12) | rv;
      for (i = 0; i < 18; i++) {
        var bb = ((bv >>> i) & 1) !== 0, a = taille - 11 + i % 3, c = Math.floor(i / 3);
        pose(a, c, bb); pose(c, a, bb);
      }
    }

    // Placer les données en zigzag.
    var n = 0;
    for (var droite = taille - 1; droite >= 1; droite -= 2) {
      if (droite === 6) droite = 5;
      for (var vert = 0; vert < taille; vert++) for (j = 0; j < 2; j++) {
        var x = droite - j, monte = ((droite + 1) & 2) === 0, y = monte ? taille - 1 - vert : vert;
        if (!fonction[y][x] && n < final.length * 8) {
          m[y][x] = ((final[n >>> 3] >>> (7 - (n & 7))) & 1) !== 0;
          n++;
        }
      }
    }

    // 5) Appliquer un "masque" (motif qui rend le QR plus facile à lire).
    function masquer(k) {
      for (var y = 0; y < taille; y++) for (var x = 0; x < taille; x++) {
        var inv;
        switch (k) {
          case 0: inv = (x + y) % 2 === 0; break;
          case 1: inv = y % 2 === 0; break;
          case 2: inv = x % 3 === 0; break;
          case 3: inv = (x + y) % 3 === 0; break;
          case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: inv = (x * y) % 2 + (x * y) % 3 === 0; break;
          case 6: inv = ((x * y) % 2 + (x * y) % 3) % 2 === 0; break;
          default: inv = ((x + y) % 2 + (x * y) % 3) % 2 === 0;
        }
        if (!fonction[y][x] && inv) m[y][x] = !m[y][x];
      }
    }
    function penalite() { // note simple : on garde le masque le plus "propre"
      var s = 0, noirs = 0, x, y;
      for (y = 0; y < taille; y++) {
        var runL = 1, runC = 1;
        for (x = 1; x < taille; x++) {
          if (m[y][x] === m[y][x - 1]) { runL++; if (runL === 5) s += 3; else if (runL > 5) s++; } else runL = 1;
          if (m[x][y] === m[x - 1][y]) { runC++; if (runC === 5) s += 3; else if (runC > 5) s++; } else runC = 1;
        }
      }
      for (y = 0; y < taille - 1; y++) for (x = 0; x < taille - 1; x++) {
        var c0 = m[y][x];
        if (c0 === m[y][x + 1] && c0 === m[y + 1][x] && c0 === m[y + 1][x + 1]) s += 3;
      }
      for (y = 0; y < taille; y++) for (x = 0; x < taille; x++) if (m[y][x]) noirs++;
      s += Math.floor(Math.abs(noirs * 20 - taille * taille * 10) / (taille * taille)) * 10;
      return s;
    }
    var meilleur = 0, min = Infinity;
    for (k = 0; k < 8; k++) {
      masquer(k); format(k);
      var pen = penalite();
      if (pen < min) { min = pen; meilleur = k; }
      masquer(k); // on annule
    }
    masquer(meilleur); format(meilleur);
    return m;
  }

  // Dessine le QR en SVG (net à toutes les tailles).
  function svg(texte, couleur, fond) {
    var m = creer(texte), t = m.length, marge = 2, chemin = "";
    for (var y = 0; y < t; y++) for (var x = 0; x < t; x++)
      if (m[y][x]) chemin += "M" + (x + marge) + "," + (y + marge) + "h1v1h-1z";
    var w = t + marge * 2;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + " " + w +
      '" shape-rendering="crispEdges" role="img" aria-label="QR code">' +
      '<rect width="100%" height="100%" fill="' + (fond || "#fff") + '"/>' +
      '<path d="' + chemin + '" fill="' + (couleur || "#000") + '"/></svg>';
  }

  var api = { creer: creer, svg: svg };
  if (typeof module !== "undefined") module.exports = api; else window.QR = api;
})();
