// Bunky's first-run lines, built from the student's own attendance.
// Pure data so it can be tested without rendering.

const fmt = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0%'
  return `${Number.isInteger(n) ? n : n.toFixed(1)}%`
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 'es'}`

/**
 * @param {object} data
 * @param {number} data.overall    overall attendance %
 * @param {number} data.target     the student's target %
 * @param {number} data.canMiss    classes they can still miss
 * @param {number} data.toAttend   classes needed to reach the target
 * @param {{ name: string, percentage: number } | null} data.riskiest  lowest subject
 * @param {boolean} data.isDesktop
 * @returns {{ id: string, target: string|null, mood: 'happy'|'worried'|'party'|'wave', title: string, text: string }[]}
 */
export function buildBunkySteps({ overall = 0, target = 75, canMiss = 0, toAttend = 0, riskiest = null, isDesktop = false }) {
  const safe = Number(overall) >= Number(target)
  const t = (mobile, desktop) => (isDesktop ? desktop : mobile)

  const steps = [
    {
      id: 'hello',
      target: null,
      mood: 'wave',
      title: "Hey! I'm Bunky",
      text: "I keep an eye on your attendance so you don't have to.",
    },
    {
      id: 'overall',
      target: t('[data-walkthrough="attendance-ring"]', '[data-walkthrough="desktop-attendance-ring"]'),
      mood: safe ? 'happy' : 'worried',
      title: safe ? `${fmt(overall)}! You're safe 😎` : `${fmt(overall)}… below ${target}% 😬`,
      text: safe
        ? (canMiss > 0 ? `You can skip ${plural(canMiss, 'class')} and still stay above ${target}%.` : `Right on the line. Don't skip the next one!`)
        : `Attend the next ${plural(Math.max(1, toAttend), 'class')} to get back to ${target}%.`,
    },
    {
      id: 'semester',
      target: t('[data-walkthrough="semester-selector"]', '[data-walkthrough="desktop-semester-selector"]'),
      mood: 'happy',
      title: 'Switch semesters up here',
      text: 'Old semesters keep their attendance and marks.',
    },
  ]

  if (!isDesktop) {
    steps.push({
      id: 'target',
      target: '[data-walkthrough="target-card"]',
      mood: 'happy',
      title: `Need more than ${target}%?`,
      text: 'Set your own target here. Every number updates.',
    })
  }

  if (riskiest && Number.isFinite(Number(riskiest.percentage))) {
    const risky = Number(riskiest.percentage) < Number(target)
    steps.push({
      id: 'subjects',
      target: t('[data-walkthrough="subjects-list"]', '[data-walkthrough="desktop-subjects-list"]'),
      mood: risky ? 'worried' : 'happy',
      title: risky ? `${riskiest.name} is at ${fmt(riskiest.percentage)}… 👀` : 'Every subject looks fine 👌',
      text: risky ? "Riskiest subjects sit on top. I'd go to that class next." : 'Riskiest subjects always sit on top. Tap one for details.',
    })
  }

  steps.push(
    {
      id: 'tabs',
      target: t('[data-walkthrough^="nav-"]', '[data-walkthrough^="sidebar-"]'),
      mood: 'happy',
      title: t('Everything else lives down here', 'Everything else lives here'),
      text: 'History, Notices (with your exam seat), Marks and StudyMe.',
    },
    {
      id: 'bye',
      target: null,
      mood: 'party',
      title: "That's it. You're all set! 🎉",
      text: "I'll remind you before classes you shouldn't skip.",
    },
  )
  return steps
}
