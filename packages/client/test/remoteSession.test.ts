import { describe, expect, it, vi } from 'vitest';
import { COOP_DEFAULT_TIME_LIMIT_SEC, createState, parseLevel } from '@sokoban/core';
import { step, TICK_MS, WALK_TICKS } from '@sokoban/core';
import type { Dir, GameState, StateMessage } from '@sokoban/core';
import { RemoteSession, type MessageChannel } from '../src/session/RemoteSession';
import { glideAt, moveDurationMs } from '../src/render/motion';

const LEVEL = parseLevel('test/coop', ['name: Test', 'world: classique', '---', '#######', '#@ $.2#', '#######'].join('\n'));

/** Faux Room : `send` espionné, `onMessage` mémorise les rappels. */
function fakeRoom() {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const room = {
    send: vi.fn<(type: string, payload?: unknown) => void>(),
    onMessage(type: string, cb: (payload: unknown) => void): () => void {
      let set = handlers.get(type);
      if (!set) handlers.set(type, (set = new Set()));
      set.add(cb);
      return () => set.delete(cb);
    },
  } satisfies MessageChannel;
  const emit = (type: string, payload: unknown): void => {
    for (const cb of handlers.get(type) ?? []) cb(payload);
  };
  const count = (type: string): number => handlers.get(type)?.size ?? 0;
  return { room, emit, count };
}

function laterState(base: GameState): GameState {
  return { ...base, tick: 7, ticksLeft: base.ticksLeft! - 7, players: base.players.map((p) => ({ ...p, x: p.x + 1 })) };
}

