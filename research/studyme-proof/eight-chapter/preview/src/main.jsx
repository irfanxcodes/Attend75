/* eslint-disable react-refresh/only-export-components */
import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import data from './data.json'
import './styles.css'

const Page = ({ children }) => <span className="page">p.{children}</span>
const pages = source => source.pages.length > 2 ? `${source.pages[0]}–${source.pages.at(-1)}` : source.pages.join(', ')

function MathView({ value, block = true }) {
  const html = useMemo(() => katex.renderToString(value, { displayMode: block, throwOnError: false, output: 'htmlAndMathml' }), [value, block])
  const Tag = block ? 'div' : 'span'
  return <Tag className={block ? 'math-block' : 'math-inline'} dangerouslySetInnerHTML={{ __html: html }} />
}

function App() {
  const [chapterId, setChapterId] = useState(data.chapters[0].id)
  const [view, setView] = useState('map')
  const chapter = data.chapters.find(item => item.id === chapterId)
  const changeChapter = id => { setChapterId(id); setView('map'); window.scrollTo({ top: 0 }) }
  return <div className="shell">
    <header><div className="logo">S<span>:</span>M</div><div><small>PRIVATE COMPILER PROOF</small><b>8 additional chapters</b></div><i /></header>
    <div className="chapter-picker">{data.chapters.map(item => <button key={item.id} className={item.id === chapterId ? 'active' : ''} onClick={() => changeChapter(item.id)}>{item.id.toUpperCase()}</button>)}</div>
    <AnimatePresence mode="wait">{view === 'map' ? <MapView key={`map-${chapterId}`} chapter={chapter} onLesson={() => setView('lesson')} /> : <LessonView key={`lesson-${chapterId}`} chapter={chapter} onMap={() => setView('map')} />}</AnimatePresence>
    <nav><button className={view === 'map' ? 'active' : ''} onClick={() => setView('map')}>⌘<span>Chapter map</span></button><button className={view === 'lesson' ? 'active' : ''} onClick={() => setView('lesson')}>◎<span>Compiled sample</span></button></nav>
  </div>
}

function MapView({ chapter, onLesson }) {
  const map = chapter.map
  const ordered = map.source_order_topic_ids.map(id => map.topics.find(topic => topic.id === id))
  const [open, setOpen] = useState(null)
  return <Motion.main className="screen" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
    <section className="hero"><div className="overline">{chapter.metric.category} · {chapter.metric.pages} pages · {map.topics.length} topics</div><h1>{map.chapter_title}</h1><p>Source order is preserved. Tap a topic to see exactly what was found.</p></section>
    <div className="quality-line"><span>{Math.round(chapter.metric.map_page_coverage * 100)}% mapped-page coverage</span><span>{chapter.metric.vision_recovered_pages.length} vision-assisted pages</span></div>
    <ol className="route">{ordered.map((topic, index) => {
      const expanded = open === topic.id
      const compiled = chapter.lesson.topic_id === topic.id
      return <li key={topic.id}>
        <button className={`route-head ${compiled ? 'compiled' : ''}`} onClick={() => setOpen(expanded ? null : topic.id)}><i>{String(index + 1).padStart(2, '0')}</i><span><small><Page>{pages(topic.source)}</Page>{compiled && <em>compiled sample</em>}</small><b>{topic.title}</b><u>{topic.emphasis.source_depth}</u></span><strong>{expanded ? '−' : '+'}</strong></button>
        <AnimatePresence initial={false}>{expanded && <Motion.div className="route-detail" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
          {topic.side_headings.length > 0 && <div className="found-list">{topic.side_headings.map(item => <span key={item.title}>{item.title}</span>)}</div>}
          {topic.must_cover.length > 0 && <ul>{topic.must_cover.slice(0, 5).map(item => <li key={item}>{item}</li>)}</ul>}
          {compiled && <button className="open-lesson" onClick={onLesson}>Open compiled lesson →</button>}
        </Motion.div>}</AnimatePresence>
      </li>
    })}</ol>
  </Motion.main>
}

function LessonView({ chapter, onMap }) {
  const lesson = chapter.lesson
  const gate = chapter.gate
  return <Motion.main className="screen lesson" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
    <button className="back" onClick={onMap}>‹ Chapter map</button>
    <section className="hero"><div className="overline">Compiled sample · {lesson.compiler_model.replace('gemini-', 'Gemini ')}</div><h1>{lesson.title}</h1><p className="central">{lesson.central_idea}</p></section>
    <Gate gate={gate} />
    <div className="blocks">{lesson.blocks.map((block, index) => <Block key={`${block.type}-${index}`} block={block} />)}</div>
  </Motion.main>
}

