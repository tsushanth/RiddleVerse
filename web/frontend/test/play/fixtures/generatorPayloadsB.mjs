// fixtures-B.mjs  -  puzzle payload fixtures for 22 web puzzle types, built from the repo's generators.
//
// How to read this file
//   payloads  one object per canonical renderer key, shaped like web/backend/services/dailyPuzzles.js formatPuzzle()
//             { puzzleId, puzzleType, question, answer, hint, difficulty, generatedBy, validatedBy, timestamp,
//               options, correct_option }.  question / answer are the TEXT the puzzles table would hold.
//             - Server-generated types: the shape is traced through puzzleGeneration.js
//               formatRandomizedPuzzleForStorage() -> storePuzzle() -> storeJSONPuzzle()/storeRegularPuzzle() ->
//               puzzleService.js storePuzzleInSupabase().  For every type whose PUZZLE_METADATA has
//               storeFullJSONInQuestion:true and no explicit case in storeJSONPuzzle (puzzleGeneration.js:3115), the
//               `default:` branch stores question = JSON.stringify(<the whole formatted puzzle object>) and answer = ''.
//               That is why most rows here hold a WRAPPER {question:"<json>", answer:"<json>", hint, difficulty,
//               options, metadata?} in the question column and an empty answer column.  parseJsonField() in
//               web/frontend/src/components/puzzles/puzzleUtils.js was written to unwrap exactly that.
//               (mathcomparison is the exception: it has an explicit case at puzzleGeneration.js:3055, so it is unwrapped.)
//             - Types with no backend generator: the payload is what Android's LocalPuzzleGenerator.kt produces
//               (the object Android hands to its own screen).  The server never sends these.
//             - No `timer` key on server rows (formatPuzzle does not emit one); the page fallback adds timer:'1:30'
//               (see `fallbackPayloads`).
//   unwrappedPayloads  the same puzzles with question/answer as the generator returns them BEFORE storeJSONPuzzle's
//             default branch wraps them (also what Android's on-device ports produce, and what older rows may hold).
//   fallbackPayloads   what PuzzlePage.jsx hands the renderer when no row is found (question:'' answer:'' options:[]).
//   storedType        the value of puzzles.type the backend really uses when it differs from the web renderer key.
//   notes             per type verdict + evidence.
//
// Values are realistic and were derived by replaying the generators' own formulas (no Math.random here, so the file is
// deterministic).  Anything I could not verify from the repo says so in notes.detail.
// Real DB rows were not available (no network); "stored" shapes come from reading the code, not from sampled rows.

const SB = 'https://uujjodxicvifmiwlimob.supabase.co'; // public storage host hard-coded in musicPuzzleGenerator.js / puzzleService.js
const TS = '2026-11-18T14:05:22.481+00:00';

const row = (o) => ({
  puzzleId: o.puzzleId,
  puzzleType: o.type,
  question: o.question,
  answer: o.answer,
  hint: o.hint ?? '',
  difficulty: o.difficulty,
  generatedBy: o.source ?? 'randomized_generator',
  validatedBy: '',
  timestamp: o.timestamp ?? TS,
  options: o.options ?? [],
  correct_option: o.answer, // formatPuzzle: puzzle.correct_option || puzzle.answer
});

// storeJSONPuzzle() default branch (puzzleGeneration.js:3115): the whole formatted object goes into `question`, answer is ''.
const viaDefaultBranch = (formatted) => ({
  question: JSON.stringify(formatted),
  answer: '',
  hint: formatted.hint || '',
});

const round2 = (n) => Math.round(n * 100) / 100;
const roundTo = (n, p) => Math.round(n * Math.pow(10, p)) / Math.pow(10, p);

// ---------------------------------------------------------------------------------------------------------------
// memoryretention  (AI generated: criteria/puzzlePrompts.js:667, processMemoryRetention puzzleGeneration.js:2643)
// ---------------------------------------------------------------------------------------------------------------
const retEssay =
  'Engineers build bridges in three main ways, and each one handles weight differently. The beam bridge is the simplest: ' +
  'a flat deck rests on supports at each end, and the deck itself bends slightly under load. Most highway overpasses are ' +
  'beam bridges because they are cheap and quick to build. Beam bridges rarely span more than about eighty meters without ' +
  'extra piers. The arch bridge pushes the load outward and down along a curve into solid abutments at each side. The ' +
  'Romans used stone arches, and some of their bridges are still standing after two thousand years. Arches work best when ' +
  'the ground at both ends is firm rock. The suspension bridge hangs the deck from vertical cables that are slung from ' +
  'huge main cables draped over tall towers. The Golden Gate Bridge opened in 1937 and has a main span of 1,280 meters. ' +
  'Suspension bridges can cross the widest gaps, but they sway in strong wind, so engineers test models in wind tunnels ' +
  'before construction begins.';
const wordsBefore = (phrase) =>
  retEssay.slice(0, retEssay.indexOf(phrase)).split(/\s+/).filter(Boolean).length;
const at = (phrase) => Math.round((wordsBefore(phrase) * 400) / 500) * 500; // 150 wpm = 400 ms per word
const retSubjects = [
  { id: 'beam_bridge', name: 'Beam Bridge', description: 'A flat deck resting on supports at each end' },
  { id: 'arch_bridge', name: 'Arch Bridge', description: 'A curved span that pushes load into the abutments' },
  { id: 'suspension_bridge', name: 'Suspension Bridge', description: 'A deck hung from cables over tall towers' },
];
const retFacts = [
  { id: 'fact1', text: 'Most highway overpasses are beam bridges.', correctSubject: 'beam_bridge', showTiming: at('Most highway overpasses') },
  { id: 'fact2', text: 'Beam bridges rarely span more than about eighty meters without extra piers.', correctSubject: 'beam_bridge', showTiming: at('Beam bridges rarely span') },
  { id: 'fact3', text: 'Roman stone arches are still standing after two thousand years.', correctSubject: 'arch_bridge', showTiming: at('Romans used stone arches') },
  { id: 'fact4', text: 'Arches work best when the ground at both ends is firm rock.', correctSubject: 'arch_bridge', showTiming: at('Arches work best') },
  { id: 'fact5', text: 'The Golden Gate Bridge opened in 1937 with a main span of 1,280 meters.', correctSubject: 'suspension_bridge', showTiming: at('The Golden Gate Bridge opened') },
  { id: 'fact6', text: 'Suspension bridges sway in strong wind, so models are tested in wind tunnels.', correctSubject: 'suspension_bridge', showTiming: at('they sway in strong wind') },
];
const retWordCount = retEssay.split(/\s+/).length; // same count processMemoryRetention uses
const retTimings = retFacts.map((f) => f.showTiming).sort((a, b) => a - b);
const retDist = {};
retSubjects.forEach((s) => (retDist[s.id] = 0));
retFacts.forEach((f) => retDist[f.correctSubject]++);
const retQuestionData = {
  topic: 'How Bridges Carry Weight',
  essay: retEssay,
  subjects: retSubjects,
  facts: retFacts,
  totalFacts: retFacts.length,
  factsPerSubject: retFacts.length / 3,
  estimatedDuration: Math.round((retWordCount / 150) * 60 * 1000),
  wordCount: retWordCount,
  metadata: {
    generatedAt: '2026-11-18T14:04:51.210Z',
    factDistribution: retDist,
    timingRange: { earliest: retTimings[0], latest: retTimings[retTimings.length - 1], span: retTimings[retTimings.length - 1] - retTimings[0] },
  },
};
const retAnswerData = {
  subjects: retSubjects,
  factMappings: retFacts.map((f) => ({ factId: f.id, factText: f.text, correctSubject: f.correctSubject, showTiming: f.showTiming })),
  answerKey: retFacts.reduce((a, f) => ((a[f.id] = f.correctSubject), a), {}),
};
const retHint = 'Listen for specific facts about each type of bridge and remember which bridge they belong to';
// processMemoryRetention mutates the AI object: it keeps topic/essay/subjects/facts/difficulty/hint and ADDS question + answer strings.
const retAi = {
  topic: retQuestionData.topic, essay: retEssay, subjects: retSubjects, facts: retFacts, difficulty: 'Easy', hint: retHint,
  question: JSON.stringify(retQuestionData), answer: JSON.stringify(retAnswerData),
};
// storePuzzleInSupabase would then append audioUrl, but it builds the URL from an undefined `supabaseUrl` (puzzleService.js:635); the
// ReferenceError is swallowed by the try/catch at :632-640, so the stored question has NO audioUrl (buildOldPuzzleFormat, puzzleService.js:2973,
// adds one at serve time on the legacy path only).
const retId = '6f1b7a3e-5c2d-4e0a-9d83-1b6a0c9e4f21';
const retStored = viaDefaultBranch(retAi);