describe('RemoteSession', () => {
  it("part de l'état initial du niveau pour tous les joueurs", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 1, 2);
    expect(s.localPlayer).toBe(1);
    expect(s.state).toEqual(createState(LEVEL, 2, COOP_DEFAULT_TIME_LIMIT_SEC));
  });

  it("un message 'state' met à jour l'état et appelle onChange", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    const cb = vi.fn();
    s.onChange(cb);
    const next = laterState(s.state);
    const msg: StateMessage = { state: next, events: [{ type: 'moved', player: 0 }], acks: [0, 0] };
    emit('state', msg);
    // RTT initial 100 ms → 2 ticks d'avance, sans intention locale : simple avance sans entrée.
    const expected = step(LEVEL, step(LEVEL, next, [null, null]).state, [null, null]).state;
    expect(s.state).toEqual(expected);
    expect(cb).toHaveBeenCalledWith(expected, msg.events, undefined);
  });

  it("spectateur : l'état serveur est montré tel quel (aucune prédiction)", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, -1, 2);
    const next = laterState(s.state);
    emit('state', { state: next, events: [], acks: [0, 0] });
    expect(s.state).toBe(next);
  });

  it("setIntent n'envoie 'intent' que quand la direction change", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    s.setIntent('up');
    s.setIntent('up');
    expect(room.send).toHaveBeenCalledTimes(1);
    expect(room.send).toHaveBeenCalledWith('intent', { dir: 'up', seq: 1 });
    s.setIntent(null);
    expect(room.send).toHaveBeenLastCalledWith('intent', { dir: null, seq: 2 });
    s.setIntent(null);
    expect(room.send).toHaveBeenCalledTimes(2);
  });

  it("les intentions envoyées portent des seq croissants", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    s.setIntent('left');
    s.setIntent('downRight');
    s.setIntent(null);
    const seqs = room.send.mock.calls.map((c) => (c[1] as { seq: number }).seq);
    expect(seqs).toEqual([1, 2, 3]);
  });

  it("restart() envoie 'restartVote'", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    s.restart();
    expect(room.send).toHaveBeenCalledWith('restartVote', {});
  });

  it("après un nouveau 'level', les 'state' suivants sont ignorés (ancienne partie)", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    const cb = vi.fn();
    s.onChange(cb);
    emit('level', { levelId: 'test/coop', playerCount: 2, yourIndex: 0 });
    emit('state', { state: laterState(s.state), events: [], acks: [0, 0] });
    expect(cb).not.toHaveBeenCalled();
    expect(s.serverState.tick).toBe(0);
  });

  it('serverState : le dernier état reçu, sans la prédiction ; now() lit l’horloge de la session', () => {
    let now = 1234;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const next = laterState(s.state);
    emit('state', { state: next, events: [], acks: [0, 0] });
    expect(s.serverState).toBe(next);
    expect(s.state.tick).toBeGreaterThan(next.tick);
    expect(s.now()).toBe(1234);
    now = 2000;
    expect(s.now()).toBe(2000);
  });

  it('les mesures de RTT de plus de 3 s sont oubliées à la mesure suivante', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const base = createState(LEVEL, 2, 180);
    emit('state', { state: base, events: [], acks: [0, 0] });
    // Première mesure : 40 ms.
    s.setIntent('right');
    now += 40;
    emit('state', { state: { ...base, tick: 1 }, events: [], acks: [1, 0] });
    expect(s.rttMs).toBe(40);
    // 4 s plus tard, le réseau s'est dégradé : 200 ms.
    now += 4000;
    s.setIntent(null);
    now += 200;
    emit('state', { state: { ...base, tick: 85 }, events: [], acks: [2, 0] });
    expect(s.rttMs).toBe(200);
  });

  it("une intention envoyée modifie session.state avant toute réponse du serveur", () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    emit('state', { state: createState(LEVEL, 2, 180), events: [], acks: [0, 0] });
    const cb = vi.fn();
    s.onChange(cb);
    expect(s.state.players[0]).toMatchObject({ x: 1, y: 1 });
    s.setIntent('right');
    // Placée au tick qui suit l'horizon : visible dès le prochain tick local.
    now += TICK_MS;
    s.update(TICK_MS);
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("une intention envoyée avant le premier état serveur est rejouée dès qu'il arrive", () => {
    const now = 5000; // horloge déjà avancée (performance.now())
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    s.setIntent('right');
    emit('state', { state: createState(LEVEL, 2, 180), events: [], acks: [0, 0] });
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('update() avance la prédiction d’un tick toutes les TICK_MS (5 au plus par appel)', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const base = createState(LEVEL, 2, 180);
    const at = (tick: number): GameState => ({ ...base, tick });
    // Avant le premier état serveur : aucune prédiction.
    now += TICK_MS * 3;
    s.update(TICK_MS * 3);
    expect(s.state.tick).toBe(0);
    emit('state', { state: at(0), events: [], acks: [0, 0] });
    expect(s.state.tick).toBe(2); // RTT initial 100 ms : 2 ticks d'avance
    now += TICK_MS * 2.5;
    s.update(TICK_MS * 2.5);
    expect(s.state.tick).toBe(4);
    now += TICK_MS / 2;
    s.update(TICK_MS / 2);
    expect(s.state.tick).toBe(5);
    now += 10_000; // onglet en arrière-plan : 5 ticks au plus, le reste est jeté
    s.update(10_000);
    expect(s.state.tick).toBe(10);
    // Un nouvel état serveur ne fait reculer l'horizon que d'un tick à la fois.
    emit('state', { state: at(1), events: [], acks: [0, 0] });
    expect(s.state.tick).toBe(9);
    emit('state', { state: at(2), events: [], acks: [0, 0] });
    expect(s.state.tick).toBe(8);
    // Jamais au-delà de 18 ticks d'avance.
    for (let i = 0; i < 10; i++) {
      now += TICK_MS * 5;
      s.update(TICK_MS * 5);
    }
    expect(s.state.tick).toBe(2 + 18);
  });

  it("un nouvel état serveur recale la prédiction (le serveur l'emporte)", () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    emit('state', { state: createState(LEVEL, 2, 180), events: [], acks: [0, 0] });
    s.setIntent('right');
    now += TICK_MS;
    s.update(TICK_MS);
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
    // Le serveur refuse le pas (joueur bloqué) et l'accuse : la prédiction repart de sa position.
    const base = createState(LEVEL, 2, 180);
    const server: GameState = { ...base, tick: 1, players: base.players.map((p) => ({ ...p })) };
    // Le joueur 2 s'est placé en (2,1), devant la caisse (3,1) : impossible de le pousser.
    server.players[1] = { ...server.players[1]!, x: 2, y: 1 };
    emit('state', { state: server, events: [], acks: [1, 0] });
    expect(s.state.players[0]).toMatchObject({ x: 1, y: 1 });
  });

  it('les intentions accusées ne sont plus rejouées et mesurent le RTT', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    s.setIntent('right'); // seq 1 à t=0
    s.setIntent(null); // seq 2 à t=0
    now = 300;
    // Le serveur a appliqué le pas (seq 1 et 2 accusés).
    const moved = step(LEVEL, createState(LEVEL, 2, 180), ['right', null]).state;
    emit('state', { state: moved, events: [], acks: [2, 0] });
    expect(s.pendingCount).toBe(0);
    expect(s.rttMs).toBe(300);
    // Pas rejoué une seconde fois : le joueur reste à (2,1).
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('RTT : minimum des 8 dernières mesures, sans celles retardées par une recharge', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    expect(s.rttMs).toBe(100); // avant toute mesure
    let state = createState(LEVEL, 2, 180);
    emit('state', { state, events: [], acks: [0, 0] });
    let seq = 0;
    const roundTrip = (dir: 'up' | null, rtt: number): void => {
      s.setIntent(dir);
      seq++;
      now += rtt;
      state = { ...state, tick: state.tick + 1 };
      emit('state', { state, events: [], acks: [seq, 0] });
    };
    roundTrip('up', 120); // contre le mur : pas de déplacement, pas de recharge
    roundTrip(null, 90);
    roundTrip('up', 200);
    expect(s.rttMs).toBe(90);
    for (let i = 0; i < 8; i++) roundTrip(i % 2 === 0 ? null : 'up', 150 + i);
    expect(s.rttMs).toBe(150); // les mesures de 90 et 120 sont sorties de la fenêtre

    // Direction envoyée pendant une recharge prédite : son accusé (et celui des suivantes) est ignoré.
    const busy = { ...state, players: state.players.map((p) => (p.id === 0 ? { ...p, cooldown: 30 } : p)) };
    emit('state', { state: busy, events: [], acks: [seq, 0] });
    s.setIntent('left'); // contre le mur aussi
    s.setIntent(null);
    seq += 2;
    now += 20;
    emit('state', { state: { ...state, tick: state.tick + 5 }, events: [], acks: [seq, 0] });
    expect(s.pendingCount).toBe(0);
    expect(s.rttMs).toBe(150);
  });

  it("update() date le tick prédit de l'instant où l'horizon l'a atteint", () => {
    let now = 1000;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const at: (number | undefined)[] = [];
    emit('state', { state: createState(LEVEL, 2, 180), events: [], acks: [0, 0] });
    s.onChange((_st, _ev, t) => at.push(t));
    expect(s.aheadTicks).toBe(2); // RTT initial 100 ms
    now = 1030;
    s.update(30);
    expect(at).toEqual([]);
    now = 1060; // avance 160 ms : le 3e tick est tombé à 150 ms, soit 10 ms plus tôt
    s.update(30);
    expect(at).toEqual([1050]);
  });

  it('sans avance (RTT court), les états sont datés sur la ligne d’arrivée, sans la gigue', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const base = createState(LEVEL, 2, 180);
    const at: (number | undefined)[] = [];
    s.onChange((_st, _ev, t) => at.push(t));
    for (let tick = 1; tick <= 30; tick++) {
      now = tick * TICK_MS + (tick % 3) * 4; // gigue de 0 à 8 ms
      // L'intention envoyée après l'état précédent (seq = tick - 1) est accusée par celui-ci.
      emit('state', { state: { ...base, tick }, events: [], acks: [tick - 1, 0] });
      now += 1;
      s.setIntent(tick % 2 === 0 ? 'up' : null); // accusé au tick suivant : RTT ≈ 50 ms
    }
    expect(s.aheadTicks).toBe(0);
    // Derniers états : datés de tick × TICK_MS (gigue retirée), pas de leur réception.
    expect(at.slice(-3)).toEqual([28 * TICK_MS, 29 * TICK_MS, 30 * TICK_MS]);
  });

  it("othersView : chaque pas d'un autre joueur glisse comme un pas local, 100 ms plus tard", () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const base = createState(LEVEL, 2, 180);
    const at = (x: number, tick: number): GameState => ({
      ...base,
      tick,
      players: base.players.map((p) => (p.id === 1 ? { ...p, x, lastMove: 'walk' as const } : p)),
    });
    const p2 = base.players[1]!;
    now = 1000;
    emit('state', { state: at(5, 20), events: [], acks: [0, 0] });
    now = 1050;
    emit('state', { state: at(4, 21), events: [], acks: [0, 0] });
    expect(s.othersView(1100)).toEqual([{ id: 1, x: 5, y: p2.y }]);
    expect(s.othersView(1150)).toEqual([{ id: 1, x: 5, y: p2.y }]); // le pas commence
    // À mi-pas (75 ms sur 150) : à mi-chemin, moins la petite réserve de la décélération.
    const g = glideAt({ fromX: 5, fromY: 0, toX: 4, toY: 0, start: 0, duration: moveDurationMs('walk') }, 75).x;
    expect(s.othersView(1225)[0]!.x).toBeCloseTo(g);
    expect(s.othersView(5000)).toEqual([{ id: 1, x: 4, y: p2.y }]);
  });

  it('othersView : marche continue d’un autre joueur à vitesse constante (pas de traversée en un tick)', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const base = createState(LEVEL, 2, 180);
    // Le joueur 2 recule d'une case tous les WALK_TICKS ticks (de x = 30 à x = 10).
    let x = 30;
    const speeds: number[] = [];
    let prev: { t: number; x: number } | null = null;
    for (let tick = 1; tick <= 60; tick++) {
      if (tick % WALK_TICKS === 0 && x > 10) x--;
      const state = { ...base, tick, players: base.players.map((p) => (p.id === 1 ? { ...p, x, lastMove: 'walk' as const } : p)) };
      for (let f = 0; f < 3; f++) {
        now = tick * TICK_MS + f * (TICK_MS / 3) + (f === 0 ? (tick % 4) * 3 : 0); // gigue de réception (0 à 9 ms)
        if (f === 0) emit('state', { state, events: [], acks: [0, 0] });
        const vx = s.othersView(now)[0]!.x;
        if (prev !== null && tick > 15 && tick < 50) speeds.push(((prev.x - vx) / (now - prev.t)) * 1000);
        prev = { t: now, x: vx };
      }
    }
    const target = 1000 / moveDurationMs('walk');
    // Avant : 0 pendant deux ticks sur trois, puis 20 cases/s. Maintenant : régulière.
    for (const v of speeds) expect(Math.abs(v - target) / target).toBeLessThan(0.05);
  });

  it("un 'tick' (rien n'a bougé) avance le temps du dernier état ; ignoré avant le premier état", () => {
    let now = 1000;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const base = createState(LEVEL, 2, 180);
    emit('tick', { tick: 3, ticksLeft: 100, acks: [0, 0] });
    expect(s.serverState.tick).toBe(0);
    emit('state', { state: { ...base, tick: 1 }, events: [], acks: [0, 0] });
    now = 1050;
    emit('tick', { tick: 2, ticksLeft: base.ticksLeft! - 2, acks: [0, 0] });
    expect(s.serverState).toEqual({ ...base, tick: 2, ticksLeft: base.ticksLeft! - 2 });
  });

  it('othersView : des états reçus en rafale (onglet bloqué) se rejouent à leur vitesse, dans l’ordre', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const base = createState(LEVEL, 2, 180);
    const at = (x: number, tick: number): GameState => ({
      ...base,
      tick,
      players: base.players.map((p) => (p.id === 1 ? { ...p, x, lastMove: 'walk' as const } : p)),
    });
    for (let tick = 1; tick <= 10; tick++) {
      now = tick * TICK_MS;
      emit('state', { state: at(2, tick), events: [], acks: [0, 0] });
      s.othersView(now);
    }
    // 300 ms bloqué : 3 pas à droite puis 1 à gauche arrivent d'un coup.
    const xs: Record<number, number> = { 12: 3, 15: 4, 18: 5, 21: 4 };
    let x = 2;
    now = 22 * TICK_MS + 5;
    for (let tick = 11; tick <= 22; tick++) {
      x = xs[tick] ?? x;
      emit('state', { state: at(x, tick), events: [], acks: [0, 0] });
    }
    const walk = 1000 / moveDurationMs('walk');
    let prev = s.othersView(now)[0]!.x;
    let turns = 0;
    let lastDir = 0;
    for (let t = now + 16; t < now + 800; t += 16) {
      const vx = s.othersView(t)[0]!.x;
      const v = ((vx - prev) / 16) * 1000;
      expect(Math.abs(v)).toBeLessThan(walk * 1.25); // avant : 16,6 cases/s
      const dir = Math.sign(Math.round(v * 100));
      if (dir !== 0 && lastDir !== 0 && dir !== lastDir) turns++;
      if (dir !== 0) lastDir = dir;
      prev = vx;
    }
    expect(turns).toBeLessThanOrEqual(1);
    expect(prev).toBe(4);
  });

  it('othersView en spectateur : tous les joueurs', () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, -1, 2, () => 0);
    expect(s.othersView(0).map((p) => p.id)).toEqual([0, 1]);
  });

  it("spectateur (-1) : aucune intention n'est envoyée", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, -1, 2);
    expect(s.spectator).toBe(true);
    s.setIntent('left');
    expect(room.send).not.toHaveBeenCalled();
  });

  it('dispose() se désabonne de la salle et des écouteurs', () => {
    const { room, emit, count } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    const cb = vi.fn();
    s.onChange(cb);
    s.dispose();
    expect(count('state')).toBe(0);
    emit('state', { state: laterState(s.state), events: [] });
    expect(cb).not.toHaveBeenCalled();
  });

  it("ignore un 'state' dont le nombre de joueurs ne correspond pas", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    const before = s.state;
    emit('state', { state: createState(LEVEL, 1, 180), events: [] });
    expect(s.state).toBe(before);
  });
});

