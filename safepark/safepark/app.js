import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
/* ===== js/data.js ===== */
// Camada de dados do Safepark (RF08).
// A interface só lê daqui. Na Etapa 2, basta trocar a fonte (origem: "camera")
// e os números chegam pela mesma estrutura, sem refazer a tela.

const FONTE = {
  origem: 'simulado',
  descricao: 'Dados simulados para a v0.1. Não representam o inventário real de vagas do Recife.',
  atualizadoEm: '16/11/2026',
};

const REGIOES = [
  { id: 'recife-antigo', nome: 'Recife Antigo', apelido: 'CESAR School', total: 200, ocupadas: 120, origem: 'simulado' },
  { id: 'santo-antonio', nome: 'Santo Antônio', apelido: 'Pátio do Livramento', total: 120, ocupadas: 60, origem: 'simulado' },
  { id: 'sao-jose', nome: 'São José', apelido: 'Mercado de São José', total: 100, ocupadas: 85, origem: 'simulado' },
  { id: 'boa-vista', nome: 'Boa Vista', apelido: 'Rua da Aurora', total: 180, ocupadas: 72, origem: 'simulado' },
];

const REGRAS = {
  pontosPorAviso: 10,     // RN07
  pontosPorDiaGratis: 100, // RN07
  perdaPorDenuncia: 30,   // RN09 (10 do aviso + 20 de penalidade)
  limiteModerada: 60,     // RN04
  limiteCheia: 85,        // RN04
};

/* ===== js/logic.js ===== */
// Regras de negócio do Safepark v0.1 (RN01 a RN09). Funções puras sobre um estado.

// RN02 e RN03: ocupação arredondada ao inteiro mais próximo
const pct = (ocupadas, total) => (total ? Math.round((ocupadas / total) * 100) : 0);

// RN04: Livre < 60; Moderada 60–84; Cheia >= 85
function classe(p) {
  if (p >= REGRAS.limiteCheia) return 'Cheia';
  if (p >= REGRAS.limiteModerada) return 'Moderada';
  return 'Livre';
}

function criarEstado(regioes = REGIOES) {
  return {
    fonte: FONTE,
    regioes: regioes.map((r) => ({ ...r })),
    motoristas: {
      A: { id: 'A', nome: 'Motorista A', pontos: 0 },
      B: { id: 'B', nome: 'Motorista B', pontos: 0 },
    },
    avisos: [],
    seq: 0,
  };
}

const regiao = (e, id) => e.regioes.find((r) => r.id === id);

function resumo(r) {
  const p = pct(r.ocupadas, r.total);
  return { ...r, pct: p, classe: classe(p) };
}

// RN03
function zonaAzul(e) {
  const total = e.regioes.reduce((s, r) => s + r.total, 0);
  const ocupadas = e.regioes.reduce((s, r) => s + r.ocupadas, 0);
  const p = pct(ocupadas, total);
  return { total, ocupadas, pct: p, classe: classe(p) };
}

// RN05: menor ocupação primeiro; empate em ordem alfabética
function maisLivres(e) {
  return e.regioes
    .map(resumo)
    .sort((a, b) => a.pct - b.pct || a.nome.localeCompare(b.nome, 'pt-BR'));
}

const diasGratis = (pontos) => Math.floor(pontos / REGRAS.pontosPorDiaGratis);

// RN06 e RN07
function avisarSaida(e, motoristaId, regiaoId) {
  const r = regiao(e, regiaoId);
  if (!r) return { ok: false, msg: 'Micro-região não encontrada.' };
  if (r.ocupadas <= 0) {
    return { ok: false, msg: `Não há vaga ocupada em ${r.nome}. A ocupação e os pontos não mudaram.` };
  }
  r.ocupadas -= 1;
  const m = e.motoristas[motoristaId];
  m.pontos += REGRAS.pontosPorAviso;
  const aviso = { id: ++e.seq, autor: motoristaId, regiao: regiaoId, status: 'válido', denunciadoPor: null, em: Date.now() };
  e.avisos.unshift(aviso);
  return { ok: true, aviso, msg: `Saída registrada em ${r.nome}. ${m.nome} ganhou ${REGRAS.pontosPorAviso} pontos.` };
}

// RN08 e RN09
function denunciar(e, denuncianteId, avisoId) {
  const a = e.avisos.find((x) => x.id === avisoId);
  if (!a) return { ok: false, msg: 'Aviso não encontrado.' };
  if (a.autor === denuncianteId) return { ok: false, msg: 'Não é possível denunciar o próprio aviso.' };
  if (a.status === 'contestado') return { ok: false, msg: 'Este aviso já foi denunciado.' };
  const r = regiao(e, a.regiao);
  a.status = 'contestado';
  a.denunciadoPor = denuncianteId;
  r.ocupadas = Math.min(r.total, r.ocupadas + 1);
  const autor = e.motoristas[a.autor];
  const antes = autor.pontos;
  autor.pontos = Math.max(0, autor.pontos - REGRAS.perdaPorDenuncia);
  return { ok: true, msg: `Denúncia aceita. O aviso em ${r.nome} ficou contestado, a vaga voltou a contar como ocupada e ${autor.nome} perdeu ${antes - autor.pontos} pontos.` };
}

const fmtVagas = (o, t) => `${o} de ${t}`; // RNF02

/* ===== js/criterios.js ===== */
// Critérios de aceitação CA01 a CA10, executados contra as mesmas regras do app.

const R = (e, id) => resumo(regiao(e, id));

