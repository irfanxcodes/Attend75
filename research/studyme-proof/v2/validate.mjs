import assert from 'node:assert/strict'
import { chapterRoute, npvRows, properties, stages, techniques } from './src/content.js'

assert.equal(chapterRoute.length, 7, 'all seven source sections must appear in the route')
assert.deepEqual(chapterRoute.map(item => item.pages), ['2', '3–6', '7–13', '14–16', '17', '18–19', '20–21'])
assert.equal(stages.length, 5, 'all five group-development stages must appear')
assert.equal(properties.length, 5, 'all five group properties must appear')
assert.equal(techniques.length, 5, 'all five decision techniques must appear')
assert.equal(npvRows.length, 5, 'all five annual cash flows must appear')

const totalPv = npvRows.reduce((sum, row) => sum + row.pv, 0)
assert.ok(Math.abs(totalPv - 994728.38) < 0.02, `verified PV total is wrong: ${totalPv}`)
assert.ok(Math.abs((totalPv - 1_000_000) - (-5271.62)) < 0.02, 'verified NPV is wrong')
assert.ok(npvRows.every(row => row.latex.includes('\\frac')), 'every selectable year must have a fraction formula')

const content = JSON.stringify({ chapterRoute, npvRows, properties, stages, techniques })
assert.equal(/https?:\/\//.test(content), false, 'source content must not pull teaching facts from the internet')
console.log('V2_CONTENT_OK')
