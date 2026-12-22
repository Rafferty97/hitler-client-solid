import { atNomination, atPrompt, atVote, deck, favour } from './support/driver'
import { expect, test } from './support/fixtures'

test('the president nominates a chancellor', async ({ bots, openBoard, openPlayer }) => {
  const game = await bots.reach(5, atNomination)
  const { president } = game
  const others = game.names.filter(n => n !== president)
  const board = await openBoard(game.id)
  const presidentScreen = await openPlayer(game.id, president)
  const otherScreen = await openPlayer(game.id, others[0])

  await expect(board.title).toHaveText('Election')
  await expect(board.scene).toContainText(president)
  await expect(presidentScreen.text('Nominate a chancellor')).toBeVisible()
  await expect(presidentScreen.options).toHaveText(others)
  await otherScreen.expectWaiting()

  await presidentScreen.button(others[1]).click()
  await expect(board.scene).toContainText(others[1])
  await expect(board.page.locator('.modals__VoteNow')).not.toHaveClass(/modals__hidden/)
  for (const screen of [presidentScreen, otherScreen]) {
    await expect(screen.text('Cast your vote')).toBeVisible()
  }
})

test('with 5 players, only the last chancellor is ineligible', async ({ bots, openPlayer }) => {
  const game = await bots.reach(5, g => atNomination(g) && g.board.last_government != null)
  const last = game.board.last_government!
  const eligible = game.names.filter(n => n !== game.president && n !== game.nameOf(last.chancellor))
  expect(eligible).toContain(game.nameOf(last.president))
  const player = await openPlayer(game.id, game.president)
  await expect(player.options).toHaveText(eligible)
})

test('with 6 players, the last president is ineligible too', async ({ bots, openPlayer }) => {
  const game = await bots.reach(6, g => atNomination(g) && g.board.last_government != null)
  const last = game.board.last_government!
  const ineligible = [game.president, game.nameOf(last.chancellor), game.nameOf(last.president)]
  const player = await openPlayer(game.id, game.president)
  await expect(player.options).toHaveText(game.names.filter(n => !ineligible.includes(n)))
})

test('votes stay secret until everyone has voted', async ({ bots, openBoard, openPlayer }) => {
  const game = await bots.reach(5, atVote)
  const board = await openBoard(game.id)
  const alex = await openPlayer(game.id, 'ALEX')
  const bob = await openPlayer(game.id, 'BOB')

  await alex.button('Ja!').click()
  await alex.expectWaiting()
  await game.vote(name => name !== 'CHARLIE', ['ALEX', 'BOB'])
  await expect(bob.text('Cast your vote')).toBeVisible()
  await expect(board.shownVotes).toHaveCount(0)

  await bob.button('Nein!').click()
  await expect(board.shownVotes).toHaveText(['JA!', 'NEIN!', 'NEIN!', 'JA!', 'JA!'])
  await expect(board.page.locator('.modals__VoteResult')).toHaveText('JA!')
})

test('a successful election leads to a legislative session', async ({ bots, openBoard }) => {
  const game = await bots.reach(5, atVote)
  const { president, nominee } = game
  const board = await openBoard(game.id)
  await game.vote(true)
  // The board moves on by itself.
  await expect(board.title).toHaveText('Legislative Session')
  await expect(board.scene).toContainText('The president is discarding a policy.')
  await expect(board.player(president)).toContainText('(P)')
  await expect(board.player(nominee!)).toContainText('(C)')
  await expect(board.deck).toHaveText('14')
})

test('a failed election advances the tracker and passes on the presidency', async ({ bots, openBoard }) => {
  const game = await bots.reach(5, atVote)
  const next = game.names[(game.names.indexOf(game.president) + 1) % 5]
  const board = await openBoard(game.id)
  await board.expectElectionTracker(0)
  await game.vote(false)
  await expect(board.page.locator('.modals__VoteResult')).toHaveText('NEIN!')
  await board.expectElectionTracker(1)

  await game.waitForBoard('the next election', () => atNomination(game))
  await expect(board.scene).toContainText(next)
  await board.expectElectionTracker(1)
  await expect(board.deck).toHaveText('17')
})

test('a tied vote fails', async ({ bots, openBoard }) => {
  const game = await bots.reach(6, atVote)
  const board = await openBoard(game.id)
  await game.vote(name => game.names.indexOf(name) < 3)
  await expect(board.page.locator('.modals__VoteResult')).toHaveText('NEIN!')
})

test('three failed elections cause chaos', async ({ bots, openBoard, openPlayer }) => {
  const nobody = favour('Liberal', { vote: () => false })
  const game = await bots.reach(5, g => atVote(g) && g.board.election_tracker === 2, nobody)
  const board = await openBoard(game.id)
  const player = await openPlayer(game.id, 'ALEX')
  await board.expectElectionTracker(2)
  await game.vote(false)
  await board.expectElectionTracker(3)

  await expect(board.chaos).toBeVisible()
  const { result, chaos } = game.promptAs('CardReveal')
  expect(chaos).toBe(true)
  await expect(board.revealed(result)).toHaveCount(1)
  await expect(player.text('Ready to continue?')).toBeVisible()
  await board.expectElectionTracker(0)
  await game.confirmReveal()
  await expect(board.enacted(result)).toHaveCount(1)
  await expect(board.deck).toHaveText('16')
})

test('chaos resets term limits', async ({ bots, openPlayer, openBoard }) => {
  let chaos = false
  const game = await bots.reach(
    6,
    g => {
      if (g.prompt.type === 'CardReveal' && g.prompt.chaos) chaos = true
      return chaos && atNomination(g)
    },
    favour('Liberal', { vote: g => g.board.last_government == null })
  )
  const player = await openPlayer(game.id, game.president)
  await expect(player.options).toHaveText(game.names.filter(n => n !== game.president))
  const board = await openBoard(game.id)
  await expect(board.rail).not.toContainText('(C)')
})

test('a policy enacted by chaos does not grant its power', async ({ bots }) => {
  // The third fascist policy would normally let the president peek at the deck.
  const game = await bots.reach(
    5,
    g => g.prompt.type === 'CardReveal' && g.prompt.chaos && g.prompt.result === 'Fascist' && g.board.fascist_cards === 2,
    favour('Fascist', { vote: g => g.board.fascist_cards < 2 }),
    // Two governments, then the card that chaos will enact.
    { deck: deck('FFL FFL F') }
  )
  await game.playUntil(g => !atPrompt('CardReveal')(g))
  expect(game.board.fascist_cards).toBe(3)
  expect(game.prompt.type).toBe('Election')
})
