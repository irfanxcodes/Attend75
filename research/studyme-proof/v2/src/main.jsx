/* eslint-disable react-refresh/only-export-components */
import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { chapterRoute, npvRows, properties, stages, techniques } from './content'
import './styles.css'

const Arrow = () => <span aria-hidden="true" className="arrow">→</span>
const Page = ({ children }) => <span className="source-page">p.{children}</span>

function MathMarkup({ math, displayMode }) {
  const markup = useMemo(
    () => katex.renderToString(math, { displayMode, throwOnError: true, output: 'htmlAndMathml' }),
    [math, displayMode],
  )
  const Tag = displayMode ? 'div' : 'span'
  return <Tag className={displayMode ? 'math-block' : 'math-inline'} dangerouslySetInnerHTML={{ __html: markup }} />
}

const BlockMath = ({ math }) => <MathMarkup math={math} displayMode />
const InlineMath = ({ math }) => <MathMarkup math={math} displayMode={false} />

function App() {
  const [view, setView] = useState('map')
  const [lesson, setLesson] = useState('decision')

  const openLesson = (id) => {
    setLesson(id)
    setView('lesson')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  return (
    <div className="app-shell">
      <header className="global-header">
        <button className="brand" onClick={() => setView('map')} aria-label="Open chapter map">S<span>:</span>M</button>
        <div>
          <p>StudyMe proof v2</p>
          <strong>Group Theory & Process</strong>
        </div>
        <span className="proof-dot" title="Private proof" />
      </header>

      <AnimatePresence mode="wait">
        {view === 'map' && <ChapterMap key="map" onOpen={openLesson} />}
        {view === 'lesson' && <Lesson key={lesson} lesson={lesson} onBack={() => setView('map')} onOpen={openLesson} />}
        {view === 'npv' && <NpvLesson key="npv" />}
      </AnimatePresence>

      <nav className="bottom-nav" aria-label="Proof views">
        <button className={view === 'map' ? 'active' : ''} onClick={() => setView('map')}><span>⌘</span>Map</button>
        <button className={view === 'lesson' ? 'active' : ''} onClick={() => { setLesson('decision'); setView('lesson') }}><span>◎</span>Theory</button>
        <button className={view === 'npv' ? 'active' : ''} onClick={() => setView('npv')}><span>∑</span>Numerical</button>
      </nav>
    </div>
  )
}

function ChapterMap({ onOpen }) {
  return (
    <Motion.main className="screen map-screen" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <section className="map-intro">
        <div className="overline">Chapter 5 · 21 source slides</div>
        <h1>See the whole chapter<br /><em>before you start.</em></h1>
        <p>Follow the lecturer’s order. Larger stops contain more source detail.</p>
      </section>

      <div className="route-key"><i className="key-small" /> quick idea <i className="key-large" /> deeper section</div>

      <ol className="chapter-route">
        {chapterRoute.map((section, index) => (
          <Motion.li key={section.id} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: index * .05 }}>
            <button onClick={() => onOpen(section.lesson)} className={`route-row depth-${section.depth}`}>
              <span className="route-track"><i>{section.number}</i></span>
              <span className="route-copy">
                <span className="route-meta"><Page>{section.pages}</Page></span>
                <strong>{section.title}</strong>
                <small>{section.line}</small>
              </span>
              <span className="route-go">›</span>
            </button>
          </Motion.li>
        ))}
      </ol>
      <p className="source-note">Every stop comes from the PPT. No extra topics were added.</p>
    </Motion.main>
  )
}

const lessonOrder = ['groups', 'development', 'properties', 'decision', 'case']
const lessonTitles = {
  groups: 'Groups', development: 'How groups develop', properties: 'What shapes a group', decision: 'How groups make decisions', case: '2018 Google Walkouts',
}