const CRITERIOS = [
  {
    id: 'CA01', ref: 'RF01 · RN01 · RNF06',
    dado: 'O aplicativo aberto com os dados de referência.',
    quando: 'O motorista consulta o mapa.',
    entao: 'Mostra as quatro micro-regiões com vagas totais e ocupadas e o aviso de dados simulados.',
    run() {
      const e = criarEstado();
      const ok = e.regioes.length === 4 && e.regioes.every((r) => r.total > 0 && r.ocupadas >= 0) && FONTE.origem === 'simulado';
      return { ok, obtido: `${e.regioes.length} micro-regiões · fonte "${FONTE.origem}"` };
    },
  },
  {
    id: 'CA02', ref: 'RF02 · RF03 · RN02–RN04',
    dado: 'O mapa carregado.',
    quando: 'O motorista escolhe Recife Antigo como destino.',
    entao: 'Mostra 60% (120 de 200), classificação Moderada e Zona Azul em 56% (337 de 600).',
    run() {
      const e = criarEstado(); const r = R(e, 'recife-antigo'); const z = zonaAzul(e);
      const ok = r.pct === 60 && r.ocupadas === 120 && r.total === 200 && r.classe === 'Moderada' && z.pct === 56 && z.ocupadas === 337 && z.total === 600;
      return { ok, obtido: `${r.pct}% (${r.ocupadas} de ${r.total}), ${r.classe} · Zona Azul ${z.pct}% (${z.ocupadas} de ${z.total})` };
    },
  },
  {
    id: 'CA03', ref: 'RF03 · RF04 · RN02–RN05',
    dado: 'O mapa carregado.',
    quando: 'O motorista escolhe São José como destino.',
    entao: 'Mostra 85% (85 de 100) e classificação Cheia, e indica Boa Vista (40%) como a mais livre.',
    run() {
      const e = criarEstado(); const r = R(e, 'sao-jose'); const top = maisLivres(e)[0];
      const ok = r.pct === 85 && r.classe === 'Cheia' && top.nome === 'Boa Vista' && top.pct === 40;
      return { ok, obtido: `${r.pct}% (${r.ocupadas} de ${r.total}), ${r.classe} · mais livre: ${top.nome} (${top.pct}%)` };
    },
  },
  {
    id: 'CA04', ref: 'RF04 · RN05',
    dado: 'O mapa carregado.',
    quando: 'O motorista abre a lista de micro-regiões mais livres.',
    entao: 'Mostra a ordem Boa Vista (40%), Santo Antônio (50%), Recife Antigo (60%) e São José (85%).',
    run() {
      const lista = maisLivres(criarEstado());
      const txt = lista.map((r) => `${r.nome} (${r.pct}%)`).join(', ');
      return { ok: txt === 'Boa Vista (40%), Santo Antônio (50%), Recife Antigo (60%), São José (85%)', obtido: txt };
    },
  },
  {
    id: 'CA05', ref: 'RF05 · RF06 · RN06 · RN07',
    dado: 'O Motorista A com 0 pontos.',
    quando: 'O Motorista A avisa a saída de uma vaga em Santo Antônio.',
    entao: 'Santo Antônio passa a 59 de 120 (49%, Livre) e o Motorista A fica com 10 pontos.',
    run() {
      const e = criarEstado(); avisarSaida(e, 'A', 'santo-antonio'); const r = R(e, 'santo-antonio'); const p = e.motoristas.A.pontos;
      return { ok: r.ocupadas === 59 && r.pct === 49 && r.classe === 'Livre' && p === 10, obtido: `${r.ocupadas} de ${r.total} (${r.pct}%, ${r.classe}) · ${p} pontos` };
    },
  },
  {
    id: 'CA06', ref: 'RF05 · RF06 · RN07',
    dado: 'O Motorista A com 90 pontos.',
    quando: 'O Motorista A avisa uma saída válida.',
    entao: 'O saldo chega a 100 pontos e o aplicativo mostra 1 dia grátis.',
    run() {
      const e = criarEstado(); e.motoristas.A.pontos = 90; avisarSaida(e, 'A', 'boa-vista');
      const p = e.motoristas.A.pontos; const d = diasGratis(p);
      return { ok: p === 100 && d === 1, obtido: `${p} pontos · ${d} dia grátis` };
    },
  },
  {
    id: 'CA07', ref: 'RF05 · RN06',
    dado: 'Uma micro-região sem vaga ocupada registrada.',
    quando: 'O motorista tenta avisar uma saída nela.',
    entao: 'Informa que não há vaga ocupada nessa micro-região. A ocupação segue em 0% e os pontos não mudam.',
    run() {
      const e = criarEstado(); regiao(e, 'santo-antonio').ocupadas = 0;
      const res = avisarSaida(e, 'A', 'santo-antonio'); const r = R(e, 'santo-antonio');
      return { ok: !res.ok && r.pct === 0 && e.motoristas.A.pontos === 0, obtido: `"${res.msg.split('.')[0]}." · ${r.pct}% · ${e.motoristas.A.pontos} pontos` };
    },
  },
  {
    id: 'CA08', ref: 'RF07 · RN06 · RN09',
    dado: 'Um aviso do Motorista A em Santo Antônio (59 de 120) e o Motorista A com 50 pontos.',
    quando: 'O Motorista B denuncia que a vaga está ocupada.',
    entao: 'O aviso fica contestado, Santo Antônio volta a 60 de 120 (50%) e o Motorista A fica com 20 pontos.',
    run() {
      const e = criarEstado(); const { aviso } = avisarSaida(e, 'A', 'santo-antonio'); e.motoristas.A.pontos = 50;
      denunciar(e, 'B', aviso.id); const r = R(e, 'santo-antonio');
      return { ok: aviso.status === 'contestado' && r.ocupadas === 60 && r.pct === 50 && e.motoristas.A.pontos === 20, obtido: `aviso ${aviso.status} · ${r.ocupadas} de ${r.total} (${r.pct}%) · ${e.motoristas.A.pontos} pontos` };
    },
  },
  {
    id: 'CA09', ref: 'RF07 · RN08',
    dado: 'Um aviso de saída do Motorista A.',
    quando: 'O Motorista A tenta denunciar o próprio aviso.',
    entao: 'Informa que não é possível denunciar o próprio aviso. Ocupação e pontos não mudam.',
    run() {
      const e = criarEstado(); const { aviso } = avisarSaida(e, 'A', 'boa-vista');
      const antes = [regiao(e, 'boa-vista').ocupadas, e.motoristas.A.pontos];
      const res = denunciar(e, 'A', aviso.id);
      const depois = [regiao(e, 'boa-vista').ocupadas, e.motoristas.A.pontos];
      return { ok: !res.ok && antes[0] === depois[0] && antes[1] === depois[1], obtido: `"${res.msg}" · ${depois[0]} ocupadas · ${depois[1]} pontos` };
    },
  },
  {
    id: 'CA10', ref: 'RF07 · RN09',
    dado: 'O Motorista A com 25 pontos e um aviso seu denunciado.',
    quando: 'A denúncia é aceita.',
    entao: 'O Motorista A fica com 0 pontos, sem saldo negativo.',
    run() {
      const e = criarEstado(); const { aviso } = avisarSaida(e, 'A', 'recife-antigo'); e.motoristas.A.pontos = 25;
      denunciar(e, 'B', aviso.id);
      return { ok: e.motoristas.A.pontos === 0, obtido: `${e.motoristas.A.pontos} pontos` };
    },
  },
];


