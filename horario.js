// ============================================================
//  O relógio da página (PURO, testável no Node): "Aberto agora", onde o médico atende hoje e os próximos prazos.
//  Tudo no horário de Brasília, seja qual for o fuso do aparelho.
//  Regra de segurança: na dúvida, null (a página mostra só o horário). Ela nunca chuta que um serviço está aberto.
// ============================================================
(function (raiz) {
  "use strict";
  const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const dois = (n) => String(n).padStart(2, "0");

  // {dia: "2027-01-04", min: minutos desde a meia-noite, sem: 0..6}, em Brasília
  function agoraEmBrasilia(data) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(data || new Date()).map((x) => [x.type, x.value]));
    const dia = `${p.year}-${p.month}-${p.day}`;
    return { dia, min: +p.hour * 60 + +p.minute, sem: semanaDe(dia) };
  }
  const semanaDe = (dia) => new Date(dia + "T12:00:00Z").getUTCDay();
  function somar(dia, n) { const d = new Date(dia + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  const hora = (m) => `${Math.floor(m / 60)}h${m % 60 ? dois(m % 60) : ""}`;

  // "08h às 12h e 13h às 17h, segunda a sexta" -> [[480,720],[780,1020]]; "24 horas" -> "sempre"
  function faixas(texto) {
    if (!texto) return null;
    if (/^24 horas/.test(texto)) return "sempre";
    const r = [];
    for (const m of texto.matchAll(/(\d{1,2})h(\d{2})? às (\d{1,2})h(\d{2})?/g)) r.push([+m[1] * 60 + +(m[2] || 0), +m[3] * 60 + +(m[4] || 0)]);
    return r.length ? r : null;
  }
  // fechados: [{de, ate, titulo}] (dias de um aviso que fecha os serviços)
  function motivoFechado(dia, feriados, fechados) {
    const s = semanaDe(dia);
    if (s === 0 || s === 6) return "fim de semana";
    if (feriados[dia]) return feriados[dia];
    const f = (fechados || []).find((x) => x.de <= dia && dia <= x.ate);
    return f ? f.titulo : null;
  }
  // {aberto, texto} ou null (sem horário, ou ano sem a lista de feriados)
  function situacao(horario, agora, feriados, fechados) {
    const fx = faixas(horario);
    if (!fx) return null;
    if (fx === "sempre") return { aberto: true, texto: "Aberto 24 horas" };
    const temAno = (d) => Object.keys(feriados).some((k) => k.startsWith(d.slice(0, 4)) && k.slice(5) === "12-25");
    if (!temAno(agora.dia)) return null;
    const hoje = !motivoFechado(agora.dia, feriados, fechados);
    if (hoje) {
      for (const [a, b] of fx) if (agora.min >= a && agora.min < b) return { aberto: true, texto: `Aberto agora, até ${hora(b)}` };
      const prox = fx.find(([a]) => a > agora.min);
      if (prox) return { aberto: false, texto: `Fechado agora, abre às ${hora(prox[0])}` };
    }
    for (let i = 1; i < 15; i++) {
      const d = somar(agora.dia, i);
      if (!temAno(d)) break;
      if (motivoFechado(d, feriados, fechados)) continue;
      const quando = i === 1 ? "amanhã" : i < 7 ? DIAS[semanaDe(d)] : `dia ${d.slice(8)}/${d.slice(5, 7)}`;
      return { aberto: false, texto: `Fechado agora, abre ${quando} às ${hora(fx[0][0])}` };
    }
    return { aberto: false, texto: "Fechado agora" };
  }

  // Onde o médico atende hoje, pelo cronograma de cada unidade (sede e pontos). [] = o cronograma não diz.
  // "a cada 15 dias" fica de fora: a página não sabe qual é a semana.
  function medicoHoje(u, agora, feriados, fechados) {
    if (motivoFechado(agora.dia, feriados, fechados)) return [];
    const nome = DIAS[agora.sem], r = [];
    const ver = (dias, onde) => {
      if (!dias || /15 dias/.test(dias)) return;
      for (const parte of dias.split(/,| e /)) if (parte.trim().startsWith(nome)) r.push({ onde, manha: /de manhã/.test(parte) });
    };
    ver(u.sede, "na sede");
    for (const p of u.pontos || []) ver(p.dias, `em ${p.nome}`);
    return r;
  }

  // Os próximos prazos e reuniões, em ordem: [{dia, faltam, item}]
  function proximos(prazos, reunioes, agora) {
    const [ano, mes] = agora.dia.split("-").map(Number);
    const iso = (a, m, d) => new Date(Date.UTC(a, m, d, 12)).toISOString().slice(0, 10); // m de 0 a 11, pode passar
    const faltam = (d) => Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(agora.dia + "T12:00:00Z")) / 86400000);
    const r = [];
    for (const p of prazos || []) for (let k = 0; k < 2; k++) { const d = iso(ano, mes - 1 + k, p.dia); if (d >= agora.dia) { r.push({ dia: d, faltam: faltam(d), prazo: p }); break; } }
    for (const x of reunioes || []) for (let k = 0; k < 3; k++) {
      let d;
      if (x.semana > 0) { const p = iso(ano, mes - 1 + k, 1); d = somar(p, ((x.dia - semanaDe(p) + 7) % 7) + 7 * (x.semana - 1)); }
      else { const u = iso(ano, mes + k, 0); d = somar(u, -((semanaDe(u) - x.dia + 7) % 7)); }
      if (d >= agora.dia) { r.push({ dia: d, faltam: faltam(d), reuniao: x }); break; }
    }
    return r.sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0));
  }

  const API = { DIAS, agoraEmBrasilia, semanaDe, somar, faixas, situacao, medicoHoje, proximos, motivoFechado };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else raiz.HORARIO = API;
})(typeof window !== "undefined" ? window : globalThis);
