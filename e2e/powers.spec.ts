import { atNomination, atPhase, atPrompt, FASCIST_DECK, favour, LIBERAL_DECK, type BotGame } from './support/driver'
import { expect, test } from './support/fixtures'

for (const [players, tiles] of [
  [5, ['empty', 'empty', 'policy-peak', 'kill', 'kill-veto', 'fascist-win']],
  [6, ['empty', 'empty', 'policy-peak', 'kill', 'kill-veto', 'fascist-win']],
  [7, ['empty', 'investigate', 'election', 'kill', 'kill-veto', 'fascist-win']],
  [8, ['empty', 'investigate', 'election', 'kill', 'kill-veto', 'fascist-win']],
  [9, ['investigate', 'investigate', 'election', 'kill', 'kill-veto', 'fascist-win']],
  [10, ['investigate', 'investigate', 'election', 'kill', 'kill-veto', 'fascist-win']],
] as const) {
  test(`with ${players} players, the powers on the board are the ones that players get`, async ({
    bots,
    openBoard,
  }) => {
    const names: Record<string, string> = {
      PolicyPeak: 'policy-peak',
      InvestigatePlayer: 'investigate',
      SpecialElection: 'election',
      Execution: 'kill',
    }
    // Plays to the end, noting which power follows each fascist policy.
    const granted: string[] = Array(5).fill('empty')
    const game = await bots.reach(
      players,
      g => {
        const { type } = g.prompt
        if (names[type]) granted[g.board.fascist_cards - 1] = names[type]
        return type === 'GameOver' && g.prompt.outcome === 'FascistPolicyTrack'
      },
      favour('Fascist'),
      FASCIST_DECK
    )
    const board = await openBoard(game.id)
    expect(await board.track('Fascist')).toEqual(tiles)
    expect(await board.track('Liberal')).toEqual(['empty', 'empty', 'empty', 'empty', 'liberal-win'])
    expect(granted).toEqual(tiles.slice(0, 5).map(tile => tile.replace('kill-veto', 'kill')))
  })
}

test('policy peek shows the president the next three cards', async ({ bots, openBoard, openPlayer }) => {
  const game = await bots.reach(5, atPrompt('PolicyPeak'), favour('Fascist'), FASCIST_DECK)
  const { president } = game
  const { cards } = await game.waitForPrompt(president, 'PolicyPeak')
  const board = await openBoard(game.id)
  const player = await openPlayer(game.id, president)
  const other = await openPlayer(game.id, game.names.find(n => n !== president)!)

  await expect(board.title).toHaveText('Policy Peek')
  await other.expectWaiting()
  await expect(player.cards).toHaveCount(0)
  await player.button('Reveal cards').click()
  await player.expectCards(cards)
  await player.button('Done').click()
  await expect(board.title).toHaveText('Election')

  // The next government is dealt exactly the cards that were shown.
  await game.playUntil(atPhase('President'), favour('Fascist'))
  const hand = await game.waitForPrompt(game.president, 'PresidentDiscard')
  expect(hand.cards).toEqual(cards)
})

test("investigating shows the president a player's party, but not their role", async ({
  bots,
  openBoard,
  openPlayer,
}) => {
  // The second government, led by BOB, is the first to investigate.
  const game = await bots.reach(7, atPrompt('InvestigatePlayer'), favour('Fascist'), {
    ...FASCIST_DECK,
    roles: ['Liberal', 'Liberal', 'Hitler', 'Fascist', 'Fascist', 'Liberal', 'Liberal'],
    first_president: 0,
  })
  const { president } = game
  const [hitler] = game.withRole('Hitler')
  const board = await openBoard(game.id)
  const player = await openPlayer(game.id, president)

  await expect(board.title).toHaveText('Investigate Player')
  await expect(player.text('Choose a player to investigate')).toBeVisible()
  await expect(player.options).toHaveText(game.names.filter(n => n !== president))
  await player.button(hitler).click()

  await expect(player.text('Click to investigate')).toBeVisible()
  await expect(player.content).not.toContainText('Fascist')
  await player.button('View').click()
  await expect(player.content.locator('p')).toHaveText(new RegExp(`^${hitler} is\\sa Fascist$`))
  // Everyone can see who was investigated, but not the result.
  await expect(board.scene).toContainText(hitler)
  await expect(board.scene).not.toContainText('Fascist')

  await player.button('Done').click()
  await expect(board.title).toHaveText('Election')
})

