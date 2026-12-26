import { expect, test } from '@playwright/test';

test('renders the products remote with the shell API configuration', async ({
  page,
}) => {
  await page.route('http://localhost:4200/api/products', (route) =>
    route.fulfill({
      json: [
        { id: 'ci-product', name: 'CI catalogue item', price: 42, stock: 7 },
      ],
    })
  );

  await page.goto('http://localhost:4200/products');

  await expect(
    page.getByRole('heading', { name: 'Products', exact: true })
  ).toBeVisible();
  await expect(
    page.getByText('1 products available', { exact: true })
  ).toBeVisible();
  const card = page
    .getByRole('article')
    .filter({ hasText: 'CI catalogue item' });
  await expect(card).toBeVisible();
  await expect(card.getByText('7 in stock')).toBeVisible();
});