// ---------------------------------------------------------------------------------------------------------------
// memorysequencing  (AI generated: puzzlePrompts.js:765; the handler processPuzzle() calls (puzzleGeneration.js:2104),
// processMemorySequencing, is NOT defined anywhere in the repo, so no new rows can be made today; the shape below is the prompt's JSON)
// ---------------------------------------------------------------------------------------------------------------
const seqItems = [
  { id: 'telephone', name: 'The telephone', year: 1876, partNumber: 1, correctOrder: 1 },
  { id: 'light_bulb', name: 'The light bulb', year: 1879, partNumber: 1, correctOrder: 2 },
  { id: 'automobile', name: 'The automobile', year: 1885, partNumber: 1, correctOrder: 3 },
  { id: 'airplane', name: 'The airplane', year: 1903, partNumber: 2, correctOrder: 4 },
  { id: 'radio', name: 'Commercial radio', year: 1920, partNumber: 2, correctOrder: 5 },
  { id: 'television', name: 'Television', year: 1927, partNumber: 2, correctOrder: 6 },
];
const seqAi = {
  topic: 'Early Inventions',
  description: 'Put these world-changing inventions in the order they appeared',
  partOneTitle: 'Late 1800s Inventions',
  partTwoTitle: 'Early 1900s Inventions',
  partOneNarrative:
    'The late nineteenth century was a time of rapid invention. Alexander Graham Bell patented the telephone in 1876, Thomas Edison demonstrated a practical light bulb in 1879, and Karl Benz built the first automobile in 1885.',
  partTwoNarrative:
    'The new century kept the pace. The Wright brothers flew the first airplane in 1903, commercial radio broadcasts began in 1920, and the first working television system was demonstrated in 1927.',
  partOneAudioScript:
    'Listen to this passage about early inventions. The telephone arrived in 1876, the light bulb in 1879, and the automobile in 1885.',
  partTwoAudioScript:
    'Now listen to this passage about later inventions. The airplane flew in 1903, commercial radio began in 1920, and television was demonstrated in 1927.',
  items: seqItems,
  difficulty: 'Easy',
  hint: 'Listen to both passages and arrange the inventions in chronological order',
};
const seqId = 'c2d94e17-8a30-4b65-b1f7-93e0a5d7c648';
// Same default-branch wrapping as above; the audio URLs are not appended either (same undefined supabaseUrl, puzzleService.js:592).
// Because processMemorySequencing is missing I cannot say whether it also added question/answer strings to the AI object. This is the minimal shape.
const seqStored = viaDefaultBranch(seqAi);

// ---------------------------------------------------------------------------------------------------------------
// imagepuzzle  (imagePuzzleGenerator.js:757 formatForPuzzleSystem, medium = 3x3)
// ---------------------------------------------------------------------------------------------------------------
const imgGrid = 3;
const imgPiece = 341;
const adjacent = (r, c, size) => {
  const out = [];
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < size && nc >= 0 && nc < size) out.push(nr * size + nc);
  }
  return out;
};
const imgPieces = [];
for (let r = 0; r < imgGrid; r++) {
  for (let c = 0; c < imgGrid; c++) {
    imgPieces.push({
      id: r * imgGrid + c, row: r, col: c,
      correctPosition: { x: c * imgPiece, y: r * imgPiece },
      sourceRect: { x: c * imgPiece, y: r * imgPiece, width: imgPiece, height: imgPiece },
      isCorner: (r === 0 || r === imgGrid - 1) && (c === 0 || c === imgGrid - 1),
      isEdge: r === 0 || r === imgGrid - 1 || c === 0 || c === imgGrid - 1,
      adjacentPieces: adjacent(r, c, imgGrid),
    });
  }
}
const imgPuzzleId = 'img_puzzle_1763474108215_5821904336742_k3x9q1m7a';
const imgQuestion = {
  puzzleId: imgPuzzleId,
  type: 'image_puzzle',
  theme: 'Mountain Lake',
  description: 'Assemble this mountain lake image by arranging the puzzle pieces',
  imageUrl: `${SB}/storage/v1/object/public/puzzle-images/image-puzzles/${imgPuzzleId}.jpg`,
  imageWidth: 1024,
  imageHeight: 1024,
  gridSize: imgGrid,
  totalPieces: 9,
  pieceSize: imgPiece,
  puzzleMetadata: {
    pieces: imgPieces, gridSize: imgGrid, pieceSize: imgPiece, totalPieces: 9,
    cornerPieces: imgPieces.filter((p) => p.isCorner).length,
    edgePieces: imgPieces.filter((p) => p.isEdge && !p.isCorner).length,
    centerPieces: imgPieces.filter((p) => !p.isEdge).length,
  },
  timeLimit: 25000 * 9 + Math.min(60000, 9 * 5000), // getTimeLimitForDifficulty('medium', 9) = 270000
  gameSettings: { allowRotation: false, snapTolerance: 20, showPreview: true, shufflePieces: true, showProgress: true },
  instructions: 'Drag and drop the puzzle pieces to recreate the original image',
  isCustomPuzzle: true,
  generatedAt: '2026-11-18T14:03:30.912Z',
  version: '1.0',
};
const imgAnswer = {
  correctAssembly: imgPieces.map((p) => ({ pieceId: p.id, correctRow: p.row, correctCol: p.col, correctPosition: p.correctPosition })),
  totalPieces: 9, gridSize: imgGrid, maxScore: 90, puzzleType: 'image_assembly',
};
const imgFormatted = {
  question: JSON.stringify(imgQuestion),
  answer: JSON.stringify(imgAnswer),
  hint: 'Assemble 9 pieces to recreate this beautiful mountain lake',
  difficulty: 'medium',
  options: [],
  // formatRandomizedPuzzleForStorage 'imagepuzzle' (puzzleGeneration.js:1631): puzzleData.metadata is undefined, so only these keys
  metadata: { puzzleType: 'visual_interactive', requiresImageGeneration: true, dragAndDrop: true, gridAssembly: true, storagePattern: 'question_contains_all_data' },
};

