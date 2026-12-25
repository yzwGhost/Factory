import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { E2E_INITIAL_PASSWORD, E2E_NEW_PASSWORD, E2E_USERNAME } from './constants';

async function dragHandle(page: Page, source: Locator, target: Locator): Promise<void> {
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  if (!sourceBox || !targetBox) throw new Error('Handle is not visible');
  const sx = sourceBox.x + sourceBox.width / 2;
  const sy = sourceBox.y + sourceBox.height / 2;
  const tx = targetBox.x + targetBox.width / 2;
  const ty = targetBox.y + targetBox.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.move((sx + tx) / 2, (sy + ty) / 2, { steps: 8 });
  await page.mouse.move(tx, ty, { steps: 8 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}

async function loginWithPassword(page: Page, password: string): Promise<void> {
  await page.locator('#login-username').fill(E2E_USERNAME);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
}

test('first play: auth, permanent world, build, connect, produce, save, reload and delete guard', async ({ page }) => {
  const errors: string[] = [];
  const ignoreConsole = (text: string) =>
    text.includes('401') || text.includes('Failed to load resource: the server responded with a status of 401');
  page.on('pageerror', (error) => errors.push('PAGEERROR: ' + error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !ignoreConsole(message.text())) {
      errors.push('CONSOLE: ' + message.text());
    }
  });

  await page.goto('/');
  await expect(page.locator('#login-username')).toHaveValue('');
  await expect(page.locator('#login-password')).toHaveValue('');
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('新游戏');
  await expect(page.locator('body')).not.toContainText('注册');

  // Initial login forces a password change before any game API can be used.
  await loginWithPassword(page, E2E_INITIAL_PASSWORD);
  await expect(page.getByRole('heading', { name: '修改初始密码' })).toBeVisible();
  await page.locator('#current-password').fill(E2E_INITIAL_PASSWORD);
  await page.locator('#new-password').fill(E2E_NEW_PASSWORD);
  await page.locator('#confirm-password').fill(E2E_NEW_PASSWORD);
  await page.getByRole('button', { name: '确认修改密码' }).click();
  await expect(page.getByText('密码已修改，请使用新密码重新登录')).toBeVisible();
  await expect(page.locator('#login-username')).toHaveValue('');
  await expect(page.locator('#login-password')).toHaveValue('');

  // Old password is rejected with a uniform message.
  await loginWithPassword(page, E2E_INITIAL_PASSWORD);
  await expect(page.locator('.form-error')).toContainText('账号或密码错误');

  // New password logs in and automatically enters the unique bound base.
  await loginWithPassword(page, E2E_NEW_PASSWORD);
  await expect(page.locator('.game-shell')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.status-bar')).toContainText('矿区 23');
  await expect(page.locator('.status-bar')).toContainText('建筑 0');
  await expect(page.locator('.status-bar')).toContainText('连接 0');
  await expect(page.locator('.resource-node').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.resource-node .asset-fallback')).toHaveCount(0);
  await expect(page.locator('.resource-region')).toHaveCount(12);
  // The left building palette no longer contains the 选择 / 统计 shortcuts.
  await expect(page.locator('.palette')).not.toContainText('选择');
  await expect(page.locator('.palette')).not.toContainText('统计');
  await expect(page.locator('.palette__extra')).toHaveCount(0);

  // The account's permanent map is randomly shuffled inside rarity tiers, so pick
  // whichever common ore zone is actually visible in this account's initial view.
  const commonRecipes: Record<string, { oreName: string; recipeName: string; outputName: string }> = {
    iron_ore: { oreName: '铁矿', recipeName: '铁板', outputName: '铁板' },
    copper_ore: { oreName: '铜矿', recipeName: '铜板', outputName: '铜板' },
    stone: { oreName: '石矿', recipeName: '石砖', outputName: '石砖' },
    coal: { oreName: '煤矿', recipeName: '碳材料', outputName: '碳材料' },
    quartz: { oreName: '石英矿', recipeName: '玻璃', outputName: '玻璃' },
  };
  const visibleResourceIds = await page
    .locator('.resource-node')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-node-id') ?? ''));
  const chosenZoneId = visibleResourceIds.find((id) => commonRecipes[id.split(':')[0]] !== undefined);
  if (!chosenZoneId) throw new Error('No visible common resource zone found');
  const chosenRecipe = commonRecipes[chosenZoneId.split(':')[0]];
  const chosenZoneLabel = chosenRecipe.oreName + '区 ' + (chosenZoneId.endsWith(':0') ? 'A' : 'B');
  // Every resource zone has four ore-output connection points, one on each side.
  const resourcePorts = await page
    .locator('.resource-node[data-node-id="' + chosenZoneId + '"] .factory-handle')
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        dir: node.getAttribute('data-port-dir') ?? '',
        edge: node.getAttribute('data-port-edge') ?? '',
      })),
    );
  expect(resourcePorts).toHaveLength(4);
  expect(resourcePorts.every((port) => port.dir === 'out')).toBe(true);
  expect(resourcePorts.map((port) => port.edge).sort()).toEqual(['bottom', 'left', 'right', 'top']);

  // No new-game, seed or map reset controls exist in the game UI.
  await expect(page.locator('body')).not.toContainText('新游戏');
  await expect(page.locator('body')).not.toContainText('种子');
  await expect(page.locator('body')).not.toContainText('重新开始');

  // Compute a clear construction strip to the right of the enlarged resource belt.
  const resourceBoxes = await page.locator('.resource-node').evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { right: rect.right, bottom: rect.bottom };
    }),
  );
  const maxResourceRight = Math.max(...resourceBoxes.map((box) => box.right));
  const baseX = Math.min(1040, Math.max(760, Math.round(maxResourceRight + 70)));
  const lineY = 280;

  // Build one mining drill, one smelter and one storage from the toolbar palette.
  const place = async (toolLabel: string, x: number, y: number) => {
    await page.locator('.palette__item').filter({ hasText: toolLabel }).click();
    await page.mouse.click(x, y);
  };
  await place('采矿机', baseX, lineY);
  await expect(page.locator('.building-node[data-building-id="NF-MIN-001"]')).toBeVisible();
  // Left click / placement does not open the drawer; only the context menu "属性" does.
  await expect(page.locator('.inspector')).toHaveCount(0);

  await place('冶炼炉', baseX + 160, lineY);
  await expect(page.locator('.building-node[data-building-id="NF-SML-002"]')).toBeVisible();
  await expect(page.locator('.inspector')).toHaveCount(0);

  const smelterNode = page.locator('.building-node[data-building-id="NF-SML-002"]');
  await smelterNode.click({ button: 'right' });
  await expect(page.locator('.context-menu')).toBeVisible();
  await expect(page.locator('.context-menu__item')).toHaveCount(2);
  await expect(page.locator('.context-menu__item[data-action="reverse"]')).toHaveCount(0);
  await page.locator('.context-menu__item[data-action="inspect"]').click();
  await expect(page.locator('.context-menu')).toHaveCount(0);
  await expect(page.locator('.inspector__title h2')).toHaveText('冶炼炉');
  await expect(page.locator('.recipe-button')).toContainText('选择配方');
  await page.locator('.recipe-button').click();
  await expect(page.locator('.picker')).toBeVisible();
  await page.locator('.recipe-card').filter({ hasText: chosenRecipe.recipeName }).click();
  await expect(page.locator('.picker')).toHaveCount(0);
  await expect(page.locator('.recipe-button')).toContainText(chosenRecipe.recipeName);
  await expect(page.locator('.toast--success')).toContainText('已设置配方：' + chosenRecipe.recipeName);
  await page.locator('.inspector__close').click();
  await expect(page.locator('.inspector')).toHaveCount(0);

  // Default orientation: all inputs on the left edge, all outputs on the right edge,
  // evenly spaced along each edge; input/output handles have distinct colors.
  const portPlacements = async (
    buildingId: string,
  ): Promise<Array<{ dir: string; edge: string }>> =>
    page.locator('.building-node[data-building-id="' + buildingId + '"] .factory-handle').evaluateAll(
      (nodes) =>
        nodes.map((node) => ({
          dir: node.getAttribute('data-port-dir') ?? '',
          edge: node.getAttribute('data-port-edge') ?? '',
        })),
    );
  const defaultSmelterPorts = await portPlacements('NF-SML-002');
  expect(defaultSmelterPorts).toHaveLength(4);
  expect(defaultSmelterPorts.filter((port) => port.dir === 'in')).toHaveLength(2);
  expect(defaultSmelterPorts.filter((port) => port.dir === 'out')).toHaveLength(2);
  for (const port of defaultSmelterPorts) {
    expect(port.edge).toBe(port.dir === 'in' ? 'left' : 'right');
  }
  const inputHandleColor = await page
    .locator('.building-node[data-building-id="NF-SML-002"] .factory-handle--in')
    .first()
    .evaluate((node) => getComputedStyle(node).borderColor);
  const outputHandleColor = await page
    .locator('.building-node[data-building-id="NF-SML-002"] .factory-handle--out')
    .first()
    .evaluate((node) => getComputedStyle(node).borderColor);
  expect(inputHandleColor).not.toBe(outputHandleColor);

  await place('仓库', baseX + 320, lineY);
  await expect(page.locator('.building-node[data-building-id="NF-STO-003"]')).toBeVisible();
  await expect(page.locator('.inspector')).toHaveCount(0);
  await expect(page.locator('.item-picker')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('选择存储物料');
  const defaultStoragePorts = await portPlacements('NF-STO-003');
  expect(defaultStoragePorts).toHaveLength(8);
  expect(defaultStoragePorts.filter((port) => port.dir === 'in')).toHaveLength(4);
  expect(defaultStoragePorts.filter((port) => port.dir === 'out')).toHaveLength(4);
  for (const port of defaultStoragePorts) {
    expect(port.edge).toBe(port.dir === 'in' ? 'left' : 'right');
  }

  // Leave build mode, then connect 矿区 -> 采矿机 -> 冶炼炉 -> 仓库.
  await page.keyboard.press('Escape');
  await expect(page.locator('.build-hint')).toHaveCount(0);
  const resourceOut = page.locator(
    '.resource-node[data-node-id="' + chosenZoneId + '"] .factory-handle--out[data-port-edge="right"]',
  );
  const drillIn = page.locator('.building-node[data-building-id="NF-MIN-001"] .factory-handle--in').first();
  const drillOut = page.locator('.building-node[data-building-id="NF-MIN-001"] .factory-handle--out').first();
  const smelterIn = page.locator('.building-node[data-building-id="NF-SML-002"] .factory-handle--in').first();
  const smelterOut = page.locator('.building-node[data-building-id="NF-SML-002"] .factory-handle--out').first();
  const storageIn = page.locator('.building-node[data-building-id="NF-STO-003"] .factory-handle--in').first();

  await dragHandle(page, resourceOut, drillIn);
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await expect(drillOut).toBeVisible();
  await dragHandle(page, drillOut, smelterIn);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await dragHandle(page, smelterOut, storageIn);
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);
  await expect(page.locator('.status-bar')).toContainText('连接 3');
  await expect(page.locator('.pipe-direction-arrow')).toHaveCount(0);
  // Pipe body layers end with flat caps at the port center, so no round cap protrudes past the handle.
  const pipeCaps = await page
    .locator('.factory-pipe')
    .first()
    .locator('.react-flow__edge-path')
    .evaluateAll((paths) => paths.slice(0, 4).map((path) => getComputedStyle(path).strokeLinecap));
  expect(pipeCaps).toEqual(['butt', 'butt', 'butt', 'butt']);

  // Switch to 2x and verify production, stats, animation and storage static asset.
  await page.locator('.segmented--speed button').filter({ hasText: '2×' }).click();
  await expect(page.locator('.status-bar')).toContainText('2×');
  await expect(page.locator('.building-node[data-building-id="NF-SML-002"].is-working')).toBeAttached({ timeout: 6_000 });
  await expect(page.locator('.building-node[data-building-id="NF-SML-002"] .building-sprite.is-working')).toBeAttached({ timeout: 6_000 });
  await expect(page.locator('.factory-edge[data-flowing="true"]').first()).toBeAttached({ timeout: 8_000 });
  await expect(page.locator('.building-node[data-building-id="NF-STO-003"] .building-sprite')).toHaveCount(0);
  await expect(page.locator('.building-node[data-building-id="NF-STO-003"] .building-asset')).toHaveCount(1);

  await page.locator('.tool-button').filter({ hasText: '统计' }).last().click();
  await expect(page.locator('.stats-panel')).toBeVisible();
  await expect(page.locator('.stats-panel .stats-row').filter({ hasText: chosenRecipe.outputName })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.stats-panel .stats-row').filter({ hasText: chosenRecipe.oreName })).toBeVisible();
  await expect(page.locator('.stats-panel')).toContainText('运行设备');
  await expect(page.locator('.stats-panel')).toContainText('节点总数');
  await page.locator('.stats-panel button[aria-label="关闭生产总览"]').click();
  await expect(page.locator('.stats-panel')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/e2e-production-line.png', fullPage: false });

  // Hover-only top-right icon -> 反转方向 mirrors only this node's ports;
  // existing pipes reroute and keep running without reconnecting or opening the drawer.
  const smelterReverseButton = smelterNode.locator('.node-reverse-button');
  await page.mouse.move(5, 5);
  await expect(smelterReverseButton).toHaveCSS('opacity', '0');
  await expect(smelterReverseButton).toHaveCSS('pointer-events', 'none');
  await smelterNode.hover();
  await expect(smelterReverseButton).toHaveCSS('opacity', '1');
  await smelterReverseButton.click();
  await expect(page.locator('.context-menu')).toHaveCount(0);
  await expect(page.locator('.inspector')).toHaveCount(0);
  await page.mouse.move(5, 5);
  await expect(smelterReverseButton).toHaveCSS('opacity', '0');
  await expect(smelterNode).toHaveAttribute('data-reversed', 'true');
  const reversedSmelterPorts = await portPlacements('NF-SML-002');
  expect(reversedSmelterPorts).toHaveLength(4);
  for (const port of reversedSmelterPorts) {
    expect(port.edge).toBe(port.dir === 'in' ? 'right' : 'left');
  }
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);
  await expect(page.locator('.building-node[data-building-id="NF-SML-002"].is-working')).toBeAttached({ timeout: 6_000 });
  await expect(page.locator('.factory-edge[data-flowing="true"]').first()).toBeAttached({ timeout: 8_000 });

  // Pause, save manually, and verify cloud sync status.
  await page.locator('.top-bar .segmented').first().locator('button').filter({ hasText: '暂停' }).click();
  await expect(page.locator('.status-bar')).toContainText('模拟已暂停');
  await expect(page.locator('.factory-edge[data-flowing="true"]')).toHaveCount(0);
  await expect(page.locator('.cloud-status')).toContainText('待同步');
  await page.locator('.tool-button').filter({ hasText: '保存' }).click();
  await expect(page.locator('.cloud-status')).toContainText('云端已同步', { timeout: 10_000 });
  await expect(page.locator('.toast--success').last()).toContainText('云存档已保存');
  await expect(page.locator('.cloud-status small')).not.toHaveCount(0);

  // Reload the page: same session, same permanent world, same buildings/edges and cloud state.
  await page.reload();
  await expect(page.locator('.game-shell')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.status-bar')).toContainText('矿区 23');
  await expect(page.locator('.building-node')).toHaveCount(3);
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);
  await expect(page.locator('.status-bar')).toContainText('模拟已暂停');
  await expect(page.locator('.cloud-status')).toContainText('云端已同步');
  // Node mirror orientation survives the cloud save/reload roundtrip.
  await expect(page.locator('.building-node[data-building-id="NF-SML-002"]')).toHaveAttribute('data-reversed', 'true');
  const reloadedSmelterPorts = await portPlacements('NF-SML-002');
  for (const port of reloadedSmelterPorts) {
    expect(port.edge).toBe(port.dir === 'in' ? 'right' : 'left');
  }

  // Left click only selects; it never opens the property drawer.
  const storageNode = page.locator('.building-node[data-building-id="NF-STO-003"]');
  await storageNode.click();
  await expect(page.locator('.inspector')).toHaveCount(0);
  // Right-click -> 属性 opens the drawer with mixed warehouse inventory.
  await storageNode.click({ button: 'right' });
  await expect(page.locator('.context-menu')).toBeVisible();
  await page.locator('.context-menu__item[data-action="inspect"]').click();
  await expect(page.locator('.inspector__title h2')).toHaveText('仓库');
  await expect(page.locator('.inspector')).toContainText('混合存储');
  await expect(page.locator('.inspector')).toContainText('仓储库存');
  await expect(page.locator('.inspector')).not.toContainText('选择存储物料');
  await page.locator('.inspector__close').click();
  await expect(page.locator('.inspector')).toHaveCount(0);

  // Right-click -> 删除 requires confirmation; cancel must change nothing.
  await storageNode.click({ button: 'right' });
  await page.locator('.context-menu__item[data-action="delete"]').click();
  await expect(page.locator('.confirm-dialog')).toBeVisible();
  await expect(page.locator('.confirm-dialog')).toContainText('确认拆除');
  await expect(page.locator('.confirm-dialog')).toContainText('移除连接');
  await page.locator('.confirm-dialog .button--ghost').click();
  await expect(page.locator('.confirm-dialog')).toHaveCount(0);
  await expect(page.locator('.building-node')).toHaveCount(3);
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);

  // Confirming deletes the storage, its edge and its stock.
  await storageNode.click({ button: 'right' });
  await page.locator('.context-menu__item[data-action="delete"]').click();
  await expect(page.locator('.confirm-dialog')).toBeVisible();
  await page.locator('.confirm-dialog .button--danger').click();
  await expect(page.locator('.confirm-dialog')).toHaveCount(0);
  await expect(page.locator('.building-node[data-building-id="NF-STO-003"]')).toHaveCount(0);
  await expect(page.locator('.building-node')).toHaveCount(2);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await expect(page.locator('.status-bar')).toContainText('建筑 2');
  await expect(page.locator('.status-bar')).toContainText('连接 2');

  // Invalid duplicate connection is rejected with readable feedback and keeps the graph unchanged.
  const drillOutAgain = page.locator('.building-node[data-building-id="NF-MIN-001"] .factory-handle--out').first();
  const smelterInAgain = page.locator('.building-node[data-building-id="NF-SML-002"] .factory-handle--in').first();
  await dragHandle(page, drillOutAgain, smelterInAgain);
  await expect(page.locator('.toast--warning').last()).toContainText('这条连接已经存在');
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);

  // Resource zone: left click + Delete cannot remove it; context menu offers only 属性.
  const resourceNode = page.locator('.resource-node[data-node-id="' + chosenZoneId + '"]');
  await resourceNode.click();
  await expect(page.locator('.inspector')).toHaveCount(0);
  await page.keyboard.press('Delete');
  await expect(page.locator('.toast--warning').last()).toContainText('资源矿区永久固定');
  await expect(page.locator('.building-node')).toHaveCount(2);
  await resourceNode.click({ button: 'right' });
  await expect(page.locator('.context-menu__item[data-action="inspect"]')).toBeVisible();
  await expect(page.locator('.context-menu__item[data-action="reverse"]')).toHaveCount(0);
  await expect(page.locator('.context-menu__item[data-action="delete"]')).toHaveCount(0);
  await expect(page.locator('.context-menu')).toContainText('固定矿区不可删除');
  await page.keyboard.press('Escape');
  await expect(page.locator('.context-menu')).toHaveCount(0);
  // Resource zones expose four output points on all sides, so reversing keeps all four sides.
  const resourceReverseButton = resourceNode.locator('.node-reverse-button');
  await page.mouse.move(5, 5);
  await expect(resourceReverseButton).toHaveCSS('opacity', '0');
  await resourceNode.hover();
  await expect(resourceReverseButton).toHaveCSS('opacity', '1');
  await resourceReverseButton.click();
  await expect(page.locator('.inspector')).toHaveCount(0);
  await expect(resourceNode).toHaveAttribute('data-reversed', 'true');
  await page.mouse.move(5, 5);
  await expect(resourceReverseButton).toHaveCSS('opacity', '0');
  const reversedResourcePorts = await resourceNode.locator('.factory-handle').evaluateAll((nodes) =>
    nodes.map((node) => ({
      dir: node.getAttribute('data-port-dir') ?? '',
      edge: node.getAttribute('data-port-edge') ?? '',
    })),
  );
  expect(reversedResourcePorts).toHaveLength(4);
  expect(reversedResourcePorts.every((port) => port.dir === 'out')).toBe(true);
  expect(reversedResourcePorts.map((port) => port.edge).sort()).toEqual(['bottom', 'left', 'right', 'top']);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await resourceNode.click({ button: 'right' });
  await page.locator('.context-menu__item[data-action="inspect"]').click();
  await expect(page.locator('.inspector__title h2')).toContainText(chosenZoneLabel);
  await page.locator('.inspector__close').click();
  await expect(page.locator('.inspector')).toHaveCount(0);
  await resourceNode.hover();
  await expect(resourceReverseButton).toHaveCSS('opacity', '1');
  await resourceReverseButton.click();
  await expect(resourceNode).toHaveAttribute('data-reversed', 'false');
  await page.mouse.move(5, 5);
  const restoredResourcePorts = await resourceNode.locator('.factory-handle').evaluateAll((nodes) =>
    nodes.map((node) => ({
      dir: node.getAttribute('data-port-dir') ?? '',
      edge: node.getAttribute('data-port-edge') ?? '',
    })),
  );
  expect(restoredResourcePorts).toHaveLength(4);
  expect(restoredResourcePorts.every((port) => port.dir === 'out')).toBe(true);
  expect(restoredResourcePorts.map((port) => port.edge).sort()).toEqual(['bottom', 'left', 'right', 'top']);

  await page.screenshot({ path: 'test-results/e2e-final.png', fullPage: false });
  expect(errors).toEqual([]);
});