/* ===== js/scene.js ===== */
// Cenas 3D do Safepark: maquete do Centro do Recife, câmera da Etapa 2 e moeda de pontos.

const REDUZIR_3D = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const COR_CLASSE = { Livre: 0x34d399, Moderada: 0xf5b83d, Cheia: 0xf2545b };

// Maquete esquemática (não geográfica): ilhas e rio inspirados no Centro do Recife
const SX = 0.26, SZ = 0.46;
const LAYOUT = {
  'boa-vista': { x: -6.3, z: -1.6, cols: 18, rows: 10 },
  'santo-antonio': { x: 0.2, z: -1.0, cols: 15, rows: 8 },
  'sao-jose': { x: 0.2, z: 4.6, cols: 10, rows: 10 },
  'recife-antigo': { x: 6.9, z: -1.4, cols: 20, rows: 10 },
};
const PALETA_CARROS = [0xe8ecf5, 0xb7c0d3, 0x2b3448, 0x4c8dff, 0xc9473d, 0x8a94a8, 0xdfe5ee, 0x1d2333, 0x6f7b93, 0xd9a441];

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function hash(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

function baseRenderer(canvas, alpha = true) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  return r;
}

// Liga/desliga o loop quando sai da tela ou a aba fica oculta
function loop(canvas, tick, renderer, camera, onResize) {
  let visivel = false, raf = 0, last = performance.now();
  const frame = (t) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((t - last) / 1000, 0.05); last = t;
    tick(dt, t / 1000);
  };
  const start = () => { if (!raf && visivel && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  new IntersectionObserver(([en]) => { visivel = en.isIntersecting; visivel ? start() : stop(); }, { rootMargin: '100px' }).observe(canvas);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  const ro = new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    onResize?.(w, h);
    if (!raf) tick(0, performance.now() / 1000);
  });
  ro.observe(canvas);
}

