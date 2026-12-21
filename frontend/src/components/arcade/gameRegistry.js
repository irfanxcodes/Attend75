import { lazy } from 'react'
import PacmanGame from './games/PacmanGame'

const gameRegistry = {
  city: {
    slug: 'city',
    title: 'City Clash',
    description: "Rule Hyderabad's cafés, food spots and sights by visiting them most.",
    thumbnail: null,
    selfManaged: true, // full-screen map with its own HUD, sheets and celebrations
    leaderboard: false, // ranks come from /city/state, not the score leaderboard
    badge: 'New · Hyderabad',
    component: lazy(() => import('./games/CityClashGame')),
  },
  flappy: {
    slug: 'flappy',
    title: 'Flappy Bird',
    description: 'Tap to fly through pipes!',
    thumbnail: '/assets/arcade/flappy-thumb.webp',
    maxScore: 999,
    selfManaged: true, // game handles its own UI (title, game-over, score, sound, pause)
    component: lazy(() => import('./games/FlappyGame')),
  },
  pacman: {
    slug: 'pacman',
    title: 'Pac-Man',
    description: 'Eat all dots and avoid the ghosts!',
    thumbnail: '/assets/arcade/pacman-thumb.webp',
    maxScore: 999999,
    // Pac-Man is tiny and is the game most affected by a nested lazy-load
    // waterfall. Load it with the Arcade screen so Play opens immediately.
    component: PacmanGame,
  },
  stack: {
    slug: 'stack',
    title: 'Stack Tower',
    description: 'Tap to stack blocks and build tall!',
    thumbnail: '/assets/arcade/stack-thumb.webp',
    maxScore: 200,
    selfManaged: true,
    component: lazy(() => import('./games/StackGame')),
  },
  geodash: {
    slug: 'geodash',
    title: 'Geometry Dash',
    description: 'Jump and fly through obstacles!',
    thumbnail: '/assets/arcade/geodash-thumb.webp',
    maxScore: 9999,
    selfManaged: true, // game handles its own modal
    component: lazy(() => import('./games/GeodashGame')),
  },
  snake: {
    slug: 'snake',
    title: 'Snake',
    description: 'Eat food, grow longer, don\'t hit yourself!',
    thumbnail: '/assets/arcade/snake-thumb.webp',
    maxScore: 9999,
    selfManaged: true,
    component: lazy(() => import('./games/SnakeGame')),
  },
  higherorlower: {
    slug: 'higherorlower',
    title: 'Higher or Lower',
    description: 'Guess which has more — countries, movies, Pokémon and more!',
    thumbnail: '/assets/arcade/higherorlower-thumb.svg',
    maxScore: 9999,
    selfManaged: true, // owns its own top-bar, category picker, and game-over overlay
    component: lazy(() => import('./games/HigherOrLowerGame')),
  },
}

export default gameRegistry
