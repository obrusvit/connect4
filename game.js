// Page logic: 3D scene, input, and turns. Rules and search live in engine.js.
{
  const $ = id => document.getElementById(id);
  const engine = createEngine();
  const NAMES = ['Yellow', 'Red'], COLORS = [0xffc800, 0xe02010];
  const LEVELS = {
    easy: { depth: 1, noise: 14, ms: 1000 },
    medium: { depth: 4, noise: 5, ms: 1500 },
    hard: { ms: 3000 },
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- state ----------
  let state = { moves: [], mode: 0, level: 'medium' };
  let thinking = null, hintCol = -1, hoverCol = -1, note = '';
  const restore = s => {
    if (!s || !Array.isArray(s.moves)) return;
    const h = Array(16).fill(0);
    if (!s.moves.every((c, i) => Number.isInteger(c) && c >= 0 && c < 16 && ++h[c] <= 4)) return;
    state = { moves: s.moves, mode: [0, 1, 2].includes(s.mode) ? s.mode : 0, level: LEVELS[s.level] ? s.level : 'medium' };
  };
  try { restore(JSON.parse(localStorage.getItem('connect4-3d'))); } catch { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem('connect4-3d', JSON.stringify(state)); } catch { /* same */ } };

  const turn = () => state.moves.length & 1;
  const winLine = () => engine.winningLine(state.moves);
  const over = () => state.moves.length === 64 || !!winLine();
  const isComputer = p => state.mode !== 2 && p !== state.mode;
  const canPlay = col => !over() && !thinking && !isComputer(turn()) && engine.replay(state.moves).height[col] < 4;

  // ---------- computer, in a worker so the view stays smooth ----------
  const source = `const E=(${createEngine})();onmessage=e=>postMessage({id:e.data.id,r:E.think(e.data.moves,e.data.opts)})`;
  let worker = null, jobId = 0;
  function ask(kind, opts, done) {
    if (!worker) worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    const id = ++jobId;
    thinking = kind;
    worker.onmessage = e => { if (e.data.id === id) { thinking = null; done(e.data.r); } };
    worker.onerror = () => { thinking = null; note = 'The computer player could not start in this browser. Two people can still play.'; update(); };
    worker.postMessage({ id, moves: state.moves, opts });
  }
  function cancel() {
    if (thinking && worker) { worker.terminate(); worker = null; }
    thinking = null; jobId++;
  }

  // ---------- turns ----------
  function drop(col) {
    if (engine.replay(state.moves).height[col] > 3 || over()) return;
    state.moves.push(col);
    hintCol = -1; hoverCol = -1; note = '';
    save(); advance();
  }
  function advance() {
    if (!over() && isComputer(turn())) {
      ask('move', LEVELS[state.level], r => {
        drop(r.col);
        if (over() || state.level !== 'hard' || !r.forced) return;
        note = r.forced > 0 ? 'The computer has found a forced win.' : 'You have a forced win from here, if you find it.';
        update();
      });
    }
    update();
  }
  function undo() {
    cancel();
    if (!state.moves.length) return;
    state.moves.pop();
    while (state.moves.length && isComputer(turn())) state.moves.pop();
    hintCol = -1; note = '';
    save(); advance();
  }
  function newGame() {
    cancel();
    state.moves = []; hintCol = -1; note = '';
    save(); advance();
  }
  function hint() {
    if (thinking || over()) return;
    ask('hint', LEVELS.hard, r => {
      hintCol = r.col;
      note = r.forced > 0 ? 'The marked peg starts a forced win.'
        : r.forced < 0 ? 'Every move loses against perfect play. The marked peg is as good as any.'
        : `The marked peg looks best, searching ${r.depth} moves ahead.`;
      update();
    });
    update();
  }

  // ---------- level maps (also the keyboard way to play) ----------
  $('maps').innerHTML = [0, 1, 2, 3].map(l => `<div><p>Level ${l + 1}${l === 0 ? ', bottom' : l === 3 ? ', top' : ''}</p><div class="map">${
    Array.from({ length: 16 }, (_, c) => `<button data-cell="${c + 16 * l}"></button>`).join('')}</div></div>`).join('');
  const cells = [...document.querySelectorAll('.map button')];
  cells.forEach(b => {
    const col = b.dataset.cell & 15;
    b.onclick = () => { if (canPlay(col)) drop(col); };
    b.onpointerenter = b.onfocus = () => setHover(col);
    b.onpointerleave = b.onblur = () => setHover(-1);
  });

  // ---------- 3D scene ----------
  const stage = $('stage');
  let view = null;
  function setHover(col) {
    const c = col >= 0 && canPlay(col) ? col : -1;
    if (c !== hoverCol) { hoverCol = c; if (view) view.sync(); }
  }

  function createView() {
    const rgb = hex => new THREE.Color(hex).convertSRGBToLinear();   // colours are lit in linear space
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-label', '3D board. Use the level maps to play with the keyboard.');
    stage.prepend(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const controls = new THREE.OrbitControls(camera, canvas);
    controls.target.set(0, 1.55, 0);
    controls.enablePan = false; controls.enableDamping = !calm; controls.dampingFactor = 0.09;
    controls.minDistance = 5; controls.maxDistance = 22;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7fc0, 0.75));
    const sun = new THREE.DirectionalLight(0xfff4dd, 0.85);
    sun.position.set(4, 9, 5); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0x9db8ff, 0.3);
    fill.position.set(-5, -3, -4); scene.add(fill);

    // Level l sits at height l; pegs are one unit apart, so diagonals look like diagonals.
    const at = cell => new THREE.Vector3((cell & 3) - 1.5, (cell >> 4) + 0.46, ((cell >> 2) & 3) - 1.5);

    // Rounded wooden base.
    const s = 2.25, r = 0.4, shape = new THREE.Shape();
    shape.moveTo(-s + r, -s); shape.lineTo(s - r, -s); shape.quadraticCurveTo(s, -s, s, -s + r);
    shape.lineTo(s, s - r); shape.quadraticCurveTo(s, s, s - r, s); shape.lineTo(-s + r, s);
    shape.quadraticCurveTo(-s, s, -s, s - r); shape.lineTo(-s, -s + r); shape.quadraticCurveTo(-s, -s, -s + r, -s);
    const base = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 5, curveSegments: 12 }),
      new THREE.MeshStandardMaterial({ color: rgb(0xe9c893), roughness: 0.65 }));
    base.rotation.x = -Math.PI / 2; base.position.y = -0.29;
    base.receiveShadow = true; scene.add(base);

    const pegMat = new THREE.MeshStandardMaterial({ color: rgb(0xf7f3ea), roughness: 0.4 });
    const hintMat = new THREE.MeshStandardMaterial({ color: rgb(0x7dffcf), emissive: rgb(0x22aa77), roughness: 0.4 });
    const pegGeo = new THREE.CylinderGeometry(0.055, 0.055, 4.1, 16), tipGeo = new THREE.SphereGeometry(0.055, 16, 12);
    const hitGeo = new THREE.CylinderGeometry(0.44, 0.44, 4.3, 12);
    const pegs = [], hits = [];
    for (let c = 0; c < 16; c++) {
      const p = at(c);
      const peg = new THREE.Mesh(pegGeo, pegMat); peg.position.set(p.x, 2.05, p.z); peg.castShadow = true;
      const tip = new THREE.Mesh(tipGeo, pegMat); tip.position.y = 2.05; peg.add(tip);
      scene.add(peg); pegs.push(peg);
      const hit = new THREE.Mesh(hitGeo); hit.position.set(p.x, 2.1, p.z); hit.visible = false; hit.userData.col = c;
      hit.updateMatrixWorld(); hits.push(hit);        // not added: only used for picking
    }

    const ballGeo = new THREE.SphereGeometry(0.46, 40, 28);
    const ballMat = p => new THREE.MeshStandardMaterial({ color: rgb(COLORS[p]), roughness: 0.28, metalness: 0.02 });
    const ghost = new THREE.Mesh(ballGeo, new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.45, depthWrite: false }));
    ghost.visible = false; scene.add(ghost);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.035, 10, 48), new THREE.MeshBasicMaterial({ color: rgb(0xffffff) }));
    ring.rotation.x = Math.PI / 2; ring.visible = false; scene.add(ring);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1, 16), new THREE.MeshBasicMaterial({ color: rgb(0xffffff), depthTest: false, transparent: true, opacity: 0.9 }));
    rod.renderOrder = 2; rod.visible = false; scene.add(rod);

    const balls = [];       // one per move: { mesh, col, y, v }
    let dirty = true, last = 0, flight = null, first = true;

    function sync() {
      const moves = state.moves, h = Array(16).fill(0);
      const cellsOf = moves.map(c => c + 16 * h[c]++);
      let keep = 0;
      while (keep < balls.length && keep < moves.length && balls[keep].cell === cellsOf[keep]) keep++;
      balls.splice(keep).forEach(b => { scene.remove(b.mesh); b.mesh.material.dispose(); });
      for (let i = keep; i < moves.length; i++) {
        const mesh = new THREE.Mesh(ballGeo, ballMat(i & 1)), p = at(cellsOf[i]);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.position.copy(p);
        const falling = !calm && !first;
        if (falling) mesh.position.y = 5;
        scene.add(mesh); balls.push({ mesh, cell: cellsOf[i], y: p.y, v: 0, falling });
      }
      first = false;

      const line = winLine();
      balls.forEach((b, i) => {
        const m = b.mesh.material, fade = !!line && !line.includes(b.cell);
        m.transparent = fade; m.opacity = fade ? 0.22 : 1; m.depthWrite = !fade; m.needsUpdate = true;
        b.mesh.castShadow = !fade;
      });
      rod.visible = !!line;
      if (line) {
        const a = at(line[0]), b = at(line[3]), d = b.clone().sub(a);
        rod.position.copy(a).add(b).multiplyScalar(0.5);
        rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
        rod.scale.y = d.length() + 0.5;
      }
      ring.visible = balls.length > 0 && !line;
      ghost.visible = hoverCol >= 0;
      if (hoverCol >= 0) {
        ghost.position.copy(at(hoverCol + 16 * h[hoverCol]));
        ghost.material.color.copy(rgb(COLORS[turn()]));
      }
      pegs.forEach((p, c) => { p.material = p.children[0].material = c === hintCol ? hintMat : pegMat; });
      dirty = true;
    }

    const home = { corner: [5.6, 5.4, 8.2], front: [0, 1.9, 11.2], top: [0, 12.6, 0.01] };
    function fit(v) {           // step back when the stage is narrow
      return new THREE.Vector3(...v).sub(controls.target).multiplyScalar(Math.max(1, 1.12 / camera.aspect)).add(controls.target);
    }
    function look(name) {
      const to = fit(home[name]);
      if (calm) { camera.position.copy(to); controls.update(); dirty = true; } else flight = { from: camera.position.clone(), to, t: 0 };
    }

    let placed = false;
    const ro = new ResizeObserver(() => {
      const w = stage.clientWidth, hh = stage.clientHeight;
      if (!w || !hh) return;
      renderer.setSize(w, hh); camera.aspect = w / hh; camera.updateProjectionMatrix();
      if (!placed) { camera.position.copy(fit(home.corner)); controls.update(); placed = true; }
      dirty = true;
    });
    ro.observe(stage);
    controls.addEventListener('change', () => { dirty = true; });

    // Picking: a click is a press that did not turn into a drag.
    const ray = new THREE.Raycaster();
    function pick(e) {
      const b = canvas.getBoundingClientRect();
      ray.setFromCamera({ x: (e.clientX - b.left) / b.width * 2 - 1, y: 1 - (e.clientY - b.top) / b.height * 2 }, camera);
      const open = [];
      for (const hit of hits) ray.intersectObject(hit, false, open);
      open.sort((p, q) => p.distance - q.distance);
      return open.length ? open[0].object.userData.col : -1;
    }
    let press = null;
    const pointers = new Set();
    canvas.addEventListener('pointerdown', e => {
      pointers.add(e.pointerId); flight = null;
      press = pointers.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    });
    canvas.addEventListener('pointermove', e => {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press = null;
      if (e.pointerType === 'mouse') { setHover(e.buttons ? -1 : pick(e)); canvas.classList.toggle('aim', hoverCol >= 0); }
    });
    // Orbit controls capture the pointer, so listen for the release on the window.
    addEventListener('pointerup', e => {
      pointers.delete(e.pointerId);
      if (!press) return;
      press = null;
      const col = pick(e);
      if (col >= 0 && canPlay(col)) drop(col);
    });
    addEventListener('pointercancel', e => { pointers.delete(e.pointerId); press = null; });
    canvas.addEventListener('pointerleave', () => { if (!press) setHover(-1); });

    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.033, (now - last) / 1000); last = now;
      if (flight) {
        flight.t = Math.min(1, flight.t + dt / 0.6);
        const k = flight.t * flight.t * (3 - 2 * flight.t), c = controls.target;
        const a = new THREE.Spherical().setFromVector3(flight.from.clone().sub(c)), b = new THREE.Spherical().setFromVector3(flight.to.clone().sub(c));
        let turnBy = b.theta - a.theta;
        turnBy -= Math.round(turnBy / (2 * Math.PI)) * 2 * Math.PI;
        camera.position.setFromSpherical(new THREE.Spherical(a.radius + (b.radius - a.radius) * k, a.phi + (b.phi - a.phi) * k, a.theta + turnBy * k)).add(c);
        if (flight.t === 1) flight = null;
        dirty = true;
      }
      controls.update();
      for (const b of balls) if (b.falling) {
        b.v -= 26 * dt; b.mesh.position.y += b.v * dt;
        if (b.mesh.position.y <= b.y) {
          b.mesh.position.y = b.y;
          if (b.v > -2.5) b.falling = false; else b.v *= -0.28;
        }
        dirty = true;
      }
      if (!dirty) return;
      dirty = false;
      if (balls.length) ring.position.copy(balls[balls.length - 1].mesh.position);
      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
    return { sync, look };
  }

  // ---------- text and controls ----------
  function update() {
    const line = winLine(), { owner, height } = engine.replay(state.moves), n = state.moves.length, p = turn();
    const lastCol = state.moves[n - 1], lastCell = n ? lastCol + 16 * (height[lastCol] - 1) : -1;
    let text, color = p;
    if (line) {
      color = owner[line[0]];
      text = state.mode === 2 ? `${NAMES[color]} wins!` : color === state.mode ? 'You win!' : 'The computer wins.';
    } else if (n === 64) { text = 'A draw. The board is full.'; color = -1; }
    else if (thinking === 'hint') text = 'Looking for a good move…';
    else if (isComputer(p)) text = thinking ? 'The computer is thinking…' : 'Computer’s turn';
    else text = state.mode === 2 ? `${NAMES[p]} to play` : `Your turn, ${NAMES[p].toLowerCase()}`;
    $('msg').textContent = text;
    $('ball').className = color < 0 ? 'none' : `p${color}`;
    $('note').textContent = note || 'Drag to rotate, scroll or pinch to zoom, click a peg to drop a ball.';
    $('undo').disabled = !state.moves.some((_, i) => !isComputer(i & 1));
    $('hint').disabled = over() || !!thinking || isComputer(p);
    $('mode').value = state.mode; $('level').value = state.level; $('level').disabled = state.mode === 2;
    for (const b of cells) {
      const cell = +b.dataset.cell, col = cell & 15, level = cell >> 4, open = level === height[col] && !over();
      const c = ['', 'p0', 'p1'][owner[cell] + 1];
      b.className = [c, open && 'open', cell === lastCell && 'last', open && col === hintCol && 'hint', line && line.includes(cell) && 'win'].filter(Boolean).join(' ');
      b.disabled = !open;
      b.setAttribute('aria-label', `Level ${level + 1}, row ${(col >> 2) + 1}, column ${(col & 3) + 1}: ${c ? NAMES[owner[cell]].toLowerCase() : open ? 'drop here' : 'empty'}`);
    }
    if (view) view.sync();
  }
  $('undo').onclick = undo; $('new').onclick = newGame; $('hint').onclick = hint;
  $('mode').onchange = e => { cancel(); state.mode = +e.target.value; note = ''; save(); advance(); };
  $('level').onchange = e => { state.level = e.target.value; save(); };
  $('about').onclick = () => $('theory').showModal();
  $('close').onclick = () => $('theory').close();
  $('theory').onclick = e => { if (e.target === $('theory')) $('theory').close(); };
  for (const name of ['corner', 'front', 'top']) $('v-' + name).onclick = () => view && view.look(name);

  // Keep the game through a live page update when hosted as an artifact.
  const hot = window.claude && window.claude.hot;
  const start = data => {
    restore(data);
    try { view = createView(); }
    catch (e) { console.error(e); $('views').hidden = true; note = 'This browser could not open the 3D view. You can play on the level maps.'; }
    const message = note;
    advance();
    if (message) { note = message; update(); }
  };
  if (hot && hot.snapshot) hot.snapshot(() => state);
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
}