function Lesson({ lesson, onBack, onOpen }) {
  const index = lessonOrder.indexOf(lesson)
  const next = lessonOrder[index + 1]
  return (
    <Motion.main className="screen lesson-screen" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
      <div className="lesson-toolbar">
        <button onClick={onBack}>‹ <span>Chapter map</span></button>
        <span>{index + 1} / {lessonOrder.length}</span>
      </div>
      {lesson === 'groups' && <GroupsLesson />}
      {lesson === 'development' && <DevelopmentLesson />}
      {lesson === 'properties' && <PropertiesLesson />}
      {lesson === 'decision' && <DecisionLesson />}
      {lesson === 'case' && <CaseLesson />}
      {next && <button className="next-lesson" onClick={() => onOpen(next)}>Next: {lessonTitles[next]} <Arrow /></button>}
    </Motion.main>
  )
}

function TopicHeader({ kicker, title, pages, children }) {
  return <section className="topic-header"><div className="overline">{kicker} · <Page>{pages}</Page></div><h1>{title}</h1>{children}</section>
}

function GroupsLesson() {
  return <>
    <TopicHeader kicker="Start here" title="What is a group?" pages="2">
      <p className="big-idea">Two or more people who interact, depend on one another, and come together for a shared objective.</p>
    </TopicHeader>
    <div className="branch-head"><span>GROUP</span><i /><i /></div>
    <section className="two-branches">
      <article><b>Formal</b><p>Defined by the organisation’s structure. Work assignments and expected behaviour are directed toward organisational goals.</p></article>
      <article><b>Informal</b><p>Not formally structured. It forms naturally at work because people need social contact.</p></article>
    </section>
  </>
}

function DevelopmentLesson() {
  const [open, setOpen] = useState(0)
  return <>
    <TopicHeader kicker="A five-stage process" title="How a group develops" pages="3–5">
      <p className="big-idea">The source follows a group from uncertainty, through conflict and shared expectations, to task performance and closure.</p>
    </TopicHeader>
    <div className="stage-strip" aria-label="Five stages">{stages.map((s, i) => <button key={s.name} onClick={() => setOpen(i)} className={open === i ? 'active' : ''}><i>{i + 1}</i><span>{s.name}</span></button>)}</div>
    <AnimatePresence mode="wait"><Motion.section key={open} className="stage-focus" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}>
      <div className="stage-number">0{open + 1}</div><div><div className="section-label"><Page>{stages[open].page}</Page></div><h2>{stages[open].name}</h2><p>{stages[open].short}</p>{stages[open].done && <p className="completion"><b>Stage completes when:</b> {stages[open].done}</p>}</div>
    </Motion.section></AnimatePresence>
    <div className="flow-caption">Tap each stage. The order stays exactly as shown in the PPT.</div>
  </>
}