// This test continues with the changed password and saved world produced above.
test('cloud version conflict: export draft, confirm overwrite with CAS and keep same world', async ({ page, playwright }) => {
  const errors: string[] = [];
  const ignoreConsole = (text: string) =>
    text.includes('401') ||
    text.includes('409') ||
    text.includes('Failed to load resource: the server responded with a status of 401') ||
    text.includes('Failed to load resource: the server responded with a status of 409');
  page.on('pageerror', (error) => errors.push('PAGEERROR: ' + error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !ignoreConsole(message.text())) {
      errors.push('CONSOLE: ' + message.text());
    }
  });

  await page.goto('/');
  await loginWithPassword(page, E2E_NEW_PASSWORD);
  await expect(page.locator('.game-shell')).toBeVisible({ timeout: 20_000 });
  // Revision 1 from the previous test contains drill, smelter and storage.
  await expect(page.locator('.building-node')).toHaveCount(3);
  await expect(page.locator('.cloud-status')).toContainText('云端已同步');

  // Account menu offers a voluntary password dialog; cancel leaves the game untouched.
  await page.locator('.account__trigger').click();
  await expect(page.locator('.account-menu')).toBeVisible();
  await page.locator('.account-menu__item').filter({ hasText: '修改密码' }).click();
  await expect(page.locator('.password-modal')).toBeVisible();
  await expect(page.locator('.password-modal')).toContainText('修改密码');
  await page.locator('.password-modal .button--ghost').click();
  await expect(page.locator('.password-modal')).toHaveCount(0);

  // Create a local unsynced change (a fourth building) below the existing line.
  const resourceRight2 = Math.max(
    ...(await page.locator('.resource-node').evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().right),
    )),
  );
  const fourthX = Math.min(1380, Math.max(980, Math.round(resourceRight2 + 100)));
  await page.locator('.palette__item').filter({ hasText: '仓库' }).click();
  await page.mouse.click(fourthX, 560);
  await expect(page.locator('.building-node')).toHaveCount(4);
  await expect(page.locator('.cloud-status')).toContainText('待同步');

  // Another device logs in, loads the bound world and commits revision +1 first.
  const origin = new URL(page.url()).origin;
  const other = await playwright.request.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin },
  });
  try {
    const otherLogin = await other.post('/api/auth/login', {
      data: { username: E2E_USERNAME, password: E2E_NEW_PASSWORD },
    });
    expect(otherLogin.status()).toBe(200);
    const otherBoot = await other.post('/api/game/bootstrap');
    expect(otherBoot.status()).toBe(200);
    const boot = (await otherBoot.json()) as {
      world: { worldId: string; layoutHash: string; resourceZoneNodes: unknown[] };
      save: { revision: number };
      snapshot: Record<string, unknown> & { gameTick: number };
    };
    expect(boot.save.revision).toBe(1);
    expect(boot.world.resourceZoneNodes).toHaveLength(23);
    const cloudRevision = boot.save.revision + 1;
    const otherSave = await other.put('/api/save', {
      data: {
        worldId: boot.world.worldId,
        layoutHash: boot.world.layoutHash,
        baseRevision: boot.save.revision,
        requestId: 'e2e-other-device-01',
        snapshot: { ...boot.snapshot, gameTick: boot.snapshot.gameTick + 1 },
      },
    });
    expect(otherSave.status()).toBe(200);
    const otherSaveBody = (await otherSave.json()) as { save: { revision: number } };
    expect(otherSaveBody.save.revision).toBe(cloudRevision);

    // Local save now conflicts; the dialog must not silently overwrite.
    await page.locator('.tool-button').filter({ hasText: '保存' }).click();
    const conflictDialog = page.locator('.conflict-dialog');
    await expect(conflictDialog).toBeVisible({ timeout: 10_000 });
    await expect(conflictDialog).toContainText('云端版本冲突');
    await expect(conflictDialog).toContainText('版本 ' + cloudRevision);
    await expect(conflictDialog).toContainText('不会静默覆盖云端');

    // Exporting a local draft downloads read-only JSON with the local snapshot.
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /导出本地草稿/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain('local-draft');
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const exported = JSON.parse(readFileSync(downloadPath as string, 'utf8')) as {
      format: string;
      readOnly: boolean;
      snapshot: { buildingNodes: Record<string, unknown> };
      save: { conflict: { currentRevision: number } | null };
    };
    expect(exported.format).toBe('node-factory-backup');
    expect(exported.readOnly).toBe(true);
    expect(Object.keys(exported.snapshot.buildingNodes)).toHaveLength(4);
    expect(exported.save.conflict?.currentRevision).toBe(cloudRevision);

    // Overwriting requires a second confirmation and still uses normal guarded CAS.
    await page.getByRole('button', { name: '用本设备草稿覆盖云端' }).click();
    await expect(page.getByRole('button', { name: /再次点击：确认覆盖云端/ })).toBeVisible();
    await page.getByRole('button', { name: /再次点击：确认覆盖云端/ }).click();
    await expect(conflictDialog).toHaveCount(0);
    await expect(page.locator('.toast--success').last()).toContainText('云存档已保存');
    await expect(page.locator('.cloud-status')).toContainText('云端已同步', { timeout: 10_000 });

    const latestResponse = await other.get('/api/save');
    expect(latestResponse.status()).toBe(200);
    const latest = (await latestResponse.json()) as {
      world: { worldId: string };
      save: { revision: number };
      snapshot: { buildingNodes: Record<string, unknown> };
    };
    expect(latest.world.worldId).toBe(boot.world.worldId);
    expect(latest.save.revision).toBe(cloudRevision + 1);
    expect(Object.keys(latest.snapshot.buildingNodes)).toHaveLength(4);
  } finally {
    await other.dispose();
  }
  await page.screenshot({ path: 'test-results/e2e-conflict-resolved.png', fullPage: false });
  expect(errors).toEqual([]);
});

// Continues with the changed password and still-bound world from the previous tests.
test('logout returns to the empty login form and keeps the session invalidated after reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push('PAGEERROR: ' + error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('401')) errors.push('CONSOLE: ' + message.text());
  });

  await page.goto('/');
  await loginWithPassword(page, E2E_NEW_PASSWORD);
  await expect(page.locator('.game-shell')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.building-node')).toHaveCount(4);
  await expect(page.locator('.cloud-status')).toContainText('云端已同步');

  await page.locator('.account__trigger').click();
  await page.locator('.account-menu__item').filter({ hasText: '退出登录' }).click();
  await expect(page.locator('#login-username')).toBeVisible();
  await expect(page.getByText('已安全退出登录')).toBeVisible();
  await expect(page.locator('#login-username')).toHaveValue('');
  await expect(page.locator('#login-password')).toHaveValue('');
  await expect(page.locator('.game-shell')).toHaveCount(0);

  await page.reload();
  await expect(page.locator('#login-username')).toBeVisible();
  await expect(page.locator('#login-username')).toHaveValue('');
  await expect(page.locator('.game-shell')).toHaveCount(0);
  expect(errors).toEqual([]);
});
