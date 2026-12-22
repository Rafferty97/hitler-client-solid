import { expect, test } from './support/fixtures'
import { BoardScreen, PlayerScreen } from './support/screens'

// In production this page is served at "/".
test.beforeEach(({ page }) => page.goto('/home.html'))

test('"Create Game" goes straight to the lobby of a new game', async ({ page }) => {
  await page.getByRole('link', { name: 'Create Game' }).click()
  const board = new BoardScreen(page)
  await board.resume()
  await expect(board.roomCode).toHaveText(/^[A-Z]{4}$/)
})

test('"New Board Screen" asks for a room code', async ({ page }) => {
  await page.getByRole('link', { name: 'New Board Screen' }).click()
  await expect(new BoardScreen(page).roomCodeInput).toBeVisible()
})

test('"New Player" asks for a room code and name', async ({ page }) => {
  await page.getByRole('link', { name: 'New Player' }).click()
  const player = new PlayerScreen(page)
  await expect(player.roomCode).toBeVisible()
  await expect(player.nameInput).toBeVisible()
})
