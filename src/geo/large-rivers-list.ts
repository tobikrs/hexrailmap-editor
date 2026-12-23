/**
 * Eigenes Modul, damit sich die Liste nachladen lässt: Beim direkten Nachladen einer JSON-Datei
 * verlangt Node die Angabe `type: 'json'`, und mit ihr scheitert der Entwicklungsserver von Vite.
 */
import list from './large-rivers.json' with { type: 'json' };

export default list;
