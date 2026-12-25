import { useScrollToHash } from '../lib/useScrollToHash'
import { SiteFooter } from '../shell/SiteFooter'
import { Ending, Faq } from './Ending'
import { Pipeline } from './Pipeline'
import { Quiz } from './Quiz'
import { Race } from './Race'
import { Replay } from './Replay'
import { Results } from './Results'
import { Story } from './Story'
import { Tour } from './Tour'
import './landing.css'
import './sections.css'

export default function LandingPage() {
  useScrollToHash()

  return (
    <>
      <Story />
      <div className="paper">
        <Quiz />
      </div>
      <Replay />
      <div className="paper paper-flat">
        <Results />
      </div>
      <Pipeline />
      <div className="paper">
        <Race />
        <Tour />
        <Faq />
      </div>
      <Ending />
      <SiteFooter />
    </>
  )
}
