export const chapterRoute = [
  {
    id: 'groups', number: '01', title: 'Groups', pages: '2', depth: 1,
    line: 'Meaning · Formal groups · Informal groups',
    lesson: 'groups',
    children: ['Meaning of a group', 'Formal group', 'Informal group'],
  },
  {
    id: 'development', number: '02', title: 'How groups develop', pages: '3–6', depth: 3,
    line: 'Forming → Storming → Norming → Performing → Adjourning',
    lesson: 'development',
    children: ['Forming', 'Storming', 'Norming', 'Performing', 'Adjourning'],
  },
  {
    id: 'properties', number: '03', title: 'What shapes a group', pages: '7–13', depth: 3,
    line: 'Roles · Norms · Status · Size · Cohesiveness',
    lesson: 'properties',
    children: ['Roles', 'Norms', 'Status', 'Size', 'Cohesiveness'],
  },
  {
    id: 'decision', number: '04', title: 'How groups make decisions', pages: '14–16', depth: 2,
    line: 'Meaning · Strengths · Weaknesses',
    lesson: 'decision',
    children: ['Meaning', 'Strengths', 'Weaknesses'],
  },
  {
    id: 'techniques', number: '05', title: 'Five decision techniques', pages: '17', depth: 3,
    line: 'Brainstorming · Delphi · NGT · Consensus · Majority',
    lesson: 'decision',
    children: ['Brainstorming', 'Delphi technique', 'Nominal Group Technique', 'Consensus', 'Majority rule'],
  },
  {
    id: 'effects', number: '06', title: 'What discussion can change', pages: '18–19', depth: 2,
    line: 'Groupthink · Group shift',
    lesson: 'decision',
    children: ['Groupthink', 'Group shift'],
  },
  {
    id: 'case', number: '07', title: 'Source case', pages: '20–21', depth: 1,
    line: '2018 Google Walkouts',
    lesson: 'case',
    children: ['2018 Google Walkouts'],
  },
]

export const stages = [
  { name: 'Forming', short: 'Purpose, structure and leadership are uncertain. Members test what behaviour is acceptable.', done: 'Ends when members begin to think of themselves as part of a group.', page: 3 },
  { name: 'Storming', short: 'Members accept the group but resist limits on individuality. Conflict develops over control.', done: 'Ends when a relatively clear leadership hierarchy exists.', page: 3 },
  { name: 'Norming', short: 'Close relationships, cohesiveness, group identity and camaraderie develop.', done: 'Ends when the structure and common expectations become settled.', page: 4 },
  { name: 'Performing', short: 'The accepted structure is fully functional. Energy moves to the task at hand.', done: '', page: 4 },
  { name: 'Adjourning', short: 'Temporary groups wrap up activities and prepare to disband.', done: 'Members may feel proud of the work or sad about losing the group.', page: 5 },
]

export const properties = [
  { name: 'Roles', one: 'Expected behaviour connected to a position in a social unit.', points: ['Each person takes a role so the group can function.', 'Role clarity supports effective performance.'], page: 7 },
  { name: 'Norms', one: 'Shared standards of what members should and should not do.', points: ['Performance norms', 'Appearance norms', 'Social arrangement norms', 'Resource allocation norms'], page: 8 },
  { name: 'Status', one: 'A socially defined position or rank given to a group or member.', points: ['Power over resources or outcomes', 'Ability to contribute to group goals', 'Personal characteristics valued by the group'], page: 10 },
  { name: 'Size', one: 'Group size changes how the group behaves.', points: ['Smaller groups complete tasks faster.', 'Larger groups are better at problem solving.', 'Social loafing is a concern.'], page: 11 },
  { name: 'Cohesiveness', one: 'How strongly members are attracted to each other and want to stay.', points: ['Time spent together', 'Small size and interaction', 'External threats', 'Cohesiveness and productivity norms influence productivity'], page: 12 },
]

export const techniques = [
  { name: 'Brainstorming', flow: ['Suggest ideas freely', 'No judgment while ideas are shared', 'Create diverse thoughts and options'], page: 17 },
  { name: 'Delphi technique', flow: ['Experts answer questionnaires', 'Repeat for multiple rounds', 'Share feedback anonymously', 'Move toward consensus'], page: 17 },
  { name: 'Nominal Group Technique', flow: ['Generate ideas independently', 'Discuss them as a group', 'Rank or vote', 'Reach a decision'], page: 17 },
  { name: 'Consensus decision making', flow: ['Work together', 'Reach an agreement everyone supports', 'Build shared commitment'], page: 17 },
  { name: 'Majority rule', flow: ['Members state their preference', 'The majority decides', 'Minority opinions may be overlooked'], page: 17 },
]

export const npvRows = [
  { year: 1, cash: 200000, pv: 181818.18, shown: '₹1,81,818', latex: '\\frac{2{,}00{,}000}{(1.10)^1}=1{,}81{,}818.18' },
  { year: 2, cash: 200000, pv: 165289.26, shown: '₹1,65,289', latex: '\\frac{2{,}00{,}000}{(1.10)^2}=1{,}65{,}289.26' },
  { year: 3, cash: 300000, pv: 225394.44, shown: '₹2,25,394', latex: '\\frac{3{,}00{,}000}{(1.10)^3}=2{,}25{,}394.44' },
  { year: 4, cash: 300000, pv: 204904.04, shown: '₹2,04,904', latex: '\\frac{3{,}00{,}000}{(1.10)^4}=2{,}04{,}904.04' },
  { year: 5, cash: 350000, pv: 217322.46, shown: '₹2,17,322', latex: '\\frac{3{,}50{,}000}{(1.10)^5}=2{,}17{,}322.46' },
]