function Gate({ gate }) {
  const copy = gate.status === 'verified' ? 'Arithmetic checked by deterministic code' : gate.status === 'method_only' ? 'Method is safe; unverified examples are held back' : 'Every displayed claim stays on cited source pages'
  return <section className={`gate ${gate.status}`}><i>{gate.status === 'verified' ? '✓' : gate.status === 'method_only' ? '!' : '↗'}</i><div><b>{copy}</b>{gate.reasons.map(reason => <small key={reason}>{reason}</small>)}</div></section>
}

function Block({ block }) {
  const title = <div className="block-title"><div><small>{block.type.replace('_', ' ')}</small><h2>{block.title}</h2></div><Page>{pages(block.source)}</Page></div>
  if (block.type === 'prose') return <section className="block prose">{title}<p>{block.text}</p></section>
  if (block.type === 'flow') return <section className="block">{title}<div className="flow">{block.nodes.map((node, i) => <div key={node.label}><span><b>{node.label}</b>{node.explanation && <small>{node.explanation}</small>}</span>{i < block.nodes.length - 1 && <i>↓</i>}</div>)}</div></section>
  if (block.type === 'catalogue') return <Catalogue title={title} items={block.items} />
  if (block.type === 'hierarchy') return <section className="block">{title}<div className="root">{block.root}</div><div className="branches">{block.items.map(item => <article key={item.label}><b>{item.label}</b><p>{item.explanation}</p></article>)}</div></section>
  if (block.type === 'contrast') return <section className="block">{title}<div className="contrast"><div className="contrast-head">{block.columns.map(column => <b key={column}>{column}</b>)}</div>{block.rows.map(row => <div className="contrast-row" key={row.label}>{row.values.map((value, i) => <span key={`${row.label}-${i}`}>{value}</span>)}</div>)}</div></section>
  if (block.type === 'formula') return <section className="block">{title}<MathView value={block.display_latex}/><div className="variables">{block.variables.map(item => <span key={item.symbol}><b>{item.symbol}</b>{item.meaning}</span>)}</div></section>
  if (block.type === 'worked_method') return <WorkedMethod title={title} block={block} />
  if (block.type === 'decision_rule') return <Catalogue title={title} items={block.rules} />
  if (block.type === 'source_case') return <Catalogue title={title} items={block.events} />
  if (block.type === 'source_warning') return <section className="block warning">{title}<p><b>Source:</b> {block.source_statement}</p><p><b>Checked:</b> {block.verified_finding}</p><p>{block.impact}</p></section>
  return null
}

function Catalogue({ title, items }) {
  const [open, setOpen] = useState(0)
  return <section className="block">{title}<div className="catalogue">{items.map((item, index) => <article key={item.label} className={open === index ? 'open' : ''}><button onClick={() => setOpen(open === index ? -1 : index)}><b>{item.label}</b><i>{open === index ? '−' : '+'}</i></button><AnimatePresence initial={false}>{open === index && <Motion.p initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>{item.explanation}</Motion.p>}</AnimatePresence></article>)}</div></section>
}

function ExpressionView({ expression }) {
  if (!expression.includes('\\')) return <code>{expression}</code>
  const parts = expression.split(/;\s*\\quad\s*/)
  return <div className="formula-lines">{parts.map((part, index) => <MathView key={`${part}-${index}`} value={part} />)}</div>
}

function WorkedMethod({ title, block }) {
  const [step, setStep] = useState(0)
  const current = block.steps[step]
  return <section className="block worked">{title}<div className="question"><small>QUESTION</small><p>{block.question}</p></div><div className="givens">{block.givens.map(item => <span key={item}>{item}</span>)}</div><div className="step-tabs">{block.steps.map((item, i) => <button key={item.label} className={step === i ? 'active' : ''} onClick={() => setStep(i)}>{i + 1}</button>)}</div><Motion.div key={step} className="step-focus" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }}><small>STEP {step + 1} OF {block.steps.length}{current.verified && ' · VERIFIED'}</small><h3>{current.label}</h3><ExpressionView expression={current.expression}/><p>{current.explanation}</p></Motion.div><div className="answer"><small>RESULT</small><b>{block.result}</b></div></section>
}

createRoot(document.getElementById('root')).render(<App />)
