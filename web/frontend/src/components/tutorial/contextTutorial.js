// ---- Context Switch: a guided practice round (see guidedLogic.js), written from the signed-in puzzle page as it really looks:
// counters, Difficulty card, streak badge, then the round card (clock, word, sentence, question, answers A to D) and, after
// an answer, the result banner with Next Puzzle. The game never moves on by itself, so neither does the practice.
// The highlight, the label and the text name the same control; nothing is described by colour alone.
import { init, reduce } from './contextModel.js'

export const contextSwitch = {
  slug: 'contextswitch',
  title: 'Context Switch',
  guided: true,
  stage: 'contextswitch',
  model: { init, reduce },
  steps: [
    {
      say: 'Each round shows one word in a box (here: cast) and a sentence with a blank where that word goes: "The ___ of the play took a bow." One word can mean different things: cast can mean the actors of a play, to throw, or a medical wrap. The bar and clock at the top of the card count down, and at 0:00 the round counts as wrong.',
      look: ['timer', 'word', 'sentence'],
    },
    {
      say: 'Under the sentence the game asks: What does the word mean in this context? Four meanings are listed, lettered A, B, C and D. Exactly one is the meaning the word has in this sentence. The other three are meanings of other words.',
      look: ['prompt', 'options'],
    },
    {
      say: 'Which meaning fits "The ___ of the play took a bow"? The actors. Tap option C, Actors. Bird, Lightning and Machine are meanings of other words, and none of them can take a bow. One tap is your answer: there is no Submit button and no undo.',
      look: ['word', 'sentence', 'prompt', 'options'],
      do: [{ id: 'pick:2', label: 'Tap option C' }],
      ok: 'Right: Actors turns green and the other answers fade.',
    },
    {
      say: 'About a second later the card shows the result: "Correct! +10 points" and "+10 coins earned". The coin and trophy counters at the top went up by 10 and the badge says "1 streak!". The game does not move on by itself. Press Next Puzzle.',
      show: 'result',
      look: ['header', 'streak', 'result'],
      do: [{ id: 'nextpuzzle', label: 'Press Next Puzzle' }],
      ok: 'A new word and a fresh clock load.',
    },
    {
      say: 'This is only an example of a wrong answer, which you did not give. The answer you tap turns red for a moment, then the card says "Incorrect" with "Your answer" and "Correct answer", and the streak badge disappears (streak back to 0). Running out of time gives the same card without the "Your answer" line. The Next Puzzle button follows in both cases.',
      show: 'wrong',
      look: ['header', 'streak', 'result'],
    },
    {
      say: 'Around the card: the coin counter and the trophy counter at the top each grow by 10 for every right answer. The Difficulty card has Easy selected; the four locked levels show a lock and 5, 10, 20 and 50 coins. The streak badge counts right answers in a row. Press Play now to start.',
      look: ['header', 'difficulty', 'streak'],
    },
  ],
}
