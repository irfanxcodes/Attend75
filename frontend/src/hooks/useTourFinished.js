import { useEffect, useState } from 'react'
import { isTourActive, subscribe } from '../pwa/attentionQueue'
import { isWalkthroughDone } from '../pwa/installCoordinator'

/** The first-run tour (and its quiet gap) is over, so a banner won't talk over it. */
export default function useTourFinished() {
  const [finished, setFinished] = useState(() => isWalkthroughDone() && !isTourActive())
  useEffect(() => subscribe(() => setFinished(isWalkthroughDone() && !isTourActive())), [])
  return finished
}
