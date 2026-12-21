// Sets up the scene named in the address before the app starts, then gets the
// page into its state. /app?scene=<id>, plus &text=<item id> for error scenes.

import { history, oneTry } from './data';
import { install } from './mocks';
import { items, review } from './runtime';
import { SCENES, sceneFor } from './scenes';

const q = new URL(location.href).searchParams;
const item = items.find((i) => i.id === q.get('text'));
/** What the values in an error's text would be. */
const VALUES = { status: '503', type: 'open', version: '2', HELPER_PROTOCOL: '1', n: '19', length: '20' };
const error = item?.parts ? review.sample(item.id, item.parts, VALUES) : '';
const scene = sceneFor(q.get('scene') ?? SCENES[0].id, error);

const records = scene.history === 'none' ? [] : scene.history === 'one' ? oneTry() : history();
install(scene, records);
location.hash = `#/${scene.page}`;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function setUp() {
  while (!document.querySelector('main .page-fade > *')) await wait(10);
  if (scene.user) while (!document.querySelector('header .username')) await wait(10);
  await wait(50);
  await scene.act?.(error);
  await wait(200);
}
setUp()
  .catch((e: Error) => console.error(`Scene ${scene.id}: ${e.message}`))
  .finally(review.done);
