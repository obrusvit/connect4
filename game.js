// Page logic: 3D scene, input, and turns. Rules and search live in engine.js.
{
  const $ = id => document.getElementById(id);
  const engine = createEngine();
  const NAMES = ['Yellow', 'Red'], COLORS = [0xffcf0a, 0xa90d1a];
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
      note = r.forced > 0 ? 'The marked spot starts a forced win.'
        : r.forced < 0 ? 'Every move loses against perfect play. The marked spot is as good as any.'
        : `The marked spot looks best, searching ${r.depth} moves ahead.`;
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
    controls.target.set(0, 0.95, 0);
    controls.enablePan = false; controls.enableDamping = !calm; controls.dampingFactor = 0.09;
    controls.minDistance = 5; controls.maxDistance = 26;

    // A few soft boxes to reflect, so the plastic looks like plastic.
    const studio = new THREE.Scene();
    studio.background = rgb(0x7d6a4e);
    for (const [x, y, z, w, h, power] of [[0, 9, 0, 9, 9, 5], [-9, 4, 3, 5, 6, 3], [8, 5, -5, 5, 5, 2.5], [2, 3, 10, 8, 3, 2]]) {
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power * 0.95), side: THREE.DoubleSide }));
      lamp.position.set(x, y, z); lamp.lookAt(0, 0, 0); studio.add(lamp);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(studio, 0.03).texture;
    pmrem.dispose();

    const sun = new THREE.DirectionalLight(0xfff1d8, 0.9);
    sun.position.set(-3, 10, 5); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 22 });
    scene.add(sun);

    // Counters are one unit apart; each clear stem plugs into the counter below.
    const RISE = 0.74, SEAT = 0.54, THICK = 0.42;
    const at = cell => new THREE.Vector3((cell & 3) - 1.5, SEAT + (cell >> 4) * RISE, ((cell >> 2) & 3) - 1.5);
    const lathe = (points, segments = 56) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);
    const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
    function merge(list) {                 // join indexed geometries into one
      const pos = [], nor = [], idx = [];
      for (const g of list) {
        const start = pos.length / 3;
        pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
        idx.push(...Array.from(g.index.array, i => i + start));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      return g.setIndex(idx);
    }

    // ----- the round blue base, moulded in one piece -----
    const blue = new THREE.MeshStandardMaterial({ color: rgb(0x173f63), roughness: 0.4, metalness: 0.3, envMapIntensity: 0.75 });
    const dark = new THREE.MeshStandardMaterial({ color: rgb(0x0e2a44), roughness: 0.7 });
    const board = new THREE.Group();
    scene.add(board);
    board.add(mesh(lathe([[0, -THICK], [3.2, -THICK], [3.27, -THICK + 0.04], [3.29, -0.3], [3.27, -0.17], [3.2, -0.07], [3.1, -0.015], [3.02, 0], [2.98, 0], [0, 0]], 128), blue));
    function roundedSquare(Path, s, r) {
      const p = new Path();
      p.moveTo(-s + r, -s); p.lineTo(s - r, -s); p.absarc(s - r, -s + r, r, -Math.PI / 2, 0);
      p.lineTo(s, s - r); p.absarc(s - r, s - r, r, 0, Math.PI / 2);
      p.lineTo(-s + r, s); p.absarc(-s + r, s - r, r, Math.PI / 2, Math.PI);
      p.lineTo(-s, -s + r); p.absarc(-s + r, -s + r, r, Math.PI, Math.PI * 1.5);
      return p;
    }
    const outline = roundedSquare(THREE.Shape, 2.2, 0.62);
    outline.holes.push(roundedSquare(THREE.Path, 2.12, 0.54));
    const frame3d = mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.02, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 16 }), blue);
    frame3d.rotation.x = -Math.PI / 2; board.add(frame3d);
    const cup = lathe([[0.475, -0.01], [0.465, 0.025], [0.445, 0.035], [0.425, 0.025], [0.41, 0.0]]);
    const collar = lathe([[0.19, -0.01], [0.175, 0.03], [0.14, 0.045], [0.105, 0.04], [0.095, 0]], 32);
    const hole = new THREE.CircleGeometry(0.096, 24).rotateX(-Math.PI / 2);
    for (let c = 0; c < 16; c++) {
      const p = at(c);
      board.add(mesh(cup, blue, p.x, 0, p.z), mesh(collar, blue, p.x, 0, p.z), mesh(hole, dark, p.x, 0.004, p.z));
    }
    board.children.forEach(m => { m.receiveShadow = true; });
    board.children[0].castShadow = true;

    // Shadow on the table; one-sided, so the board can still be seen from below.
    const table = mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: 0x1c1206, opacity: 0.42 }), 0, -THICK - 0.005, 0);
    table.receiveShadow = true; scene.add(table);

    // ----- counters: a coloured rim on a clear spoked hub -----
    const rimGeo = lathe([[0.335, -0.06], [0.345, -0.075], [0.355, -0.078], [0.42, -0.078], [0.432, -0.073], [0.438, -0.06], [0.438, -0.02], [0.425, -0.012],
      [0.425, 0.012], [0.438, 0.02], [0.438, 0.06], [0.432, 0.073], [0.42, 0.078], [0.355, 0.078], [0.345, 0.075], [0.335, 0.06], [0.335, -0.06]]);
    const clearGeo = merge([
      lathe([[0.066, -0.54], [0.08, -0.535], [0.088, -0.2], [0.1, -0.05], [0.13, -0.025], [0.335, -0.02], [0.335, 0.015], [0.2, 0.02], [0.13, 0.03], [0.1, 0.06], [0.09, 0.27], [0.075, 0.29], [0.055, 0.29], [0.05, 0.05]], 32),
      ...[0, 1, 2, 3, 4, 5].map(i => new THREE.BoxGeometry(0.22, 0.07, 0.018).translate(0.225, 0, 0).rotateY(i * Math.PI / 3)),
    ]);
    const rimMat = (p, extra) => new THREE.MeshStandardMaterial({ color: rgb(COLORS[p]), roughness: 0.25, envMapIntensity: 0.7, ...extra });
    const see = opacity => ({ transparent: true, opacity, depthWrite: false });
    const clearMat = opacity => new THREE.MeshStandardMaterial({ color: rgb(0xf4f6f4), roughness: 0.08, side: THREE.DoubleSide, ...see(opacity) });
    const LOOKS = {
      solid: { rim: [rimMat(0), rimMat(1)], clear: clearMat(0.34) },
      ghost: { rim: [rimMat(0, see(0.55)), rimMat(1, see(0.55))], clear: clearMat(0.2) },
      faded: { rim: [rimMat(0, see(0.22)), rimMat(1, see(0.22))], clear: clearMat(0.08) },
    };
    function counter() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(rimGeo), new THREE.Mesh(clearGeo));
      g.children[0].receiveShadow = true;
      return g;
    }
    function paint(g, p, look) {
      g.children[0].material = LOOKS[look].rim[p]; g.children[1].material = LOOKS[look].clear;
      g.children[0].castShadow = look === 'solid';
    }

    // ----- unplayed counters lie in a heap on each side and run out as you play -----
    const heaps = [0, 1].map(p => {
      let s = 11 + p * 7;
      const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
      const rims = new THREE.InstancedMesh(rimGeo, LOOKS.solid.rim[p], 32), hubs = new THREE.InstancedMesh(clearGeo, LOOKS.solid.clear, 32);
      const spots = [], o = new THREE.Object3D(), side = p ? 1 : -1;
      const tilt = Math.atan2(0.54, 0.438), rest = 0.438 * Math.sin(tilt) + 0.03;   // lying on rim and stem tip
      for (let i = 0; i < 32; i++) {
        const upper = i >= 21;
        let x, z, tries = 0;
        do {
          const a = rnd() * 2 * Math.PI, r = Math.sqrt(rnd()) * (upper ? 0.65 : 1);
          x = Math.cos(a) * r * 1.35; z = Math.sin(a) * r * 2.15;
        } while (tries++ < 400 && spots.some(q => q.upper === upper && Math.hypot(q.x - x, q.z - z) < (upper ? 0.72 : 0.7) * (1 - tries / 900)));
        spots.push({ x, z, upper });
        o.position.set(x, -THICK + rest + (upper ? 0.42 : 0) + rnd() * 0.04, z);
        o.rotation.set(0, rnd() * 2 * Math.PI, 0);
        o.rotateX(tilt + (upper ? (rnd() - 0.5) * 0.9 : 0)); o.rotateY(rnd() * 6);
        o.updateMatrix(); rims.setMatrixAt(i, o.matrix); hubs.setMatrixAt(i, o.matrix);
      }
      const heap = new THREE.Group();
      heap.add(rims, hubs);
      rims.castShadow = rims.receiveShadow = true;
      rims.frustumCulled = hubs.frustumCulled = false;
      const yaw = Math.atan2(5.6, 8.2);                // left and right as seen from the corner view
      heap.position.set(side * Math.cos(yaw) * 4.85 + Math.sin(yaw) * 0.5, 0, -side * Math.sin(yaw) * 4.85 + Math.cos(yaw) * 0.5);
      heap.rotation.y = yaw;
      scene.add(heap);
      return { heap, left: n => { rims.count = hubs.count = n; } };
    });

    // Picking follows what is visible: the cup on an empty spot, else the stack on it.
    const hitGeo = new THREE.CylinderGeometry(0.47, 0.47, 1, 16).translate(0, 0.5, 0), hits = [];
    for (let c = 0; c < 16; c++) {
      const p = at(c), hit = mesh(hitGeo, undefined, p.x, 0, p.z);
      hit.userData.col = c; hits.push(hit);        // not added: only used for picking
    }

    const ghost = counter(); ghost.visible = false; scene.add(ghost);
    const flat = (r, tube, color) => {
      const m = mesh(new THREE.TorusGeometry(r, tube, 10, 56).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: rgb(color) }));
      m.visible = false; scene.add(m); return m;
    };
    const ring = flat(0.465, 0.018, 0xffffff), hintRing = flat(0.46, 0.04, 0x5dffc4);
    const rod = mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 }));
    rod.renderOrder = 2; rod.visible = false; scene.add(rod);

    const balls = [];       // one per move: { mesh, cell, y, v }
    let dirty = true, last = 0, flight = null, first = true;

    function sync() {
      const moves = state.moves, h = Array(16).fill(0);
      const cellsOf = moves.map(c => c + 16 * h[c]++);
      let keep = 0;
      while (keep < balls.length && keep < moves.length && balls[keep].cell === cellsOf[keep]) keep++;
      balls.splice(keep).forEach(b => scene.remove(b.mesh));
      for (let i = keep; i < moves.length; i++) {
        const mesh = counter(), p = at(cellsOf[i]);
        mesh.position.copy(p);
        const falling = !calm && !first;
        if (falling) mesh.position.y = 5;
        scene.add(mesh); balls.push({ mesh, cell: cellsOf[i], y: p.y, v: 0, falling });
      }
      first = false;

      const line = winLine();
      balls.forEach((b, i) => {
        paint(b.mesh, i & 1, line && !line.includes(b.cell) ? 'faded' : 'solid');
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
        paint(ghost, turn(), 'ghost');
      }
      hintRing.visible = hintCol >= 0 && h[hintCol] < 4;
      if (hintRing.visible) hintRing.position.copy(at(hintCol + 16 * h[hintCol])).setY(h[hintCol] ? SEAT + h[hintCol] * RISE : 0.05);
      hits.forEach((hit, c) => { hit.scale.y = h[c] ? SEAT + (h[c] - 1) * RISE + 0.25 : 0.05; hit.updateMatrixWorld(); });
      heaps[0].left(32 - ((moves.length + 1) >> 1)); heaps[1].left(32 - (moves.length >> 1));
      dirty = true;
    }

    const home = { corner: [5.6, 7, 8.2], front: [0, 2.6, 11.8], top: [0, 12.8, 0.01] };
    function fit(v) {           // step back when the stage is narrow
      return new THREE.Vector3(...v).sub(controls.target).multiplyScalar(Math.max(1, 0.95 / camera.aspect)).add(controls.target);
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
    const ray = new THREE.Raycaster(), boardTop = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    function pick(e) {
      const b = canvas.getBoundingClientRect();
      ray.setFromCamera({ x: (e.clientX - b.left) / b.width * 2 - 1, y: 1 - (e.clientY - b.top) / b.height * 2 }, camera);
      const open = [];
      for (const hit of hits) ray.intersectObject(hit, false, open);
      open.sort((p, q) => p.distance - q.distance);
      if (open.length) return open[0].object.userData.col;
      const p = ray.ray.intersectPlane(boardTop, new THREE.Vector3());     // between spots: take the nearest
      if (!p || camera.position.y < 0 || Math.max(Math.abs(p.x), Math.abs(p.z)) > 2.1) return -1;
      const near = v => Math.min(3, Math.max(0, Math.round(v + 1.5)));
      return near(p.x) + 4 * near(p.z);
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
      for (const { heap } of heaps) heap.visible = camera.position.y > -THICK;     // the table hides them from below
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
    $('note').textContent = note || 'Drag to rotate, scroll or pinch to zoom, click a spot to place a counter.';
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
