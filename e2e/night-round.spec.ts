import type { Role } from '../src/dm/role'
import type { BotGame } from './support/driver'
import { expect, test } from './support/fixtures'
import type { PlayerScreen } from './support/screens'

async function expectRevealed(player: PlayerScreen, role: Role, knows: [string, string][]) {
  await expect(player.text('Click reveal to uncover your secret role.')).toBeVisible()
  await expect(player.page.locator('.PlayerApp__SecretRole')).toBeHidden()
  await player.button('Reveal role').click()
  await expect(player.page.locator('.PlayerApp__SecretRole')).toHaveText(role)
  const rows = player.page.locator('.PlayerApp__PlayerTable tr')
  await expect(rows).toHaveCount(knows.length)
  for (const [i, [name, theirRole]] of knows.entries()) {
    await expect(rows.nth(i).locator('td')).toHaveText([name, theirRole])
  }
}

/** The fascists that the given player should be told about. */
const fascistsExcept = (game: BotGame, me: string) =>
  game.names
    .filter(name => name !== me && game.role(name) !== 'Liberal')
    .map((name): [string, string] => [name, game.role(name)])

test('with 5 players, Hitler and the fascist know each other', async ({ bots, openPlayer }) => {
  const game = await bots.started(5)
  const [hitler] = game.withRole('Hitler')
  const [fascist] = game.withRole('Fascist')
  expect(game.withRole('Liberal')).toHaveLength(3)

  const hitlerScreen = await openPlayer(game.id, hitler)
  await expectRevealed(hitlerScreen, 'Hitler', [[fascist, 'Fascist']])
  await expect(hitlerScreen.text('Hitler knows the identity of the ordinary fascist')).toBeVisible()

  const fascistScreen = await openPlayer(game.id, fascist)
  await expectRevealed(fascistScreen, 'Fascist', [[hitler, 'Hitler']])
})

test('with 7 players, the fascists know Hitler but Hitler does not know them', async ({ bots, openPlayer }) => {
  const game = await bots.started(7)
  const [hitler] = game.withRole('Hitler')
  const fascists = game.withRole('Fascist')
  expect(fascists).toHaveLength(2)

  const hitlerScreen = await openPlayer(game.id, hitler)
  await expectRevealed(hitlerScreen, 'Hitler', [])
  await expect(hitlerScreen.text('Hitler does not know who their fellow fascists are')).toBeVisible()

  for (const name of fascists) {
    await expectRevealed(await openPlayer(game.id, name), 'Fascist', fascistsExcept(game, name))
  }
})

test('an ordinary game deals its roles at random', async ({ bots }) => {
  // Every other test chooses its setup; this one is created in the way that the real client does it.
  const game = await bots.started(5, null)
  const roles = game.names.map(name => game.role(name))
  expect(roles.sort()).toEqual(['Fascist', 'Hitler', 'Liberal', 'Liberal', 'Liberal'])
  await game.endNight()
})

test('liberals know nobody', async ({ bots, openPlayer }) => {
  const game = await bots.started(5)
  const player = await openPlayer(game.id, game.withRole('Liberal')[0])
  await expectRevealed(player, 'Liberal', [])
  await expect(player.text('Liberals do not know the identity of any other player')).toBeVisible()
})

test('the election starts once everybody is done', async ({ bots, openPlayer, openBoard }) => {
  const game = await bots.started(5)
  const board = await openBoard(game.id)
  const player = await openPlayer(game.id, 'ALEX')
  await expect(board.title).toHaveText('Night round')
  // The role is concealed until the player chooses to reveal it.
  await expect(player.button('Reveal role')).toBeVisible()
  await expect(player.roleTab).toBeHidden()

  await game.endNight(['ALEX'])
  await expect(board.title).toHaveText('Night round')
  await player.button('Reveal role').click()
  await player.button('Done').click()
  await expect(board.title).toHaveText('Election')
  await expect(player.roleTab).toBeVisible()
})

test('the secret role tab opens on demand and closes itself', async ({ bots, openPlayer }) => {
  const game = await bots.started(5)
  await game.endNight()
  const player = await openPlayer(game.id, 'BOB')
  const role = player.page.locator('.PlayerApp__Role')
  const tab = player.page.getByText('Secret Role', { exact: true })
  await player.expectRole(game.role('BOB'))

  await expect(role).not.toBeInViewport({ ratio: 0.5 })
  await tab.click()
  await expect(role).toBeInViewport({ ratio: 0.9 })
  await expect(role).not.toBeInViewport({ ratio: 0.5 })

  await tab.click()
  await expect(role).toBeInViewport({ ratio: 0.9 })
  await role.click()
  await expect(role).not.toBeInViewport({ ratio: 0.5, timeout: 2000 })
})