/* ------------------------------------------------------------------ */
/* Maquete do Centro                                                    */
/* ------------------------------------------------------------------ */
function createCity(canvas, { regioes, labels, interativo = false, onPick, orbita = true } = {}) {
  const renderer = baseRenderer(canvas);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x070b16, 26, 52);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 120);
  const alvo = new THREE.Vector3(0.4, 0, 1.0);
  const alvoDesejado = alvo.clone();
  camera.position.set(4, 15, 21);

  // Luz
  scene.add(new THREE.HemisphereLight(0x9db8ff, 0x0b1020, 0.55));
  const sol = new THREE.DirectionalLight(0xfff1dc, 2.2);
  sol.position.set(-9, 16, 8);
  sol.castShadow = true;
  sol.shadow.mapSize.set(2048, 2048);
  Object.assign(sol.shadow.camera, { left: -14, right: 14, top: 12, bottom: -12, near: 1, far: 50 });
  sol.shadow.bias = -0.0004; sol.shadow.radius = 4;
  scene.add(sol);
  const contra = new THREE.DirectionalLight(0x4c8dff, 0.9);
  contra.position.set(10, 6, -12);
  scene.add(contra);

  // Água (rios Capibaribe e Beberibe, estilizados)
  const agua = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 120),
    new THREE.MeshStandardMaterial({ color: 0x0a1a35, roughness: 0.18, metalness: 0.35 })
  );
  agua.rotation.x = -Math.PI / 2; agua.position.y = -0.42; agua.receiveShadow = true;
  scene.add(agua);

  const matAsfalto = new THREE.MeshStandardMaterial({ color: 0x1a2131, roughness: 0.92 });
  const matBorda = new THREE.MeshStandardMaterial({ color: 0x2a3348, roughness: 0.8 });
  const matPredio = new THREE.MeshStandardMaterial({ color: 0xc8d1e2, roughness: 0.65, metalness: 0.05 });
  const matPredio2 = new THREE.MeshStandardMaterial({ color: 0x8592ab, roughness: 0.7 });
  const matVaga = new THREE.MeshStandardMaterial({ color: 0x323c54, roughness: 0.85 });
  const matPonte = new THREE.MeshStandardMaterial({ color: 0x5b6680, roughness: 0.7 });

  const plataformas = [];
  const info = {}; // por região: centro, offset de índices, pino, anel
  let offset = 0;
  const total = regioes.reduce((s, r) => s + r.total, 0);

  // Vagas e carros (instanciados: um carro por vaga ocupada)
  const geoVaga = new THREE.PlaneGeometry(SX * 0.84, SZ * 0.86); geoVaga.rotateX(-Math.PI / 2);
  const vagas = new THREE.InstancedMesh(geoVaga, matVaga, total);
  vagas.receiveShadow = true;
  const geoCorpo = new RoundedBoxGeometry(0.17, 0.075, 0.34, 2, 0.03);
  const geoCabine = new RoundedBoxGeometry(0.145, 0.065, 0.17, 2, 0.025);
  const corpos = new THREE.InstancedMesh(geoCorpo, new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.55 }), total);
  const cabines = new THREE.InstancedMesh(geoCabine, new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: 0.08, metalness: 0.9 }), total);
  corpos.castShadow = cabines.castShadow = true;
  scene.add(vagas, corpos, cabines);

  const slots = []; // {x,z,rot,s,alvo,regiao}
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const cor = new THREE.Color();

  for (const r of regioes) {
    const L = LAYOUT[r.id];
    const rand = rng(hash(r.id));
    const gw = L.cols * SX, gd = L.rows * SZ;
    const pw = gw + 0.9, pd = gd + 2.1;
    const pz = L.z - 0.6; // faixa de prédios ao fundo

    const base = new THREE.Mesh(new RoundedBoxGeometry(pw, 0.6, pd, 4, 0.16), matAsfalto);
    base.position.set(L.x, -0.3, pz);
    base.receiveShadow = true; base.castShadow = true;
    base.userData.id = r.id;
    scene.add(base); plataformas.push(base);

    const borda = new THREE.Mesh(new RoundedBoxGeometry(pw + 0.12, 0.2, pd + 0.12, 3, 0.08), matBorda);
    borda.position.set(L.x, -0.5, pz);
    scene.add(borda);

    // Prédios ao fundo da quadra
    const fundoZ = L.z - gd / 2 - 0.75;
    let x = L.x - pw / 2 + 0.3;
    while (x < L.x + pw / 2 - 0.3) {
      const w = 0.35 + rand() * 0.55, h = 0.35 + rand() * (r.id === 'boa-vista' ? 2.2 : 1.2), d = 0.5 + rand() * 0.35;
      if (x + w > L.x + pw / 2 - 0.2) break;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rand() > 0.3 ? matPredio : matPredio2);
      b.position.set(x + w / 2, h / 2, fundoZ + (rand() - 0.5) * 0.2);
      b.castShadow = b.receiveShadow = true;
      scene.add(b);
      x += w + 0.06 + rand() * 0.1;
    }

    // Ordem determinística de ocupação das vagas
    const ordem = [...Array(r.total).keys()];
    for (let i = ordem.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ordem[i], ordem[j]] = [ordem[j], ordem[i]]; }

    for (let i = 0; i < r.total; i++) {
      const col = i % L.cols, row = Math.floor(i / L.cols);
      const sx = L.x + (col - (L.cols - 1) / 2) * SX;
      const sz = L.z + (row - (L.rows - 1) / 2) * SZ + 0.25;
      const idx = offset + i;
      m4.makeTranslation(sx, 0.006, sz);
      vagas.setMatrixAt(idx, m4);
      cor.setHex(PALETA_CARROS[Math.floor(rand() * PALETA_CARROS.length)]);
      corpos.setColorAt(idx, cor);
      slots[idx] = { x: sx, z: sz, rot: rand() > 0.5 ? 0 : Math.PI, s: 0, alvo: 0 };
    }

    // Pino de ocupação (altura e cor seguem a classificação)
    const pinoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x34d399, emissiveIntensity: 1.4, roughness: 0.3 });
    const pino = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 16), pinoMat);
    const topo = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), pinoMat);
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.4, 48), new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
    scene.add(pino, topo, halo);

    // Anel de destino selecionado
    const anel = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(gw, gd) * 0.62, Math.max(gw, gd) * 0.62 + 0.09, 96),
      new THREE.MeshBasicMaterial({ color: 0x4c8dff, transparent: true, opacity: 0, side: THREE.DoubleSide })
    );
    anel.rotation.x = -Math.PI / 2; anel.position.set(L.x, 0.03, L.z + 0.25);
    scene.add(anel);

    info[r.id] = { L, offset, ordem, pino, topo, halo, anel, pinoMat, alturaAtual: 1, alturaAlvo: 1, centro: new THREE.Vector3(L.x, 0, L.z) };
    offset += r.total;
  }
  vagas.instanceMatrix.needsUpdate = true;
  corpos.instanceColor.needsUpdate = true;

  // Pontes
  const ponte = (x1, x2, z) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x2 - x1), 0.12, 0.5), matPonte);
    p.position.set((x1 + x2) / 2, -0.12, z); p.castShadow = p.receiveShadow = true; scene.add(p);
  };
  ponte(-3.6, -1.6, -0.2); ponte(-3.6, -1.6, -2.4); ponte(2.0, 3.9, -0.6); ponte(2.0, 3.9, -2.6);

  // Labels HTML acompanham os pinos
  const tmp = new THREE.Vector3();
  function posicionarLabels() {
    if (!labels) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const [id, el] of Object.entries(labels)) {
      const I = info[id]; if (!I) continue;
      tmp.copy(I.topo.position); tmp.y += 0.45; tmp.project(camera);
      el.style.transform = `translate(-50%,-100%) translate(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px)`;
      el.style.opacity = tmp.z < 1 ? '' : '0';
    }
  }

  // Controles
  let controls = null;
  if (interativo) {
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.08;
    controls.minDistance = 9; controls.maxDistance = 34;
    controls.minPolarAngle = 0.35; controls.maxPolarAngle = 1.2;
    controls.enablePan = false;
    controls.target.copy(alvo);
    let down = null;
    canvas.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    canvas.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const rect = canvas.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -((e.clientY - rect.top) / rect.height) * 2 + 1 }, camera);
      const hit = ray.intersectObjects(plataformas)[0];
      if (hit) onPick?.(hit.object.userData.id);
    });
  }

  let selecionado = null, primeira = true;
  function setData(regs, destino) {
    selecionado = destino;
    for (const r of regs) {
      const I = info[r.id]; if (!I) continue;
      const ocupadosSet = new Set(I.ordem.slice(0, r.ocupadas));
      for (let i = 0; i < r.total; i++) {
        const s = slots[I.offset + i];
        s.alvo = ocupadosSet.has(i) ? 1 : 0;
        if (primeira || REDUZIR_3D) s.s = s.alvo;
      }
      const p = r.total ? Math.round((r.ocupadas / r.total) * 100) : 0;
      const k = p >= 85 ? 'Cheia' : p >= 60 ? 'Moderada' : 'Livre';
      I.pinoMat.emissive.setHex(COR_CLASSE[k]);
      I.halo.material.color.setHex(COR_CLASSE[k]);
      I.alturaAlvo = 0.6 + (p / 100) * 2.6;
      if (primeira || REDUZIR_3D) I.alturaAtual = I.alturaAlvo;
    }
    if (interativo && destino && info[destino]) alvoDesejado.copy(info[destino].centro).lerp(new THREE.Vector3(0.4, 0, 1), 0.45);
    primeira = false;
    atualizarCarros(true);
  }

  function atualizarCarros(forcar) {
    let mudou = forcar;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (Math.abs(s.s - s.alvo) > 0.001) { s.s += (s.alvo - s.s) * 0.12; if (Math.abs(s.s - s.alvo) < 0.01) s.s = s.alvo; mudou = true; }
      else if (!forcar) continue;
      const e = s.s;
      const y = 0.05 + (1 - e) * 0.9;
      q.setFromAxisAngle(v.set(0, 1, 0), s.rot);
      sc.setScalar(e < 0.02 ? 0 : 0.6 + e * 0.4);
      m4.compose(v.set(s.x, y, s.z), q, sc); corpos.setMatrixAt(i, m4);
      m4.compose(v.set(s.x + Math.sin(s.rot) * -0.02, y + 0.065 * sc.x, s.z + Math.cos(s.rot) * -0.02), q, sc); cabines.setMatrixAt(i, m4);
    }
    if (mudou) { corpos.instanceMatrix.needsUpdate = true; cabines.instanceMatrix.needsUpdate = true; }
  }

  let az = -0.35;
  function tick(dt, t) {
    atualizarCarros(false);
    for (const [id, I] of Object.entries(info)) {
      I.alturaAtual += (I.alturaAlvo - I.alturaAtual) * Math.min(1, dt * 6 || 1);
      const h = I.alturaAtual, cx = I.L.x + I.L.cols * SX * 0.5 - 0.15, cz = I.L.z - I.L.rows * SZ * 0.5 + 0.4;
      I.pino.scale.y = h; I.pino.position.set(cx, h / 2, cz);
      I.topo.position.set(cx, h + 0.05, cz);
      I.halo.position.copy(I.topo.position); I.halo.lookAt(camera.position);
      I.halo.scale.setScalar(1 + (REDUZIR_3D ? 0 : Math.sin(t * 2.2 + I.offset) * 0.12));
      const op = id === selecionado ? 0.55 + (REDUZIR_3D ? 0 : Math.sin(t * 3) * 0.3) : 0;
      I.anel.material.opacity += (op - I.anel.material.opacity) * 0.15;
    }
    if (controls) {
      controls.target.lerp(alvoDesejado, Math.min(1, dt * 2.5));
      controls.update();
    } else {
      if (orbita && !REDUZIR_3D) az += dt * 0.045;
      const raio = 27, polar = 0.98;
      camera.position.set(alvo.x + raio * Math.sin(polar) * Math.sin(az), raio * Math.cos(polar), alvo.z + raio * Math.sin(polar) * Math.cos(az));
      camera.lookAt(alvo);
    }
    renderer.render(scene, camera);
    posicionarLabels();
  }

  if (interativo) {
    const ajustar = () => { const a = canvas.clientWidth / Math.max(1, canvas.clientHeight); if (a < 1) camera.position.set(alvo.x + 21, 39, alvo.z + 1.2); // em pé: eixo leste-oeste na vertical
      else { const d = a < 1.4 ? 1.3 : 1.02; camera.position.set(1.5 * d, 18 * d, 21 * d); }
      const d = a < 1 ? 1.6 : 1.3; controls.maxDistance = 34 * d; controls.update(); };
    ajustar(); new ResizeObserver(ajustar).observe(canvas);
  }
  setData(regioes, null);
  // No hero, em telas largas, a maquete fica à direita para não disputar com o título
  loop(canvas, tick, renderer, camera, (w, h) => {
    if (interativo) return;
    if (w / h > 1.15) camera.setViewOffset(w, h, -w * 0.2, -h * 0.02, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.18, w, h);
  });
  return { setData };
}