// --- Réseau simulé ------------------------------------------------------------------------
// Serveur fidèle à CoopRoom (intention collante, accusés, un tick toutes les TICK_MS), latence
// fixe dans chaque sens, horloge injectée, images client à cadence fixe. Sert à vérifier que le
// joueur local ne revient jamais en arrière et que sa marche reste régulière.

const OPEN = parseLevel(
  'test/open',
  [
    'name: Open',
    'world: classique',
    '---',
    '##############',
    '#@          .#',
    '#            #',
    '#            #',
    '#         $  #',
    '#2           #',
    '##############',
  ].join('\n'),
);

interface Sample {
  t: number;
  x: number;
  y: number;
}

class NetSim {
  now = 0;
  readonly session: RemoteSession;
  /** Cases successives du joueur local dans l'état prédit, avec l'instant du changement. */
  readonly trace: Sample[] = [];
  private readonly c2s: { at: number; msg: { dir: Dir | null; seq: number } }[] = [];
  private readonly s2c: { at: number; msg: StateMessage }[] = [];
  private readonly emit: (type: string, payload: unknown) => void;
  private readonly oneWay: number;
  private state: GameState;
  private held: Dir | null = null;
  private pending: Dir | null = null;
  private pendingSeq = 0;
  private lastSeq = 0;
  private ack = 0;

