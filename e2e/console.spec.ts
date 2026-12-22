import { expect, test } from './support/fixtures'

test('the developer console seats several players on one page', async ({ page, bots }) => {
  const game = await bots.lobby(0)
  await page.goto(`/console?game=${game.id}&num=6`)
  await expect(page.locator('.PlayerApp__PlayerApp')).toHaveCount(6)
  await expect(page.getByText('6 players have joined')).toHaveCount(6)
  await page.getByRole('button', { name: 'Start' }).first().click()
  await expect(page.getByRole('button', { name: 'Reveal role' })).toHaveCount(6)
})