// ---------------------------------------------------------------------------------------------------------------
// memorypreviouspair  (memoryPreviousPairGenerator.js, easy: 10 screens, 2 numbers per screen, pool 1-6)
// ---------------------------------------------------------------------------------------------------------------
const pairScreensNumbers = [[2, 5], [3, 5], [3, 6], [1, 6], [1, 4], [2, 4], [2, 6], [5, 6], [1, 5], [1, 3]];
const pairSequence = pairScreensNumbers.map((nums, i) => {
  const prev = i > 0 ? pairScreensNumbers[i - 1] : null;
  return {
    screenNumber: i + 1,
    numbers: nums,
    linkingNumber: prev ? (nums.find((n) => prev.includes(n)) ?? null) : null, // findLinkingNumber()
    isFirstScreen: i === 0,
  };
});
const pairInstructions = {
  title: 'Memory Previous Pair',
  description: 'Remember objects from the previous screen!',
  steps: [
    '1. Look at the objects on the first screen',
    '2. On each new screen, tap the object that appeared in the previous screen',
    '3. Continue until you complete the sequence',
    '4. Be quick for bonus points!',
  ],
  tip: 'Focus on unique features to help remember each object',
};
const pairFormatted = {
  question: JSON.stringify({ sequence: pairSequence, instructions: pairInstructions, totalScreens: 10, objectsPerScreen: 2, maxObjectPool: 6, difficulty: 'easy' }),
  answer: JSON.stringify({
    linkingNumbers: pairSequence.filter((s) => s.linkingNumber).map((s) => ({ screenNumber: s.screenNumber, linkingNumber: s.linkingNumber })),
    totalCorrectAnswers: 9,
    maxScore: 90,
  }),
  hint: 'Remember objects from the previous screen and tap the one that appeared before',
  difficulty: 'easy',
  options: [],
  metadata: { generatedAt: '2026-11-18T14:02:11.044Z', version: '1.0', generationType: 'number_based', totalScreens: 10, maxObjectPool: 6 },
};