/* ------------------------------------------------------------------ */
/* Câmera com visão computacional (Etapa 2)                             */
/* ------------------------------------------------------------------ */
function createCameraModel(canvas) {
  const renderer = baseRenderer(canvas);
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(5.4, 3.6, 6.4); camera.lookAt(0, 1.2, 0);

  scene.add(new THREE.HemisphereLight(0xaac4ff, 0x0b1020, 0.6));
  const sol = new THREE.DirectionalLight(0xffffff, 2); sol.position.set(4, 8, 5); sol.castShadow = true; scene.add(sol);

  const chao = new THREE.Mesh(new RoundedBoxGeometry(5.6, 0.2, 3.6, 3, 0.1), new THREE.MeshStandardMaterial({ color: 0x1a2131, roughness: 0.9 }));
  chao.position.set(0.6, -0.1, 0.6); chao.receiveShadow = true; scene.add(chao);
  const matVaga = new THREE.MeshStandardMaterial({ color: 0x323c54 });
  const livres = [];
  for (let i = 0; i < 6; i++) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.01, 1.3), matVaga.clone());
    v.position.set(-1.3 + i * 0.85, 0.01, 1.2); v.receiveShadow = true; scene.add(v); livres.push(v);
    if (i % 3 !== 1) {
      const car = new THREE.Group();
      const b = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.22, 1.0, 3, 0.08), new THREE.MeshStandardMaterial({ color: PALETA_CARROS[i + 1], metalness: 0.5, roughness: 0.3 }));
      const c = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.18, 0.5, 3, 0.07), new THREE.MeshStandardMaterial({ color: 0x0c1220, metalness: 0.9, roughness: 0.1 }));
      b.position.y = 0.13; c.position.set(0, 0.3, -0.05); b.castShadow = c.castShadow = true;
      car.add(b, c); car.position.copy(v.position); scene.add(car);
    } else v.userData.livre = true;
  }

  const metal = new THREE.MeshStandardMaterial({ color: 0xdde3ee, metalness: 0.7, roughness: 0.28 });
  const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.2, 24), metal);
  poste.position.set(-1.9, 1.6, -0.6); poste.castShadow = true; scene.add(poste);
  const braco = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 16), metal);
  braco.rotation.z = Math.PI / 2; braco.position.set(-1.55, 3.05, -0.6); scene.add(braco);

  const cabeca = new THREE.Group(); cabeca.position.set(-1.15, 2.92, -0.6); scene.add(cabeca);
  const corpo = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.34, 0.8, 4, 0.1), new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.35, metalness: 0.1 }));
  corpo.position.z = 0.25; corpo.castShadow = true; cabeca.add(corpo);
  const viseira = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.06, 0.95, 3, 0.03), metal);
  viseira.position.set(0, 0.2, 0.3); cabeca.add(viseira);
  const lente = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 32), new THREE.MeshStandardMaterial({ color: 0x050810, metalness: 1, roughness: 0.05 }));
  lente.rotation.x = Math.PI / 2; lente.position.z = 0.67; cabeca.add(lente);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xff3b3b, emissiveIntensity: 3 }));
  led.position.set(0.14, -0.08, 0.66); cabeca.add(led);

  // Cone de visão
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(1.25, 3.4, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x4c8dff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  cone.rotation.x = -Math.PI / 2; cone.position.z = 0.67 + 1.7;
  const pivoCone = new THREE.Group(); pivoCone.add(cone); cabeca.add(pivoCone);
  cabeca.rotation.x = 0.62;

  function tick(dt, t) {
    const yaw = REDUZIR_3D ? 0.55 : 0.55 + Math.sin(t * 0.6) * 0.55;
    cabeca.rotation.y = yaw;
    led.material.emissiveIntensity = REDUZIR_3D ? 2 : (Math.sin(t * 4) > 0 ? 3 : 0.3);
    // vaga livre "detectada" acende em verde quando o cone passa
    livres.forEach((v, i) => {
      if (!v.userData.livre) return;
      const ang = Math.atan2(v.position.x - cabeca.position.x, v.position.z - cabeca.position.z);
      const perto = Math.abs(ang - yaw) < 0.28;
      v.material.color.lerp(new THREE.Color(perto ? 0x34d399 : 0x323c54), 0.12);
    });
    renderer.render(scene, camera);
  }
  loop(canvas, tick, renderer, camera);
}

