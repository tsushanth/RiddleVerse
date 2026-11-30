// Public /play pages: the classic games end in a blocking result dialog. Its Continue button hands the
// result to the page through onAnswer and then expects the page to move on; without a new round the finished
// board and its dialog stay on screen and Continue appears to do nothing.
export function startsNextRoundOnAnswer(game) {
  return !!game && game.category === 'classic'
}