  constructor(
    rttMs: number,
    private readonly frameMs: number,
  ) {
    this.oneWay = rttMs / 2;
    this.state = createState(OPEN, 2, 180);
    const { room, emit } = fakeRoom();
    room.send.mockImplementation((type, payload) => {
      if (type === 'intent') this.c2s.push({ at: this.now + this.oneWay, msg: payload as { dir: Dir | null; seq: number } });
    });
    this.emit = emit;
    this.session = new RemoteSession(room, OPEN, 0, 2, () => this.now);
    this.session.onChange((st) => this.record(st));
  }

  /** Position du joueur local dans l'état du serveur. */
  get serverPos(): { x: number; y: number } {
    const p = this.state.players[0]!;
    return { x: p.x, y: p.y };
  }

  /** Avance le temps de `ms` millisecondes, à la milliseconde près. */
  run(ms: number): void {
    const end = this.now + ms;
    while (this.now < end) {
      this.now += 1;
      while (this.c2s.length > 0 && this.c2s[0]!.at <= this.now) this.receiveIntent(this.c2s.shift()!.msg);
      if (this.now % TICK_MS === 0) this.tick();
      while (this.s2c.length > 0 && this.s2c[0]!.at <= this.now) this.emit('state', this.s2c.shift()!.msg);
      if (this.now % this.frameMs === 0) this.session.update(this.frameMs);
    }
  }