/* ------------------------------------------------------------------ */
/* Moeda de pontos                                                      */
/* ------------------------------------------------------------------ */
function createCoin(canvas) {
  const renderer = baseRenderer(canvas);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.02).texture;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  camera.position.set(0, 0, 4.4);
  scene.add(new THREE.DirectionalLight(0xffffff, 1.6).translateX(2).translateY(3).translateZ(4));

  const ouro = new THREE.MeshStandardMaterial({ color: 0x4c8dff, metalness: 1, roughness: 0.22 });
  const face = new THREE.MeshStandardMaterial({ color: 0x2f6fe8, metalness: 0.9, roughness: 0.35 });
  const moeda = new THREE.Group(); scene.add(moeda);
  const disco = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.16, 64), [ouro, face, face]);
  disco.rotation.x = Math.PI / 2; moeda.add(disco);
  const aro = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.055, 16, 80), ouro); moeda.add(aro);

  const P = new THREE.Shape();
  P.moveTo(-0.25, -0.45); P.lineTo(-0.25, 0.45); P.lineTo(0.06, 0.45);
  P.absarc(0.06, 0.2, 0.25, Math.PI / 2, -Math.PI / 2, true);
  P.lineTo(-0.08, -0.05); P.lineTo(-0.08, -0.45); P.closePath();
  const furo = new THREE.Path();
  furo.moveTo(-0.08, 0.3); furo.lineTo(0.05, 0.3); furo.absarc(0.05, 0.2, 0.1, Math.PI / 2, -Math.PI / 2, true); furo.lineTo(-0.08, 0.1); furo.closePath();
  P.holes.push(furo);
  const geoP = new THREE.ExtrudeGeometry(P, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2 });
  geoP.translate(0, 0, 0.08);
  const p1 = new THREE.Mesh(geoP, ouro); moeda.add(p1);
  const p2 = new THREE.Mesh(geoP, ouro); p2.rotation.y = Math.PI; moeda.add(p2);

  let vel = 0.6;
  function tick(dt) {
    moeda.rotation.y += dt * (REDUZIR_3D ? 0 : vel);
    vel += (0.6 - vel) * Math.min(1, dt * 1.5);
    moeda.position.y = Math.sin(performance.now() / 900) * (REDUZIR_3D ? 0 : 0.05);
    renderer.render(scene, camera);
  }
  loop(canvas, tick, renderer, camera);
  return { burst: () => { vel = 14; } };
}

/* ===== js/app.js ===== */
// Interface do Safepark v0.1. Lê a camada de dados, aplica as regras e desenha a tela.

