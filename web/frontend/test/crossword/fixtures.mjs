// Crossword fixtures. SHAPE_A is what the backend generator stores (and Android/iOS read); SHAPE_B is the older web-only shape.
//
//   P L A N E      1 Across PLANE   1 Down PEARL
//   E . . . L      3 Across LEMON   2 Down ELFIN
//   A . . . F
//   R . . . I
//   L E M O N
export const SHAPE_A = {
  matrix: [
    ['P', 'L', 'A', 'N', 'E'],
    ['E', '_', '_', '_', 'L'],
    ['A', '_', '_', '_', 'F'],
    ['R', '_', '_', '_', 'I'],
    ['L', 'E', 'M', 'O', 'N'],
  ],
  width: 5,
  height: 5,
  words: [
    { word: 'PLANE', hint: 'Flying vehicle', startX: 0, startY: 0, direction: 'horizontal', length: 5 },
    { word: 'PEARL', hint: 'Gem from an oyster', startX: 0, startY: 0, direction: 'vertical', length: 5 },
    { word: 'ELFIN', hint: 'Small and fairylike', startX: 4, startY: 0, direction: 'vertical', length: 5 },
    { word: 'LEMON', hint: 'Yellow citrus fruit', startX: 0, startY: 4, direction: 'horizontal', length: 5 },
  ],
}

//   C A T      1 Across CAT   3 Across WEB
//   O # A      1 Down COW     2 Down TAB
//   W E B
export const SHAPE_B = {
  matrix: [['C', 'A', 'T'], ['O', '#', 'A'], ['W', 'E', 'B']],
  acrossClues: [{ number: 1, clue: 'Feline' }, { number: 3, clue: 'Spider network' }],
  downClues: ['1. Farm animal', '2. Pull-tab'],
}