  /** Début de partie : quelques appuis contre le mur (sans bouger) mesurent le RTT. */
  warmUp(): void {
    this.run(300);
    for (let i = 0; i < 10; i++) {
      this.session.setIntent(i % 2 === 0 ? 'up' : null);
      this.run(56);
    }
    this.session.setIntent(null);
    this.run(400);
  }

  /** Trace à partir de l'instant `t`. */
  since(t: number): Sample[] {
    return this.trace.filter((s) => s.t >= t);
  }

  private record(st: GameState): void {
    const p = st.players[0]!;
    const last = this.trace[this.trace.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) this.trace.push({ t: this.now, x: p.x, y: p.y });
  }

  private receiveIntent(msg: { dir: Dir | null; seq: number }): void {
    if (msg.seq <= this.lastSeq) return;
    this.lastSeq = msg.seq;
    this.held = msg.dir;
    if (msg.dir !== null) {
      this.pending = msg.dir;
      this.pendingSeq = msg.seq;
    }
  }

  private tick(): void {
    const me = this.state.players[0]!;
    const canMove = me.alive && me.cooldown <= 1;
    const intent = this.pending ?? this.held;
    if (canMove) this.pending = null;
    this.state = step(OPEN, this.state, [intent, null]).state;
    this.ack = Math.max(this.ack, this.pending !== null ? this.pendingSeq - 1 : this.lastSeq);
    this.s2c.push({ at: this.now + this.oneWay, msg: { state: this.state, events: [], acks: [this.ack, 0] } });
  }
}