const $ = (s) => document.querySelector(s);
const REDUZIR = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Persistência local: o progresso sobrevive a recarregar a página */
const CHAVE = 'safepark:v1';
function lerSalvo() { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { return null; } }
function estadoValido(e) {
  return !!e && Array.isArray(e.regioes) && Array.isArray(e.avisos) && e.motoristas?.A && e.motoristas?.B
    && REGIOES.every((r) => e.regioes.some((x) => x.id === r.id && x.total === r.total && x.ocupadas >= 0 && x.ocupadas <= x.total));
}
function salvar() { try { localStorage.setItem(CHAVE, JSON.stringify({ estado, motorista })); } catch { /* sem armazenamento: segue em memória */ } }
function tempo(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)} h`;
}
const salvo = lerSalvo();
let estado = estadoValido(salvo?.estado) ? Object.assign(salvo.estado, { fonte: FONTE }) : criarEstado();
let destino = null;
let motorista = salvo?.motorista === 'B' ? 'B' : 'A';
let cenaHero = null, cenaApp = null, moeda = null;

/* ---------------- Labels 3D ---------------- */
function criarLabels(container, clicavel) {
  const map = {};
  for (const r of REGIOES) {
    const el = document.createElement(clicavel ? 'button' : 'div');
    el.className = 'pin';
    if (clicavel) { el.type = 'button'; el.addEventListener('click', () => escolher(r.id)); }
    else el.setAttribute('aria-hidden', 'true');
    container.appendChild(el);
    map[r.id] = el;
  }
  return map;
}
const labelsHero = criarLabels($('#labels-hero'), false);
const labelsApp = criarLabels($('#labels-app'), true);

/* ---------------- Login (simulado, só no navegador) ---------------- */
// Atenção: credenciais no código do cliente não protegem nada de verdade.
// Na Etapa 2, a validação deve ir para um servidor com senha em hash.
const CONTAS = { motorista: 'safepark123' };
const SESSAO = 'safepark:sessao';
const raiz = document.documentElement;
function entrar(user) {
  try { localStorage.setItem(SESSAO, user); } catch {}
  raiz.dataset.auth = '1'; $('#nav-nome').textContent = user;
  window.scrollTo(0, 0);
}
function sair() {
  try { localStorage.removeItem(SESSAO); } catch {}
  delete raiz.dataset.auth; $('#login-pass').value = ''; $('#login-user').focus();
}
try { const u = localStorage.getItem(SESSAO); if (u) $('#nav-nome').textContent = u; else $('#login-user').focus(); } catch {}
$('#form-login').addEventListener('submit', (e) => {
  e.preventDefault();
  const u = $('#login-user').value.trim().toLowerCase(), p = $('#login-pass').value;
  const erro = $('#login-erro');
  if (!u || !p) { erro.textContent = 'Preencha usuário e senha.'; return; }
  if (CONTAS[u] !== p) { erro.textContent = 'Usuário ou senha incorretos.'; $('#login-pass').select(); return; }
  erro.textContent = ''; entrar(u);
});
$('#ver-senha').addEventListener('click', (e) => {
  const i = $('#login-pass'), mostrar = i.type === 'password';
  i.type = mostrar ? 'text' : 'password';
  e.currentTarget.textContent = mostrar ? 'Ocultar' : 'Mostrar';
  e.currentTarget.setAttribute('aria-pressed', String(mostrar));
});
$('#sair').addEventListener('click', sair);

/* ---------------- Botões de destino ---------------- */
const botoes = {};
for (const r of REGIOES) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'destino-btn'; b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => escolher(r.id));
  $('#botoes-destino').appendChild(b);
  botoes[r.id] = b;
}

function escolher(id) { destino = id; render(); }

/* ---------------- Contadores ---------------- */
function contar(el, para, sufixo = '') {
  const de = parseInt(el.textContent, 10);
  const token = (el._tk = (el._tk || 0) + 1);
  const final = () => { if (el._tk === token) el.textContent = para + sufixo; };
  if (REDUZIR || isNaN(de) || de === para || document.hidden) return final();
  const t0 = performance.now(), dur = 520;
  const passo = (t) => {
    if (el._tk !== token) return;
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(de + (para - de) * e) + sufixo;
    if (k < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
  setTimeout(final, dur + 80); // garante o valor final mesmo se o rAF for pausado
}

/* ---------------- Render ---------------- */
function render() {
  const regs = estado.regioes.map(resumo);
  const z = zonaAzul(estado);

  for (const r of regs) {
    for (const [map, extra] of [[labelsHero, ''], [labelsApp, '']]) {
      const el = map[r.id];
      el.dataset.c = r.classe;
      el.innerHTML = `${r.nome}<b>${r.pct}% · ${r.classe}</b><small>${fmtVagas(r.ocupadas, r.total)} vagas${extra}</small>`;
    }
    labelsApp[r.id].setAttribute('aria-pressed', String(r.id === destino));
    labelsApp[r.id].setAttribute('aria-label', `${r.nome}: ${r.pct}%, ${r.classe}, ${fmtVagas(r.ocupadas, r.total)} vagas ocupadas`);
    const b = botoes[r.id];
    b.innerHTML = `${r.nome}<small>${fmtVagas(r.ocupadas, r.total)} · ${r.pct}%</small>`;
    b.setAttribute('aria-pressed', String(r.id === destino));
  }

  // Destino (RF02, RF03)
  if (destino) {
    const d = resumo(regiao(estado, destino));
    $('#d-nome').textContent = `${d.nome} · ${d.apelido}`;
    contar($('#d-pct'), d.pct, '%');
    $('#d-classe').textContent = d.classe; $('#d-classe').dataset.c = d.classe;
    $('#d-vagas').innerHTML = `${fmtVagas(d.ocupadas, d.total)} vagas ocupadas · <span class="livres-n">${d.total - d.ocupadas} livres</span>`;
    $('#d-barra').style.width = d.pct + '%';
    $('#d-barra').style.background = `var(--${d.classe.toLowerCase()})`;
  }

  // Zona Azul
  contar($('#z-pct'), z.pct, '%');
  $('#z-classe').textContent = z.classe; $('#z-classe').dataset.c = z.classe;
  $('#z-vagas').textContent = fmtVagas(z.ocupadas, z.total);
  $('#hero-zona').textContent = z.pct + '%';
  $('#hero-zona-classe').textContent = z.classe;
  $('#hero-zona-classe').style.color = `var(--${z.classe.toLowerCase()})`;

  // Mais livres (RF04)
  $('#lista-livres').innerHTML = maisLivres(estado).map((r, i) =>
    `<li data-c="${r.classe}" class="${r.id === destino ? 'sel' : ''}"><span class="pos">${i + 1}º</span><span>${r.nome}</span><span class="v">${fmtVagas(r.ocupadas, r.total)}</span><span class="p">${r.pct}% ${r.classe}</span></li>`
  ).join('');

  // Motorista (RF06)
  const m = estado.motoristas[motorista];
  contar($('#m-pontos'), m.pontos);
  const dias = diasGratis(m.pontos);
  $('#m-dias').textContent = dias;
  $('#m-dias-txt').textContent = dias === 1 ? 'dia grátis' : 'dias grátis';
  $('#m-prog').style.width = (m.pontos % REGRAS.pontosPorDiaGratis) + '%';
  document.querySelectorAll('.motorista-toggle button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.m === motorista)));

  // Ação
  const btn = $('#avisar');
  btn.disabled = !destino;
  btn.textContent = destino ? `Liberei uma vaga em ${regiao(estado, destino).nome}` : 'Liberei uma vaga';
  $('#avisar-dica').textContent = destino ? `Você está como ${m.nome}. O aviso vale ${REGRAS.pontosPorAviso} pontos.` : 'Escolha acima a micro-região onde você liberou a vaga.';

  // Feed (RF07)
  const feed = $('#feed');
  if (!estado.avisos.length) feed.innerHTML = '<li class="vazio">Nenhum aviso ainda. Seja o primeiro a liberar uma vaga.</li>';
  else feed.innerHTML = estado.avisos.map((a) => {
    const r = regiao(estado, a.regiao);
    const podeDenunciar = a.status !== 'contestado';
    return `<li><div>${estado.motoristas[a.autor].nome} liberou em ${r.nome}<small>Aviso #${a.id}${a.em ? ' · ' + tempo(a.em) : ''}</small></div>
      <div style="display:flex;gap:8px;align-items:center"><span class="estado ${a.status === 'contestado' ? 'contestado' : ''}">${a.status === 'contestado' ? 'Contestado' : 'Válido'}</span>
      ${podeDenunciar ? `<button class="denunciar" type="button" data-aviso="${a.id}" aria-label="Denunciar aviso #${a.id} em ${r.nome}">Denunciar</button>` : ''}</div></li>`;
  }).join('');

  // Alternativa quando o destino está moderado ou cheio
  const sug = $('#sugestao');
  const dAtual = destino ? resumo(regiao(estado, destino)) : null;
  const alt = dAtual && maisLivres(estado).find((r) => r.id !== destino);
  if (dAtual && dAtual.classe !== 'Livre' && alt && alt.pct < dAtual.pct) {
    sug.hidden = false;
    sug.innerHTML = `<p class="rotulo">Alternativa</p><p><b>${alt.nome}</b> está com ${alt.pct}% de ocupação (${alt.total - alt.ocupadas} vagas livres), contra ${dAtual.pct}% em ${dAtual.nome}.</p><button class="btn btn-ghost btn-sm" type="button" data-alt="${alt.id}">Ver ${alt.nome}</button>`;
  } else sug.hidden = true;

  salvar();
  cenaHero?.setData(estado.regioes, null);
  cenaApp?.setData(estado.regioes, destino);
}

let toastT;
function toast(res) {
  const t = $('#toast');
  t.textContent = res.msg; t.className = `toast on ${res.ok ? 'ok' : 'erro'}`;
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4200);
}

/* ---------------- Eventos ---------------- */
$('#avisar').addEventListener('click', () => {
  const res = avisarSaida(estado, motorista, destino);
  toast(res);
  if (res.ok) moeda?.burst();
  render();
});
$('#feed').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aviso]'); if (!b) return;
  const res = denunciar(estado, motorista, Number(b.dataset.aviso));
  toast({ ...res, msg: res.ok ? res.msg : res.msg + (res.msg.includes('próprio') ? ' Troque para o outro motorista para testar a denúncia.' : '') });
  render();
});
document.querySelectorAll('.motorista-toggle button').forEach((b) => b.addEventListener('click', () => { motorista = b.dataset.m; render(); }));
$('#sugestao').addEventListener('click', (e) => { const b = e.target.closest('[data-alt]'); if (b) escolher(b.dataset.alt); });
$('#reiniciar').addEventListener('click', () => { estado = criarEstado(); destino = null; render(); toast({ ok: true, msg: 'Dados simulados reiniciados.' }); });

/* ---------------- Critérios de aceitação ---------------- */
const listaT = $('#lista-testes');
listaT.innerHTML = CRITERIOS.map((c) => `
  <li class="teste" id="t-${c.id}">
    <p class="id">${c.id}<small>${c.ref}</small></p>
    <dl><dt>Dado</dt><dd>${c.dado}</dd><dt>Quando</dt><dd>${c.quando}</dd><dt>Então</dt><dd>${c.entao}</dd><dt>Obtido</dt><dd class="obtido">—</dd></dl>
    <p class="res">Aguardando</p>
  </li>`).join('');

$('#rodar').addEventListener('click', async () => {
  const btn = $('#rodar'); btn.disabled = true;
  let ok = 0;
  for (const c of CRITERIOS) {
    const li = $(`#t-${c.id}`);
    li.classList.remove('passou', 'falhou');
    li.querySelector('.res').textContent = 'Rodando…';
  }
  for (const c of CRITERIOS) {
    await new Promise((r) => setTimeout(r, REDUZIR ? 0 : 140));
    const li = $(`#t-${c.id}`);
    let r;
    try { r = c.run(); } catch (err) { r = { ok: false, obtido: 'Erro: ' + err.message }; }
    if (r.ok) ok++;
    li.classList.add(r.ok ? 'passou' : 'falhou');
    li.querySelector('.obtido').textContent = r.obtido;
    li.querySelector('.res').textContent = r.ok ? 'Passou' : 'Falhou';
  }
  $('#placar').textContent = `${ok} de ${CRITERIOS.length} cenários passaram`;
  $('#placar').style.color = ok === CRITERIOS.length ? 'var(--livre)' : 'var(--cheia)';
  btn.disabled = false; btn.textContent = 'Rodar de novo';
});

