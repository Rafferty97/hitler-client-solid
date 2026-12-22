import type { GameOutcome } from '../src/dm/game-outcome'
import { atPrompt, FASCIST_DECK, favour, LIBERAL_DECK, type BotGame, type GameSetup, type Strategy } from './support/driver'
import { expect, test } from './support/fixtures'

const pickHitler = (game: BotGame, options: string[]) =>
  options.find(n => game.role(n) === 'Hitler') ?? options[0]

const OUTCOMES: { outcome: GameOutcome; title: string; reason: string; strategy: Strategy; setup: GameSetup }[] = [
  {
    outcome: 'LiberalPolicyTrack',
    title: 'The liberals win!',
    reason: 'The liberals have completed their policy track',
    strategy: favour('Liberal'),
    setup: LIBERAL_DECK,
  },
  {
    outcome: 'FascistPolicyTrack',
    title: 'The fascists win!',
    reason: 'The fascists have completed their policy track',
    strategy: favour('Fascist'),
    setup: FASCIST_DECK,
  },
  {
    outcome: 'HitlerChancellor',
    title: 'The fascists win!',
    reason: 'Hitler has been elected chancellor',
    strategy: favour('Fascist', {
      nominate: (g, options) => (g.board.fascist_cards < 3 ? options[0] : pickHitler(g, options)),
      vote: () => true,
    }),
    setup: FASCIST_DECK,
  },
  {
    outcome: 'HitlerExecuted',
    title: 'The liberals win!',
    reason: 'Hitler has been executed',
    strategy: favour('Fascist', { target: pickHitler }),
    setup: FASCIST_DECK,
  },
]

for (const { outcome, title, reason, strategy, setup } of OUTCOMES) {
  test(`${outcome} is announced to everyone`, async ({ bots, openBoard, openPlayer }) => {
    const game = await bots.reach(7, atPrompt('GameOver'), strategy, setup)
    expect(game.promptAs('GameOver').outcome).toBe(outcome)
    const board = await openBoard(game.id)
    await expect(board.title).toHaveText(title)
    await expect(board.scene).toContainText(reason)

    const liberalsWin = title.includes('liberals')
    for (const role of ['Liberal', 'Fascist', 'Hitler'] as const) {
      const player = await openPlayer(game.id, game.withRole(role)[0])
      await expect(player.text('Game over')).toBeVisible()
      const won = (role === 'Liberal') === liberalsWin
      await expect(player.text(won ? 'You have won!' : 'You have been defeated!')).toBeVisible()
    }
  })
}

test('the winning policy ends the game without waiting for players', async ({ bots, openBoard, openPlayer }) => {
  const game = await bots.reach(
    5,
    g => g.prompt.type === 'CardReveal' && g.prompt.result === 'Liberal' && g.board.liberal_cards === 4,
    favour('Liberal'),
    LIBERAL_DECK
  )
  const board = await openBoard(game.id)
  const player = await openPlayer(game.id, 'ALEX')
  await expect(board.revealed('Liberal')).toHaveCount(1)
  await expect(board.title).toHaveText('The liberals win!')
  await expect(board.enacted('Liberal')).toHaveCount(5)
  await expect(player.text('Game over')).toBeVisible()
})

test('"Play again" deals a new game to the same players', async ({ bots, openBoard, openPlayer }) => {
  const game = await bots.reach(5, atPrompt('GameOver'))
  const board = await openBoard(game.id)
  const alex = await openPlayer(game.id, 'ALEX')
  const bob = await openPlayer(game.id, 'BOB')
  await alex.button('Play again').click()

  await expect(board.title).toHaveText('Night round')
  await expect(board.players).toHaveCount(5)
  await expect(board.enacted('Liberal')).toHaveCount(0)
  await expect(board.enacted('Fascist')).toHaveCount(0)
  await expect(board.deck).toHaveText('17')
  for (const player of [alex, bob]) await expect(player.button('Reveal role')).toBeVisible()
})

test('"End game" sends everyone away, ready for another game', async ({ bots, openBoard, openPlayer }) => {
  const game = await bots.reach(5, atPrompt('GameOver'))
  const board = await openBoard(game.id)
  const alex = await openPlayer(game.id, 'ALEX')
  const bob = await openPlayer(game.id, 'BOB')
  await alex.button('End game').click()

  await expect(alex.joinButton).toBeVisible()
  await expect(bob.joinButton).toBeVisible()
  await board.createButton.click()
  await expect(board.roomCode).toHaveText(/^[A-Z]{4}$/)
  const code = await board.roomCode.innerText()
  expect(code).not.toBe(game.id)
  await bob.join(code, 'BOB')
  await expect(bob.text('1 player has joined')).toBeVisible()
  await expect(board.players).toHaveCount(1)
})
