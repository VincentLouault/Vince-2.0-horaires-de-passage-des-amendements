const fs=require('fs'),C=require('../moteur/consolidation'),K=require('../moteur/codes');
for (const n of [89,48,138,142]) {
  const t=C.lireTexte(fs.readFileSync('/home/claude/corpus/t'+n+'.html','utf8'));
  let nm=0,nd=0,nops=0; const ex=[];
  t.articles.forEach(a=>{const r=K.analyserLoi(a.alineas);nm+=r.modifications.length;nd+=r.diag.length;r.modifications.forEach(m=>{nops+=m.ops.length; if(ex.length<12) ex.push(a.libelle+' → '+(m.code||JSON.stringify(m.loi))+' art. '+m.article+' ['+m.nature+'] '+m.ops.map(o=>o.action+(o.chemin&&o.chemin.length?'@'+o.chemin.map(c=>c.val||c.type+(c.ord||'')).join('>'):'')).join(', '))}); if(n==89&&a.cle==='1') r.diag.forEach(d=>console.log('  diag',d.message))});
  console.log('TEXTE',n,'modifs',nm,'ops',nops,'diag',nd); ex.forEach(e=>console.log('  ',e.slice(0,220)));
}