render();

/* ---------------- 3D (carrega depois; a página funciona sem ele) ---------------- */
Promise.resolve().then(() => {
  try {
    cenaHero = createCity($('#cena-hero'), { regioes: estado.regioes, labels: labelsHero });
    cenaApp = createCity($('#cena-app'), { regioes: estado.regioes, labels: labelsApp, interativo: true, onPick: escolher });
    createCameraModel($('#cena-camera'));
    moeda = createCoin($('#cena-moeda'));
    render();
  } catch (err) {
    console.warn('3D indisponível', err);
    document.querySelectorAll('.pin').forEach((p) => (p.style.display = 'none'));
  }
}).catch((err) => console.warn('Falha ao carregar o 3D', err));

/* ---------------- Movimento ---------------- */
function animarEntrada() {
  const gsap = window.gsap, ST = window.ScrollTrigger;
  if (!gsap || REDUZIR) return;
  gsap.registerPlugin(ST);
  document.documentElement.classList.add('js-on');
  gsap.fromTo('[data-intro]', { y: 28, opacity: 0 }, { y: 0, opacity: 1, duration: 0.9, ease: 'power3.out', stagger: 0.09, delay: 0.1 });
  const io = new IntersectionObserver((ents) => {
    let i = 0;
    for (const en of ents) {
      if (!en.isIntersecting) continue;
      en.target.style.transitionDelay = `${(i++) * 70}ms`;
      en.target.classList.add('visto');
      io.unobserve(en.target);
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));
  // a maquete do hero recua levemente ao rolar
  gsap.to('.hero-3d', { yPercent: 12, opacity: 0.35, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
}
if (document.readyState === 'complete') animarEntrada();
else window.addEventListener('load', animarEntrada);
