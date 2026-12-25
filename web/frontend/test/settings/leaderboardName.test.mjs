// The "Leaderboard name" field keeps only what the server accepts, so it never needs an error message.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanNameInput, savableName } from '../../src/utils/leaderboardName.js'

test('drops characters the server refuses and caps at 20', () => {
  assert.equal(cleanNameInput('me@mail.com'), 'memail.com')
  assert.equal(cleanNameInput('<b>Hi</b>'), 'bHib')
  assert.equal(cleanNameInput('  _Pro  Player'), 'Pro Player')
  assert.equal(cleanNameInput('x'.repeat(30)).length, 20)
  assert.equal(cleanNameInput('Μιχάλης'), 'Μιχάλης')
  assert.equal(cleanNameInput("O'Neil-2"), "O'Neil-2")
})

test('savable: empty clears; 1 character is not sent', () => {
  assert.equal(savableName(''), '')
  assert.equal(savableName('A'), null)
  assert.equal(savableName(' Ann '), 'Ann')
})
