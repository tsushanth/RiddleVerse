import TutorialPlayer from './TutorialPlayer'
import { getTutorial } from './tutorialData'

// Loaded on demand (React.lazy in TutorialHelp) so the signed-in app's main bundle does not carry the tutorial data.
export default function TutorialModal({ slug, onClose }) {
  const tutorial = getTutorial(slug)
  return tutorial ? <TutorialPlayer tutorial={tutorial} onClose={onClose} /> : null
}
