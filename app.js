// ============================================================
//  ORGANOGRAMA DA SAÚDE — a página. Os dados estão em dados.js
//  (estrutura) e servidores.csv (pessoas); a busca, em busca.js.
// ============================================================
(function () {
  "use strict";
  const D = window.DADOS, B = window.BUSCA, H = window.HORARIO, I = window.ICONE;
  const $ = (s, el) => (el || document).querySelector(s);
  const main = $("#conteudo");
  const nosPorId = Object.fromEntries(D.NOS.map((n) => [n.id, n]));
  const uniPorId = Object.fromEntries(D.UNIDADES.map((u) => [u.id, u]));

  let pessoas = [];        // agrupadas por nome: {nome, vinculos:[...]}
  let erroCsv = null;
  let indice = B.criarIndice(D, []);

  const SO_EQUIPE = ["pessoas", "canais", "quiz", "novo"];
  // ---------- modo: cidadão ou equipe ----------
  // localStorage é só conveniência: se o navegador bloquear, a página
  // funciona igual e apenas esquece a escolha.
  // A versão publicada é só a do cidadão (D.PUBLICA, gerada por publicar.js): sem a chave de modo.
  // A parte da equipe vai para trás do login, no Guia Saúde (decisão do Paulo, 18/10/2026).
  const PUBLICA = !!D.PUBLICA;
  // Dentro do Guia Saúde (D.NO_GUIA, o pacote do levar-ao-guia.js), atrás do login: SÓ o modo equipe, sem a chave
  // (Paulo, 23/10/2026: o link do cidadão e o do servidor são separados). As pessoas vêm das contas do Guia
  // (window.PESSOAS), e o alto ganha a volta ao Guia e o link para o site do cidadão, que é outro endereço.
  // A chave de modo só existe no servir.js (o ensaio local): o publicar.js e o levar-ao-guia.js a tiram do HTML.
  const NO_GUIA = !!D.NO_GUIA;
  let modo = NO_GUIA ? "equipe" : "cidadao";
  if (PUBLICA || NO_GUIA) document.querySelectorAll(".modo").forEach((m) => { m.hidden = true; });
  else try { const m = localStorage.getItem("org-modo"); if (m === "equipe" || m === "cidadao") modo = m; } catch (e) {}
  const IMG = NO_GUIA ? "/organograma-pagina/img/" : "img/";
  if (NO_GUIA) {
    const w = document.querySelector("header .wrap");
    if (w) w.insertAdjacentHTML("beforeend", '<p class="voltar-guia"><a href="/inicio">← Portal</a><a href="https://organograma.saudesaomateusdosul.com.br" target="_blank" rel="noopener">Ver como o cidadão vê ↗</a></p>');
  }
  document.querySelectorAll("nav a[data-ico]").forEach((x) => x.insertAdjacentHTML("afterbegin", I(x.dataset.ico)));
  document.querySelectorAll(".mk").forEach((x) => { x.innerHTML = I("org"); });
  function aplicarModo(novo) {
    modo = novo;
    try { localStorage.setItem("org-modo", modo); } catch (e) {}
    document.body.classList.toggle("equipe", modo === "equipe");
    document.body.classList.toggle("cidadao", modo !== "equipe");
    document.querySelectorAll(".modo button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.modo === modo)));
  }
  document.querySelectorAll(".modo button").forEach((b) =>
    b.addEventListener("click", () => {
      aplicarModo(b.dataset.modo);
      ultimaVista = null; // redesenha inteiro: exemplos e textos mudam com o modo
      const r = rotaAtual();
      if (modo === "cidadao" && SO_EQUIPE.includes(r.nome)) location.hash = "#buscar";
      else rotear();
    })
  );
  aplicarModo(modo);

  // ---------- utilidades ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const iniciais = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  const areaDe = (no) => (no ? no.area : "gestao");

  function trilhaDe(no) {
    const t = [];
    let p = no && no.pai ? nosPorId[no.pai] : null;
    while (p) { t.unshift(p); p = p.pai ? nosPorId[p.pai] : null; }
    return t;
  }

  // Quem tem UNIDADE preenchida trabalha naquela unidade; não responde pelo
  // setor inteiro. Sem isso, cada enfermeiro de ESF apareceria como
  // "responsável" pelo Setor das ESF. Pelo mesmo motivo, quem tem equipe=sim
  // trabalha no setor mas não responde por ele (vai em "Equipe do setor").
  function responsaveis(idSetor) {
    const r = [];
    for (const p of pessoas) for (const v of p.vinculos)
      if (v.setor === idSetor && !v.unidade && !v.equipe && (modo === "equipe" || v.publico)) r.push({ p, v });
    return r;
  }
  function equipeDoSetor(idSetor) {
    const r = [];
    for (const p of pessoas) for (const v of p.vinculos) if (v.setor === idSetor && !v.unidade && v.equipe) r.push({ p, v });
    return r;
  }
  function daUnidade(idUni) {
    const r = [];
    for (const p of pessoas) for (const v of p.vinculos) if (v.unidade === idUni) r.push({ p, v });
    return r;
  }

  // ---------- CSV das pessoas ----------
  // O Paulo edita no Excel. O Excel brasileiro salva com ";" e, se ninguém
  // escolher "CSV UTF-8", em Windows-1252: os dois casos são aceitos.
  function decodificar(buf) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder("windows-1252").decode(buf); }
  }
  function lerCsv(txt) {
    txt = txt.replace(/^﻿/, "");
    const primeira = txt.split(/\r?\n/)[0] || "";
    const sep = (primeira.match(/;/g) || []).length >= (primeira.match(/,/g) || []).length ? ";" : ",";
    const linhas = [];
    let campo = "", linha = [], aspas = false;
    for (let i = 0; i < txt.length; i++) {
      const c = txt[i];
      if (aspas) {
        if (c === '"' && txt[i + 1] === '"') { campo += '"'; i++; }
        else if (c === '"') aspas = false;
        else campo += c;
      } else if (c === '"') aspas = true;
      else if (c === sep) { linha.push(campo); campo = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && txt[i + 1] === "\n") i++;
        linha.push(campo); linhas.push(linha); linha = []; campo = "";
      } else campo += c;
    }
    if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
    const cab = (linhas.shift() || []).map((h) => B.normalizar(h));
    return linhas
      .filter((l) => l.some((c) => c.trim()))
      .map((l) => Object.fromEntries(cab.map((h, i) => [h, (l[i] || "").trim()])));
  }
  // "setor" e "unidade" aceitam o código (esf, caf, rosas) OU o nome
  // escrito do jeito que a pessoa escreveria ("Farmácia", "Rosas").
  function acharId(valor, lista, campos) {
    if (!valor) return "";
    const v = B.normalizar(valor);
    for (const it of lista) if (it.id === v || it.id === v.replace(/ /g, "-")) return it.id;
    for (const it of lista) for (const c of campos) if (it[c] && B.normalizar(it[c]) === v) return it.id;
    for (const it of lista) for (const c of campos) if (it[c] && B.normalizar(it[c]).includes(v)) return it.id;
    return "";
  }
  async function carregarPessoas() {
    if (Array.isArray(window.PESSOAS)) {
      // No Guia: já montadas no servidor (src/lib/organograma/pessoas.ts), no mesmo formato do CSV agrupado.
      pessoas = window.PESSOAS.map((p) => ({ nome: String(p.nome || ""), vinculos: (p.vinculos || []).map((v) => ({
        funcao: v.funcao || "", setor: v.setor || "", unidade: v.unidade || "", papel: v.papel || "", setorEscrito: v.setorEscrito || "",
        publico: !!v.publico, equipe: !!v.equipe })) }));
      indice = B.criarIndice(D, pessoas.map((p) => ({ nome: p.nome, cargo: p.vinculos.map((v) => v.funcao).join(" "),
        papel: p.vinculos.map((v) => [v.papel, nosPorId[v.setor] && nosPorId[v.setor].curto].join(" ")).join(" "), _p: p })));
      return;
    }
    try {
      const r = await fetch("servidores.csv", { cache: "no-cache" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const linhas = lerCsv(decodificar(await r.arrayBuffer()));
      const porNome = new Map();
      for (const l of linhas) {
        if (!l.nome) continue;
        const setor = acharId(l.setor, D.NOS, ["curto", "nome"]);
        const unidade = acharId(l.unidade, D.UNIDADES, ["nome"]);
        const chave = B.normalizar(l.nome);
        if (!porNome.has(chave)) porNome.set(chave, { nome: l.nome, vinculos: [] });
        porNome.get(chave).vinculos.push({ funcao: l.funcao || l.cargo || "", setor, unidade, papel: l.papel || "", setorEscrito: l.setor,
          publico: /^s/i.test(l.publico || ""), equipe: /^s/i.test(l.equipe || "") });
      }
      // Ordem do CSV, que é a da hierarquia (Secretário antes da assessoria): é ela que o
      // organograma mostra. A aba Pessoas é que ordena por nome.
      pessoas = [...porNome.values()];
    } catch (e) {
      erroCsv = e;
      pessoas = [];
    }
    indice = B.criarIndice(D, pessoas.map((p) => ({
      nome: p.nome,
      cargo: p.vinculos.map((v) => v.funcao).join(" "),
      papel: p.vinculos.map((v) => [v.papel, nosPorId[v.setor] && nosPorId[v.setor].curto].join(" ")).join(" "),
      _p: p,
    })));
  }

  // ---------- o relógio e os avisos ----------
  // window.AVISOS chega pronto no Portal; no site do cidadão, vem do Portal pela internet (sem ele, a página segue igual).
  // Cada aviso: {id, texto, de, ate, fecha}. fecha = os serviços de horário comercial não abrem nesses dias.
  let avisos = Array.isArray(window.AVISOS) ? window.AVISOS : [];
  const agora = () => H.agoraEmBrasilia();
  const fechados = () => avisos.filter((a) => a.fecha).map((a) => ({ de: a.de, ate: a.ate, titulo: a.texto }));
  const situacaoDe = (l) => H.situacao(l && l.horario, agora(), D.FERIADOS || {}, fechados());
  const selo = (l) => { const s = situacaoDe(l); return s ? `<span class="selo-ab ${s.aberto ? "" : "x"}">${esc(s.texto)}</span>` : ""; };
  const medicoDe = (u) => {
    const m = H.medicoHoje(u, agora(), D.FERIADOS || {}, fechados());
    return m.length ? `Hoje o médico atende <b>${m.map((x) => esc(x.onde) + (x.manha ? ", de manhã" : "")).join(" e ")}</b>` : "";
  };
  function mostrarAvisos() {
    const el = $("#avisos"), hoje = agora().dia;
    if (!el) return;
    el.innerHTML = avisos.filter((a) => a.ate >= hoje).map((a) => `<div class="faixa-aviso">${I("bell")}<span>${esc(a.texto)}</span></div>`).join("");
  }
  async function buscarAvisos() {
    if (!PUBLICA || !D.PORTAL) return;
    try {
      const r = await fetch(D.PORTAL + "/api/organograma/avisos");
      if (!r.ok) return;
      const j = await r.json();
      if (!Array.isArray(j.avisos)) return;
      avisos = j.avisos.filter((a) => a && typeof a.texto === "string" && /^\d{4}-\d\d-\d\d$/.test(a.de) && /^\d{4}-\d\d-\d\d$/.test(a.ate));
      mostrarAvisos();
      if (avisos.some((a) => a.fecha) && rotaAtual().nome !== "buscar") { ultimaVista = null; rotear(); }
    } catch (e) { /* sem internet: a página funciona sem os avisos */ }
  }
  // A busca que não achou nada vai ao Portal, sem dizer quem buscou, para a coordenação saber o que falta escrever.
  // Espera a pessoa parar de digitar, manda cada frase uma vez, e nunca um número comprido (CPF, cartão, telefone).
  let esperaSem = null;
  const jaMandou = new Set();
  function semResposta(q) {
    clearTimeout(esperaSem);
    if (!(PUBLICA || NO_GUIA)) return;
    esperaSem = setTimeout(() => {
      const termo = q.trim().replace(/\d(?:[\s.\-\/]*\d){5,}/g, "[número]").slice(0, 80);
      const chave = B.normalizar(termo);
      if (chave.length < 4 || jaMandou.has(chave) || jaMandou.size >= 10) return;
      jaMandou.add(chave);
      fetch((NO_GUIA ? "" : D.PORTAL) + "/api/organograma/sem-resposta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ termo }), credentials: NO_GUIA ? "same-origin" : "omit" }).catch(() => {});
    }, 2500);
  }

  // ---------- peças ----------
  const ICO_DO_NO = { sms: "home", cms: "users", diretoria: "org", ouvidoria: "mega", "dep-adm": "file", rh: "user", financeiro: "coin", compras: "box", faturamento: "chart",
    "dep-vig": "shield", visa: "shield", epidemio: "chart", endemias: "bug", imunizacao: "syr", visat: "user", "vig-ambiental": "drop", "dep-ab": "home", esf: "home", odonto: "tooth", ambulatorio: "steth", multi: "users",
    "dep-esp": "steth", caps: "brain", "go-ab": "baby", pediatria: "baby", caf: "pill", ceaf: "pill", tfd: "bus", fisio: "leg", "dep-ue": "pulse", pa: "pulse", "coord-ue": "phone", "dep-incl": "puzzle", cria: "puzzle" };
  const icoNo = (n) => ICO_DO_NO[n.id] || "org";
  const ICO_DO_PAPEL = { coordenador: "org", enfermeiro: "steth", medico: "pulse", tecnico: "syr", acs: "home", ace: "bug", dentista: "tooth", asb: "tooth", farmaceutico: "pill", multiprof: "users", fisioterapeuta: "leg", recepcao: "phone", regulacao: "cal", motorista: "bus", fiscal: "shield" };
  // O que o próprio dado diz por escrito: o telefone vira link de discar.
  const soDigitos = (t) => String(t).replace(/\D/g, "");
  const telHref = (t) => "tel:" + (soDigitos(t).length <= 4 ? soDigitos(t) : "+55" + soDigitos(t));
  const telLink = (t) => `<a href="${telHref(t)}">${esc(t)}</a>`;
  const SECRETARIA = "(42) 3912-7081";
  const locaisDe = (id) => (D.LOCAIS && D.LOCAIS[id]) || [];
  const visivel = (n) => n && (modo === "equipe" || n.publico);
  const geoDe = (l) => (l && l.geo) || (l && l.lugar && D.LUGARES[l.lugar] && D.LUGARES[l.lugar].geo) || null;
  const rotaPara = (geo) => `https://www.google.com/maps/dir/?api=1&destination=${geo.join(",")}`;
  const btnLigar = (t, forte, rotulo) => `<a class="btn ${forte ? "forte" : ""}" href="${telHref(t)}">${I("phone")}${rotulo || esc(t)}</a>`;
  const btnIr = (geo) => (geo ? `<a class="btn" href="${rotaPara(geo)}" target="_blank" rel="noopener">${I("nav")}Como chegar</a>` : "");
  const btnZap = (texto) => `<a class="btn" href="https://wa.me/?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">${I("send")}WhatsApp</a>`;
  const btnImprimir = `<button class="btn" type="button" data-imprimir>${I("print")}Imprimir</button>`;
  const busca = (id, dica, valor) => `<div class="caixa">${I(id === "onde" ? "pin" : "search", "lupa")}<input id="${id}" type="search" autocomplete="off" enterkeyhint="search" aria-label="${esc(dica)}" placeholder="${esc(dica)}" value="${esc(valor || "")}"></div>`;
  const linha = ({ ico, area, titulo, sub, href, abrir, fim }) => {
    const c = `<span class="q">${I(ico)}</span><span class="tx"><b>${esc(titulo)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span>${fim || I("right", "seta")}`;
    return abrir ? `<button type="button" class="linha" data-area="${area || "gestao"}" data-abrir="${abrir}">${c}</button>`
      : `<a class="linha" data-area="${area || "gestao"}" href="${esc(href)}"${/^https?:/.test(href) ? ' target="_blank" rel="noopener"' : ""}>${c}</a>`;
  };
  const bloco = (ico, cor, titulo, sub, href) => `<a class="ladrilho" data-area="${cor}" href="${esc(href)}">${I(ico, "fundo")}<span class="q">${I(ico)}</span><b>${esc(titulo)}</b><small>${esc(sub)}</small></a>`;
  const voltar = (href, texto) => `<p class="volta"><a href="${esc(href)}">${I("left")}${esc(texto)}</a></p>`;

  function botaoCanal(id) {
    const c = D.CANAIS[id];
    if (!c || (c.so === "equipe" && modo !== "equipe")) return "";
    if (c.tel) return `<a class="btn urg" href="tel:${esc(c.tel)}">${I("phone")}Ligar ${esc(c.tel)}</a>`;
    if (c.email) return `<a class="btn forte" href="mailto:${esc(c.email)}">${esc(c.curto)} <small>${esc(c.email)}</small></a>`;
    if (c.link) return `<a class="btn forte" href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.rotuloLink || c.nome)} ↗</a>`;
    return "";
  }
  function blocoLocal(l, compacto) {
    const p = [];
    if (l.rotulo && !compacto) p.push(["home", `<b>${esc(l.rotulo)}</b>`]);
    if (l.endereco) p.push(["pin", esc(l.endereco)]);
    else if (l.semEndereco) p.push(["pin", "Zona rural, sem endereço de rua"]);
    if (l.telefone) p.push(["phone", `${telLink(l.telefone)}${l.telefone2 ? " ou " + telLink(l.telefone2) : ""}${l.whatsapp ? " (também WhatsApp)" : ""}`]);
    // Posto sem telefone (Lajeadinho, Lageado, Pontilhão, Água Branca): o caminho é a Secretaria (Paulo, 14/10/2026).
    if (l.semTelefone) p.push(["phone", `Sem telefone no posto: fale com a Secretaria, ${telLink(SECRETARIA)}`]);
    if (l.whatsappNum) p.push(["send", `WhatsApp ${telLink(l.whatsappNum)}`]);
    if (l.email) p.push(["file", `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>`]);
    if (l.horario) p.push(["clock", esc(l.horario)]);
    return p.length ? `<div class="local">${p.map(([i, t]) => `<div>${I(i)}<span>${t}</span></div>`).join("")}</div>` : "";
  }

  // ---------- rotas ----------
  // Os endereços antigos continuam valendo (há links mandados por aí): #mapa e #unidades são hoje #postos.
  const APELIDO = { mapa: "postos", unidades: "postos" };
  const ABA = { buscar: "buscar", passo: "buscar", resposta: "buscar", canais: "buscar", quiz: "buscar", novo: "buscar", telefones: "buscar", org: "org", setor: "org", postos: "postos", cartaz: "postos", papeis: "papeis", pessoas: "pessoas" };
  const decodificarParte = (s) => { try { return decodeURIComponent(s); } catch (e) { return ""; } };
  function rotaAtual() {
    const h = location.hash.replace(/^#/, "");
    const [caminho, qs] = h.split("?");
    const [nome, arg] = decodificarParte(caminho || "buscar").split("/");
    return { nome: APELIDO[nome] || nome || "buscar", arg, q: new URLSearchParams(qs || "").get("q") || "" };
  }
  let ultimaVista = null, ultimoEndereco = null;
  function rotear() {
    const r = rotaAtual();
    let nome = r.nome;
    if ((SO_EQUIPE.includes(nome) && modo !== "equipe") || !VISTAS[nome]) nome = "buscar";
    document.querySelectorAll("nav a").forEach((a) => {
      if (a.dataset.rota === ABA[nome] || (modo === "equipe" && nome === "papeis" && a.dataset.rota === "pessoas")) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    // Redesenhar a busca a cada tecla apagaria o que a pessoa digita.
    if (nome === "buscar" && ultimaVista === "buscar" && $("#q")) { if ($("#q").value !== r.q) $("#q").value = r.q; mostrarResultado(r.q); return; }
    const mudou = ultimoEndereco !== null && ultimoEndereco !== location.hash;
    ultimaVista = nome; ultimoEndereco = location.hash;
    if (mapa) { mapa.remove(); mapa = null; }
    document.body.dataset.vista = nome;
    VISTAS[nome](r);
    if (mudou) window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", rotear);

  // ---------- vista: INÍCIO ----------
  function vistaBuscar(r) {
    const eq = modo === "equipe";
    main.innerHTML = `<div class="capa"><svg class="onda" viewBox="0 0 400 100" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" aria-hidden="true"><path d="M0 60h95l14-28 20 52 20-80 20 80 16-24h50l14-20 14 20h137"/></svg>
        <h1>${eq ? "Por onde se pede?" : "Do que você precisa?"}</h1>
        <p>${eq ? "Escreva o que você precisa resolver, ou o nome de alguém." : "Escreva do seu jeito ou toque num assunto."}</p>
        <div class="caixa">${I("search", "lupa")}<input id="q" type="search" autocomplete="off" enterkeyhint="search" aria-label="${eq ? "O que você precisa resolver?" : "Do que você precisa?"}" placeholder="${eq ? "férias, conserto, nome…" : "vacina, remédio, dentista…"}"><button class="limpar" type="button" aria-label="Limpar">×</button></div>
      </div><div id="res" aria-live="polite"></div>`;
    const inp = $("#q"), caixa = $(".caixa");
    inp.value = r.q;
    caixa.classList.toggle("tem", !!r.q);
    let t;
    inp.addEventListener("input", () => {
      caixa.classList.toggle("tem", !!inp.value);
      clearTimeout(t);
      t = setTimeout(() => {
        history.replaceState(null, "", "#buscar" + (inp.value.trim() ? "?q=" + encodeURIComponent(inp.value) : ""));
        ultimoEndereco = location.hash;
        mostrarResultado(inp.value);
      }, 140);
    });
    $(".limpar").addEventListener("click", () => { inp.value = ""; inp.dispatchEvent(new Event("input")); inp.focus(); });
    mostrarResultado(r.q);
    if (!r.q && matchMedia("(pointer:fine)").matches) inp.focus({ preventScroll: true });
  }
  const irDoPasso = (o) => o.link || (o.resposta ? "#resposta/" + o.resposta : "#passo/" + o.ir);
  function inicio() {
    if (modo === "equipe") {
      const px = H.proximos(D.PRAZOS, D.REUNIOES, agora());
      const mes = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", timeZone: "UTC" }).replace(".", "");
      const falta = (n) => (n === 0 ? "é hoje" : n === 1 ? "é amanhã" : n <= 7 ? `faltam ${n} dias` : "");
      return `<div class="dupla larga"><section><h2>Pedidos mais comuns</h2><div class="ladrilhos tres">${(D.ATALHOS_EQUIPE || []).map((a) => bloco(a.ico, a.cor, a.titulo, a.sub, "#resposta/" + a.resposta)).join("")}</div>
          <div class="linhas duas">${linha({ ico: "steth", area: "ab", titulo: "Passo a passo", sub: "Para orientar um paciente, só tocando", href: "#passo" })}${linha({ ico: "flask", area: "esp", titulo: "Amostra, pedido ou paciente", sub: "Para onde vai cada um", href: "#passo/fluxo" })}</div></section>
        <section><h2>Próximos prazos</h2><div class="linhas">${px.map((x, i) => {
          const p = x.prazo || x.reuniao, f = falta(x.faltam);
          return `<${x.prazo ? `a href="#resposta/${x.prazo.respostas[0]}"` : "div"} class="linha prazo ${i ? "" : "ja"}"><span class="data"><b>${+x.dia.slice(8)}</b><small>${mes(x.dia)}</small></span><span class="tx"><b>${esc(p.titulo)}</b><small>${esc(x.prazo ? p.sub : p.quando)}${f ? ` <strong>${f}</strong>` : ""}</small></span></${x.prazo ? "a" : "div"}>`;
        }).join("")}</div></section></div>
        <h2>Para consultar</h2><div class="linhas tres">${linha({ ico: "user", area: "incl", titulo: "Sou novo aqui", sub: "Comece por este caminho", href: "#novo" })}${linha({ ico: "send", area: "gestao", titulo: "Canais de comunicação", sub: "O que vai por cada um", href: "#canais" })}${linha({ ico: "phone", area: "ab", titulo: "Telefones", sub: "Numa folha, para imprimir", href: "#telefones" })}${linha({ ico: "quiz", area: "incl", titulo: "Quiz: por onde se pede?", sub: "Para treinar", href: "#quiz" })}${linha({ ico: "steth", area: "ab", titulo: "Quem faz o quê", sub: "O papel de cada profissão", href: "#papeis" })}${linha({ ico: "print", area: "adm", titulo: "Cartaz do posto", sub: "Horário, telefone e código", href: "#postos" })}</div>`;
    }
    const ops = D.PASSOS.inicio.opcoes;
    return `<div class="sos">${I("pulse")}<div><b>Emergência</b><span>Dor no peito, falta de ar, acidente, desmaio</span></div><a class="btn" href="tel:192" aria-label="Ligar para o SAMU, 192">${I("phone")}<span class="so-largo">Ligar&nbsp;</span>192</a></div>
      <h2>Escolha o assunto</h2><div class="ladrilhos">${ops.filter((o) => o.curto).map((o) => bloco(o.ico, o.cor, o.curto, o.sub, irDoPasso(o))).join("")}</div>
      <div class="linhas tres">${linha({ ico: "pin", titulo: "Qual é o meu posto?", sub: "Diga o bairro ou a comunidade", href: "#postos" })}${linha({ ico: "pulse", area: "ue", titulo: "Pronto Atendimento", sub: "24 horas, todos os dias", abrir: "pa" })}${linha({ ico: "leg", area: "esp", titulo: "Fisioterapia", sub: "Com encaminhamento médico", href: "#resposta/fisio" })}${linha({ ico: "mega", titulo: "Reclamar, denunciar ou elogiar", sub: "Ouvidoria do SUS, telefone 156", href: "#passo/denuncia" })}${linha({ ico: "phone", titulo: "Falar com a Secretaria", sub: SECRETARIA, href: "#resposta/contato" })}${linha({ ico: "users", titulo: "Participar das decisões", sub: "Conselho Municipal de Saúde", href: "#resposta/participar" })}</div>`;
  }

  // ---------- a RESPOSTA ----------
  // A mesma na busca, no fim do passo a passo e no endereço #resposta/<id> (o que vai no WhatsApp).
  function textoParaMandar(p) {
    const passos = (p.comoPedir || []).map((t, i) => `${i + 1}. ${t}`).join("\n");
    // O que é da equipe não ganha link: o endereço de fora não o abre.
    return `*${p.titulo}*\n${p.resposta}${passos ? "\n\n" + passos : ""}${p.para === "equipe" ? "" : `\n\n${D.SITE}#resposta/${p.id}`}`;
  }
  // o ícone da pergunta: o do ladrilho que leva a ela; sem ladrilho, o do primeiro setor
  function icoPergunta(p) {
    const t = (D.ATALHOS_EQUIPE || []).find((x) => x.resposta === p.id) || D.PASSOS.inicio.opcoes.find((x) => x.ico && x.resposta === p.id);
    const n = nosPorId[(p.destinos || [])[0]], d = { citopatologico: "flask", "exame-lab": "flask", "agendar-exame": "cal", gineco: "user", gestante: "baby", crianca: "baby" }[p.id];
    return d ? d : t ? t.ico : n ? icoNo(n) : "search";
  }
  function blocoResposta(p) {
    const destinos = (p.destinos || []).map((id) => nosPorId[id]).filter(visivel);
    const com = destinos.map((n) => ({ n, l: locaisDe(n.id)[0] })).filter((x) => x.l);
    // Para o cidadão, o que começa no posto mostra primeiro como achar o posto, e não o endereço de quem coordena.
    const noPosto = modo !== "equipe" && destinos[0] && destinos[0].id === "esf";
    const q = noPosto ? null : com.find((x) => x.l.telefone) || com[0];
    const canais = [p.canal, p.extra].filter(Boolean).map(botaoCanal).join("");
    const prazo = modo === "equipe" && (D.PRAZOS || []).find((x) => x.respostas.includes(p.id));
    const area = destinos[0] ? destinos[0].area : "gestao";
    return `<div class="dupla resp"><section class="resposta" data-area="${area}">
        <div class="faixa"><p class="rot">${modo === "equipe" && p.para !== "equipe" ? "Para orientar o usuário" : "Resposta"}</p><h2>${I(icoPergunta(p))}${esc(p.titulo)}</h2><p class="txt">${esc(p.resposta)}</p></div>
        <div class="miolo">${(p.comoPedir || []).length ? `<h3>Como pedir</h3><ol class="passos">${p.comoPedir.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>` : ""}
          <div class="acoes">${canais}${btnZap(textoParaMandar(p))}${btnImprimir}</div></div></section>
      <aside>${prazo ? `<div class="cartao amarelo"><p class="rot">Prazo</p><b class="grande">Até o dia ${prazo.dia}</b><p>de cada mês</p></div>` : ""}
        ${q ? `<div class="cartao"><p class="rot">${p.para === "equipe" ? "Quem recebe" : "Onde"}</p><b class="nome">${esc(q.n.curto)}</b>${selo(q.l)}${blocoLocal(q.l, true)}<div class="acoes">${q.l.telefone ? btnLigar(q.l.telefone, !canais, "Ligar") : ""}${btnIr(geoDe(q.l))}<button class="btn" type="button" data-abrir="${q.n.id}">Ver o setor${I("right")}</button></div></div>` : ""}
        ${destinos.some((n) => !q || n !== q.n) ? `<div class="linhas">${destinos.filter((n) => !q || n !== q.n).map((n) => linha(n.id === "esf" && modo !== "equipe" ? { ico: "pin", area: n.area, titulo: "Qual é o meu posto?", sub: "Diga onde você mora", href: "#postos" } : { ico: icoNo(n), area: n.area, titulo: n.curto, sub: noPosto && n.id === "imunizacao" ? "Coordena a vacinação" : "O que faz e como chegar", abrir: n.id })).join("")}</div>` : ""}</aside></div>`;
  }
  const parecidas = (ps) => (ps.length ? `<h2>Perguntas parecidas</h2><div class="linhas tres">${ps.map((a) => { const n = nosPorId[(a.destinos || [])[0]]; return linha({ ico: icoPergunta(a), area: n ? n.area : "gestao", titulo: a.titulo, href: "#resposta/" + a.id }); }).join("")}</div>` : "");
  const valePara = (p) => p && (modo === "equipe" ? true : p.para !== "equipe");
  function vistaResposta(r) {
    const p = D.PERGUNTAS.find((x) => x.id === r.arg);
    if (!valePara(p)) { location.replace("#buscar"); return; }
    const alt = B.buscar(indice, p.termos[0], modo).alternativas.filter((a) => a.id !== p.id);
    main.innerHTML = voltar("#buscar", "Início") + blocoResposta(p) + parecidas(alt);
  }

  function mostrarResultado(q) {
    const res = $("#res");
    if (!res) return;
    clearTimeout(esperaSem);
    document.body.classList.toggle("buscando", !!(q && q.trim()));
    if (!q || !q.trim()) { res.innerHTML = inicio(); return; }
    const R = B.buscar(indice, q, modo);
    let h = "";
    if (R.resposta) h += blocoResposta(R.resposta) + parecidas(R.alternativas);
    // "Moro no Palmital": quando a pergunta cita uma localidade ou ponto de apoio pelo nome, a
    // resposta é a unidade que atende ali — é a dúvida mais comum de quem é do interior.
    const lugar = R.resposta ? null : lugarCitado(q, R.unidades);
    if (lugar) h += cartaoPosto(lugar.u, lugar.nome);
    if (!R.resposta && !R.setores.length && !R.pessoas.length && !R.unidades.length && !R.papeis.length) {
      h += `<div class="cartao nada"><b class="nome">Não encontrei nada para “${esc(q)}”.</b>
        <p>Tente com outras palavras (ex.: “remédio” em vez do nome do remédio). Se não souber a quem recorrer, a Secretaria encaminha:</p>
        <div class="acoes">${botaoCanal("emailSMS")}${btnLigar(SECRETARIA)}</div></div>`;
      semResposta(q);
    }
    if (R.pessoas.length) h += `<h2>Pessoas</h2><div class="tabela">${R.pessoas.map((x) => linhaPessoa(x._p, true)).join("")}</div>`;
    const jaMostrados = new Set(R.resposta ? R.resposta.destinos || [] : []);
    const setores = R.setores.filter((n) => !jaMostrados.has(n.id));
    if (setores.length) h += `<h2>${R.resposta ? "Outros serviços ligados" : "Serviços e setores"}</h2><div class="linhas duas">${setores.map((n) => linha({ ico: icoNo(n), area: n.area, titulo: n.curto, sub: n.oque, abrir: n.id })).join("")}</div>`;
    const unis = R.unidades.filter((u) => !lugar || u !== lugar.u);
    if (unis.length) h += `<h2>Postos de saúde</h2><div class="linhas duas">${unis.map(linhaPosto).join("")}</div>`;
    if (R.papeis.length && !R.resposta) h += `<h2>Profissões</h2><div class="lista-papeis">${R.papeis.map(cartaoPapel).join("")}</div>`;
    res.innerHTML = h;
  }

  // ---------- vista: PASSO A PASSO ----------
  // O caminho inteiro fica no endereço (#passo/consulta~=crianca), então o "voltar" do navegador
  // funciona e o link pode ser mandado para alguém. "=id" é uma resposta de PERGUNTAS.
  function vistaPasso(r) {
    const segs = (r.arg || "").split("~").filter(Boolean);
    const ultimo = segs[segs.length - 1] || "inicio";
    if (ultimo.startsWith("=")) { location.replace("#resposta/" + ultimo.slice(1)); return; }
    const passo = D.PASSOS[ultimo] || D.PASSOS.inicio;
    const ops = passo.opcoes.filter((o) => o.para !== "equipe" || modo === "equipe");
    main.innerHTML = voltar(segs.length > 1 ? "#passo/" + segs.slice(0, -1).map(encodeURIComponent).join("~") : "#buscar", segs.length > 1 ? "Voltar" : "Início") + `<div class="passo">
      <h1 class="tit">${esc(passo.pergunta)}</h1>${passo.ajuda ? `<p class="intro">${esc(passo.ajuda)}</p>` : ""}
      <div class="opcoes">${ops.map((o) => `<a class="opcao" href="${o.link || (o.resposta ? "#resposta/" + o.resposta : "#passo/" + [...segs, o.ir].map(encodeURIComponent).join("~"))}"><span class="em" aria-hidden="true">${o.em}</span><span>${esc(o.rotulo)}</span>${I("right", "seta")}</a>`).join("")}</div></div>`;
  }

  // ---------- vista: ORGANOGRAMA ----------
  // Uma coluna por departamento, na cor que a equipe já conhece. Tudo numa tela, sem arrastar nem aproximar (Paulo, 27/12/2026).
  // No celular, cada departamento abre com um toque (o CSS esconde os setores; a classe "aberto" mostra).
  const filhosDe = (pai) => D.NOS.filter((n) => n.pai === pai);
  const nomesDe = (n, max) => { const q = [...new Set(responsaveis(n.id).map((x) => x.p.nome))]; return q.slice(0, max).join(", ") + (q.length > max ? ` e mais ${q.length - max}` : ""); };
  const abertos = new Set();
  function vistaOrg() {
    const topo = (id, cls) => { const n = nosPorId[id], q = nomesDe(n, 2); return `<button type="button" class="topo ${cls}" data-no="${id}" data-abrir="${id}"><b>${esc(n.curto)}</b>${q ? `<small>${esc(q)}</small>` : ""}</button>`; };
    main.innerHTML = `<div class="cab-vista"><h1 class="tit">Organograma</h1>${busca("achar", modo === "equipe" ? "Achar: vacina, CAPS, um nome…" : "Achar: vacina, CAPS, farmácia…")}</div>
      <div class="arv" id="arv"><div class="topos">${topo("cms", "lado")}<i class="tr"></i>${topo("sms", "sms")}<i class="tr"></i>${topo("ouvidoria", "lado")}</div>
        <i class="haste"></i>${topo("diretoria", "dir")}<i class="haste"></i><i class="ramo"></i>
        <div class="deps">${filhosDe("diretoria").map((d) => { const q = nomesDe(d, 2); return `<section class="dep ${abertos.has(d.id) ? "aberto" : ""}" data-area="${d.area}" data-dep="${d.id}">
          <div class="cab"><button type="button" class="nome-dep" data-no="${d.id}" data-abrir="${d.id}">${I(icoNo(d))}<span><b>${esc(d.curto)}</b>${q ? `<small>${esc(q)}</small>` : ""}</span></button><button type="button" class="abre" data-dobra="${d.id}" aria-expanded="${abertos.has(d.id)}" aria-label="Mostrar os setores de ${esc(d.curto)}">${I("down")}</button></div>
          <div class="setores">${filhosDe(d.id).map((n) => { const s = nomesDe(n, 2); return n.id === "esf"
            ? `<a class="no postos" data-no="esf" href="#postos"><b>${D.UNIDADES.length} postos (ESF)</b><small>${s ? esc(s) + ". " : ""}Ver todos</small></a>`
            : `<button type="button" class="no" data-no="${n.id}" data-abrir="${n.id}"><b>${esc(n.curto)}</b>${s ? `<small>${esc(s)}</small>` : ""}</button>`; }).join("")}</div></section>`; }).join("")}</div></div>`;
    const arv = $("#arv");
    const dobrar = (sec, sim) => { sec.classList.toggle("aberto", sim); sim ? abertos.add(sec.dataset.dep) : abertos.delete(sec.dataset.dep); $(".abre", sec).setAttribute("aria-expanded", String(sim)); };
    arv.addEventListener("click", (e) => {
      const sec = e.target.closest(".dep");
      if (!sec || !e.target.closest(".cab")) return;
      // no celular, o cabeçalho inteiro abre e fecha; no computador, ele leva à página do departamento
      if (e.target.closest("[data-dobra]") || matchMedia("(max-width:760px)").matches) { e.preventDefault(); e.stopPropagation(); dobrar(sec, !sec.classList.contains("aberto")); }
    });
    let t;
    $("#achar").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => {
      const q = e.target.value;
      arv.querySelectorAll(".acesa").forEach((x) => x.classList.remove("acesa"));
      arv.classList.toggle("filtrando", !!q.trim());
      if (!q.trim()) return;
      const R = B.buscar(indice, q, modo);
      const nos = new Set([...(R.resposta ? R.resposta.destinos || [] : []), ...R.setores.slice(0, 3).map((s) => s.id)]);
      if (R.unidades.length && !R.resposta) nos.add("esf");
      for (const p of R.pessoas.slice(0, 3)) for (const v of p._p.vinculos) if (v.setor) nos.add(v.setor);
      const alvos = [...arv.querySelectorAll("[data-no]")].filter((c) => nos.has(c.dataset.no));
      for (const c of alvos) { c.classList.add("acesa"); const s = c.closest(".dep"); if (s) dobrar(s, true); }
      if (alvos[0]) alvos[0].scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 160); });
  }

  // ---------- vista: A PÁGINA DO SERVIÇO ----------
  function vistaSetor(r) {
    const n = nosPorId[r.arg];
    if (!n) { location.replace("#org"); return; }
    const pai = n.pai ? nosPorId[n.pai] : null;
    const pub = n.publico, eq = modo === "equipe" ? n.equipe : null, locs = locaisDe(n.id), l = locs[0] || {};
    const quem = responsaveis(n.id), eqs = modo === "equipe" ? equipeDoSetor(n.id) : [];
    const filhos = D.NOS.filter((x) => x.pai === n.id && !x.lateral), papeis = D.PAPEIS.filter((p) => p.onde.includes(n.id));
    const s = selo(l);
    const texto = `*${n.nome}*\n${(pub && pub.texto) || n.oque}${l.endereco ? "\nEndereço: " + l.endereco : ""}${l.telefone ? "\nTelefone: " + l.telefone : ""}${l.horario ? "\nHorário: " + l.horario : ""}${pub ? `\n${D.SITE}#setor/${n.id}` : ""}`;
    const c = [];
    if (pub && pub.texto) c.push(`<div class="cartao"><p class="rot">${modo === "equipe" ? "Para orientar o cidadão" : "Para você"}</p><p class="fala">${esc(pub.texto)}</p>${n.levar ? `<h3>O que levar</h3><ul class="levar">${n.levar.map((x) => `<li>${I("check")}${esc(x)}</li>`).join("")}</ul>` : ""}${pub.canal ? `<div class="acoes">${botaoCanal(pub.canal)}</div>` : ""}</div>`);
    if (!pub && modo !== "equipe") c.push(`<div class="cartao"><p class="fala">É um setor interno da Secretaria, sem atendimento direto ao público. Na dúvida, fale com a Secretaria.</p><div class="acoes">${botaoCanal("emailSMS")}</div></div>`);
    if (eq && eq.texto) c.push(`<div class="cartao"><p class="rot">Para a equipe</p><p class="fala">${esc(eq.texto)}</p>${eq.canal ? `<div class="acoes">${botaoCanal(eq.canal)}</div>` : ""}</div>`);
    for (const x of n.naoE || []) c.push(`<div class="cartao amarelo"><p class="rot">Não é aqui</p><p class="fala">${esc(x.texto)}</p><div class="acoes"><button class="btn" type="button" data-abrir="${x.ir}">${esc(nosPorId[x.ir].curto)}${I("right")}</button></div></div>`);
    c.push(`<div class="cartao"><p class="rot">O que faz</p><p>${esc(n.oque)}</p></div>`);
    if (locs.length) c.push(`<div class="cartao"><p class="rot">Onde e quando</p>${locs.map((x, i) => `<div class="um-local">${blocoLocal(x, false)}${i ? `<div class="acoes">${selo(x)}${btnIr(geoDe(x))}</div>` : ""}</div>`).join("")}</div>`);
    if (modo === "equipe" || quem.length) c.push(`<div class="cartao"><p class="rot">Quem responde</p>${quem.length ? quem.map(({ p, v }) => gente(p.nome, v.funcao, v.papel, n.area)).join("") : `<p>${esc(n.semResponsavel || "Ainda sem responsável cadastrado.")}</p>`}</div>`);
    if (eqs.length) c.push(`<div class="cartao"><p class="rot">Equipe do setor (${eqs.length})</p>${porFuncao(eqs).map(([f, xs]) => `<p class="grupo"><b>${esc(f)}</b><br>${xs.map((x) => esc(x.p.nome)).join("<br>")}</p>`).join("")}</div>`);
    main.innerHTML = `${voltar(n.tipo === "setor" && pai ? "#setor/" + pai.id : "#org", n.tipo === "setor" && pai ? pai.curto : "Organograma")}
      <div class="ficha" data-area="${n.area}"><div class="capa-ficha"><span class="q">${I(icoNo(n))}</span><div><h1>${esc(n.curto)}</h1>${n.nome !== n.curto ? `<p>${esc(n.nome)}</p>` : ""}${s}</div></div>
      <div class="barra">${l.telefone ? btnLigar(l.telefone, true, "Ligar") : ""}${btnIr(geoDe(l))}${btnZap(texto)}${btnImprimir}</div>
      <div class="cartoes">${c.join("")}</div></div>
      ${filhos.length ? `<h2>${n.tipo === "departamento" ? "Setores" : "Abaixo"}</h2><div class="linhas tres">${filhos.map((f) => linha({ ico: icoNo(f), area: f.area, titulo: f.curto, abrir: f.id })).join("")}</div>` : ""}
      ${n.id === "esf" ? `<h2>Os ${D.UNIDADES.length} postos</h2><div class="linhas duas">${D.UNIDADES.map(linhaPosto).join("")}</div>` : ""}
      ${papeis.length ? `<h2>Quem trabalha aqui</h2><div class="lista-papeis">${papeis.map(cartaoPapel).join("")}</div>` : ""}`;
  }

  const ORDEM_FUNCAO = ["Enfermeiro", "Médico", "Cirurgião", "Técnico(a) de Enfermagem", "Auxiliar de Enfermagem", "Agente Comunitário", "Auxiliar em Saúde Bucal"];
  const rankFuncao = (f) => { const i = ORDEM_FUNCAO.findIndex((o) => f.startsWith(o)); return i < 0 ? 99 : i; };
  function porFuncao(xs) {
    const grupos = new Map();
    for (const x of xs) {
      const f = x.v.funcao || "Outros";
      if (!grupos.has(f)) grupos.set(f, []);
      grupos.get(f).push(x);
    }
    return [...grupos.entries()].sort((a, b) => rankFuncao(a[0]) - rankFuncao(b[0]));
  }
  // ---------- vista: QUIZ (equipe) ----------
  // Para treinar servidor novo: "por onde se pede isso?". As perguntas e as respostas certas vêm
  // de dados.js (QUIZ), e a explicação de cada uma é o texto que a própria página já mostra.
  let quiz = null;
  const embaralhar = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const novoQuiz = () => { quiz = { ordem: embaralhar(D.QUIZ.map((_, i) => i)), i: 0, acertos: 0, opcoes: null, resp: null }; };
  function explicacaoQuiz(q) {
    if (q.ver) { const p = D.PERGUNTAS.find((x) => x.id === q.ver); return { texto: p.resposta, nos: p.destinos || [] }; }
    const n = nosPorId[q.explica.no];
    return { texto: n[q.explica.lado].texto, nos: [n.id] };
  }
  function vistaQuiz() { if (!quiz) novoQuiz(); desenharQuiz(); }
  function desenharQuiz() {
    const total = quiz.ordem.length;
    let h;
    if (quiz.i >= total) {
      let recorde = 0;
      try { recorde = +localStorage.getItem("org-quiz-recorde") || 0; if (quiz.acertos > recorde) localStorage.setItem("org-quiz-recorde", String(quiz.acertos)); } catch (e) {}
      const msg = quiz.acertos === total ? "Gabaritou! Você sabe o caminho de tudo." : quiz.acertos >= total * 0.7 ? "Muito bem: você conhece os caminhos." : "Vale rever as respostas: elas estão todas na busca e no organograma.";
      h = `<p class="fim">${quiz.acertos} de ${total}</p><p>${esc(msg)}</p>
        ${recorde && quiz.acertos <= recorde ? `<p class="entendi">Seu recorde neste aparelho: ${recorde} de ${total}.</p>` : quiz.acertos > recorde ? `<p class="entendi">Novo recorde neste aparelho.</p>` : ""}
        <div class="passo-nav"><button class="btn forte" type="button" data-quiz="denovo">Jogar de novo</button><a class="btn" href="#buscar">Voltar ao início</a></div>`;
    } else {
      const q = D.QUIZ[quiz.ordem[quiz.i]];
      if (!quiz.opcoes) quiz.opcoes = embaralhar(q.opcoes.map((t, k) => ({ t, certa: k === 0 })));
      const respondida = quiz.resp !== null;
      const ex = respondida ? explicacaoQuiz(q) : null;
      h = `<div class="placar"><span>Pergunta ${quiz.i + 1} de ${total} · ${quiz.acertos} acerto(s)</span><span class="barra"><i style="width:${(quiz.i / total) * 100}%"></i></span></div>
        <p class="pg">${esc(q.p)}</p>
        <div class="opcoes">${quiz.opcoes.map((o, k) => {
          const cls = respondida ? (o.certa ? "certa" : k === quiz.resp ? "errada" : "") : "";
          return `<button class="opcao ${cls}" type="button" data-quiz="${k}" ${respondida ? "disabled" : ""}><span class="em" aria-hidden="true">${respondida ? (o.certa ? "✅" : k === quiz.resp ? "❌" : "▫️") : "▫️"}</span><span>${esc(o.t)}</span></button>`;
        }).join("")}</div>
        ${respondida ? `<section class="resposta explica"><p class="rot">${quiz.opcoes[quiz.resp].certa ? "Isso mesmo" : "Não é bem assim"}</p><p class="txt">${esc(ex.texto)}</p>
          <div class="acoes">${ex.nos.map((id) => nosPorId[id]).filter(Boolean).map((n) => `<button class="chip" data-abrir="${n.id}">${esc(n.curto)} →</button>`).join("")}</div></section>
          <div class="passo-nav"><button class="btn forte" type="button" data-quiz="proxima">${quiz.i + 1 < total ? "Próxima →" : "Ver o resultado"}</button></div>` : ""}`;
    }
    main.innerHTML = `<h2>Quiz: por onde se pede?</h2>
      <p class="intro">Perguntas rápidas sobre os caminhos da Secretaria, para treinar quem está chegando. As respostas são as mesmas da busca.</p>
      <div class="passo quiz">${h}</div>`;
    main.querySelectorAll("[data-quiz]").forEach((b) => b.addEventListener("click", () => {
      const v = b.dataset.quiz;
      if (v === "denovo") novoQuiz();
      else if (v === "proxima") { quiz.i++; quiz.opcoes = null; quiz.resp = null; }
      else if (quiz.resp === null) { quiz.resp = +v; if (quiz.opcoes[quiz.resp].certa) quiz.acertos++; }
      desenharQuiz();
      const alvo = main.querySelector(v === "proxima" || v === "denovo" ? ".pg, .fim" : ".explica");
      if (alvo && alvo.getBoundingClientRect().bottom > innerHeight) alvo.scrollIntoView({ block: "center", behavior: "smooth" });
    }));
  }

  // ---------- vista: POSTOS E MAPA ----------
  // "Onde você mora?" → o posto, se está aberto e onde o médico atende hoje; o mapa ao lado. Leaflet (cdnjs) e o mapa do
  // OpenStreetMap só carregam aqui: quem só usa a busca, no posto com sinal ruim, não paga por eles.
  // No Portal não há mapa (a CSP de lá não aceita o de fora): ficam a busca e a lista, e um link para o site do cidadão.
  let promessaLeaflet = null, mapa = null;
  function carregarLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (!promessaLeaflet) promessaLeaflet = new Promise((ok, erro) => {
      const css = document.createElement("link");
      css.rel = "stylesheet"; css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
      document.head.appendChild(css);
      const js = document.createElement("script");
      js.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
      js.onload = () => ok(window.L);
      js.onerror = () => { promessaLeaflet = null; erro(new Error("sem Leaflet")); };
      document.head.appendChild(js);
    });
    return promessaLeaflet;
  }
  // Um alfinete por prédio: os setores que dividem o endereço (a Secretaria tem oito) ficam juntos.
  function pontosDoMapa() {
    const pts = [];
    for (const [id, lg] of Object.entries(D.LUGARES)) {
      const locs = Object.entries(D.LOCAIS).flatMap(([setor, ls]) => ls.filter((l) => l.lugar === id).map((l) => ({ setor, l })));
      const setores = [...new Set(locs.map((x) => x.setor))].map((s) => nosPorId[s]).filter(Boolean);
      const unis = D.UNIDADES.filter((u) => u.lugar === id);
      const area = (setores.find((n) => n.tipo !== "topo") || setores[0] || { area: "gestao" }).area;
      pts.push({ id: "l:" + id, geo: lg.geo, nome: lg.nome, area, locs, setores, unis });
    }
    for (const u of D.UNIDADES) if (u.geo) pts.push({ id: "u:" + u.id, geo: u.geo, nome: u.nome, area: "ab", uni: u });
    return pts;
  }
  function popupDoPonto(p) {
    if (p.uni) {
      const u = p.uni;
      const med = medicoDe(u);
      return `<b>${esc(curtoPosto(u))}</b>${selo(u)}${med ? `<p>${med}</p>` : ""}${blocoLocal(u, true)}
        <div class="acoes"><a class="chip" href="#postos/${u.id}">Ver o posto</a><a class="chip" href="${rotaPara(u.geo)}" target="_blank" rel="noopener">Como chegar ↗</a></div>`;
    }
    const tels = [...new Map(p.locs.filter((x) => x.l.telefone).map((x) => [x.l.telefone, x.l])).values()];
    const end = (p.locs.find((x) => x.l.endereco) || { l: {} }).l.endereco;
    const setores = p.setores.filter((n) => modo === "equipe" || n.publico);
    return `<b>${esc(p.nome)}</b>${end ? `<div class="local"><div>${I("pin")}<span>${esc(end)}</span></div></div>` : ""}
      ${tels.length ? `<div class="local">${tels.map((l) => `<div>${I("phone")}<span>${l.rotulo ? esc(l.rotulo) + ": " : ""}${telLink(l.telefone)}</span></div>`).join("")}</div>` : ""}
      ${p.unis.length ? `<p>Aqui funciona também a ${p.unis.map((u) => esc(u.nome)).join(", ")}.</p>` : ""}
      <div class="acoes">${setores.map((n) => `<button class="chip" data-abrir="${n.id}">${esc(n.curto)} →</button>`).join("")}<a class="chip" href="https://www.google.com/maps/dir/?api=1&destination=${p.geo.join(",")}" target="_blank" rel="noopener">Como chegar ↗</a></div>`;
  }
  // {u, nome}: a localidade ou o ponto de apoio que a pergunta cita pelo nome
  function lugarCitado(q, unidades) {
    const qn = " " + B.normalizar(q) + " ";
    for (const u of unidades) {
      const nome = [...(u.localidades || []), ...(u.pontos || []).map((p) => p.nome)].find((l) => qn.includes(" " + B.normalizar(l) + " "));
      if (nome) return { u, nome };
    }
    return null;
  }
  const curtoPosto = (u) => u.nome.replace(/ \(Faxinal.*\)$/, "");
  function linhaPosto(u) {
    const ls = u.localidades || [];
    return linha({ ico: "home", area: "ab", titulo: curtoPosto(u), sub: ls.length ? ls.slice(0, 3).join(", ") + (ls.length > 3 ? ` e mais ${ls.length - 3}` : "") : u.endereco, href: "#postos/" + u.id });
  }
  const geoPosto = (u) => u.geo || geoDe(u);
  function textoPosto(u) {
    return `*${curtoPosto(u)}*${u.endereco ? "\nEndereço: " + u.endereco : ""}\n${u.telefone ? "Telefone: " + u.telefone : "Telefone da Secretaria: " + SECRETARIA}\nHorário: ${u.horario}, segunda a sexta\n${D.SITE}#postos/${u.id}`;
  }
  function cartaoPosto(u, lugar, completo) {
    const med = medicoDe(u), ja = new Set((u.pontos || []).map((p) => p.nome)), ls = (u.localidades || []).filter((l) => !ja.has(l));
    return `<div class="cartao posto" id="posto">${lugar ? `<p class="rot">Quem mora em ${esc(lugar)} é atendido na</p>` : `<p class="rot">${u.zona === "rural" ? "Rural ou ribeirinha" : "Urbana"}</p>`}
      <b class="grande">${esc(curtoPosto(u))}</b>${selo(u)}${med ? `<p class="medico">${I("steth")}<span>${med}</span></p>` : ""}${blocoLocal(u, true)}
      ${completo ? `${u.sede || (u.pontos || []).length ? `<h3>Dias do médico</h3><ul class="dias">${u.sede ? `<li><b>Na sede:</b> ${esc(u.sede)}</li>` : ""}${(u.pontos || []).map((p) => `<li><b>${esc(p.nome)}:</b> ${esc(p.dias || "a confirmar")}</li>`).join("")}</ul>` : ""}
        ${ls.length || ja.size ? `<h3>Quem é atendido aqui</h3><p>${[...ls, ...ja].map(esc).join(", ")}</p>` : ""}${equipeDaUnidade(u)}` : ""}
      <div class="acoes">${btnLigar(u.telefone || SECRETARIA, true, u.telefone ? "Ligar" : "Ligar para a Secretaria")}${btnIr(geoPosto(u))}${btnZap(textoPosto(u))}${completo ? `<a class="btn" href="#cartaz/${u.id}">${I("print")}Cartaz para imprimir</a>` : `<a class="btn" href="#postos/${u.id}">Ver o posto${I("right")}</a>`}</div></div>`;
  }
  function equipeDaUnidade(u) {
    const ord = porFuncao(daUnidade(u.id));
    const abrevia = (f) => esc(f.replace(" (ACS)", "").replace("Agente Comunitário de Saúde", "ACS"));
    // Na versão pública não vão nomes: publicar.js grava só a contagem por função (u.contagem).
    const cont = ord.length ? ord.map(([f, xs]) => [f, xs.length]) : Object.entries(u.contagem || {}).sort((a, b) => rankFuncao(a[0]) - rankFuncao(b[0]));
    if (!cont.length) return "";
    if (modo !== "equipe" || !ord.length) return `<h3>Equipe</h3><p>${cont.map(([f, n]) => `${n} ${abrevia(f)}`).join(" · ")}</p>`;
    return `<h3>Equipe</h3><div class="gente-posto">${ord.map(([f, xs]) => `<p class="grupo"><b>${esc(f)}</b><br>${xs.map((x) => {
      const micro = (x.v.papel.match(/Microárea: (.+)\.$/) || [])[1];
      return esc(x.p.nome) + (micro ? ` <small>· ${esc(micro)}</small>` : "");
    }).join("<br>")}</p>`).join("")}</div>`;
  }
  function vistaPostos(r) {
    const u0 = uniPorId[r.arg];
    const rur = D.UNIDADES.filter((u) => u.zona === "rural"), urb = D.UNIDADES.filter((u) => u.zona === "urbana");
    main.innerHTML = `<div class="${NO_GUIA ? "" : "postos-dupla"}"><div class="pd-a">
        <h1 class="tit">Qual é o meu posto?</h1>${busca("onde", "Bairro ou comunidade: Palmital, Vila Verde…")}
        <div id="onde-res" aria-live="polite">${u0 ? cartaoPosto(u0, null, true) : ""}</div>
        ${NO_GUIA ? `<div class="acoes"><a class="btn" href="${esc(D.SITE)}#postos${u0 ? "/" + u0.id : ""}" target="_blank" rel="noopener">${I("pin")}Abrir no mapa ↗</a></div>` : ""}</div>
      ${NO_GUIA ? "" : `<div class="lado-mapa"><div class="mapa-caixa" id="mapa"><p>Carregando o mapa…</p></div>
        <div class="legenda"><span data-area="ab"><i class="r"></i>Postos de saúde</span>${["gestao", "vig", "esp", "ue", "incl"].map((k) => `<span data-area="${k}"><i></i>${esc(D.AREAS[k].nome)}</span>`).join("")}</div></div>`}
      <div class="pd-b">
        <h2>Na cidade (${urb.length})</h2><div class="linhas ${NO_GUIA ? "duas" : ""}">${urb.map(linhaPosto).join("")}</div>
        <h2>No interior (${rur.length})</h2><div class="linhas ${NO_GUIA ? "duas" : ""}">${rur.map(linhaPosto).join("")}</div></div></div>
      <h2>Fora do horário do posto</h2><div class="linhas duas">${linha({ ico: "pulse", area: "ue", titulo: "Pronto Atendimento, 24 horas", sub: "Rua Dr. Paulo Fortes, 25 – Centro, (42) 3912-7066", abrir: "pa" })}</div>
      <h2 id="laboratorios">Exame de laboratório</h2>
      <p class="intro">Na cidade, agende no seu posto. No interior, entregue o pedido no posto: ele vai ao TFD, e a guia liberada volta para você agendar a coleta num destes laboratórios. Confirme o horário por telefone.</p>
      <div class="cartoes">${(D.LABORATORIOS || []).map((l) => `<div class="cartao"><b class="nome">${esc(l.nome)}</b>${blocoLocal(l, true)}</div>`).join("")}</div>`;
    let focar = () => {}, t;
    $("#onde").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => {
      const q = e.target.value, saida = $("#onde-res");
      if (!q.trim()) { saida.innerHTML = ""; return; }
      const R = B.buscar(indice, q, modo), c = lugarCitado(q, R.unidades), u = c ? c.u : R.unidades[0];
      if (!u) { saida.innerHTML = `<p class="cartao">Não achei esse lugar. Tente o nome da comunidade ou do bairro, ou pergunte ao seu agente comunitário de saúde.</p>`; semResposta("posto: " + q); return; }
      saida.innerHTML = cartaoPosto(u, c && c.nome, false);
      focar(u.id);
    }, 250); });
    if (NO_GUIA) return;
    carregarLeaflet().then((L) => {
      const caixa = $("#mapa");
      if (ultimaVista !== "postos" || !caixa || mapa) return;
      caixa.innerHTML = "";
      mapa = L.map(caixa, { scrollWheelZoom: false });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© colaboradores do OpenStreetMap" }).addTo(mapa);
      const marcas = {}, pts = pontosDoMapa();
      for (const p of pts) {
        const icone = L.divIcon({ className: "", html: `<span class="pino ${p.uni ? "uni" : ""}" data-area="${p.area}">${p.uni ? I("home") : ""}</span>`, iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14] });
        marcas[p.id] = L.marker(p.geo, { icon: icone, title: p.nome, alt: p.nome, zIndexOffset: p.uni ? 500 : 0 }).addTo(mapa).bindTooltip(esc(p.nome), { direction: "top", offset: [0, -14] }).bindPopup(() => popupDoPonto(p), { maxWidth: 300 });
      }
      mapa.fitBounds(L.latLngBounds(pts.map((p) => p.geo)), { padding: [24, 24] });
      focar = (id) => { const u = uniPorId[id], m = marcas[u && u.lugar ? "l:" + u.lugar : "u:" + id]; if (m && mapa) { mapa.setView(m.getLatLng(), 14, { animate: false }); if (matchMedia("(min-width:761px)").matches) m.openPopup(); } };
      if (u0) focar(u0.id);
    }).catch(() => {
      const c = $("#mapa");
      if (c) c.innerHTML = `<p>Não consegui carregar o mapa (sem internet?). Os endereços estão na lista de postos.</p>`;
    });
  }

  // ---------- vista: O CARTAZ DO POSTO ----------
  // Uma folha A4, sempre com o dado de hoje. O código leva a #postos/<id> no site do cidadão (img/qr-<id>.svg, gerado por
  // ferramentas/gerar-qr.py: unidade nova ou endereço novo, rode de novo).
  function vistaCartaz(r) {
    const u = uniPorId[r.arg];
    if (!u) { location.replace("#postos"); return; }
    const pa = locaisDe("pa")[0] || {};
    const dias = [...(u.sede ? [["Na sede", u.sede]] : []), ...(u.pontos || []).filter((p) => p.dias).map((p) => [p.nome, p.dias])];
    const it = (ico, rot, txt) => `<div class="item"><span class="q">${I(ico)}</span><div><p class="rot">${rot}</p><b>${txt}</b></div></div>`;
    main.innerHTML = `<div class="so-tela">${voltar("#postos/" + u.id, "Voltar ao posto")}<div class="barra"><button class="btn forte" type="button" data-imprimir>${I("print")}Imprimir o cartaz</button></div></div>
      <article class="folha cartaz"><header class="topo-cartaz"><p>Secretaria Municipal de Saúde de São Mateus do Sul</p><h1>${esc(curtoPosto(u))}</h1></header>
        <div class="itens">${it("clock", "Segunda a sexta", esc(u.horario))}${it("phone", u.telefone ? "Telefone do posto" : "Telefone da Secretaria", esc(u.telefone || SECRETARIA))}
          ${dias.length ? it("steth", "Dias do médico", dias.map(([a, b]) => `${esc(a)}: ${esc(b)}`).join("<br>")) : ""}</div>
        <div class="sos">${I("pulse")}<div><b>Emergência: 192</b><span>Pronto Atendimento 24 horas: ${esc(pa.endereco || "")}</span></div></div>
        <div class="codigo"><img src="${IMG}qr-${u.id}.svg" alt="Código para abrir a página do posto no celular"><div><b>Precisa de outro serviço?</b><p>Aponte a câmera do celular e descubra aonde ir: vacina, remédio, exame, dentista.</p></div></div>
        <img class="logo" src="${IMG}logo-sms.png" alt="Secretaria Municipal de Saúde"></article>`;
  }

  // ---------- vista: TELEFONES (uma folha) ----------
  function vistaTelefones() {
    const vistos = new Set(), servicos = [];
    for (const n of D.NOS) for (const l of locaisDe(n.id)) if (l.telefone && visivel(n)) {
      const nome = locaisDe(n.id).length > 1 && l.rotulo ? l.rotulo.split(" — ")[0] : n.curto, k = nome + l.telefone;
      if (vistos.has(k)) continue;
      vistos.add(k);
      servicos.push([nome, l.telefone + (l.telefone2 ? " ou " + l.telefone2 : ""), l.horario || ""]);
    }
    servicos.sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
    const tab = (ls) => `<table><tbody>${ls.map(([a, b, c]) => `<tr><td>${esc(a)}</td><td><b>${b.split(" ou ").map((t) => (/\d/.test(t) ? telLink(t) : esc(t))).join(" ou ")}</b></td><td>${esc(c)}</td></tr>`).join("")}</tbody></table>`;
    const d = agora().dia.split("-").reverse().join("/");
    main.innerHTML = `<div class="so-tela">${voltar("#buscar", "Início")}<div class="barra"><button class="btn forte" type="button" data-imprimir>${I("print")}Imprimir a folha</button></div></div>
      <article class="folha fones"><h1>Telefones da Saúde</h1><p class="rot">Secretaria Municipal de Saúde de São Mateus do Sul · ${d}</p>
        <p class="sos-linha"><b>Emergência (SAMU): <a href="tel:192">192</a></b> · Ouvidoria do SUS: <a href="tel:156">156</a></p>
        <h2>Postos de saúde</h2>${tab(D.UNIDADES.map((u) => [curtoPosto(u), u.telefone || "sem telefone", u.horario]))}
        <h2>Serviços e setores</h2>${tab(servicos)}</article>`;
  }

  // ---------- vista: PROFISSÕES ----------
  function cartaoPapel(p) {
    const onde = p.onde.map((id) => nosPorId[id]).filter(visivel);
    return `<details class="papel" data-area="${onde[0] ? onde[0].area : "ab"}"><summary><span class="q">${I(ICO_DO_PAPEL[p.id] || "user")}</span><span class="tx"><b>${esc(p.nome)}</b><small>${esc(p.resumo)}</small></span>${I("down", "seta")}</summary>
      <ul class="levar">${p.faz.map((f) => `<li>${I("check")}${esc(f)}</li>`).join("")}</ul>${p.obs ? `<p class="fonte">${esc(p.obs)}</p>` : ""}
      ${onde.length ? `<div class="acoes">${onde.map((n) => `<button class="chip" type="button" data-abrir="${n.id}">${esc(n.curto)}</button>`).join("")}</div>` : ""}
      <p class="fonte">${p.fonte === "pnab" ? "Base: Política Nacional de Atenção Básica (PNAB). O regimento de cada unidade detalha." : "Descrição geral do cargo. O regimento de cada serviço detalha."}</p></details>`;
  }
  function vistaPapeis() {
    main.innerHTML = `<h1 class="tit">Quem faz o quê</h1><p class="intro">O papel de cada profissional. Toque para ver o que ele faz.</p>${busca("fp", "Enfermeiro, agente de saúde, dentista…")}<div class="lista-papeis" id="lp"></div>`;
    const pintar = () => {
      const q = $("#fp").value.trim(), lista = q ? B.buscar(B.criarIndice(D, []), q, "equipe").papeis : D.PAPEIS;
      $("#lp").innerHTML = lista.length ? lista.map(cartaoPapel).join("") : `<p>Nenhuma profissão encontrada.</p>`;
    };
    $("#fp").addEventListener("input", pintar); pintar();
  }

  // ---------- vista: PESSOAS (equipe) ----------
  const gente = (nome, funcao, papel, area) => `<div class="pessoa" data-area="${area}"><span class="av">${esc(iniciais(nome))}</span><span class="tx"><b>${esc(nome)}</b><small>${esc(funcao)}</small>${papel ? `<small>${esc(papel)}</small>` : ""}</span></div>`;
  const lugarDe = (v) => (uniPorId[v.unidade] ? curtoPosto(uniPorId[v.unidade]) : nosPorId[v.setor] ? nosPorId[v.setor].curto : v.setorEscrito || "");
  function linhaPessoa(p, aberta) {
    const v0 = p.vinculos[0], area = areaDe(nosPorId[v0.setor]);
    return `<details class="pessoa-l" data-area="${area}" ${aberta ? "open" : ""}><summary><span class="av">${esc(iniciais(p.nome))}</span><span class="tx"><b>${esc(p.nome)}</b><small>${esc([v0.funcao, lugarDe(v0)].filter(Boolean).join(" · "))}</small></span>${I("down", "seta")}</summary>
      ${p.vinculos.map((v) => `<div class="vinc">${p.vinculos.length > 1 ? `<b>${esc([v.funcao, lugarDe(v)].filter(Boolean).join(" · "))}</b>` : ""}${v.papel ? `<p>${esc(v.papel)}</p>` : p.vinculos.length > 1 ? "" : "<p>Sem descrição na ficha.</p>"}<div class="acoes">${v.unidade ? `<a class="chip" href="#postos/${v.unidade}">Ver o posto</a>` : nosPorId[v.setor] ? `<button class="chip" type="button" data-abrir="${v.setor}">Ver o setor</button>` : ""}</div></div>`).join("")}</details>`;
  }
  // window.EU (só no Portal): {unidade, setor} de quem entrou, para o filtro "Meu posto" ou "Meu setor".
  const EU = window.EU || {};
  let filtroPessoas = null;
  function vistaPessoas() {
    const meu = uniPorId[EU.unidade] ? ["meu", "Meu posto"] : nosPorId[EU.setor] ? ["meu", "Meu setor"] : null;
    const filtros = [["todos", "Todos"], ...(meu ? [meu] : []), ["chefia", "Quem responde"], ...Object.entries(D.AREAS).filter(([k]) => k !== "gestao").map(([k, a]) => ["a:" + k, a.nome])];
    if (!filtroPessoas) filtroPessoas = meu ? "meu" : "chefia";
    let quantos = 30;
    main.innerHTML = `<h1 class="tit">Pessoas e profissões</h1>${erroCsv ? `<p class="cartao amarelo">Não consegui ler a lista de pessoas. Abra a página pelo endereço publicado ou por <code>node servir.js</code>.</p>` : ""}
      ${busca("fpes", "Nome, função ou setor")}
      <div class="filtros"><div class="chips">${filtros.map(([k, t]) => `<button type="button" class="chip" data-f="${k}">${esc(t)}</button>`).join("")}</div>
        <select id="fset" aria-label="Escolher um posto ou setor"><option value="">Escolher posto ou setor</option><optgroup label="Postos">${D.UNIDADES.map((u) => `<option value="u:${u.id}">${esc(curtoPosto(u))}</option>`).join("")}</optgroup><optgroup label="Setores">${D.NOS.filter((n) => n.tipo === "setor").map((n) => `<option value="${n.id}">${esc(n.curto)}</option>`).join("")}</optgroup></select></div>
      <div class="dupla iguais"><section><h2 id="qtd"></h2><div class="tabela" id="lpes"></div><button type="button" class="btn" id="mais" hidden>Mostrar mais</button><p class="fonte">${NO_GUIA ? "A lista vem da ficha de cada pessoa no Portal. Algo errado? Avise a coordenação da Atenção Primária." : "No ensaio local, as pessoas são inventadas."}</p></section>
      <section><h2>Quem faz o quê</h2><div class="lista-papeis uma">${D.PAPEIS.map(cartaoPapel).join("")}</div></section></div>`;
    const passa = (p, f) => f === "todos" ? true : f === "chefia" ? p.vinculos.some((v) => !v.equipe && !v.unidade)
      : f === "meu" ? p.vinculos.some((v) => (uniPorId[EU.unidade] ? v.unidade === EU.unidade : v.setor === EU.setor)) : p.vinculos.some((v) => nosPorId[v.setor] && nosPorId[v.setor].area === f.slice(2));
    const pintar = () => {
      const q = B.normalizar($("#fpes").value), s = $("#fset").value;
      main.querySelectorAll("[data-f]").forEach((b) => b.setAttribute("aria-pressed", String(!q && !s && b.dataset.f === filtroPessoas)));
      const lista = [...pessoas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).filter((p) => (q || s ? true : passa(p, filtroPessoas)) &&
        (!s || p.vinculos.some((v) => (s.startsWith("u:") ? v.unidade === s.slice(2) : v.setor === s))) &&
        (!q || B.normalizar([p.nome, ...p.vinculos.map((v) => [v.funcao, v.papel, nosPorId[v.setor] && nosPorId[v.setor].nome, uniPorId[v.unidade] && uniPorId[v.unidade].nome].join(" "))].join(" ")).includes(q)));
      $("#qtd").textContent = lista.length === 1 ? "1 pessoa" : `${lista.length} pessoas`;
      $("#lpes").innerHTML = lista.length ? lista.slice(0, quantos).map((p) => linhaPessoa(p)).join("") : `<p>Ninguém encontrado.</p>`;
      $("#mais").hidden = lista.length <= quantos;
    };
    $("#fpes").addEventListener("input", () => { quantos = 30; pintar(); });
    $("#fset").addEventListener("change", () => { quantos = 30; pintar(); });
    $("#mais").addEventListener("click", () => { quantos += 60; pintar(); });
    main.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { filtroPessoas = b.dataset.f; $("#fset").value = ""; $("#fpes").value = ""; quantos = 30; pintar(); }));
    pintar();
  }

  // ---------- vista: CANAIS e SOU NOVO AQUI (equipe) ----------
  const cartaoCanal = (id) => { const c = D.CANAIS[id]; return c ? `<div class="cartao"><b class="nome">${esc(c.nome)}</b><p>${esc(c.para)}</p><div class="acoes">${botaoCanal(id)}</div></div>` : ""; };
  const IDS_CANAIS = ["rhSaude", "emailRH", "oxy", "sigss", "emailSMS", "ouvidoria", "suaVoz", "central", "protocolos"];
  function vistaCanais() {
    main.innerHTML = `${voltar("#buscar", "Início")}<h1 class="tit">Canais de comunicação</h1><p class="intro">Cada tipo de demanda tem o seu caminho. Mandar pelo canal certo é o que faz a demanda chegar.</p>
      <div class="cartoes">${IDS_CANAIS.map(cartaoCanal).join("")}</div>
      ${(D.LEMBRETES || []).length ? `<h2>Lembretes da coordenação</h2><div class="cartoes">${D.LEMBRETES.map((l) => `<div class="cartao"><b class="nome">${esc(l.titulo)}</b><p>${esc(l.texto)}</p>${l.link ? `<div class="acoes"><a class="btn" href="${esc(l.link)}" target="_blank" rel="noopener">${esc(l.rotuloLink || "Abrir")} ↗</a></div>` : ""}</div>`).join("")}</div>` : ""}`;
  }
  function vistaNovo() {
    const u = uniPorId[EU.unidade], n = nosPorId[EU.setor];
    const chefes = !u && n ? responsaveis(n.id) : [];
    const passo = (i, t, c) => `<section class="cartao etapa"><span class="num">${i}</span><div><b class="nome">${t}</b>${c}</div></section>`;
    main.innerHTML = `${voltar("#buscar", "Início")}<h1 class="tit">Sou novo aqui</h1><p class="intro">Cinco paradas para conhecer a Secretaria.</p><div class="etapas">
      ${passo(1, "Conheça o seu lugar", u ? `<p>Você está na ${esc(curtoPosto(u))}.</p><div class="linhas">${linhaPosto(u)}</div>` : n ? `<p>Você está em: ${esc(n.curto)}.${chefes.length ? ` Quem responde: ${esc([...new Set(chefes.map((x) => x.p.nome))].join(", "))}.` : ""}</p><div class="linhas">${linha({ ico: icoNo(n), area: n.area, titulo: n.curto, sub: "O que o setor faz e quem está nele", abrir: n.id })}</div>` : `<p>Ache o seu posto ou o seu setor.</p><div class="linhas">${linha({ ico: "home", area: "ab", titulo: "Postos de saúde", href: "#postos" })}${linha({ ico: "org", titulo: "Setores, no organograma", href: "#org" })}</div>`)}
      ${passo(2, "Saiba por onde se pede", `<p>Férias, material, conserto e notificação têm caminhos diferentes.</p><div class="linhas">${linha({ ico: "send", titulo: "Canais de comunicação", sub: "O que vai por cada um", href: "#canais" })}${linha({ ico: "file", area: "ab", titulo: "Assuntos do trabalho", sub: "Escolha e veja a resposta", href: "#passo/trabalho" })}</div>`)}
      ${passo(3, "Anote os prazos do mês", `<ul class="dias">${(D.PRAZOS || []).map((p) => `<li><b>Até o dia ${p.dia}:</b> ${esc(p.titulo.toLowerCase())}. ${esc(p.sub)}.</li>`).join("")}${(D.REUNIOES || []).map((x) => `<li><b>${esc(x.titulo)}:</b> ${esc(x.quando.charAt(0).toLowerCase() + x.quando.slice(1))}</li>`).join("")}</ul>`)}
      ${passo(4, "Veja quem faz o quê", `<div class="linhas">${linha({ ico: "users", area: "ab", titulo: "Pessoas e profissões", href: "#pessoas" })}${linha({ ico: "org", titulo: "O organograma inteiro", href: "#org" })}</div>`)}
      ${passo(5, "Teste o que aprendeu", `<div class="linhas">${linha({ ico: "quiz", area: "incl", titulo: "Quiz: por onde se pede?", sub: `${D.QUIZ.length} perguntas rápidas`, href: "#quiz" })}</div>`)}</div>`;
  }

  const VISTAS = { buscar: vistaBuscar, resposta: vistaResposta, passo: vistaPasso, quiz: vistaQuiz, org: vistaOrg, setor: vistaSetor, postos: vistaPostos, cartaz: vistaCartaz, telefones: vistaTelefones, papeis: vistaPapeis, pessoas: vistaPessoas, canais: vistaCanais, novo: vistaNovo };

  // Qualquer [data-abrir] abre a página do serviço; [data-imprimir] imprime a tela (o @media print cuida do resto).
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-imprimir]")) { window.print(); return; }
    const b = e.target.closest("[data-abrir]");
    if (b) { e.preventDefault(); location.hash = "#setor/" + b.dataset.abrir; }
  });

  // ---------- atalho na tela do celular (só no site do cidadão; o Portal é outro aplicativo) ----------
  function convidarAtalho() {
    const el = $("#atalho");
    if (!el || NO_GUIA || matchMedia("(display-mode: standalone)").matches || navigator.standalone) return;
    try { if (localStorage.getItem("org-atalho") === "nao") return; } catch (e) {}
    const ios = /iPhone|iPad/.test(navigator.userAgent);
    let pedido = null;
    const montar = () => {
      el.hidden = false;
      el.innerHTML = `${I("phone")}<div><b>Ponha na tela do seu celular</b><p>${pedido ? "Abre direto, como um aplicativo." : ios ? "No Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”." : "No Chrome, toque nos três pontinhos e depois em “Adicionar à tela inicial”."}</p></div><div class="acoes">${pedido ? `<button class="btn forte" type="button" data-por>Adicionar</button>` : ""}<button class="btn" type="button" data-nao>Agora não</button></div>`;
    };
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); pedido = e; montar(); });
    if (matchMedia("(pointer:coarse)").matches) montar();
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-nao]")) { el.hidden = true; try { localStorage.setItem("org-atalho", "nao"); } catch (x) {} }
      if (e.target.closest("[data-por]") && pedido) { pedido.prompt(); el.hidden = true; }
    });
  }

  // ---------- início ----------
  mostrarAvisos();
  convidarAtalho();
  rotear();
  buscarAvisos();
  carregarPessoas().then(() => {
    // Redesenha só o que depende de pessoas, sem apagar a busca em andamento nem recarregar o mapa.
    const nome = rotaAtual().nome;
    if (nome === "buscar" && $("#q")) { if ($("#q").value.trim()) mostrarResultado($("#q").value); }
    else if (["org", "setor", "pessoas", "novo", "resposta"].includes(nome) || (nome === "postos" && modo === "equipe")) { const y = scrollY; rotear(); scrollTo(0, y); }
  });
})();