test('a player cannot be investigated twice', async ({ bots, openPlayer }) => {
  let first: string | undefined
  const game = await bots.reach(
    9,
    g => atPrompt('InvestigatePlayer')(g) && g.board.fascist_cards === 2,
    favour('Fascist', {
      // The president at the next investigation can't be the one already investigated.
      target: (g, options) => (first = options.find(n => g.role(n) !== 'Hitler')!),
      vote: g => g.board.fascist_cards !== 1 || g.president !== first,
    }),
    FASCIST_DECK
  )
  const player = await openPlayer(game.id, game.president)
  await expect(player.options).toHaveText(game.names.filter(n => n !== game.president && n !== first))
})

test('a special election picks the next president, then the usual order resumes', async ({
  bots,
  openBoard,
  openPlayer,
}) => {
  const game = await bots.reach(7, atPrompt('SpecialElection'), favour('Fascist'), FASCIST_DECK)
  const { president } = game
  const after = (name: string, n: number) => game.names[(game.names.indexOf(name) + n) % 7]
  const chosen = after(president, 3)
  const board = await openBoard(game.id)
  const player = await openPlayer(game.id, president)

  await expect(board.title).toHaveText('Special Election')
  await expect(player.text('Choose the next president')).toBeVisible()
  await expect(player.options).toHaveText(game.names.filter(n => n !== president))
  await player.button(chosen).click()
  await expect(board.scene).toContainText(chosen)

  await expect(board.title).toHaveText('Election')
  await expect(board.scene).toContainText(chosen)
  await game.waitForBoard('the election', atNomination.bind(null, game))
  expect(game.president).toBe(chosen)

  await game.playUntil(g => atNomination(g) && g.president !== chosen, favour('Fascist', { vote: () => false }))
  expect(game.president).toBe(after(president, 1))
})

test.describe('execution', () => {
  const survivor = (game: BotGame) =>
    game.alive.find(n => n !== game.president && game.role(n) !== 'Hitler')!

  test('removes a player from the game', async ({ bots, openBoard, openPlayer }) => {
    const game = await bots.reach(7, atPrompt('Execution'), favour('Fascist'), FASCIST_DECK)
    const { president } = game
    const victim = survivor(game)
    const board = await openBoard(game.id)
    const presidentScreen = await openPlayer(game.id, president)
    const victimScreen = await openPlayer(game.id, victim)

    await expect(board.title).toHaveText('Execution')
    await expect(presidentScreen.text('Choose a player to execute')).toBeVisible()
    await expect(presidentScreen.options).toHaveText(game.names.filter(n => n !== president))
    await presidentScreen.button(victim).click()
    await expect(board.scene).toContainText(victim)

    await expect(board.title).toHaveText('Election')
    await expect(board.player(victim)).toHaveClass(/PlayerRail__dead/)
    await expect(board.player(victim)).toContainText('Not hitler!')
    await expect(victimScreen.text('You are dead')).toBeVisible()
    await expect(victimScreen.page.getByRole('button')).toHaveCount(0)
  })

  test('the dead do not vote and cannot be nominated', async ({ bots, openBoard, openPlayer }) => {
    const game = await bots.reach(7, g => atNomination(g) && g.alive.length === 6, favour('Fascist'), FASCIST_DECK)
    const victim = game.names.find(n => !game.alive.includes(n))!
    const presidentScreen = await openPlayer(game.id, game.president)
    const board = await openBoard(game.id)
    await expect(presidentScreen.options).not.toHaveCount(0)
    await expect(presidentScreen.button(victim)).toHaveCount(0)

    await presidentScreen.options.first().click()
    await game.waitForBoard('a nominee', p => p.type === 'Election' && p.chancellor != null)
    await game.vote(false)
    await expect(board.shownVotes).toHaveCount(6)
  })
})

test('after three fascist policies, an elected chancellor is shown not to be Hitler', async ({ bots, openBoard }) => {
  const canBeHitler = (g: BotGame) => atPhase('President')(g) && g.board.fascist_cards >= 3
  const game = await bots.reach(7, canBeHitler, favour('Fascist'), FASCIST_DECK)
  const board = await openBoard(game.id)
  await expect(board.player(game.chancellor)).toContainText('Not hitler!')
})

test('Hitler can safely be chancellor before three fascist policies', async ({ bots, openBoard }) => {
  const game = await bots.reach(
    5,
    g => atPhase('President')(g) && g.role(g.chancellor) === 'Hitler',
    favour('Liberal', {
      nominate: (g, options) => options.find(n => g.role(n) === 'Hitler') ?? options[0],
      vote: () => true,
    }),
    LIBERAL_DECK
  )
  expect(game.board.fascist_cards).toBeLessThan(3)
  const board = await openBoard(game.id)
  await expect(board.title).toHaveText('Legislative Session')
  await expect(board.rail).not.toContainText('Not hitler!')
})
