// Même rendu pour l’aperçu local et la page publiée. Aucune dépendance externe.
type Diagnostic = {
  name: string; town: string; source: string; date: string; observation: string;
  actions: string[]; example: string;
  author?: Author;
  report: {
    shots: { jpeg: string; caption: string }[];
    seo: string[]; choices: string[]; scenario: string; caseText: string;
    units: number; price: number; assumption: string;
  };
};

export type Author = { name: string; email: string; phone: string };

// Bouton et signature : l’auteur de l’audit, sinon Émilien et le formulaire de rappel.
export function contactBlock(author: Author | undefined, esc: (x: string) => string) {
  if (!author) return `<a class="cta" href="https://directloc.app/#rappel" rel="noreferrer">En discuter avec Émilien</a>
<p>Émilien Valain · Les Herbiers</p>`;
  const first = author.name.split(" ")[0];
  return `<a class="cta" href="mailto:${esc(author.email)}" rel="noreferrer">En discuter avec ${esc(first)}</a>
<p>${esc(author.name)} · DirectLoc${author.phone ? " · " + esc(author.phone) : ""}</p>`;
}

export function renderAudit(data: Diagnostic, nonce: string) {
  const esc = (x: string) => x.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"',"&quot;");
  const r = data.report;
  const list = (items: string[]) => items.map(s => "<li>" + esc(s) + "</li>").join("");
  const input = (id: string, label: string, value: number, max: number, min=0, step="0.01") =>
    `<label>${label}<input required type="number" step="${step}" min="${min}" max="${max}" id="${id}" value="${value}"></label>`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${esc(nonce)}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(data.name)} · Réserver en direct</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#1c3a2c;background:#f8f6f1;font:17px/1.6 system-ui;overflow-wrap:anywhere}