// ---------------------------------------------------------------------------------------------------------------
// memoryprevioussingle  (memoryPreviousSingleGenerator.js, easy: 20 steps, >= 8 runs of 2+)
// ---------------------------------------------------------------------------------------------------------------
const bin = [1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 0, 1, 1, 0];
const binAnswers = [];
for (let i = 1; i < bin.length; i++) binAnswers.push(bin[i] === bin[i - 1] ? 1 : 0);
const countRuns = (s) => {
  let count = 0, len = 1;
  for (let i = 1; i < s.length; i++) {
    if (s[i] === s[i - 1]) len++;
    else { if (len >= 2) count++; len = 1; }
  }
  if (len >= 2) count++;
  return count;
};
const singleInstructions = {
  title: 'Memory Previous Single',
  description: 'Remember the previous state and compare it with the current one!',
  steps: [
    '1. Look at the first object and remember it',
    "2. For each new object, decide if it's the SAME or DIFFERENT from the previous one",
    "3. Tap 'SAME' if it matches the previous object, 'DIFFERENT' if it doesn't",
    '4. Continue through the entire sequence',
    '5. Be quick and accurate for maximum points!',
  ],
  tip: 'Focus on the immediate previous object, not the entire sequence',
};
const singleFormatted = {
  question: JSON.stringify({
    binarySequence: bin,
    questionSequence: bin.map((value, index) => ({ step: index + 1, value, isFirstStep: index === 0 })),
    instructions: singleInstructions,
    totalSteps: 20,
    totalQuestions: 19,
    difficulty: 'easy',
  }),
  answer: JSON.stringify({ answerSequence: binAnswers, correctAnswers: binAnswers, totalQuestions: 19, maxScore: 95 }),
  hint: 'Remember only the previous object and compare it with the current one',
  difficulty: 'easy',
  options: [],
  metadata: {
    generatedAt: '2026-11-18T14:02:40.377Z', version: '1.0', generationType: 'binary_sequence',
    continuousSequences: countRuns(bin),
    sameAsPreviousCount: binAnswers.filter((a) => a === 1).length,
    differentFromPreviousCount: binAnswers.filter((a) => a === 0).length,
    totalSteps: 20, totalQuestions: 19,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// memorysquares  (memorySquaresGenerator.js, easy: 4x4 with 4 ones, 8 s)
// ---------------------------------------------------------------------------------------------------------------
const sqPositions = [[0, 1], [1, 3], [2, 0], [3, 2]];
const sqMatrix = Array.from({ length: 4 }, () => Array(4).fill(0));
sqPositions.forEach(([r, c]) => (sqMatrix[r][c] = 1));
const sqFormatted = {
  question: JSON.stringify({
    matrix: sqMatrix, size: 4, onesCount: 4, difficulty: 'easy', timeLimit: 8,
    positions: sqPositions, compressed: sqMatrix.map((r) => r.join('')).join(''),
  }),
  answer: JSON.stringify(sqPositions),
  hint: 'Memorize the positions of 4 squares in this 4×4 grid. You have 8 seconds!',
  difficulty: 'easy',
  options: [],
  metadata: { gridSize: 4, targetCount: 4, timeLimit: 8, totalPositions: 16, difficultyRatio: '25.0%' },
};

// ---------------------------------------------------------------------------------------------------------------
// mathcomparison  (mathComparisonGenerator.js; STORED UNWRAPPED: storeJSONPuzzle has an explicit MATH_COMPARISON case, :3055)
// ---------------------------------------------------------------------------------------------------------------
const evalExpr = (e) => Function(`"use strict"; return (${e.replace(/×/g, '*').replace(/÷/g, '/').replace(/\^/g, '**')})`)();
const opWeight = { addition: 1, subtraction: 1.2, simple_multiplication: 1.5 };
const pairDifficulty = (l, r, op) => {
  let d = opWeight[op] || 1;
  d *= 1 + ((l.length + r.length) / 2) * 0.1;
  return Math.round(d * 10) / 10;
};
const cmpSpec = [
  ['addition', '7 + 9', '12 + 3'], ['subtraction', '14 - 6', '11 - 3'], ['simple_multiplication', '4 × 6', '3 × 7'],
  ['addition', '13 + 8', '9 + 14'], ['subtraction', '17 - 5', '19 - 9'], ['simple_multiplication', '5 × 5', '8 × 3'],
  ['addition', '16 + 12', '14 + 15'], ['subtraction', '20 - 7', '18 - 5'],
];
const cmpSeq = cmpSpec.map(([op, l, r], i) => {
  const ln = evalExpr(l), rn = evalExpr(r);
  return {
    pairNumber: i + 1, leftValue: l, rightValue: r, leftNumeric: ln, rightNumeric: rn,
    correctAnswer: Math.abs(ln - rn) < 0.001 ? 'equal' : ln > rn ? 'left' : 'right',
    operationType: op, difficulty: pairDifficulty(l, r, op),
  };
});
const cmpScoring = { pointsPerCorrect: 100, timeBonus: true, streakMultiplier: 1.1 };
const cmpOps = {};
cmpSeq.forEach((p) => (cmpOps[p.operationType] = (cmpOps[p.operationType] || 0) + 1));
const cmpQuestion = {
  sequence: cmpSeq, totalPairs: 8, difficulty: 'easy', timeLimit: 60000, scoring: cmpScoring,
  instructions: 'Compare the values and select which is greater, or select EQUAL if they are the same.',
  metadata: { generatedAt: '2026-11-18T14:06:03.552Z', difficulty: 'easy', sequenceLength: 8, operationTypes: cmpOps },
};
const cmpAnswer = { correctAnswers: cmpSeq.map((p) => p.correctAnswer), scoring: cmpScoring, maxScore: 800 };

// ---------------------------------------------------------------------------------------------------------------
// Math types made by MathPuzzleGenerators (mathPuzzleGenerators.js) + formatRandomizedPuzzleForStorage (puzzleGeneration.js:1887-2013)
// NOTE: MathPuzzleGenerators.generatePuzzle() reads DIFFICULTY_CRITERIA[puzzleType][difficulty] (mathPuzzleGenerators.js:48) but
// config/puzzleConfig.js:79 DIFFICULTY_CRITERIA only has EASY/MEDIUM/HARD keys, so it throws "No criteria found" and nothing is stored today.
// The shapes below are what the formatter + storeJSONPuzzle default branch WOULD store (and what older rows plausibly hold).
// ---------------------------------------------------------------------------------------------------------------
const estNumbers = [23.47, 18.9, 41.25, 9.76, 31.08];
const estSum = round2(estNumbers.reduce((a, b) => a + b, 0));
const estFormatted = {
  question: JSON.stringify(estNumbers), answer: String(estSum),
  hint: 'Round each number to make estimation easier', difficulty: 'medium', options: [],
};

const pctTotal = 250, pctPct = 15, pctAns = round2((pctTotal * pctPct) / 100);
const pctFormatted = {
  question: JSON.stringify({ total: pctTotal, percentage: pctPct, answer: pctAns, difficulty: 'easy', hint: `What is ${pctPct}% of ${pctTotal}?` }),
  answer: String(pctAns), hint: `What is ${pctPct}% of ${pctTotal}?`, difficulty: 'easy', options: [],
};

const avgNumbers = [42, 37, 51, 46, 44];
const avgValue = avgNumbers.reduce((a, b) => a + b, 0) / avgNumbers.length;
const avgHint = 'Add all numbers together and divide by how many numbers there are';
const avgFormatted = {
  question: JSON.stringify({ numbers: avgNumbers, average: avgValue, difficulty: 'medium', hint: avgHint }),
  answer: String(avgValue), hint: avgHint, difficulty: 'medium', options: [],
};

const divProblems = [[72, 8, 9], [91, 7, 13], [144, 12, 12], [65, 5, 13]];
const divFormatted = {
  question: JSON.stringify({ problems: divProblems }), answer: divProblems.map((p) => p[2]).join(', '),
  hint: 'Think about multiplication tables to help with division', difficulty: 'medium', options: [],
};

const subProblems = [[183, 64, 119], [97, 38, 59], [152, 89, 63]];
const subFormatted = {
  question: JSON.stringify({ problems: subProblems }), answer: subProblems.map((p) => p[2]).join(', '),
  hint: 'Work from right to left, borrowing when necessary', difficulty: 'easy', options: [],
};

const discRaw = [
  ['Headphones', 89.99, 20], ['Jacket', 120.5, 25], ['Backpack', 64.75, 30], ['Keyboard', 149.0, 15],
];
const discItems = discRaw.map(([name, originalPrice, discountPercentage], i) => ({
  name, originalPrice, discountPercentage,
  finalPrice: Math.round(originalPrice * (1 - discountPercentage / 100) * 100) / 100,
  originalIndex: i + 1,
}));
const discOrder = [...discItems].sort((a, b) => a.finalPrice - b.finalPrice).map((i) => i.originalIndex);
const discFormatted = {
  question: JSON.stringify(discItems), answer: JSON.stringify(discOrder),
  hint: 'Calculate the final price after applying discounts, then order from least to most expensive', difficulty: 'medium', options: [],
};

const tipBill = 63.84, tipPct = 18, tipAmt = Math.round(tipBill * (tipPct / 100) * 100) / 100;
const tipFormatted = {
  question: JSON.stringify({ billAmount: tipBill, tipPercentage: tipPct, tipAmount: tipAmt, isCorrect: true, difficulty: 'easy', hint: `Calculate ${tipPct}% tip on $${tipBill}` }),
  answer: 'correct', hint: `Calculate ${tipPct}% tip on $${tipBill}`, difficulty: 'easy', options: [],
};

const subPay = 34.99, subFreq = 'monthly', subYear = Math.round(subPay * 12 * 100) / 100;
const subsFormatted = {
  question: JSON.stringify({
    payment: subPay, frequency: subFreq, purpose: 'Subscription service', yearlyTotal: subYear, difficulty: 'easy',
    hint: `Multiply the ${subFreq} payment by the number of periods in a year`,
  }),
  answer: String(subYear), hint: `Multiply the ${subFreq} payment by the number of periods in a year`, difficulty: 'easy', options: [],
};

const convV1 = 150, convV2 = roundTo(convV1 * 1.60934, 1); // miles -> kilometers, precision 1, 'equal' branch
const convHint = `Convert ${convV1} miles to kilometers`;
const convFormatted = {
  question: JSON.stringify({ value1: convV1, unit1: 'miles', value2: convV2, unit2: 'kilometers', comparison: 'equal', difficulty: 'medium', hint: convHint }),
  answer: 'placeholder', hint: convHint, difficulty: 'medium', options: [],
};

// ---------------------------------------------------------------------------------------------------------------
// Client-side types (no backend generator). Exactly what Android's LocalPuzzleGenerator.kt creates.
// ---------------------------------------------------------------------------------------------------------------
const AND_TS = 1764583200000; // 2026-12-01 10:00:00 UTC, Android System.currentTimeMillis()
const androidRow = (o) => ({
  puzzleId: o.puzzleId, puzzleType: o.type, question: o.question, answer: o.answer, hint: o.hint,
  difficulty: 'easy', options: [], correct_option: o.answer,
});
const symLeft = [[true, false, false], [false, true, false], [false, false, true]];
const symQuestion = {
  difficulty: 'easy', gridSize: 3, questionNumber: 1, consecutiveCorrect: 0, leftPattern: symLeft,
  isMirror: false, mirrorType: 'none', maxQuestions: 30, instructions: 'Copy the exact pattern', gameType: 'symmetry',
};
const symAnswer = { correctPattern: symLeft, gridSize: 3, isMirror: false, mirrorType: 'none', expectedScore: 3 * 3 * 15 };

// ===============================================================================================================
// payloads
// ===============================================================================================================
export const payloads = {
  colortextmatching: androidRow({
    puzzleId: `color_text_matching_${AND_TS}`, type: 'colortextmatching',
    question: '{"difficulty": "easy", "totalQuestions": 10, "gameType": "colorTextMatching"}', // LocalPuzzleGenerator.kt:337-344
    answer: 'generated', hint: 'Match text colors with their meanings',
  }),

  colorshapematching: androidRow({
    puzzleId: `color_matching_${AND_TS}`, type: 'colorshapematching', // Android's own key for this game is "colormatching"
    question: '{"challengeCount": 8, "timePerChallenge": 3.5}', // LocalPuzzleGenerator.kt:295 (easy)
    answer: 'completed', hint: 'Does the text match the shape color?',
  }),

  memoryretention: row({
    puzzleId: retId, type: 'memoryretention', source: 'gpt-4o-mini', difficulty: 'easy',
    question: retStored.question, answer: retStored.answer, hint: retStored.hint,
  }),

  imagepuzzle: row({
    puzzleId: 'a8e3d5c1-47b2-4f90-8c6e-0d12f7b9a354', type: 'imagepuzzle', difficulty: 'medium',
    ...viaDefaultBranch(imgFormatted),
  }),

  memorypreviouspair: row({
    puzzleId: '3d7c9e52-1a48-4b6f-a0d3-5e8f2b7c1946', type: 'memorypreviouspair', difficulty: 'easy',
    ...viaDefaultBranch(pairFormatted),
  }),

  memorysequencing: row({
    puzzleId: seqId, type: 'memorysequencing', source: 'gpt-4o-mini', difficulty: 'easy',
    question: seqStored.question, answer: seqStored.answer, hint: seqStored.hint,
  }),

  memoryprevioussingle: row({
    puzzleId: 'e19b4a60-7d3c-4825-96f1-c04a8d5e2b37', type: 'memoryprevioussingle', difficulty: 'easy',
    ...viaDefaultBranch(singleFormatted),
  }),

  memorysquares: row({
    puzzleId: '57a2f8c3-9e14-4d06-b7a5-31c8e0d94f62', type: 'memorysquares', difficulty: 'easy',
    ...viaDefaultBranch(sqFormatted),
  }),

  triangledotmemory: androidRow({
    puzzleId: `triangle_dot_memory_${AND_TS}`, type: 'triangledotmemory',
    question: '{"difficulty": "easy", "totalQuestions": 8}', // LocalPuzzleGenerator.kt:327-335
    answer: 'generated', hint: 'Remember the dot positions in the triangle',
  }),

  symmetry: androidRow({
    puzzleId: `symmetry_${AND_TS}`, type: 'symmetry',
    question: JSON.stringify(symQuestion), answer: JSON.stringify(symAnswer), // SymmetryPuzzleGenerator.kt:22-93
    hint: 'Copy the exact pattern from the left grid to the right grid',
  }),

  numbersum: androidRow({
    puzzleId: `number_sum_${AND_TS}`, type: 'numbersum',
    question: 'Add up all the highlighted numbers', answer: 'completed', hint: 'Calculate the sum of all selected numbers', // LocalPuzzleGenerator.kt:187
  }),

  mathcomparison: row({
    puzzleId: '0c6e1b94-d2a7-4f38-85b0-7a9d3e4c1f58', type: 'mathcomparison', difficulty: 'easy',
    question: JSON.stringify(cmpQuestion), answer: JSON.stringify(cmpAnswer),
    hint: 'Compare 8 mathematical expressions and choose the greater value or EQUAL',
  }),

  mathestimation: row({ puzzleId: 'b4f08d27-3c91-4e5a-a6d8-92e1c7053b4a', type: 'mathestimation', difficulty: 'medium', ...viaDefaultBranch(estFormatted) }),
  percentage: row({ puzzleId: '92d5a7e0-6b13-4c8f-b4e9-1f0a3d68c275', type: 'percentage', difficulty: 'easy', ...viaDefaultBranch(pctFormatted) }),
  average: row({ puzzleId: 'f3a61c85-0e7d-4b29-8d54-a7c2e9b1036f', type: 'average', difficulty: 'medium', ...viaDefaultBranch(avgFormatted) }),
  division: row({ puzzleId: '1e8b3f47-a9c5-4d02-96b7-5d0e4a8c7123', type: 'division', difficulty: 'medium', ...viaDefaultBranch(divFormatted) }),
  subtraction: row({ puzzleId: '7c04d9a6-2f58-4e1b-a3c7-e6b8105d9f24', type: 'subtraction', difficulty: 'easy', ...viaDefaultBranch(subFormatted) }),
  discountprice: row({ puzzleId: 'd85f2b10-c47e-4936-8a0d-3b9e6f1a7c58', type: 'discountprice', difficulty: 'medium', ...viaDefaultBranch(discFormatted) }),
  tipbubble: row({ puzzleId: '4a90e7c3-5d18-4b62-b9f4-80c3a2d6e157', type: 'tipbubble', difficulty: 'easy', ...viaDefaultBranch(tipFormatted) }),
  subscription: row({ puzzleId: '68b3c1f9-e052-4a7d-9c86-d14f7a0e3b25', type: 'subscription', difficulty: 'easy', ...viaDefaultBranch(subsFormatted) }),
  conversion: row({ puzzleId: 'a2d7e4b8-91c3-4f60-87a5-6e0b3d9c1f42', type: 'conversion', difficulty: 'medium', ...viaDefaultBranch(convFormatted) }),

  dualcard: androidRow({
    puzzleId: `dual_card_${AND_TS}`, type: 'dualcard',
    question: 'Check if number is even or letter is vowel', answer: 'completed', hint: 'Alternate between checking numbers and letters', // LocalPuzzleGenerator.kt:147
  }),
};

// ===============================================================================================================
// the same puzzles BEFORE the storeJSONPuzzle default branch wraps them (and what Android's on-device ports emit)
// ===============================================================================================================
const unwrapped = (type, formatted, id) => row({ puzzleId: id, type, difficulty: formatted.difficulty, question: formatted.question, answer: formatted.answer, hint: formatted.hint });
export const unwrappedPayloads = {
  imagepuzzle: unwrapped('imagepuzzle', imgFormatted, payloads.imagepuzzle.puzzleId),
  memorypreviouspair: unwrapped('memorypreviouspair', pairFormatted, payloads.memorypreviouspair.puzzleId),
  memoryprevioussingle: unwrapped('memoryprevioussingle', singleFormatted, payloads.memoryprevioussingle.puzzleId),
  memorysquares: unwrapped('memorysquares', sqFormatted, payloads.memorysquares.puzzleId),
  memoryretention: row({ // what processMemoryRetention produced; a plain storeRegularPuzzle would have stored this (older rows?)
    puzzleId: retId, type: 'memoryretention', source: 'gpt-4o-mini', difficulty: 'easy',
    question: retAi.question, answer: retAi.answer, hint: retHint,
  }),
  mathestimation: unwrapped('mathestimation', estFormatted, payloads.mathestimation.puzzleId),
  percentage: unwrapped('percentage', pctFormatted, payloads.percentage.puzzleId),
  average: unwrapped('average', avgFormatted, payloads.average.puzzleId),
  division: unwrapped('division', divFormatted, payloads.division.puzzleId),
  subtraction: unwrapped('subtraction', subFormatted, payloads.subtraction.puzzleId),
  discountprice: unwrapped('discountprice', discFormatted, payloads.discountprice.puzzleId),
  tipbubble: unwrapped('tipbubble', tipFormatted, payloads.tipbubble.puzzleId),
  subscription: unwrapped('subscription', subsFormatted, payloads.subscription.puzzleId),
  conversion: unwrapped('conversion', convFormatted, payloads.conversion.puzzleId),
};

// What PuzzlePage.jsx builds when the daily/legacy fetch finds nothing (PuzzlePage.jsx:218-228).
export const fallbackPayloads = Object.fromEntries(
  Object.keys(payloads).map((t) => [t, {
    puzzleId: `local-${t}-1764583200000`, puzzleType: t, question: '', answer: '', hint: '', options: [], timer: '1:30', difficulty: 'medium',
  }]),
);

// puzzles.type values the backend/Android use when they are not the web renderer key (web asks /api/puzzles/daily?types=<web key>)
export const storedType = {
  percentage: 'percentages', discountprice: 'discounts', tipbubble: 'mathtipping', subscription: 'purchasing',
  colorshapematching: '(none; Android key is "colormatching")',
};

// ===============================================================================================================
// notes
// ===============================================================================================================
const PG = 'web/backend/services/puzzleGeneration.js';
const MPG = 'web/backend/services/mathPuzzleGenerators.js';
const AND = 'android/app/src/main/java/com/kreativekoala/riddleverse/';
const MATH_WHY =
  'MathPuzzleGenerators.generatePuzzle throws "No criteria found" (config/puzzleConfig.js has no per-type DIFFICULTY_CRITERIA), so this generator stores nothing today; shape is the formatter + default-branch output. ';

export const notes = {
  colortextmatching: {
    generator: 'none in web/backend (grep finds no colortextmatching); Android generates a config on device: ' + AND + 'LocalPuzzleGenerator.kt:247 + :337',
    androidParser: AND + 'PuzzleScreenWrappers2.kt:143 ColorTextMatchingScreenWrapper -> AdaptiveColorTextMatchingPuzzleScreen.kt (builds its own yes/no sequence at :1393)',
    webReads: 'question as {items:[{text,displayColor,options}]} (or a bare array) + answer {answers:[...]}; else single mode: question text, options[] (default 4 colour names only when options is undefined), answer string',
    verdict: 'NO_GENERATOR',
    detail:
      'Android sends only a config {difficulty,totalQuestions,gameType}; its screen invents the questions itself (YES/NO: does the colour name match the text colour). With the page fallback (question:"", options:[]) the component takes single mode, shows an empty prompt and renders ZERO buttons because [] is truthy and blocks the 4-colour default, so only the timer shows. With the Android config it prints the raw JSON as the prompt and, if options were absent, every pick is wrong (answer "generated"). It needs a local generator producing items+answers (note: web multi mode asks "which colour is the text", a different game from Android).',
  },
  colorshapematching: {
    generator: 'none in web/backend; Android: ' + AND + 'LocalPuzzleGenerator.kt:207 ("colormatching" case, generateColorMatchingConfig :295)',
    androidParser: AND + 'PuzzleScreenWrappers2.kt:15 ColorShapeMatchingScreenWrapper -> AdaptiveColorShapeMatchingPuzzleScreen.kt:728 generateAdaptiveChallenge (ignores the Puzzle question entirely, uses difficulty only)',
    webReads: 'question {gridSize, cards:[{id,cardId,shape,color,colorName}]}; answer unused; generates locally when question and answer are both empty',
    verdict: 'NO_GENERATOR',
    detail:
      'Renders fine on the page fallback (local generator builds a flip-and-match memory board, interactive). It is a different game from Android (Android: does the colour word match the shape colour, yes/no). Android never stores this type server-side. If handed Android\'s {challengeCount,timePerChallenge} config the board has cards:[] (empty grid, timer only).',
  },
  memoryretention: {
    generator: PG + ':2643 processMemoryRetention (AI JSON from web/backend/criteria/puzzlePrompts.js:667) -> storeJSONPuzzle default branch :3115 -> web/backend/services/puzzleService.js:485 storePuzzleInSupabase',
    androidParser: AND + 'PuzzleScreenWrapperRemaining.kt:438 -> MemoryRetentionPuzzleScreen.kt:155-184 (reads topic, essay, audioUrl?, subjects[id,name,description], facts[id,text,correctSubject,showTiming] from the TOP LEVEL of question)',
    webReads: 'question.topic/essay/subjects/facts/audioUrl; answer.answerKey (falls back to fact.correctSubject)',
    verdict: 'OK',
    detail:
      'Stored question is the AI object stringified (top-level topic/essay/subjects/facts) plus nested question/answer strings; parseJsonField merges them, so the board renders and grades from fact.correctSubject. The answer column is "" so answerKey is never available (harmless fallback). Stored rows have no audioUrl (undefined supabaseUrl in puzzleService.js:635 is swallowed), so Listen uses browser speechSynthesis. Fixture essay is ~170 words/6 facts (prompt asks 450+/9 for easy); processMemoryRetention would still accept it. Empty question: blank essay, no subjects/facts, "I\'m Ready" then an enabled Submit (0/1 -> fails).',
  },
  imagepuzzle: {
    generator: 'web/backend/services/imagePuzzleGenerator.js:413 generateImagePuzzle, :757 formatForPuzzleSystem; format case ' + PG + ':1631; stored via default branch :3115',
    androidParser: AND + 'AdaptiveImagePuzzleScreen.kt:108 ImagePuzzleScreenWrapper (reads imageUrl, gridSize, pieceSize, puzzleMetadata, gameSettings, timeLimit)',
    webReads: 'question.imageUrl/gridSize/totalPieces/theme/timeLimit (gameSettings, puzzleMetadata unused); answer.correctAssembly unused (grading = pieces in index order)',
    verdict: 'OK',
    detail:
      'Tap-to-swap grid renders with the real image as background (3x3 for medium; easy 2x2, hard 4x4) and falls back to numbered tiles if the image fails to load. Timer derives from timeLimit (270000 ms -> 4:30) because server rows carry no timer. Empty question: 3x3 numbered swap board, still playable. Requires the Supabase image URL to be reachable (not verified).',
  },
  memorypreviouspair: {
    generator: 'web/backend/services/memoryPreviousPairGenerator.js:33 generateMemoryPreviousPairPuzzle / :230 formatForStorage; format case ' + PG + ':1795; stored via default branch :3115',
    androidParser: AND + 'PuzzleScreenWrappers3.kt:192 MemoryPreviousPairScreenWrapper + MemoryPreviousPairScreen.kt; offline type, MemoryPreviousPairGenerator.kt:77-105 makes the same shape on device (question.sequence[], answer.linkingNumbers[])',
    webReads: 'question.screens || question.questionSequence; answer.correctAnswers || answer.answerSequence; screens as arrays or {values|numbers|value}',
    verdict: 'MISMATCH',
    detail:
      'Generator emits question.sequence[{screenNumber,numbers,linkingNumber,isFirstScreen}] and answer.linkingNumbers[{screenNumber,linkingNumber}] (and the answer column is "" in the wrapped row). The component reads neither key: screens=[] (one blank tile, "Screen 1 of 0"), correctAnswers=[]; typing ANY text then passes (0/0 >= ceil(0)). Fix: read parsed.sequence and derive answers from sequence[i].linkingNumber (i>=1). Empty question: same blank / auto-pass behaviour.',
  },
  memorysequencing: {
    generator: 'AI JSON from web/backend/criteria/puzzlePrompts.js:765; PuzzleGenerator.processPuzzle calls this.processMemorySequencing (' + PG + ':2104) which is NOT defined anywhere in the repo, so no new rows can be generated; storage via default branch :3115, TTS in puzzleService.js:549',
    androidParser: AND + 'PuzzleScreenWrapperRemaining.kt:324-394 + MemorySequencingPuzzleScreen.kt:160 (reads topic, description, part titles/narratives, items[id,name,partNumber,correctOrder]; ignores the answer column, orders by items[].correctOrder)',
    webReads: 'question.topic/description/partOne*/partTwo*/items/shuffledItems; answer as array or {correctOrder|sequence}, else shuffledItems',
    verdict: 'MISMATCH',
    detail:
      'Reading phase and the reorder list render (items shuffled from items[].name). Grading is broken: the only order data is items[].correctOrder inside question, but the component takes the correct order from the answer column (empty, or of unknown shape) or a nonexistent shuffledItems, so correctOrder=[] and total=1 -> every submit fails ("0/1"). Shape of older rows is UNVERIFIED (the generator method is missing); this payload is the prompt\'s JSON. Fix: derive order from items sorted by correctOrder. Empty question: "Sequence Memory" with no items, nothing to order.',
  },
  memoryprevioussingle: {
    generator: 'web/backend/services/memoryPreviousSingleGenerator.js:36 / :286 formatForStorage; format case ' + PG + ':1852; stored via default branch :3115',
    androidParser: AND + 'PuzzleScreenWrappers3.kt:366 MemoryPreviousSingleScreenWrapper; MemoryPreviousSingleGenerator.kt:73-86 same shape (binarySequence, questionSequence; answerSequence/correctAnswers)',
    webReads: 'memorySingleLogic.js parseMemorySingle: question.binarySequence (answers are recomputed from the sequence, so the answer column is not needed)',
    verdict: 'OK',
    detail:
      'binarySequence survives the wrapper via parseJsonField, so the SAME/DIFFERENT game runs and grades itself. Empty question: shows "This puzzle could not be loaded" with a Skip button (graceful, but no game).',
  },
  memorysquares: {
    generator: 'web/backend/services/memorySquaresGenerator.js:21 generateMemorySquaresPuzzle; format case ' + PG + ':1902; stored via default branch :3115',
    androidParser: AND + 'PuzzleScreenWrappers5.kt:118 MemorySquaresScreenWrapper -> AdaptiveMemorySquaresPuzzleScreen (ignores question); MemorySquaresGenerator.kt:27 produces the same shape in LocalPuzzleGenerator.kt:34',
    webReads: 'question.gridSize + (answer array of flat indices | question.pattern); local generation only when question is empty/"{}"',
    verdict: 'MISMATCH',
    detail:
      'Generator emits question {matrix (2-D 0/1), size, onesCount, positions [[r,c]...], compressed} and answer [[r,c]...]; the component wants gridSize and a flat index list. gridSize is undefined -> 4 (right for easy only; medium is 5x5, hard 6x6, expert 7x7), pattern is empty, and the answer is "" in the wrapped row (or [[r,c]] pairs in unwrapped rows, which never equal numeric indices). Result: nothing highlighted in the memorise phase and a round only "passes" with zero taps selected (Check is disabled until one tap). Fix: gridSize = size, pattern = positions.map(([r,c]) => r*size+c). Empty question: local 3/4/5-grid game works.',
  },
  triangledotmemory: {
    generator: 'none in web/backend; Android on device: ' + AND + 'LocalPuzzleGenerator.kt:237 + :327',
    androidParser: AND + 'PuzzleScreenWrappers6.kt:143 TriangleDotMemoryScreenWrapper -> AdaptiveTriangleDotMemoryPuzzleScreen (uses difficulty only; question config ignored)',
    webReads: 'question {rows, positions[{id,row,col,x,y}], filled[]}; answer JSON array of filled ids; generates locally when question and answer are both empty',
    verdict: 'NO_GENERATOR',
    detail:
      'Page fallback works (local triangle of dots, interactive). Android\'s payload ({difficulty,totalQuestions}, answer "generated") is a config, not a board: if the web component received it, it would draw a default 4-row triangle with NOTHING highlighted (filled=[]), and Check only enables after a tap, which can never match. Different game from Android\'s adaptive version.',
  },
  symmetry: {
    generator: 'none in web/backend; Android on device: ' + AND + 'SymmetryPuzzleGenerator.kt:22 via LocalPuzzleGenerator.kt:82',
    androidParser: AND + 'PuzzleScreenWrappers2.kt:48 SymmetryScreenWrapper -> AdaptiveSymmetryPuzzleScreen (own generation)',
    webReads: 'question {size, half[[bool]], options:[{id,grid}]}; answer = id of the correct option; generates locally when question and answer are empty',
    verdict: 'NO_GENERATOR',
    detail:
      'Page fallback works (multiple-choice "find the mirror image", interactive). Android\'s payload (leftPattern, isMirror, mirrorType, correctPattern) is a draw-the-pattern game; given to the web component it yields size 5, half [] and options [] (blank card, no choices). Different game.',
  },
  numbersum: {
    generator: 'none in web/backend; Android: ' + AND + 'LocalPuzzleGenerator.kt:187 (stub text only)',
    androidParser: AND + 'PuzzleScreenWrappers5.kt:47 NumberSumScreenWrapper -> AdaptiveNumberSumPuzzleScreen (generates its own numbers)',
    webReads: 'question {numbers[], target}; answer array of the picked numbers; local generation only if question and answer are both empty',
    verdict: 'NO_GENERATOR',
    detail:
      'Page fallback works (pick numbers that hit the target). Android stub (question "Add up all the highlighted numbers", answer "completed") is not JSON: parseJsonField returns the string, numbers=[], target=0, so an empty grid and a disabled Check button until the timer runs out.',
  },
  mathcomparison: {
    generator: 'web/backend/services/mathComparisonGenerator.js:28 generateMathComparisonPuzzle; format case ' + PG + ':1761; STORED UNWRAPPED (explicit MATH_COMPARISON case in storeJSONPuzzle, ' + PG + ':3055)',
    androidParser: AND + 'PuzzleScreenWrappers7.kt:16 MathComparisonScreenWrapper (reads only question.timeLimit; AdaptiveMathComparisonPuzzleScreen generates its own); MathComparisonGenerator.kt:62 is a port of the same shape',
    webReads: 'question.left/right (or expression1/expression2); answer one of < = >',
    verdict: 'MISMATCH',
    detail:
      'Stored question is {sequence:[{pairNumber,leftValue,rightValue,leftNumeric,rightNumeric,correctAnswer:"left"|"right"|"equal",...}], totalPairs, timeLimit, scoring,...} and answer {correctAnswers:[...]}. The component finds no left/right so both expression boxes are blank, and compares the pressed symbol to the whole answer JSON, so every press is wrong. It is a single-pair UI; the data is an 8-15 pair sequence. Fix: iterate sequence[], map left->">", right->"<", equal->"=". Empty question: local single-pair game works. Type name matches the web key, so a stored row WOULD be served.',
  },
  mathestimation: {
    generator: MPG + ':136 generateMathEstimation; format case ' + PG + ':1912; default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappers7.kt:218 MathEstimationScreenWrapper (only question.timeLimit; AdaptiveMathEstimationScreen generates its own); offline type in HomeActivity.kt:1169',
    webReads: 'question as plain text; answer string; options[] of strings (opt.trim()); local generation only when question and answer are empty',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Shape: question = JSON array of numbers, answer = their sum, options = []. The component prints the raw wrapper text as the "expression" and has no options (nothing to tap); it cannot build options or a prompt from a numbers array. Type name matches the web key. Empty question: local expression + 4 options works.',
  },
  percentage: {
    generator: MPG + ':363 generatePercentages; format case ' + PG + ':1887 (type stored as "percentages"); default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappersMissing.kt:15 PercentageScreenWrapper -> AdaptivePercentagePuzzleScreen (own generation; offline key "percentages")',
    webReads: 'question as display text; answer string; local generation when both empty',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Rows would be type "percentages", but the web page asks for "percentage" (and typeMap has no "percentages" alias), so such a row is never served to this component. If it were: the prompt would be the raw wrapper JSON and the answer column is "" (the answer sits inside the wrapper). Empty question: local "What is X% of Y?" works.',
  },
  average: {
    generator: MPG + ':424 generateAverage; format case ' + PG + ':1948; default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappers8.kt:49 AveragesScreenWrapper -> AdaptiveAveragePuzzleScreen (ignores question); "average" is NOT in the offline list so Android fetches a row but only uses its difficulty',
    webReads: 'question text containing "[a, b, c]" (regex) shown as chips; answer string; local generation when both empty',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Question is {numbers:[..],average,...} wrapped; the regex finds the first "[...]" in the JSON text (the numbers) so chips could render, but the prompt is the raw JSON and answer is "" (average only inside the wrapper), so any input is marked wrong. Type name matches the web key, so a stored row WOULD be served. Empty question: local average works.',
  },
  division: {
    generator: MPG + ':387 generateDivision; format case ' + PG + ':1937; default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappers8.kt:77 DivisionScreenWrapper -> DivisionPuzzleScreen (own generation; offline type)',
    webReads: 'question text; answer string; local generation when both empty',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Stored question {problems:[[dividend,divisor,quotient],...]} (several problems) with answer "9, 13, 12, 13" (inside the wrapper); the component is single-problem and shows the raw JSON as the question, with answer "" so nothing is correct. Type name matches the web key. Empty question: local "a ÷ b = ?" works.',
  },
  subtraction: {
    generator: MPG + ':484 generateSubtraction; format case ' + PG + ':1962; default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappersMissing.kt:202 SubtractionScreenWrapper -> AdaptiveSubtractionPuzzleScreen (own generation; offline type)',
    webReads: 'question text; answer string; local generation when both empty',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Same as division: {problems:[[minuend,subtrahend,difference]]} + multi-answer string; the component is single-expression and prints raw JSON with answer "". Type name matches the web key. Empty question: local subtraction works.',
  },
  discountprice: {
    generator: MPG + ':556 generateDiscounts; format case ' + PG + ':1989 (type stored as "discounts"); default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappersMissing.kt:42 DiscountPriceScreenWrapper (generates client-side with MathPuzzleGenerators.generateDiscounts and PriceOrderingPuzzleScreen; offline key "discounts")',
    webReads: 'question.originalPrice/price + discountPercent/discount (else raw question text); answer string final price',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Different game: backend/Android are "order these 3-5 items by final price" (items[{name,originalPrice,discountPercentage,finalPrice,originalIndex}], answer = correctOrder indices); web asks for one final price. Rows would be type "discounts" so the web page never receives them. If it did, the card shows the raw JSON text and the numeric input can never match (answer ""). Empty question: local single-item discount works.',
  },
  tipbubble: {
    generator: MPG + ':173 generateMathTipping; format case ' + PG + ':1921 (type stored as "mathtipping"); default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappers7.kt:599 TipBubbleScreenWrapper (own generation; offline key "mathtipping")',
    webReads: 'question.billAmount/bill + tipPercent/tip; answer string total',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Generator emits billAmount, tipPercentage (not tipPercent), tipAmount, isCorrect:true and answer "correct". The component would show the bill but "0%" tip (key name differs), and it asks for the bill+tip total, which the row does not contain. Rows are type "mathtipping", so the web page never receives them anyway. Empty question: local tip calculator works.',
  },
  subscription: {
    generator: MPG + ':519 generatePurchasing; format case ' + PG + ':1973 (type stored as "purchasing"); default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappersMissing.kt:138 SubscriptionScreenWrapper -> AdaptiveSubscriptionPuzzleScreen (own generation; SubscriptionPuzzleGenerator.kt; offline key "purchasing")',
    webReads: 'question.service + plans[{name,monthlyRate,period,discountPercent,totalCost,effectiveMonthly}]; options[] (defaults to plan names); answer = best plan name',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Different game: backend is "yearly total of one recurring payment" ({payment,frequency,purpose,yearlyTotal}, answer = total); web is "which plan is best value". No plans in the row -> "Service" heading, no plan cards, options [] -> nothing to tap. Rows are type "purchasing", so the web page never receives them. Empty question: local best-value game works.',
  },
  conversion: {
    generator: MPG + ':199 generateConversion; format case ' + PG + ':1998; default-branch store :3115',
    androidParser: AND + 'PuzzleScreenWrappersMissing.kt:170 ConversionScreenWrapper -> AdaptiveConversionPuzzleScreen / ConversionPuzzleGenerator.kt:46 (own generation; offline type; a "which side is bigger/equal" comparison game)',
    webReads: 'question.value/from/to/label (else raw question text); answer numeric string; 5% tolerance',
    verdict: 'MISMATCH',
    detail:
      MATH_WHY + 'Stored: {value1,unit1,value2,unit2,comparison:"equal"|"not equal",difficulty,hint}, answer "placeholder" (hard-coded in the formatter, ' + PG + ':2009). "conversion" IS in dailyPuzzles DB_BACKED_TYPES (dailyPuzzles.js:78), so existing rows are served to this component: it finds no value/from/to, shows the raw JSON as the prompt, and parseFloat("placeholder") is NaN so every answer is wrong. Needs a true/false "does A equal B?" UI or an adapter. Empty question: local conversion works.',
  },
  dualcard: {
    generator: 'none in web/backend (DualCardPuzzle.jsx header says the same); Android: ' + AND + 'LocalPuzzleGenerator.kt:147 (stub only)',
    androidParser: AND + 'PuzzleScreenWrappers5.kt:141 DualCardScreenWrapper -> AdaptiveDualCardPuzzleScreen (even-number / vowel-letter alternation game, own generation)',
    webReads: 'question {category, cardA, cardB, comparison, variant?, hidden?, units?}; options[] + answer text; generates locally via dualCardData.js when question and answer are empty',
    verdict: 'NO_GENERATOR',
    detail:
      'Page fallback works (async import of dualCardData.js builds a "compare two cards" puzzle with options). The Android game is a different one (is the number even / is the letter a vowel); its stub question is plain text, so the web component would show two empty cards, the sentence, and no option buttons (options []).',
  },
};
