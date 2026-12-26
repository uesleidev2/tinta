import { test, expect } from '@playwright/test';
import { MAX_PARTICIPANTS } from '../../packages/shared/src/constants.js';
import { closePeers, collabPanel, connectionStatus, createRoom, joinAsGuest, newPeer, notice, openCollab, type Peer } from './support/app.js';

const peers: Peer[] = [];

test.afterEach(async () => {
  await closePeers(...peers.splice(0));
});

test('an unknown room code shows the not-found message (invite link and manual entry)', async ({ browser }) => {
  // Invite link: the join dialog looks the room up and disables Join.
  const viaLink = await newPeer(browser, 'Bia', { path: '/?room=ZZZ-ZZZ' });
  peers.push(viaLink);
  const dialog = viaLink.page.getByRole('dialog', { name: 'Join room ZZZ-ZZZ' });
  await expect(dialog.getByText('No room found with code ZZZ-ZZZ')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Join', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  // Manual entry in the collab panel: short codes can't be submitted, unknown codes give an error notice.
  const page = viaLink.page;
  const panel = await openCollab(page);
  const input = panel.getByLabel('Room code');
  const join = panel.getByRole('button', { name: 'Join', exact: true });
  await input.fill('ab');
  await expect(join).toBeDisabled();
  await input.fill('zzz-zzz');
  await expect(input).toHaveValue('ZZZ-ZZZ');
  await join.click();
  await expect(notice(page, 'No room found with code ZZZ-ZZZ')).toBeVisible();
  await expect(page.locator('.notice--error')).toHaveAttribute('role', 'alert');
  await expect(connectionStatus(page)).toBeHidden();
  await expect(collabPanel(page).getByRole('button', { name: 'Create room' })).toBeVisible();
});

test(`a room with MAX_PARTICIPANTS (${MAX_PARTICIPANTS}) people rejects one more`, async ({ browser }) => {
  test.setTimeout(240_000);
  const host = await newPeer(browser, 'Host');
  peers.push(host);
  const code = await createRoom(host.page);
  for (let i = 1; i < MAX_PARTICIPANTS; i += 3) {
    const batch = Array.from({ length: Math.min(3, MAX_PARTICIPANTS - i) }, (_, k) => joinAsGuest(browser, `Guest ${i + k}`, code));
    peers.push(...(await Promise.all(batch)));
  }
  await expect(connectionStatus(host.page)).toContainText(`${MAX_PARTICIPANTS} people`);

  const extra = await newPeer(browser, 'One too many', { path: `/?room=${code}` });
  peers.push(extra);
  const dialog = extra.page.getByRole('dialog', { name: /^Join room/ });
  await expect(dialog.getByText(/Hosted by Host/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(notice(extra.page, 'That room is full.')).toBeVisible({ timeout: 30_000 });
  await expect(connectionStatus(extra.page)).toBeHidden();
  await expect(connectionStatus(host.page)).toContainText(`${MAX_PARTICIPANTS} people`);

  // A seat frees up when someone leaves, and the extra person can then join.
  const leaving = peers[1]!;
  const panel = await openCollab(leaving.page);
  await panel.getByRole('button', { name: 'Leave room' }).click();
  await expect(connectionStatus(host.page)).toContainText(`${MAX_PARTICIPANTS - 1} people`);
  // The join dialog stays open after the rejection, so the same button retries.
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(connectionStatus(extra.page)).toContainText(`${MAX_PARTICIPANTS} people`, { timeout: 30_000 });
});