/** Vrai si la suite de valeurs ne décroît jamais. */
function nonDecreasing(values: number[]): boolean {
  return values.every((v, i) => i === 0 || v >= values[i - 1]!);
}

describe('RemoteSession sur réseau simulé', () => {
  const frames = [10, 16];

  it('marcher puis relâcher : le x prédit ne recule jamais (RTT 150 ms)', () => {
    for (const frameMs of frames) {
      for (let hold = 20; hold <= 700; hold += 13) {
        const sim = new NetSim(150, frameMs);
        sim.warmUp();
        const t0 = sim.now;
        sim.session.setIntent('right');
        sim.run(hold);
        sim.session.setIntent(null);
        sim.run(1500);
        const xs = sim.since(t0).map((s) => s.x);
        expect(nonDecreasing(xs), `image ${frameMs} ms, appui ${hold} ms : ${xs.join(',')}`).toBe(true);
        expect(sim.session.state.players[0]).toMatchObject(sim.serverPos);
      }
    }
  });

  it('marcher puis tourner (droite puis bas) : ni x ni y ne reculent (RTT 150 ms)', () => {
    for (const frameMs of frames) {
      for (let hold = 20; hold <= 700; hold += 13) {
        const sim = new NetSim(150, frameMs);
        sim.warmUp();
        const t0 = sim.now;
        sim.session.setIntent('right');
        sim.run(hold);
        sim.session.setIntent('down');
        sim.run(250);
        sim.session.setIntent(null);
        sim.run(1500);
        const trace = sim.since(t0);
        const label = `image ${frameMs} ms, appui ${hold} ms : ${trace.map((s) => `${s.x},${s.y}`).join(' ')}`;
        expect(nonDecreasing(trace.map((s) => s.x)), label).toBe(true);
        expect(nonDecreasing(trace.map((s) => s.y)), label).toBe(true);
        expect(sim.session.state.players[0], label).toMatchObject(sim.serverPos);
      }
    }
  });

  it('RTT 300 ms : un appui bref montre un seul pas, tout de suite', () => {
    for (const frameMs of frames) {
      for (let hold = 10; hold <= 120; hold += 11) {
        const sim = new NetSim(300, frameMs);
        sim.warmUp();
        const x0 = sim.session.state.players[0]!.x;
        const pressedAt = sim.now;
        sim.session.setIntent('right');
        sim.run(hold);
        sim.session.setIntent(null);
        sim.run(2000);
        const moves = sim.trace.filter((s) => s.t > pressedAt);
        const label = `image ${frameMs} ms, appui ${hold} ms : ${moves.map((s) => `${s.t}:${s.x}`).join(' ')}`;
        expect(moves.map((s) => s.x), label).toEqual([x0 + 1]);
        expect(moves[0]!.t - pressedAt, label).toBeLessThanOrEqual(TICK_MS + frameMs);
        expect(sim.serverPos.x, label).toBe(x0 + 1);
      }
    }
  });

  it('marche continue (RTT 150 ms, sans mesure préalable) : WALK_TICKS ticks entre deux pas', () => {
    // Le cas du rapport de revue : avant, le deuxième pas arrivait ~RTT/2 trop tard.
    for (const frameMs of frames) {
      const sim = new NetSim(150, frameMs);
      sim.run(600);
      const pressedAt = sim.now;
      sim.session.setIntent('right');
      sim.run(1300);
      const times = sim.trace.filter((s) => s.t > pressedAt).map((s) => s.t);
      const gaps = times.slice(1).map((t, i) => t - times[i]!);
      const label = `image ${frameMs} ms : ${times.join(',')}`;
      expect(times.length, label).toBeGreaterThanOrEqual(7);
      expect(times[0]! - pressedAt, label).toBeLessThanOrEqual(TICK_MS + frameMs);
      for (const g of gaps) expect(Math.abs(g - WALK_TICKS * TICK_MS), label).toBeLessThanOrEqual(frameMs);
    }
  });

  it('marche continue, toutes phases (RTT 60, 150, 300 ms) : cadence régulière après le premier pas', () => {
    for (const rtt of [60, 150, 300]) {
      for (let phase = 0; phase < TICK_MS; phase += 7) {
        const sim = new NetSim(rtt, 10);
        sim.run(phase);
        sim.warmUp();
        const pressedAt = sim.now;
        sim.session.setIntent('right');
        sim.run(1300);
        const trace = sim.trace.filter((s) => s.t > pressedAt);
        const times = trace.map((s) => s.t);
        const gaps = times.slice(1).map((t, i) => t - times[i]!);
        const label = `RTT ${rtt}, phase ${phase} : ${trace.map((s) => `${s.t}:${s.x}`).join(' ')}`;
        expect(nonDecreasing(trace.map((s) => s.x)), label).toBe(true);
        expect(times[0]! - pressedAt, label).toBeLessThanOrEqual(TICK_MS + 10);
        // Le premier écart peut différer d'un tick quand l'appui tombe dans l'incertitude de
        // phase (quelques ms par tick) ; ensuite la marche suit exactement le serveur.
        expect(Math.abs(gaps[0]! - WALK_TICKS * TICK_MS), label).toBeLessThanOrEqual(TICK_MS);
        expect(gaps.slice(1).every((g) => g === WALK_TICKS * TICK_MS), label).toBe(true);
      }
    }
  });
});

