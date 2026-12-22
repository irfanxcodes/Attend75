function safeNumber(value) {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : 0
}

// Returns null when the planned total is unknown, so callers do not mistake
// "unknown" for "no classes left" (which capped "to attend" at 0).
function deriveClassesLeft(subject) {
  const { remainingClasses } = subject
  if (remainingClasses !== null && remainingClasses !== undefined && remainingClasses !== '') {
    const explicitRemaining = Number(remainingClasses)
    if (Number.isFinite(explicitRemaining)) {
      return Math.max(0, explicitRemaining)
    }
  }
  const totalSessions = Number(subject.totalSessions)
  if (Number.isFinite(totalSessions) && totalSessions > 0) {
    return Math.max(0, totalSessions - safeNumber(subject.totalClasses))
  }
  return null
}

function isKnown(value) {
  return value !== null && value !== undefined && Number.isFinite(Number(value))
}

// Returns the unrounded percentage so safe/at-risk checks (percentage >= target) are exact.
// Use formatPercentage() for display. Multiplying before dividing keeps exact ratios exact
// (e.g. 57/100 is 57, not 56.99999999999999).
export function calculateAttendancePercentage(attendedClasses, totalClasses) {
  const attended = safeNumber(attendedClasses)
  const total = safeNumber(totalClasses)

  if (total <= 0) {
    return 0
  }

  return (attended * 100) / total
}

// Display a percentage with 1 decimal (74.5%), dropping a trailing .0 (75%).
export function formatPercentage(value) {
  const rounded = Math.round(safeNumber(value) * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`
}

export function enrichSubjectsWithPercentage(subjects = []) {
  return subjects.map((subject) => ({
    ...subject,
    percentage: calculateAttendancePercentage(subject.attendedClasses, subject.totalClasses),
    classesLeft: deriveClassesLeft(subject),
  }))
}

export function calculateOverallAttendance(subjects = []) {
  const totals = subjects.reduce(
    (accumulator, subject) => {
      return {
        attended: accumulator.attended + safeNumber(subject.attendedClasses),
        total: accumulator.total + safeNumber(subject.totalClasses),
        classesLeft: accumulator.classesLeft + safeNumber(subject.classesLeft),
        classesLeftKnown: accumulator.classesLeftKnown && isKnown(subject.classesLeft),
      }
    },
    { attended: 0, total: 0, classesLeft: 0, classesLeftKnown: true },
  )

  return {
    attended: totals.attended,
    total: totals.total,
    // null when any subject's planned total is unknown
    classesLeft: totals.classesLeftKnown ? totals.classesLeft : null,
    percentage: calculateAttendancePercentage(totals.attended, totals.total),
  }
}

export function calculateClassesToAttend(attendedClasses, totalClasses, targetPercentage, classesLeft = 0) {
  const attended = safeNumber(attendedClasses)
  const conducted = safeNumber(totalClasses)
  const target = safeNumber(targetPercentage) / 100
  if (target <= 0 || target >= 1) return 0
  if (conducted <= 0) return 0

  // "How many consecutive classes must I attend to reach target% of conducted?"
  // (attended + x) / (conducted + x) = target
  // → x = (target * conducted - attended) / (1 - target)
  // This answers the student's real question: attend X more in a row → your % hits target
  const needed = (target * conducted - attended) / (1 - target)

  // If already at or above target, no classes needed
  if (needed <= 0) return 0

  // Cap at classesLeft (can't attend more than what remains). Skip the cap when
  // the number of remaining classes is unknown.
  if (!isKnown(classesLeft)) return Math.ceil(needed)
  return Math.min(safeNumber(classesLeft), Math.ceil(needed))
}

export function calculateClassesCanMiss(attendedClasses, totalClasses, targetPercentage, classesLeft = 0) {
  const attended = safeNumber(attendedClasses)
  const conducted = safeNumber(totalClasses)
  const left = safeNumber(classesLeft)
  const target = safeNumber(targetPercentage) / 100

  if (target <= 0) return 0
  if (conducted <= 0) return 0

  // "How many of the upcoming classes can I skip while staying at ≥ target%?"
  // After skipping x and attending rest: (attended + left - x) / (conducted + left) >= target
  // → x <= attended + left - target * (conducted + left)
  const total = conducted + left
  const canMiss = Math.floor(attended + left - target * total)
  return Math.max(0, canMiss)
}

export function calculatePrediction(subjects = [], targetPercentage = 75) {
  const overall = calculateOverallAttendance(subjects)

  return {
    target: targetPercentage,
    toAttend: calculateClassesToAttend(overall.attended, overall.total, targetPercentage, overall.classesLeft),
    canMiss: calculateClassesCanMiss(overall.attended, overall.total, targetPercentage, overall.classesLeft),
  }
}

export function calculatePredictionFeasibility(subjects = [], targetPercentage = 75, backendFeasibility = null) {
  const fromBackend = backendFeasibility?.overall
  const backendMax = Number(fromBackend?.max_possible_percentage)

  if (Number.isFinite(backendMax)) {
    return {
      isTargetAchievable: targetPercentage <= backendMax,
      maxPossiblePercentage: Number(backendMax.toFixed(2)),
    }
  }

  const totals = subjects.reduce(
    (accumulator, subject) => {
      const attended = safeNumber(subject.attendedClasses)
      const sessions = safeNumber(subject.totalClasses)
      const totalSessions = safeNumber(subject.totalSessions)

      return {
        attended: accumulator.attended + attended,
        sessions: accumulator.sessions + sessions,
        totalSessions: accumulator.totalSessions + (totalSessions > 0 ? totalSessions : 0),
        hasMissingTotals: accumulator.hasMissingTotals || totalSessions <= 0,
      }
    },
    { attended: 0, sessions: 0, totalSessions: 0, hasMissingTotals: false },
  )

  if (totals.hasMissingTotals || totals.totalSessions <= 0) {
    return {
      isTargetAchievable: true,
      maxPossiblePercentage: null,
    }
  }

  const remaining = Math.max(totals.totalSessions - totals.sessions, 0)
  const maxPossible = ((totals.attended + remaining) * 100) / totals.totalSessions
  const roundedMax = Number(maxPossible.toFixed(2))

  return {
    // Compare the unrounded value; the rounded one is for display only
    isTargetAchievable: targetPercentage <= maxPossible,
    maxPossiblePercentage: roundedMax,
  }
}

export function mapHistoryTrend(historyItems = []) {
  return historyItems.map((item) => {
    const total = safeNumber(item.presentCount) + safeNumber(item.absentCount)
    const value = total > 0 ? Math.round((safeNumber(item.presentCount) / total) * 100) : 0

    return {
      ...item,
      total,
      attendanceRate: value,
    }
  })
}
