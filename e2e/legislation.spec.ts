import { atNomination, atPhase, atPrompt, deck, FASCIST_DECK, favour } from './support/driver'
import { expect, test } from './support/fixtures'

test('the president and chancellor each discard a policy', async ({ bots, openBoard, openPlayer }) => {
  // One of each party, so that enacting the wrong card can't go unnoticed.
  const game = await bots.reach(5, atPhase('President'), undefined, { deck: deck('LLF') })
  const { president, chancellor } = game
  const { cards } = await game.waitForPrompt(president, 'PresidentDiscard')
  const board = await openBoard(game.id)
  const presidentScreen = await openPlayer(game.id, president)
  const chancellorScreen = await openPlayer(game.id, chancellor)

  await expect(presidentScreen.text('Choose a policy to discard')).toBeVisible()
  await presidentScreen.expectCards(cards)
  await chancellorScreen.expectWaiting()
  await presidentScreen.discard(1)

  await expect(board.scene).toContainText('The chancellor is discarding a policy.')
  await presidentScreen.expectWaiting()
  const remaining = [cards[0], cards[2]]
  await chancellorScreen.expectCards(remaining)
  await expect(chancellorScreen.button('Veto agenda')).toBeHidden()
  await chancellorScreen.discard(0)

  await expect(board.revealed(remaining[1])).toHaveCount(1)
  expect(game.promptAs('CardReveal').result).toBe(remaining[1])
})

test('a discard can be undone until it is confirmed', async ({ bots, openPlayer }) => {
  const game = await bots.reach(5, atPhase('President'))
  const { cards } = await game.waitForPrompt(game.president, 'PresidentDiscard')
  const player = await openPlayer(game.id, game.president)
  await player.expectCards(cards)
  await expect(player.button('Confirm')).toBeHidden()

  await player.cards.nth(2).click()
  await expect(player.text('Play these policies?')).toBeVisible()
  await expect(player.cards.nth(2)).toHaveCSS('opacity', '0')
  await player.button('Undo').click()
  await expect(player.text('Choose a policy to discard')).toBeVisible()
  await expect(player.cards.nth(2)).toHaveCSS('opacity', '1')

  await player.discard(0)
  const chancellor = await game.waitForPrompt(game.chancellor, 'ChancellorDiscard')
  expect(chancellor.cards).toEqual([cards[1], cards[2]])
})

test('players outside the government see nothing', async ({ bots, openPlayer }) => {
  const game = await bots.reach(5, atPhase('President'))
  const outsider = game.names.find(n => n !== game.president && n !== game.chancellor)!
  const player = await openPlayer(game.id, outsider)
  await player.expectWaiting()
  await expect(player.cards).toHaveCount(0)
})

test('the policy is enacted after everyone is ready to continue', async ({ bots, openBoard, openPlayer }) => {
  const game = await bots.reach(5, atPrompt('CardReveal'))
  const { result } = game.promptAs('CardReveal')
  const board = await openBoard(game.id)
  const player = await openPlayer(game.id, 'ALEX')

  // Players must wait for the board to finish its reveal.
  await expect(board.revealed(result)).toHaveCount(1)
  await player.expectWaiting()
  await expect(player.text('Ready to continue?')).toBeVisible()
  await expect(board.enacted(result)).toHaveCount(0)

  await game.confirmReveal(['ALEX'])
  await expect(board.enacted(result)).toHaveCount(0)
  await player.button('Yes').click()
  await expect(board.enacted(result)).toHaveCount(1)
  await expect(board.title).toHaveText('Election')
})

test('the discard pile is reshuffled when fewer than three cards remain', async ({ bots, openBoard }) => {
  // Five governments use 15 of the 17 cards, leaving two.
  const balanced = favour('Liberal', {
    discard: (g, cards) => {
      const wanted = g.board.liberal_cards < g.board.fascist_cards ? 'Liberal' : 'Fascist'
      return Math.max(0, cards.findIndex(card => card !== wanted))
    },
  })
  const enacted = (g: { board: { liberal_cards: number; fascist_cards: number } }) =>
    g.board.liberal_cards + g.board.fascist_cards
  const game = await bots.reach(5, g => atNomination(g) && enacted(g) === 5, balanced, FASCIST_DECK)
  const board = await openBoard(game.id)
  await expect(board.deck).toHaveText('12')
  await expect(board.enacted('Liberal')).toHaveCount(game.board.liberal_cards)
  await expect(board.enacted('Fascist')).toHaveCount(game.board.fascist_cards)
})

test.describe('veto', () => {
  const canVeto = (g: Parameters<ReturnType<typeof atPhase>>[0]) =>
    atPhase('Chancellor')(g) && g.board.fascist_cards === 5

  test('is agreed to by the president', async ({ bots, openBoard, openPlayer }) => {
    const game = await bots.reach(7, canVeto, favour('Fascist'), FASCIST_DECK)
    const { president, chancellor } = game
    const board = await openBoard(game.id)
    const presidentScreen = await openPlayer(game.id, president)
    const chancellorScreen = await openPlayer(game.id, chancellor)

    await chancellorScreen.button('Veto agenda').click()
    await expect(board.scene).toContainText('The chancellor has called for a veto!')
    await chancellorScreen.expectWaiting()
    await expect(presidentScreen.text('Do you approve the veto?')).toBeVisible()
    await presidentScreen.button('Approve').click()

    await expect(board.page.getByText('VETOED!', { exact: true })).toBeVisible()
    await board.expectElectionTracker(1)
    await expect(board.title).toHaveText('Election')
    await board.expectElectionTracker(1)
    await expect(board.enacted('Fascist')).toHaveCount(5)
  })

  test('is rejected by the president, forcing the chancellor to choose', async ({ bots, openBoard, openPlayer }) => {
    const game = await bots.reach(7, canVeto, favour('Fascist'), FASCIST_DECK)
    const { president, chancellor } = game
    const { cards } = await game.waitForPrompt(chancellor, 'ChancellorDiscard')
    const board = await openBoard(game.id)
    const presidentScreen = await openPlayer(game.id, president)
    const chancellorScreen = await openPlayer(game.id, chancellor)

    await chancellorScreen.button('Veto agenda').click()
    await presidentScreen.button('Reject').click()
    await expect(board.scene).toContainText('The president has rejected the veto.')
    await chancellorScreen.expectCards(cards)
    await expect(chancellorScreen.button('Veto agenda')).toBeHidden()
    await chancellorScreen.discard(0)
    await expect(board.revealed(cards[1])).toHaveCount(1)
  })

  test('causes chaos when it follows two failed elections', async ({ bots, openBoard }) => {
    const game = await bots.reach(
      7,
      g => atPhase('VetoApproved')(g) && g.board.election_tracker === 2,
      favour('Fascist', {
        vote: g => g.board.fascist_cards < 5 || g.board.election_tracker === 2,
        callVeto: () => true,
        approveVeto: () => true,
      }),
      FASCIST_DECK
    )
    const board = await openBoard(game.id)
    await board.expectElectionTracker(3)
    await expect(board.chaos).toBeVisible()
  })
})
