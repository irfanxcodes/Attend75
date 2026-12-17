import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import katex from '../v2/node_modules/katex/dist/katex.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const reportDir = path.join(here, '..', 'eight-chapter', 'reports')
const formulas = JSON.parse(fs.readFileSync(path.join(reportDir, 'formulas.json'), 'utf8'))
const results = formulas.map(item => {
  try {
    katex.renderToString(item.latex, { throwOnError: true, output: 'htmlAndMathml' })
    return { ...item, valid: true, error: null }
  } catch (error) {
    return { ...item, valid: false, error: error.message }
  }
})
fs.writeFileSync(path.join(reportDir, 'formula-validation.json'), JSON.stringify(results, null, 2))
for (const item of results) console.log(`${item.valid ? 'OK' : 'FAIL'} ${item.case} ${item.title}${item.error ? `: ${item.error}` : ''}`)
if (results.some(item => !item.valid)) process.exit(1)