main{width:min(920px,90%);margin:32px auto 70px}
header,.line{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
header{border-bottom:2px solid;padding-bottom:12px}header b{font-size:23px;letter-spacing:-.7px}
h1,h2{font:500 clamp(31px,4.2vw,43px)/1.12 Georgia,serif;letter-spacing:-.7px;margin:10px 0 20px}
h1{font-size:clamp(39px,6.1vw,65px);max-width:820px}h3{margin:18px 0 5px}
section,footer{margin-top:42px;padding-top:28px;border-top:1px solid #ccd3c8}
.k{font-size:13px;font-weight:720;letter-spacing:1.6px;text-transform:uppercase;color:#96411d}
.lead{font-size:20px;max-width:740px}small,figcaption{font-size:14px;display:block;line-height:1.5}
a{color:inherit;text-underline-offset:4px}p{margin:10px 0 16px}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
figure,.demo,.calc{background:white;border:1px solid #dadfd6;border-radius:14px;margin:0;padding:19px}
img{display:block;width:100%;margin-bottom:16px;border:1px solid #eee}
figcaption b{display:block;color:#92411e;margin-bottom:4px}
li{padding:9px 0 13px 10px}li::marker{font-weight:bold;color:#994626}ol,ul{padding-left:22px}
blockquote{border-left:4px solid #d4784a;background:white;padding:18px 22px;margin:15px 0;white-space:pre-line}
.demo{background:#e8eee4;padding:24px}
select,input,button,.cta{border:1px solid #c6d1c7;border-radius:7px;padding:12px;font:inherit;color:inherit;background:white;width:100%;margin:5px 0 12px}
button,.cta{background:#1c3a2c;color:white;font-weight:650;cursor:pointer;width:auto;text-decoration:none;display:inline-block;padding:12px 20px}
label{font-size:15px;font-weight:620;display:block}
output{display:block;background:#1c3a2c;color:white;border-radius:10px;padding:20px;margin-top:12px;white-space:pre-line}
output strong{display:block;font:32px Georgia,serif;margin-bottom:10px}
#trial{font-weight:550;margin-top:10px}
footer{border-top:2px solid}footer p,footer small{max-width:730px}
@media(max-width:650px){.grid{grid-template-columns:1fr;gap:10px}header{font-size:14px}main{margin-top:16px}.demo,.calc{padding:16px}.lead{font-size:18px}}
@media print{body{font-size:11pt;background:white}main{margin:0 auto;width:95%}section{margin-top:18px}button,.cta{display:none}.demo,figure,.calc,li,blockquote{break-inside:avoid}output{color:black;background:white;border:1px solid}}
</style></head>
<body><main><header><b>DirectLoc</b><span>Diagnostic de réservation</span></header>
<p class="k" style="margin-top:36px">${esc(data.town)} · ${new Date(data.date).toLocaleDateString("fr-FR",{dateStyle:"long",timeZone:"UTC"})}</p>
<h1>${esc(data.name)}</h1><p class="lead">${esc(data.observation)}</p>
<a href="${esc(data.source)}" rel="noreferrer">Voir la page étudiée sur ${esc(new URL(data.source).hostname)}</a>
${r.shots.length ? `<section><div class="k">Sur votre site</div><h2>Le parcours de vos voyageurs</h2>
<div class="grid">${r.shots.map((s,i)=>`<figure><img alt="Extrait de la page étudiée, repère ${i+1}" src="data:image/jpeg;base64,${esc(s.jpeg)}"><figcaption><b>Repère ${i+1} · ${i===0?"Ordinateur":"Mobile"}</b>${esc(s.caption)}</figcaption></figure>`).join("")}</div>
<p><small>Extraits annotés du HTML public, avec scripts et ressources externes désactivés. Le rendu peut varier sur votre site.</small></p></section>`:""}
<section><div class="k">01 · Une première expérience</div><h2>Ce que vous pouvez tester dès maintenant</h2>
<ol>${list(data.actions)}</ol><h3>Un texte à adapter</h3><blockquote>${esc(data.example)}</blockquote></section>
<section><div class="k">02 · Visibilité locale</div><h2>Faciliter la recherche de votre hébergement</h2><ul>${list(r.seo)}</ul>
<small>Ces suggestions concernent la page étudiée. Nous n’avons pas accès à vos statistiques Google.</small></section>
<section><div class="k">03 · Une autre façon de réserver</div><h2>Et si le voyageur pouvait rester chez vous ?</h2>
<p>${esc(r.scenario)}</p>
<div class="demo"><div class="line"><strong>${esc(data.name)}</strong><small>Maquette · dates fictives</small></div>
<p>Du 14 au 16 mai · 2 nuits · 2 adultes</p>
<label>Hébergement<select id="stay">${r.choices.map(c=>"<option>"+esc(c)+"</option>").join("")}</select></label>
<div class="line"><button type="button" id="show">Voir les dates et le prix</button><button type="button" id="ask">Poser une question</button></div>
<div role="status" id="trial"></div><small>Aucune disponibilité réelle consultée. Aucun message, paiement ou réservation.</small></div>
<p>${esc(r.caseText)}</p></section>
<section><div class="k">04 · Votre décision</div><h2>À partir de combien de séjours DirectLoc se justifie-t-il ?</h2>
<p>Comptez uniquement les séjours qui auraient réellement été réservés sur une plateforme avec commission. Un client qui vous appelle déjà en direct n’apporte aucune économie de commission.</p>
<div class="calc"><p>${esc(r.assumption)}</p>
<div class="grid">
${input("units","Logements",r.units,1000,1,"1")}
${input("price","Panier moyen hors taxe de séjour (€)",r.price,100000,0.01)}
${input("fee","Commission évitée (%)",15,100)}
${input("cost","Surcoût de paiement en direct (%)",2,100)}
${input("discount","Remise et autres surcoûts par séjour (€)",0,100000)}
${input("count","Séjours transférables par an",10,100000,0,"1")}
</div><small>Hypothèses modifiables sur cet appareil. Vérifiez vos frais réels. Les montants ne sont transmis à personne.</small>
<output id="result" aria-live="polite"></output><noscript>Activez JavaScript pour calculer le seuil.</noscript></div>
<p><small>Estimation annuelle avant fiscalité, hors temps de gestion. DirectLoc coûte 39 € par mois pour un logement, 69 € pour deux à cinq, 119 € pour six puis 8 € par logement supplémentaire. <a href="https://directloc.app/#tarifs" rel="noreferrer">Voir les tarifs</a></small></p></section>
<footer><h2>Où perdez-vous le plus de temps ?</h2>
<p>Si la vérification des dates ou le suivi des règlements vous prennent du temps, je peux vous montrer comment nous les gérons à Saint-Laurent-sur-Sèvre. Vous pouvez aussi simplement répondre à mon e-mail.</p>
${contactBlock(data.author, esc)}
<small>Diagnostic gratuit à partir de pages publiques. Aucun formulaire soumis, aucun paiement testé. Les conseils restent utilisables avec vos outils actuels.</small></footer>
</main><script nonce="${esc(nonce)}">
const el=id=>document.getElementById(id);
const euros=n=>new Intl.NumberFormat("fr-FR",{style:"currency",currency:"EUR"}).format(n/100);
function simulate(){
 const out=el("result");
 if([...document.querySelectorAll("input")].some(input=>!input.validity.valid)){
   out.textContent="Vérifiez les six valeurs. Les frais et commissions doivent être compris entre 0 et 100 %.";return
 }
 const val=id=>el(id).valueAsNumber;
 const units=val("units"),annual=1200*(units===1?39:units<=5?69:119+(units-6)*8);
 const net=Math.round(val("price")*(val("fee")-val("cost")))-Math.round(100*val("discount"));
 const delta=net*val("count")-annual;
 const head=document.createElement("strong");
 head.textContent=net>0?Math.ceil(annual/net)+" séjour(s) par an pour couvrir le site":"Aucun seuil rentable avec ces frais";
 out.replaceChildren(head,"Par séjour transféré, "+euros(net)+" après frais et remise. Abonnement annuel de "+euros(annual)+". Pour "+val("count")+" séjour(s), le solde annuel estimé est de "+euros(delta)+". "+(delta<0?"Dans ce scénario, les commissions économisées ne suffisent pas à couvrir l’abonnement.":"Vérifiez que ce volume est réaliste avant de décider."));
}
document.querySelectorAll("input").forEach(i=>i.addEventListener("input",simulate));simulate();
el("stay").onchange=()=>el("trial").textContent="";
el("show").onclick=()=>el("trial").textContent=el("stay").value+" · Exemple fictif de disponibilité. Deux nuits à 150 € donnent 300 € hors taxe de séjour. Étape suivante, vérifier les conditions et choisir le paiement. Ce prix illustre la maquette uniquement.";
el("ask").onclick=()=>el("trial").textContent="Exemple de demande · Bonjour, je souhaite réserver du 14 au 16 mai pour deux adultes ("+el("stay").value+"). Pouvez-vous me confirmer les couchages et les conditions d’arrivée ?";
</script></body></html>`;
}
