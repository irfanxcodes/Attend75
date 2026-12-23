/**
 * Pac-Man state changes. What each one keeps decides whether a score can ever
 * be saved, so they are kept apart:
 *
 * - a new game starts with 3 lives, level 1 and the starting score,
 * - losing a life puts Pac-Man and the ghosts back at the start but keeps the
 *   maze, the score, the lives left and the level,
 * - clearing the maze keeps the score and the lives and starts the next level.
 */
const GHOST_COLOURS = ['#ff3b3b', '#ff9be8', '#3be8ff', '#ffb347']

/** Pac-Man and the ghosts at their starting places, with no power pellet active. */
export function startingPositions() {
  return {
    pac: { tx: 13, ty: 23, dx: -1, dy: 0, p: 0, qx: -1, qy: 0, ang: Math.PI },
    ghosts: [
      { id: 0, col: GHOST_COLOURS[0], tx: 13, ty: 11, dx: -1, dy: 0, p: 0, mode: 'normal', wait: 0 },
      { id: 1, col: GHOST_COLOURS[1], tx: 13, ty: 14, dx: 0, dy: 0, p: 0, mode: 'wait', wait: 1.5 },
      { id: 2, col: GHOST_COLOURS[2], tx: 11, ty: 14, dx: 0, dy: 0, p: 0, mode: 'wait', wait: 4 },
      { id: 3, col: GHOST_COLOURS[3], tx: 16, ty: 14, dx: 0, dy: 0, p: 0, mode: 'wait', wait: 7 },
    ],
    pw: 0,
    pwMax: 6,
    modeT: 0,
    combo: 0,
    stT: 0,
    pops: [],
  }
}

/** A brand new game. `maze` is { M, D, left }. */
export function newGame(maze, startScore = 0) {
  return { ...maze, score: startScore, lives: 3, level: 1, anim: 0, ...startingPositions() }
}

/** Pac-Man was caught and has lives left: same maze, score and level. */
export function afterLifeLost(state) {
  return { ...state, ...startingPositions() }
}

/** Every dot was eaten: a fresh maze, one level up, with the score and lives kept. */
export function afterMazeCleared(state, maze) {
  return { ...state, ...maze, level: state.level + 1, ...startingPositions() }
}