describe('RemoteSession : pouvoirs', () => {
  // Joueur 1 en (3,1), regard à droite vers la caisse (4,1) ; joueur 2 en bas à gauche.
  const POWERS = parseLevel(
    'test/pouvoirs',
    ['name: P', 'world: classique', 'powers: aimant=2', '---', '########', '#  @$ .#', '#2     #', '########'].join('\n'),
  );
  const start = (): GameState => {
    const s = createState(POWERS, 2, 180, ['aimant']);
    return { ...s, players: s.players.map((p) => (p.id === 0 ? { ...p, facing: 'right' as const } : p)) };
  };

  it("l'état de départ a les charges des pouvoirs de la partie", () => {
    const { room } = fakeRoom();
    expect(new RemoteSession(room, POWERS, 0, 2).state.players[0]!.charges.aimant).toBe(0);
    const s = new RemoteSession(room, POWERS, 0, 2, undefined, 180, ['aimant']);
    expect(s.state).toEqual(createState(POWERS, 2, 180, ['aimant']));
  });

  it('usePower envoie le pouvoir (avec la direction maintenue), à chaque appel', () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, POWERS, 0, 2);
    s.setIntent('up');
    s.usePower('aimant');
    s.usePower('aimant');
    expect(room.send.mock.calls.map((c) => c[1])).toEqual([
      { dir: 'up', seq: 1 },
      { dir: 'up', power: 'aimant', seq: 2 },
      { dir: 'up', power: 'aimant', seq: 3 },
    ]);
    // Le pouvoir ne compte pas comme un changement de direction.
    s.setIntent('up');
    expect(room.send).toHaveBeenCalledTimes(3);
    const spectator = fakeRoom();
    new RemoteSession(spectator.room, POWERS, -1, 2).usePower('aimant');
    expect(spectator.room.send).not.toHaveBeenCalled();
  });

  it('le pouvoir est prédit tout de suite, puis jamais rejoué une fois accusé', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, POWERS, 0, 2, () => now, 180, ['aimant']);
    emit('state', { state: start(), events: [], acks: [0, 0] });
    s.usePower('aimant'); // seq 1
    now += TICK_MS * 3;
    s.update(TICK_MS * 3);
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
    expect(s.state.players[0]!.charges.aimant).toBe(1);
    // Le serveur l'a appliqué et accusé : la prédiction repart de là sans le rejouer.
    const used = step(POWERS, start(), [null, null], ['aimant', null]).state;
    emit('state', { state: used, events: [], acks: [1, 0] });
    expect(s.pendingCount).toBe(0);
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
    expect(s.state.players[0]!.charges.aimant).toBe(1);
    expect(s.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
  });
});
