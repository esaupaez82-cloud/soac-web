/* CLASA®: orientación comercial sin IA ni guardado automático. */
(() => {
  const ops = [
    {id:"contado",label:"Comprar de contado",icon:"01",question:"¿Qué vehículo te interesa?",action:"Consultar cita",buyer:true},
    {id:"financiamiento",label:"Comprar con financiamiento",icon:"02",question:"¿Qué vehículo o presupuesto tienes en mente?",action:"Consultar cita",buyer:true},
    {id:"venta",label:"Vender mi auto",icon:"03",question:"¿Qué marca, modelo, año y kilometraje tiene tu vehículo?",action:"Solicitar evaluación",buyer:false},
    {id:"toma",label:"Dar mi auto a cuenta",icon:"04",question:"¿Qué auto tienes y cuál te interesa de nuestro catálogo?",action:"Solicitar propuesta",buyer:false},
    {id:"consignacion",label:"Consignar mi auto",icon:"05",question:"¿Qué vehículo deseas que comercialicemos?",action:"Consultar consignación",buyer:false}
  ];
  const booking="https://calendar.app.google/S1JFiGX2v1BHbWHY8";
  const whatsapp="https://wa.me/525560926407";
  const money=new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",maximumFractionDigits:0});
  const down=(price,year)=>Math.round(price*(year>=2012?.35:.5));
  const normalizeInventory=data=>{
    if(!Array.isArray(data?.vehicles))throw Error("Respuesta de inventario inválida");
    return data.vehicles.filter(v=>v&&typeof v.marca==="string"&&typeof v.modelo==="string"&&Number.isInteger(v.anio)&&Number.isFinite(v.precio)&&v.precio>0&&!(v.modelo.trim().toUpperCase()==="GOL"&&v.anio===2013));
  };
  const styles=`
    :host{display:block;color:#181818;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.5}
    *{box-sizing:border-box} [hidden]{display:none!important} .wrap{max-width:1120px;margin:auto;border-radius:26px;overflow:hidden;border:1px solid #ddd;background:#fff;box-shadow:0 24px 65px #0002}
    header{background:linear-gradient(115deg,#101010,#303030);color:white;padding:clamp(24px,5vw,54px);border-top:5px solid #bc1428}
    .kicker{letter-spacing:.16em;text-transform:uppercase;font-size:11px;font-weight:700;color:#ddd}
    h2{font-size:clamp(28px,5vw,48px);line-height:1.08;margin:12px 0} h3{margin:0 0 14px;font-size:19px}
    p{margin:8px 0 14px} .body{padding:clamp(18px,4vw,32px)} .choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:10px}
    button,a.cta{font:inherit;cursor:pointer;border:1px solid #d9d9d9;border-radius:12px;padding:12px 14px;color:inherit;background:white;text-decoration:none}
    button.choice{text-align:left;min-height:88px;font-weight:650} button.choice[aria-pressed=true]{border:2px solid #bc1428;background:#fff5f5}
    .num{display:block;font-size:11px;color:#a20e21;margin-bottom:7px} .cols{display:grid;grid-template-columns:1.4fr 1fr;gap:18px;margin-top:24px}
    .panel{padding:18px;border:1px solid #ddd;border-radius:18px;min-width:0} label{display:block;font-size:13px;font-weight:650;margin:12px 0 6px}
    textarea,input{font:inherit;width:100%;border:1px solid #bbb;border-radius:9px;padding:10px;background:#fff;color:#111} textarea{resize:vertical;min-height:86px}
    .messages{max-height:280px;overflow:auto;display:grid;gap:10px;padding:0 0 8px}.msg{white-space:pre-wrap;overflow-wrap:anywhere;border-radius:12px;background:#f2f2f2;padding:12px;font-size:14px}.msg.user{background:#191919;color:#fff;margin-left:18px}
    .small{font-size:12px;color:#5b5b5b}.value{font-weight:750;font-size:26px;color:#9e1324}.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
    .primary{background:#ad1125!important;color:white!important;border-color:#ad1125!important;font-weight:650} button:disabled{opacity:.55;cursor:not-allowed} a:focus-visible,button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #0068c8;outline-offset:3px}
    .status{display:inline-block;background:#fff0d1;color:#713c00;border-radius:8px;padding:5px 9px;font-size:12px;font-weight:650;margin-top:10px}
    .inventory{margin-top:24px}.inventory-results{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:10px}.vehicle{display:grid;gap:5px;text-align:left;padding:14px}.vehicle strong{font-size:16px}.vehicle small{color:#616161}
    @media(max-width:700px){.cols{grid-template-columns:1fr}.choices{grid-template-columns:1fr 1fr}.body{padding:15px}.panel{padding:13px}}
  `;
  class ClasaAdvisor extends HTMLElement {
    connectedCallback(){
      if(this.shadowRoot)return;
      const root=this.attachShadow({mode:"open"});
      root.innerHTML=`<style>${styles}</style><section class="wrap" aria-label="Asesor digital Automotriz CLASA"><header><div class="kicker">Automotriz CLASA® · Tu confianza nos mueve</div><h2>Tu próximo auto comienza aquí.</h2><p>Elige cómo podemos ayudarte. Más de 25 años de experiencia en seminuevos.</p><span class="status">Guía interactiva · atención directa por nuestro equipo</span></header><div class="body"><h3>¿Qué necesitas hoy?</h3><div class="choices" role="group" aria-label="Operaciones"></div><div class="cols"><section class="panel"><h3>Orientación comercial</h3><div class="messages" role="log" aria-live="polite"></div><form><label for="msg">Cuéntanos qué necesitas</label><textarea id="msg" maxlength="500" required placeholder="Modelo, presupuesto o información de tu auto"></textarea><p class="small">No compartas INE, contraseñas, documentos bancarios ni códigos. Esta guía no utiliza IA ni guarda o envía tus respuestas. WhatsApp se abre únicamente cuando lo eliges.</p><button type="submit" class="primary">Continuar</button></form><div class="actions"><a class="cta" href="https://automotriz-clasa-sitio-publico.vercel.app/catalogo/" target="_blank" rel="noopener">Ver catálogo</a><a class="cta" id="wa" href="${whatsapp}" target="_blank" rel="noopener">Abrir WhatsApp</a><a class="cta" id="appointment" href="${booking}" target="_blank" rel="noopener" hidden>Consultar agenda oficial</a></div></section><section class="panel"><h3>Calcula tu enganche</h3><label for="price">Precio del vehículo (MXN)</label><input id="price" type="number" min="1" max="10000000" step="1" value="200000"><label for="year">Año modelo</label><input id="year" type="number" min="1900" max="2027" step="1" value="2018"><p class="small">Enganche de referencia</p><div class="value" id="down" aria-live="polite"></div><p id="balance"></p><p class="small">Ejercicio orientativo: no constituye aprobación, disponibilidad ni cotización definitiva. Seguro, GPS y comisión se confirman por separado. No aplica una tasa única a todas las financieras.</p></section></div><section class="panel inventory"><h3>Inventario registrado</h3><p id="stock-status" role="status">Consultando inventario oficial…</p><label for="stock-search">Buscar marca, modelo o año</label><input id="stock-search" type="search" placeholder="Ej. Nissan, 2018"><div class="inventory-results" id="stock-results"></div><p class="small">Confirma disponibilidad con el asesor. Selecciona una unidad para calcular su enganche.</p></section></div></section>`;
      const $=s=>root.querySelector(s);let selected=null, vehicle=null, blocked=false, inventory=[],loaded=false;
      const renderInventory=()=>{
        if(!loaded)return;
        const normalize=s=>String(s??"").normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().trim();
        const term=normalize($("#stock-search").value);
        const matches=inventory.filter(v=>normalize([v.marca,v.modelo,v.anio].join(" ")).includes(term));
        $("#stock-status").textContent=matches.length+" de "+inventory.length+" vehículos registrados";
        $("#stock-results").replaceChildren(...matches.map(v=>{
          const b=document.createElement("button");b.type="button";b.className="vehicle";
          const title=document.createElement("strong");title.textContent=v.marca+" "+v.modelo+" "+v.anio;
          const detail=document.createElement("span");detail.textContent=money.format(v.precio);
          const hint=document.createElement("small");hint.textContent="Enganche: "+money.format(down(v.precio,v.anio));
          const specs=document.createElement("small"); specs.textContent=[v.transmision,v.kilometraje?Number(v.kilometraje).toLocaleString("es-MX")+" km":""].filter(Boolean).join(" · ");b.append(title,detail,hint,specs);
          b.onclick=()=>{vehicle=v;$("#price").value=String(v.precio);$("#year").value=String(v.anio);update();link();};
          return b;
        }));
      };
      $("#stock-search").addEventListener("input",renderInventory);
      fetch("/api/catalogo-inventario",{cache:"no-store",signal:AbortSignal.timeout(12000)})
        .then(r=>{if(!r.ok)throw Error("Inventario no disponible");return r.json()})
        .then(data=>{inventory=normalizeInventory(data);loaded=true;renderInventory()})
        .catch(()=>{$("#stock-status").textContent="No se pudo consultar el inventario. Confirma disponibilidad con el asesor.";});
      const add=(value,kind="assistant")=>{const e=document.createElement("div");e.className="msg "+kind;e.textContent=value;$(".messages").append(e);$(".messages").scrollTop=$(".messages").scrollHeight};
      const update=()=>{const p=Number($("#price").value), y=Number($("#year").value);if(!Number.isInteger(p)||p<1||p>1e7||!Number.isInteger(y)||y<1900||y>2027){$("#down").textContent="—";$("#balance").textContent="Ingresa datos válidos.";return;}const d=down(p,y);$("#down").textContent=money.format(d)+" · "+(y>=2012?35:50)+"%";$("#balance").textContent="Saldo de referencia: "+money.format(p-d)};
      const link=()=>{const wa=$("#wa");wa.hidden=blocked;$("#appointment").hidden=blocked||!selected?.buyer;if(blocked){wa.removeAttribute("href");return;}wa.href=whatsapp+"?text="+encodeURIComponent("Hola, Automotriz CLASA. Me interesa "+(selected?.label||"recibir asesoría")+(vehicle&&selected?.buyer?" ("+vehicle.marca+" "+vehicle.modelo+" "+vehicle.anio+")":"")+".");};
      for(const op of ops){const b=document.createElement("button");b.type="button";b.className="choice";b.setAttribute("aria-pressed","false");const n=document.createElement("span");n.className="num";n.textContent=op.icon;b.append(n,document.createTextNode(op.label));b.addEventListener("click",()=>{selected=op;for(const c of $(".choices").children)c.setAttribute("aria-pressed",String(c===b));$(".messages").replaceChildren();add(op.question);link();$("#msg").focus()});$(".choices").append(b)}
      add("Bienvenido a Automotriz CLASA®. Selecciona una de las cinco operaciones para comenzar.");link();
      $("form").addEventListener("submit",e=>{e.preventDefault();const msg=$("#msg").value.trim();if(!msg)return;if(!selected){add("Selecciona primero una operación.");return;}if(/no me contact|no me escrib|no me llam/i.test(msg)){blocked=true;link();add("No se enviará ningún mensaje desde esta guía. No se ha guardado una restricción en BDC.");$("#msg").value="";return;}if(blocked){add("La comunicación por esta guía permanece desactivada.");$("#msg").value="";return;}add("Información revisada en esta sesión.","user");add(selected.buyer?"Puedes consultar la agenda oficial para organizar una visita, o hablar con un asesor para revisar disponibilidad y condiciones. No se ha confirmado ninguna cita.":"El equipo debe revisar la información y preparar una propuesta autorizada antes de ofrecer una inspección física. Todavía no se ha enviado ni registrado tu solicitud.");$("#msg").value="";link()});
      $("#price").addEventListener("input",update);$("#year").addEventListener("input",update);update();
    }
  }
  if(!customElements.get("clasa-advisor"))customElements.define("clasa-advisor",ClasaAdvisor);
})();