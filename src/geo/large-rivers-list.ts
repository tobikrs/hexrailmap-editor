/**
 * A module of its own, so that the list can be loaded later: when loading a JSON file directly on demand,
 * Node requires `type: 'json'`, and with it the Vite development server fails.
 */
import list from './large-rivers.json' with { type: 'json' };

export default list;
