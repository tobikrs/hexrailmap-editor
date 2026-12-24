/**
 * Worker of the live preview: gives the computation in `geo/live/` the browser's network, images and country
 * areas.
 */
import { readLands, type Lands } from '../geo/live/lands.ts';
import { serveLive, type LivePort } from '../geo/live/worker.ts';
import { browserServices, loadAtlas } from './browser-services.ts';

let lands: Promise<Lands> | null = null;
serveLive(self as unknown as LivePort, {
  services: browserServices,
  lands: () => {
    lands ??= loadAtlas().then(readLands);
    lands.catch(() => (lands = null));
    return lands;
  },
});