function PropertiesLesson() {
  const [open, setOpen] = useState(0)
  return <>
    <TopicHeader kicker="Five group properties" title="What shapes a group" pages="7–13">
      <p className="big-idea">A group is shaped by what members are expected to do, the standards they share, their rank, the group’s size, and how strongly they want to stay together.</p>
    </TopicHeader>
    <div className="property-list">{properties.map((item, i) => <article key={item.name} className={open === i ? 'open' : ''}>
      <button onClick={() => setOpen(open === i ? -1 : i)}><span>0{i + 1}</span><strong>{item.name}</strong><Page>{item.page}</Page><i>{open === i ? '−' : '+'}</i></button>
      <AnimatePresence initial={false}>{open === i && <Motion.div className="property-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}><p>{item.one}</p><ul>{item.points.map(point => <li key={point}>{point}</li>)}</ul></Motion.div>}</AnimatePresence>
    </article>)}</div>
  </>
}

function DecisionLesson() {
  const [technique, setTechnique] = useState(0)
  return <>
    <TopicHeader kicker="Meaning → methods → effects" title="How groups make decisions" pages="14–19" />
    <div className="lesson-path"><span className="active">Meaning</span><i /><span>Trade-offs</span><i /><span>5 techniques</span><i /><span>Effects</span></div>

    <section className="decision-mechanism section-block">
      <div className="section-heading"><span>01</span><div><small><Page>15</Page></small><h2>One choice, made together</h2></div></div>
      <div className="mechanism-visual"><div className="people"><i /><i /><i /><small>Individuals</small></div><Arrow /><div className="alternatives"><i>A</i><i>B</i><i>C</i><small>choose together</small></div><Arrow /><div className="one-choice"><i>✓</i><small>group decision</small></div></div>
      <p>The choice is no longer attributable to any single member.</p>
    </section>

    <section className="section-block">
      <div className="section-heading"><span>02</span><div><small><Page>15</Page> <Page>16</Page></small><h2>What the group gains — and risks</h2></div></div>
      <div className="trade-table"><div className="trade-head good">Strengths</div><div className="trade-head risk">Weaknesses</div>
        <div>More complete information and knowledge</div><div>Time consuming</div>
        <div>Diverse views</div><div>Conformity pressure</div>
        <div>Acceptance of the solution</div><div>One member may dominate</div>
      </div>
    </section>

    <section className="section-block techniques-block">
      <div className="section-heading"><span>03</span><div><small><Page>17</Page></small><h2>Five ways to reach a decision</h2><p>These are five techniques, not five steps of brainstorming.</p></div></div>
      <div className="tech-tabs" role="tablist">{techniques.map((item, i) => <button key={item.name} onClick={() => setTechnique(i)} className={technique === i ? 'active' : ''}>{i + 1}</button>)}</div>
      <AnimatePresence mode="wait"><Motion.div className="technique-focus" key={technique} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
        <h3>{techniques[technique].name}</h3>
        <div className="micro-flow">{techniques[technique].flow.map((step, i) => <div key={step}><span>{step}</span>{i < techniques[technique].flow.length - 1 && <Arrow />}</div>)}</div>
      </Motion.div></AnimatePresence>
      <div className="tech-names">{techniques.map((item, i) => <button className={technique === i ? 'active' : ''} onClick={() => setTechnique(i)} key={item.name}>{item.name}</button>)}</div>
    </section>

    <section className="section-block">
      <div className="section-heading"><span>04</span><div><small><Page>18</Page> <Page>19</Page></small><h2>What discussion can change</h2></div></div>
      <div className="effect-flow"><article><b>Groupthink</b><div><span>Conformity pressure</span><Arrow /><span>Minority views are not critically appraised</span><Arrow /><span>Performance can suffer</span></div></article>
      <article><b>Group shift</b><div><span>Initial preferences</span><Arrow /><span>Group discussion</span><Arrow /><span>More extreme caution or risk</span></div><small>May lead to group polarization.</small></article></div>
    </section>
  </>
}

function CaseLesson() {
  return <>
    <TopicHeader kicker="Source case" title="2018 Google Walkouts" pages="20–21"><p className="big-idea">The PPT closes with the events of the worldwide Google employee walkout.</p></TopicHeader>
    <div className="case-timeline"><article><i>1</i><div><b>What happened</b><p>On November 1, 2018, more than 20,000 Google employees joined a worldwide walkout.</p></div></article><article><i>2</i><div><b>What they protested</b><p>Google’s handling of sexual-harassment cases and other grievances, following a report about executive severance packages.</p></div></article><article><i>3</i><div><b>How it unfolded</b><p>The walkout was organised in under three days and lasted about half an hour.</p></div></article></div>
    <p className="source-note">The PPT presents the case but does not explicitly assign it to one particular chapter concept.</p>
  </>
}

function NpvLesson() {
  const [year, setYear] = useState(0)
  const [showSource, setShowSource] = useState(false)
  const [showSum, setShowSum] = useState(false)
  const row = npvRows[year]
  const flows = ['−₹10,00,000', '₹2,00,000', '₹2,00,000', '₹3,00,000', '₹3,00,000', '₹3,50,000']
  return <Motion.main className="screen npv-screen" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
    <TopicHeader kicker="One method · three steps" title="Calculate Net Present Value" pages="591–597">
      <p className="big-idea">NPV is the sum of the present values of all project cash inflows and outflows.</p>
    </TopicHeader>

    <section className="question-panel">
      <div className="question-top"><span>QUESTION FROM THE PPT</span><button onClick={() => setShowSource(true)}>Source check ⚠</button></div>
      <h2>Calculate the NPV. Should this project be accepted?</h2>
      <div className="given-grid"><div><small>Investment used</small><b>₹10,00,000</b></div><div><small>Discount rate</small><b>10%</b></div></div>
      <div className="cash-timeline">{flows.map((flow, i) => <div key={i} className={i === 0 ? 'outflow' : 'inflow'}><small>Y{i}</small><i>{i === 0 ? '↓' : '↑'}</i><b>{flow}</b></div>)}</div>
    </section>

    <section className="formula-panel">
      <div className="section-heading"><span>ƒ</span><div><small><Page>591</Page></small><h2>The rule</h2></div></div>
      <BlockMath math={'\\mathrm{NPV}=\\sum_{t=1}^{n}\\frac{CF_t}{(1+r)^t}-I_0'} />
      <div className="formula-key"><span><b>CFₜ</b> cash flow</span><span><b>r</b> discount rate</span><span><b>t</b> year</span><span><b>I₀</b> investment</span></div>
    </section>

    <section className="method-board">
      <div className="method-step">
        <div className="method-number">1</div><div className="method-content"><small>DISCOUNT</small><h2>Bring every cash flow to today</h2><p>Use the same rule for each year. Only the cash flow and year change.</p>
          <div className="compact-formula"><InlineMath math={'PV_t=\\frac{CF_t}{(1+r)^t}'} /></div>
          <div className="pv-table"><div className="tr th"><span>Year</span><span>Cash flow</span><span>Present value</span></div>{npvRows.map((item, i) => <button key={item.year} className={`tr ${year === i ? 'selected' : ''}`} onClick={() => setYear(i)}><span>{item.year}</span><span>₹{item.cash.toLocaleString('en-IN')}</span><span>{item.shown}</span></button>)}</div>
          <Motion.div key={year} className="one-calculation" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><span>Year {row.year}, shown once:</span><BlockMath math={row.latex} /></Motion.div>
        </div>
      </div>

      <div className="method-step">
        <div className="method-number">2</div><div className="method-content"><small>ADD</small><h2>Total the present values</h2><div className="big-result">₹9,94,728.38</div><button className="text-button" onClick={() => setShowSum(!showSum)}>{showSum ? 'Hide addition' : 'Show addition'}</button>{showSum && <div className="sum-line">1,81,818.18 + 1,65,289.26 + 2,25,394.44 + 2,04,904.04 + 2,17,322.46</div>}</div>
      </div>

      <div className="method-step final-step">
        <div className="method-number">3</div><div className="method-content"><small>DECIDE</small><h2>Subtract the investment</h2><div className="final-equation"><span>₹9,94,728.38</span><b>− ₹10,00,000</b><strong>= −₹5,271.62</strong></div><div className="decision-result"><b>NPV is negative</b><span>Reject the project</span></div><div className="rule-line"><span>NPV &gt; 0 Accept</span><span>NPV &lt; 0 Reject</span><span>NPV = 0 Indifferent</span></div></div>
      </div>
    </section>

    <AnimatePresence>{showSource && <Motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={(e) => e.target === e.currentTarget && setShowSource(false)}><Motion.section className="source-sheet" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}><div className="handle" /><button className="sheet-close" onClick={() => setShowSource(false)}>×</button><span className="warning-label">SOURCE CHECK</span><h2>The PPT contains three mismatches</h2><ol><li><b>Investment:</b> pages 592–593 print ₹1,00,000; page 596 subtracts ₹10,00,000.</li><li><b>Year 5 PV:</b> the PPT prints ₹2,17,802; the formula gives ₹2,17,322.46.</li><li><b>Total:</b> the PPT prints ₹9,95,208; verified total is ₹9,94,728.38.</li></ol><p>The PPT’s final rounded NPV, −₹5,272, matches the verified calculation when ₹10,00,000 is used. The lesson keeps that intended question and shows every correction here.</p></Motion.section></Motion.div>}</AnimatePresence>
  </Motion.main>
}

createRoot(document.getElementById('root')).render(<App />)
