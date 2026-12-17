import { expect, test } from '@playwright/test';

// Dans un navigateur, l'app lit des pages d'exemple (le vrai site n'est joignable que depuis l'app native).
test("se connecte et affiche l'accueil", async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Nom de famille ou identifiant').fill('demo');
  await page.getByLabel('Mot de passe').fill('demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Porte-monnaie')).toBeVisible();
});
